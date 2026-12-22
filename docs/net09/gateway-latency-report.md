# Gateway latency overhead report (NET-09, NFR-PERF-04)

**Requirement:** NFR-PERF-04 (Should): the gateway shall add no more than 5 ms median latency compared with calling a service directly. Test: comparison test.

**Result: PASS.** The gateway adds **0.30 ms** median latency (limit 5 ms).

| Path | Median | p95 | Requests |
|---|---|---|---|
| Direct to event-1 (`http://event-1:8080/api/events/health`) | 0.36 ms | 0.79 ms | 1,500 |
| Through the gateway (`https://nginx/api/events/health`) | 0.66 ms | 0.98 ms | 1,500 |
| **Overhead** | **0.30 ms** | 0.19 ms | |

## How it was tested

| | |
|---|---|
| Date | 22 Dec 2026 |
| Setup | Full stack with `docker compose up -d` on the team laptop (Windows 11, WSL2 Ubuntu 24.04, Docker) |
| Script | [`loadtest/gateway-overhead.sh`](../../loadtest/gateway-overhead.sh) |
| Command | `./loadtest/gateway-overhead.sh` |
| Full output | [`gateway-latency.txt`](gateway-latency.txt) |

The script sends the same request, `GET /api/events/health`, along two paths:

1. **Direct:** straight to the event-1 container on port 8080, with no gateway.
2. **Through the gateway:** to nginx over HTTPS, which does TLS, routing, security headers and load balancing over event-1 and event-2.

Both paths start from the same place: a small `curlimages/curl:8.18.0` container on the internal Docker network, so network distance is the same and only the gateway differs. Each run uses one kept-alive connection, like a browser, and skips the first 50 requests as warm-up. The test runs 3 rounds that alternate direct and gateway (500 requests per path per round), then compares the medians of all 1,500 requests per path. It stops with an error if any request does not return 200, so a stopped service cannot give a wrong result.

## Notes

- The health endpoint was chosen so that the result shows only the gateway cost, not database or cache time.
- The TLS handshake happens once per connection and is not part of these numbers, because browsers also reuse connections. Every request is still encrypted and decrypted by the gateway.
- To repeat the test on the demo server, run the same command there; `N` and `ROUNDS` can be changed, for example `N=1000 ROUNDS=5 ./loadtest/gateway-overhead.sh`.
