import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError, ErrorCodes } from '../domain/errors.js';

const DEFAULT_TTL_SECONDS = 60 * 60 * 24; // 24 hours
const DEV_FALLBACK_SECRET = 'dev-only-insecure-secret-change-in-prod';

function getSecret(secret) {
  if (typeof secret === 'string' && secret.length > 0) {
    return secret;
  }
  const envSecret =
    process.env.TOKEN_SECRET || process.env.JWT_SECRET || process.env.AUTH_SECRET;
  if (typeof envSecret === 'string' && envSecret.length > 0) {
    return envSecret;
  }
  return DEV_FALLBACK_SECRET;
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64url');
}

function base64UrlDecode(part) {
  return Buffer.from(part, 'base64url').toString('utf8');
}

export function signToken(payload, { secret, expiresInSeconds = DEFAULT_TTL_SECONDS, nowSeconds } = {}) {
  if (!payload || typeof payload !== 'object') {
    throw new DomainError(ErrorCodes.VALIDATION, 'Token payload must be an object');
  }
  if (!Number.isInteger(expiresInSeconds) || expiresInSeconds <= 0) {
    throw new DomainError(ErrorCodes.VALIDATION, 'expiresInSeconds must be a positive integer');
  }

  const now = typeof nowSeconds === 'number' ? nowSeconds : Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const fullPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInSeconds,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(fullPayload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = createHmac('sha256', getSecret(secret))
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

export function verifyToken(token, { secret, nowSeconds } = {}) {
  if (typeof token !== 'string' || token.trim() === '') {
    throw new DomainError(ErrorCodes.UNAUTHENTICATED, 'Missing authentication token');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new DomainError(ErrorCodes.UNAUTHENTICATED, 'Malformed token');
  }

  const [encodedHeader, encodedPayload, encodedSig] = parts;
  if (!encodedHeader || !encodedPayload || !encodedSig) {
    throw new DomainError(ErrorCodes.UNAUTHENTICATED, 'Malformed token');
  }

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlDecode(encodedHeader));
    payload = JSON.parse(base64UrlDecode(encodedPayload));
  } catch {
    throw new DomainError(ErrorCodes.UNAUTHENTICATED, 'Invalid token encoding');
  }

  if (!header || typeof header !== 'object' || header.alg !== 'HS256') {
    throw new DomainError(ErrorCodes.UNAUTHENTICATED, 'Unsupported token algorithm');
  }

  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const expectedSig = createHmac('sha256', getSecret(secret))
    .update(signingInput)
    .digest();
  const actualSig = Buffer.from(encodedSig, 'base64url');

  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    throw new DomainError(ErrorCodes.UNAUTHENTICATED, 'Invalid token signature');
  }

  if (!payload || typeof payload !== 'object' || typeof payload.exp !== 'number') {
    throw new DomainError(ErrorCodes.UNAUTHENTICATED, 'Token missing expiration');
  }

  const now = typeof nowSeconds === 'number' ? nowSeconds : Math.floor(Date.now() / 1000);
  if (now >= payload.exp) {
    throw new DomainError(ErrorCodes.UNAUTHENTICATED, 'Token has expired');
  }

  return payload;
}