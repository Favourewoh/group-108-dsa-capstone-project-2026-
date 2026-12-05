import { DomainError, ErrorCodes } from '../domain/errors.js';

function copy(value) {
  return { ...value };
}

export function createMemoryRepository() {
  const events = new Map();
  const tiers = new Map();
  const bookings = new Map();
  const bookingsByReference = new Map();

  return {
    async createEvent(event) {
      events.set(event.id, copy(event));
      return copy(event);
    },

    async updateEvent(event) {
      if (!events.has(event.id)) {
        return null;
      }
      events.set(event.id, copy(event));
      return copy(event);
    },

    async getEvent(id) {
      const event = events.get(id);
      return event ? copy(event) : null;
    },

    async listEvents() {
      return [...events.values()].map(copy);
    },

    async createTier(tier) {
      const stored = {
        ...tier,
        sold: typeof tier.sold === 'number' ? tier.sold : tier.capacity - (tier.seatsAvailable ?? tier.capacity),
      };
      stored.seatsAvailable = stored.capacity - stored.sold;
      tiers.set(stored.id, copy(stored));
      return copy(stored);
    },

    async updateTier(tier) {
      const existing = tiers.get(tier.id);
      if (!existing) {
        return null;
      }
      const sold =
        typeof tier.sold === 'number'
          ? tier.sold
          : typeof tier.seatsAvailable === 'number'
            ? existing.capacity - tier.seatsAvailable
            : existing.sold ?? 0;
      const updated = {
        ...existing,
        ...tier,
        sold,
        seatsAvailable: tier.capacity - sold,
      };
      tiers.set(tier.id, copy(updated));
      return copy(updated);
    },

    async reserveSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier) {
        throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${tierId}`);
      }
      if (tier.seatsAvailable < quantity) {
        throw new DomainError(
          ErrorCodes.SOLD_OUT,
          `Only ${tier.seatsAvailable} ticket(s) left in ${tier.name}`
        );
      }
      tier.sold = (tier.sold ?? 0) + quantity;
      tier.seatsAvailable = tier.capacity - tier.sold;
      return copy(tier);
    },

    async releaseSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier) {
        throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${tierId}`);
      }
      tier.sold = Math.max(0, (tier.sold ?? 0) - quantity);
      tier.seatsAvailable = tier.capacity - tier.sold;
      return copy(tier);
    },

    async getTier(id) {
      const tier = tiers.get(id);
      return tier ? copy(tier) : null;
    },

    async listTiersByEvent(eventId) {
      return [...tiers.values()].filter((tier) => tier.eventId === eventId).map(copy);
    },

    async createBooking(booking) {
      bookings.set(booking.id, copy(booking));
      bookingsByReference.set(booking.reference, copy(booking));
      return copy(booking);
    },

    async updateBooking(booking) {
      if (!bookings.has(booking.id)) {
        return null;
      }
      bookings.set(booking.id, copy(booking));
      bookingsByReference.set(booking.reference, copy(booking));
      return copy(booking);
    },

    async getBookingByReference(reference) {
      const booking = bookingsByReference.get(reference);
      return booking ? copy(booking) : null;
    },

    async listBookings() {
      return [...bookings.values()].map(copy);
    },
  };
}