import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/connection.js';
import { createApp } from '../src/http/app.js';
import { createApiRouter } from '../src/http/routes.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

let server;
let baseUrl;
let db;

before(async () => {
  db = openDatabase(':memory:');
  const repository = createSqliteRepository({ db });
  const router = createApiRouter({ repository });
  server = createApp({ router });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  db?.close?.();
});

async function api(path, { method = 'GET', body, userId } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (userId !== undefined) {
    headers['x-user-id'] = userId;
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test('Build 4: REST API covers create, publish, book, pay, cancel and errors', async () => {
  const unauthenticated = await api('/api/events', {
    method: 'POST',
    body: { title: 'No user', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
  });
  assert.equal(unauthenticated.status, 401);
  assert.equal(unauthenticated.body.error.code, 'UNAUTHENTICATED');

  const created = await api('/api/events', {
    method: 'POST',
    userId: 'org-1',
    body: {
      title: 'Lagos Tech Meetup',
      city: 'Lagos',
      venue: 'Landmark Centre',
      startsAt: '2026-12-05T17:00:00Z',
    },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.status, 'draft');
  const eventId = created.body.id;

  const drafts = await api('/api/events');
  assert.equal(drafts.status, 200);
  assert.deepEqual(drafts.body.events, []);

  const publishWithoutTier = await api(`/api/events/${eventId}/publish`, {
    method: 'POST',
    userId: 'org-1',
  });
  assert.equal(publishWithoutTier.status, 409);
  assert.equal(publishWithoutTier.body.error.code, 'INVALID_STATE');

  const tier = await api(`/api/events/${eventId}/tiers`, {
    method: 'POST',
    userId: 'org-1',
    body: { name: 'General', priceCents: 500000, capacity: 3 },
  });
  assert.equal(tier.status, 201);
  assert.equal(tier.body.sold, 0);
  assert.equal(tier.body.seatsLeft, 3);
  const tierId = tier.body.id;

  const published = await api(`/api/events/${eventId}/publish`, {
    method: 'POST',
    userId: 'org-1',
  });
  assert.equal(published.status, 200);
  assert.equal(published.body.status, 'published');

  const search = await api('/api/events?city=lagos&sort=price');
  assert.equal(search.status, 200);
  assert.equal(search.body.events.length, 1);
  assert.equal(search.body.events[0].id, eventId);

  const oneEvent = await api(`/api/events/${eventId}`);
  assert.equal(oneEvent.status, 200);
  assert.equal(oneEvent.body.tiers[0].seatsLeft, 3);

  const booking = await api('/api/bookings', {
    method: 'POST',
    userId: 'ada',
    body: { tierId, quantity: 2 },
  });
  assert.equal(booking.status, 201);
  assert.equal(booking.body.status, 'pending');
  assert.equal(booking.body.amountCents, 1000000);
  const reference = booking.body.reference;

  const wrongViewer = await api(`/api/bookings/${reference}`, { userId: 'grace' });
  assert.equal(wrongViewer.status, 403);
  assert.equal(wrongViewer.body.error.code, 'FORBIDDEN');

  const wrongPayer = await api(`/api/bookings/${reference}/pay`, {
    method: 'POST',
    userId: 'grace',
    body: { paymentToken: 'tok_success' },
  });
  assert.equal(wrongPayer.status, 403);

  const declined = await api(`/api/bookings/${reference}/pay`, {
    method: 'POST',
    userId: 'ada',
    body: { paymentToken: 'tok_declined' },
  });
  assert.equal(declined.status, 402);
  assert.equal(declined.body.error.code, 'PAYMENT_DECLINED');

  const stillPending = await api(`/api/bookings/${reference}`, { userId: 'ada' });
  assert.equal(stillPending.status, 200);
  assert.equal(stillPending.body.status, 'pending');

  const paid = await api(`/api/bookings/${reference}/pay`, {
    method: 'POST',
    userId: 'ada',
    body: { paymentToken: 'tok_success' },
  });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.status, 'paid');

  const paidAgain = await api(`/api/bookings/${reference}/pay`, {
    method: 'POST',
    userId: 'ada',
    body: { paymentToken: 'tok_success' },
  });
  assert.equal(paidAgain.status, 409);
  assert.equal(paidAgain.body.error.code, 'INVALID_TRANSITION');

  const paidCancel = await api(`/api/bookings/${reference}/cancel`, {
    method: 'POST',
    userId: 'ada',
  });
  assert.equal(paidCancel.status, 409);
  assert.equal(paidCancel.body.error.code, 'INVALID_STATE');

  const second = await api('/api/bookings', {
    method: 'POST',
    userId: 'ada',
    body: { tierId, quantity: 1 },
  });
  assert.equal(second.status, 201);

  const cancelled = await api(`/api/bookings/${second.body.reference}/cancel`, {
    method: 'POST',
    userId: 'ada',
  });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, 'cancelled');

  const afterCancel = await api(`/api/events/${eventId}`);
  assert.equal(afterCancel.status, 200);
  assert.equal(afterCancel.body.tiers[0].seatsLeft, 1);

  const unpublished = await api(`/api/events/${eventId}/unpublish`, {
    method: 'POST',
    userId: 'org-1',
  });
  assert.equal(unpublished.status, 200);
  assert.equal(unpublished.body.status, 'draft');

  const hidden = await api('/api/events');
  assert.deepEqual(hidden.body.events, []);
});