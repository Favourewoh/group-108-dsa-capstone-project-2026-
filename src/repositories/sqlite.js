import { DomainError, ErrorCodes } from '../domain/errors.js';
import { openDatabase } from '../db/connection.js';

function mapUserRow(row, { includePasswordHash = false } = {}) {
  if (!row) return null;
  const user = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    createdAt: row.created_at,
  };
  if (includePasswordHash) {
    user.passwordHash = row.password_hash;
  }
  return user;
}

function mapEventRow(row) {
  if (!row) return null;
  const event = {
    id: row.id,
    organizerId: row.organizer_id,
    title: row.title,
    city: row.city,
    venue: row.venue,
    date: row.date,
    startsAt: row.starts_at,
    status: row.status,
    createdAt: row.created_at,
  };
  if (row.published_at) {
    event.publishedAt = row.published_at;
  }
  return event;
}

function mapTierRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    priceCents: row.price_cents,
    capacity: row.capacity,
    sold: row.sold,
    seatsAvailable: row.capacity - row.sold,
    createdAt: row.created_at,
  };
}

function mapBookingRow(row) {
  if (!row) return null;
  const booking = {
    id: row.id,
    reference: row.reference,
    eventId: row.event_id,
    tierId: row.tier_id,
    userId: row.user_id,
    attendeeName: row.attendee_name,
    quantity: row.quantity,
    unitPriceCents: row.unit_price_cents,
    totalCents: row.total_cents,
    amountCents: row.total_cents,
    status: row.status,
    createdAt: row.created_at,
  };
  if (row.payment_id) booking.paymentId = row.payment_id;
  if (row.paid_at) booking.paidAt = row.paid_at;
  if (row.cancelled_at) booking.cancelledAt = row.cancelled_at;
  if (row.expired_at) booking.expiredAt = row.expired_at;
  if (row.refunded_at) booking.refundedAt = row.refunded_at;
  if (row.refund_cents !== null && row.refund_cents !== undefined) booking.refundCents = row.refund_cents;
  if (row.checked_in_at) booking.checkedInAt = row.checked_in_at;
  return booking;
}

function mapWaitlistRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    eventId: row.event_id,
    tierId: row.tier_id,
    userId: row.user_id,
    status: row.status,
    createdAt: row.created_at,
    offeredAt: row.offered_at,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at,
    bookingId: row.booking_id,
  };
}

