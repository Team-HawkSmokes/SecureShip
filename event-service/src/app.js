// SE #2 owns this service. DevOps set up the skeleton: /health,
// /metrics, JSON errors and the X-Served-By header. Build the real routes here.
const express = require('express');
const os = require('os');
const { register, metricsMiddleware } = require('./metrics');

const SERVICE = process.env.SERVICE_NAME || 'event';
const HOST = os.hostname();

// CSRF protection is not needed: clients authenticate with a JWT in the
// Authorization header, never with cookies, so a cross-site form cannot act as the user.
const app = express(); // nosemgrep
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(metricsMiddleware);

// Shows which replica answered (useful for the failover demo).
app.use((req, res, next) => { res.set('X-Served-By', HOST); next(); });

// Used by Docker health checks and the rolling deploy. Keep it cheap.
// Once the DB is connected, you can also check the DB here.
app.get('/health', (req, res) => res.json({ status: 'ok', service: SERVICE, host: HOST }));

// Prometheus scrapes this on the internal network. nginx blocks it from outside.
app.get('/metrics', async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.send(await register.metrics());
});

function notImplemented(req, res) {
  res.status(501).json({ error: 'NOT_IMPLEMENTED', message: `${req.method} ${req.path} is not built yet` });
}

// ---- SE #2 / SE #3: replace these placeholders with the real routes ----
// Mock data matching the API contract, so the frontend and the gateway
// can be tested before the database work is done.
const MOCK_EVENTS = [
  { id: 1, title: 'Tech Meetup', date: '2026-12-20', venue: 'Hall A', seats_left: 40 },
  { id: 42, title: 'Last Seat Show', date: '2026-12-24', venue: 'Hall B', seats_left: 1 },
];
app.get('/api/events', (req, res) => res.json(MOCK_EVENTS));
app.get('/api/events/:id', (req, res) => {
  const ev = MOCK_EVENTS.find((e) => String(e.id) === req.params.id);
  if (!ev) return res.status(404).json({ error: 'NOT_FOUND', message: 'No such event' });
  res.json(ev);
});
app.post('/api/events', notImplemented);
app.post('/api/events/:id/book', notImplemented);
app.get('/api/tickets/mine', notImplemented);

// Error format for every service (guide section 7).
app.use((req, res) => res.status(404).json({ error: 'NOT_FOUND', message: 'Route not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'INTERNAL', message: 'Something went wrong' });
});

module.exports = app;
