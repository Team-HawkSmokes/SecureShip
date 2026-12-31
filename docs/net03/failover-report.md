# Failover test (NET-03)

Requirement: when one event replica stops under load, fewer than 1% of requests fail (project guide, section 11: "Failover impact"; FR-GW-03, FR-GW-04).

Result: **PASS**. 0 of 1800 requests failed while event-1 was stopped for about 34 seconds.

## How the gateway handles a stopped replica

`gateway/nginx.conf`, `upstream events` and `location /api/events`:

- Round robin over `event-1` and `event-2`. After 3 failures within 30 s a replica gets no traffic for 30 s (`max_fails=3 fail_timeout=30s`).
- If a replica does not answer, nginx sends the same request to the other replica (`proxy_next_upstream error timeout http_502 http_503`, at most 2 tries).
- `proxy_connect_timeout 500ms`: a stopped replica's address does not answer, so nginx waits at most 0.5 s before it tries the other replica.

## Test setup

- Laptop: Windows with WSL2 (3.7 GB RAM for WSL), Docker 29.10.2, Compose v5.8.1, full stack running (`docker compose up -d`)
- Code: `main` at 822d058
- Load: k6 v2.4.0 (`grafana/k6` image), `loadtest/deploy-downtime.js`: 20 `GET /api/events` requests per second for 90 s, through the gateway (`https://localhost`)
- Date: 30 Dec 2026

## Steps

    docker run --rm --network host -v "$PWD/loadtest:/scripts:ro" grafana/k6:latest run \
      -e BASE_URL=https://localhost -e DURATION=90s /scripts/deploy-downtime.js > /tmp/failover-k6.txt 2>&1 &
    sleep 30; docker compose stop event-1     # 00:51:53
    sleep 30; docker compose start event-1    # 00:52:27
    wait

event-1 was stopped about 30 s into the test and started again about 34 s later. event-2 ran the whole time.

## Results

| | Result | Target |
|---|---|---|
| Requests sent | 1800 in 90 s (20 per second) | |
| Failed requests | **0 (0.00%)** | under 1% |
| Status 200 | 1800 of 1800 (100%) | |
| Latency p95 | 12.8 ms | under 500 ms |
| Latency median | 9.9 ms | |
| Slowest request | 514 ms | |

The slowest request (514 ms) is the moment event-1 stopped: nginx waited the 500 ms connect timeout for event-1, then event-2 answered. The user got a slower answer instead of an error.

After the test both replicas were healthy again. Full k6 output (progress lines removed): [failover-k6.txt](failover-k6.txt).

## Run it again

Start the stack, then run the steps above. k6 itself fails the run if more than 1% of requests fail or p95 is above 500 ms.
