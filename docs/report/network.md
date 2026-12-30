# Network: gateway and network design

Owner: Suvethica Sivarasa (Network). Tasks NET-01 to NET-09.

This chapter covers the part of SecureShip that every request passes through: the nginx gateway, the Docker networks, and the checks that prove they work. All numbers below were measured on a team laptop (Windows with WSL2, 3.7 GB RAM for WSL, Docker 29.10.2, Compose v5.8.1) with the full stack running.

## 1. What this part does

- One public entry point. Only nginx publishes ports (80 and 443). Every other service is reachable only inside Docker.
- HTTPS for every request, with HTTP redirected to HTTPS.
- Routes each path to the right service and spreads booking traffic over two event replicas.
- Keeps the site working when one replica stops (failover).
- Blocks login floods with a rate limit and adds security headers and size limits to every response.
- Gives the team visibility: gateway metrics in Grafana (429 panel) and a live status page in the frontend.

## 2. Network design

```mermaid
flowchart LR
    user["Browser / client"] -- "80 (redirect) / 443 HTTPS" --> nginx

    subgraph public_net
        nginx["nginx gateway"]
    end

    subgraph internal_net ["internal_net (internal: no internet access)"]
        frontend["frontend"]
        auth["auth"]
        ev1["event-1"]
        ev2["event-2"]
        pg[("postgres")]
        redis[("redis")]
        prom["prometheus"]
        graf["grafana"]
        exp["nginx-log-exporter"]
        am["alertmanager"]
    end

    nginx --> frontend
    nginx --> auth
    nginx --> ev1
    nginx --> ev2
    nginx -- "/grafana/ (local and private networks only)" --> graf
    auth --> pg
    ev1 --> pg
    ev2 --> pg
    ev1 --> redis
    ev2 --> redis
    exp -. "reads gateway log" .- nginx
    prom --> exp
    graf --> prom
    am -- "egress_net (alerts out)" --> internet(("Internet"))
```

Three Docker networks (`docker-compose.yml`):

| Network | Who is on it | Why |
|---|---|---|
| `public_net` | nginx | The only network with published ports (80, 443) |
| `internal_net` (`internal: true`) | nginx and all services | No route to the internet, in or out. Services talk to each other here |
| `egress_net` | alertmanager | The only service that needs to send something out (alert notifications) |

nginx is the only container on both `public_net` and `internal_net`, so it is the only way in.

## 3. Implementation

All gateway settings are in `gateway/nginx.conf`.

### HTTPS (NET-01)

- Port 443 with TLS 1.2 and 1.3 only. Ciphers are limited to ECDHE with AES-GCM or ChaCha20 (forward secrecy and authenticated encryption).
- Session tickets are off and the session cache is shared.
- Port 80 only answers `/nginx-health` and redirects everything else to HTTPS with 301.
- The certificate is self-signed and created on first start (`gateway/gen-cert.sh`). It is never committed (`gateway/certs/` is in `.gitignore`).

### Routing (NET-02)

| Path | Goes to |
|---|---|
| `/` | frontend |
| `/api/auth/` | auth |
| `/api/events`, `/api/tickets/` | event-1 and event-2 |
| `/grafana/` | grafana (only from this machine or a private network) |
| `/api/health/event-1`, `/api/health/event-2` | one replica each, for the status page |
| any path ending in `/metrics` | blocked (404), so internal metrics are not public |

Errors from the gateway (413, 429, 502, 503, 504) are returned as short JSON messages, like the rest of the API.

### Load balancing and failover (NET-03, FR-GW-03, FR-GW-04)

- Round robin over `event-1` and `event-2`. After 3 failures within 30 s a replica gets no traffic for 30 s.
- If a replica does not answer, nginx sends the same request to the other one (`proxy_next_upstream error timeout http_502 http_503`, at most 2 tries).
- `proxy_connect_timeout 500ms`, so a stopped replica costs at most half a second before the retry.
- `resolve` on the upstream servers: nginx looks the names up again through Docker DNS every 10 s, so a redeployed container is found without reloading nginx.
- `keepalive 16`: connections to the services are reused, which keeps the gateway overhead low.

### Login rate limit (NET-04)

- `limit_req` on the login route only: 5 requests per second per client IP, burst 10. Extra requests get 429.
- Other routes are not limited, so normal browsing is never blocked.

### Security headers and limits (NET-05)

On every HTTPS response:

