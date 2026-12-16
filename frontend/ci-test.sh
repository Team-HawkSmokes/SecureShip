#!/usr/bin/env bash
# Called by CI for the frontend (DEV-07). Runs lint, tests and the production
# build of the React + Vite app, so a broken build fails the pull request.
set -euo pipefail
if [ ! -f package.json ]; then
  echo "No package.json yet (placeholder frontend), skipping frontend tests"
  exit 0
fi
if [ -f pnpm-lock.yaml ]; then
  corepack enable
  pnpm install --frozen-lockfile
  pnpm --if-present run lint
  pnpm --if-present run test
  pnpm run build
elif [ -f package-lock.json ]; then
  npm ci
  npm run lint --if-present
  npm test --if-present
  npm run build
else
  npm install
  npm run lint --if-present
  npm test --if-present
  npm run build
fi
