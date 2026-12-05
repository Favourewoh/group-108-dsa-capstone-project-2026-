import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createEvent, listEventSummaries } from '../src/domain/inventory.js';

test('S02: creates a draft event with a new id and not public', () => {
  const store = createStore();
  const event = createEvent(store, {
    title: 'Tech Conf',
    city: 'Lagos',
    venue: 'Hall A',
    date: '2026-12-05T10:00:00.000Z',
  });

  assert.equal(typeof event.id, 'string');
  assert.ok(event.id.length > 0);
  assert.equal(event.status, 'draft');
  assert.equal(event.title, 'Tech Conf');
  assert.equal(event.city, 'Lagos');
  assert.equal(event.venue, 'Hall A');
  assert.equal(Date.parse(event.date), Date.parse('2026-12-05T10:00:00.000Z'));

  const publicList = listEventSummaries(store, { publishedOnly: true });
  assert.equal(publicList.length, 0);
});

test('S02: rejects missing title/city or invalid date with VALIDATION and saves nothing', () => {
  const store = createStore();
  const badInputs = [
    { title: '', city: 'Lagos', venue: 'V', date: '2026-12-05T10:00:00.000Z' },
    { title: 'T', city: '', venue: 'V', date: '2026-12-05T10:00:00.000Z' },
    { title: 'T', city: 'Lagos', venue: 'V', date: 'not-a-date' },
    { title: 'T', city: 'Lagos', venue: 'V', date: '' },
    { city: 'Lagos', venue: 'V', date: '2026-12-05T10:00:00.000Z' },
  ];

  for (const input of badInputs) {
    assert.throws(
      () => createEvent(store, input),
      (err) => err && err.name === 'DomainError' && err.code === 'VALIDATION',
    );
  }
  const all = listEventSummaries(store, { publishedOnly: false });
  assert.equal(all.length, 0);
});
