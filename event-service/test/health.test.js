// Uses only Node's built-in test runner and fetch: no extra dependencies.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
// CI's fast HTTP smoke test uses a stub; npm run race verifies real PostgreSQL.
const app = createApp({ db: { query: async () => ({ rows: [{ total: 2, items: [{ id: '1' }] }] }) } });

let server;
let base;
before(() => new Promise((resolve) => {
  server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; resolve(); });
}));
after(() => server.close());

test('GET /health returns ok', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
});

test('GET /metrics exposes http_requests_total', async () => {
  await fetch(`${base}/health`);
  const body = await (await fetch(`${base}/metrics`)).text();
  assert.match(body, /http_requests_total/);
});

test('unknown route returns the standard error format', async () => {
  const res = await fetch(`${base}/nope`);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'NOT_FOUND');
});

test('GET /api/events returns a page { items, page, size, total }', async () => {
  const res = await fetch(`${base}/api/events?page=1&size=1`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Array.isArray(body.items));
  assert.equal(body.items.length, 1);
  assert.equal(body.page, 1);
  assert.equal(body.size, 1);
  assert.equal(body.total, 2);
});

test('GET /api/events/health (through the gateway) returns ok', async () => {
  const res = await fetch(`${base}/api/events/health`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
});
