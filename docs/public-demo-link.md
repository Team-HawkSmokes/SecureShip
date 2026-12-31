# Public demo link (Cloudflare Tunnel)

Shares the SecureShip stack that runs on a laptop as a public `https://….trycloudflare.com`
link, for the demo. Anyone can open it from a phone, with a real certificate (no browser
warning). No Cloudflare account, domain, router setting or open port is needed.

## Start and stop

With the stack running (`docker compose up -d`):

```
docker compose --profile tunnel up -d tunnel
docker compose logs tunnel          # the link is in the box "Your quick Tunnel has been created!"
```

PowerShell, only the link:

```
docker compose logs tunnel | Select-String trycloudflare.com
```

Stop it (the link stops working at once):

```
docker compose --profile tunnel stop tunnel
```

A plain `docker compose up -d` and the deploy script never start the tunnel (it is in the
`tunnel` profile), so the link only exists while someone turns it on.

## How it works

```
visitor --HTTPS (Cloudflare certificate)--> Cloudflare --outgoing tunnel--> tunnel container
        --HTTPS on tunnel_net--> nginx (gateway) --> frontend / auth / event-1 / event-2
```

- The `tunnel` container (`cloudflare/cloudflared`) opens an **outgoing** connection to
  Cloudflare. No port is published, so the port scan (NET-06) still shows only 80 and 443.
- It sits on its own network `tunnel_net` (172.31.255.0/28) with the fixed address
  172.31.255.10. Only nginx is on that network too.
- The hop from the tunnel to nginx uses our self-signed certificate, so that hop is started
  with `--no-tls-verify`. It never leaves the Docker network.

## Security settings in the gateway (`gateway/nginx.conf`)

| Without them | Setting |
|---|---|
| Every visitor would reach nginx from the tunnel's private address, so **Grafana's private-network allow-list would let the whole internet in** | `/grafana/` returns 404 for every request that came through the tunnel (`$via_tunnel`). Grafana stays reachable on `https://localhost/grafana/` and the team Wi-Fi only. |
| All visitors would share **one login rate limit** (5 requests per second for the whole audience), and the access log would show only the tunnel's address | For requests from 172.31.255.10 only, nginx takes the visitor's IP from the `CF-Connecting-IP` header (`set_real_ip_from` + `real_ip_header`). The login limit and the logs then work per visitor, as they do locally. Requests from anywhere else cannot set the visitor IP with that header. |

## Check after starting

| Check | Expected |
|---|---|
| Open the link on a phone (mobile data) | SecureShip loads, no certificate warning |
| `<link>/#/status` | All services checked from outside |
| `<link>/grafana/` | 404 |
| `https://localhost/grafana/` on the laptop | Grafana login, as before |

## Limits

- The link changes every time the tunnel starts, and works only while the laptop is on.
- Cloudflare Quick Tunnels have no uptime guarantee and allow up to 200 requests in flight;
  they are meant for testing and demos, not production. For an always-online site, run the
  same stack on a cloud server (see `deploy-vm.yml` and `scripts/vm-setup.sh`).
- The tunnel container's address (172.31.255.10) is set in both `docker-compose.yml` and
  `gateway/nginx.conf`. Change both together.
