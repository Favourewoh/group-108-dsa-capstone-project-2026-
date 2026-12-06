import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { DomainError, ErrorCodes } from '../src/domain/errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const START = '2026-06-15T10:00:00.000Z';
const startMs = Date.parse(START);

function at(ms) {
  return new Date(startMs - ms).toISOString();
}

describe('calculateRefund boundaries', () => {
  // 100% tier: 7 days or more before start.
  it('exactly 7 days before => 100%', () => {
    const r = calculateRefund({ amountCents: 10000, startsAt: START, now: at(7 * DAY_MS) });
    assert.equal(r.rate, 1);
    assert.equal(r.refundCents, 10000);
  });

  // 6 days 23 hours before start is under 7 days => 50% tier.
  it('6 days 23 hours before => 50% (under 7 days)', () => {
    const r = calculateRefund({ amountCents: 10000, startsAt: START, now: at(6 * DAY_MS + 23 * 60 * 60 * 1000) });
    assert.equal(r.rate, 0.5);
    assert.equal(r.refundCents, 5000);
  });

  it('7 days + 1 hour before => 100%', () => {
    const r = calculateRefund({ amountCents: 10000, startsAt: START, now: at(7 * DAY_MS + 60 * 60 * 1000) });
    assert.equal(r.rate, 1);
    assert.equal(r.refundCents, 10000);
  });

  // 50% tier: 2 days or more (but under 7 days) before start.
  it('exactly 2 days before => 50% (boundary belongs to better tier)', () => {
    const r = calculateRefund({ amountCents: 10000, startsAt: START, now: at(2 * DAY_MS) });
    assert.equal(r.rate, 0.5);
    assert.equal(r.refundCents, 5000);
  });

  it('2 days + 1 hour before => 50%', () => {
    const r = calculateRefund({ amountCents: 10000, startsAt: START, now: at(2 * DAY_MS + 60 * 60 * 1000) });
    assert.equal(r.rate, 0.5);
    assert.equal(r.refundCents, 5000);
  });

  // Under 2 days => 0%.
  it('1 day 23 hours before => 0% (under 2 days)', () => {
    const r = calculateRefund({ amountCents: 10000, startsAt: START, now: at(1 * DAY_MS + 23 * 60 * 60 * 1000) });
    assert.equal(r.rate, 0);
    assert.equal(r.refundCents, 0);
  });

  // Money handling.
  it('uses Math.floor on cents for odd amounts in the 50% tier', () => {
    const r = calculateRefund({ amountCents: 9999, startsAt: START, now: at(3 * DAY_MS) });
    assert.equal(r.refundCents, Math.floor(9999 * 0.5)); // 4999
    assert.equal(r.refundCents, 4999);
  });

  it('100% tier returns whole amount', () => {
    const r = calculateRefund({ amountCents: 9999, startsAt: START, now: at(10 * DAY_MS) });
    assert.equal(r.refundCents, 9999);
  });

  // Event that has started.
  it('event that has started throws EVENT_STARTED', () => {
    assert.throws(
      () => calculateRefund({ amountCents: 10000, startsAt: START, now: START }),
      (err) => err instanceof DomainError && err.code === ErrorCodes.EVENT_STARTED,
    );
    assert.throws(
      () => calculateRefund({ amountCents: 10000, startsAt: START, now: new Date(startMs + 1).toISOString() }),
      (err) => err instanceof DomainError && err.code === ErrorCodes.EVENT_STARTED,
    );
  });

  // Validation.
  it('rejects non-integer / negative amountCents', () => {
    assert.throws(() => calculateRefund({ amountCents: 1.5, startsAt: START, now: at(DAY_MS) }), DomainError);
    assert.throws(() => calculateRefund({ amountCents: -1, startsAt: START, now: at(DAY_MS) }), DomainError);
  });

  it('rejects invalid dates', () => {
    assert.throws(() => calculateRefund({ amountCents: 100, startsAt: 'not-a-date', now: at(DAY_MS) }), DomainError);
  });
});
