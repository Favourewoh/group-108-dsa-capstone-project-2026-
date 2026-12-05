import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createEvent, addTier } from '../src/domain/inventory.js';

test('S03: adds a tier with 0 sold and seats left = capacity', () => {
  const store = createStore();
  const event = createEvent(store, { title: 'T', city: 'Lagos', venue: 'V', date: '2026-12-05T10:00:00Z' });
  const tier = addTier(store, event.id, { name: 'General', priceCents: 500000, capacity: 100 });

  assert.equal(tier.name, 'General');
  assert.equal(tier.priceCents, 500000);
  assert.equal(tier.capacity, 100);
  assert.equal(tier.capacity - (tier.sold ?? (tier.capacity - tier.seatsAvailable)), 100);
  assert.equal(tier.seatsAvailable, 100);
  assert.equal(tier.eventId, event.id);
  assert.ok(tier.id);
});

test('S03: rejects non-integer price or capacity < 1 with VALIDATION', () => {
  const store = createStore();
  const event = createEvent(store, { title: 'T', city: 'Lagos', venue: 'V', date: '2026-12-05T10:00:00Z' });
  const bad = [
    { name: 'A', priceCents: 10.5, capacity: 10 },
    { name: 'A', priceCents: -1, capacity: 10 },
    { name: 'A', priceCents: '500', capacity: 10 },
    { name: 'A', priceCents: 500, capacity: 0 },
    { name: 'A', priceCents: 500, capacity: -1 },
    { name: 'A', priceCents: 500, capacity: 1.2 },
  ];
  for (const input of bad) {
    assert.throws(() => addTier(store, event.id, input), (err) => err && err.code === 'VALIDATION');
  }
});

test('S03: adding tier to missing event is NOT_FOUND', () => {
  const store = createStore();
  assert.throws(
    () => addTier(store, 'evt_missing', { name: 'G', priceCents: 100, capacity: 10 }),
    (err) => err && err.code === 'NOT_FOUND',
  );
});
