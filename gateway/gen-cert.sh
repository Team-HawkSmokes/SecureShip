#!/usr/bin/env bash
# Creates the self-signed TLS certificate nginx uses (guide 6: self-signed for local).
# Browsers will warn about it; that is expected without a real domain.
# The files are secrets: gateway/certs/* is in .gitignore, never commit them.
#
#   ./gateway/gen-cert.sh                                  -> gateway/certs/
#   ./gateway/gen-cert.sh ~/secureship-deploy/gateway/certs  (demo laptop)
#   CERT_SAN="IP:192.168.1.20" ./gateway/gen-cert.sh       also valid for a LAN IP
#   FORCE=1 ./gateway/gen-cert.sh                          replace an existing one
set -euo pipefail

DIR="${1:-$(cd "$(dirname "$0")" && pwd)/certs}"
mkdir -p "$DIR"

if [[ -f "$DIR/server.crt" && -f "$DIR/server.key" && "${FORCE:-0}" != "1" ]]; then
  echo "Certificate already exists in $DIR (use FORCE=1 to replace it)"
  exit 0
fi

SAN="DNS:localhost,IP:127.0.0.1${CERT_SAN:+,$CERT_SAN}"
# Remove old files first: if the "certs" compose job made them, root owns them.
rm -f "$DIR/server.crt" "$DIR/server.key"
openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 365 \
  -subj "/CN=SecureShip local" -addext "subjectAltName=$SAN" \
  -keyout "$DIR/server.key" -out "$DIR/server.crt" 2>/dev/null
chmod 600 "$DIR/server.key"
chmod 644 "$DIR/server.crt"
echo "Created $DIR/server.crt and server.key (valid 365 days, $SAN)"
