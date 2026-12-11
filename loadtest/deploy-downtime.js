// Measures downtime during a deploy or a failover (guide section 11).
// Start this, then trigger a deploy (or stop event-1) while it runs.
//
//   k6 run -e BASE_URL=https://your-vm loadtest/deploy-downtime.js
//
// Target: 0 failed requests during a rolling deploy, <1% during failover.
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const served = new Counter('served_by');

export const options = {
  scenarios: {
    steady: { executor: 'constant-arrival-rate', rate: 20, timeUnit: '1s',
              duration: __ENV.DURATION || '5m', preAllocatedVUs: 20, maxVUs: 50 },
  },
  insecureSkipTLSVerify: true,
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
  },
};

const BASE = __ENV.BASE_URL || 'http://localhost';

export default function () {
  const res = http.get(`${BASE}/api/events`);
  check(res, { 'status is 200': (r) => r.status === 200 });
  served.add(1, { replica: res.headers['X-Served-By'] || 'unknown' });
}
