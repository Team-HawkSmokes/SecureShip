# SecureShip

A small event-ticketing app wrapped in real-world delivery infrastructure:
CI/CD, security gates, an Nginx gateway, segmented networks, monitoring and
self-healing containers. See `docs/` for the project guide.

## Run it locally

Needs Docker with Compose v2.

```bash
cp .env.example .env      # then change the passwords
make up                   # or: docker compose up -d --build
make ps                   # every service should say (healthy)
```

The first start creates a self-signed TLS certificate in `gateway/certs/` (`make up`
runs `gateway/gen-cert.sh`; a plain `docker compose up` uses the one-off `certs` job).
It is never committed.

- App: https://localhost (the browser warns about the self-signed certificate; that is expected). http://localhost redirects to HTTPS.
- If ports 80/443 are taken, set `HTTP_PORT=8080` and `HTTPS_PORT=8443` in `.env` and open https://localhost:8443 directly (the redirect always points to port 443).
- Grafana: https://localhost/grafana/ (login from `.env`; only reachable from this machine or a private network)
- Try failover: `docker compose stop event-1`, then `curl -ik https://localhost/api/events` — the `X-Served-By` header shows event-2 answering.
- Try self-healing: `make recovery`

## Current status: skeleton

Backend: **Node.js 22 + Express 5** (decided on day 1).