export function createSqliteRepository({ db = openDatabase() } = {}) {
  function ensureUserExists(userId, role = 'attendee') {
    if (!userId) return;
    db.prepare(
      `INSERT OR IGNORE INTO users (id, name, email, password_hash, role, created_at)
       VALUES (?, ?, ?, '', ?, ?)`
    ).run(
      userId,
      userId,
      `${userId.replace(/[^a-zA-Z0-9._-]/g, '_')}@local.ticketing`,
      role,
      new Date().toISOString()
    );
  }

  return {
    async createUser(user) {
      db.prepare(
        `INSERT INTO users (id, name, email, password_hash, role, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(user.id, user.name, user.email, user.passwordHash, user.role, user.createdAt ?? new Date().toISOString());
      return this.getUserById(user.id);
    },

    async getUserById(id) {
      const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      return mapUserRow(row, { includePasswordHash: false });
    },

    async getUserByEmail(email, { includePasswordHash = false } = {}) {
      const row = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(email);
      return mapUserRow(row, { includePasswordHash });
    },

    async createEvent(event) {
      ensureUserExists(event.organizerId, 'organizer');
      db.prepare(
        `INSERT INTO events (
          id, organizer_id, title, city, venue, date, starts_at, status, published_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        event.id,
        event.organizerId,
        event.title,
        event.city ?? '',
        event.venue ?? '',
        event.date,
        event.startsAt ?? event.date,
        event.status ?? 'draft',
        event.publishedAt ?? null,
        event.createdAt ?? new Date().toISOString()
      );
      return this.getEvent(event.id);
    },

    async updateEvent(event) {
      const existing = db.prepare('SELECT id FROM events WHERE id = ?').get(event.id);
      if (!existing) return null;
      db.prepare(
        `UPDATE events
         SET organizer_id = ?, title = ?, city = ?, venue = ?, date = ?, starts_at = ?, status = ?, published_at = ?
         WHERE id = ?`
      ).run(
        event.organizerId,
        event.title,
        event.city ?? '',
        event.venue ?? '',
        event.date,
        event.startsAt ?? event.date,
        event.status,
        event.publishedAt ?? null,
        event.id
      );
      return this.getEvent(event.id);
    },

    async getEvent(id) {
      return mapEventRow(db.prepare('SELECT * FROM events WHERE id = ?').get(id));
    },

    async listEvents() {
      return db.prepare('SELECT * FROM events ORDER BY created_at ASC, id ASC').all().map(mapEventRow);
    },

    async createTier(tier) {
      const sold = typeof tier.sold === 'number' ? tier.sold : Math.max(0, tier.capacity - (tier.seatsAvailable ?? tier.capacity));
      db.prepare(
        `INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(tier.id, tier.eventId, tier.name, tier.priceCents, tier.capacity, sold, tier.createdAt ?? new Date().toISOString());
      return this.getTier(tier.id);
    },

    async updateTier(tier) {
      const existing = db.prepare('SELECT id, capacity FROM ticket_tiers WHERE id = ?').get(tier.id);
      if (!existing) return null;
      const sold =
        typeof tier.sold === 'number'
          ? tier.sold
          : typeof tier.seatsAvailable === 'number'
            ? existing.capacity - tier.seatsAvailable
            : 0;
      db.prepare(`UPDATE ticket_tiers SET name = ?, price_cents = ?, capacity = ?, sold = ? WHERE id = ?`).run(
        tier.name,
        tier.priceCents,
        tier.capacity,
        sold,
        tier.id
      );
      return this.getTier(tier.id);
    },

    async reserveSeats(tierId, quantity) {
      const result = db
        .prepare(`UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity`)
        .run(quantity, tierId, quantity);
      if (result.changes === 0) {
        const tier = await this.getTier(tierId);
        if (!tier) throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${tierId}`);
        throw new DomainError(ErrorCodes.SOLD_OUT, `Only ${tier.seatsAvailable} ticket(s) left in ${tier.name}`);
      }
      return this.getTier(tierId);
    },

    async releaseSeats(tierId, quantity) {
      const result = db
        .prepare(`UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold - ? >= 0`)
        .run(quantity, tierId, quantity);
      if (result.changes === 0) {
        const tier = await this.getTier(tierId);
        if (!tier) throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${tierId}`);
        throw new DomainError(ErrorCodes.CONFLICT, `Cannot release ${quantity} ticket(s) from ${tier.name}`);
      }
      return this.getTier(tierId);
    },

    async getTier(id) {
      return mapTierRow(db.prepare('SELECT * FROM ticket_tiers WHERE id = ?').get(id));
    },

    async listTiersByEvent(eventId) {
      return db.prepare('SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY created_at ASC, id ASC').all(eventId).map(mapTierRow);
    },

    async createBooking(booking) {
      ensureUserExists(booking.userId, 'attendee');
      const totalCents = booking.totalCents ?? booking.amountCents ?? booking.unitPriceCents * booking.quantity;
      db.prepare(
        `INSERT INTO bookings (
          id, reference, event_id, tier_id, user_id, attendee_name,
          quantity, unit_price_cents, total_cents, status,
          payment_id, paid_at, cancelled_at, expired_at, refunded_at, refund_cents, checked_in_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        booking.id,
        booking.reference,
        booking.eventId,
        booking.tierId,
        booking.userId,
        booking.attendeeName,
        booking.quantity,
        booking.unitPriceCents,
        totalCents,
        booking.status ?? 'pending',
        booking.paymentId ?? null,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.expiredAt ?? null,
        booking.refundedAt ?? null,
        booking.refundCents ?? null,
        booking.checkedInAt ?? null,
        booking.createdAt ?? new Date().toISOString()
      );
      return this.getBookingByReference(booking.reference);
    },

    async updateBooking(booking) {
      const existing = db.prepare('SELECT id FROM bookings WHERE id = ?').get(booking.id);
      if (!existing) return null;
      const totalCents = booking.totalCents ?? booking.amountCents ?? booking.unitPriceCents * booking.quantity;
      db.prepare(
        `UPDATE bookings
         SET status = ?, payment_id = ?, paid_at = ?, cancelled_at = ?, expired_at = ?, refunded_at = ?, refund_cents = ?, checked_in_at = ?, quantity = ?, total_cents = ?
         WHERE id = ?`
      ).run(
        booking.status,
        booking.paymentId ?? null,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.expiredAt ?? null,
        booking.refundedAt ?? null,
        booking.refundCents ?? null,
        booking.checkedInAt ?? null,
        booking.quantity,
        totalCents,
        booking.id
      );
      return this.getBookingByReference(booking.reference);
    },

    async getBookingByReference(reference) {
      return mapBookingRow(db.prepare('SELECT * FROM bookings WHERE reference = ?').get(reference));
    },

    async listBookings() {
      return db.prepare('SELECT * FROM bookings ORDER BY created_at ASC, id ASC').all().map(mapBookingRow);
    },

    async listBookingsByUserId(userId) {
      return db.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC, id DESC').all(userId).map(mapBookingRow);
    },

    async listExpiredPendingBookings(nowIso) {
      return db.prepare(`SELECT * FROM bookings WHERE status = 'pending' AND created_at <= ? ORDER BY created_at ASC, id ASC`).all(nowIso).map(mapBookingRow);
    },

    async compareAndSetBookingStatus(bookingId, expectedStatus, updates) {
      const existing = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
      if (!existing) return null;
      if (existing.status !== expectedStatus) return null;
      const totalCents = updates.totalCents ?? updates.amountCents ?? existing.total_cents;
      const result = db.prepare(
        `UPDATE bookings
         SET status = ?, payment_id = ?, paid_at = ?, cancelled_at = ?, expired_at = ?, refunded_at = ?, refund_cents = ?, checked_in_at = ?, quantity = ?, total_cents = ?
         WHERE id = ? AND status = ?`
      ).run(
        updates.status,
        updates.paymentId ?? existing.payment_id,
        updates.paidAt ?? existing.paid_at,
        updates.cancelledAt ?? existing.cancelled_at,
        updates.expiredAt ?? existing.expired_at,
        updates.refundedAt ?? existing.refunded_at,
        updates.refundCents ?? existing.refund_cents,
        updates.checkedInAt ?? existing.checked_in_at,
        updates.quantity ?? existing.quantity,
        totalCents,
        bookingId,
        expectedStatus
      );
      if (result.changes === 0) return null;
      return this.getBookingByReference(existing.reference);
    },

    async checkInBookingAtomic(reference, checkedInAt) {
      const cleanRef = String(reference || '').trim().toUpperCase();
      const existingRow = db.prepare('SELECT * FROM bookings WHERE reference = ?').get(cleanRef);
      if (!existingRow) {
        return { outcome: 'not_found', booking: null };
      }

      const updateResult = db
        .prepare(
          `UPDATE bookings
           SET status = 'checked_in', checked_in_at = ?
           WHERE reference = ? AND status = 'paid'`
        )
        .run(checkedInAt, cleanRef);

      const latestBooking = mapBookingRow(
        db.prepare('SELECT * FROM bookings WHERE reference = ?').get(cleanRef)
      );

      if (updateResult.changes === 1) {
        return { outcome: 'admitted', booking: latestBooking };
      }

      if (latestBooking.status === 'checked_in') {
        return { outcome: 'duplicate', booking: latestBooking };
      }

      return { outcome: 'rejected_state', booking: latestBooking };
    },

    async createWaitlistEntry(entry) {
      ensureUserExists(entry.userId, 'attendee');
      db.prepare(
        `INSERT INTO waitlist_entries (id, event_id, tier_id, user_id, status, created_at, offered_at, expires_at, accepted_at, booking_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(entry.id, entry.eventId, entry.tierId, entry.userId, entry.status, entry.createdAt, entry.offeredAt ?? null, entry.expiresAt ?? null, entry.acceptedAt ?? null, entry.bookingId ?? null);
      return this.getWaitlistEntry(entry.id);
    },

    async getWaitlistEntry(id) {
      return mapWaitlistRow(db.prepare('SELECT * FROM waitlist_entries WHERE id = ?').get(id));
    },

    async getActiveWaitlistEntry(tierId, userId) {
      return mapWaitlistRow(db.prepare(
        `SELECT * FROM waitlist_entries WHERE tier_id = ? AND user_id = ? AND status IN ('waiting','offered') ORDER BY created_at ASC LIMIT 1`
      ).get(tierId, userId));
    },

    async getNextWaitingWaitlistEntry(tierId) {
      return mapWaitlistRow(db.prepare(
        `SELECT * FROM waitlist_entries WHERE tier_id = ? AND status = 'waiting' ORDER BY created_at ASC, rowid ASC LIMIT 1`
      ).get(tierId));
    },

    async listWaitlistOffersByUserId(userId) {
      return db.prepare(`SELECT * FROM waitlist_entries WHERE user_id = ? AND status = 'offered' ORDER BY offered_at DESC, created_at DESC`).all(userId).map(mapWaitlistRow);
    },

    async offerWaitlistEntry(entryId, { offeredAt, expiresAt }) {
      const result = db.prepare(
        `UPDATE waitlist_entries SET status = 'offered', offered_at = ?, expires_at = ? WHERE id = ? AND status = 'waiting'`
      ).run(offeredAt, expiresAt, entryId);
      if (result.changes === 0) return null;
      return this.getWaitlistEntry(entryId);
    },

    async acceptWaitlistEntry(entryId, { acceptedAt, bookingId }) {
      const result = db.prepare(
        `UPDATE waitlist_entries SET status = 'accepted', accepted_at = ?, booking_id = ? WHERE id = ? AND status = 'offered'`
      ).run(acceptedAt, bookingId ?? null, entryId);
      if (result.changes === 0) return null;
      return this.getWaitlistEntry(entryId);
    },

    async expireWaitlistEntry(entryId) {
      const result = db.prepare(`UPDATE waitlist_entries SET status = 'expired' WHERE id = ? AND status = 'offered'`).run(entryId);
      if (result.changes === 0) return null;
      return this.getWaitlistEntry(entryId);
    },

    async listExpiredOfferedWaitlistEntries(nowIso) {
      return db.prepare(`SELECT * FROM waitlist_entries WHERE status = 'offered' AND expires_at <= ? ORDER BY expires_at ASC, created_at ASC`).all(nowIso).map(mapWaitlistRow);
    },
  };
}
