const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pagination, createEventService } = require('../src/services/events');
const { createBookingService } = require('../src/services/bookings');
const { isId } = require('../src/services/ids');

test('pagination rejects malformed data, defaults and bounds safely', () => {
  assert.deepEqual(pagination({}), { page: 1, size: 10 });
  assert.deepEqual(pagination({ page: '-1', size: '12abc' }), { page: 1, size: 10 });
  assert.deepEqual(pagination({ page: '0', size: '200' }), { page: 1, size: 100 });
  assert.deepEqual(pagination({ page: ['1','2'], size: '10' }), { page: 1, size: 10 });
});
test('bigint IDs reject malformed/overflow data without coercion', () => {
  for (const value of [0, -1, '1 OR 1=1', '9223372036854775808', '1.2', [], {}, Number.MAX_SAFE_INTEGER+1]) {
    assert.equal(isId(value), false);
  }
  assert.equal(isId('9223372036854775807'), true);
  assert.equal(isId(7), true);
});
test('unknown event returns consistent 404; parameters are bound', async () => {
  let queried = 0;
  const events = createEventService({ query: async (sql, params) => {
    queried++;
    assert.match(sql, /WHERE id = \$1/);
    assert.deepEqual(params, ['99']);
    return { rows: [] };
  } });
  await assert.rejects(events.get('1 OR 1=1'), { status: 404, code: 'EVENT_NOT_FOUND' });
  await assert.rejects(events.get('99'), { status: 404, code: 'EVENT_NOT_FOUND' });
  assert.equal(queried, 1);
});
test('booking rolls back/releases DB client upon failure', async () => {
  const queries = [];
  const client = {
    async query(sql) {
      queries.push(sql);
      if (sql.includes('FOR UPDATE')) return { rows: [] };
      return { rows: [] };
    },
    release() { queries.push('RELEASE'); },
  };
  const bookings = createBookingService({ connect: async () => client });
  await assert.rejects(bookings.book('5', '1'), { status: 404, code: 'EVENT_NOT_FOUND' });
  assert.equal(queries[0], 'BEGIN');
  assert.deepEqual(queries.slice(-2), ['ROLLBACK', 'RELEASE']);
});
