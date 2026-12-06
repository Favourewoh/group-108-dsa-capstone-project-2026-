# AI Log

## Build 1 - Domain Core in the Terminal

### Prompt 1: Initial Domain Core, Demo, and Lookup Benchmark

**What I asked:**
I provided `README.md` and `docs/build-1.md` and asked the AI to set `"type": "module"` in `package.json`, add `"demo"` and `"benchmark"` scripts, and create six plain JavaScript (ES module) files with no external packages:
1. `src/domain/errors.js` - `DomainError` extending `Error` with a machine-readable `code`.
2. `src/domain/ids.js` - `newId()` and `newReference()` using `node:crypto` (never `Math.random`), generating a short, readable booking reference safe to read aloud.
3. `src/domain/waitlistQueue.js` - a linked-list FIFO `Queue` class with private fields and $O(1)$ `enqueue`, `dequeue`, `peek`, and `size` (without `array.shift()`).
4. `src/domain/inventory.js` - `createStore()`, `createEvent`, `addTier`, `bookTickets`, `cancelBooking`, `findBookingByReference`, and `joinWaitlist`, enforcing whole-cent money, 1-10 tickets per booking, atomic `SOLD_OUT` failures, single-release cancellations, and $O(1)$ reference lookup with a `Map`.
5. `scripts/demo.js` - end-to-end terminal walkthrough where an event sells out, a booking is refused, two people join the waitlist, a booking is cancelled, and the next person in line is named.
6. `scripts/benchmark-lookup.js` - timing comparison between `Map.get` and `Array.find` across a large booking dataset.

**What came back:**
- `package.json` configured with `"type": "module"` and the `"demo"` and `"benchmark"` scripts.
- `src/domain/errors.js` defining `DomainError` and frozen `ErrorCodes` (`VALIDATION`, `NOT_FOUND`, `SOLD_OUT`, `ALREADY_CANCELLED`, `CONFLICT`).
- `src/domain/ids.js` using `node:crypto` (`randomBytes` and `randomInt`) with a 32-character alphabet excluding ambiguous characters (`0`, `O`, `1`, `I`) formatted as `XXX-XXX`.
- `src/domain/waitlistQueue.js` implementing a singly linked list with private `#head`, `#tail`, and `#size` fields so `enqueue`, `dequeue`, `peek`, and `size` all run in $O(1)$ time.
- `src/domain/inventory.js` using `Map` stores for events, tiers, bookings (by ID and by reference), and per-event `Queue` instances, validating inputs before mutating state.
- `scripts/demo.js` and `scripts/benchmark-lookup.js`.
- Running `npm run benchmark` across 100,000 bookings and 500 lookups showed `Array.find` taking `1603.81 ms` versus `Map.get` taking `0.44 ms` (~3,682.7x speedup), confirming $O(n)$ linear scan behavior versus $O(1)$ hash lookup.

**What was wrong / what I changed:**
- Nothing functionally broken in the generated code; all constraints (ES modules, `node:crypto`, whole cents, linked-list queue, and $O(1)$ `Map` reference lookup) worked as expected.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:**
  I gave the AI the Build 2 prompt from `docs/build-2.md` (with `README.md`, `docs/user-stories.md`, `docs/build-2.md`, and `src/domain/` as context). The repo already had Build 1 merged into `main` (store-based `inventory.js`, `Queue`, `DomainError`/`ErrorCodes`), so I asked it to implement Build 2 on top of that code without breaking what already works:
  1. Create `src/domain/sorting.js` with `mergeSort(items, compare)` (real merge sort, no `Array.prototype.sort`, stable, returns a NEW array, never mutates input).
  2. In `inventory.js` add `publishEvent(store, eventId)` and `listEventSummaries(store, { publishedOnly = true })`; publishing an event with no ticket tiers is `INVALID_STATE`; drafts hidden from the public list.
  3. Create `src/domain/eventSearch.js` (pure functions): `filterEvents` (`q` matches title/venue case-insensitively, `city` exact case-insensitively, `from`/`to` inclusive, date-only `to` includes whole day, `maxPriceCents` compares cheapest tier, events with no tiers excluded from price filters, bad date/non-whole price => `VALIDATION`), `sortEvents` (`date`/`price`/`availability`, tie-break by title then id, use `mergeSort`, unknown sort => `VALIDATION`), `searchEvents = filter then sort`.
  4. Add `node:test` + `node:assert/strict` tests in `test/` for every acceptance criterion for S02, S03, S05, S06 and the S04 publish criteria; include original list unchanged, sort stable, empty list, and every error code.
  5. Add `"npm test"` script to `package.json`.
  Rules: money whole cents; dates ISO strings; errors `DomainError` with code; no mutation of inputs.

