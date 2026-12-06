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
  emptyState,
  formatCents,
  formatClock,
  formatDate,
  renderErrorState,
  renderLoadingState,
  renderNav,
  statusBadge,
} from '../ui.js';

const navNode = document.getElementById('site-nav');
const listNode = document.getElementById('bookings-list');
const countNode = document.getElementById('bookings-count');
const messageNode = document.getElementById('tickets-message');
const offersNode = document.getElementById('offers-list');
const offersCountNode = document.getElementById('offers-count');

renderNav(navNode, { active: 'tickets' });

// Live countdown timers are tracked so a reload of the lists never leaks intervals.
let timers = [];

function trackTimer(callback) {
  const id = window.setInterval(callback, 1000);
  timers.push(id);
  return id;
}

function clearTimers() {
  for (const id of timers) window.clearInterval(id);
  timers = [];
}

function showMessage(text, type = 'info') {
  messageNode.className = `message ${type}`.trim();
  messageNode.textContent = text;
}

/* ------------------------------- QR rendering ------------------------------ */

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

  // PRIVACY: the QR encodes only the signed ticketToken, never personal data.
  let encoded = null;
  try {
    encoded = invokeQrEncoder(ticketToken);
  } catch {
    encoded = null;
  }

  const frame = el('div', { className: 'qr-frame' });
  if (encoded && typeof encoded === 'object' && encoded.nodeType) {
    frame.append(encoded);
  } else if (typeof encoded === 'string' && encoded.trim() !== '') {
    frame.append(el('pre', { className: 'qr-output small', text: encoded }));
  } else {
    frame.append(el('p', { className: 'muted small', text: 'QR code unavailable. Use the ticket code below.' }));
  }

  const copyBtn = el('button', {
    type: 'button',
    className: 'button button-secondary button-small',
    text: 'Copy ticket code',
    onClick: async () => {
      try {
        await navigator.clipboard.writeText(ticketToken);
        copyBtn.textContent = 'Copied';
      } catch {
        copyBtn.textContent = 'Copy not available';
      }
      window.setTimeout(() => {
        copyBtn.textContent = 'Copy ticket code';
      }, 1800);
    },
  });

  targetNode.append(
    frame,
    el('p', { className: 'qr-hint', text: 'Turn your screen brightness up and hold it steady at the door.' }),
    el('details', { className: 'token-details' }, [
      el('summary', { text: 'Show ticket code' }),
      el('code', { className: 'ticket-token-code', text: ticketToken }),
      copyBtn,
    ]),
  );
}

/* ------------------------------- Booking pass ------------------------------ */

function detail(label, value, extraClass = '') {
  return el('div', {}, [
    el('dt', { text: label }),
    el('dd', { className: extraClass, text: String(value) }),
  ]);
}

