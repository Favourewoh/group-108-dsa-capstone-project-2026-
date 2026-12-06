import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createAuthService } from '../src/services/authService.js';
import { createAuthRouter } from '../src/routes/auth.js';
import { createApiRouter } from '../src/http/routes.js';
import { createGuards } from '../src/http/guards.js';
import { createApp } from '../src/http/app.js';
import { createClock } from '../src/lib/clock.js';

const SECRET = 'build-8-secret';

function makeApp(nowMs = Date.parse('2026-06-01T10:00:00.000Z')) {
  let current = nowMs;
  const clock = createClock(() => new Date(current));
  const db = openDatabase(':memory:');
  const repository = createSqliteRepository({ db });
  const authService = createAuthService({ repository, tokenSecret: SECRET });
  const guards = createGuards({ authService, repository });
  const authRouter = createAuthRouter({ authService, requireUser: guards.requireUser });
  const apiRouter = createApiRouter({ repository, authService, guards, clock, holdMs: 10 * 60 * 1000, offerHoldMs: 15 * 60 * 1000 });
  const server = createApp({ router: apiRouter, routers: [authRouter] });
  return { server, db, clock, setNow(ms) { current = ms; }, advance(ms) { current += ms; } };
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return `http://127.0.0.1:${port}`;
}

async function api(baseUrl, routePath, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${routePath}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}

