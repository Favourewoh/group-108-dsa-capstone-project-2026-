import { DomainError, ErrorCodes } from '../domain/errors.js';

export function getClientIp(req) {
  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim() !== '') {
    return forwarded.split(',')[0].trim();
  }
  return req?.socket?.remoteAddress || 'unknown';
}

export function createRateLimiter({
  windowMs = 60_000,
  maxAttempts = 10,
  nowMs = () => Date.now(),
  code = ErrorCodes.CONFLICT,
  message = 'Too many attempts. Please try again later.',
} = {}) {
  if (!Number.isInteger(windowMs) || windowMs <= 0) {
    throw new TypeError('windowMs must be a positive integer');
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts <= 0) {
    throw new TypeError('maxAttempts must be a positive integer');
  }

  const buckets = new Map();

  function consume(key) {
    const bucketKey = String(key || 'unknown');
    const currentMs = nowMs();
    const cutoff = currentMs - windowMs;
    const existing = buckets.get(bucketKey) || [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= maxAttempts) {
      buckets.set(bucketKey, active);
      throw new DomainError(code, message);
    }

    active.push(currentMs);
    buckets.set(bucketKey, active);
    return {
      remaining: Math.max(0, maxAttempts - active.length),
      limit: maxAttempts,
    };
  }

  function reset() {
    buckets.clear();
  }

  return { consume, reset, windowMs, maxAttempts };
}