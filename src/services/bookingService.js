import { DomainError, ErrorCodes } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import {
  BOOKING_STATES,
  assertTransition,
} from '../domain/bookingStateMachine.js';

const MIN_TICKETS_PER_BOOKING = 1;
const MAX_TICKETS_PER_BOOKING = 10;

function nonEmptyString(value, fieldName) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError(ErrorCodes.VALIDATION, `${fieldName} must be a non-empty string`);
  }
  return value.trim();
}

function ticketQuantity(value) {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < MIN_TICKETS_PER_BOOKING ||
    value > MAX_TICKETS_PER_BOOKING
  ) {
    throw new DomainError(
      ErrorCodes.VALIDATION,
      `quantity must be an integer between ${MIN_TICKETS_PER_BOOKING} and ${MAX_TICKETS_PER_BOOKING}`,
    );
  }
  return value;
}

export function createBookingService({ repository, paymentGateway } = {}) {
  if (!repository) {
    throw new TypeError('repository is required');
  }
  if (!paymentGateway) {
    throw new TypeError('paymentGateway is required');
  }

  async function getBookingOrThrow(reference) {
    const cleanReference = nonEmptyString(reference, 'reference');
    const booking = await repository.getBookingByReference(cleanReference);
    if (!booking) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Booking not found: ${cleanReference}`);
    }
    return booking;
  }

  async function uniqueReference() {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const reference = newReference(6);
      const existing = await repository.getBookingByReference(reference);
      if (!existing) {
        return reference;
      }
    }
    throw new DomainError(ErrorCodes.CONFLICT, 'Unable to generate a unique booking reference');
  }

  async function book(input = {}, userId) {
    const attendeeId = nonEmptyString(userId, 'userId');
    const tierId = nonEmptyString(input.tierId, 'tierId');
    const quantity = ticketQuantity(input.quantity);

    const tier = await repository.getTier(tierId);
    if (!tier) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${tierId}`);
    }

    const event = await repository.getEvent(tier.eventId);
    if (!event) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Event not found: ${tier.eventId}`);
    }
    if (event.status !== 'published') {
      throw new DomainError(ErrorCodes.INVALID_STATE, 'Event is not published');
    }
    if (tier.seatsAvailable < quantity) {
      throw new DomainError(
        ErrorCodes.SOLD_OUT,
        `Only ${tier.seatsAvailable} ticket(s) left in ${tier.name}`,
      );
    }

    const attendeeName = input.attendeeName === undefined
      ? attendeeId
      : nonEmptyString(input.attendeeName, 'attendeeName');
    const totalCents = tier.priceCents * quantity;
    const booking = {
      id: newId('bkg'),
      reference: await uniqueReference(),
      eventId: event.id,
      tierId: tier.id,
      userId: attendeeId,
      attendeeName,
      quantity,
      unitPriceCents: tier.priceCents,
      totalCents,
      amountCents: totalCents,
      status: BOOKING_STATES.PENDING,
      createdAt: new Date().toISOString(),
    };

    tier.seatsAvailable -= quantity;
    await repository.updateTier(tier);
    await repository.createBooking(booking);
    return booking;
  }

  async function getBooking(reference) {
    return getBookingOrThrow(reference);
  }

  async function payBooking(reference, { userId, paymentToken } = {}) {
    const booking = await getBookingOrThrow(reference);
    const payerId = nonEmptyString(userId, 'userId');
    if (booking.userId !== payerId) {
      throw new DomainError(ErrorCodes.FORBIDDEN, 'Only the person who booked can pay for it');
    }

    assertTransition(booking.status, BOOKING_STATES.PAID);

    const result = await paymentGateway.charge({
      amountCents: booking.amountCents,
      bookingReference: booking.reference,
      paymentToken,
    });
    if (!result.success) {
      throw new DomainError(
        ErrorCodes.PAYMENT_DECLINED,
        'The mock card was declined. The booking stays pending',
      );
    }

    booking.status = BOOKING_STATES.PAID;
    booking.paidAt = new Date().toISOString();
    booking.paymentId = result.chargeId;
    await repository.updateBooking(booking);
    return booking;
  }

  async function cancelBooking(reference, { userId } = {}) {
    const booking = await getBookingOrThrow(reference);
    const cancellerId = nonEmptyString(userId, 'userId');
    if (booking.userId !== cancellerId) {
      throw new DomainError(ErrorCodes.FORBIDDEN, 'Only the person who booked can cancel it');
    }
    if (booking.status !== BOOKING_STATES.PENDING) {
      throw new DomainError(
        ErrorCodes.INVALID_STATE,
        'Only unpaid bookings can be cancelled',
      );
    }

    assertTransition(booking.status, BOOKING_STATES.CANCELLED);

    const tier = await repository.getTier(booking.tierId);
    if (!tier) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${booking.tierId}`);
    }

    tier.seatsAvailable += booking.quantity;
    booking.status = BOOKING_STATES.CANCELLED;
    booking.cancelledAt = new Date().toISOString();
    await repository.updateTier(tier);
    await repository.updateBooking(booking);
    return booking;
  }

  return {
    book,
    getBooking,
    payBooking,
    cancelBooking,
  };
}
