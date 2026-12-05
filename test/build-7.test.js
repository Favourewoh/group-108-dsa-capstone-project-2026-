import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createAuthService } from '../src/services/authService.js';
import { createAuthRouter } from '../src/routes/auth.js';
import { createApiRouter } from '../src/http/routes.js';
import { createGuards } from '../src/http/guards.js';
import { createApp } from '../src/http/app.js';
import { signToken } from '../src/lib/token.js';

const SECRET = 'build-7-verification-secret';

describe('Build 7 Done When verification', () => {
  let server;
  let baseUrl;
  let db;

  before(async () => {
    db = openDatabase(':memory:');
    const repository = createSqliteRepository({ db });
    const authService = createAuthService({ repository, tokenSecret: SECRET });
    const guards = createGuards({ authService, repository });

    const authRouter = createAuthRouter({ authService, requireUser: guards.requireUser });
    const apiRouter = createApiRouter({ repository, authService, guards });

    server = createApp({
      router: apiRouter,
      routers: [authRouter],
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (db) {
      db.close();
    }
  });

  async function api(routePath, { method = 'GET', token, body } = {}) {
    const headers = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token) {
      headers.authorization = `Bearer ${token}`;
    }
    const res = await fetch(`${baseUrl}${routePath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, body: json };
  }

  it('supports organizer signup, event creation, tier creation, publishing, and attendee booking + payment', async () => {
    const orgSignup = await api('/api/auth/signup', {
      method: 'POST',
      body: { email: 'org.flow@example.com', password: 'password123', role: 'organizer' },
    });
    assert.equal(orgSignup.status, 201);
    assert.ok(orgSignup.body.token);
    assert.equal(orgSignup.body.user.role, 'organizer');

    const orgLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'org.flow@example.com', password: 'password123' },
    });
    assert.equal(orgLogin.status, 200);
    const orgToken = orgLogin.body.token;

    const createEvt = await api('/api/events', {
      method: 'POST',
      token: orgToken,
      body: {
        title: 'Lagos Build Night',
        city: 'Lagos',
        venue: 'Landmark Centre',
        startsAt: '2026-12-20T18:00:00.000Z',
      },
    });
    assert.equal(createEvt.status, 201);
    const eventId = createEvt.body.id;

    const addTierRes = await api(`/api/events/${eventId}/tiers`, {
      method: 'POST',
      token: orgToken,
      body: { name: 'Standard', priceCents: 250000, capacity: 10 },
    });
    assert.equal(addTierRes.status, 201);
    const tierId = addTierRes.body.id;

    const publishRes = await api(`/api/events/${eventId}/publish`, {
      method: 'POST',
      token: orgToken,
    });
    assert.equal(publishRes.status, 200);
    assert.equal(publishRes.body.status, 'published');

    const attSignup = await api('/api/auth/signup', {
      method: 'POST',
      body: { email: 'att.flow@example.com', password: 'password123', role: 'attendee' },
    });
    assert.equal(attSignup.status, 201);
    const attToken = attSignup.body.token;

    const bookRes = await api('/api/bookings', {
      method: 'POST',
      token: attToken,
      body: { tierId, quantity: 2 },
    });
    assert.equal(bookRes.status, 201);
    assert.equal(bookRes.body.status, 'pending');
    assert.equal(bookRes.body.amountCents, 500000);

    const payRes = await api(`/api/bookings/${bookRes.body.reference}/pay`, {
      method: 'POST',
      token: attToken,
      body: { paymentToken: 'tok_success' },
    });
    assert.equal(payRes.status, 200);
    assert.equal(payRes.body.status, 'paid');
  });

  it('rejects bad tokens, expired tokens, and wrong-role access', async () => {
    const badToken = await api('/api/auth/me', { token: 'invalid.token.here' });
    assert.equal(badToken.status, 401);
    assert.equal(badToken.body.error?.code, 'UNAUTHENTICATED');

    const expired = signToken(
      { sub: 'usr-expired', role: 'attendee' },
      { secret: SECRET, expiresInSeconds: 5, nowSeconds: 1000 },
    );
    const expiredRes = await api('/api/auth/me', { token: expired });
    assert.equal(expiredRes.status, 401);
    assert.equal(expiredRes.body.error?.code, 'UNAUTHENTICATED');

    const attendee = await api('/api/auth/signup', {
      method: 'POST',
      body: { email: 'rolecheck.att@example.com', password: 'password123', role: 'attendee' },
    });
    const forbiddenEvent = await api('/api/events', {
      method: 'POST',
      token: attendee.body.token,
      body: {
        title: 'Should Fail',
        city: 'Abuja',
        venue: 'Arena',
        startsAt: '2026-12-22T18:00:00.000Z',
      },
    });
    assert.equal(forbiddenEvent.status, 403);
    assert.equal(forbiddenEvent.body.error?.code, 'FORBIDDEN');
  });

  it('prevents one attendee from reading another attendee booking and one organizer from editing another event', async () => {
    const orgA = await api('/api/auth/signup', {
      method: 'POST',
      body: { email: 'orgA@example.com', password: 'password123', role: 'organizer' },
    });
    const orgB = await api('/api/auth/signup', {
      method: 'POST',
      body: { email: 'orgB@example.com', password: 'password123', role: 'organizer' },
    });
    const attA = await api('/api/auth/signup', {
      method: 'POST',
      body: { email: 'attA@example.com', password: 'password123', role: 'attendee' },
    });
    const attB = await api('/api/auth/signup', {
      method: 'POST',
      body: { email: 'attB@example.com', password: 'password123', role: 'attendee' },
    });

    const evtA = await api('/api/events', {
      method: 'POST',
      token: orgA.body.token,
      body: {
        title: 'Organizer A Event',
        city: 'Lagos',
        venue: 'Hall A',
        startsAt: '2026-12-25T16:00:00.000Z',
      },
    });
    assert.equal(evtA.status, 201);

    const orgBTierAttempt = await api(`/api/events/${evtA.body.id}/tiers`, {
      method: 'POST',
      token: orgB.body.token,
      body: { name: 'Intrusion Tier', priceCents: 100000, capacity: 5 },
    });
    assert.equal(orgBTierAttempt.status, 403);
    assert.equal(orgBTierAttempt.body.error?.code, 'FORBIDDEN');

    const orgBPublishAttempt = await api(`/api/events/${evtA.body.id}/publish`, {
      method: 'POST',
      token: orgB.body.token,
    });
    assert.equal(orgBPublishAttempt.status, 403);
    assert.equal(orgBPublishAttempt.body.error?.code, 'FORBIDDEN');

    const tierA = await api(`/api/events/${evtA.body.id}/tiers`, {
      method: 'POST',
      token: orgA.body.token,
      body: { name: 'General', priceCents: 150000, capacity: 20 },
    });
    await api(`/api/events/${evtA.body.id}/publish`, {
      method: 'POST',
      token: orgA.body.token,
    });

    const bookingA = await api('/api/bookings', {
      method: 'POST',
      token: attA.body.token,
      body: { tierId: tierA.body.id, quantity: 1 },
    });
    assert.equal(bookingA.status, 201);

    const attBReadBookingA = await api(`/api/bookings/${bookingA.body.reference}`, {
      token: attB.body.token,
    });
    assert.ok([403, 404].includes(attBReadBookingA.status));
  });
});