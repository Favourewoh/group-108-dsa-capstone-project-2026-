import { DomainError, ErrorCodes } from '../domain/errors.js';

export function createSeatService({ repository, clock, offerHoldMs = 15 * 60 * 1000 } = {}) {
  if (!repository) throw new TypeError('repository is required');
  if (!clock) throw new TypeError('clock is required');

  async function freeSeats({ tierId, quantity, eventId }) {
    let remaining = quantity;
    const offered = [];

    while (remaining > 0) {
      const next = await repository.getNextWaitingWaitlistEntry(tierId);
      if (!next) break;
      const expiresAt = new Date(clock.nowMs() + offerHoldMs).toISOString();
      const updated = await repository.offerWaitlistEntry(next.id, { offeredAt: clock.iso(), expiresAt });
      if (updated) {
        offered.push(updated);
        remaining -= 1;
      }
    }

    if (remaining > 0) {
      await repository.releaseSeats(tierId, remaining);
    }

    return { offered, releasedToPublic: remaining };
  }

  return { freeSeats, offerHoldMs };
}
