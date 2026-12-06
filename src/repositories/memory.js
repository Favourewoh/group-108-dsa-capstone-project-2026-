import { DomainError, ErrorCodes } from '../domain/errors.js';

function copy(value) {
  return { ...value };
}

export function createMemoryRepository() {
  const events = new Map();
  const tiers = new Map();
  const bookings = new Map();
  const bookingsByReference = new Map();
  const waitlist = new Map();

  return {
    async createEvent(event) { events.set(event.id, copy(event)); return copy(event); },
    async updateEvent(event) { if (!events.has(event.id)) return null; events.set(event.id, copy(event)); return copy(event); },
    async getEvent(id) { const event = events.get(id); return event ? copy(event) : null; },
    async listEvents() { return [...events.values()].map(copy); },

    async createTier(tier) {
      const stored = { ...tier, sold: typeof tier.sold === 'number' ? tier.sold : tier.capacity - (tier.seatsAvailable ?? tier.capacity) };
      stored.seatsAvailable = stored.capacity - stored.sold;
      tiers.set(stored.id, copy(stored));
      return copy(stored);
    },
    async updateTier(tier) {
      const existing = tiers.get(tier.id); if (!existing) return null;
      const sold = typeof tier.sold === 'number' ? tier.sold : typeof tier.seatsAvailable === 'number' ? existing.capacity - tier.seatsAvailable : existing.sold ?? 0;
      const updated = { ...existing, ...tier, sold, seatsAvailable: tier.capacity - sold };
      tiers.set(tier.id, copy(updated)); return copy(updated);
    },
    async reserveSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier) throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${tierId}`);
      if (tier.seatsAvailable < quantity) throw new DomainError(ErrorCodes.SOLD_OUT, `Only ${tier.seatsAvailable} ticket(s) left in ${tier.name}`);
      tier.sold = (tier.sold ?? 0) + quantity; tier.seatsAvailable = tier.capacity - tier.sold; return copy(tier);
    },
    async releaseSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier) throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${tierId}`);
      tier.sold = Math.max(0, (tier.sold ?? 0) - quantity); tier.seatsAvailable = tier.capacity - tier.sold; return copy(tier);
    },
    async getTier(id) { const tier = tiers.get(id); return tier ? copy(tier) : null; },
    async listTiersByEvent(eventId) { return [...tiers.values()].filter((tier) => tier.eventId === eventId).map(copy); },

    async createBooking(booking) { bookings.set(booking.id, copy(booking)); bookingsByReference.set(booking.reference, copy(booking)); return copy(booking); },
    async updateBooking(booking) {
      if (!bookings.has(booking.id)) return null;
      bookings.set(booking.id, copy(booking)); bookingsByReference.set(booking.reference, copy(booking)); return copy(booking);
    },
    async getBookingByReference(reference) { const booking = bookingsByReference.get(reference); return booking ? copy(booking) : null; },
    async listBookings() { return [...bookings.values()].map(copy); },
    async listBookingsByUserId(userId) { return [...bookings.values()].filter((b) => b.userId === userId).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))).map(copy); },
    async listExpiredPendingBookings(nowIso) { return [...bookings.values()].filter((b)=>b.status==='pending' && String(b.createdAt) <= String(nowIso)).sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt))).map(copy); },
    async compareAndSetBookingStatus(bookingId, expectedStatus, updates) {
      const booking = bookings.get(bookingId);
      if (!booking || booking.status !== expectedStatus) return null;
      const next = { ...booking, ...updates, status: updates.status };
      bookings.set(bookingId, copy(next)); bookingsByReference.set(next.reference, copy(next)); return copy(next);
    },
    async checkInBookingAtomic(reference, checkedInAt) {
      const cleanRef = String(reference || '').trim().toUpperCase();
      const booking = bookingsByReference.get(cleanRef);
      if (!booking) return { outcome: 'not_found', booking: null };
      if (booking.status === 'paid') {
        const next = { ...booking, status: 'checked_in', checkedInAt };
        bookings.set(next.id, copy(next)); bookingsByReference.set(next.reference, copy(next));
        return { outcome: 'admitted', booking: copy(next) };
      }
      if (booking.status === 'checked_in') {
        return { outcome: 'duplicate', booking: copy(booking) };
      }
      return { outcome: 'rejected_state', booking: copy(booking) };
    },

    async createWaitlistEntry(entry) { waitlist.set(entry.id, copy(entry)); return copy(entry); },
    async getWaitlistEntry(id) { const entry = waitlist.get(id); return entry ? copy(entry) : null; },
    async getActiveWaitlistEntry(tierId, userId) { return [...waitlist.values()].find((e)=>e.tierId===tierId && e.userId===userId && (e.status==='waiting' || e.status==='offered')) ? copy([...waitlist.values()].find((e)=>e.tierId===tierId && e.userId===userId && (e.status==='waiting' || e.status==='offered'))) : null; },
    async getNextWaitingWaitlistEntry(tierId) { const entry = [...waitlist.values()].filter((e)=>e.tierId===tierId && e.status==='waiting').sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)))[0]; return entry ? copy(entry) : null; },
    async listWaitlistOffersByUserId(userId) { return [...waitlist.values()].filter((e)=>e.userId===userId && e.status==='offered').map(copy); },
    async offerWaitlistEntry(entryId, { offeredAt, expiresAt }) { const e = waitlist.get(entryId); if (!e || e.status !== 'waiting') return null; e.status='offered'; e.offeredAt=offeredAt; e.expiresAt=expiresAt; return copy(e); },
    async acceptWaitlistEntry(entryId, { acceptedAt, bookingId }) { const e = waitlist.get(entryId); if (!e || e.status !== 'offered') return null; e.status='accepted'; e.acceptedAt=acceptedAt; e.bookingId=bookingId ?? null; return copy(e); },
    async expireWaitlistEntry(entryId) { const e = waitlist.get(entryId); if (!e || e.status !== 'offered') return null; e.status='expired'; return copy(e); },
    async listExpiredOfferedWaitlistEntries(nowIso) { return [...waitlist.values()].filter((e)=>e.status==='offered' && String(e.expiresAt) <= String(nowIso)).map(copy); },
  };
}