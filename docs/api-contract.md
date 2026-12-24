# SecureShip API contract — proposal for team freeze (ALL-01)

Based on Project Guide §7, Task Allocation v2, and the React client currently in main.
The following is an implementation-aligned proposal, not evidence of team approval.
Changes to these contracts must be agreed in the team channel. All JSON IDs are
decimal strings (PostgreSQL bigint); timestamps are ISO 8601 with timezone.

## Public and account endpoints

| Method and path | Auth | Request | Success |
|---|---|---|---|
| POST /api/auth/register | None | `{name,email,password}` | 201 `{id}` |
| POST /api/auth/login | None | `{email,password}` | 200 `{token,role}` (may include user) |
| GET /api/auth/me | Bearer JWT | — | 200 `{id,name,email,role}` |
| GET /api/events?page=1&size=10 | None | page >= 1; size 1–100 | 200 `{items,page,size,total}` |
| GET /api/events/:id | None | — | 200 Event |
| GET /api/auth/health | None | — | 200 `{status:"ok",service,host}` |
| GET /api/events/health | None | — | 200 `{status:"ok",service,host}` |

Event = `{id,title,description,venue,starts_at,capacity,seats_left}`.
List only upcoming events, ascending by start time and then ID. Defaults:
page 1, size 10; size capped at 100; malformed parameters use defaults.
An unknown/malformed event ID returns 404 EVENT_NOT_FOUND. Past event detail
remains available; booking it is prohibited.

## Booking and ticket endpoints

| Method and path | Auth | Success |
|---|---|---|
| POST /api/events/:id/book | Bearer JWT | 201 `{ticket_id,ticket_code,qr}` |
| GET /api/tickets/mine | Bearer JWT | 200 Ticket[] |
| POST /api/tickets/:id/cancel | Bearer JWT, owner only | 200 `{ticket_id,status:"CANCELLED"}` |
| GET /api/tickets/verify/:code | Bearer JWT, admin | 200 ticket, event and holder information (proposed, agree with Pasindu) |

Booking request has no body. The user is derived only from a verified token;
the server chooses the ticket code. QR is a PNG data URL (`data:image/png;base64,...`)
that encodes the ticket code. Ticket = `{id,ticket_code,status,event_id,event_title,starts_at,venue,qr}`.
Cancelled tickets must not verify; cancellation uses booking ID, not event ID.
The API intentionally returns 404 for another user's ticket to avoid disclosing
its existence. Repeated cancellation is idempotent; the seat is restored once.

## Admin endpoints (Pasindu; not part of this implementation)

| Method and path | Auth | Request | Success |
|---|---|---|---|
| POST /api/events | JWT admin | `{title,description,venue,starts_at,capacity}` | 201 `{id}` |
| PUT /api/events/:id | JWT admin | same | 200 Event |
| DELETE /api/events/:id | JWT admin | — | 204 no body |

Capacity cannot fall below confirmed bookings; update capacity/seats_left in
one transaction with the same event row lock used by booking/cancellation.
Deleting any event with booking history is blocked by FK constraints (409
HAS_BOOKINGS should be returned by the admin API).

## Error contract

Every failure has `{error,message}` (validation may also include `field`).
Codes match the React API client's conventions.

| Status | Error |
|---|---|
| 401 | UNAUTHORIZED / INVALID_CREDENTIALS |
| 403 | FORBIDDEN |
| 404 | EVENT_NOT_FOUND / TICKET_NOT_FOUND / NOT_FOUND |
| 409 | EMAIL_TAKEN / SOLD_OUT / ALREADY_BOOKED / HAS_BOOKINGS |
| 422 | VALIDATION_ERROR / EVENT_CLOSED / CAPACITY_TOO_LOW |
| 429 | TOO_MANY_REQUESTS |
| 500 | INTERNAL_ERROR |
| 503 | SERVICE_UNAVAILABLE |

## Shared integration decisions requiring approval

- **Navod:** use `users(id,name,email,password_hash,role,created_at)`, bigint
  IDs serialized as strings, normalized email (case-insensitive uniqueness).
  JWT contains `id`, `role`, `exp`, signed HS256 using JWT_SECRET. The event
  adapter verifies these claims; replace it with the agreed shared middleware.
  Login/registration are not implemented in this branch.
- **Pasindu:** `events` and `bookings` schema is in migration 001. Ticket code
  is a unique UUID string; it is not the booking ID. Seed events must initialize
  seats_left to capacity (or match the number of already-confirmed bookings).
  Admin capacity changes must lock the event row. Reject cancelled tickets when
  verifying. Connect the cache-clear function through
  `createApp({ invalidateEvents })`; it is called after successful mutations,
  never before commit, and must invalidate list cache across both replicas.
  No Redis list caching is included yet.
- **Cancellation:** the required UNIQUE(user_id,event_id) includes cancelled
  rows; this proposal does **not** allow rebooking the same event after cancel.
  If the team wants rebooking, use a new migration for partial unique index and
  update duplicate detection and tests. Do not edit merged migration 001.
- **Sandeep/Sathsarani:** use backend errors as failures, including network
  errors. The current React snapshot has a fallback that fabricates a local
  successful booking on non-ApiError exceptions. Remove that fallback before
  end-to-end testing; don't treat mock tickets as real. Coordinate cancellation
  UI and ticket IDs. Auth login response should be confirmed with Navod.
- **Suvethi:** confirm cancel and verify paths under /api/tickets/ and preserve
  /api/events/health preceding event ID handling.
- **DevOps:** migration runs automatically before event-service listens, guarded
  by a transaction-level advisory lock so both replicas can start concurrently.
  Existing databases with conflicting pre-existing tables require a reviewed
  migration, not deletion or forced overwrite. Apply migration before auth work
  if auth is being run without the event service.

## Freeze checklist

Share this document with the SE team, confirm or revise the decisions above,
then record approval/date in the team channel. ALL-01 is not done until approved.
