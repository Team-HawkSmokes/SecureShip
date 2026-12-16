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

// Health check. Keep it cheap.
// Once the DB is connected, you can also check the DB here.
// /health is for Docker and the deploy script; /api/events/health is the same
// check reached through the gateway, used by the frontend's status page.
app.get(['/health', '/api/events/health'], (req, res) => res.json({ status: 'ok', service: SERVICE, host: HOST }));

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
  { id: '1', title: 'Tech Meetup', description: 'Talks and networking for student developers.',
    venue: 'Hall A', starts_at: '2026-12-20T18:00:00+05:30', capacity: 50, seats_left: 40 },
  { id: '42', title: 'Last Seat Show', description: 'Only one seat left: try the booking race.',
    venue: 'Hall B', starts_at: '2026-12-24T19:00:00+05:30', capacity: 30, seats_left: 1 },
];
// GET /api/events?page=1&size=10 -> { items, page, size, total } (FR-EVT-06)
app.get('/api/events', (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const size = Math.min(100, Math.max(1, parseInt(req.query.size, 10) || 10));
  const items = MOCK_EVENTS.slice((page - 1) * size, page * size);
  res.json({ items, page, size, total: MOCK_EVENTS.length });
});
app.get('/api/events/:id', (req, res) => {
  const ev = MOCK_EVENTS.find((e) => e.id === req.params.id);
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
