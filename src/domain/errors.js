export class DomainError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    if (details !== null && details !== undefined) {
      this.details = details;
    }
    Error.captureStackTrace?.(this, DomainError);
  }
}

export const ErrorCodes = Object.freeze({
  VALIDATION: 'VALIDATION',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  SOLD_OUT: 'SOLD_OUT',
  ALREADY_CANCELLED: 'ALREADY_CANCELLED',
  CONFLICT: 'CONFLICT',
  INVALID_STATE: 'INVALID_STATE',
  INVALID_TRANSITION: 'INVALID_TRANSITION',
  PAYMENT_DECLINED: 'PAYMENT_DECLINED',
  BOOKING_EXPIRED: 'BOOKING_EXPIRED',
  EVENT_STARTED: 'EVENT_STARTED',
  NOT_SOLD_OUT: 'NOT_SOLD_OUT',
  ALREADY_ON_WAITLIST: 'ALREADY_ON_WAITLIST',
  OFFER_EXPIRED: 'OFFER_EXPIRED',
});
