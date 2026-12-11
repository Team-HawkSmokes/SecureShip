#!/usr/bin/env bash
# Kills an event replica and times how long until Docker has it healthy again
# (guide section 11, target < 30 s). Run on the machine where compose runs.
#
#   ./loadtest/recovery-time.sh event-1
set -euo pipefail
SVC="${1:-event-1}"
cid="$(docker compose ps -q "$SVC")"
echo "Killing $SVC ($cid) with SIGKILL (same exit code 137 as an OOM kill)"
start=$(date +%s.%N)
docker kill --signal KILL "$cid" >/dev/null
# Wait for the restart policy to bring it back, then for its health check.
sleep 1
while [[ "$(docker inspect -f '{{.State.Health.Status}}' "$cid" 2>/dev/null)" != "healthy" ]]; do sleep 0.5; done
end=$(date +%s.%N)
awk -v s="$start" -v e="$end" -v n="$SVC" 'BEGIN { printf "%s recovered in %.1f s\n", n, e - s }'
