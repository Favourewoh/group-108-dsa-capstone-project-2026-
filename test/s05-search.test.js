import test from 'node:test';
import assert from 'node:assert/strict';
import { filterEvents, sortEvents, searchEvents } from '../src/domain/eventSearch.js';
import { mergeSort } from '../src/domain/sorting.js';

function sampleEvents() {
  return [
    { id: 'e1', title: 'Lagos Tech Meetup', venue: 'Hall A', city: 'Lagos', date: '2026-12-05T17:00:00.000Z', minPriceCents: 500000, seatsLeft: 10 },
    { id: 'e2', title: 'Abuja Jazz Night', venue: 'Club', city: 'Abuja', date: '2026-12-06T17:00:00.000Z', minPriceCents: 300000, seatsLeft: 5 },
    { id: 'e3', title: 'Lagos Food Fair', venue: 'Park', city: 'Lagos', date: '2026-12-04T10:00:00.000Z', minPriceCents: 100000, seatsLeft: 0 },
    { id: 'e4', title: 'Abuja Tech Expo', venue: 'Center', city: 'Abuja', date: '2026-12-05T17:00:00.000Z', minPriceCents: null, seatsLeft: 50 },
  ];
}

test('S05: search by q matches title ignoring case', () => {
  const events = sampleEvents();
  const result = filterEvents(events, { q: 'JAZZ' });
  assert.deepEqual(result.map((e) => e.title), ['Abuja Jazz Night']);
});

test('S05: filter by city matches exactly ignoring case', () => {
  const events = sampleEvents();
  const result = filterEvents(events, { city: 'lagos' });
  assert.deepEqual(result.map((e) => e.city), ['Lagos', 'Lagos']);
  assert.equal(result.length, 2);
});

test('S05: max price filters by cheapest tier, excludes no-tier events, sort by price cheapest first', () => {
  const events = sampleEvents();
  const result = searchEvents(events, { maxPriceCents: 300000 }, 'price');
  assert.deepEqual(result.map((e) => e.id), ['e3', 'e2']); // 100000, 300000; e4 has no tiers
  assert.ok(result.every((e) => e.minPriceCents !== null));
});

test('S05: sort by date earliest first; same day keeps title order (tie break by title)', () => {
  const events = [
    { id: 'b', title: 'Zed Event', venue: 'V', city: 'Lagos', date: '2026-12-05T17:00:00.000Z', minPriceCents: 100, seatsLeft: 1 },
    { id: 'a', title: 'Alpha Event', venue: 'V', city: 'Lagos', date: '2026-12-05T17:00:00.000Z', minPriceCents: 100, seatsLeft: 1 },
    { id: 'c', title: 'Early Event', venue: 'V', city: 'Lagos', date: '2026-12-01T10:00:00.000Z', minPriceCents: 100, seatsLeft: 1 },
  ];
  const result = sortEvents(events, 'date');
  assert.deepEqual(result.map((e) => e.id), ['c', 'a', 'b']);
});

test('S05: date-only "to" includes whole day (event at 5PM on 2026-12-05 included)', () => {
  const events = [
    { id: 'e1', title: 'Late', venue: 'V', city: 'Lagos', date: '2026-12-05T17:00:00.000Z', minPriceCents: 100, seatsLeft: 1 },
    { id: 'e2', title: 'Next day', venue: 'V', city: 'Lagos', date: '2026-12-06T00:00:00.000Z', minPriceCents: 100, seatsLeft: 1 },
  ];
  const result = filterEvents(events, { to: '2026-12-05' });
  assert.deepEqual(result.map((e) => e.id), ['e1']);
});

test('S05: bad date, non-whole price, or unknown sort option rejects with VALIDATION', () => {
  const events = sampleEvents();
  assert.throws(() => filterEvents(events, { from: 'nope' }), (err) => err && err.name === 'DomainError' && err.code === 'VALIDATION');
  assert.throws(() => filterEvents(events, { to: '2026-99-99' }), (err) => err && err.code === 'VALIDATION');
  assert.throws(() => filterEvents(events, { maxPriceCents: 12.5 }), (err) => err && err.code === 'VALIDATION');
  assert.throws(() => filterEvents(events, { maxPriceCents: -1 }), (err) => err && err.code === 'VALIDATION');
  assert.throws(() => sortEvents(events, 'cheapest'), (err) => err && err.code === 'VALIDATION');
});

test('S05: original list is unchanged after filtering and sorting', () => {
  const events = sampleEvents();
  const snapshot = JSON.parse(JSON.stringify(events));
  filterEvents(events, { q: 'Lagos', city: 'Lagos', maxPriceCents: 500000, from: '2026-12-01', to: '2026-12-31' });
  sortEvents(events, 'price');
  searchEvents(events, { q: 'Tech' }, 'availability');
  assert.deepEqual(events, snapshot);
});

test('mergeSort is stable (equal items keep original order)', () => {
  const items = [
    { id: 'a', key: 1 },
    { id: 'b', key: 2 },
    { id: 'c', key: 1 },
    { id: 'd', key: 2 },
    { id: 'e', key: 1 },
  ];
  const sorted = mergeSort(items, (x, y) => x.key - y.key);
  assert.deepEqual(sorted.filter((x) => x.key === 1).map((x) => x.id), ['a', 'c', 'e']);
  assert.deepEqual(sorted.filter((x) => x.key === 2).map((x) => x.id), ['b', 'd']);
  assert.deepEqual(items.map((x) => x.id), ['a', 'b', 'c', 'd', 'e']);
});

test('mergeSort handles empty list and does not mutate input', () => {
  const empty = [];
  const out = mergeSort(empty, (a, b) => a - b);
  assert.deepEqual(out, []);
  assert.notEqual(out, empty);

  const one = [{ n: 1 }];
  const outOne = mergeSort(one, (a, b) => a.n - b.n);
  assert.deepEqual(outOne, [{ n: 1 }]);
  assert.notEqual(outOne, one);
  assert.deepEqual(one, [{ n: 1 }]);
});
