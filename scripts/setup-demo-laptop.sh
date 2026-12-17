#!/usr/bin/env bash
# One-time setup of the demo laptop (DEV-08). Run it inside WSL Ubuntu (or any
# Linux) on the laptop that will run SecureShip for the demo:
#
#   ./scripts/setup-demo-laptop.sh <runner-registration-token>
#
# Get the token on GitHub: repo Settings -> Actions -> Runners ->
# New self-hosted runner -> Linux, copy the value after "--token" (valid 1 hour).
#
# What it does (safe to run again; it skips what is already done):
#   1. checks Docker, Compose, rsync, curl and openssl
#   2. creates ~/secureship-deploy with a real .env (random passwords and JWT secret)
#   3. creates the self-signed TLS certificate (add the LAN IP with CERT_SAN=...)
#   4. installs the GitHub Actions runner with the label "secureship-demo"
#      and runs it as a service if systemd is available
# Afterwards: turn auto-deploy on (see the last lines it prints).
set -euo pipefail

TOKEN="${1:-}"
REPO_URL="https://github.com/Team-HawkSmokes/SecureShip"
OWNER="team-hawksmokes"                       # GHCR names are lowercase
DEPLOY_DIR="${DEPLOY_DIR:-$HOME/secureship-deploy}"
RUNNER_DIR="${RUNNER_DIR:-$HOME/actions-runner}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

ok()   { echo "  [ok]   $*"; }
todo() { echo "  [todo] $*"; }
fail() { echo "  [fail] $*"; exit 1; }

echo "1. Checking tools"
command -v docker >/dev/null || fail "docker not found. Install Docker Desktop and enable WSL integration for this distro (Settings -> Resources -> WSL integration)."
docker info >/dev/null 2>&1 || fail "Docker is installed but not reachable. Start Docker Desktop, or add yourself to the docker group: sudo usermod -aG docker \$USER (then log out and in)."
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 not found."
for t in rsync curl openssl tar; do
  command -v "$t" >/dev/null || fail "$t not found. Install it: sudo apt-get update && sudo apt-get install -y $t"
done
ok "docker, compose, rsync, curl, openssl"

echo "2. Deploy folder: $DEPLOY_DIR"
mkdir -p "$DEPLOY_DIR/gateway/certs"
if [[ -f "$DEPLOY_DIR/.env" ]]; then
  ok ".env already exists (left unchanged)"
else
  umask 077
  cat > "$DEPLOY_DIR/.env" <<ENV
# Real secrets for the demo laptop. Never commit or share this file.
REGISTRY=ghcr.io/$OWNER
IMAGE_TAG=latest
HTTP_PORT=80
HTTPS_PORT=443
POSTGRES_USER=secureship
POSTGRES_PASSWORD=$(openssl rand -hex 16)
POSTGRES_DB=secureship
JWT_SECRET=$(openssl rand -hex 32)
GRAFANA_ADMIN_USER=admin
GRAFANA_ADMIN_PASSWORD=$(openssl rand -hex 12)
ENV
  umask 022
  ok "created .env with random passwords and a 64-character JWT secret (chmod 600)"
  todo "save the Grafana password somewhere safe: grep GRAFANA_ADMIN_PASSWORD $DEPLOY_DIR/.env"
fi

echo "3. TLS certificate"
if [[ -s "$DEPLOY_DIR/gateway/certs/server.crt" ]]; then
  ok "certificate already exists"
else
  "$REPO_ROOT/gateway/gen-cert.sh" "$DEPLOY_DIR/gateway/certs"
  ok "self-signed certificate created"
fi
[[ -n "${CERT_SAN:-}" ]] || todo "for teammates on the same Wi-Fi, recreate it with the laptop's LAN IP:
         CERT_SAN=\"IP:<laptop-LAN-IP>\" FORCE=1 $REPO_ROOT/gateway/gen-cert.sh $DEPLOY_DIR/gateway/certs"

echo "4. GitHub Actions runner: $RUNNER_DIR"
mkdir -p "$RUNNER_DIR" && cd "$RUNNER_DIR"
if [[ -f .runner ]]; then
  ok "runner already configured"
else
  [[ -n "$TOKEN" ]] || fail "no registration token given. Usage: $0 <token> (see the top of this script)."
  if [[ ! -f config.sh ]]; then
    VERSION="$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p')"
    [[ -n "$VERSION" ]] || fail "could not find the latest runner version"
    curl -fsSL -o runner.tgz "https://github.com/actions/runner/releases/download/v$VERSION/actions-runner-linux-x64-$VERSION.tar.gz"
    tar xzf runner.tgz && rm runner.tgz
    ok "downloaded runner $VERSION"
  fi
  ./config.sh --unattended --replace --url "$REPO_URL" --token "$TOKEN" \
              --name "secureship-demo" --labels "secureship-demo" --work _work
  ok "runner registered with label secureship-demo"
fi
if [[ "$(ps -p 1 -o comm= 2>/dev/null)" == "systemd" ]]; then
  if ! sudo ./svc.sh status >/dev/null 2>&1; then sudo ./svc.sh install "$USER"; fi
  sudo ./svc.sh start >/dev/null 2>&1 || true
  ok "runner runs as a service (starts with the laptop)"
else
  todo "systemd is off in this WSL distro, so the runner cannot run as a service. Either:
         - enable it: add [boot] systemd=true to /etc/wsl.conf, run 'wsl --shutdown' in PowerShell, then run this script again, or
         - keep a terminal open with: cd $RUNNER_DIR && ./run.sh"
fi

cat <<NEXT

Done. Last steps:
  1. GitHub -> repo Settings -> Actions -> Runners: "secureship-demo" should be Idle (green).
  2. Turn auto-deploy on:  gh variable set DEPLOY_ENABLED --body true --repo Team-HawkSmokes/SecureShip
     (or Settings -> Secrets and variables -> Actions -> Variables -> New repository variable)
  3. First deploy: Actions -> Deploy -> Run workflow -> tag = the latest commit SHA on main
     (later deploys happen by themselves after every merge to main)
  4. Open https://localhost on this laptop.
NEXT
