import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createAuthService } from '../src/services/authService.js';
import { createCheckinService } from '../src/services/checkinService.js';
import { createAuthRouter } from '../src/routes/auth.js';
import { createApiRouter } from '../src/http/routes.js';
import { createGuards } from '../src/http/guards.js';
import { createApp } from '../src/http/app.js';
import { createClock } from '../src/lib/clock.js';
import { signTicketToken } from '../src/lib/ticketToken.js';

const LOGIN_SECRET = 'test-login-secret';
const TICKET_SECRET = 'test-ticket-secret';

describe('Build 9: QR check-in, security, and concurrency', () => {
  let server;
  let baseUrl;
  let db;
  let clock;
  let checkinService;

  before(async () => {
    clock = createClock(() => new Date('2026-08-10T09:00:00.000Z'));
    db = openDatabase(':memory:');
    const repository = createSqliteRepository({ db });
    const authService = createAuthService({ repository, tokenSecret: LOGIN_SECRET });
    const guards = createGuards({ authService, repository });
    checkinService = createCheckinService({
      repository,
      clock,
      ticketSecret: TICKET_SECRET,
    });

    const authRouter = createAuthRouter({ authService, requireUser: guards.requireUser });
    const apiRouter = createApiRouter({
      repository,
      authService,
      guards,
      clock,
      ticketSecret: TICKET_SECRET,
    });

    server = createApp({ router: apiRouter, routers: [authRouter] });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((r) => server.close(r));
    if (db) db.close();
  });

  async function req(routePath, { method = 'GET', token, body } = {}) {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${routePath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, headers: res.headers, body: json };
  }

  async function createPaidBooking({ prefix, startsAt = '2026-08-20T18:00:00.000Z' }) {
    const org = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: `org_${prefix}@example.com`, password: 'password123', role: 'organizer' },
    });
    const att = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: `att_${prefix}@example.com`, password: 'password123', role: 'attendee' },
    });
    const evt = await req('/api/events', {
      method: 'POST',
      token: org.body.token,
      body: { title: 'Door Event', city: 'Lagos', venue: 'Arena', startsAt },
    });
    const tier = await req(`/api/events/${evt.body.id}/tiers`, {
      method: 'POST',
      token: org.body.token,
      body: { name: 'General', priceCents: 20000, capacity: 5 },
    });
    await req(`/api/events/${evt.body.id}/publish`, {
      method: 'POST',
      token: org.body.token,
    });
    const booking = await req('/api/bookings', {
      method: 'POST',
      token: att.body.token,
      body: { tierId: tier.body.id, quantity: 1 },
    });
    const paid = await req(`/api/bookings/${booking.body.reference}/pay`, {
      method: 'POST',
      token: att.body.token,
      body: { paymentToken: 'tok_success' },
    });
    return {
      reference: paid.body.reference,
      attToken: att.body.token,
    };
  }

  it('sets security headers without inline scripts', async () => {
    const res = await req('/health');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(res.headers.get('referrer-policy'));
    const csp = res.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("script-src 'self'"));
    assert.ok(!csp.includes("'unsafe-inline'"));
  });

  it('rejects non-staff role on POST /api/checkin with FORBIDDEN', async () => {
    const paid = await createPaidBooking({ prefix: 'wrong_role' });
    const ticket = await req(`/api/bookings/${paid.reference}/ticket`, { token: paid.attToken });
    assert.equal(ticket.status, 200);

    const res = await req('/api/checkin', {
      method: 'POST',
      token: paid.attToken,
      body: { code: ticket.body.ticketToken },
    });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  it('rejects a forged or tampered ticket token as INVALID', async () => {
    const staff = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: 'staff_forged@example.com', password: 'password123', role: 'staff' },
    });
    const forged = signTicketToken('ABC-123', {
      secret: 'different-secret',
      nowSeconds: 1700000000,
    });

    const res = await req('/api/checkin', {
      method: 'POST',
      token: staff.body.token,
      body: { code: forged },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error.message, /INVALID/i);
  });

  it('rejects a cancelled booking ticket code', async () => {
    const paid = await createPaidBooking({ prefix: 'cancelled_ticket' });
    const ticket = await req(`/api/bookings/${paid.reference}/ticket`, { token: paid.attToken });
    await req(`/api/bookings/${paid.reference}/cancel`, {
      method: 'POST',
      token: paid.attToken,
    });

    const staff = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: 'staff_cancelled@example.com', password: 'password123', role: 'staff' },
    });
    const res = await req('/api/checkin', {
      method: 'POST',
      token: staff.body.token,
      body: { code: ticket.body.ticketToken },
    });
    assert.equal(res.status, 409);
  });

  it('rejects a duplicate scan and reports when it was first used', async () => {
    const paid = await createPaidBooking({ prefix: 'dup_scan' });
    const ticket = await req(`/api/bookings/${paid.reference}/ticket`, { token: paid.attToken });
    const staff = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: 'staff_dup@example.com', password: 'password123', role: 'staff' },
    });

    const first = await req('/api/checkin', {
      method: 'POST',
      token: staff.body.token,
      body: { code: ticket.body.ticketToken },
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.admitted, true);

    const second = await req('/api/checkin', {
      method: 'POST',
      token: staff.body.token,
      body: { code: ticket.body.ticketToken },
    });
    assert.equal(second.status, 409);
    assert.equal(second.body.error.details?.checkedInAt, first.body.checkedInAt);
    assert.ok(second.body.error.message.includes(first.body.checkedInAt));
  });

  it('admits exactly one of two simultaneous scans of the same code', async () => {
    const paid = await createPaidBooking({ prefix: 'sim_scan' });
    const issued = await checkinService.issueTicketToken(paid.reference);
    const staffA = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: 'staff_sim_a@example.com', password: 'password123', role: 'staff' },
    });
    const staffB = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: 'staff_sim_b@example.com', password: 'password123', role: 'staff' },
    });

    const [resA, resB] = await Promise.all([
      req('/api/checkin', {
        method: 'POST',
        token: staffA.body.token,
        body: { code: issued.ticketToken },
      }),
      req('/api/checkin', {
        method: 'POST',
        token: staffB.body.token,
        body: { code: issued.ticketToken },
      }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    assert.deepEqual(statuses, [200, 409]);
  });
});