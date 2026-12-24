# Megha — Events & Booking handoff (21 December 2026)

Base: main commit 054089fbfa523cdbcc309764651aa7075a5b8980.
Scope: ALL-01, ALL-02, EVT-01, EVT-03, EVT-04, EVT-07.

## Run locally

Use the project's existing PostgreSQL 16 Docker Compose setup and .env file.
The event service now requires DATABASE_URL and migrates the shared schema on
startup. Use `docker compose up -d --build postgres event-1 event-2` from the
root, with the normal Compose environment configured. Do not delete Docker
volumes to migrate an existing database. Auth must be integrated by its owner.
For a standalone Node/DB setup:

```sh
cd event-service
npm ci
# Set DATABASE_URL and JWT_SECRET securely via the shell/environment.
npm run migrate
npm start
```

## Reproduce the race and integration checks

Create a dedicated, empty PostgreSQL database named `secureship_test` (not the
shared demo/production database). Set TEST_DATABASE_URL to its connection
string. The following creates two local HTTP app instances with independent
pools, 50 disposable fixture users and 10 single-seat events. It generates a
random test JWT secret, tests authenticated requests, and removes its fixture
rows on completion. It does not depend on the auth placeholder service.

```sh
cd event-service
npm ci
npm test
# Set TEST_DATABASE_URL in the shell first.
npm run race
```

For PowerShell, set `$env:TEST_DATABASE_URL` to the dedicated test DB URI and
then run the same npm commands. Don't commit the URI or any secret.

## Results verified on December 21

Execution: Node 24.24.0; real PostgreSQL 16.13; two local HTTP app instances,
independent connection pools, one shared DB. This is a concurrency test, not
a live Docker/nginx failover or full auth/ticket integration test.

- Node test suite: 9/9 passing (5 HTTP smoke tests and 4 service/validation tests).
- Concurrent schema migration, SQL seat bounds, list exclusion/sort/page,
  detail/404, missing/invalid/expired JWT, closed event: PASS.
- Booking 201, unique code/PNG response, duplicate 409, direct DB unique
  constraint, owner-only cancellation, simultaneous repeat cancellation and
  seat restore, no-rebooking policy: PASS.
- Each of ten independent last-seat events had 50 simultaneous requests.
  Each run returned one 201 CONFIRMED, 49 409 SOLD_OUT, zero remaining seats,
  and exactly one confirmed booking row. Aggregate: 10 confirmed, 490 sold out,
  0 oversells over 500 HTTP requests.

| Run | Confirmed | Sold out | Seats remaining | Result |
|---|---:|---:|---:|---|
| 1 | 1 | 49 | 0 | PASS |
| 2 | 1 | 49 | 0 | PASS |
| 3 | 1 | 49 | 0 | PASS |
| 4 | 1 | 49 | 0 | PASS |
| 5 | 1 | 49 | 0 | PASS |
| 6 | 1 | 49 | 0 | PASS |
| 7 | 1 | 49 | 0 | PASS |
| 8 | 1 | 49 | 0 | PASS |
| 9 | 1 | 49 | 0 | PASS |
| 10 | 1 | 49 | 0 | PASS |

## Before merging

- Get ALL-01 approval in the team channel.
- Ask Navod to confirm JWT format/schema and integrate the real shared middleware.
- Ask Pasindu to connect cache invalidation, seed and ticket routes (see API contract).
- Ask Sandeep to remove simulated success for failed network booking.
- Run Docker/gateway CI, real register/login/booking and ticket flow with the team.
  Existing /health remains liveness-only; DB health is not yet monitored here.
- Open a feature PR for review. Do not merge directly to main.

The no-rebooking and route choices are proposals until approved.
