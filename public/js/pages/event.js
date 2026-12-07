import { createBooking, getEvent, joinWaitlist, pay } from '../api.js';
import { getToken } from '../session.js';
import {
  badge,
  clear,
  coverIndex,
  el,
  formatCents,
  formatClock,
  formatDate,
  renderErrorState,
  renderLoadingState,
  renderNav,
  statusInfo,
} from '../ui.js';

const HOLD_MINUTES = 10;
const HOLD_MS = HOLD_MINUTES * 60 * 1000;
const URGENT_MS = 60 * 1000;
const LOW_SEATS = 10;

const navNode = document.getElementById('site-nav');
const heroNode = document.getElementById('event-hero');
const titleNode = document.getElementById('event-title');
const metaNode = document.getElementById('event-meta');
const tiersNode = document.getElementById('tiers-list');
const summaryNode = document.getElementById('booking-summary');
const countdownWrap = document.getElementById('countdown-wrap');
const countdownNode = document.getElementById('countdown');
const countdownProgress = document.getElementById('countdown-progress');
const countdownNoteNode = document.getElementById('countdown-note');
const form = document.getElementById('payment-form');
const cardInput = document.getElementById('card-number');
const payButton = document.getElementById('pay-button');
const messageNode = document.getElementById('message');
const postPayNode = document.getElementById('post-pay');

renderNav(navNode, { active: 'events' });

const params = new URLSearchParams(window.location.search);
const eventId = params.get('id');

let currentEvent = null;
let activeBooking = null;
let countdownTimer = null;
let processingPayment = false;

function showMessage(text, type = 'info') {
  messageNode.className = `message ${type}`.trim();
  messageNode.textContent = text;
}

function clearMessage() {
  messageNode.className = 'message';
  messageNode.textContent = '';
}

function tierSeatsLeft(tier) {
  if (typeof tier.seatsLeft === 'number') return tier.seatsLeft;
  if (typeof tier.seatsAvailable === 'number') return tier.seatsAvailable;
  if (typeof tier.capacity === 'number' && typeof tier.sold === 'number') {
    return tier.capacity - tier.sold;
  }
  return 0;
}

function maxQuantity(tier) {
  return Math.max(0, Math.min(10, Number(tierSeatsLeft(tier)) || 0));
}

function bookingAmount(booking) {
  return booking?.amountCents ?? booking?.totalCents ?? 0;
}

/* ---------------------------- Checkout summary ---------------------------- */

function receiptRow(label, value) {
  return el('div', { className: 'receipt-row' }, [
    el('dt', { text: label }),
    el('dd', { text: String(value) }),
  ]);
}

function renderSummary() {
  clear(summaryNode);

  if (!activeBooking) {
    summaryNode.className = 'booking-summary muted';
    summaryNode.textContent = 'Select a tier to reserve seats. Your hold starts as soon as you book.';
    return;
  }

  summaryNode.className = 'booking-summary has-booking';
  const tier = (currentEvent?.tiers || []).find((item) => item.id === activeBooking.tierId);
  const tierName = tier ? tier.name : 'Selected tier';
  const info = statusInfo(activeBooking.status);

  summaryNode.append(
    el('div', { className: 'summary-top' }, [
      el('p', { className: 'summary-title', text: currentEvent?.title || 'Event' }),
      badge(info.label, info.tone),
    ]),
    el('dl', { className: 'receipt' }, [
      receiptRow('Tier', tierName),
      receiptRow('Tickets', activeBooking.quantity),
      receiptRow('Reference', activeBooking.reference),
      el('div', { className: 'receipt-total' }, [
        el('dt', { text: 'Total' }),
        el('dd', { text: formatCents(bookingAmount(activeBooking)) }),
      ]),
    ]),
  );
}

/* -------------------------------- Countdown -------------------------------- */

