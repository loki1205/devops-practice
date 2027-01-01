// Prometheus metrics, exposed at GET /metrics

const client = require('prom-client');

const register = new client.Registry();
client.collectDefaultMetrics({ register }); // CPU, memory, event loop lag, etc.

const httpRequests = new client.Counter({
  name: 'http_requests_total',
  help: 'Total HTTP requests',
  labelNames: ['method', 'route', 'status'],
  registers: [register],
});

const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
  registers: [register],
});

const linksCreated = new client.Counter({
  name: 'links_created_total',
  help: 'Total short links created',
  registers: [register],
});

const redirects = new client.Counter({
  name: 'link_redirects_total',
  help: 'Total redirects, by result',
  labelNames: ['result'], // "found" or "not_found"
  registers: [register],
});

// Records count and duration for every request.
// Uses the route pattern (e.g. "/:code") rather than the real URL,
// so each short code doesn't create a new time series (high cardinality).
function metricsMiddleware(req, res, next) {
  const end = httpDuration.startTimer();
  res.on('finish', () => {
    const route = req.route ? req.baseUrl + req.route.path : 'unmatched';
    const labels = { method: req.method, route, status: res.statusCode };
    httpRequests.inc(labels);
    end(labels);
  });
  next();
}

module.exports = { register, metricsMiddleware, linksCreated, redirects };
