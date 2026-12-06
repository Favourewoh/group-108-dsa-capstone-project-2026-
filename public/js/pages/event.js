import { createBooking, getEvent, joinWaitlist, pay } from '../api.js';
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

const HOLD_MINUTES = 10;

const navNode = document.getElementById('site-nav');
const titleNode = document.getElementById('event-title');
const metaNode = document.getElementById('event-meta');
const tiersNode = document.getElementById('tiers-list');
const summaryNode = document.getElementById('booking-summary');
const countdownNode = document.getElementById('countdown');
const countdownNoteNode = document.getElementById('countdown-note');
const form = document.getElementById('payment-form');
const cardInput = document.getElementById('card-number');
const payButton = document.getElementById('pay-button');
const messageNode = document.getElementById('message');

renderNav(navNode, { active: 'events' });

const params = new URLSearchParams(window.location.search);
const eventId = params.get('id');

let currentEvent = null;
let activeBooking = null;
let countdownTimer = null;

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

function renderSummary() {
  clear(summaryNode);
  summaryNode.className = 'booking-summary';

  if (!activeBooking) {
    summaryNode.classList.add('muted');
    summaryNode.textContent = 'Select a tier to start.';
    return;
  }

  const tier = (currentEvent?.tiers || []).find((item) => item.id === activeBooking.tierId);
  const tierName = tier ? tier.name : 'Selected tier';
  const amount = activeBooking.amountCents ?? activeBooking.totalCents ?? 0;

  summaryNode.append(
    el('p', { className: 'summary-title', text: currentEvent?.title || 'Event' }),
    el('p', { text: `Tier: ${tierName}` }),
    el('p', { text: `Quantity: ${activeBooking.quantity}` }),
    el('p', { text: `Total: ${formatCents(amount)}` }),
    el('p', { text: `Reference: ${activeBooking.reference}` }),
    el('p', { text: `Status: ${activeBooking.status}` }),
  );
}

function stopCountdown() {
  if (countdownTimer) {
    window.clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

function formatRemaining(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function syncPaymentState() {
  const hasPayableBooking = Boolean(activeBooking && activeBooking.status === 'pending');
  payButton.disabled = !hasPayableBooking;
}

function updateCountdown() {
  if (!activeBooking || !activeBooking.holdExpiresAt) {
    countdownNode.textContent = '10:00';
    countdownNode.classList.remove('expired');
    countdownNoteNode.textContent = 'Start a booking to begin the countdown.';
    syncPaymentState();
    return;
  }

  const remaining = Date.parse(activeBooking.holdExpiresAt) - Date.now();
  countdownNode.textContent = formatRemaining(remaining);

  if (remaining <= 0) {
    countdownNode.classList.add('expired');
    countdownNoteNode.textContent = 'This seat hold has expired. Start a new booking.';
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
  syncPaymentState();
}

function startCountdown() {
  stopCountdown();
  updateCountdown();
  countdownTimer = window.setInterval(updateCountdown, 1000);
}

function quantityOptions(tier) {
  const max = maxQuantity(tier);
  const options = [];
  for (let value = 1; value <= max; value += 1) {
    options.push(el('option', { value: String(value), text: String(value) }));
  }
  return options;
}

function tierCard(tier) {
  const seatsLeft = tierSeatsLeft(tier);
  const soldOut = Number(seatsLeft) <= 0;
  const limit = maxQuantity(tier);
  const quantityId = `quantity-${tier.id}`;

  const select = el(
    'select',
    {
      id: quantityId,
      name: quantityId,
      disabled: soldOut,
    },
    soldOut ? [el('option', { value: '0', text: '0' })] : quantityOptions(tier),
  );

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
        const quantity = Number(select.value);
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
              new Date(Date.now() + HOLD_MINUTES * 60 * 1000).toISOString(),
          };
          cardInput.value = '';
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

    const waitBtn = soldOut ? el('button', {
    type: 'button',
    className: 'button button-secondary',
    text: 'Join waitlist',
    onClick: async () => {
      clearMessage();
      if (!getToken()) { showMessage('Please log in before joining the waitlist.', 'error'); return; }
      waitBtn.disabled = true; waitBtn.textContent = 'Joining...';
      try {
        await joinWaitlist(tier.id);
        showMessage(`You joined the waitlist for ${tier.name}. We will offer a seat if one opens up.`, 'success');
      } catch (err) {
        showMessage(err?.error?.message || 'Could not join waitlist.', 'error');
        waitBtn.disabled = false; waitBtn.textContent = 'Join waitlist';
      }
    },
  }) : null;

  return el('article', { className: `tier-card${soldOut ? ' soldout' : ''}` }, [
    el('div', { className: 'tier-head' }, [
      el('div', {}, [
        el('h3', { text: tier.name }),
        el('p', { text: `${formatCents(tier.priceCents)} per ticket` }),
      ]),
      el('div', { className: 'badge-row' }, [
        el('span', {
          className: `badge ${soldOut ? 'soldout' : 'available'}`,
          text: soldOut ? 'Sold out' : `${seatsLeft} seats left`,
        }),
      ]),
    ]),
    el('p', {
      className: 'muted',
      text: soldOut
        ? 'This tier is sold out. Join the waitlist to get a timed offer if a seat opens.'
        : `You can book up to ${limit} ticket${limit === 1 ? '' : 's'} at a time.`,
    }),
    el('div', { className: 'tier-controls' }, [
      el('div', { className: 'field' }, [
        el('label', { for: quantityId, text: `Quantity for ${tier.name}` }),
        select,
      ]),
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
    metaNode.textContent = `${event.venue || 'Venue TBA'} • ${event.city || 'City TBA'} • ${formatDate(
      event.date ?? event.startsAt,
    )}`;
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
    countdownNode.classList.remove('expired');
    countdownNoteNode.textContent = 'Payment received. Your booking is confirmed.';
    showMessage(`Payment successful. Booking ${paid.reference} is paid.`, 'success');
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
    payButton.textContent = 'Pay now';
    syncPaymentState();
  }
});

renderSummary();
updateCountdown();
await loadEvent();