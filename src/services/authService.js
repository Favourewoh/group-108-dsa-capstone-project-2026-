import { DomainError, ErrorCodes } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken, verifyToken } from '../lib/token.js';

const ALLOWED_ROLES = new Set(['attendee', 'organizer', 'staff']);
const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';

function normalizeEmail(email) {
  if (typeof email !== 'string' || email.trim() === '') {
    throw new DomainError(ErrorCodes.VALIDATION, 'email is required');
  }
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new DomainError(ErrorCodes.VALIDATION, 'email must be a valid email address');
  }
  return normalized;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new DomainError(
      ErrorCodes.VALIDATION,
      'password must be at least 8 characters long',
    );
  }
  return password;
}

function validateRole(role) {
  if (role === undefined || role === null || role === '') {
    return 'attendee';
  }
  if (typeof role !== 'string' || !ALLOWED_ROLES.has(role)) {
    throw new DomainError(
      ErrorCodes.VALIDATION,
      'role must be one of attendee, organizer, or staff',
    );
  }
  return role;
}

function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, password_hash, password, ...safe } = user;
  return safe;
}

export function createAuthService({ repository, tokenSecret } = {}) {
  if (!repository) {
    throw new TypeError('repository is required');
  }

  async function signup(input = {}) {
    const email = normalizeEmail(input.email);
    const password = validatePassword(input.password);
    const role = validateRole(input.role);
    const rawName = typeof input.name === 'string' && input.name.trim() !== ''
      ? input.name.trim()
      : email.split('@')[0];

    const existing = await repository.getUserByEmail(email);
    if (existing) {
      throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
    }

    const passwordHash = await hashPassword(password);
    const created = await repository.createUser({
      id: newId('usr'),
      name: rawName,
      email,
      passwordHash,
      role,
      createdAt: new Date().toISOString(),
    });

    const safeUser = sanitizeUser(created);
    const token = signToken(
      { sub: safeUser.id, email: safeUser.email, role: safeUser.role },
      { secret: tokenSecret },
    );

    return { token, user: safeUser };
  }

  async function login(input = {}) {
    const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
    const password = typeof input.password === 'string' ? input.password : '';

    if (!email || !password) {
      throw new DomainError('INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
    }

    const user = await repository.getUserByEmail(email, { includePasswordHash: true });
    if (!user || !user.passwordHash) {
      throw new DomainError('INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      throw new DomainError('INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
    }

    const safeUser = sanitizeUser(user);
    const token = signToken(
      { sub: safeUser.id, email: safeUser.email, role: safeUser.role },
      { secret: tokenSecret },
    );

    return { token, user: safeUser };
  }

  async function authenticateToken(token) {
    const claims = verifyToken(token, { secret: tokenSecret });
    const userId = claims.sub;
    if (typeof userId !== 'string' || !userId) {
      throw new DomainError(ErrorCodes.UNAUTHENTICATED, 'Invalid token subject');
    }
    const user = await repository.getUserById(userId);
    if (!user) {
      throw new DomainError(ErrorCodes.UNAUTHENTICATED, 'User no longer exists');
    }
    return sanitizeUser(user);
  }

  return {
    signup,
    login,
    authenticateToken,
  };
}