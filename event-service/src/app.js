// SE #2 owns this service. DevOps set up the skeleton: /health,
// /metrics, JSON errors and the X-Served-By header. Build the real routes here.
const express = require('express');
const os = require('os');
const { register, metricsMiddleware } = require('./metrics');

const SERVICE = process.env.SERVICE_NAME || 'event';
const HOST = os.hostname();

// CSRF protection is not needed: clients authenticate with a JWT in the
// Authorization header, never with cookies, so a cross-site form cannot act as the user.
const pool = require('./db');
const { createEventService } = require('./services/events');
const { createBookingService } = require('./services/bookings');
const { ApiError } = require('./services/errors');
const requireUser = require('./middleware/requireUser');
const eventRoutes = require('./routes/events');
const cancellationRoutes = require('./routes/cancellation');

function createApp({ db = pool, invalidateEvents } = {}) {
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

  const events = createEventService(db);
  const bookings = createBookingService(db, { invalidateEvents });
  app.use('/api/events', eventRoutes(events, bookings, requireUser));
  app.use('/api/tickets', cancellationRoutes(bookings, requireUser));

  // Owned by Pasindu; preserve placeholders until those routes are merged.
  app.post('/api/events', notImplemented);
  app.get('/api/tickets/mine', notImplemented);

  // Error format for every service (guide section 7).
  app.use((req, res) => res.status(404).json({ error: 'NOT_FOUND', message: 'Route not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ApiError) return res.status(err.status).json({ error: err.code, message: err.message });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'PAYLOAD_TOO_LARGE', message: 'Request too large' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Malformed JSON' });
    console.error('Event request failed:', err.code || 'UNKNOWN');
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Something went wrong' });
  });

  return app;
}

module.exports = createApp();
module.exports.createApp = createApp;