function stopCountdown() {
  if (countdownTimer) {
    window.clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

function setCountdownState(state) {
  countdownWrap.dataset.state = state;
}

function payLabel() {
  if (activeBooking && activeBooking.status === 'pending') {
    return `Pay ${formatCents(bookingAmount(activeBooking))}`;
  }
  return 'Pay now';
}

function syncPaymentState() {
  const hasPayableBooking = Boolean(activeBooking && activeBooking.status === 'pending');
  payButton.disabled = processingPayment || !hasPayableBooking;
  if (!processingPayment) {
    payButton.textContent = payLabel();
  }
}

function updateCountdown() {
  if (!activeBooking || !activeBooking.holdExpiresAt) {
    countdownNode.textContent = formatClock(HOLD_MS);
    countdownNode.classList.remove('expired');
    countdownProgress.max = HOLD_MS / 1000;
    countdownProgress.value = HOLD_MS / 1000;
    countdownNoteNode.textContent = 'Start a booking to begin the countdown.';
    setCountdownState('idle');
    syncPaymentState();
    return;
  }

  if (activeBooking.status === 'paid') {
    countdownNode.textContent = 'Confirmed';
    countdownNode.classList.remove('expired');
    countdownNoteNode.textContent = 'Payment received. Your booking is confirmed.';
    setCountdownState('paid');
    syncPaymentState();
    return;
  }

  const remaining = Date.parse(activeBooking.holdExpiresAt) - Date.now();
  countdownNode.textContent = formatClock(remaining);
  countdownProgress.max = HOLD_MS / 1000;
  countdownProgress.value = Math.max(0, Math.min(HOLD_MS, remaining)) / 1000;

  if (remaining <= 0) {
    countdownNode.classList.add('expired');
    countdownNoteNode.textContent = 'This seat hold has expired. Start a new booking.';
    setCountdownState('expired');
    if (activeBooking.status === 'pending') {
      activeBooking.status = 'cancelled';
      renderSummary();
      showMessage('Your seat hold expired. Choose a tier and book again.', 'error');
    }
    stopCountdown();
    syncPaymentState();
    return;
  }

  countdownNode.classList.remove('expired');
  countdownNoteNode.textContent = `Seats are held for ${HOLD_MINUTES} minutes. Complete payment before the timer ends.`;
  setCountdownState(remaining <= URGENT_MS ? 'urgent' : 'active');
  syncPaymentState();
}

function startCountdown() {
  stopCountdown();
  updateCountdown();
  countdownTimer = window.setInterval(updateCountdown, 1000);
}

/* --------------------------------- Tiers ---------------------------------- */

function availabilityBadge(seatsLeft, soldOut) {
  if (soldOut) return badge('Sold out', 'danger');
  if (seatsLeft <= LOW_SEATS) return badge(`Only ${seatsLeft} left`, 'warn');
  return badge(`${seatsLeft} seats left`, 'success');
}

function capacityMeter(tier, seatsLeft) {
  const capacity = Number(tier.capacity);
  if (!Number.isFinite(capacity) || capacity <= 0) return null;
  const sold = Math.max(0, Math.min(capacity, capacity - Number(seatsLeft)));
  let meterClass = 'meter';
  if (seatsLeft <= 0) meterClass += ' is-full';
  else if (seatsLeft <= LOW_SEATS || seatsLeft / capacity <= 0.1) meterClass += ' is-low';

  return el('div', { className: 'tier-capacity' }, [
    el('progress', {
      className: meterClass,
      max: String(capacity),
      value: String(sold),
      'aria-label': `${tier.name}: ${sold} of ${capacity} tickets sold`,
    }),
    el('p', { className: 'small', text: `${sold} of ${capacity} sold` }),
  ]);
}

function tierCard(tier) {
  const seatsLeft = Number(tierSeatsLeft(tier)) || 0;
  const soldOut = seatsLeft <= 0;
  const limit = maxQuantity(tier);
  const quantityId = `quantity-${tier.id}`;
  const isHeld = Boolean(
    activeBooking && activeBooking.tierId === tier.id && activeBooking.status === 'pending',
  );

  const subtotal = el('strong', { text: formatCents(soldOut ? 0 : tier.priceCents) });

  const qtyInput = el('input', {
    id: quantityId,
    name: quantityId,
    type: 'number',
    inputmode: 'numeric',
    min: soldOut ? '0' : '1',
    max: String(limit),
    step: '1',
    value: soldOut ? '0' : '1',
    className: 'stepper-input',
    disabled: soldOut,
  });

  function clampQuantity() {
    const parsed = Math.floor(Number(qtyInput.value));
    if (!Number.isFinite(parsed)) return 1;
    return Math.min(limit, Math.max(1, parsed));
  }

  const minus = el('button', {
    type: 'button',
    className: 'stepper-btn',
    'aria-label': `Decrease quantity for ${tier.name}`,
    text: '\u2212',
    disabled: soldOut,
  });
  const plus = el('button', {
    type: 'button',
    className: 'stepper-btn',
    'aria-label': `Increase quantity for ${tier.name}`,
    text: '+',
    disabled: soldOut,
  });

  function syncQuantity() {
    if (soldOut) return;
    const quantity = clampQuantity();
    qtyInput.value = String(quantity);
    minus.disabled = quantity <= 1;
    plus.disabled = quantity >= limit;
    subtotal.textContent = formatCents(Number(tier.priceCents) * quantity);
  }

  minus.addEventListener('click', () => {
    qtyInput.value = String(clampQuantity() - 1);
    syncQuantity();
  });
  plus.addEventListener('click', () => {
    qtyInput.value = String(clampQuantity() + 1);
    syncQuantity();
  });
  qtyInput.addEventListener('change', syncQuantity);
  qtyInput.addEventListener('input', () => {
    const typed = Math.floor(Number(qtyInput.value));
    if (Number.isFinite(typed) && typed >= 1 && typed <= limit) {
      subtotal.textContent = formatCents(Number(tier.priceCents) * typed);
    }
  });
  syncQuantity();

  const button = el(
    'button',
    {
      type: 'button',
      className: 'button',
      disabled: soldOut,
      onClick: async () => {
        clearMessage();
        if (!getToken()) {
          showMessage('Please log in before booking tickets.', 'error');
          return;
        }
        const quantity = Number(qtyInput.value);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > limit) {
          showMessage(`Choose a quantity between 1 and ${limit || 0}.`, 'error');
          return;
        }
        button.disabled = true;
        button.textContent = 'Booking...';
        try {
          const booking = await createBooking({ tierId: tier.id, quantity });
          activeBooking = {
            ...booking,
            holdExpiresAt:
              booking.holdExpiresAt ||
              new Date(Date.now() + HOLD_MS).toISOString(),
          };
          cardInput.value = '';
          clear(postPayNode);
          renderSummary();
          startCountdown();
          showMessage(
            `Booking ${booking.reference} created. Complete payment to confirm.`,
            'info',
          );
          await loadEvent();
        } catch (err) {
          showMessage(err?.error?.message || 'Could not create booking.', 'error');
        } finally {
          if (currentEvent) {
            renderTiers(currentEvent.tiers || []);
          }
        }
      },
    },
    [soldOut ? 'Sold out' : 'Book tickets'],
  );

  const waitBtn = soldOut
    ? el('button', {
        type: 'button',
        className: 'button button-secondary',
        text: 'Join waitlist',
        onClick: async () => {
          clearMessage();
          if (!getToken()) {
            showMessage('Please log in before joining the waitlist.', 'error');
            return;
          }
          waitBtn.disabled = true;
          waitBtn.textContent = 'Joining...';
          try {
            await joinWaitlist(tier.id);
            waitBtn.textContent = 'On the waitlist';
            showMessage(
              `You joined the waitlist for ${tier.name}. We will offer a seat if one opens up.`,
              'success',
            );
          } catch (err) {
            showMessage(err?.error?.message || 'Could not join waitlist.', 'error');
            waitBtn.disabled = false;
            waitBtn.textContent = 'Join waitlist';
          }
        },
      })
    : null;

  const badges = [availabilityBadge(seatsLeft, soldOut)];
  if (isHeld) badges.unshift(badge('Your hold', 'accent'));

  return el('article', { className: `tier-card${soldOut ? ' soldout' : ''}${isHeld ? ' is-held' : ''}` }, [
    el('div', { className: 'tier-head' }, [
      el('div', {}, [
        el('h3', { text: tier.name }),
        el('p', { className: 'tier-price' }, [
          formatCents(tier.priceCents),
          el('small', { text: ' per ticket' }),
        ]),
      ]),
      el('div', { className: 'badge-row' }, badges),
    ]),
    capacityMeter(tier, seatsLeft),
    el('p', {
      className: 'tier-note',
      text: soldOut
        ? 'This tier is sold out. Join the waitlist to get a timed offer if a seat opens.'
        : `You can book up to ${limit} ticket${limit === 1 ? '' : 's'} at a time.`,
    }),
    el('div', { className: 'tier-controls' }, [
      soldOut
        ? null
        : el('div', { className: 'qty-field' }, [
            el('label', { for: quantityId, text: 'Quantity' }),
            el('div', { className: 'stepper' }, [minus, qtyInput, plus]),
          ]),
      soldOut ? null : el('div', { className: 'tier-subtotal' }, [el('span', { text: 'Subtotal' }), subtotal]),
      soldOut ? waitBtn : button,
    ]),
  ]);
}

function renderTiers(tiers) {
  clear(tiersNode);
  if (!tiers.length) {
    tiersNode.append(
      el('div', {
        className: 'empty-state',
        text: 'No ticket tiers are available for this event yet.',
      }),
    );
    return;
  }
  for (const tier of tiers) {
    tiersNode.append(tierCard(tier));
  }
}

/* ------------------------------ Event loading ------------------------------ */

function renderMeta(event) {
  clear(metaNode);
  metaNode.classList.remove('meta-text');
  const chips = [
    formatDate(event.date ?? event.startsAt),
    event.venue || 'Venue TBA',
    event.city || 'City TBA',
  ];
  for (const text of chips) {
    metaNode.append(el('span', { className: 'meta-chip', text }));
  }
}

async function loadEvent() {
  if (!eventId) {
    titleNode.textContent = 'Event not found';
    metaNode.textContent = 'Missing event id.';
    renderErrorState(tiersNode, 'Use a link from the events page.');
    return;
  }

  if (!currentEvent) {
    renderLoadingState(tiersNode, 'Loading ticket tiers...');
  }

  try {
    const event = await getEvent(eventId);
    currentEvent = event;
    titleNode.textContent = event.title;
    document.title = `${event.title} — Event Ticketing`;
    heroNode.classList.add(`cover-${coverIndex(event.id ?? eventId)}`);
    renderMeta(event);
    renderTiers(event.tiers || []);
    if (activeBooking) {
      renderSummary();
    }
  } catch (err) {
    titleNode.textContent = 'Event not found';
    metaNode.textContent = 'This event could not be loaded.';
    renderErrorState(tiersNode, err?.error?.message || 'Event not found.');
  }
}

/* --------------------------------- Payment --------------------------------- */

cardInput.addEventListener('input', () => {
  const digits = cardInput.value.replace(/\D/g, '').slice(0, 19);
  cardInput.value = digits.replace(/(.{4})/g, '$1 ').trim();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearMessage();

  if (!activeBooking || activeBooking.status !== 'pending') {
    showMessage('Create a booking before paying.', 'error');
    syncPaymentState();
    return;
  }

  const digits = String(cardInput.value || '').replace(/\D/g, '');
  if (digits.length < 12) {
    showMessage('Enter a valid 12+ digit mock card number.', 'error');
    cardInput.focus();
    return;
  }

  if (activeBooking.holdExpiresAt) {
    const remaining = Date.parse(activeBooking.holdExpiresAt) - Date.now();
    if (remaining <= 0) {
      updateCountdown();
      return;
    }
  }

  processingPayment = true;
  payButton.disabled = true;
  payButton.textContent = 'Processing...';
  try {
    const paid = await pay({
      reference: activeBooking.reference,
      cardNumber: cardInput.value,
    });
    activeBooking = {
      ...activeBooking,
      ...paid,
    };
    renderSummary();
    stopCountdown();
    updateCountdown();
    showMessage(`Payment successful. Booking ${paid.reference} is paid.`, 'success');
    clear(postPayNode);
    postPayNode.append(
      el('a', {
        className: 'button button-block',
        href: '/tickets.html',
        text: 'View my ticket & QR code',
      }),
    );
  } catch (err) {
    showMessage(err?.error?.message || 'Payment failed.', 'error');
    if (err?.error?.code === 'PAYMENT_DECLINED') {
      cardInput.focus();
    }
    if (err?.error?.code === 'INVALID_STATE' || err?.error?.code === 'INVALID_TRANSITION') {
      renderSummary();
      updateCountdown();
    }
  } finally {
    processingPayment = false;
    syncPaymentState();
  }
});

renderSummary();
updateCountdown();
await loadEvent();
