import { DomainError, ErrorCodes } from '../domain/errors.js';
import { createMemoryRepository } from '../repositories/memory.js';
import { createBookingService } from '../services/bookingService.js';
import { createEventService } from '../services/eventService.js';
import { createMockPaymentGateway } from '../lib/mockPaymentGateway.js';
import { createRouter } from './router.js';

function requireUserId(req) {
  const header = req.headers['x-user-id'];
  if (typeof header !== 'string' || header.trim() === '') {
    throw new DomainError(
      ErrorCodes.UNAUTHENTICATED,
      'x-user-id header is required for this request',
    );
  }
  return header.trim();
}

function optionalUserId(req) {
  const header = req.headers['x-user-id'];
  return typeof header === 'string' && header.trim() !== '' ? header.trim() : null;
}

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
  repository = createMemoryRepository(),
  paymentGateway = createMockPaymentGateway(),
} = {}) {
  const eventService = createEventService({ repository });
  const bookingService = createBookingService({ repository, paymentGateway });
  const router = createRouter();

  router.post('/api/events', async ({ req, body }) => {
    const event = await eventService.createEvent(body, requireUserId(req));
    return { status: 201, body: event };
  });

  router.post('/api/events/:id/tiers', async ({ req, body, params }) => {
    requireUserId(req);
    const tier = await eventService.addTier(params.id, body);
    return { status: 201, body: tier };
  });

  router.post('/api/events/:id/publish', async ({ req, params }) => {
    requireUserId(req);
    const event = await eventService.publishEvent(params.id);
    return { status: 200, body: event };
  });

  router.post('/api/events/:id/unpublish', async ({ req, params }) => {
    requireUserId(req);
    const event = await eventService.unpublishEvent(params.id);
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
    const booking = await bookingService.book(body, requireUserId(req));
    return { status: 201, body: booking };
  });

  router.get('/api/bookings/:reference', async ({ req, params }) => {
    const booking = await bookingService.getBooking(params.reference);
    const userId = optionalUserId(req);
    if (userId && booking.userId !== userId) {
      throw new DomainError(ErrorCodes.FORBIDDEN, 'Only the person who booked can view it');
    }
    return { status: 200, body: booking };
  });

  router.post('/api/bookings/:reference/pay', async ({ req, body, params }) => {
    const booking = await bookingService.payBooking(params.reference, {
      userId: requireUserId(req),
      paymentToken: body?.paymentToken,
    });
    return { status: 200, body: booking };
  });

  router.post('/api/bookings/:reference/cancel', async ({ req, params }) => {
    const booking = await bookingService.cancelBooking(params.reference, {
      userId: requireUserId(req),
    });
    return { status: 200, body: booking };
  });

  return router;
}