`auth-service/` and `event-service/` are Express skeletons with `/health`,
`/metrics` (prom-client), the standard error format, graceful shutdown and
tests (`npm test`, Node's built-in runner). The event service returns mock data
from the API contract. `frontend/` is a placeholder page served by an
unprivileged nginx on port 3000, shaped like the final React + Vite image.

Each owner builds on these and keeps these rules:

| Rule | Why |
|---|---|
| Same port (auth 8000, event 8080, frontend 3000) | nginx, Prometheus and compose expect it |
| `GET /health` returns 200 `{"status":"ok"}` | Docker health checks and the rolling deploy wait on it |
| Keep `src/metrics.js` and the `http_requests_total` metric | dashboards and the error-rate alert |
| Keep the SIGTERM handler in `src/server.js` | in-flight requests finish during a rolling deploy |
| Commit `package-lock.json`, then switch the Dockerfile to `npm ci --omit=dev` | reproducible builds, and Trivy scans exact versions |
| Run as the `node` user (already set) | security |

Work on a service without Docker: `cd event-service && npm install && npm run dev`.

## Layout and owners

```
auth-service/        SE #1
event-service/       SE #2 (+ SE #3 cache/tickets)
frontend/            UI/UX
gateway/             Network (Suvethika)    nginx.conf, gen-cert.sh, certs/ never committed
monitoring/          DevOps                 Prometheus, alert rules, Alertmanager, Grafana dashboards
security/            Security (Navod)       threat model, scan reports, ZAP config
loadtest/            DevOps                 k6 downtime test, recovery-time script
scripts/             DevOps                 rolling-deploy.sh, vm-setup.sh (for a cloud VM later)
.github/workflows/   DevOps + Navod
docker-compose.yml   DevOps + Suvethika
```

## Pipeline

`ci.yml` on every PR and push to main:
Semgrep + secret scan → per service: tests → build → **Trivy (CRITICAL fails the build)** → push to GHCR (main only).

`deploy.yml` after CI passes on main runs **on the demo laptop** (self-hosted runner):
copy config to the deploy folder → `scripts/rolling-deploy.sh <sha>`:
frontend, auth, then event-2, wait healthy, then event-1. A failed health check rolls everything back to the last good tag.
**Manual rollback:** Actions → Deploy → Run workflow → older commit SHA.

Note: auth and frontend have one replica each, so they blip for a few seconds during a deploy.
Only the event service is zero-downtime, which matches the guide.

`deploy-vm.yml` is the same deploy over SSH to a cloud VM. It is parked (manual trigger only) until the team has one.

### GitHub setup checklist

- [ ] Create the repo (**private** is strongly recommended, see the runner note below) and push this skeleton to `main`
- [ ] Branch protection on `main`: require a PR, 1 review, passing CI checks
- [ ] Settings → Actions → General → "Require approval for all outside collaborators" for fork PRs
- [ ] Register the self-hosted runner (next section)
- [ ] If the repo is under an **organization**, gitleaks-action needs a free `GITLEAKS_LICENSE` secret (gitleaks.io)

## Local deployment (no cloud VM)

**Quick path:** follow [docs/demo-server-setup.md](docs/demo-server-setup.md) and run `scripts/setup-demo-laptop.sh`. The steps below explain what it does.

The guide allows "one cloud VM (or a local machine)". We use one team laptop as
the "server". Pick the laptop that will be used for the demo.

**Requirements:** Linux, macOS, or Windows with WSL2 (run everything inside WSL),
Docker with Compose v2, `rsync` and `curl`.

1. On GitHub: repo → Settings → Actions → Runners → **New self-hosted runner**, and follow the commands it shows.
   When `./config.sh` asks for labels, enter `secureship-demo`.
2. Run it as a service so it survives reboots: `sudo ./svc.sh install && sudo ./svc.sh start`
   (macOS: `./svc.sh install && ./svc.sh start`). The runner's user must be in the `docker` group.
3. Create the deploy folder and its real `.env`:
   ```bash
   mkdir -p ~/secureship-deploy/gateway/certs
   cp .env.example ~/secureship-deploy/.env    # then set real passwords
   ./gateway/gen-cert.sh ~/secureship-deploy/gateway/certs
   # teammates on the same Wi-Fi: also add the laptop's LAN IP to the certificate
   # CERT_SAN="IP:<laptop-LAN-IP>" FORCE=1 ./gateway/gen-cert.sh ~/secureship-deploy/gateway/certs
   ```
4. Turn auto-deploy on: repo **Settings → Secrets and variables → Actions → Variables → New repository variable**, name `DEPLOY_ENABLED`, value `true`. Until then, merges do not deploy.
5. Merge something to `main`. CI builds and pushes the images, then Deploy runs on the laptop.
   Open https://localhost (or `https://<laptop-LAN-IP>` from a teammate's machine on the same Wi-Fi).

**Why this is safe:** the runner opens an outbound connection to GitHub, so the laptop needs no public IP, open ports or SSH.

**Runner security note:** a self-hosted runner executes workflow code on that laptop.
Keep the repo private, or at least require approval for fork PRs, so nobody outside the team can run code on it.

**Demo tip:** the laptop must be on and online for deploys to happen. If you want a public URL later,
a tunnel (e.g. Cloudflare Tunnel) in front of nginx works without opening ports.

## Cloud VM (later, optional)

If a cloud VM turns up: run `scripts/vm-setup.sh` on it, add the secrets listed at the top of
`deploy-vm.yml`, re-enable its `workflow_run` trigger and remove the one in `deploy.yml`.

## Things worth knowing

- **Only nginx publishes ports.** `internal_net` is `internal: true`, so app containers have no route to the internet at all. Alertmanager also joins `egress_net` because it has to reach Discord/Slack.
- **Container IPs change on redeploy.** nginx re-resolves names through Docker DNS (`resolver 127.0.0.11`), and the deploy script reloads nginx after each service as a backup.
- **Docker bypasses host firewalls (ufw)** for published ports. Only nginx publishes anything, so that's fine, but say so in the security report.
- **TLS locally** uses a self-signed certificate in `gateway/certs/` (Suvethika), made by `gateway/gen-cert.sh`. Browsers will warn; that is expected without a real domain.
- Event replicas have a 256 MB memory limit so the OOM crash scenario (exit 137) is realistic.

## Gateway (Network)

`gateway/nginx.conf`, guide sections 3 and 4.

| Path | Goes to | Rules |
|---|---|---|
| `http://` (port 80) | redirect to `https://` | only `/nginx-health` answers on 80 (Docker health check) |
| `/` | frontend:3000 | |
| `/api/auth/login` | auth:8000 | 5 requests per second per IP, burst 10, then **429** |
| `/api/auth/` (other) | auth:8000 | |
| `/api/events`, `/api/tickets/` | event-1 and event-2, round robin | 3 failures = replica skipped for 30 s; a failed request is retried once on the other replica (a booking is never sent twice) |
| `/api/health/event-1`, `/api/health/event-2` | only that replica's `/health` | for the status page (NET-08): 200 when that replica is up, 503 when it is down; no retry on the other replica |
| `/grafana/` | grafana:3001 | only from this machine and private networks (10/8, 172.16/12, 192.168/16) |
| any `.../metrics` | blocked (404) | Prometheus scrapes the services directly on `internal_net` |

- TLS 1.2 and 1.3 only, HTTP/2, no nginx version in headers. Request bodies over 1 MB get **413**.
- Security headers on every response: HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` and a strict `Content-Security-Policy` (scripts, styles and fonts only from this site, no inline code; images also as `data:` for the QR code). Grafana gets a looser policy because it needs inline scripts.
- Errors made by the gateway use the API error format: 413 `PAYLOAD_TOO_LARGE`, 429 `TOO_MANY_REQUESTS`, and 503 `SERVICE_UNAVAILABLE` when no API replica answers.
- Access log line: time, client IP, method and path, status, upstream address, response times and a request ID. The same ID is sent to the services as `X-Request-ID`.
- Gateway metrics (NET-07): nginx also writes a small JSON log (status and route) to an in-memory volume. The `nginx-log-exporter` service (Vector) turns it into `nginx_requests_total{status, route}`, Prometheus scrapes it (job `nginx`), and the Grafana dashboard shows **Gateway responses per second by status** and **Rate-limited requests (429 per second)**. Try it: run a login flood (`for i in $(seq 50); do curl -sk -o /dev/null -X POST https://localhost/api/auth/login & done`) and watch the 429 panel.
- Services get the real client IP in `X-Real-IP` / `X-Forwarded-For` (a value sent by the client is replaced). Express needs `app.set('trust proxy', 1)` to use it.
- If a tunnel (e.g. Cloudflare Tunnel) is added later, every request comes from the tunnel's IP: the rate limit would then apply to all users together and the Grafana allow-list would let everyone in, so both need changing first.
