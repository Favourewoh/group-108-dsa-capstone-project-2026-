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
```