function bookingCard(booking) {
  const amount = booking.amountCents ?? booking.totalCents ?? 0;
  const actions = [];
  const isPaid = booking.status === 'paid';
  const isCheckedIn = booking.status === 'checked_in';
  const title = booking.eventTitle || booking.event?.title || booking.title || 'Ticket booking';

  const refundBody = el('p', { className: 'muted small', text: 'Checking refund...' });
  const refundBox = el('div', { className: 'refund-box' }, [
    el('p', { className: 'refund-title', text: 'If you cancel now' }),
    refundBody,
  ]);
  const qrBox = el('div', { className: `qr-box${isCheckedIn ? ' is-used' : ''}` });

  async function loadQuote() {
    if (!isPaid) return;
    try {
      const quote = await getRefundQuote(booking.reference);
      const refundCents = Number(quote.refundCents) || 0;
      const kept = Math.max(0, Number(amount) - refundCents);
      const rate = Math.round((quote.rate || 0) * 100);
      clear(refundBody);
      refundBody.replaceWith(
        el('dl', {}, [
          el('div', { className: 'receipt-row' }, [
            el('dt', { text: `Refund (${rate}%)` }),
            el('dd', { text: formatCents(refundCents) }),
          ]),
          el('div', { className: 'receipt-row' }, [
            el('dt', { text: 'Not refunded' }),
            el('dd', { text: formatCents(kept) }),
          ]),
        ]),
      );
    } catch {
      refundBody.textContent = 'Refund amount unavailable right now.';
    }
  }

  async function loadQr() {
    if (!isPaid && !isCheckedIn) return;
    qrBox.append(el('p', { className: 'muted small', text: 'Loading ticket QR code...' }));
    try {
      const data = await getTicketToken(booking.reference);
      if (data?.ticketToken) {
        renderQrBlock(qrBox, data.ticketToken);
      } else {
        clear(qrBox);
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

  let holdNode = null;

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

    if (booking.holdExpiresAt) {
      const expiresMs = Date.parse(booking.holdExpiresAt);
      holdNode = el('p', { className: 'pass-hold', role: 'timer' });
      const tick = () => {
        const remaining = expiresMs - Date.now();
        if (remaining <= 0) {
          holdNode.textContent = 'Seat hold expired. Cancel this booking and book again.';
          holdNode.classList.add('is-expired');
          payBtn.disabled = true;
          return false;
        }
        holdNode.textContent = `Seats held for you \u00B7 ${formatClock(remaining)} left to pay`;
        return true;
      };
      if (Number.isFinite(expiresMs) && tick()) {
        const id = trackTimer(() => {
          if (!tick()) window.clearInterval(id);
        });
      }
    }
  }

  if (isPaid) {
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

  if (isCheckedIn) {
    void loadQr();
  }

  const hasQr = isPaid || isCheckedIn;

  return el('article', { className: `pass pass-${booking.status}` }, [
    el('div', { className: 'pass-head' }, [
      el('div', {}, [
        el('p', { className: 'pass-kicker', text: 'Booking' }),
        el('h3', { className: 'pass-title', text: title }),
        el('p', { className: 'pass-ref', text: booking.reference }),
      ]),
      statusBadge(booking.status),
    ]),
    el('dl', { className: 'pass-details' }, [
      detail('Tickets', booking.quantity),
      detail('Total', formatCents(amount)),
      detail('Booked', formatDate(booking.createdAt), 'small'),
      booking.checkedInAt
        ? detail('Checked in', formatDate(booking.checkedInAt), 'small')
        : detail('Tier', booking.tierName || booking.tierId, 'small'),
      booking.refundCents !== undefined && booking.refundCents !== null
        ? detail('Refund', formatCents(booking.refundCents))
        : null,
    ]),
    holdNode,
    hasQr ? el('div', { className: 'pass-tear', 'aria-hidden': 'true' }) : null,
    hasQr
      ? el('div', { className: 'pass-qr' }, [qrBox])
      : null,
    isPaid ? refundBox : null,
    actions.length > 0 ? el('div', { className: 'actions' }, actions) : el('div', { className: 'pass-spacer' }),
  ]);
}

/* ------------------------------ Waitlist offers ----------------------------- */

function offerCard(offer) {
  const expiresMs = Date.parse(offer.expiresAt);
  const countdown = el('span', { className: 'offer-timer', role: 'timer', text: '' });
  const acceptBtn = el('button', { type: 'button', className: 'button', text: 'Accept offer' });

  function tick() {
    const remaining = expiresMs - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) {
      countdown.textContent = 'Offer expired';
      countdown.classList.add('is-expired');
      acceptBtn.disabled = true;
      return false;
    }
    countdown.textContent = `Offer expires in ${formatClock(remaining)}`;
    return true;
  }
  if (tick()) {
    const id = trackTimer(() => {
      if (!tick()) window.clearInterval(id);
    });
  }

  acceptBtn.addEventListener('click', async () => {
    acceptBtn.disabled = true;
    acceptBtn.textContent = 'Accepting...';
    try {
      const result = await acceptOffer(offer.id);
      showMessage(`Offer accepted. Booking ${result.booking.reference} is pending payment.`, 'success');
      await loadAll();
    } catch (err) {
      showMessage(err?.error?.message || 'Could not accept offer.', 'error');
      acceptBtn.disabled = false;
      acceptBtn.textContent = 'Accept offer';
    }
  });

  return el('article', { className: 'offer-card' }, [
    el('div', { className: 'offer-top' }, [
      el('div', {}, [
        el('h3', { text: 'A seat just opened up' }),
        el('p', { className: 'event-meta small', text: `Event: ${offer.eventId}` }),
        el('p', { className: 'event-meta small', text: `Tier: ${offer.tierId}` }),
      ]),
      statusBadge(offer.status),
    ]),
    countdown,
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
      offersNode.append(
        emptyState({
          title: 'No waitlist offers right now',
          text: 'When a seat opens up for a sold-out tier you joined, your timed offer appears here.',
        }),
      );
      return;
    }
    offersCountNode.textContent = `${offers.length} active offer${offers.length === 1 ? '' : 's'}.`;
    for (const offer of offers) offersNode.append(offerCard(offer));
  } catch (err) {
    offersCountNode.textContent = 'Could not load offers.';
    renderErrorState(offersNode, err?.error?.message || 'Failed to load offers.');
  }
}

/* --------------------------------- Bookings -------------------------------- */

async function loadBookings() {
  if (!getToken()) {
    countNode.textContent = 'Sign in required.';
    clear(listNode);
    listNode.append(
      emptyState({
        title: 'Log in to see your tickets',
        text: 'Your bookings, QR codes and waitlist offers live here.',
        actions: [
          el('a', { className: 'button', href: '/login.html', text: 'Log in or sign up' }),
        ],
      }),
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
        emptyState({
          title: 'No bookings yet',
          text: 'Find something worth going to and your ticket will show up here.',
          actions: [el('a', { className: 'button', href: '/', text: 'Browse published events' })],
        }),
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
  clearTimers();
  await loadBookings();
  await loadOffers();
}

await loadAll();
