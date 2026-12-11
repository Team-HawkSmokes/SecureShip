#!/usr/bin/env bash
# Called by CI. Installs dependencies and runs the unit tests.
set -euo pipefail
if [ -f package-lock.json ]; then npm ci; else npm install; fi
npm test
