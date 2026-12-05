import { DomainError, ErrorCodes } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new DomainError(ErrorCodes.VALIDATION, 'amountCents must be a non-negative integer');
  }

  const startMs = new Date(startsAt).getTime();
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(startMs)) {
    throw new DomainError(ErrorCodes.VALIDATION, 'startsAt must be a valid date');
  }
  if (!Number.isFinite(nowMs)) {
    throw new DomainError(ErrorCodes.VALIDATION, 'now must be a valid date');
  }
  if (nowMs >= startMs) {
    throw new DomainError(ErrorCodes.EVENT_STARTED, 'Event has already started');
  }

  const diffMs = startMs - nowMs;
  let rate = 0;
  if (diffMs >= 7 * DAY_MS) {
    rate = 1;
  } else if (diffMs >= 2 * DAY_MS) {
    rate = 0.5;
  } else {
    rate = 0;
  }

  return {
    rate,
    refundCents: Math.floor(amountCents * rate),
  };
}
