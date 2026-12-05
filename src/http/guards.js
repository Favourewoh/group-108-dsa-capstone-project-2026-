import { DomainError, ErrorCodes } from '../domain/errors.js';

export function extractBearerToken(req) {
  const authHeader = req.headers?.authorization ?? req.headers?.Authorization;
  if (typeof authHeader !== 'string' || authHeader.trim() === '') {
    throw new DomainError(ErrorCodes.UNAUTHENTICATED, 'Authorization header is required');
  }
  const [scheme, token] = authHeader.trim().split(/\s+/);
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) {
    throw new DomainError(ErrorCodes.UNAUTHENTICATED, 'Bearer token is required');
  }
  return token;
}

export function createGuards({ authService, repository }) {
  async function requireUser(req) {
    const token = extractBearerToken(req);
    return authService.authenticateToken(token);
  }

  function requireRole(...allowedRoles) {
    const allowed = new Set(allowedRoles.flat());
    return async function checkRole(req) {
      const user = await requireUser(req);
      if (!allowed.has(user.role)) {
        throw new DomainError(
          ErrorCodes.FORBIDDEN,
          `Role "${user.role}" is not permitted to perform this action`,
        );
      }
      return user;
    };
  }

  async function requireEventOwner(eventId, user) {
    const event = await repository.getEvent(eventId);
    if (!event) {
      throw new DomainError(ErrorCodes.NOT_FOUND, `Event not found: ${eventId}`);
    }
    if (user.role !== 'organizer' || event.organizerId !== user.id) {
      throw new DomainError(ErrorCodes.FORBIDDEN, 'Only the event owner can modify this event');
    }
    return event;
  }

  async function requireBookingOwner(booking, user) {
    if (!booking) {
      throw new DomainError(ErrorCodes.NOT_FOUND, 'Booking not found');
    }
    if (user.role === 'attendee' && booking.userId !== user.id) {
      throw new DomainError(ErrorCodes.NOT_FOUND, 'Booking not found');
    }
    if (user.role !== 'attendee' && booking.userId !== user.id) {
      throw new DomainError(ErrorCodes.FORBIDDEN, 'You cannot access another user\'s booking');
    }
    return booking;
  }

  return {
    requireUser,
    requireRole,
    requireEventOwner,
    requireBookingOwner,
  };
}