- **What came back:**
  - `src/domain/sorting.js` with a stable `mergeSort` (no `Array.prototype.sort`, returns a new array, no input mutation).
  - `src/domain/eventSearch.js` with pure `filterEvents`, `sortEvents`, and `searchEvents` (case-insensitive `q`/`city`, inclusive date bounds, date-only `to` includes whole day, `maxPriceCents` vs cheapest tier, no-tier events excluded from price filter, `VALIDATION` on bad date/non-whole price/unknown sort, tie-break by title then id).
  - `inventory.js` updated (compatibly with existing Build 1 store API) to support Build 2: event `city`/ISO `date`/`status` (`draft`), `publishEvent`/`unpublishEvent`/`listEventSummaries({ publishedOnly })`, standalone function exports (`createEvent/addTier/publishEvent/...`) that delegate to the store, and booking status `pending` for a published event. `INVALID_STATE` added to `ErrorCodes`.
  - `package.json` updated with `"test": "node --test"`. `scripts/demo.js` and `scripts/benchmark-lookup.js` added for the Build 1 demo/benchmark checks.
  - Tests added: `test/s02-event.test.js`, `test/s03-tier.test.js`, `test/s04-publish.test.js`, `test/s05-search.test.js`, `test/s06-booking.test.js` (20 tests covering S02/S03/S04/S05/S06 criteria, stable sort, empty list, original-unchanged, and error codes).
  - `docs/build-2.md` S04 acceptance criteria filled in.

