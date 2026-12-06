import {
  cancelBooking,
  getRefundQuote,
  getTicketToken,
  listMyBookings,
  listMyOffers,
  acceptOffer,
  pay,
} from '../api.js';
import * as qrModule from '../qr.js';
import { getToken } from '../session.js';
import {
  clear,
  el,
  formatCents,
  formatDate,
  renderErrorState,
  renderLoadingState,
  renderNav,
} from '../ui.js';

const navNode = document.getElementById('site-nav');
const listNode = document.getElementById('bookings-list');
const countNode = document.getElementById('bookings-count');
const messageNode = document.getElementById('tickets-message');
const offersNode = document.getElementById('offers-list');
const offersCountNode = document.getElementById('offers-count');

renderNav(navNode, { active: 'tickets' });

function showMessage(text, type = 'info') {
  messageNode.className = `message ${type}`.trim();
  messageNode.textContent = text;
}

function invokeQrEncoder(payload) {
  const fn =
    qrModule.encodeQr ||
    qrModule.generateQr ||
    qrModule.createQr ||
    qrModule.renderQr ||
    qrModule.toSvg ||
    qrModule.default;

  if (typeof fn === 'function') {
    return fn(payload);
  }
  if (fn && typeof fn.encode === 'function') {
    return fn.encode(payload);
  }
  if (fn && typeof fn.generate === 'function') {
    return fn.generate(payload);
  }
  return null;
}

function renderQrBlock(targetNode, ticketToken) {
  clear(targetNode);
  const encoded = invokeQrEncoder(ticketToken);

  if (encoded && typeof encoded === 'object' && encoded.nodeType) {
    targetNode.append(encoded);
  } else if (typeof encoded === 'string' && encoded.trim() !== '') {
    targetNode.append(el('pre', { className: 'qr-output small', text: encoded }));
  } else {
    targetNode.append(el('p', { className: 'muted small', text: 'QR code ready:' }));
  }

  targetNode.append(
    el('p', { className: 'event-meta small', text: 'Ticket code (paste or scan at door):' }),
    el('code', { className: 'ticket-token-code', text: ticketToken }),
  );
}

function bookingCard(booking) {
  const amount = booking.amountCents ?? booking.totalCents ?? 0;
  const actions = [];
  const refundInfo = el('p', { className: 'event-meta small muted', text: '' });
  const qrBox = el('div', { className: 'qr-box' });

  async function loadQuote() {
    if (booking.status !== 'paid') return;
    try {
      const quote = await getRefundQuote(booking.reference);
      refundInfo.textContent = `If you cancel now: refund ${formatCents(quote.refundCents || 0)} (${Math.round((quote.rate || 0) * 100)}%).`;
    } catch {
      refundInfo.textContent = 'If you cancel now: refund amount unavailable.';
    }
  }

  async function loadQr() {
    if (booking.status !== 'paid' && booking.status !== 'checked_in') return;
    qrBox.append(el('p', { className: 'muted small', text: 'Loading ticket QR code...' }));
    try {
      const data = await getTicketToken(booking.reference);
      if (data?.ticketToken) {
        renderQrBlock(qrBox, data.ticketToken);
      }
    } catch (err) {
      clear(qrBox);
      qrBox.append(
        el('p', {
          className: 'muted small',
          text: err?.error?.message || 'Could not load ticket QR code.',
        }),
      );
    }
  }

  if (booking.status === 'pending') {
    const payBtn = el('button', {
      type: 'button',
      className: 'button button-small',
      text: 'Pay now (mock)',
      onClick: async () => {
        payBtn.disabled = true;
        payBtn.textContent = 'Paying...';
        try {
          await pay({ reference: booking.reference, paymentToken: 'tok_success' });
          showMessage(`Booking ${booking.reference} paid.`, 'success');
          await loadAll();
        } catch (err) {
          showMessage(err?.error?.message || 'Could not pay for booking.', 'error');
          payBtn.disabled = false;
          payBtn.textContent = 'Pay now (mock)';
        }
      },
    });

    const cancelBtn = el('button', {
      type: 'button',
      className: 'button button-secondary button-small',
      text: 'Cancel booking',
      onClick: async () => {
        cancelBtn.disabled = true;
        cancelBtn.textContent = 'Cancelling...';
        try {
          await cancelBooking(booking.reference);
          showMessage(`Booking ${booking.reference} cancelled and seats released.`, 'info');
          await loadAll();
        } catch (err) {
          showMessage(err?.error?.message || 'Could not cancel booking.', 'error');
          cancelBtn.disabled = false;
          cancelBtn.textContent = 'Cancel booking';
        }
      },
    });

    actions.push(payBtn, cancelBtn);
  }

  if (booking.status === 'paid') {
    const cancelBtn = el('button', {
      type: 'button',
      className: 'button button-secondary button-small',
      text: 'Cancel & refund',
      onClick: async () => {
        cancelBtn.disabled = true;
        cancelBtn.textContent = 'Cancelling...';
        try {
          const updated = await cancelBooking(booking.reference);
          const refund = formatCents(updated.refundCents ?? 0);
          showMessage(
            `Booking ${booking.reference} cancelled. Refund: ${refund}.`,
            updated.refundCents > 0 ? 'success' : 'info',
          );
          await loadAll();
        } catch (err) {
          showMessage(err?.error?.message || 'Could not cancel booking.', 'error');
          cancelBtn.disabled = false;
          cancelBtn.textContent = 'Cancel & refund';
        }
      },
    });
    actions.push(cancelBtn);
    void loadQuote();
    void loadQr();
  }

  if (booking.status === 'checked_in') {
    void loadQr();
  }

  const badgeClass =
    booking.status === 'paid' || booking.status === 'checked_in' ? 'available' : 'soldout';

  return el('article', { className: 'booking-card' }, [
    el('div', { className: 'card-top' }, [
      el('div', {}, [
        el('h3', { text: `Reference: ${booking.reference}` }),
        el('p', {
          className: 'event-meta',
          text: `Booked ${formatDate(booking.createdAt)} • Qty: ${booking.quantity}`,
        }),
      ]),
      el('span', {
        className: `badge ${badgeClass}`,
        text: booking.status,
      }),
    ]),
    el('p', { className: 'price-line', text: `Total: ${formatCents(amount)}` }),
    booking.checkedInAt
      ? el('p', { className: 'event-meta small', text: `Checked in: ${formatDate(booking.checkedInAt)}` })
      : null,
    booking.refundCents !== undefined && booking.refundCents !== null
      ? el('p', { className: 'event-meta small', text: `Refund: ${formatCents(booking.refundCents)}` })
      : null,
    booking.status === 'paid' ? refundInfo : null,
    booking.status === 'paid' || booking.status === 'checked_in' ? qrBox : null,
    el('p', { className: 'event-meta small', text: `Tier ID: ${booking.tierId}` }),
    actions.length > 0 ? el('div', { className: 'actions' }, actions) : null,
  ]);
}

