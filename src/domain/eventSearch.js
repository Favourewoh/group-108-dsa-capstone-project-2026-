import { DomainError, ErrorCodes } from './errors.js';
import { mergeSort } from './sorting.js';

function assertArray(value, name) {
  if (!Array.isArray(value)) {
    throw new DomainError(ErrorCodes.VALIDATION, `${name} must be an array`);
  }
}

function normalizeText(value) {
  return String(value ?? '').trim().toLowerCase();
}

function parseDateBound(value, name) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError(ErrorCodes.VALIDATION, `${name} must be a valid date`);
  }
  const raw = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-').map((n) => Number(n));
    const date = new Date(Date.UTC(y, m - 1, d));
    const valid =
      date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
    if (!valid) {
      throw new DomainError(ErrorCodes.VALIDATION, `${name} must be a valid date`);
    }
    return { kind: 'date', ms: date.getTime(), endMs: Date.parse(`${raw}T23:59:59.999Z`) };
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) {
    throw new DomainError(ErrorCodes.VALIDATION, `${name} must be a valid date`);
  }
  return { kind: 'datetime', ms, endMs: ms };
}

function eventDateMs(event) {
  const raw = event.date ?? event.startsAt;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : NaN;
}

export function filterEvents(summaries, criteria = {}) {
  assertArray(summaries, 'summaries');
  const q = criteria.q === undefined || criteria.q === null ? '' : String(criteria.q).trim();
  const city = criteria.city === undefined || criteria.city === null ? '' : String(criteria.city).trim();
  const from = criteria.from === undefined || criteria.from === null ? null : parseDateBound(String(criteria.from), 'from');
  const to = criteria.to === undefined || criteria.to === null ? null : parseDateBound(String(criteria.to), 'to');
  const maxPriceCents = criteria.maxPriceCents;
  if (maxPriceCents !== undefined && maxPriceCents !== null) {
    if (!Number.isInteger(maxPriceCents) || maxPriceCents < 0) {
      throw new DomainError(ErrorCodes.VALIDATION, 'maxPriceCents must be a whole number');
    }
  }
  const onlyAvailable = criteria.onlyAvailable === true;

  if (from && to && from.ms > to.endMs) {
    throw new DomainError(ErrorCodes.VALIDATION, 'from must be <= to');
  }

  const result = [];
  for (const event of summaries) {
    if (q) {
      const matchesQ = normalizeText(event.title).includes(normalizeText(q)) ||
        normalizeText(event.venue).includes(normalizeText(q));
      if (!matchesQ) continue;
    }
    if (city) {
      if (normalizeText(event.city) !== normalizeText(city)) continue;
    }
    const ms = eventDateMs(event);
    if (from && ms < from.ms) continue;
    if (to && ms > to.endMs) continue;
    if (maxPriceCents !== undefined && maxPriceCents !== null) {
      if (!Number.isInteger(event.minPriceCents)) continue;
      if (event.minPriceCents > maxPriceCents) continue;
    }
    if (onlyAvailable) {
      if (!Number.isInteger(event.seatsLeft) || event.seatsLeft <= 0) continue;
    }
    result.push({ ...event });
  }
  return result;
}

export function sortEvents(summaries, sortBy = 'date') {
  assertArray(summaries, 'summaries');
  const allowed = new Set(['date', 'price', 'availability']);
  if (!allowed.has(sortBy)) {
    throw new DomainError(ErrorCodes.VALIDATION, `unknown sortBy: ${sortBy}`);
  }

  const compare = (a, b) => {
    let diff = 0;
    if (sortBy === 'date') {
      diff = eventDateMs(a) - eventDateMs(b);
    } else if (sortBy === 'price') {
      const aPrice = Number.isInteger(a.minPriceCents) ? a.minPriceCents : Number.POSITIVE_INFINITY;
      const bPrice = Number.isInteger(b.minPriceCents) ? b.minPriceCents : Number.POSITIVE_INFINITY;
      diff = aPrice - bPrice;
    } else {
      const aSeats = Number.isInteger(a.seatsLeft) ? a.seatsLeft : -1;
      const bSeats = Number.isInteger(b.seatsLeft) ? b.seatsLeft : -1;
      diff = bSeats - aSeats;
    }
    if (diff !== 0) return diff;
    const byTitle = String(a.title ?? '').localeCompare(String(b.title ?? ''));
    if (byTitle !== 0) return byTitle;
    return String(a.id ?? '').localeCompare(String(b.id ?? ''));
  };

  return mergeSort(summaries.map((s) => ({ ...s })), compare);
}

export function searchEvents(summaries, criteria = {}, sortBy = 'date') {
  return sortEvents(filterEvents(summaries, criteria), sortBy);
}
