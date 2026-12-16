// Uses only Node's built-in test runner and fetch: no extra dependencies.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');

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

test('GET /api/auth/health (through the gateway) returns ok', async () => {
  const res = await fetch(`${base}/api/auth/health`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
});