function offerCard(offer) {
  const expiresMs = Date.parse(offer.expiresAt);
  const countdown = el('span', { className: 'countdown', text: '' });
  const acceptBtn = el('button', { type: 'button', className: 'button button-small', text: 'Accept offer' });

  function tick() {
    const remaining = expiresMs - Date.now();
    if (remaining <= 0) {
      countdown.textContent = 'Expired';
      acceptBtn.disabled = true;
      return;
    }
    const totalSeconds = Math.ceil(remaining / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    countdown.textContent = `Offer expires in ${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  tick();
  const timer = window.setInterval(tick, 1000);

  acceptBtn.addEventListener('click', async () => {
    acceptBtn.disabled = true;
    acceptBtn.textContent = 'Accepting...';
    try {
      const result = await acceptOffer(offer.id);
      window.clearInterval(timer);
      showMessage(`Offer accepted. Booking ${result.booking.reference} is pending payment.`, 'success');
      await loadAll();
    } catch (err) {
      showMessage(err?.error?.message || 'Could not accept offer.', 'error');
      acceptBtn.disabled = false;
      acceptBtn.textContent = 'Accept offer';
    }
  });

  return el('article', { className: 'booking-card' }, [
    el('div', { className: 'card-top' }, [
      el('div', {}, [
        el('h3', { text: `Waitlist offer for tier ${offer.tierId}` }),
        el('p', { className: 'event-meta', text: `Event: ${offer.eventId}` }),
      ]),
      el('span', { className: 'badge available', text: offer.status }),
    ]),
    el('p', { className: 'event-meta small' }, [countdown]),
    el('div', { className: 'actions' }, [acceptBtn]),
  ]);
}

async function loadOffers() {
  if (!offersNode || !offersCountNode) return;
  offersCountNode.textContent = 'Loading offers...';
  renderLoadingState(offersNode, 'Loading offers...');
  try {
    const data = await listMyOffers();
    const offers = data.offers || [];
    clear(offersNode);
    if (offers.length === 0) {
      offersCountNode.textContent = 'No active offers.';
      offersNode.append(el('p', { className: 'muted', text: 'When a seat opens up, your offer appears here.' }));
      return;
    }
    offersCountNode.textContent = `${offers.length} active offer${offers.length === 1 ? '' : 's'}.`;
    for (const offer of offers) offersNode.append(offerCard(offer));
  } catch (err) {
    offersCountNode.textContent = 'Could not load offers.';
    renderErrorState(offersNode, err?.error?.message || 'Failed to load offers.');
  }
}

async function loadBookings() {
  if (!getToken()) {
    countNode.textContent = 'Sign in required.';
    clear(listNode);
    listNode.append(
      el('div', { className: 'empty-state' }, [
        el('span', { text: 'Please ' }),
        el('a', { href: '/login.html', text: 'log in or sign up' }),
        el('span', { text: ' to view your tickets.' }),
      ]),
    );
    if (offersCountNode) offersCountNode.textContent = 'Sign in required.';
    if (offersNode) {
      clear(offersNode);
    }
    return;
  }

  countNode.textContent = 'Loading your bookings...';
  renderLoadingState(listNode, 'Loading bookings...');

  try {
    const data = await listMyBookings();
    const bookings = Array.isArray(data) ? data : data.bookings || [];
    clear(listNode);

    if (bookings.length === 0) {
      countNode.textContent = '0 bookings found.';
      listNode.append(
        el('div', { className: 'empty-state' }, [
          el('span', { text: 'You have no bookings yet. ' }),
          el('a', { href: '/', text: 'Browse published events' }),
          el('span', { text: ' to book tickets.' }),
        ]),
      );
    } else {
      countNode.textContent = `${bookings.length} booking${bookings.length === 1 ? '' : 's'}.`;
      for (const booking of bookings) {
        listNode.append(bookingCard(booking));
      }
    }
  } catch (err) {
    countNode.textContent = 'Could not load bookings.';
    renderErrorState(listNode, err?.error?.message || 'Failed to load bookings.');
  }
}

async function loadAll() {
  await loadBookings();
  await loadOffers();
}

await loadAll();