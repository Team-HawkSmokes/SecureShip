#!/usr/bin/env bash
# Gateway latency overhead test (NET-09, NFR-PERF-04: the gateway shall add
# no more than 5 ms median latency compared with calling a service directly).
#
# Sends the same request (GET /api/events/health) many times
#   1. directly to event-1 (http://event-1:8080), and
#   2. through the gateway (https://nginx, TLS, routing, headers, upstream),
# from a small curl container on the internal Docker network, so both paths
# start from the same place. Connections are kept alive, like a browser.
# Runs in rounds that alternate direct and gateway, then compares medians.
#
# Usage (stack running):  ./loadtest/gateway-overhead.sh
# Options: N=500 requests per round, ROUNDS=3
set -euo pipefail
cd "$(dirname "$0")/.."

N="${N:-500}"; ROUNDS="${ROUNDS:-3}"; WARMUP=50; LIMIT_MS=5
IMAGE="curlimages/curl:8.18.0"
DIRECT_URL="${DIRECT_URL:-http://event-1:8080/api/events/health}"
GATEWAY_URL="${GATEWAY_URL:-https://nginx/api/events/health}"

if [[ -z "${CURL:-}" ]]; then
  # The internal network that event-1 is on (e.g. secureship_internal_net).
  cid="$(docker compose ps -q event-1)"
  [[ -n "$cid" ]] || { echo "event-1 is not running: start the stack first (docker compose up -d)"; exit 1; }
  NET="$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' "$cid" | grep internal | head -n1)"
  CURL="docker run --rm --network $NET $IMAGE"
fi

# One curl process per run: WARMUP+N requests on one kept-alive connection;
# prints the time of each request in seconds, without the warm-up ones.
measure() {
  $CURL -sk -o /dev/null -w '%{http_code} %{time_total}\n' "$1?n=[1-$((WARMUP + N))]" \
    | tail -n +$((WARMUP + 1)) \
    | awk '$1 != 200 { bad++ } $1 == 200 { print $2 } END { if (bad) { print "non-200 answers: " bad > "/dev/stderr"; exit 1 } }'
}
# Median and p95 in ms from a list of seconds.
stats() {
  sort -n | awk '{ a[NR] = $1 * 1000 } END {
    med = (NR % 2) ? a[(NR + 1) / 2] : (a[NR / 2] + a[NR / 2 + 1]) / 2
    p95 = a[int(NR * 0.95 + 0.5)]
    printf "%.2f %.2f %d\n", med, p95, NR }'
}

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
echo "Gateway overhead test: $ROUNDS rounds x $N requests per path (after $WARMUP warm-up requests)"
for r in $(seq "$ROUNDS"); do
  measure "$DIRECT_URL"  >> "$tmp/direct"
  measure "$GATEWAY_URL" >> "$tmp/gateway"
  echo "  round $r done"
done

read -r d_med d_p95 d_n < <(stats < "$tmp/direct")
read -r g_med g_p95 g_n < <(stats < "$tmp/gateway")
overhead="$(awk -v g="$g_med" -v d="$d_med" 'BEGIN { printf "%.2f", g - d }')"
echo
printf '%-26s %10s %10s %8s\n' "Path" "median ms" "p95 ms" "count"
printf '%-26s %10s %10s %8s\n' "Direct to event-1" "$d_med" "$d_p95" "$d_n"
printf '%-26s %10s %10s %8s\n' "Through gateway (HTTPS)" "$g_med" "$g_p95" "$g_n"
echo
if awk -v o="$overhead" -v l="$LIMIT_MS" 'BEGIN { exit !(o <= l) }'; then
  echo "Gateway overhead (median): ${overhead} ms -> PASS (limit ${LIMIT_MS} ms, NFR-PERF-04)"
else
  echo "Gateway overhead (median): ${overhead} ms -> FAIL (limit ${LIMIT_MS} ms, NFR-PERF-04)"; exit 1
fi
