# Port scan report (NET-06)

**Task:** NET-06 (Task Allocation v2): nmap check of the server. **Done when:** nmap shows only 80 and 443 open.

**Result on the team laptop: PASS.** Of all 65,535 TCP ports, only 80 and 443 are open, and both are answered by the gateway (nginx). Every other port is closed.

**Demo server:** still to do. Auto deploy (DEV-09) was not active yet on 24 Dec (all Deploy runs skipped), so the demo server was not running. Once it is, run the same check from another machine (see below) and add the result here.

## Result (team laptop, 24 Dec 2026)

| Port | State | Service |
|---|---|---|
| 80/tcp | open | http, nginx (redirects to HTTPS) |
| 443/tcp | open | ssl/http, nginx (the gateway) |
| all other 65,533 TCP ports | closed | |

Not reachable from outside, as intended: Postgres (5432), Redis (6379), Grafana (3001), Prometheus (9090), Alertmanager (9093), auth (8000), event-1 and event-2 (8080), frontend (3000) and the nginx log exporter (9598). nginx shows no version number (`server_tokens off`).

Full nmap output: [`nmap-laptop.txt`](nmap-laptop.txt)

## How it was tested

| | |
|---|---|
| Date | 24 Dec 2026 |
| Setup | Full stack on the latest main with `docker compose up -d --build` (all services healthy), team laptop (Windows 11, WSL2 Ubuntu 24.04, Docker) |
| Tool | Nmap 7.94 |
| Target | 172.22.139.197, the machine's main network address (not 127.0.0.1), so the scan sees what other machines can reach |
| Command | `nmap -Pn -p- -sV -T4 172.22.139.197` (all 65,535 TCP ports, with service names) |

The same check is in [`scripts/port-scan.sh`](../../scripts/port-scan.sh). It scans all TCP ports, prints the open ones and says PASS only when exactly 80 and 443 are open; otherwise it says FAIL and names the extra ports.

## Why only 80 and 443 are open

In `docker-compose.yml`, only the gateway (`nginx`) publishes ports to the host: `80` and `443`. Every other service has no `ports:` entry, so it can only be reached by other containers. The app services, Postgres, Redis and the monitoring services sit on `internal_net`, which is `internal: true` (no route to or from the internet). The gateway is the only service on both `public_net` and `internal_net`.

## Demo server check (to do after DEV-09)

From another machine on the same network as the demo server:

```
./scripts/port-scan.sh <demo-server-ip>
```

Expected: `Result: PASS (only 80,443 open, NET-06)`. Add the output to this folder and the result to this report.

Limitation of the laptop result: the scan ran on the same machine as the stack, against its network address. It shows which ports listen on the network, but not the effect of any firewall between machines. The demo server check from another machine covers that.
