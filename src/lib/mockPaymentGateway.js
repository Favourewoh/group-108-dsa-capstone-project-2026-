import { DomainError, ErrorCodes } from '../domain/errors.js';
import { newId } from '../domain/ids.js';

export function createMockPaymentGateway() {
  return {
    async charge({ amountCents, bookingReference, paymentToken, simulateDecline = false } = {}) {
      if (
        typeof amountCents !== 'number' ||
        !Number.isInteger(amountCents) ||
        amountCents < 0
      ) {
        throw new DomainError(
          ErrorCodes.VALIDATION,
          'amountCents must be a non-negative integer',
        );
      }

      if (simulateDecline || paymentToken === 'tok_declined') {
        return {
          success: false,
          code: ErrorCodes.PAYMENT_DECLINED,
          amountCents,
          bookingReference,
        };
      }

      return {
        success: true,
        chargeId: newId('chg'),
        amountCents,
        bookingReference,
      };
    },

    async refund({ amountCents, bookingReference, paymentId } = {}) {
      if (
        typeof amountCents !== 'number' ||
        !Number.isInteger(amountCents) ||
        amountCents < 0
      ) {
        throw new DomainError(
          ErrorCodes.VALIDATION,
          'amountCents must be a non-negative integer',
        );
      }
      return {
        success: true,
        refundId: newId('rfd'),
        amountCents,
        bookingReference,
        paymentId,
      };
    },
  };
}
