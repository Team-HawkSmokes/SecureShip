# Login flood demo (SEC-09)

Requirement: a login flood is blocked after 5 requests per second and is visible in Grafana (UC-11, NFR-SEC-06).

The gateway allows 5 login requests per second per client IP, with a burst of 10 (`gateway/nginx.conf`). Anything above that gets **429 Too Many Requests**.

## First test (Suvethi's laptop, 28 Dec 2026)

In the graphs below, blocked requests (429) peak at about 30 per second. Only about 4 per second reach the auth service (501).

![Rate-limited requests, 429 per second](grafana-429-panel.jpg)

![Gateway responses per second by status](grafana-responses-by-status.jpg)

## Run it again

```
./loadtest/login-flood.sh
```

Then open the SecureShip dashboard in Grafana and look at "Rate-limited requests (429 per second)". The script prints PASS only when the extra requests are blocked, no more than the limit gets through, and a normal request works again 3 seconds later.

## Result of the script

**PASS** on the full stack (Dumidu's MacBook, 29 Dec 2026, all services running).

| | |
|---|---|
| Requests sent | 1200 in 34 s (up to 40 per second) |
| Blocked (429) | 1019 |
| Let through (501) | 181 (the limit allows up to 191) |
| Normal request 3 s after the flood | Not blocked |

## Known limits

- The auth service has no login yet, so allowed requests get 501. This tests the gateway limit, not a real login. Run it again when login is ready.
- The 429 panel can show no data after a Docker restart until PR #22 is merged.
