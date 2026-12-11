// Prometheus metrics shared by every route. Keep the metric name
// http_requests_total and its labels: the Grafana dashboard and the
// HighErrorRate alert depend on them.
const client = require('prom-client');

const SERVICE = process.env.SERVICE_NAME || 'event';
const register = new client.Registry();
register.setDefaultLabels({ service: SERVICE });
client.collectDefaultMetrics({ register });

const httpRequests = new client.Counter({
  name: 'http_requests_total',
  help: 'HTTP requests handled',
  labelNames: ['method', 'path', 'status'],
  registers: [register],
});

const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request latency',
  labelNames: ['method', 'path', 'status'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
  registers: [register],
});

// Use the route pattern (/api/events/:id), not the raw URL, so labels stay few.
function metricsMiddleware(req, res, next) {
  const end = httpDuration.startTimer();
  res.on('finish', () => {
    const path = req.route ? req.baseUrl + req.route.path : 'unmatched';
    const labels = { method: req.method, path, status: String(res.statusCode) };
    httpRequests.inc(labels);
    end(labels);
  });
  next();
}

module.exports = { register, metricsMiddleware };
