import { DomainError, ErrorCodes } from '../domain/errors.js';
import { createSqliteRepository } from '../repositories/sqlite.js';
import { createBookingService } from '../services/bookingService.js';
import { createEventService } from '../services/eventService.js';
import { createAuthService } from '../services/authService.js';
import { createCheckinService } from '../services/checkinService.js';
import { createMockPaymentGateway } from '../lib/mockPaymentGateway.js';
import { createRateLimiter, getClientIp } from '../lib/rateLimit.js';
import { createGuards } from './guards.js';
import { createRouter } from './router.js';
import { systemClock } from '../lib/clock.js';
import { createSeatService } from '../services/seatService.js';
import { createWaitlistService } from '../services/waitlistService.js';
import { createMaintenanceJobs } from '../jobs/maintenance.js';

function optionalInteger(value, fieldName) {
  if (value === null) {
    return null;
  }
  if (value.trim() === '') {
    throw new DomainError(ErrorCodes.VALIDATION, `${fieldName} must be a whole number`);
  }
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) {
    throw new DomainError(ErrorCodes.VALIDATION, `${fieldName} must be a whole number`);
  }
  return number;
}

function queryCriteria(query) {
  const maxPriceCents = optionalInteger(query.get('maxPriceCents'), 'maxPriceCents');
  return {
    q: query.get('q') ?? undefined,
    city: query.get('city') ?? undefined,
    from: query.get('from') ?? undefined,
    to: query.get('to') ?? undefined,
    maxPriceCents,
    onlyAvailable: query.get('onlyAvailable') === 'true',
  };
}

export function createApiRouter({
  repository = createSqliteRepository(),
  paymentGateway = createMockPaymentGateway(),
  authService = createAuthService({ repository }),
  guards = createGuards({ authService, repository }),
  clock = systemClock,
  holdMs = 10 * 60 * 1000,
  offerHoldMs = 15 * 60 * 1000,
  ticketSecret,
  checkinRateLimiter = createRateLimiter({ windowMs: 60_000, maxAttempts: 30 }),
} = {}) {
  const eventService = createEventService({ repository });
  const seatService = createSeatService({ repository, clock, offerHoldMs });
  const waitlistService = createWaitlistService({ repository, clock, offerHoldMs });
  const bookingService = createBookingService({ repository, paymentGateway, clock, seatService });
  const checkinService = createCheckinService({ repository, clock, ticketSecret });
  const maintenance = createMaintenanceJobs({ repository, clock, holdMs, seatService });
  const router = createRouter();
  const requireOrganizer = guards.requireRole('organizer');
  const requireStaff = guards.requireRole('staff');

  router.post('/api/events', async ({ req, body }) => {
    const user = await requireOrganizer(req);
    const event = await eventService.createEvent(body, user.id);
    return { status: 201, body: event };
  });

  router.get('/api/events/mine', async ({ req }) => {
    const user = await requireOrganizer(req);
    const events = await eventService.listOrganizerEvents(user.id);
    return { status: 200, body: { events } };
  });

  router.post('/api/events/:id/tiers', async ({ req, body, params }) => {
    const user = await requireOrganizer(req);
    const tier = await eventService.addTier(params.id, body, user.id);
    return { status: 201, body: tier };
  });

  router.post('/api/events/:id/publish', async ({ req, params }) => {
    const user = await requireOrganizer(req);
    const event = await eventService.publishEvent(params.id, user.id);
    return { status: 200, body: event };
  });

  router.post('/api/events/:id/unpublish', async ({ req, params }) => {
    const user = await requireOrganizer(req);
    const event = await eventService.unpublishEvent(params.id, user.id);
    return { status: 200, body: event };
  });

  router.get('/api/events', async ({ query }) => {
    const events = await eventService.listEvents(queryCriteria(query), query.get('sort') ?? 'date');
    return { status: 200, body: { events } };
  });

  router.get('/api/events/:id', async ({ params }) => {
    const event = await eventService.getEvent(params.id);
    return { status: 200, body: event };
  });

  router.post('/api/bookings', async ({ req, body }) => {
    const user = await guards.requireUser(req);
    const booking = await bookingService.book(body, user.id);
    return { status: 201, body: booking };
  });

  router.get('/api/bookings', async ({ req }) => {
    const user = await guards.requireUser(req);
    const bookings = typeof repository.listBookingsByUserId === 'function'
      ? await repository.listBookingsByUserId(user.id)
      : (await repository.listBookings()).filter((b) => b.userId === user.id);
    return { status: 200, body: { bookings } };
  });

  router.get('/api/bookings/:reference', async ({ req, params }) => {
    const user = await guards.requireUser(req);
    const booking = await bookingService.getBooking(params.reference);
    await guards.requireBookingOwner(booking, user);
    return { status: 200, body: booking };
  });

  router.get('/api/bookings/:reference/ticket', async ({ req, params }) => {
    const user = await guards.requireUser(req);
    const booking = await bookingService.getBooking(params.reference);
    await guards.requireBookingOwner(booking, user);
    const ticket = await checkinService.issueTicketToken(params.reference, { userId: user.id });
    return { status: 200, body: ticket };
  });

  router.post('/api/bookings/:reference/pay', async ({ req, body, params }) => {
    const user = await guards.requireUser(req);
    const booking = await bookingService.getBooking(params.reference);
    await guards.requireBookingOwner(booking, user);
    const paid = await bookingService.payBooking(params.reference, {
      userId: user.id,
      paymentToken: body?.paymentToken,
    });
    return { status: 200, body: paid };
  });

  router.get('/api/bookings/:reference/refund-quote', async ({ req, params }) => {
    const user = await guards.requireUser(req);
    const quote = await bookingService.refundQuote(params.reference, { userId: user.id });
    return { status: 200, body: quote };
  });

  router.post('/api/bookings/:reference/cancel', async ({ req, params }) => {
    const user = await guards.requireUser(req);
    const booking = await bookingService.getBooking(params.reference);
    await guards.requireBookingOwner(booking, user);
    const cancelled = await bookingService.cancelBooking(params.reference, {
      userId: user.id,
    });
    return { status: 200, body: cancelled };
  });

  router.post('/api/checkin', async ({ req, body }) => {
    checkinRateLimiter.consume(getClientIp(req));
    const staff = await requireStaff(req);
    const result = await checkinService.checkin(
      {
        token: body?.token,
        code: body?.code,
        eventId: body?.eventId,
      },
      staff,
    );
    return { status: 200, body: result };
  });

  router.post('/api/waitlist', async ({ req, body }) => {
    const user = await guards.requireUser(req);
    const entry = await waitlistService.joinWaitlist({ tierId: body?.tierId, userId: user.id });
    return { status: 201, body: entry };
  });

  router.get('/api/waitlist/offers', async ({ req }) => {
    const user = await guards.requireUser(req);
    const offers = await waitlistService.listMyOffers(user.id);
    return { status: 200, body: { offers } };
  });

  router.post('/api/waitlist/offers/:id/accept', async ({ req, params }) => {
    const user = await guards.requireUser(req);
    const result = await waitlistService.acceptOffer({ offerId: params.id, userId: user.id });
    return { status: 200, body: result };
  });

  router.post('/api/maintenance/run', async () => {
    const result = await maintenance.runOnce();
    return { status: 200, body: result };
  });

  return router;
}