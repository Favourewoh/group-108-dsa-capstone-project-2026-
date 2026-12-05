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

  function createEvent({ title, city = '', venue = '', date = null, startsAt = null } = {}) {
    const cleanTitle = assertNonEmptyString(title, 'title');
    const cleanCity = assertNonEmptyString(city, 'city');
    if (typeof venue !== 'string') {
      throw new DomainError(ErrorCodes.VALIDATION, 'venue must be a string');
    }
    const cleanVenue = venue.trim();
    const rawDate = date ?? startsAt;
    if (rawDate === null || rawDate === undefined || rawDate === '') {
      throw new DomainError(ErrorCodes.VALIDATION, 'date must be a valid ISO date');
    }
    const parsed = Date.parse(rawDate);
    if (!Number.isFinite(parsed)) {
      throw new DomainError(ErrorCodes.VALIDATION, 'date must be a valid ISO date');
    }
    const isoDate = new Date(parsed).toISOString();

    const event = {
      id: newId('evt'),
      title: cleanTitle,
      city: cleanCity,
      venue: cleanVenue,
      date: isoDate,
      startsAt: isoDate,
      status: 'draft',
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

  function bookTickets({ eventId, tierId, attendeeName, attendeeEmail = '', quantity } = {}) {
    const tier = getTierOrThrow(tierId);
    const event = getEventOrThrow(tier.eventId);
    if (eventId !== undefined && eventId !== null && eventId !== '') {
      const cleanEventId = assertNonEmptyString(eventId, 'eventId');
      if (cleanEventId !== event.id) {
        throw new DomainError(ErrorCodes.VALIDATION, 'tier does not belong to event');
      }
    }
    if (event.status !== 'published') {
      throw new DomainError(ErrorCodes.INVALID_STATE, 'event is not published');
    }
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
      status: 'pending',
      cancelledAt: null,
      createdAt: new Date().toISOString(),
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

  function publishEvent(eventId) {
    const event = getEventOrThrow(eventId);
    if (event.tierIds.length === 0) {
      throw new DomainError(ErrorCodes.INVALID_STATE, 'cannot publish an event with no ticket tiers');
    }
    event.status = 'published';
    return { ...event, tierIds: [...event.tierIds] };
  }

  function unpublishEvent(eventId) {
    const event = getEventOrThrow(eventId);
    event.status = 'draft';
    return { ...event, tierIds: [...event.tierIds] };
  }

  function listEventSummaries({ publishedOnly = true } = {}) {
    const summaries = [];
    for (const event of eventsById.values()) {
      if (publishedOnly && event.status !== 'published') {
        continue;
      }
      let minPriceCents = null;
      let seatsLeft = 0;
      for (const tierId of event.tierIds) {
        const tier = tiersById.get(tierId);
        if (!tier) continue;
        seatsLeft += tier.seatsAvailable;
        if (minPriceCents === null || tier.priceCents < minPriceCents) {
          minPriceCents = tier.priceCents;
        }
      }
      summaries.push({
        id: event.id,
        title: event.title,
        city: event.city ?? '',
        venue: event.venue,
        date: event.date ?? event.startsAt,
        status: event.status ?? 'draft',
        minPriceCents,
        seatsLeft,
        tierCount: event.tierIds.length,
      });
    }
    return summaries;
  }

  const store = {
    createEvent,
    addTier,
    bookTickets,
    cancelBooking,
    findBookingByReference,
    joinWaitlist,
    peekNextWaitlist,
    popNextWaitlist,
    getEventSummary,
    publishEvent,
    unpublishEvent,
    listEventSummaries,
  };
  return store;
}

// Standalone helpers (Build 2 prompt signature) that delegate to a store instance.
export function publishEvent(store, eventId) {
  return store.publishEvent(eventId);
}

export function unpublishEvent(store, eventId) {
  return store.unpublishEvent(eventId);
}

export function listEventSummaries(store, options = {}) {
  return store.listEventSummaries(options);
}

export function createEvent(store, input) {
  return store.createEvent(input);
}

export function addTier(store, eventId, input) {
  return store.addTier({ ...input, eventId });
}

export function bookTickets(store, input) {
  return store.bookTickets(input);
}

export function cancelBooking(store, bookingIdOrReference) {
  return store.cancelBooking(bookingIdOrReference);
}

export function findBookingByReference(store, reference) {
  return store.findBookingByReference(reference);
}

export function joinWaitlist(store, input) {
  const result = store.joinWaitlist(input);
  return result.entry ?? result;
}