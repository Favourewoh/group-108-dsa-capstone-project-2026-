# AI Log

## Build 1 — Domain Core in the Terminal

### Prompt 1: Initial Domain Core, Demo, and Lookup Benchmark

**What I asked:**
I provided `README.md` and `docs/build-1.md` and asked the AI to set `"type": "module"` in `package.json`, add `"demo"` and `"benchmark"` scripts, and create six plain JavaScript (ES module) files with no external packages:
1. `src/domain/errors.js` — `DomainError` extending `Error` with a machine-readable `code`.
2. `src/domain/ids.js` — `newId()` and `newReference()` using `node:crypto` (never `Math.random`), generating a short, readable booking reference safe to read aloud.
3. `src/domain/waitlistQueue.js` — a linked-list FIFO `Queue` class with private fields and $O(1)$ `enqueue`, `dequeue`, `peek`, and `size` (without `array.shift()`).
4. `src/domain/inventory.js` — `createStore()`, `createEvent`, `addTier`, `bookTickets`, `cancelBooking`, `findBookingByReference`, and `joinWaitlist`, enforcing whole-cent money, 1–10 tickets per booking, atomic `SOLD_OUT` failures, single-release cancellations, and $O(1)$ reference lookup with a `Map`.
5. `scripts/demo.js` — end-to-end terminal walkthrough where an event sells out, a booking is refused, two people join the waitlist, a booking is cancelled, and the next person in line is named.
6. `scripts/benchmark-lookup.js` — timing comparison between `Map.get` and `Array.find` across a large booking dataset.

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