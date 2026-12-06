import { DomainError, ErrorCodes } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import {
  BOOKING_STATES,
  assertTransition,
} from '../domain/bookingStateMachine.js';
import { calculateRefund } from '../domain/refundPolicy.js';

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

export function createBookingService({ repository, paymentGateway, clock, seatService } = {}) {
  if (!repository) {
    throw new TypeError('repository is required');
  }
  if (!paymentGateway) {
    throw new TypeError('paymentGateway is required');
  }
  if (!clock) {
    throw new TypeError('clock is required');
  }
  if (!seatService) {
    throw new TypeError('seatService is required');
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

    const attendeeName = input.attendeeName === undefined
      ? attendeeId
      : nonEmptyString(input.attendeeName, 'attendeeName');

    await repository.reserveSeats(tier.id, quantity);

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
      createdAt: clock.iso(),
    };

    try {
      await repository.createBooking(booking);
    } catch (err) {
      await repository.releaseSeats(tier.id, quantity);
      throw err;
    }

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
    if (booking.status === BOOKING_STATES.CANCELLED && booking.expiredAt) {
      throw new DomainError(ErrorCodes.BOOKING_EXPIRED, 'This booking has expired');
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

    const updated = await repository.compareAndSetBookingStatus(booking.id, BOOKING_STATES.PENDING, {
      status: BOOKING_STATES.PAID,
      paidAt: clock.iso(),
      paymentId: result.chargeId,
    });
    if (!updated) {
      const latest = await getBookingOrThrow(reference);
      if (latest.status === BOOKING_STATES.CANCELLED && latest.expiredAt) {
        throw new DomainError(ErrorCodes.BOOKING_EXPIRED, 'This booking has expired');
      }
      throw new DomainError(ErrorCodes.INVALID_TRANSITION, `Cannot transition booking from "${latest.status}" to "paid"`);
    }
    return updated;
  }

  async function cancelBooking(reference, { userId } = {}) {
    const booking = await getBookingOrThrow(reference);
    const cancellerId = nonEmptyString(userId, 'userId');
    if (booking.userId !== cancellerId) {
      throw new DomainError(ErrorCodes.FORBIDDEN, 'Only the person who booked can cancel it');
    }

    if (booking.status === BOOKING_STATES.PENDING) {
      assertTransition(booking.status, BOOKING_STATES.CANCELLED);
      const updated = await repository.compareAndSetBookingStatus(booking.id, BOOKING_STATES.PENDING, {
        status: BOOKING_STATES.CANCELLED,
        cancelledAt: clock.iso(),
      });
      if (!updated) {
        const latest = await getBookingOrThrow(reference);
        throw new DomainError(ErrorCodes.INVALID_TRANSITION, `Cannot transition booking from "${latest.status}" to "cancelled"`);
      }
      await seatService.freeSeats({ tierId: booking.tierId, quantity: booking.quantity, eventId: booking.eventId });
      return updated;
    }

    if (booking.status === BOOKING_STATES.PAID) {
      const event = await repository.getEvent(booking.eventId);
      if (!event) {
        throw new DomainError(ErrorCodes.NOT_FOUND, `Event not found: ${booking.eventId}`);
      }
      const startsAt = event.startsAt ?? event.date;
      const { refundCents } = calculateRefund({
        amountCents: booking.amountCents ?? booking.totalCents,
        startsAt,
        now: clock.now(),
      });

      assertTransition(booking.status, BOOKING_STATES.REFUNDED);

      if (refundCents > 0) {
        const result = await paymentGateway.refund({
          bookingReference: booking.reference,
          amountCents: refundCents,
          paymentId: booking.paymentId,
        });
        if (!result?.success) {
          throw new DomainError(ErrorCodes.CONFLICT, 'Refund could not be processed');
        }
      }

      const updated = await repository.compareAndSetBookingStatus(booking.id, BOOKING_STATES.PAID, {
        status: BOOKING_STATES.REFUNDED,
        cancelledAt: clock.iso(),
        refundedAt: clock.iso(),
        refundCents,
      });
      if (!updated) {
        const latest = await getBookingOrThrow(reference);
        throw new DomainError(ErrorCodes.INVALID_TRANSITION, `Cannot transition booking from "${latest.status}" to "refunded"`);
      }

      await seatService.freeSeats({ tierId: booking.tierId, quantity: booking.quantity, eventId: booking.eventId });
      return updated;
    }

    throw new DomainError(
      ErrorCodes.INVALID_TRANSITION,
      `Cannot transition booking from "${booking.status}" to "cancelled"`,
    );
  }

  async function refundQuote(reference, { userId } = {}) {
    const booking = await getBookingOrThrow(reference);
    const requesterId = nonEmptyString(userId, 'userId');
    if (booking.userId !== requesterId) {
      throw new DomainError(ErrorCodes.FORBIDDEN, 'Only the person who booked can view this refund quote');
    }
    if (booking.status !== BOOKING_STATES.PAID) {
      return { reference: booking.reference, status: booking.status, refundCents: 0, rate: 0 };
    }
    const event = await repository.getEvent(booking.eventId);
    if (!event) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Event not found: ${booking.eventId}`);
    }
    const quote = calculateRefund({
      amountCents: booking.amountCents ?? booking.totalCents,
      startsAt: event.startsAt ?? event.date,
      now: clock.now(),
    });
    return { reference: booking.reference, status: booking.status, ...quote };
  }

  return {
    book,
    getBooking,
    payBooking,
    cancelBooking,
    refundQuote,
  };
}