| Header | Value |
|---|---|
| Strict-Transport-Security | max-age=31536000 (1 year) |
| X-Content-Type-Options | nosniff |
| X-Frame-Options | DENY |
| Referrer-Policy | strict-origin-when-cross-origin |
| Permissions-Policy | camera=(), microphone=(), geolocation=() |
| Content-Security-Policy | `default-src 'self'`, no inline scripts, `frame-ancestors 'none'`, `img-src 'self' data:` |

`img-src` allows `data:` images because ticket QR codes are sent as PNG data URLs.

Also: `server_tokens off` (the nginx version is hidden) and `client_max_body_size 1m` (larger requests get 413, FR-GW-09).

### Gateway metrics for Grafana (NET-07)

- nginx writes one short JSON line per request (status and route group) to a small in-memory volume.
- A Vector container (`nginx-log-exporter`) counts these lines and serves them as `nginx_requests_total` for Prometheus.
- Grafana shows two panels from it: "Gateway responses per second by status" and "Rate-limited requests (429 per second)".

### Status page (NET-08, FR-UI-07)

- The frontend checks the gateway, website, sign-in and each booking replica every 15 s and keeps the last 30 checks.
- One replica down shows "degraded"; both replicas, or the gateway, website or sign-in down shows "down".
- Each replica has its own health route with retries switched off. Through the normal route the other replica would quietly answer, and the page could never show one replica down.

## 4. Problems found and fixed

| Problem | Cause | Fix |
|---|---|---|
| A failover test once returned 504 | nginx waited the full 2 s for a stopped replica; if Docker DNS changed during that wait, it could not retry | Connect timeout to the replicas lowered to 500 ms |
| The status page could not show one replica down | The normal events route retries on the other replica, so the check always passed | Separate health route per replica with no retry |
| After a Docker restart the 429 panel showed "No data" | The exporter kept its read position on disk, but the log is in memory. The new log file had the same inode, so the exporter waited at the old position | The exporter's `/tmp` is now in memory too, so both reset together (PR #22) |

## 5. Testing and measurements

| Test | Target | Result | Details |
|---|---|---|---|
| Failover: stop event-1 during a k6 load test (20 requests/s for 90 s) | under 1% failed | **PASS: 0 of 1800 failed**, p95 12.8 ms | `docs/net03/` |
| Gateway overhead: direct to the service vs through nginx | under 5 ms added | **PASS: 0.30 ms** (median 0.36 ms direct, 0.66 ms through nginx) | `docs/net09/gateway-latency-report.md` |
| TLS scan (testssl.sh) | TLS 1.2+ only, no known weaknesses | **PASS**: only TLS 1.2/1.3, strong ciphers, no vulnerabilities found | `docs/net09/tls-report.md` |
| Port scan (nmap, all 65535 ports) | only 80 and 443 open | **PASS**: only 80 and 443 open | `docs/net06/` |
| Login flood (1200 requests at 40/s) | extra requests blocked with 429 | **PASS: 1036 blocked**, 164 allowed (limit allows up to 191), a normal request 3 s later works | `docs/sec09/` |
| HTTP to HTTPS | 301 | **PASS**: 301 to `https://localhost/` | checked with curl |
| Security headers | on every response | **PASS**: all 6 present, no nginx version shown | checked with curl |
| Body limit | 413 above 1 MB | **PASS**: a 2 MB request returns 413 | checked with curl |
| Memory of the whole stack | under 4 GB | **PASS**: 412 MiB at rest, 414 MiB during a login flood | `docker stats` |

In Grafana the login flood shows as a clear 429 peak of about 30 blocked requests per second, while only about 5 per second reach the auth service.

## 6. Limitations and future work

- **Self-signed certificate.** Browsers show a warning and the TLS scan gives grade T only because of the certificate. With a real domain, a free certificate (for example Let's Encrypt) removes both.
- **Port scan only on the laptop.** The scan was run against the WSL address, not the laptop's network address. The scan from another machine against the demo server will be done once the demo server is live.
- **Login is not built yet** (auth returns 501), so the flood test proves the gateway limit, not a real login. It should be run again when login works.
- **Database and cache** have no live check on the status page yet.
- **One gateway.** nginx itself is a single point of failure. A second gateway, or Kubernetes with an ingress controller, would remove it.
- **Behind another proxy** (for example Cloudflare for hosting), nginx would see the proxy's address instead of the visitor's, so the per-IP rate limit needs the real client IP setting first.
