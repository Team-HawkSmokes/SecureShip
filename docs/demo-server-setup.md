# Demo server setup (DEV-08)

One team laptop runs SecureShip for the demo. A GitHub Actions **self-hosted
runner** on it deploys every merge to `main` automatically (rolling update,
rollback if unhealthy). The runner connects *out* to GitHub, so the laptop
needs no public IP, open ports or SSH.

Time needed: about 30 minutes.

## 1. Choose the laptop

| Need | Why |
|---|---|
| Windows 10/11 with **WSL2 + Ubuntu**, or Linux | the deploy scripts are bash |
| **Docker Desktop**, with WSL integration on for Ubuntu (Settings → Resources → WSL integration) | runs the containers |
| **8 GB RAM** or more | the stack needs under 4 GB (NFR-PO-02), plus Windows and a browser |
| Ports **80 and 443 free** | the gateway publishes them (check: `netstat -ano \| findstr ":443"`) |
| Can stay **on and online** during demo week, sleep turned off while plugged in | no deploys happen while it sleeps |

## 2. Run the setup script (in WSL Ubuntu)

```bash
git clone https://github.com/Team-HawkSmokes/SecureShip.git
cd SecureShip
# Token: GitHub → repo Settings → Actions → Runners → New self-hosted runner → Linux,
# copy the value after --token (valid for 1 hour)
./scripts/setup-demo-laptop.sh <token>
```

The script checks the tools, creates `~/secureship-deploy/.env` with random
passwords and a strong JWT secret, creates the TLS certificate and installs the
runner with the label `secureship-demo`. It is safe to run again. Read the
`[todo]` lines it prints.

## 3. Turn deploys on and do the first deploy

1. GitHub → Settings → Actions → **Runners**: `secureship-demo` is **Idle**.
2. Turn auto-deploy on: `gh variable set DEPLOY_ENABLED --body true --repo Team-HawkSmokes/SecureShip`
3. Actions → **Deploy** → Run workflow → `tag` = the latest commit SHA on `main`.
4. Open **https://localhost** on the laptop.

## 4. Check it works (screenshots for the report)

- [ ] Deploy run is green and the smoke test says `Live: <sha>`
- [ ] `docker compose ps` in `~/secureship-deploy`: every container healthy
- [ ] Merge a small change to `main` → it deploys by itself (note the push-to-live time, NFR-OB-02)
- [ ] Rollback test (DEV-10): Deploy → Run workflow with an older SHA → that version is live
- [ ] Self-healing: `powershell -File loadtest\recovery-time.ps1` from the repo (or the `.sh` in WSL)

## Troubleshooting

| Problem | Fix |
|---|---|
| Deploy run "Queued" forever | runner offline: start it (`sudo ./svc.sh start` in `~/actions-runner`, or `./run.sh`) |
| Deploy skipped instantly | `DEPLOY_ENABLED` is not `true` |
| `denied` when pulling images | the job's GHCR login failed: check the repo's Actions permissions allow reading packages |
| Port 80/443 already in use | stop the other program, or set `HTTP_PORT`/`HTTPS_PORT` in `~/secureship-deploy/.env` |
| Teammates get a certificate error for the LAN IP | recreate it with `CERT_SAN="IP:<lan-ip>" FORCE=1 ./gateway/gen-cert.sh ~/secureship-deploy/gateway/certs` |

**Security note:** the runner executes workflow code on this laptop. Keep the
repo private and branch protection on, so only reviewed code reaches `main`.
