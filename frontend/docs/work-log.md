# Frontend work log — 21 December 2026

Branch: `maleesha-test`. Scope: frontend only. No commits, pushes, merges, `.env` edits, or backend changes.

| Task | Completed frontend work | Status |
| --- | --- | --- |
| SAN-01 | Reviewed React/Vite hash routing, navigation/shared layout, nginx SPA fallback, TypeScript, API client and Dockerfile. Tokens remain in memory; authenticated 401 clears the session. Removed network-error demo authentication and account role switching. Replaced inline styles with classes/SVG attributes; gateway CSP unchanged. | Frontend verified; live auth integration blocked. |
| EVT-05 | Real paginated event listing, direct event-detail fetch, loading/error/retry/empty states; booking pending button and synchronous duplicate-request guard; failure messages without invented tickets; confirmed-ticket view and availability reload. Server seat counts are authoritative, without subtracting local tickets twice. Signed-in flow: event card → Book my seat → confirmation (2 clicks). | Frontend implemented and tested with mocked contracts; real booking blocked. |
| EVT-06 | Create/PUT update/DELETE integration uses existing client wrappers, validates fields and capacity, awaits server success, reports errors, refreshes events and confirms deletion. Admin navigation/routes and mutation handlers restrict roles. Removed demo ticket verification. | Frontend prepared; backend writes and final contract agreement blocked. |
| SAN-09 | No usability sessions conducted and no SUS score claimed. Existing task board proposes 30 December 2026; arrange five real participants separately after a working integrated booking flow is available. | Pending separate scheduling; no invitations sent. |

## Dependency blockers for backend coordination

Inspected `auth-service/src/app.js`, `event-service/src/app.js`, frontend API types/wrappers, gateway routes, existing service health tests, task CSV, and project guide §7 (explicitly a draft). No backend implementation was changed. Frontend role checks only control the UI; backend authorization remains mandatory.

- Auth register/login/me, event creation, booking and ticket listing are 501 placeholders. Real student/admin login and bookings cannot be verified end to end.
- Event reads return static mock data rather than database data. Event update/delete are absent (404). Existing frontend PUT/DELETE wrappers were retained; these routes are **prepared assumptions, not agreed implemented endpoints**. Confirm their methods, payload and response shapes with the event owner before production acceptance.
- Current frontend writes use `{title, description, venue, starts_at, capacity}`. The older PDF draft instead uses `{title, date, venue, seats}`. Actual mock reads match `starts_at`, `capacity`, `seats_left`, and paginated `{items,page,size,total}`. Backend owner must freeze the write contract; no alternative endpoints were invented.
- Frontend booking type expects `{ticket_id,ticket_code,qr}`; the PDF draft only specifies `{ticket_id,qr}`. Missing identifiers/QR produce an error, never a fabricated ticket. Confirm QR payload semantics with ticket owner: ticket pass currently encodes returned `qr` as the QR payload.
- Ticket listing frontend expects `ticket_code,status,event_id,qr` (plus event metadata). Draft shape differs. `event_id` is needed to associate tickets with events. Confirm complete ticket schema, including how historical events are retrieved when the catalog excludes past events.
- `/api/auth/me` must supply `id,email,role`; the UI also displays `name`, currently expected by its type. Login accepts the existing `token`/`access_token` fields and retrieves role from `/me`.
- No cancellation or server ticket-verification contract exists. Removed local-only cancellation/verification success. Cancellation is explicitly shown as unavailable.
- Event type/duration are absent from API contracts. Existing adapter uses the prior `Talk` fallback; category filtering cannot reflect real categories until the contract supplies them.
- Status-page historical figures are pre-existing static presentation data. Monitoring ownership was left unchanged; no uptime or SUS measurements are reported here.

## Validation

Final results:

- `pnpm test`: **17 passed**, 2 test files (Vitest + Testing Library/jsdom).
- `pnpm run lint`: **passed**. The repository's lint script is `tsc --noEmit`; it does not run ESLint.
- `pnpm run typecheck`: **passed** (`tsc --noEmit`).
- `pnpm run build`: **passed**. Existing Vite/Figma tooling emits a Node 26 `module.register()` deprecation warning; it did not fail the build.
- `docker build -t secureship-frontend:maleesha-test ./frontend`: **passed**, including frozen-lockfile install and production build on Node 22 Alpine.
- Final image: `nginx -t` **passed**; container HTTP `/health` returned the frontend health JSON, `/` and `/events/42` returned identical app HTML (SPA fallback).
- Production HTML and App.tsx checks found no inline scripts/styles in emitted HTML or React style attributes. Gateway CSP was not changed.
- `git diff --check`: **passed**. Final diff reviewed; branch remains `maleesha-test` and changes are uncommitted.

Tests use mocked HTTP responses and exercise frontend behavior; they do not prove backend authorization, database booking atomicity, gateway behavior, or usability with real users. No real-browser visual/responsive/accessibility audit or full gateway integration session was performed. Existing responsive classes, semantic controls, dialog focus handling and routing focus behavior were retained.

## Changed files

- `frontend/src/App.tsx`: event/admin integration, frontend session and role controls, request states, CSP-compatible rendering.
- `frontend/src/lib/api.ts`: meaningful 501/401/403 responses, expired-session handling, invalid response errors.
- `frontend/src/lib/eventActions.ts`: event adaptation/validation, role guard and synchronous mutation guard.
- `frontend/src/App.test.tsx`, `frontend/src/lib/api.test.ts`: 17 targeted component/client tests.
- `frontend/vitest.config.ts`: isolated frontend test configuration.
- `frontend/package.json`, `frontend/pnpm-lock.yaml`: test dependencies, test/typecheck scripts.
- `frontend/docs/work-log.md`: actual results, blockers and supervisor update.

## Supervisor update

The frontend now reports server failures honestly, prevents duplicate in-flight bookings, and prepares admin management against the existing client contracts while preserving the responsive layout. Backend placeholder routes and contract differences prevent acceptance of live booking/admin integration. Review the changes on `maleesha-test`, agree the listed contracts with backend owners, then run an integrated browser session and arrange SAN-09 with five real users.


## UI follow-up

The subsequent UI refinement and current validation results are recorded in [ui-update.md](ui-update.md). The final suite now has 19 passing tests, and targeted production-browser checks cover desktop, tablet, mobile, keyboard navigation and strict CSP with test-only API responses. Backend blockers and SAN-09 remain open.
