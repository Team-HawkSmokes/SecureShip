#!/usr/bin/env bash
# Self-healing test (DEV-14, NFR-AV-03: back to healthy within 30 s).
# Crashes the Node process inside a service with SIGKILL, the same way an
# out-of-memory kill ends it (exit code 137), and times how long Docker takes
# to restart the container and its health check to pass again.
#
#   ./loadtest/recovery-time.sh event-1 5      # service, number of runs
#
# Why not "docker kill"? Docker treats that as a manual stop, and the restart
# policy deliberately does not bring a manually stopped container back.
set -euo pipefail
SVC="${1:-event-1}"
RUNS="${2:-5}"
total=0
for i in $(seq 1 "$RUNS"); do
  cid="$(docker compose ps -q "$SVC")"
  restarts="$(docker inspect -f '{{.RestartCount}}' "$cid")"
  start=$(date +%s.%N)
  docker exec "$cid" pkill -9 node
  # Wait until Docker has restarted it, then until the health check passes.
  until [[ "$(docker inspect -f '{{.RestartCount}}' "$cid")" -gt "$restarts" ]]; do sleep 0.2; done
  until [[ "$(docker inspect -f '{{.State.Health.Status}}' "$cid")" == "healthy" ]]; do sleep 0.2; done
  end=$(date +%s.%N)
  secs=$(awk -v s="$start" -v e="$end" 'BEGIN { printf "%.1f", e - s }')
  total=$(awk -v t="$total" -v x="$secs" 'BEGIN { print t + x }')
  echo "Run $i: $SVC recovered in $secs s"
  sleep 5
done
awk -v t="$total" -v n="$RUNS" -v s="$SVC" 'BEGIN { printf "Average for %s over %d runs: %.1f s (target < 30 s)\n", s, n, t / n }'
