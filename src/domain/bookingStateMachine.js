import { DomainError, ErrorCodes } from './errors.js';

export const BOOKING_STATES = Object.freeze({
  PENDING: 'pending',
  PAID: 'paid',
  CANCELLED: 'cancelled',
  REFUNDED: 'refunded',
  CHECKED_IN: 'checked_in',
});

export const FINAL_BOOKING_STATES = Object.freeze(
  new Set([
    BOOKING_STATES.CANCELLED,
    BOOKING_STATES.REFUNDED,
    BOOKING_STATES.CHECKED_IN,
  ])
);

export const ALLOWED_BOOKING_TRANSITIONS = Object.freeze({
  [BOOKING_STATES.PENDING]: Object.freeze([
    BOOKING_STATES.PAID,
    BOOKING_STATES.CANCELLED,
  ]),
  [BOOKING_STATES.PAID]: Object.freeze([
    BOOKING_STATES.CHECKED_IN,
    BOOKING_STATES.REFUNDED,
    BOOKING_STATES.CANCELLED,
  ]),
  [BOOKING_STATES.CANCELLED]: Object.freeze([]),
  [BOOKING_STATES.REFUNDED]: Object.freeze([]),
  [BOOKING_STATES.CHECKED_IN]: Object.freeze([]),
});

const TRANSITION_LOOKUP = new Map(
  Object.entries(ALLOWED_BOOKING_TRANSITIONS).map(([from, targets]) => [
    from,
    new Set(targets),
  ])
);

export function canTransition(fromState, toState) {
  if (typeof fromState !== 'string' || typeof toState !== 'string') {
    return false;
  }
  const allowedTargets = TRANSITION_LOOKUP.get(fromState);
  if (!allowedTargets) {
    return false;
  }
  return allowedTargets.has(toState);
}

export function assertTransition(fromState, toState) {
  if (!canTransition(fromState, toState)) {
    throw new DomainError(
      ErrorCodes.INVALID_TRANSITION ?? 'INVALID_TRANSITION',
      `Cannot transition booking from "${String(fromState)}" to "${String(toState)}"`
    );
  }
  return toState;
}