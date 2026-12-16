#!/usr/bin/env bash
# Called by CI for the frontend (DEV-07). Runs lint, tests and the production
# build of the React + Vite app, so a broken build fails the pull request.
# Until the React app exists (no package.json yet), there is nothing to test.
set -euo pipefail
if [ ! -f package.json ]; then
  echo "No package.json yet (placeholder frontend), skipping frontend tests"
  exit 0
fi
if [ -f package-lock.json ]; then npm ci; else npm install; fi
npm run lint --if-present
npm test --if-present   # Vitest and Jest run once, without watch mode, because CI=true
npm run build
