import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createEvent, addTier, publishEvent, bookTickets } from '../src/domain/inventory.js';

function setup() {
  const store = createStore();
  const event = createEvent(store, { title: 'Show', city: 'Lagos', venue: 'V', date: '2026-12-05T10:00:00Z' });
  const tier = addTier(store, event.id, { name: 'General', priceCents: 500000, capacity: 3 });
  publishEvent(store, event.id);
  return { store, event, tier };
}

test('S06: booking creates pending booking for qty, whole cents total, seats left reduced', () => {
  const { store, event, tier } = setup();
  const booking = bookTickets(store, { eventId: event.id, tierId: tier.id, attendeeName: 'Ada', quantity: 2 });
  assert.equal(booking.status, 'pending');
  assert.equal(booking.quantity, 2);
  assert.equal(booking.unitPriceCents, 500000);
  assert.equal(booking.totalCents, 1000000);
  assert.ok(Number.isInteger(booking.totalCents));
  assert.ok(typeof booking.reference === 'string' && booking.reference.length > 0);
  const summary = store.getEventSummary(event.id);
  const updatedTier = summary.tiers.find((t) => t.id === tier.id);
  const sold = updatedTier.capacity - updatedTier.seatsAvailable;
  assert.equal(sold, 2);
  assert.equal(updatedTier.seatsAvailable, 1);
});

test('S06: booking more than seats left is SOLD_OUT and nothing changes', () => {
  const { store, event, tier } = setup();
  bookTickets(store, { eventId: event.id, tierId: tier.id, attendeeName: 'Ada', quantity: 2 });
  const before = store.getEventSummary(event.id).tiers.find((t) => t.id === tier.id).seatsAvailable;
  assert.throws(
    () => bookTickets(store, { eventId: event.id, tierId: tier.id, attendeeName: 'Bayo', quantity: 2 }),
    (err) => err && err.name === 'DomainError' && err.code === 'SOLD_OUT',
  );
  const after = store.getEventSummary(event.id).tiers.find((t) => t.id === tier.id).seatsAvailable;
  assert.equal(after, before);
});

test('S06: quantity 0/negative/fractional/>10 rejected with VALIDATION', () => {
  const { store, event, tier } = setup();
  const bad = [0, -1, 1.5, 11, 100];
  for (const quantity of bad) {
    const before = store.getEventSummary(event.id).tiers.find((t) => t.id === tier.id).seatsAvailable;
    assert.throws(
      () => bookTickets(store, { eventId: event.id, tierId: tier.id, attendeeName: 'Ada', quantity }),
      (err) => err && err.code === 'VALIDATION',
    );
    const after = store.getEventSummary(event.id).tiers.find((t) => t.id === tier.id).seatsAvailable;
    assert.equal(after, before);
  }
});
