import { DomainError, ErrorCodes } from './errors.js';
import { newId, newReference } from './ids.js';
import { Queue } from './waitlistQueue.js';

const MIN_TICKETS_PER_BOOKING = 1;
const MAX_TICKETS_PER_BOOKING = 10;

function assertNonEmptyString(value, fieldName) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new DomainError(
      ErrorCodes.VALIDATION,
      `${fieldName} must be a non-empty string`
    );
  }
  return value.trim();
}

function assertWholeCents(amount, fieldName) {
  if (typeof amount !== 'number' || !Number.isInteger(amount) || !Number.isSafeInteger(amount) || amount < 0) {
    throw new DomainError(
      ErrorCodes.VALIDATION,
      `${fieldName} must be a non-negative integer number of whole cents`
    );
  }
}

function assertPositiveInteger(value, fieldName) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new DomainError(
      ErrorCodes.VALIDATION,
      `${fieldName} must be a positive integer`
    );
  }
}

function generateUniqueReference(bookingsByReference) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const ref = newReference(6);
    if (!bookingsByReference.has(ref)) {
      return ref;
    }
  }
  throw new DomainError(
    ErrorCodes.CONFLICT,
    'Unable to generate a unique booking reference'
  );
}

export function createStore() {
  const eventsById = new Map();
  const tiersById = new Map();
  const bookingsById = new Map();
  const bookingsByReference = new Map();
  const waitlistsByEventId = new Map();

  function getEventOrThrow(eventId) {
    const cleanId = assertNonEmptyString(eventId, 'eventId');
    const event = eventsById.get(cleanId);
    if (!event) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Event not found: ${cleanId}`);
    }
    return event;
  }

  function getTierOrThrow(tierId) {
    const cleanId = assertNonEmptyString(tierId, 'tierId');
    const tier = tiersById.get(cleanId);
    if (!tier) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${cleanId}`);
    }
    return tier;
  }

  function getOrCreateWaitlistQueue(eventId) {
    let queue = waitlistsByEventId.get(eventId);
    if (!queue) {
      queue = new Queue();
      waitlistsByEventId.set(eventId, queue);
    }
    return queue;
  }

  function createEvent({ title, venue = '', startsAt = null } = {}) {
    const cleanTitle = assertNonEmptyString(title, 'title');
    if (typeof venue !== 'string') {
      throw new DomainError(ErrorCodes.VALIDATION, 'venue must be a string');
    }

    const event = {
      id: newId('evt'),
      title: cleanTitle,
      venue: venue.trim(),
      startsAt,
      tierIds: [],
    };

    eventsById.set(event.id, event);
    waitlistsByEventId.set(event.id, new Queue());
    return { ...event, tierIds: [...event.tierIds] };
  }

  function addTier({ eventId, name, priceCents, capacity } = {}) {
    const event = getEventOrThrow(eventId);
    const cleanName = assertNonEmptyString(name, 'name');
    assertWholeCents(priceCents, 'priceCents');
    assertPositiveInteger(capacity, 'capacity');

    const tier = {
      id: newId('tier'),
      eventId: event.id,
      name: cleanName,
      priceCents,
      capacity,
      seatsAvailable: capacity,
    };

    tiersById.set(tier.id, tier);
    event.tierIds.push(tier.id);

    return { ...tier };
  }

  function bookTickets({ tierId, attendeeName, attendeeEmail = '', quantity } = {}) {
    const tier = getTierOrThrow(tierId);
    const cleanAttendeeName = assertNonEmptyString(attendeeName, 'attendeeName');

    if (typeof attendeeEmail !== 'string') {
      throw new DomainError(ErrorCodes.VALIDATION, 'attendeeEmail must be a string');
    }

    if (
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity < MIN_TICKETS_PER_BOOKING ||
      quantity > MAX_TICKETS_PER_BOOKING
    ) {
      throw new DomainError(
        ErrorCodes.VALIDATION,
        `quantity must be an integer between ${MIN_TICKETS_PER_BOOKING} and ${MAX_TICKETS_PER_BOOKING}`
      );
    }

    if (tier.seatsAvailable < quantity) {
      throw new DomainError(
        ErrorCodes.SOLD_OUT,
        `Not enough seats available in tier "${tier.name}" (${tier.seatsAvailable} left, ${quantity} requested)`
      );
    }

    const totalCents = tier.priceCents * quantity;
    if (!Number.isSafeInteger(totalCents)) {
      throw new DomainError(ErrorCodes.VALIDATION, 'Total amount exceeds safe integer cents');
    }

    const reference = generateUniqueReference(bookingsByReference);
    const booking = {
      id: newId('bkg'),
      reference,
      eventId: tier.eventId,
      tierId: tier.id,
      attendeeName: cleanAttendeeName,
      attendeeEmail: attendeeEmail.trim(),
      quantity,
      unitPriceCents: tier.priceCents,
      totalCents,
      status: 'CONFIRMED',
      cancelledAt: null,
    };

    // Mutate only after all validations and capacity checks pass.
    tier.seatsAvailable -= quantity;
    bookingsById.set(booking.id, booking);
    bookingsByReference.set(booking.reference, booking);

    return { ...booking };
  }

  function cancelBooking(bookingIdOrReference) {
    const key = assertNonEmptyString(bookingIdOrReference, 'bookingIdOrReference');
    const booking = bookingsById.get(key) ?? bookingsByReference.get(key);

    if (!booking) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Booking not found: ${key}`);
    }

    if (booking.status === 'CANCELLED') {
      throw new DomainError(
        ErrorCodes.ALREADY_CANCELLED,
        `Booking ${booking.reference} has already been cancelled`
      );
    }

    const tier = tiersById.get(booking.tierId);
    if (!tier) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${booking.tierId}`);
    }

    const nextAvailable = tier.seatsAvailable + booking.quantity;
    if (nextAvailable > tier.capacity) {
      throw new DomainError(
        ErrorCodes.CONFLICT,
        `Releasing ${booking.quantity} seats would exceed tier capacity (${tier.capacity})`
      );
    }

    tier.seatsAvailable = nextAvailable;
    booking.status = 'CANCELLED';
    booking.cancelledAt = new Date().toISOString();

    return { ...booking };
  }

  function findBookingByReference(reference) {
    if (typeof reference !== 'string' || reference.trim().length === 0) {
      return undefined;
    }
    const booking = bookingsByReference.get(reference.trim().toUpperCase());
    return booking ? { ...booking } : undefined;
  }

  function joinWaitlist({ eventId, attendeeName, attendeeEmail = '', quantity = 1 } = {}) {
    const event = getEventOrThrow(eventId);
    const cleanAttendeeName = assertNonEmptyString(attendeeName, 'attendeeName');

    if (typeof attendeeEmail !== 'string') {
      throw new DomainError(ErrorCodes.VALIDATION, 'attendeeEmail must be a string');
    }

    if (
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity < MIN_TICKETS_PER_BOOKING ||
      quantity > MAX_TICKETS_PER_BOOKING
    ) {
      throw new DomainError(
        ErrorCodes.VALIDATION,
        `quantity must be an integer between ${MIN_TICKETS_PER_BOOKING} and ${MAX_TICKETS_PER_BOOKING}`
      );
    }

    const entry = {
      id: newId('wl'),
      eventId: event.id,
      attendeeName: cleanAttendeeName,
      attendeeEmail: attendeeEmail.trim(),
      quantity,
      joinedAt: new Date().toISOString(),
    };

    const queue = getOrCreateWaitlistQueue(event.id);
    queue.enqueue(entry);

    return {
      entry: { ...entry },
      position: queue.size,
    };
  }

  function peekNextWaitlist(eventId) {
    const event = getEventOrThrow(eventId);
    const queue = getOrCreateWaitlistQueue(event.id);
    const next = queue.peek();
    return next ? { ...next } : undefined;
  }

  function popNextWaitlist(eventId) {
    const event = getEventOrThrow(eventId);
    const queue = getOrCreateWaitlistQueue(event.id);
    const next = queue.dequeue();
    return next ? { ...next } : undefined;
  }

  function getEventSummary(eventId) {
    const event = getEventOrThrow(eventId);
    const tiers = event.tierIds.map((id) => ({ ...tiersById.get(id) }));
    const waitlist = getOrCreateWaitlistQueue(event.id).toArray();
    return {
      event: { ...event, tierIds: [...event.tierIds] },
      tiers,
      waitlistCount: waitlist.length,
      waitlist,
    };
  }

  return {
    createEvent,
    addTier,
    bookTickets,
    cancelBooking,
    findBookingByReference,
    joinWaitlist,
    peekNextWaitlist,
    popNextWaitlist,
    getEventSummary,
  };
}