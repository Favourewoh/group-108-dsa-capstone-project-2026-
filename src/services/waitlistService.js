import { DomainError, ErrorCodes } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import { BOOKING_STATES, assertTransition } from '../domain/bookingStateMachine.js';

function nonEmptyString(value, fieldName) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError(ErrorCodes.VALIDATION, `${fieldName} must be a non-empty string`);
  }
  return value.trim();
}

export function createWaitlistService({ repository, clock, offerHoldMs = 15 * 60 * 1000 } = {}) {
  if (!repository) throw new TypeError('repository is required');
  if (!clock) throw new TypeError('clock is required');

  async function joinWaitlist({ tierId, userId }) {
    const cleanTierId = nonEmptyString(tierId, 'tierId');
    const cleanUserId = nonEmptyString(userId, 'userId');

    const tier = await repository.getTier(cleanTierId);
    if (!tier) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${cleanTierId}`);
    }
    if (tier.seatsAvailable > 0) {
      throw new DomainError(ErrorCodes.NOT_SOLD_OUT, 'Seats are still available for this tier');
    }

    const existing = await repository.getActiveWaitlistEntry(cleanTierId, cleanUserId);
    if (existing) {
      throw new DomainError(ErrorCodes.ALREADY_ON_WAITLIST, 'You are already on the waitlist for this tier');
    }

    const entry = {
      id: newId('wl'),
      eventId: tier.eventId,
      tierId: tier.id,
      userId: cleanUserId,
      status: 'waiting',
      createdAt: clock.iso(),
      offeredAt: null,
      expiresAt: null,
      acceptedAt: null,
    };
    return repository.createWaitlistEntry(entry);
  }

  async function listMyOffers(userId) {
    const cleanUserId = nonEmptyString(userId, 'userId');
    const offers = await repository.listWaitlistOffersByUserId(cleanUserId);
    const nowMs = clock.nowMs();
    return offers.map((offer) => ({
      ...offer,
      expired: offer.status === 'offered' && Date.parse(offer.expiresAt) <= nowMs,
    }));
  }

  async function acceptOffer({ offerId, userId }) {
    const cleanOfferId = nonEmptyString(offerId, 'offerId');
    const cleanUserId = nonEmptyString(userId, 'userId');
    const offer = await repository.getWaitlistEntry(cleanOfferId);
    if (!offer || offer.userId !== cleanUserId) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Offer not found: ${cleanOfferId}`);
    }
    if (offer.status !== 'offered') {
      throw new DomainError(ErrorCodes.INVALID_STATE, 'This offer is no longer active');
    }
    if (Date.parse(offer.expiresAt) <= clock.nowMs()) {
      await repository.expireWaitlistEntry(offer.id);
      throw new DomainError(ErrorCodes.OFFER_EXPIRED, 'This waitlist offer has expired');
    }

    const tier = await repository.getTier(offer.tierId);
    if (!tier) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${offer.tierId}`);
    }
    const event = await repository.getEvent(offer.eventId);
    if (!event) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Event not found: ${offer.eventId}`);
    }

    // Seat was already reserved/held for this offer; create a pending booking.
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const reference = newReference(6);
      const existing = await repository.getBookingByReference(reference);
      if (existing) continue;
      const totalCents = tier.priceCents * 1;
      const booking = {
        id: newId('bkg'),
        reference,
        eventId: event.id,
        tierId: tier.id,
        userId: cleanUserId,
        attendeeName: cleanUserId,
        quantity: 1,
        unitPriceCents: tier.priceCents,
        totalCents,
        amountCents: totalCents,
        status: BOOKING_STATES.PENDING,
        createdAt: clock.iso(),
      };
      await repository.createBooking(booking);
      await repository.acceptWaitlistEntry(offer.id, { acceptedAt: clock.iso(), bookingId: booking.id });
      return { offer: { ...offer, status: 'accepted', acceptedAt: clock.iso(), bookingId: booking.id }, booking };
    }

    throw new DomainError(ErrorCodes.CONFLICT, 'Unable to generate a unique booking reference');
  }

  return { joinWaitlist, listMyOffers, acceptOffer, offerHoldMs };
}
