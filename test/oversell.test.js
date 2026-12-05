import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DomainError, ErrorCodes } from '../src/domain/errors.js';
import { openDatabase } from '../src/db/connection.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createClock } from '../src/lib/clock.js';
import { createSeatService } from '../src/services/seatService.js';

describe('S08: last-ticket oversell protection in SQLite', () => {
  it('allows exactly 1 booking and rejects 49 with SOLD_OUT when 50 users book the last seat simultaneously', async () => {
    const db = openDatabase(':memory:');
    const repository = createSqliteRepository({ db });
    const clock = createClock(() => new Date('2026-06-01T10:00:00.000Z'));
    const seatService = createSeatService({ repository, clock });
    const eventService = createEventService({ repository });
    const bookingService = createBookingService({
      repository,
      paymentGateway: createMockPaymentGateway(),
      clock,
      seatService,
    });

    const event = await eventService.createEvent(
      {
        title: 'Last Ticket Concurrency Test',
        city: 'Onitsha',
        venue: 'Main Arena',
        date: '2027-05-01T18:00:00.000Z',
      },
      'org_test'
    );

    const tier = await eventService.addTier(event.id, {
      name: 'Single Seat Tier',
      priceCents: 50000,
      capacity: 1,
    });

    await eventService.publishEvent(event.id);

    const attempts = Array.from({ length: 50 }, (_, idx) =>
      bookingService
        .book(
          { tierId: tier.id, quantity: 1, attendeeName: `Attendee ${idx + 1}` },
          `user_${idx + 1}`
        )
        .then((booking) => ({ ok: true, booking }))
        .catch((error) => ({ ok: false, error }))
    );

    const results = await Promise.all(attempts);
    const successes = results.filter((r) => r.ok);
    const failures = results.filter((r) => !r.ok);

    assert.equal(successes.length, 1, 'Expected exactly 1 booking to succeed');
    assert.equal(failures.length, 49, 'Expected 49 bookings to fail');

    for (const failure of failures) {
      assert.ok(failure.error instanceof DomainError);
      assert.equal(failure.error.code, ErrorCodes.SOLD_OUT);
    }

    const finalTier = await repository.getTier(tier.id);
    assert.equal(finalTier.sold, 1);
    assert.equal(finalTier.seatsAvailable, 0);

    const storedBookings = await repository.listBookings();
    assert.equal(storedBookings.length, 1);
  });
});
