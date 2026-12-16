// SE #1 owns this service. DevOps set up the skeleton: /health,
// /metrics, JSON errors and the X-Served-By header. Build the real routes here.
const express = require('express');
const os = require('os');
const { register, metricsMiddleware } = require('./metrics');

const SERVICE = process.env.SERVICE_NAME || 'auth';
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
// /health is for Docker and the deploy script; /api/auth/health is the same
// check reached through the gateway, used by the frontend's status page.
app.get(['/health', '/api/auth/health'], (req, res) => res.json({ status: 'ok', service: SERVICE, host: HOST }));

// Prometheus scrapes this on the internal network. nginx blocks it from outside.
app.get('/metrics', async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.send(await register.metrics());
});

function notImplemented(req, res) {
  res.status(501).json({ error: 'NOT_IMPLEMENTED', message: `${req.method} ${req.path} is not built yet` });
}

// ---- SE #1: replace these placeholders with the real auth routes ----
// Contract (guide section 7): POST /api/auth/register, POST /api/auth/login, GET /api/auth/me
app.post('/api/auth/register', notImplemented);
app.post('/api/auth/login', notImplemented);
app.get('/api/auth/me', notImplemented);

// Error format for every service (guide section 7).
app.use((req, res) => res.status(404).json({ error: 'NOT_FOUND', message: 'Route not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'INTERNAL', message: 'Something went wrong' });
});

module.exports = app;
