import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/connection.js';
import { createApp } from '../src/http/app.js';
import { createApiRouter } from '../src/http/routes.js';
import { createAuthRouter } from '../src/routes/auth.js';
import { createAuthService } from '../src/services/authService.js';
import { createGuards } from '../src/http/guards.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

let server;
let baseUrl;
let db;

before(async () => {
  db = openDatabase(':memory:');
  const repository = createSqliteRepository({ db });
  const authService = createAuthService({ repository });
  const guards = createGuards({ authService, repository });
  const authRouter = createAuthRouter({ authService, requireUser: guards.requireUser });
  const router = createApiRouter({ repository, authService, guards });
  server = createApp({ router, routers: [authRouter] });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  db?.close?.();
});

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (token) {
    headers.authorization = `Bearer ${token}`;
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
    body: { title: 'No user', city: 'Lagos', startsAt: '2027-12-05T17:00:00Z' },
  });
  assert.equal(unauthenticated.status, 401);
  assert.equal(unauthenticated.body.error.code, 'UNAUTHENTICATED');

  const orgSignup = await api('/api/auth/signup', {
    method: 'POST',
    body: { email: 'org-1@example.com', password: 'password123', role: 'organizer' },
  });
  assert.equal(orgSignup.status, 201);

  const orgLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'org-1@example.com', password: 'password123' },
  });
  assert.equal(orgLogin.status, 200);
  const orgToken = orgLogin.body.token;

  const adaSignup = await api('/api/auth/signup', {
    method: 'POST',
    body: { email: 'ada@example.com', password: 'password123', role: 'attendee' },
  });
  assert.equal(adaSignup.status, 201);
  const adaToken = adaSignup.body.token;

  const graceSignup = await api('/api/auth/signup', {
    method: 'POST',
    body: { email: 'grace@example.com', password: 'password123', role: 'attendee' },
  });
  assert.equal(graceSignup.status, 201);
  const graceToken = graceSignup.body.token;

  const created = await api('/api/events', {
    method: 'POST',
    token: orgToken,
    body: {
      title: 'Lagos Tech Meetup',
      city: 'Lagos',
      venue: 'Landmark Centre',
      startsAt: '2027-12-05T17:00:00Z',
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
    token: orgToken,
  });
  assert.equal(publishWithoutTier.status, 409);
  assert.equal(publishWithoutTier.body.error.code, 'INVALID_STATE');

  const tier = await api(`/api/events/${eventId}/tiers`, {
    method: 'POST',
    token: orgToken,
    body: { name: 'General', priceCents: 500000, capacity: 3 },
  });
  assert.equal(tier.status, 201);
  assert.equal(tier.body.sold, 0);
  assert.equal(tier.body.seatsLeft, 3);
  const tierId = tier.body.id;

  const published = await api(`/api/events/${eventId}/publish`, {
    method: 'POST',
    token: orgToken,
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
    token: adaToken,
    body: { tierId, quantity: 2 },
  });
  assert.equal(booking.status, 201);
  assert.equal(booking.body.status, 'pending');
  assert.equal(booking.body.amountCents, 1000000);
  const reference = booking.body.reference;

  const wrongViewer = await api(`/api/bookings/${reference}`, { token: graceToken });
  assert.equal(wrongViewer.status, 404);
  assert.equal(wrongViewer.body.error.code, 'NOT_FOUND');

  const wrongPayer = await api(`/api/bookings/${reference}/pay`, {
    method: 'POST',
    token: graceToken,
    body: { paymentToken: 'tok_success' },
  });
  assert.equal(wrongPayer.status, 404);
  assert.equal(wrongPayer.body.error.code, 'NOT_FOUND');

  const declined = await api(`/api/bookings/${reference}/pay`, {
    method: 'POST',
    token: adaToken,
    body: { paymentToken: 'tok_declined' },
  });
  assert.equal(declined.status, 402);
  assert.equal(declined.body.error.code, 'PAYMENT_DECLINED');

  const stillPending = await api(`/api/bookings/${reference}`, { token: adaToken });
  assert.equal(stillPending.status, 200);
  assert.equal(stillPending.body.status, 'pending');

  const paid = await api(`/api/bookings/${reference}/pay`, {
    method: 'POST',
    token: adaToken,
    body: { paymentToken: 'tok_success' },
  });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.status, 'paid');

  const paidAgain = await api(`/api/bookings/${reference}/pay`, {
    method: 'POST',
    token: adaToken,
    body: { paymentToken: 'tok_success' },
  });
  assert.equal(paidAgain.status, 409);
  assert.equal(paidAgain.body.error.code, 'INVALID_TRANSITION');

  // Build 8: cancelling a paid booking is allowed; it refunds per the time-based
  // policy and releases seats once. Event starts >7 days out => 100% refund.
  const paidCancel = await api(`/api/bookings/${reference}/cancel`, {
    method: 'POST',
    token: adaToken,
  });
  assert.equal(paidCancel.status, 200);
  assert.equal(paidCancel.body.status, 'refunded');
  assert.equal(paidCancel.body.refundCents, 1000000);

  const second = await api('/api/bookings', {
    method: 'POST',
    token: adaToken,
    body: { tierId, quantity: 1 },
  });
  assert.equal(second.status, 201);

  const cancelled = await api(`/api/bookings/${second.body.reference}/cancel`, {
    method: 'POST',
    token: adaToken,
  });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, 'cancelled');

  const afterCancel = await api(`/api/events/${eventId}`);
  assert.equal(afterCancel.status, 200);
  // Build 8: paid-cancel refund released 2 seats, then 1 booked + 1 cancelled => back to full capacity.
  assert.equal(afterCancel.body.tiers[0].seatsLeft, 3);

  const unpublished = await api(`/api/events/${eventId}/unpublish`, {
    method: 'POST',
    token: orgToken,
  });
  assert.equal(unpublished.status, 200);
  assert.equal(unpublished.body.status, 'draft');

  const hidden = await api('/api/events');
  assert.deepEqual(hidden.body.events, []);
});