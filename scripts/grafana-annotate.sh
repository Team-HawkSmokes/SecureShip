#!/usr/bin/env bash
# Adds a marker (Grafana annotation) to every dashboard graph, e.g. after a
# deploy or a rollback, so the demo can show "deploy here -> no errors".
# Called by rolling-deploy.sh; can also be run by hand from the deploy folder:
#
#   ./scripts/grafana-annotate.sh deploy   "Deployed a1c9e2f: Add booking page"
#   ./scripts/grafana-annotate.sh rollback "Rolled back to 9f3e1b2"
#
# Reads the Grafana login and HTTPS port from .env and talks to Grafana through
# the gateway. Never fails the caller: if Grafana is unreachable, it only warns.
set -uo pipefail
TAG="${1:?usage: grafana-annotate.sh <deploy|rollback> <text>}"
TEXT="${2:-}"
cd "$(dirname "$0")/.."

env_value() { grep -E "^$1=" .env 2>/dev/null | tail -n1 | cut -d= -f2-; }
USER_="$(env_value GRAFANA_ADMIN_USER)"; PASS="$(env_value GRAFANA_ADMIN_PASSWORD)"
PORT="$(env_value HTTPS_PORT)"; PORT="${PORT:-443}"
if [[ -z "$USER_" || -z "$PASS" ]]; then echo "grafana-annotate: no Grafana login in .env, skipped"; exit 0; fi

# JSON-safe text: first line only, backslashes and quotes escaped, max 200 chars.
SAFE="$(printf '%s' "$TEXT" | head -n1 | tr -d '\r' | cut -c1-200 | sed 's/\\/\\\\/g; s/"/\\"/g')"
BODY="{\"time\": $(date +%s)000, \"tags\": [\"$TAG\"], \"text\": \"$SAFE\"}"

# -k: the gateway uses a self-signed certificate. The login goes in a curl config
# on stdin, so the password never shows up in the process list.
if printf 'user = "%s:%s"\n' "$USER_" "$PASS" | curl -fsS -k --max-time 5 -K - \
     -H 'Content-Type: application/json' -X POST \
     -d "$BODY" "https://localhost:$PORT/grafana/api/annotations" >/dev/null; then
  echo "grafana-annotate: added '$TAG' marker"
else
  echo "grafana-annotate: could not reach Grafana, marker skipped (deploy not affected)"
fi
exit 0
