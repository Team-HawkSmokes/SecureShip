// EVT-04: repeat the real HTTP/SQL race against two independent event replicas.
// Use a disposable database only. No production data or real user accounts.
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const jwt = require('jsonwebtoken');
const migrate = require('../src/migrate');
const { createApp } = require('../src/app');

async function main() {
  const url = process.env.TEST_DATABASE_URL;
  assert.ok(url && new URL(url).pathname.endsWith('_test'),
    'Set TEST_DATABASE_URL to a dedicated database whose name ends in _test');
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  const pools = [0, 1].map(() => new Pool({ connectionString: url, max: 10 }));
  const db = pools[0];
  const servers = [];
  const userIds = [];
  const eventIds = [];
  const runId = randomUUID();
  let invalidations = 0;
  const createEvent = async (title, capacity, when) => {
    const { rows: [event] } = await db.query(
      'INSERT INTO events(title, venue, starts_at, capacity, seats_left) VALUES ($1, $2, $3, $4, $4) RETURNING id',
      [title, 'Race test venue', when, capacity]
    );
    eventIds.push(event.id);
    return event.id;
  };
  const tokenFor = (id) => jwt.sign({ id, role: 'student' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const base = [];
  const request = async (path, token, method = 'GET', replica = 0) => {
    const response = await fetch(base[replica] + path, {
      method,
      headers: token ? { Authorization: 'Bearer ' + token } : {},
    });
    return { status: response.status, body: await response.json() };
  };
  try {
    // Verify simultaneous startup migration is safe and idempotent.
    await Promise.all(pools.map(migrate));
    for (const pool of pools) {
      await new Promise((resolve) => {
        const server = createApp({ db: pool, invalidateEvents: async () => { invalidations++; } })
          .listen(0, '127.0.0.1', () => {
            base.push('http://127.0.0.1:' + server.address().port);
            resolve();
          });
        servers.push(server);
      });
    }
    // 50 distinct test users, each with a random non-login password placeholder.
    for (let i = 0; i < 50; i++) {
      const { rows: [user] } = await db.query(
        'INSERT INTO users(name, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
        ['Race test user', `${runId}-${i}@example.invalid`, 'NON_LOGIN_TEST_FIXTURE']
      );
      userIds.push(user.id);
    }
    const tokens = userIds.map(tokenFor);
    const future = new Date(Date.now() + 86400000);
    const past = await createEvent('Past fixture', 2, new Date(Date.now() - 86400000));
    const later = await createEvent('Later fixture', 2, new Date(Date.now() + 172800000));
    const early = await createEvent('Early fixture', 2, future);
    const list = await request('/api/events?page=1&size=100');
    assert.equal(list.status, 200);
    assert.ok(!list.body.items.some((e) => e.id === past));
    assert.ok(list.body.items.findIndex((e) => e.id === early) < list.body.items.findIndex((e) => e.id === later));
    assert.ok(list.body.items.every((e, i, a) => i === 0 || Date.parse(a[i-1].starts_at) <= Date.parse(e.starts_at)));
    const page = await request('/api/events?page=1&size=1');
    assert.equal(page.body.items.length, 1);
    assert.equal(page.body.total, list.body.total);
    assert.equal((await request('/api/events/' + early)).body.id, early);
    assert.equal((await request('/api/events/not-an-id')).status, 404);
    assert.equal((await request('/api/events/9223372036854775807')).status, 404);
    assert.equal((await request('/api/events/' + early + '/book', null, 'POST')).status, 401);
    assert.equal((await request('/api/events/' + early + '/book', 'tampered', 'POST')).status, 401);
    const expired = jwt.sign({ id: userIds[0], role: 'student' }, process.env.JWT_SECRET, { expiresIn: -1 });
    assert.equal((await request('/api/events/' + early + '/book', expired, 'POST')).status, 401);
    assert.equal((await request('/api/events/' + past + '/book', tokens[0], 'POST')).body.error, 'EVENT_CLOSED');
    await assert.rejects(db.query('UPDATE events SET seats_left = -1 WHERE id = $1', [early]), { code: '23514' });
    await assert.rejects(db.query('UPDATE events SET seats_left = capacity + 1 WHERE id = $1', [early]), { code: '23514' });
    console.log('Migration, list/detail, JWT rejection, closed event and seat constraints: PASS');

    const booked = await request('/api/events/' + early + '/book', tokens[0], 'POST');
    assert.equal(booked.status, 201);
    assert.match(booked.body.qr, /^data:image\/png;base64,/);
    const duplicate = await request('/api/events/' + early + '/book', tokens[0], 'POST');
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error, 'ALREADY_BOOKED');
    await assert.rejects(db.query(
      'INSERT INTO bookings(user_id, event_id, ticket_code) VALUES ($1, $2, $3)',
      [userIds[0], early, randomUUID()]
    ), { code: '23505' });
    const cancelPath = '/api/tickets/' + booked.body.ticket_id + '/cancel';
    assert.equal((await request(cancelPath, tokens[1], 'POST')).status, 404);
    const cancelled = await Promise.all([0, 1].map((replica) => request(cancelPath, tokens[0], 'POST', replica)));
    assert.ok(cancelled.every((result) => result.status === 200 && result.body.status === 'CANCELLED'));
    const { rows: [cancelState] } = await db.query(
      'SELECT e.seats_left, b.status FROM events e JOIN bookings b ON b.event_id=e.id WHERE b.id=$1',
      [booked.body.ticket_id]
    );
    assert.deepEqual(cancelState, { seats_left: 2, status: 'CANCELLED' });
    assert.equal((await request('/api/events/' + early + '/book', tokens[0], 'POST')).body.error, 'ALREADY_BOOKED');
    console.log('Booking, duplicate protection, owner-only cancellation, repeat cancellation: PASS');

    for (let run = 1; run <= 10; run++) {
      const eventId = await createEvent('Last seat run ' + run, 1, future);
      const results = await Promise.all(tokens.map((token, i) =>
        request('/api/events/' + eventId + '/book', token, 'POST', i % 2)
      ));
      const success = results.filter((r) => r.status === 201);
      const soldOut = results.filter((r) => r.status === 409 && r.body.error === 'SOLD_OUT');
      assert.equal(success.length, 1);
      assert.equal(soldOut.length, 49);
      const { rows: [state] } = await db.query(
        `SELECT e.seats_left, count(b.id)::int AS confirmed FROM events e
         LEFT JOIN bookings b ON b.event_id=e.id AND b.status='CONFIRMED'
         WHERE e.id=$1 GROUP BY e.id`, [eventId]
      );
      assert.deepEqual(state, { seats_left: 0, confirmed: 1 });
      console.log(`Run ${run}: 1 confirmed, 49 sold out, 0 seats left — PASS`);
    }
    assert.equal(invalidations, 13);
    console.log('EVT-04 PASS: 10 runs × 50 requests; zero oversells.');
  } finally {
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
    try {
      await db.query('DELETE FROM bookings WHERE event_id = ANY($1::bigint[])', [eventIds]);
      await db.query('DELETE FROM events WHERE id = ANY($1::bigint[])', [eventIds]);
      await db.query('DELETE FROM users WHERE id = ANY($1::bigint[])', [userIds]);
    } finally {
      await Promise.all(pools.map((pool) => pool.end()));
    }
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
