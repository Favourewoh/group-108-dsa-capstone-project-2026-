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
  if (row.payment_id) {
    booking.paymentId = row.payment_id;
  }
  if (row.paid_at) {
    booking.paidAt = row.paid_at;
  }
  if (row.cancelled_at) {
    booking.cancelledAt = row.cancelled_at;
  }
  return booking;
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
      ).run(
        user.id,
        user.name,
        user.email,
        user.passwordHash,
        user.role,
        user.createdAt ?? new Date().toISOString()
      );
      return this.getUserById(user.id);
    },

    async getUserById(id) {
      const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      return mapUserRow(row, { includePasswordHash: false });
    },

    async getUserByEmail(email, { includePasswordHash = false } = {}) {
      const row = db
        .prepare('SELECT * FROM users WHERE lower(email) = lower(?)')
        .get(email);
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
      if (!existing) {
        return null;
      }
      db.prepare(
        `UPDATE events
         SET organizer_id = ?,
             title = ?,
             city = ?,
             venue = ?,
             date = ?,
             starts_at = ?,
             status = ?,
             published_at = ?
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
      const row = db.prepare('SELECT * FROM events WHERE id = ?').get(id);
      return mapEventRow(row);
    },

    async listEvents() {
      const rows = db.prepare('SELECT * FROM events ORDER BY created_at ASC, id ASC').all();
      return rows.map(mapEventRow);
    },

    async createTier(tier) {
      const sold =
        typeof tier.sold === 'number'
          ? tier.sold
          : Math.max(0, tier.capacity - (tier.seatsAvailable ?? tier.capacity));

      db.prepare(
        `INSERT INTO ticket_tiers (
          id, event_id, name, price_cents, capacity, sold, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        tier.id,
        tier.eventId,
        tier.name,
        tier.priceCents,
        tier.capacity,
        sold,
        tier.createdAt ?? new Date().toISOString()
      );
      return this.getTier(tier.id);
    },

    async updateTier(tier) {
      const existing = db.prepare('SELECT id, capacity FROM ticket_tiers WHERE id = ?').get(tier.id);
      if (!existing) {
        return null;
      }

      const sold =
        typeof tier.sold === 'number'
          ? tier.sold
          : typeof tier.seatsAvailable === 'number'
            ? existing.capacity - tier.seatsAvailable
            : 0;

      db.prepare(
        `UPDATE ticket_tiers
         SET name = ?,
             price_cents = ?,
             capacity = ?,
             sold = ?
         WHERE id = ?`
      ).run(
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
        .prepare(
          `UPDATE ticket_tiers
           SET sold = sold + ?
           WHERE id = ? AND sold + ? <= capacity`
        )
        .run(quantity, tierId, quantity);

      if (result.changes === 0) {
        const tier = await this.getTier(tierId);
        if (!tier) {
          throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${tierId}`);
        }
        throw new DomainError(
          ErrorCodes.SOLD_OUT,
          `Only ${tier.seatsAvailable} ticket(s) left in ${tier.name}`
        );
      }

      return this.getTier(tierId);
    },

    async releaseSeats(tierId, quantity) {
      const result = db
        .prepare(
          `UPDATE ticket_tiers
           SET sold = sold - ?
           WHERE id = ? AND sold - ? >= 0`
        )
        .run(quantity, tierId, quantity);

      if (result.changes === 0) {
        const tier = await this.getTier(tierId);
        if (!tier) {
          throw new DomainError(ErrorCodes.NOT_FOUND, `Ticket tier not found: ${tierId}`);
        }
        throw new DomainError(
          ErrorCodes.CONFLICT,
          `Cannot release ${quantity} ticket(s) from ${tier.name}`
        );
      }

      return this.getTier(tierId);
    },

    async getTier(id) {
      const row = db.prepare('SELECT * FROM ticket_tiers WHERE id = ?').get(id);
      return mapTierRow(row);
    },

    async listTiersByEvent(eventId) {
      const rows = db
        .prepare('SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY created_at ASC, id ASC')
        .all(eventId);
      return rows.map(mapTierRow);
    },

    async createBooking(booking) {
      ensureUserExists(booking.userId, 'attendee');
      const totalCents = booking.totalCents ?? booking.amountCents ?? booking.unitPriceCents * booking.quantity;

      db.prepare(
        `INSERT INTO bookings (
          id, reference, event_id, tier_id, user_id, attendee_name,
          quantity, unit_price_cents, total_cents, status,
          payment_id, paid_at, cancelled_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
        booking.createdAt ?? new Date().toISOString()
      );
      return this.getBookingByReference(booking.reference);
    },

    async updateBooking(booking) {
      const existing = db.prepare('SELECT id FROM bookings WHERE id = ?').get(booking.id);
      if (!existing) {
        return null;
      }
      const totalCents = booking.totalCents ?? booking.amountCents ?? booking.unitPriceCents * booking.quantity;

      db.prepare(
        `UPDATE bookings
         SET status = ?,
             payment_id = ?,
             paid_at = ?,
             cancelled_at = ?,
             quantity = ?,
             total_cents = ?
         WHERE id = ?`
      ).run(
        booking.status,
        booking.paymentId ?? null,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.quantity,
        totalCents,
        booking.id
      );
      return this.getBookingByReference(booking.reference);
    },

    async getBookingByReference(reference) {
      const row = db.prepare('SELECT * FROM bookings WHERE reference = ?').get(reference);
      return mapBookingRow(row);
    },

    async listBookings() {
      const rows = db.prepare('SELECT * FROM bookings ORDER BY created_at ASC, id ASC').all();
      return rows.map(mapBookingRow);
    },

    async listBookingsByUserId(userId) {
      const rows = db
        .prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC, id DESC')
        .all(userId);
      return rows.map(mapBookingRow);
    },
  };
}