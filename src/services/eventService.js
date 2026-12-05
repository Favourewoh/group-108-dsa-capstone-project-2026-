import { DomainError, ErrorCodes } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { searchEvents } from '../domain/eventSearch.js';

function nonEmptyString(value, fieldName) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError(ErrorCodes.VALIDATION, `${fieldName} must be a non-empty string`);
  }
  return value.trim();
}

function optionalString(value, fieldName) {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value !== 'string') {
    throw new DomainError(ErrorCodes.VALIDATION, `${fieldName} must be a string`);
  }
  return value.trim();
}

function wholeCents(value, fieldName) {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw new DomainError(
      ErrorCodes.VALIDATION,
      `${fieldName} must be a non-negative integer number of whole cents`,
    );
  }
  return value;
}

function positiveInteger(value, fieldName) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new DomainError(ErrorCodes.VALIDATION, `${fieldName} must be a positive integer`);
  }
  return value;
}

function parseEventDate(input) {
  const raw = input.date ?? input.startsAt;
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new DomainError(ErrorCodes.VALIDATION, 'startsAt must be a valid date');
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) {
    throw new DomainError(ErrorCodes.VALIDATION, 'startsAt must be a valid date');
  }
  return new Date(ms).toISOString();
}

function tierForResponse(tier) {
  return {
    ...tier,
    sold: tier.capacity - tier.seatsAvailable,
    seatsLeft: tier.seatsAvailable,
  };
}

function summaryFor(event, tiers) {
  const prices = tiers.map((tier) => tier.priceCents);
  return {
    id: event.id,
    title: event.title,
    city: event.city,
    venue: event.venue,
    date: event.date,
    startsAt: event.startsAt,
    status: event.status,
    minPriceCents: prices.length > 0 ? Math.min(...prices) : null,
    seatsLeft: tiers.reduce((total, tier) => total + tier.seatsAvailable, 0),
  };
}

export function createEventService({ repository } = {}) {
  if (!repository) {
    throw new TypeError('repository is required');
  }

  async function getEventOrThrow(eventId) {
    const id = nonEmptyString(eventId, 'eventId');
    const event = await repository.getEvent(id);
    if (!event) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Event not found: ${id}`);
    }
    return event;
  }

  async function assertOwner(eventId, actorId) {
    const event = await getEventOrThrow(eventId);
    const ownerId = nonEmptyString(actorId, 'actorId');
    if (event.organizerId !== ownerId) {
      throw new DomainError(ErrorCodes.FORBIDDEN, 'Only the event owner can modify this event');
    }
    return event;
  }

  async function createEvent(input = {}, organizerId) {
    const startsAt = parseEventDate(input);
    const event = {
      id: newId('evt'),
      organizerId: nonEmptyString(organizerId, 'organizerId'),
      title: nonEmptyString(input.title, 'title'),
      city: nonEmptyString(input.city, 'city'),
      venue: optionalString(input.venue, 'venue'),
      date: startsAt,
      startsAt,
      status: 'draft',
      createdAt: new Date().toISOString(),
    };
    return repository.createEvent(event);
  }

  async function addTier(eventId, input = {}, actorId) {
    const event = actorId ? await assertOwner(eventId, actorId) : await getEventOrThrow(eventId);
    const capacity = positiveInteger(input.capacity, 'capacity');
    const tier = {
      id: newId('tier'),
      eventId: event.id,
      name: nonEmptyString(input.name, 'name'),
      priceCents: wholeCents(input.priceCents, 'priceCents'),
      capacity,
      seatsAvailable: capacity,
      createdAt: new Date().toISOString(),
    };
    await repository.createTier(tier);
    return tierForResponse(tier);
  }

  async function publishEvent(eventId, actorId) {
    const event = actorId ? await assertOwner(eventId, actorId) : await getEventOrThrow(eventId);
    const tiers = await repository.listTiersByEvent(event.id);
    if (tiers.length === 0) {
      throw new DomainError(ErrorCodes.INVALID_STATE, 'Add at least one tier before publishing');
    }
    event.status = 'published';
    event.publishedAt = new Date().toISOString();
    await repository.updateEvent(event);
    return event;
  }

  async function unpublishEvent(eventId, actorId) {
    const event = actorId ? await assertOwner(eventId, actorId) : await getEventOrThrow(eventId);
    event.status = 'draft';
    delete event.publishedAt;
    await repository.updateEvent(event);
    return event;
  }

  async function getEvent(eventId) {
    const event = await getEventOrThrow(eventId);
    const tiers = await repository.listTiersByEvent(event.id);
    return { ...event, tiers: tiers.map(tierForResponse) };
  }

  async function listEvents(criteria = {}, sortBy = 'date') {
    const events = await repository.listEvents();
    const summaries = [];

    for (const event of events) {
      if (event.status !== 'published') {
        continue;
      }
      const tiers = await repository.listTiersByEvent(event.id);
      summaries.push(summaryFor(event, tiers));
    }

    return searchEvents(summaries, criteria, sortBy);
  }

  async function listOrganizerEvents(organizerId) {
    const ownerId = nonEmptyString(organizerId, 'organizerId');
    const events = await repository.listEvents();
    const results = [];

    for (const event of events) {
      if (event.organizerId !== ownerId) {
        continue;
      }
      const tiers = await repository.listTiersByEvent(event.id);
      results.push({
        ...event,
        tiers: tiers.map(tierForResponse),
      });
    }

    return results;
  }

  return {
    createEvent,
    addTier,
    publishEvent,
    unpublishEvent,
    getEvent,
    listEvents,
    listOrganizerEvents,
  };
}