describe('Build 8 refunds/waitlist/expiry', () => {
  let ctx; let baseUrl;
  before(async () => { ctx = makeApp(Date.parse('2026-06-01T10:00:00.000Z')); baseUrl = await listen(ctx.server); });
  after(async () => { if (ctx?.server) await new Promise((r) => ctx.server.close(r)); if (ctx?.db) ctx.db.close(); });

  async function setupPaidBooking(startsAt) {
    const org = await api(baseUrl, '/api/auth/signup', { method: 'POST', body: { email: `org${Math.random()}@e.com`, password: 'password123', role: 'organizer' } });
    const att = await api(baseUrl, '/api/auth/signup', { method: 'POST', body: { email: `att${Math.random()}@e.com`, password: 'password123', role: 'attendee' } });
    const evt = await api(baseUrl, '/api/events', { method: 'POST', token: org.body.token, body: { title: 'E', city: 'Lagos', venue: 'V', startsAt } });
    const tier = await api(baseUrl, `/api/events/${evt.body.id}/tiers`, { method: 'POST', token: org.body.token, body: { name: 'General', priceCents: 10000, capacity: 1 } });
    await api(baseUrl, `/api/events/${evt.body.id}/publish`, { method: 'POST', token: org.body.token });
    const booking = await api(baseUrl, '/api/bookings', { method: 'POST', token: att.body.token, body: { tierId: tier.body.id, quantity: 1 } });
    const paid = await api(baseUrl, `/api/bookings/${booking.body.reference}/pay`, { method: 'POST', token: att.body.token, body: { paymentToken: 'tok_success' } });
    return { org: org.body, att: att.body, event: evt.body, tier: tier.body, booking: paid.body, attToken: att.body.token, orgToken: org.body.token };
  }

  it('refund boundaries: 7+ days full, 2-7 days half, <2 days zero but seats released', async () => {
    // 10 days before => full refund
    const a = await setupPaidBooking('2026-06-11T10:00:00.000Z'); // now 2026-06-01 => 10 days
    const cancelA = await api(baseUrl, `/api/bookings/${a.booking.reference}/cancel`, { method: 'POST', token: a.attToken });
    assert.equal(cancelA.status, 200);
    assert.equal(cancelA.body.status, 'refunded');
    assert.equal(cancelA.body.refundCents, 10000);
    const eventA = await api(baseUrl, `/api/events/${a.event.id}`);
    assert.equal(eventA.body.tiers[0].seatsLeft, 1);

    // 3 days before => 50%
    const b = await setupPaidBooking('2026-06-04T10:00:00.000Z'); // 3 days
    const cancelB = await api(baseUrl, `/api/bookings/${b.booking.reference}/cancel`, { method: 'POST', token: b.attToken });
    assert.equal(cancelB.status, 200);
    assert.equal(cancelB.body.refundCents, 5000);
    const eventB = await api(baseUrl, `/api/events/${b.event.id}`);
    assert.equal(eventB.body.tiers[0].seatsLeft, 1);

    // 1 day before => 0 refund but seats released
    const c = await setupPaidBooking('2026-06-02T10:00:00.000Z'); // 1 day
    const cancelC = await api(baseUrl, `/api/bookings/${c.booking.reference}/cancel`, { method: 'POST', token: c.attToken });
    assert.equal(cancelC.status, 200);
    assert.equal(cancelC.body.refundCents, 0);
    assert.equal(cancelC.body.status, 'refunded');
    const eventC = await api(baseUrl, `/api/events/${c.event.id}`);
    assert.equal(eventC.body.tiers[0].seatsLeft, 1);
  });

  it('rejects repeat cancel/refund without double seat release', async () => {
    const a = await setupPaidBooking('2026-06-11T10:00:00.000Z');
    const first = await api(baseUrl, `/api/bookings/${a.booking.reference}/cancel`, { method: 'POST', token: a.attToken });
    assert.equal(first.status, 200);
    const second = await api(baseUrl, `/api/bookings/${a.booking.reference}/cancel`, { method: 'POST', token: a.attToken });
    assert.equal(second.status, 409);
    const event = await api(baseUrl, `/api/events/${a.event.id}`);
    assert.equal(event.body.tiers[0].seatsLeft, 1); // not 2
  });

  it('expires unpaid pending bookings; paying expired hold fails with BOOKING_EXPIRED and no money moved', async () => {
    const org = await api(baseUrl, '/api/auth/signup', { method: 'POST', body: { email: `org2${Math.random()}@e.com`, password: 'password123', role: 'organizer' } });
    const att = await api(baseUrl, '/api/auth/signup', { method: 'POST', body: { email: `att2${Math.random()}@e.com`, password: 'password123', role: 'attendee' } });
    const evt = await api(baseUrl, '/api/events', { method: 'POST', token: org.body.token, body: { title: 'E2', city: 'Lagos', venue: 'V', startsAt: '2026-06-20T10:00:00.000Z' } });
    const tier = await api(baseUrl, `/api/events/${evt.body.id}/tiers`, { method: 'POST', token: org.body.token, body: { name: 'General', priceCents: 10000, capacity: 1 } });
    await api(baseUrl, `/api/events/${evt.body.id}/publish`, { method: 'POST', token: org.body.token });
    const booking = await api(baseUrl, '/api/bookings', { method: 'POST', token: att.body.token, body: { tierId: tier.body.id, quantity: 1 } });
    assert.equal(booking.status, 201);

    // advance past 10 minutes and run maintenance
    ctx.advance(11 * 60 * 1000);
    const run = await api(baseUrl, '/api/maintenance/run', { method: 'POST' });
    assert.equal(run.status, 200);
    assert.equal(run.body.expiredHolds.length, 1);

    const pay = await api(baseUrl, `/api/bookings/${booking.body.reference}/pay`, { method: 'POST', token: att.body.token, body: { paymentToken: 'tok_success' } });
    assert.equal(pay.status, 409);
    assert.equal(pay.body.error.code, 'BOOKING_EXPIRED');

    const stored = await api(baseUrl, `/api/bookings/${booking.body.reference}`, { token: att.body.token });
    assert.equal(stored.body.status, 'cancelled');
    assert.equal(stored.body.paidAt, undefined);
  });

  it('does not affect paid bookings during hold expiry', async () => {
    const s = await setupPaidBooking('2026-06-20T10:00:00.000Z');
    ctx.advance(11 * 60 * 1000);
    await api(baseUrl, '/api/maintenance/run', { method: 'POST' });
    const stored = await api(baseUrl, `/api/bookings/${s.booking.reference}`, { token: s.attToken });
    assert.equal(stored.body.status, 'paid');
  });

  it('waitlist FIFO, timed offer, accept, and offer expiry passes seat to next person', async () => {
    // fresh context for deterministic timing
    const c = makeApp(Date.parse('2026-07-01T10:00:00.000Z'));
    const url = await listen(c.server);
    try {
      const org = await api(url, '/api/auth/signup', { method: 'POST', body: { email: 'orgw@e.com', password: 'password123', role: 'organizer' } });
      const a1 = await api(url, '/api/auth/signup', { method: 'POST', body: { email: 'a1@e.com', password: 'password123', role: 'attendee' } });
      const a2 = await api(url, '/api/auth/signup', { method: 'POST', body: { email: 'a2@e.com', password: 'password123', role: 'attendee' } });
      const evt = await api(url, '/api/events', { method: 'POST', token: org.body.token, body: { title: 'E3', city: 'Lagos', venue: 'V', startsAt: '2026-07-20T10:00:00.000Z' } });
      const tier = await api(url, `/api/events/${evt.body.id}/tiers`, { method: 'POST', token: org.body.token, body: { name: 'General', priceCents: 5000, capacity: 1 } });
      await api(url, `/api/events/${evt.body.id}/publish`, { method: 'POST', token: org.body.token });

      // sell out
      const b1 = await api(url, '/api/bookings', { method: 'POST', token: a1.body.token, body: { tierId: tier.body.id, quantity: 1 } });
      await api(url, `/api/bookings/${b1.body.reference}/pay`, { method: 'POST', token: a1.body.token, body: { paymentToken: 'tok_success' } });

      // join waitlist in order
      const w1 = await api(url, '/api/waitlist', { method: 'POST', token: a1.body.token, body: { tierId: tier.body.id } });
      const w2 = await api(url, '/api/waitlist', { method: 'POST', token: a2.body.token, body: { tierId: tier.body.id } });
      assert.equal(w1.status, 201);
      assert.equal(w2.status, 201);

      // cancel paid booking -> offer goes to first waitlister (FIFO)
      const cancel = await api(url, `/api/bookings/${b1.body.reference}/cancel`, { method: 'POST', token: a1.body.token });
      assert.equal(cancel.status, 200);

      const offers1 = await api(url, '/api/waitlist/offers', { token: a1.body.token });
      const offers2 = await api(url, '/api/waitlist/offers', { token: a2.body.token });
      assert.equal(offers1.body.offers.length, 1);
      assert.equal(offers2.body.offers.length, 0);

      // let offer expire, run maintenance -> pass to next
      c.advance(16 * 60 * 1000);
      const run = await api(url, '/api/maintenance/run', { method: 'POST' });
      assert.equal(run.status, 200);
      assert.equal(run.body.expiredOffers.length, 1);

      const offers1b = await api(url, '/api/waitlist/offers', { token: a1.body.token });
      const offers2b = await api(url, '/api/waitlist/offers', { token: a2.body.token });
      assert.equal(offers1b.body.offers.length, 0);
      assert.equal(offers2b.body.offers.length, 1);

      // accept second offer -> creates pending booking
      const accepted = await api(url, `/api/waitlist/offers/${offers2b.body.offers[0].id}/accept`, { method: 'POST', token: a2.body.token });
      assert.equal(accepted.status, 200);
      assert.equal(accepted.body.booking.status, 'pending');
      assert.equal(accepted.body.booking.userId, a2.body.user.id);

      // can pay accepted booking
      const pay = await api(url, `/api/bookings/${accepted.body.booking.reference}/pay`, { method: 'POST', token: a2.body.token, body: { paymentToken: 'tok_success' } });
      assert.equal(pay.status, 200);
      assert.equal(pay.body.status, 'paid');
    } finally {
      await new Promise((r) => c.server.close(r));
      c.db.close();
    }
  });
});
