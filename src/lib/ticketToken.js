import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError, ErrorCodes } from '../domain/errors.js';

function resolveSecret(secret) {
  if (typeof secret === 'string' && secret.trim().length > 0) {
    return secret;
  }
  const envSecret = process.env.TICKET_TOKEN_SECRET;
  if (typeof envSecret === 'string' && envSecret.trim().length > 0) {
    return envSecret;
  }
  throw new DomainError(
    ErrorCodes.INVALID_STATE,
    'TICKET_TOKEN_SECRET environment variable must be set',
  );
}

function toBase64Url(value) {
  const buf = Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'utf8');
  return buf.toString('base64url');
}

function fromBase64Url(part) {
  return Buffer.from(part, 'base64url').toString('utf8');
}

function computeMac(encodedPayload, secret) {
  return createHmac('sha256', secret).update(encodedPayload).digest();
}

export function signTicketToken(
  reference,
  { secret, nowSeconds = Math.floor(Date.now() / 1000) } = {},
) {
  if (typeof reference !== 'string' || reference.trim() === '') {
    throw new DomainError(ErrorCodes.VALIDATION, 'reference must be a non-empty string');
  }
  if (!Number.isInteger(nowSeconds) || nowSeconds < 0) {
    throw new DomainError(ErrorCodes.VALIDATION, 'nowSeconds must be a non-negative integer');
  }

  const key = resolveSecret(secret);
  const payload = {
    ref: reference.trim().toUpperCase(),
    iat: nowSeconds,
  };
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const sig = computeMac(encodedPayload, key).toString('base64url');
  return `${encodedPayload}.${sig}`;
}

export function verifyTicketToken(token, { secret } = {}) {
  if (typeof token !== 'string' || token.trim() === '') {
    throw new DomainError(ErrorCodes.VALIDATION, 'INVALID ticket token');
  }

  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new DomainError(ErrorCodes.VALIDATION, 'INVALID ticket token');
  }

  const [encodedPayload, encodedSig] = parts;
  const key = resolveSecret(secret);
  const expectedSig = computeMac(encodedPayload, key);
  const actualSig = Buffer.from(encodedSig, 'base64url');

  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    throw new DomainError(ErrorCodes.VALIDATION, 'INVALID ticket token');
  }

  let parsed;
  try {
    parsed = JSON.parse(fromBase64Url(encodedPayload));
  } catch {
    throw new DomainError(ErrorCodes.VALIDATION, 'INVALID ticket token');
  }

  const keys = parsed && typeof parsed === 'object' ? Object.keys(parsed) : [];
  if (
    keys.length !== 2 ||
    typeof parsed.ref !== 'string' ||
    parsed.ref.trim() === '' ||
    typeof parsed.iat !== 'number' ||
    !Number.isInteger(parsed.iat)
  ) {
    throw new DomainError(ErrorCodes.VALIDATION, 'INVALID ticket token payload');
  }

  return {
    ref: parsed.ref.trim().toUpperCase(),
    iat: parsed.iat,
  };
}