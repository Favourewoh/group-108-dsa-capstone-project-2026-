import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createEvent, addTier, publishEvent, unpublishEvent, listEventSummaries } from '../src/domain/inventory.js';

test('S04: publishing a draft event with tiers makes it visible on public list', () => {
  const store = createStore();
  const event = createEvent(store, { title: 'Show', city: 'Lagos', venue: 'V', date: '2026-12-05T10:00:00Z' });
  addTier(store, event.id, { name: 'General', priceCents: 1000, capacity: 10 });
  const published = publishEvent(store, event.id);
  assert.equal(published.status, 'published');
  const publicList = listEventSummaries(store, { publishedOnly: true });
  assert.equal(publicList.length, 1);
  assert.equal(publicList[0].id, event.id);
});

test('S04: publishing an event with no tiers is INVALID_STATE', () => {
  const store = createStore();
  const event = createEvent(store, { title: 'No tiers', city: 'Lagos', venue: 'V', date: '2026-12-05T10:00:00Z' });
  assert.throws(() => publishEvent(store, event.id), (err) => err && err.name === 'DomainError' && err.code === 'INVALID_STATE');
  assert.equal(event.status, 'draft');
});

test('S04: unpublishing a published event hides it from public list but keeps it in store', () => {
  const store = createStore();
  const event = createEvent(store, { title: 'Show', city: 'Lagos', venue: 'V', date: '2026-12-05T10:00:00Z' });
  addTier(store, event.id, { name: 'General', priceCents: 1000, capacity: 10 });
  publishEvent(store, event.id);
  const draft = unpublishEvent(store, event.id);
  assert.equal(draft.status, 'draft');
  const publicList = listEventSummaries(store, { publishedOnly: true });
  assert.equal(publicList.length, 0);
  const all = listEventSummaries(store, { publishedOnly: false });
  assert.equal(all.length, 1);
  assert.equal(all[0].status, 'draft');
});
