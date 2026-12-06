import { getToken, clearSession } from './session.js';

async function request(path, { method = 'GET', body, auth = false } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (auth) {
    const token = getToken();
    if (token) {
      headers.authorization = `Bearer ${token}`;
    }
  }

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw {
      error: {
        code: 'NETWORK_ERROR',
        message: 'Could not reach the server. Check your connection and try again.',
      },
    };
  }

  let payload = {};
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }

  if (!response.ok) {
    if (response.status === 401 && auth) {
      clearSession();
    }
    throw payload && payload.error
      ? payload
      : {
          error: {
            code: 'HTTP_ERROR',
            message: `Request failed with status ${response.status}`,
          },
        };
  }

  return payload;
}

export function signup({ email, password, role = 'attendee', name }) {
  return request('/api/auth/signup', {
    method: 'POST',
    body: { email, password, role, ...(name ? { name } : {}) },
  });
}

export function login({ email, password }) {
  return request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

export function getMe() {
  return request('/api/auth/me', { auth: true });
}

export function listEvents(criteria = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(criteria)) {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      params.set(key, String(value).trim());
    }
  }
  const query = params.toString();
  return request(`/api/events${query ? `?${query}` : ''}`);
}

export function getEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}`);
}

export function listMyEvents() {
  return request('/api/events/mine', { auth: true });
}

export function createEvent({ title, city, venue, date, startsAt }) {
  return request('/api/events', {
    method: 'POST',
    body: {
      title,
      city,
      venue,
      startsAt: startsAt ?? date,
      date: date ?? startsAt,
    },
    auth: true,
  });
}

export function addTier(eventId, { name, priceCents, capacity }) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: { name, priceCents, capacity },
    auth: true,
  });
}

export function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, {
    method: 'POST',
    auth: true,
  });
}

export function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, {
    method: 'POST',
    auth: true,
  });
}

export function createBooking({ tierId, quantity, attendeeName }) {
  return request('/api/bookings', {
    method: 'POST',
    body: {
      tierId,
      quantity,
      ...(attendeeName ? { attendeeName } : {}),
    },
    auth: true,
  });
}

export function listMyBookings() {
  return request('/api/bookings', { auth: true });
}

export function getBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}`, { auth: true });
}

export function getTicketToken(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/ticket`, { auth: true });
}

export function getRefundQuote(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/refund-quote`, { auth: true });
}

export function pay({ reference, cardNumber, paymentToken }) {
  const digits = String(cardNumber ?? '').replace(/\D/g, '');
  const token = paymentToken || (digits.endsWith('0002') ? 'tok_declined' : 'tok_success');
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: { paymentToken: token },
    auth: true,
  });
}

export function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: 'POST',
    auth: true,
  });
}

export function checkinTicket({ token, code, eventId }) {
  return request('/api/checkin', {
    method: 'POST',
    body: {
      ...(token ? { token } : {}),
      ...(code ? { code } : {}),
      ...(eventId ? { eventId } : {}),
    },
    auth: true,
  });
}

export function joinWaitlist(tierId) {
  return request('/api/waitlist', { method: 'POST', body: { tierId }, auth: true });
}

export function listMyOffers() {
  return request('/api/waitlist/offers', { auth: true });
}

export function acceptOffer(offerId) {
  return request(`/api/waitlist/offers/${encodeURIComponent(offerId)}/accept`, { method: 'POST', auth: true });
}