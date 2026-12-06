import { checkinTicket } from '../api.js';
import { getToken, getUser } from '../session.js';
import { renderNav } from '../ui.js';

const navNode = document.getElementById('site-nav');
const form = document.getElementById('checkin-form');
const codeInput = document.getElementById('ticket-code');
const eventIdInput = document.getElementById('checkin-event-id');
const submitBtn = document.getElementById('checkin-submit');
const resultNode = document.getElementById('checkin-result');

renderNav(navNode, { active: 'checkin' });

function showResult(text, type = 'info') {
  resultNode.className = `message ${type}`.trim();
  resultNode.textContent = text;
}

if (!getToken()) {
  showResult('Please log in with a staff account before checking in tickets.', 'error');
} else {
  const user = getUser();
  if (user && user.role !== 'staff') {
    showResult(`Signed in as "${user.role}". Only staff accounts can check in tickets.`, 'error');
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const code = String(codeInput.value || '').trim();
  const eventId = String(eventIdInput.value || '').trim();

  if (!code) {
    showResult('Enter or scan a ticket code first.', 'error');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Checking...';
  try {
    const res = await checkinTicket({
      code,
      ...(eventId ? { eventId } : {}),
    });
    showResult(
      `Admitted booking ${res.reference} (qty ${res.quantity}) at ${res.checkedInAt}.`,
      'success',
    );
    codeInput.value = '';
    codeInput.focus();
  } catch (err) {
    const firstUsed = err?.error?.details?.checkedInAt;
    const suffix = firstUsed ? ` (first used at ${firstUsed})` : '';
    showResult(`${err?.error?.message || 'Check-in rejected.'}${suffix}`, 'error');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Check in ticket';
  }
});