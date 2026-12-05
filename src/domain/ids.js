import { randomBytes, randomInt } from 'node:crypto';

// Excludes 0, O, 1, and I to avoid confusion when read aloud.
const SPOKEN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newId(prefix = '') {
  const uuid = randomBytes(16).toString('hex');
  const formatted = `${uuid.slice(0, 8)}-${uuid.slice(8, 12)}-${uuid.slice(12, 16)}-${uuid.slice(16, 20)}-${uuid.slice(20)}`;
  return prefix ? `${prefix}_${formatted}` : formatted;
}

export function newReference(length = 6) {
  if (!Number.isInteger(length) || length < 4 || length > 12) {
    throw new RangeError('Reference length must be an integer between 4 and 12');
  }

  let raw = '';
  for (let i = 0; i < length; i += 1) {
    const idx = randomInt(0, SPOKEN_ALPHABET.length);
    raw += SPOKEN_ALPHABET[idx];
  }

  const mid = Math.ceil(raw.length / 2);
  return `${raw.slice(0, mid)}-${raw.slice(mid)}`;
}