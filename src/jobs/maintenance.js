import { DomainError, ErrorCodes } from '../domain/errors.js';

export function createMaintenanceJobs({ repository, clock, holdMs = 10 * 60 * 1000, seatService } = {}) {
  if (!repository) throw new TypeError('repository is required');
  if (!clock) throw new TypeError('clock is required');
  if (!seatService) throw new TypeError('seatService is required');

  async function expirePendingHolds() {
    const cutoff = new Date(clock.nowMs() - holdMs).toISOString();
    const expiredBookings = await repository.listExpiredPendingBookings(cutoff);
    const results = [];
    for (const booking of expiredBookings) {
      const updated = await repository.compareAndSetBookingStatus(booking.id, 'pending', {
        status: 'cancelled',
        cancelledAt: clock.iso(),
        expiredAt: clock.iso(),
      });
      if (!updated) continue;
      await seatService.freeSeats({ tierId: booking.tierId, quantity: booking.quantity, eventId: booking.eventId });
      results.push(updated);
    }
    return results;
  }

  async function expireWaitlistOffers() {
    const nowIso = clock.iso();
    const expiredOffers = await repository.listExpiredOfferedWaitlistEntries(nowIso);
    const results = [];
    for (const offer of expiredOffers) {
      const updated = await repository.expireWaitlistEntry(offer.id);
      if (!updated) continue;
      await seatService.freeSeats({ tierId: offer.tierId, quantity: 1, eventId: offer.eventId });
      results.push(updated);
    }
    return results;
  }

  async function runOnce() {
    const expiredHolds = await expirePendingHolds();
    const expiredOffers = await expireWaitlistOffers();
    return { expiredHolds, expiredOffers };
  }

  return { expirePendingHolds, expireWaitlistOffers, runOnce, holdMs };
}
