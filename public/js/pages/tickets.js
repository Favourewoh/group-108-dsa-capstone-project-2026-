import { cancelBooking, listMyBookings, pay } from '../api.js';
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

renderNav(navNode, { active: 'tickets' });

function showMessage(text, type = 'info') {
  messageNode.className = `message ${type}`.trim();
  messageNode.textContent = text;
}

function bookingCard(booking) {
  const amount = booking.amountCents ?? booking.totalCents ?? 0;
  const actions = [];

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
          await loadBookings();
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
          await loadBookings();
        } catch (err) {
          showMessage(err?.error?.message || 'Could not cancel booking.', 'error');
          cancelBtn.disabled = false;
          cancelBtn.textContent = 'Cancel booking';
        }
      },
    });

    actions.push(payBtn, cancelBtn);
  }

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
        className: `badge ${booking.status === 'paid' ? 'available' : 'soldout'}`,
        text: booking.status,
      }),
    ]),
    el('p', { className: 'price-line', text: `Total: ${formatCents(amount)}` }),
    el('p', { className: 'event-meta small', text: `Tier ID: ${booking.tierId}` }),
    actions.length > 0 ? el('div', { className: 'actions' }, actions) : null,
  ]);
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
      return;
    }

    countNode.textContent = `${bookings.length} booking${bookings.length === 1 ? '' : 's'}.`;
    for (const booking of bookings) {
      listNode.append(bookingCard(booking));
    }
  } catch (err) {
    countNode.textContent = 'Could not load bookings.';
    renderErrorState(listNode, err?.error?.message || 'Failed to load bookings.');
  }
}

await loadBookings();