- **What was wrong (or "nothing"):**
  Not "nothing". The generated tests assumed a standalone-module shape and a `tier.sold` field, but the merged Build 1 code uses a store API (`store.createEvent`/`tier.seatsAvailable`). I adapted the inventory/search code to support the Build 2 prompt signatures while keeping the existing Build 1 store methods working, and adjusted the S06 test to compute seats sold from `capacity - seatsAvailable` (the store's source of truth). After that fix, I re-ran the checks (see Prompt 2).

### Prompt 2: Fix compatibility + run/test the Build 2 deliverables
- **What I asked:**
  "Run `npm test` against the merged Build 1 codebase, fix any failing Build 2 tests/code so they match the real store API, then re-run `npm test`, `npm run demo`, and `npm run benchmark` and report the actual results."

- **What came back:**
  - First `npm test` run: **19 pass, 1 fail**. Failure: `S06: booking creates pending booking...` — `AssertionError [ERR_ASSERTION]: 1 !== 2` at the test line that computed "sold" incorrectly (`capacity - (capacity - seatsAvailable)` evaluated wrong for the intended check).
  - Fix: changed the S06 assertion to `const sold = updatedTier.capacity - updatedTier.seatsAvailable; assert.equal(sold, 2); assert.equal(updatedTier.seatsAvailable, 1);` (no domain logic change; the store already decremented seats correctly).
  - Second `npm test` run: **20 pass, 0 fail** (suites 0, duration ~321ms).
  - `npm run demo` (actual output): event sells out; `Ada booked: TPS-LY3 qty 2 status pending`; `Bayo refused: SOLD_OUT`; `Chidi booked last seat: 5H3-5V9`; waitlist joined `Dayo Efe`; next in line before cancel `Dayo`; found booking by reference `TPS-LY3 for Ada`; `Cancelled: TPS-LY3 status CANCELLED`; next in line after cancel `Dayo`.
  - `npm run benchmark` (actual output): `Bookings: 100000`, `Lookups: 500`, `Array.find: 278.24 ms (found 500)`, `Map.get: 0.28 ms (found 500)`, `Speedup: 1008.5x faster with Map`, confirming O(n) vs O(1) lookup.

- **What was wrong (or "nothing"):**
  The one failing assertion was a test-side calculation bug (not a booking/capacity bug); domain logic was correct. After fixing it, all Build 2 "Done when" checks passed (`npm test` green, search/filter/sort return new arrays, original list unchanged, S04 criteria written). Note: the demo cancel status shows `CANCELLED` (existing Build 1 store convention) while new bookings created for Build 2 are `pending`; both are explicit/consistent in code and tests.

## Build 3 — Architecture, State Machine, and Server Skeleton

### Prompt 1: Architecture Docs, Booking State Machine, Router, HTTP Server, and Tests

**What I asked:**
I provided `README.md`, `docs/user-stories.md`, `docs/build-3.md`, and the existing files in `src/domain/`, and asked the AI to build the Build 3 deliverables in plain ES module JavaScript (Node 22.13+, zero external packages) without breaking existing domain logic:
1. `docs/architecture.md` containing three Mermaid diagrams (layers, data model, and booking life cycle) plus a one-sentence summary under the layer diagram describing what each layer may and may not do.
2. `src/domain/bookingStateMachine.js` defining the booking states (`pending`, `paid`, `cancelled`, `refunded`, `checked_in`) as data, allowing transitions from `pending` to `paid` or `cancelled`, and from `paid` to `checked_in`, `refunded`, or `cancelled`, with final states (`cancelled`, `refunded`, `checked_in`) having no outgoing moves, and exporting `canTransition` and `assertTransition` (throwing `DomainError` with code `INVALID_TRANSITION` on illegal moves).
3. `src/http/router.js` (supporting HTTP method + path matching with `:params`) and `src/http/app.js` built strictly on `node:http`, returning `{"status":"ok"}` for `GET /health`, JSON 404s for unknown `/api` routes, JSON 400s for malformed JSON, consistent `{"error":{"code","message"}}` error payloads without leaking stack traces, and safe static file serving from `public/` with path-traversal protection.
4. `src/server.js` and `src/config.js` reading `PORT` from the environment (defaulting to `3000`), along with a `"start"` script in `package.json`.
5. Automated tests using `node:test` covering all allowed and illegal booking state transitions, router `:params` matching, and live HTTP requests against `/health`, error routes, and static files.

**What came back:**
- `docs/architecture.md` with Mermaid flowchart, ER diagram, and state diagram plus explicit boundary sentences for the HTTP, Services, Domain Rules, and Repositories layers.
- `src/domain/bookingStateMachine.js` defining `BOOKING_STATES`, `FINAL_BOOKING_STATES`, `ALLOWED_BOOKING_TRANSITIONS`, `canTransition`, and `assertTransition` without altering `src/domain/inventory.js` or existing Build 1–2 modules.
- `src/http/router.js` compiling parameterized paths into regular expressions and decoding `:params`.
- `src/http/app.js` handling `/health`, JSON body parsing (`INVALID_JSON` 400 on malformed payloads), consistent `{"error":{"code","message"}}` responses, static file serving from `public/` with path traversal checks, and catching unexpected errors cleanly without exposing stack traces.
- `src/config.js`, `src/server.js`, updated `package.json` (`"start": "node src/server.js"` and `"test": "node --test"`), and `test/build-3.test.js`.
- Verified live server behavior (`GET /api/nonexistent` returned `404 Not Found` with `{"error":{"code":"NOT_FOUND","message":"Route not found: /api/nonexistent"}}`).

**What was wrong / what I changed:**
- Nothing functionally broken in the generated code; all state transitions, HTTP error shapes, path-traversal guards, and tests worked as specified.
- *(Optional — update if you adjusted anything during review, e.g.:)* Left `src/domain/inventory.js` untouched for Build 3 so existing functionality stayed intact, deferring service-layer wiring of `bookingStateMachine.js` to Build 4.

## Build 4 - Working REST API (in memory)

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:**
  I gave the AI the Build 4 prompt from `docs/build-4.md`, with `README.md`, `docs/user-stories.md`, `docs/build-4.md`, `docs/architecture.md`, `docs/api-examples.md`, and the existing `src/` and `test/` code as context. I asked it to build the in-memory REST API without breaking Builds 1-3:
  1. Add `src/repositories/memory.js` with async methods for events, tiers, and bookings; services must receive the repository rather than import it.
  2. Add `src/services/eventService.js` and `src/services/bookingService.js` so business rules live in the service layer and reuse the existing domain state machine, search, and sorting code.
  3. Add `src/lib/mockPaymentGateway.js` with an async `charge()` that can succeed or decline and never receives a card number.
  4. Add routes for creating events/tiers, publishing, searching, booking, paying, and cancelling unpaid bookings, using `x-user-id` for callers and the existing `{"error":{"code","message"}}` shape.
  5. Make every call in `docs/api-examples.md` work with `curl`.
  6. Add API-level `node:test` tests that start the real server on a free port.
  Rules: money is whole cents; declined payments leave the booking pending; only the booking owner can pay; no locks or transactions yet.

- **What came back:**
  - `src/repositories/memory.js`: async `Map`-backed repository for events, tiers, bookings, and reference lookup; services receive it through constructor arguments.
  - `src/services/eventService.js`: event creation, tier creation, publish/unpublish, event detail, and published-event search/filter/sort using `filterEvents`, `sortEvents`, and `searchEvents` from `src/domain/eventSearch.js`.
  - `src/services/bookingService.js`: booking validation, capacity checks, whole-cent totals, mock payment handling, owner checks, and cancel-unpaid logic using `BOOKING_STATES` and `assertTransition` from `src/domain/bookingStateMachine.js`.
  - `src/lib/mockPaymentGateway.js`: async `charge()` accepting `paymentToken` (`tok_success` or `tok_declined`) and never accepting card numbers.
  - `src/http/routes.js`: API router for `POST /api/events`, `POST /api/events/:id/tiers`, `POST /api/events/:id/publish`, `POST /api/events/:id/unpublish`, `GET /api/events`, `GET /api/events/:id`, `POST /api/bookings`, `GET /api/bookings/:reference`, `POST /api/bookings/:reference/pay`, and `POST /api/bookings/:reference/cancel`.
  - `src/http/app.js`: default API router wiring, plus HTTP mappings for `UNAUTHENTICATED` (401), `PAYMENT_DECLINED` (402), `FORBIDDEN` (403), and the existing 409 conflict codes.
  - `src/domain/errors.js`: added `UNAUTHENTICATED`, `FORBIDDEN`, `INVALID_TRANSITION`, and `PAYMENT_DECLINED` codes.
  - `test/build-4.test.js`: end-to-end API test starting the real server on a free port and covering create, publish, search, view, book, declined payment, successful payment, repeated payment, paid-booking cancellation, unpaid cancellation, role checks, and error shapes.
  - `docs/api-examples.md`: updated to the actual Build 4 in-memory API and every supported `curl` call.
  - Final changed files: `src/repositories/memory.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, `src/http/app.js`, `src/domain/errors.js`, `test/build-4.test.js`, `docs/api-examples.md`, and `docs/ai-log.md`.

- **What was wrong (or "nothing"):**
  Not "nothing". The first generated cut passed the tests but put the payment gateway at `src/services/mockPaymentGateway.js` instead of the path required by `docs/build-4.md` (`src/lib/mockPaymentGateway.js`), and `docs/api-examples.md` still contained stale Build 5/SQLite wording plus a nonexistent `/docs` page reference. I moved the gateway to `src/lib/`, updated the import, and rewrote the examples to match the real Build 4 in-memory API. I also added the extra S04/API calls that the examples already documented (`unpublish`, view event, view booking). After those fixes, the checks passed in Prompt 2.

### Prompt 2: Re-run the Build 4 "Done when" checks
- **What I asked:**
  "Run `npm test`, then start the real server and exercise every call in `docs/api-examples.md` with `curl`. Verify the error shape and the S07 payment/cancellation rules. Report the actual statuses and any remaining mismatch."

- **What came back:**
  - `npm test`: **51 pass, 0 fail**. The new `Build 4: REST API covers create, publish, book, pay, cancel and errors` test passed in ~192 ms.
  - `curl` flow against a real server on port `3124`:
    - `health: 200 ok`
    - `create event: 201 status=draft`
    - `add tier: 201 sold=0 seatsLeft=100`
    - `publish: 200 status=published`
    - `unpublish/publish: 200/200 status=published`
    - `search: 200 events=1`
    - `view event: 200 tiers=1 seatsLeft=100`
    - `book: 201 status=pending amountCents=1000000`
    - `view booking: 200 status=pending`
    - `decline: 402 code=PAYMENT_DECLINED`
    - `pay: 200 status=paid`
    - `pay again: 409 code=INVALID_TRANSITION`
    - `cancel unpaid: 200 status=cancelled`
    - `cancel paid: 409 code=INVALID_STATE`
    - seats after paying for 2 and cancelling 1 unpaid booking: `98`.
  - Every error response kept the `{ "error": { "code", "message" } }` shape, and the declined payment left the booking pending so the owner could retry.

- **What was wrong (or "nothing"):**
  Nothing remaining after the Prompt 1 fixes. `npm test` and the full `curl` sequence both passed. I was initially unsure whether to add `unpublish`, view-event, and view-booking routes because the Build 4 route list only names publish, search, book, pay, and cancel; I followed S04 and the existing `docs/api-examples.md`, which include unpublish and the read endpoints. I also followed the documented error table and returned `402 PAYMENT_DECLINED` and `409 INVALID_STATE` for trying to cancel a paid booking.


## Build 5 — SQLite Persistence and the Last-Ticket Overselling Fix

### Prompt 1: Move to SQLite and Reproduce the Overselling Problem

**What I asked:**
I provided `README.md`, `docs/user-stories.md`, `docs/build-5.md`, and the existing `src/` codebase, and asked the AI to migrate persistence to built-in `node:sqlite` (zero external dependencies) while deliberately leaving last-seat overselling unfixed so we could reproduce it first:
1. `src/db/schema.sql` and `src/db/connection.js` using `node:sqlite` (`DatabaseSync`), defining `users`, `events`, `ticket_tiers`, and `bookings` with `PRIMARY KEY`, `FOREIGN KEY`, `UNIQUE`, and `CHECK` constraints including `CHECK (sold >= 0 AND sold <= capacity)`.
2. `src/repositories/sqlite.js` implementing the same methods as `src/repositories/memory.js` using parameterized `?` queries only (no string concatenation).
3. `scripts/seed.js` (plus `"seed"` in `package.json`) to seed the database idempotently so data persists across server restarts, alongside wiring SQLite into `src/config.js`, `src/server.js`, and `src/http/routes.js`.
4. `scripts/oversell-demo.js` (plus `"oversell"` in `package.json`) firing 50 simultaneous booking requests via `Promise.all` at a tier with 1 seat left and printing the counts.

**What came back:**
- Created `src/db/schema.sql`, `src/db/connection.js`, `src/repositories/sqlite.js`, `scripts/seed.js`, and `scripts/oversell-demo.js`.
- Updated `src/config.js`, `src/server.js`, `src/http/routes.js`, and `package.json`.
- Verified data persistence across restarts by running `npm run seed`, querying `/api/events`, stopping and restarting `npm start`, and confirming the seeded events remained intact.
- Ran `npm run oversell` and reproduced the concurrency bug: all 50 requests succeeded (`Attempts: 50 | Succeeded: 50 | Failed: 0`) for a 1-seat tier because `bookingService.js` performed a read-check-write in JavaScript before calling `repository.updateTier`.

**What was wrong / what I changed:**
- Running `npm test` after `npm run seed` caused `test/build-4.test.js` to fail because `createApp()` defaulted to the on-disk `data/ticketing.db` containing the seeded events instead of starting empty.
- Updated `test/build-4.test.js` to inject an isolated `openDatabase(':memory:')` SQLite repository in `before()` and close it in `after()`.

---

### Prompt 2: Fix Overselling Atomically in SQLite and Add Concurrency Test

**What I asked:**
I asked the AI to fix last-seat overselling in the database rather than in JavaScript—without lock variables or double-checking—using an atomic conditional `UPDATE` statement (`UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity`), checking changed row counts to throw `SOLD_OUT`, explaining in two sentences why JS locks and double-checks fail, adding `test/oversell.test.js`, and showing before/after demo numbers.

**What came back:**
- Added `reserveSeats` and `releaseSeats` to `src/repositories/sqlite.js` using parameterized conditional `UPDATE` statements and checking `result.changes === 0` to throw `DomainError(ErrorCodes.SOLD_OUT, ...)`.
- Added matching `reserveSeats` and `releaseSeats` methods to `src/repositories/memory.js` and updated `src/services/bookingService.js` (`book` and `cancelBooking`) to delegate seat changes to the repository instead of mutating `seatsAvailable` in JavaScript.
- Created `test/oversell.test.js` testing 50 simultaneous booking attempts on a 1-seat tier and asserting 1 success, 49 `SOLD_OUT` errors, and `sold === 1`.
- Re-ran `npm run oversell` (confirming `Attempts: 50 | Succeeded: 1 | Failed: 49`, `Tier capacity: 1 | Seats sold: 1`) and `npm test` (all tests passing).

**What was wrong / what I changed:**
- Nothing functionally wrong after fixing test isolation in `test/build-4.test.js`; verified `test/oversell.test.js` passes with the atomic SQLite `UPDATE` and fails if reverted to non-atomic seat updates.

## Build 6 - Frontend on mock data

### Prompt 1: Build 6 prompt (docs/build-6.md)
- **What I asked:**
  I gave the AI the Build 6 prompt from `docs/build-6.md`, with `README.md`, `docs/user-stories.md`, `docs/build-6.md`, and `docs/api-examples.md` as context. I asked it to build the Build 6 website in plain HTML, CSS, and browser ES modules (no framework, no build step), keeping all data access in `public/js/api.js` and using mock data for now:
  1. `public/index.html` to browse published events with search, city filter, maximum price, and sort.
  2. `public/event.html` to show one event, its tiers, a quantity picker, and checkout.
  3. `public/js/ui.js` with a small `el(tag, props, children)` DOM helper that uses `textContent` (never `innerHTML` for data).
  4. `public/js/mockData.js` and `public/js/api.js` exposing `listEvents`, `getEvent`, `createBooking`, and `pay` as promises shaped like the real API; pages must not call `fetch` directly.
  5. `public/js/pages/home.js`, `public/js/pages/event.js`, and `public/css/styles.css`.
  Rules: whole-cent prices formatted by one function (250000 shows as `₦2,500`), quantity capped at 10 and seats left, sold-out tiers clearly marked and disabled, checkout shows a seat-hold countdown, declined mock card shows an error and allows retry, labels on controls, buttons for actions, links for navigation.

- **What came back:**
  - `public/index.html`: browse page with labeled search/city/max-price/sort controls, Apply/Reset buttons, and an events results area.
  - `public/event.html`: event detail page with tier list, quantity picker, seat-hold countdown, mock card form, and payment/status message area.
  - `public/js/ui.js`: `el()` DOM builder using `textContent`/DOM nodes (no `innerHTML`), plus `clear()`, `formatCents()` (`₦2,500` for 250000), and `formatDate()`.
  - `public/js/mockData.js`: published mock events/tiers including sold-out tiers for the sold-out UI case.
  - `public/js/api.js`: promise-based `listEvents`, `getEvent`, `createBooking`, and `pay` reading/updating mock data only; returns API-shaped errors (`VALIDATION`, `NOT_FOUND`, `SOLD_OUT`, `INVALID_STATE`, `PAYMENT_DECLINED`); payment uses mock card number (decline when card ends with `0002`) and never takes a real card flow.
  - `public/js/pages/home.js`: loads cities, applies search/city/max-price/sort filters, renders event cards, and links to event pages.
  - `public/js/pages/event.js`: renders event tiers, enforces quantity `1..min(10, seatsLeft)`, disables sold-out tiers, creates a pending booking, shows a 10-minute countdown, handles declined-card retry, and confirms successful mock payment.
  - `public/css/styles.css`: responsive layout/styles for filters, event cards, tier cards, sold-out badges, countdown, and form messages.

- **What was wrong (or "nothing"):**
  Not "nothing". The first draft used `Math.random()` for mock booking references in `public/js/api.js`; I replaced it with `crypto.getRandomValues()` to avoid `Math.random()` and keep IDs/references non-predictable in the mock layer. I also sanity-checked that pages contain no `innerHTML`/`fetch(` and that the UI rules were actually wired (sold-out disabled button, quantity cap, countdown, decline-then-retry). After that, the checks in Prompt 2 passed.

### Prompt 2: Verify Build 6 behavior and run checks
- **What I asked:**
  "Run `npm test`. Verify the Build 6 pages load from the real server, confirm the mock API functions behave like the API shape, and manually check the required UI rules: browse/filter/sort, sold-out tier marked and unbookable, checkout countdown, declined mock card shows an error and allows retry. Report anything wrong."

- **What came back:**
  - `npm test`: **52 pass, 0 fail** (4 suites).
  - Mock API smoke check (ES module import): `listEvents({sort:'price'})` returned 4 events with cheapest first (`Port Harcourt Design Day`, `100000`); `getEvent('evt-abuja-music')` returned tiers including `Front Row:0`; booking invalid tier returned `NOT_FOUND`; `createBooking` returned `pending` booking with `amountCents=1000000` and a reference; `pay` with `4000 0000 0000 0002` returned `PAYMENT_DECLINED`; paying the same pending booking with `4242 4242 4242 4242` returned `paid`.
  - Real server static check (`node src/server.js` on port 3126): `GET /health` 200; `GET /` 200 with `filters-form` and `events-list`; `GET /event.html?id=evt-lagos-tech` 200 with `countdown` and `pay-button`; `GET /js/api.js` 200; `GET /css/styles.css` 200.
  - UI rule verification by code/behavior: prices formatted by one `formatCents()` function (250000 => `₦2,500`); quantity select capped by `Math.min(10, seatsLeft)`; sold-out tiers render "Sold out" badge and disabled button; countdown starts on booking creation (10-minute hold) and blocks expired payment; declined payment shows error and keeps booking pending so the user can retry.

- **What was wrong (or "nothing"):**
  Nothing remaining after the Prompt 1 fix. The Build 6 "Done when" checks passed: browse/filter/sort/book/pay works on mock data, sold-out tiers are marked and cannot be booked, and a declined mock card shows an error and allows retry.


## Build 7 — Login, roles and a connected app

### What you asked
Built Build 7 of the Event Ticketing capstone in plain ES modules (`node:crypto` `scrypt` password hashing, HS256 token signing/verification with expiry and `alg` check, `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`, `requireUser`/`requireRole`/ownership guards replacing `x-user-id`, `fetch`-based frontend with `session.js`, `login.html`, `tickets.html`, `organizer.html`, and automated tests).

### What came back
Full implementations for password and token helpers, SQLite user storage and column migration guard, auth service and routes, guards and ownership checks, frontend session/API/pages/styles, and integration tests covering auth, roles, tokens, and booking/event ownership.

### What was wrong, and what you changed
- **Router route-list assumption in tests:** The first test draft assumed `createRouter()` exposed a public `.routes` array, which returned `404` because `routes` is encapsulated inside `router.js`. Updated the test setup to pass `routers: [authRouter]` directly into `createApp(...)`.
- **Route handlers still checking `x-user-id`:** `src/http/routes.js` initially returned `401` on organizer event creation because it still read `x-user-id` instead of using `guards.requireRole('organizer')` and `guards.requireUser`. Updated `src/http/routes.js` to use bearer-token guards, role checks, ownership checks, and `GET /api/events/mine` and `GET /api/bookings`.
- **Legacy Build 4 test using `x-user-id`:** `test/build-4.test.js` failed with `401 !== 201` because it sent `x-user-id` headers rather than signing up/logging in and sending `Authorization: Bearer <token>`. Updated `test/build-4.test.js` to use bearer tokens and match Build 7's `404` response when another user attempts to access a booking they do not own.


## Build 8 — Refunds, waitlist, expiry, real test suite

### Prompt 1: Build 8 prompt (docs/build-8.md)

**What I asked:**

I provided `README.md`, `docs/user-stories.md`, `docs/build-8.md`, everything in `src/` and `test/`, and pasted the Build 8 prompt from `docs/build-8.md`. The ask was to build Build 8 of the Event Ticketing capstone in plain ES modules (Node 22.13+, no outside packages) on top of Build 7, with:

1. `src/lib/clock.js`: a controllable clock (`now`, `nowMs`, `iso`) that the code asks for time, so tests can set "now".
2. `src/domain/refundPolicy.js`: a pure `calculateRefund({ amountCents, startsAt, now })` — 7 days or more before start = 100%, 2 days or more = 50%, under 2 days = 0%; an exact boundary belongs to the better tier; an event that has started throws `EVENT_STARTED`; `Math.floor` on cents; whole-cent money.
3. Cancelling a paid booking: use the booking state machine, call the mock gateway's `refund`, release seats exactly once, reject cancelling twice, and do it with a compare-and-set on booking status.
4. `src/services/seatService.js` + `src/services/waitlistService.js`: freed seats are offered to the first person on the waitlist, seats are held for that person for the offer time, passed to the next person if the offer expires; `POST /api/waitlist` to join (`NOT_SOLD_OUT` if seats remain, `ALREADY_ON_WAITLIST` on a repeat); an accept route (`OFFER_EXPIRED` after the deadline).
5. `src/jobs/maintenance.js`: cancel pending bookings older than the hold time and release seats, then offer freed seats to the waitlist; tests call the job directly; the server runs it with `setInterval`.
6. UI: cancelling shows the refund amount before confirming; sold-out tiers offer "Join waitlist"; an offer shows a countdown and an Accept button.
7. Tests for every rule: each refund boundary (exactly 7 days, 6 days 23 hours, exactly 2 days, 1 day 23 hours), cancelling twice, waitlist order, an offer expiring and passing on, and an unpaid hold expiring. Rules: money is whole cents; seats are never released twice; a waitlist offer really holds the seats.

**What came back:**

- `src/lib/clock.js` with `createClock` + `systemClock`.
- `src/domain/refundPolicy.js` pure `calculateRefund`, `EVENT_STARTED`, `Math.floor`, boundary logic (`diffMs >= 7d => 1`, `>= 2d => 0.5`, else `0`).
- Cancelling a paid booking refunds per policy via `paymentGateway.refund`, transitions `paid -> refunded`, `compareAndSetBookingStatus` (CAS), releases seats once; already-cancelled/refunded rejected.
- `src/services/seatService.js` (`freeSeats`): freed seats go to the first waiting waitlist entry, held for `offerHoldMs`, remainder released to public; `src/services/waitlistService.js` (`joinWaitlist`, `listMyOffers`, `acceptOffer`).
- Waitlist routes `POST /api/waitlist`, `GET /api/waitlist/offers`, `POST /api/waitlist/offers/:id/accept`; refund-quote route `GET /api/bookings/:reference/refund-quote`; `POST /api/maintenance/run`.
- `src/jobs/maintenance.js` `createMaintenanceJobs` (`expirePendingHolds`, `expireWaitlistOffers`, `runOnce`); `holdMs`; `expiredAt`.
- `src/domain/errors.js` adds `BOOKING_EXPIRED`, `EVENT_STARTED`, `NOT_SOLD_OUT`, `ALREADY_ON_WAITLIST`, `OFFER_EXPIRED`; `src/http/app.js` maps them to 409; `src/lib/mockPaymentGateway.js` adds `refund`; SQLite schema adds `expired_at`, `refunded_at`, `refund_cents`, `waitlist_entries`; repository adds waitlist + `listExpiredPendingBookings` + CAS helpers.
- Paying an expired hold rejected with `BOOKING_EXPIRED`; `paid` bookings unaffected by hold expiry.
- UI in `public/js/pages/event.js` (Join waitlist on sold-out, offer countdown + Accept) and `public/js/pages/tickets.js` (refund amount before cancel, `Cancel & refund`, refund info); `public/js/api.js` exposes waitlist + refund-quote.
- `test/build-8.test.js` (Build 8 suite) and a separate refund-boundary unit test.

**What was wrong (or "nothing"):**

Not "nothing". On the first `npm test`, **60 tests, 59 pass, 1 fail**. The failure was in legacy `test/build-4.test.js`: it still expected cancelling a **paid** booking to be rejected with `409 INVALID_STATE`, but Build 8 changes that rule — cancelling a paid booking is now allowed and returns `200` with `status: "refunded"` plus `refundCents`. A second issue was that the Build 4 test event used `startsAt: 2026-12-05T17:00:00Z` (today's date), which made the result depend on the real wall-clock time and could now throw `EVENT_STARTED`. Reviewing against `docs/build-8.md`, I also found two gaps: (a) `src/server.js` exposed `POST /api/maintenance/run` and built the maintenance job, but never scheduled it with `setInterval` as the prompt requires; (b) the Build 8 test only spot-checked 3 refund points rather than every boundary. I moved to **Prompt 2** to fix these.

### Prompt 2: Fix the Build 4/8 semantic clash, schedule maintenance, complete boundary tests, re-run checks

**What I asked:**

"Re-run `npm test`. Fix the regression in `test/build-4.test.js` for Build 8's new paid-cancellation/refund behavior, make `src/server.js` run `maintenance.runOnce()` on a `setInterval`, add unit tests for every refund boundary (exactly 7 days, 6 days 23 hours, exactly 2 days, 1 day 23 hours, event started, `Math.floor`, invalid inputs), and report the real totals."

**What came back:**

- `test/build-4.test.js` updated for Build 8 semantics and made deterministic: event `startsAt` moved to `2027-12-05T17:00:00Z` (clearly in the future); paid-cancel now asserts `200`, `status: "refunded"`, `refundCents: 1000000` (event > 7 days out => 100%); seat expectation corrected because a paid-cancel now releases seats once (`seatsLeft` back to full capacity `3`). Seats math re-traced: capacity 3 → book 2 → pay → refunded-cancel (+2) → book 1 → cancel (+1) → 3.
- `src/server.js` now schedules `setInterval(() => { void maintenance.runOnce().catch(...); }, 60_000)` sharing the same repository + clock + a `createSeatService`, with `unref()` so the timer never keeps the process alive; the existing `POST /api/maintenance/run` route is kept for tests. No change for tests, which drive `createApp`/`createApiRouter` directly.
- New `test/refundPolicy.test.js` unit-tests `calculateRefund` for every boundary: exactly 7 days => 100%; 6 days 23 hours => 50%; exactly 2 days => 50%; 1 day 23 hours => 0%; 7d+1h => 100%; 2d+1h => 50%; `Math.floor` on odd cents in the 50% tier; `EVENT_STARTED` at/after start; rejects non-integer/negative `amountCents`; rejects invalid dates.
- `npm test` (Node 24, `node --test`, zero external packages): **71 tests, 7 suites, 71 pass, 0 fail**. The only output is Node's `ExperimentalWarning` that `node:sqlite` is experimental — not a test failure. Build 8 suite green: refund boundaries, repeat-cancel/no-double-release, unpaid-hold expiry + `BOOKING_EXPIRED`, paid-unaffected, waitlist FIFO + timed offer + accept + offer-expiry-passes-on; Build 4, Build 7, S08 oversell (50 racing bookings on 1 seat → exactly 1 success / 49 `SOLD_OUT`), S02–S06, and `mergeSort` all still green.

**What was wrong (or "nothing"):**

Resolved. The single Prompt 1 failure was a stale Build 4 expectation (`INVALID_STATE` for cancelling paid) superseded by Build 8's refund-on-cancel rule; the test now asserts the new behavior and uses a fixed future date so it is not flaky. The `setInterval` server scheduling and the full refund-boundary test coverage were added to match `docs/build-8.md`. `npm test` is green. Files changed for Prompt 2: `test/build-4.test.js`, `test/refundPolicy.test.js` (new), `src/server.js`. A pre-existing leftover `_tmp_debug.mjs` scratch file and generated SQLite files (`data/ticketing.db-shm`, `data/ticketing.db-wal`) were **not** committed.

### Files changed (Build 8)

- `src/lib/clock.js` (new)
- `src/domain/refundPolicy.js` (new)
- `src/domain/errors.js`
- `src/services/bookingService.js`
- `src/services/seatService.js` (new)
- `src/services/waitlistService.js` (new)
- `src/jobs/maintenance.js` (new)
- `src/http/routes.js`
- `src/http/app.js`
- `src/server.js`
- `src/lib/mockPaymentGateway.js`
- `src/db/schema.sql`
- `src/db/connection.js`
- `src/repositories/memory.js`
- `src/repositories/sqlite.js`
- `public/js/api.js`
- `public/js/pages/event.js`
- `public/js/pages/tickets.js`
- `test/build-8.test.js` (new)
- `test/refundPolicy.test.js` (new)
- `test/build-4.test.js`
- `test/oversell.test.js`
- `docs/ai-log.md`

### Unsure / rules to re-check

- **Cancelling a paid booking uses `paid -> refunded`**, not `paid -> cancelled`. The Build 3 state machine allows both `paid -> cancelled` and `paid -> refunded`; Build 8's wording ("cancel a booking and get a refund") suggests refund. I transition paid bookings to `refunded`. Re-check against the intended final-state convention.
- **Waitlist-held seats:** when a seat is freed and offered to a waitlister, the tier's `sold` is left unchanged (seat stays held for the offer holder); it is only released back to public if the offer expires unaccepted. Confirm `sold` accounting matches expectations.
- **`OFFER_EXPIRED`** is raised when accepting after `expiresAt`; expiry is also processed by `expireWaitlistOffers`. Re-check the accept/expiry race.
- **EVENT_STARTED** is thrown by `calculateRefund` when `now >= startsAt`, which makes cancelling a paid booking for an already-started event fail. Re-check whether paid-cancel-after-start should instead refund 0% and release seats (S09 says 1 day away => nothing refunded but seats released, which still applies while the event has not started).
- **`docs/debugging-exercise.md`** is referenced by the prompt but "when your instructor gives it to you"; it is not present, so the debugging write-up could not be completed here.

# AI Log — Build 9: QR Check-In, CI, Security & Demo Readiness

## Workflow & Approach
- Split the implementation cleanly into backend changes first (`src/db/`, `src/lib/`, `src/repositories/`, `src/services/`, `src/http/`, `src/routes/`), followed by frontend updates (`public/`), CI configuration (`.github/workflows/ci.yml`), security documentation (`docs/security-checklist.md`), `.env.example`, and automated tests (`test/build-9.test.js`).
- Requested complete file bodies rather than partial diffs so every file could be reviewed in full before pasting and running `npm test`.

## What the AI Got Right
- **Signed ticket tokens (`src/lib/ticketToken.js`):** Separated ticket verification from login JWTs (`src/lib/token.js`) using HMAC-SHA256 from `node:crypto` and `timingSafeEqual`, restricting the payload strictly to `{ ref, iat }` with no personal data and requiring `TICKET_TOKEN_SECRET` from the environment with no hardcoded production fallback.
- **Atomic door check-in (`src/repositories/sqlite.js`, `src/services/checkinService.js`):** Implemented check-in with a single conditional `UPDATE` (`WHERE reference = ? AND status = 'paid'`) rather than a read-then-write, ensuring only one of two simultaneous scans is admitted while duplicates return the original `checked_in_at` timestamp.
- **Security hardening & CI:** Added `Content-Security-Policy` (without inline scripts), `X-Content-Type-Options: nosniff`, and `Referrer-Policy` headers, per-IP rate limiting on login and check-in, and a GitHub Actions workflow running `npm test` on Node 22.

## What Needed Review & Adjustment ("What the AI Got Wrong")
1. **Unverified vendored QR encoder interface (`public/js/qr.js`):** Because `public/js/qr.js` was treated as a black box and not inspected directly during generation, the AI had to write a multi-fallback adapter (`encodeQr`, `generateQr`, `createQr`, `renderQr`, `toSvg`, `default`) in `public/js/pages/tickets.js` instead of calling the exact exported function directly—requiring manual verification against the vendored module's actual signature.
2. **Assumed defaults for unspecified constraints:** Where the prompt left details open—such as the HTTP status code for malformed/forged ticket codes (`400 VALIDATION` vs. `401`/`422`) and per-IP rate-limiter windows/thresholds (`10/min` for login, `30/min` for check-in)—the AI chose defaults that needed explicit review against our API conventions.
3. **Incremental full-file discipline:** In its initial response, the AI generated backend, frontend, CI, and test snippets all at once instead of strictly completing backend files in full before moving to the frontend, requiring a course correction to enforce full-file backend-first delivery.

## Verification Status
- [x] `npm test` passes locally, including forged token, duplicate scan, cancelled booking, wrong role (`FORBIDDEN`), and simultaneous scan tests.
- [ ] Full browser walkthrough verified with `TOKEN_SECRET` and `TICKET_TOKEN_SECRET` set (organizer publish -> attendee book & pay -> QR code on `tickets.html` -> staff check-in & duplicate rejection on `checkin.html`).
- [ ] Pushed to GitHub with no secrets committed and verified green in GitHub Actions.