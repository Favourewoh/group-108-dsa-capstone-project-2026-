import { events } from './mockData.js';

const HOLD_MINUTES = 10;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function delay(value, ms = 120) {
  return new Promise((resolve) => {
    setTimeout(() => resolve(value), ms);
  });
}

function fail(code, message) {
  return Promise.reject({ error: { code, message } });
}

function normalizeText(value) {
  return String(value ?? '').trim().toLowerCase();
}

function parseBound(value) {
  if (!value) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return Date.parse(`${raw}T23:59:59.999Z`);
  }
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

function eventDateMs(event) {
  return Date.parse(event.date ?? event.startsAt);
}

function summaryFor(event) {
  const tiers = event.tiers || [];
  const minPriceCents = tiers.length > 0 ? Math.min(...tiers.map((tier) => tier.priceCents)) : null;
  const seatsLeft = tiers.reduce((total, tier) => total + tier.seatsLeft, 0);
  return {
    id: event.id,
    title: event.title,
    city: event.city,
    venue: event.venue,
    date: event.date,
    startsAt: event.startsAt,
    status: event.status,
    minPriceCents,
    seatsLeft,
  };
}

function findEvent(eventId) {
  return events.find((event) => event.id === eventId) || null;
}

function findTier(tierId) {
  for (const event of events) {
    const tier = (event.tiers || []).find((item) => item.id === tierId);
    if (tier) {
      return { event, tier };
    }
  }
  return null;
}

function makeReference() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const values = new Uint32Array(6);
  crypto.getRandomValues(values);
  let raw = '';
  for (let i = 0; i < values.length; i += 1) {
    raw += alphabet[values[i] % alphabet.length];
  }
  return `${raw.slice(0, 3)}-${raw.slice(3)}`;
}

export async function listEvents(criteria = {}) {
  const q = normalizeText(criteria.q);
  const city = normalizeText(criteria.city);
  const maxPriceCents = criteria.maxPriceCents === '' || criteria.maxPriceCents === undefined || criteria.maxPriceCents === null
    ? null
    : Number(criteria.maxPriceCents);
  const from = parseBound(criteria.from);
  const to = parseBound(criteria.to);
  const onlyAvailable = criteria.onlyAvailable === true;
  const sort = criteria.sort || 'date';

  let result = events
    .filter((event) => event.status === 'published')
    .map(summaryFor)
    .filter((event) => {
      if (q && !(normalizeText(event.title).includes(q) || normalizeText(event.venue).includes(q))) {
        return false;
      }
      if (city && normalizeText(event.city) !== city) {
        return false;
      }
      if (from !== null && eventDateMs(event) < from) {
        return false;
      }
      if (to !== null && eventDateMs(event) > to) {
        return false;
      }
      if (maxPriceCents !== null) {
        if (!Number.isInteger(maxPriceCents) || maxPriceCents < 0) {
          return false;
        }
        if (event.minPriceCents === null || event.minPriceCents > maxPriceCents) {
          return false;
        }
      }
      if (onlyAvailable && event.seatsLeft <= 0) {
        return false;
      }
      return true;
    });

  result.sort((a, b) => {
    let diff = 0;
    if (sort === 'price') {
      const aPrice = Number.isInteger(a.minPriceCents) ? a.minPriceCents : Number.POSITIVE_INFINITY;
      const bPrice = Number.isInteger(b.minPriceCents) ? b.minPriceCents : Number.POSITIVE_INFINITY;
      diff = aPrice - bPrice;
    } else if (sort === 'availability') {
      diff = b.seatsLeft - a.seatsLeft;
    } else {
      diff = eventDateMs(a) - eventDateMs(b);
    }
    if (diff !== 0) return diff;
    const byTitle = String(a.title).localeCompare(String(b.title));
    if (byTitle !== 0) return byTitle;
    return String(a.id).localeCompare(String(b.id));
  });

  return delay({ events: clone(result) });
}

export async function getEvent(eventId) {
  const event = findEvent(eventId);
  if (!event) {
    return fail('NOT_FOUND', `Event not found: ${eventId}`);
  }
  return delay(clone(event));
}

export async function createBooking({ tierId, quantity } = {}) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    return fail('VALIDATION', 'quantity must be an integer between 1 and 10');
  }

  const found = findTier(tierId);
  if (!found) {
    return fail('NOT_FOUND', `Ticket tier not found: ${tierId}`);
  }

  const { event, tier } = found;
  if (event.status !== 'published') {
    return fail('INVALID_STATE', 'Event is not published');
  }
  if (tier.seatsLeft < quantity) {
    return fail('SOLD_OUT', `Only ${tier.seatsLeft} ticket(s) left in ${tier.name}`);
  }

  tier.seatsLeft -= quantity;
  const booking = {
    id: `bkg-${Date.now()}`,
    reference: makeReference(),
    eventId: event.id,
    tierId: tier.id,
    quantity,
    unitPriceCents: tier.priceCents,
    amountCents: tier.priceCents * quantity,
    status: 'pending',
    createdAt: new Date().toISOString(),
    holdExpiresAt: new Date(Date.now() + HOLD_MINUTES * 60 * 1000).toISOString(),
  };

  return delay(clone(booking));
}

export async function pay({ reference, cardNumber, booking } = {}) {
  const digits = String(cardNumber ?? '').replace(/\D/g, '');
  if (!reference || !booking) {
    return fail('VALIDATION', 'A booking reference is required before payment');
  }
  if (digits.length < 12) {
    return fail('VALIDATION', 'Enter a mock card number');
  }

  const found = findTier(booking.tierId);
  if (!found) {
    return fail('NOT_FOUND', 'Booking tier was not found');
  }

  if (String(booking.status) === 'cancelled') {
    return fail('INVALID_TRANSITION', 'Cancelled bookings cannot be paid');
  }
  if (String(booking.status) === 'paid') {
    return fail('INVALID_TRANSITION', 'This booking is already paid');
  }
  if (booking.holdExpiresAt && Date.parse(booking.holdExpiresAt) <= Date.now()) {
    booking.status = 'cancelled';
    found.tier.seatsLeft += Number(booking.quantity || 0);
    return fail('INVALID_STATE', 'Your seat hold expired. Start a new booking.');
  }
  if (digits.endsWith('0002')) {
    return fail('PAYMENT_DECLINED', 'The mock card was declined. Try another card.');
  }

  booking.status = 'paid';
  booking.paidAt = new Date().toISOString();
  booking.paymentId = `pay-${Date.now()}`;
  return delay(clone(booking));
}
