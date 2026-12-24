#!/usr/bin/env bash
# Port scan check (NET-06): from outside, only the gateway's ports 80 and 443
# may be open. Postgres, Redis, Grafana, Prometheus, Alertmanager, the app
# services and the log exporter must only be reachable inside Docker.
#
# Usage:  ./scripts/port-scan.sh [target]
#   target: the server's IP or name. Default: this machine's main address
#   (first one from hostname -I), which is what another machine would reach.
# Run it from another machine for the demo server check.
# Needs nmap (Ubuntu: sudo apt-get install -y nmap). Scans all 65,535 TCP ports.
set -euo pipefail

TARGET="${1:-$(hostname -I | awk '{print $1}')}"
EXPECTED="${EXPECTED:-80,443}"
OUT_DIR="${OUT_DIR:-/tmp/net06}"
command -v nmap >/dev/null || { echo "nmap is not installed (Ubuntu: sudo apt-get install -y nmap)"; exit 1; }
[[ -n "$TARGET" ]] || { echo "No target address found; pass one: ./scripts/port-scan.sh <ip>"; exit 1; }

mkdir -p "$OUT_DIR"
report="$OUT_DIR/nmap-$TARGET.txt"
echo "Scanning all TCP ports on $TARGET (takes about 15 to 60 seconds)..."
# -Pn: scan even if ping is blocked. -p-: all 65,535 ports. -sV: name what answers.
nmap -Pn -p- -sV -T4 -oN "$report" -oG "$OUT_DIR/nmap-$TARGET.gnmap" "$TARGET" >/dev/null

open="$(grep -o '[0-9]*/open/tcp' "$OUT_DIR/nmap-$TARGET.gnmap" | cut -d/ -f1 | sort -n | paste -sd, - || true)"
echo
grep -E '^(PORT|[0-9]+/tcp)|Not shown' "$report" || true
echo
echo "Open ports:     ${open:-none}"
echo "Allowed ports:  $EXPECTED"
echo "Full report:    $report"
if [[ "$open" == "$EXPECTED" ]]; then
  echo "Result: PASS (only $EXPECTED open, NET-06)"
else
  echo "Result: FAIL (open ports differ from $EXPECTED, NET-06)"; exit 1
fi
