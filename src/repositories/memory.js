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
      tiers.set(tier.id, copy(tier));
      return copy(tier);
    },

    async updateTier(tier) {
      if (!tiers.has(tier.id)) {
        return null;
      }
      tiers.set(tier.id, copy(tier));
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
