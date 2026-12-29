#!/usr/bin/env bash
# Login flood demo (SEC-09, UC-11, NFR-SEC-06): sends far more login requests
# than the gateway allows and checks that the extra ones are blocked with 429.
#
# The gateway allows 5 login requests per second per client IP, with a burst
# of 10 (gateway/nginx.conf). Watch it live in Grafana, dashboard
# "SecureShip", panel "Rate-limited requests (429 per second)".
# Uses a made-up account. Only run it against our own stack.
#
# Usage (stack running):  ./loadtest/login-flood.sh
# Options: RATE=40 requests per second, DURATION=30 seconds,
#          BASE_URL=https://localhost
set -euo pipefail

RATE="${RATE:-40}"; DURATION="${DURATION:-30}"
BASE_URL="${BASE_URL:-https://localhost}"
LIMIT=5; BURST=10          # keep in sync with limit_req in gateway/nginx.conf
URL="$BASE_URL/api/auth/login"
BODY='{"email":"flood-test@example.com","password":"wrong-password"}'

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

# Sends $1 login requests, extra curl options after it; prints status codes.
login() {
  local n="$1"; shift
  curl -sk -o /dev/null -w '%{http_code}\n' --max-time 10 "$@" \
    -H 'Content-Type: application/json' -d "$BODY" "$URL?n=[1-$n]" || true
}

first="$(login 1)"
if [[ "$first" == "000" || -z "$first" ]]; then
  echo "No answer from $URL: start the stack first (docker compose up -d)"; exit 1
fi

total=$((RATE * DURATION))
echo "Login flood: $total requests at up to $RATE per second to $URL"
start="$(date +%s)"
login "$total" --rate "$RATE/s" > "$tmp/codes"
elapsed=$(($(date +%s) - start))

echo; echo "Answers by status code (in ${elapsed} s):"
sort "$tmp/codes" | uniq -c | awk '{ printf "  %s  %6d\n", $2, $1 }'

sent="$(wc -l < "$tmp/codes" | tr -d ' ')"
blocked="$(grep -c '^429$' "$tmp/codes" || true)"
errors="$(grep -cE '^(000|500|502|503|504)$' "$tmp/codes" || true)"
passed=$((sent - blocked - errors))
# Most that may get through: the burst, plus 5 per second (+2 s for rounding).
max=$((BURST + 1 + LIMIT * (elapsed + 2)))
echo; echo "Blocked: $blocked of $sent. Let through: $passed (limit allows up to $max)."

# A normal user must be able to log in again shortly after the flood.
sleep 3
after="$(login 1)"
echo "One normal request 3 s later: $after"
if grep -q '^501$' "$tmp/codes"; then
  echo "Note: 501 means the auth service has no login yet; this run tests the gateway limit only."
fi

echo
if (( sent == total && blocked > 0 && errors == 0 && passed <= max )) && [[ "$after" != "429" && "$after" != "000" ]]; then
  echo "Result: PASS (flood blocked with 429, SEC-09)"
else
  echo "Result: FAIL (SEC-09)"; exit 1
fi
