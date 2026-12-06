import { DomainError, ErrorCodes } from '../domain/errors.js';
import { BOOKING_STATES } from '../domain/bookingStateMachine.js';
import { signTicketToken, verifyTicketToken } from '../lib/ticketToken.js';

export function createCheckinService({ repository, clock, ticketSecret } = {}) {
  if (!repository) {
    throw new TypeError('repository is required');
  }
  if (!clock) {
    throw new TypeError('clock is required');
  }

  async function issueTicketToken(reference, { userId } = {}) {
    const cleanRef = String(reference || '').trim().toUpperCase();
    if (!cleanRef) {
      throw new DomainError(ErrorCodes.VALIDATION, 'reference is required');
    }
    const booking = await repository.getBookingByReference(cleanRef);
    if (!booking) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Booking not found: ${cleanRef}`);
    }
    if (userId && booking.userId !== userId) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Booking not found: ${cleanRef}`);
    }
    if (booking.status !== BOOKING_STATES.PAID && booking.status !== BOOKING_STATES.CHECKED_IN) {
      throw new DomainError(
        ErrorCodes.INVALID_STATE,
        `Ticket token is only available for paid bookings (current status: ${booking.status})`,
      );
    }

    const token = signTicketToken(booking.reference, {
      secret: ticketSecret,
      nowSeconds: Math.floor(clock.nowMs() / 1000),
    });

    return {
      reference: booking.reference,
      status: booking.status,
      ticketToken: token,
      checkedInAt: booking.checkedInAt ?? null,
    };
  }

  async function checkin({ token, code, eventId } = {}, staffUser) {
    if (!staffUser || staffUser.role !== 'staff') {
      throw new DomainError(ErrorCodes.FORBIDDEN, 'Staff role is required for check-in');
    }

    const rawCode =
      typeof token === 'string' && token.trim() !== ''
        ? token.trim()
        : String(code ?? '').trim();
    const { ref } = verifyTicketToken(rawCode, { secret: ticketSecret });

    const existing = await repository.getBookingByReference(ref);
    if (!existing) {
      throw new DomainError(ErrorCodes.VALIDATION, 'INVALID ticket code: booking not found');
    }

    if (eventId && existing.eventId !== String(eventId).trim()) {
      throw new DomainError(
        ErrorCodes.INVALID_STATE,
        'Ticket belongs to a different event',
      );
    }

    if (
      existing.status === BOOKING_STATES.CANCELLED ||
      existing.status === BOOKING_STATES.REFUNDED
    ) {
      throw new DomainError(
        ErrorCodes.INVALID_STATE,
        `Ticket rejected: booking is ${existing.status}`,
      );
    }

    const checkedInAt = clock.iso();
    const result = await repository.checkInBookingAtomic(ref, checkedInAt);

    if (result.outcome === 'admitted') {
      return {
        admitted: true,
        status: result.booking.status,
        reference: result.booking.reference,
        eventId: result.booking.eventId,
        tierId: result.booking.tierId,
        quantity: result.booking.quantity,
        checkedInAt: result.booking.checkedInAt,
      };
    }

    if (result.outcome === 'duplicate') {
      throw new DomainError(
        ErrorCodes.CONFLICT,
        `Duplicate scan: ticket already used at ${result.booking.checkedInAt}`,
        {
          reference: result.booking.reference,
          checkedInAt: result.booking.checkedInAt,
        },
      );
    }

    throw new DomainError(
      ErrorCodes.INVALID_STATE,
      `Ticket rejected: booking status is "${result.booking?.status ?? 'unknown'}"`,
    );
  }

  return {
    issueTicketToken,
    checkin,
  };
}