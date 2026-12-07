import { checkinTicket } from '../api.js';
import { getToken, getUser } from '../session.js';
import { clear, el, formatDate, renderNav } from '../ui.js';

const navNode = document.getElementById('site-nav');
const form = document.getElementById('checkin-form');
const codeInput = document.getElementById('ticket-code');
const eventIdInput = document.getElementById('checkin-event-id');
const submitBtn = document.getElementById('checkin-submit');
const resultNode = document.getElementById('checkin-result');
const statAdmitted = document.getElementById('stat-admitted');
const statDuplicate = document.getElementById('stat-duplicate');
const statRejected = document.getElementById('stat-rejected');

renderNav(navNode, { active: 'checkin' });

const counts = { admitted: 0, duplicate: 0, rejected: 0 };

const GLYPHS = {
  admitted: '\u2713',
  duplicate: '!',
  rejected: '\u2715',
  notice: 'i',
};

function updateStats() {
  statAdmitted.textContent = String(counts.admitted);
  statDuplicate.textContent = String(counts.duplicate);
  statRejected.textContent = String(counts.rejected);
}

function buzz(kind) {
  try {
    if (navigator.vibrate) {
      navigator.vibrate(kind === 'admitted' ? 60 : [120, 60, 120]);
    }
  } catch {
    // Vibration is optional.
  }
}

/**
 * kind: admitted | duplicate | rejected | notice
 * Renders a full-width banner into #checkin-result.
 */
function showResult(kind, title, { line = '', sub = '' } = {}) {
  resultNode.className = `scan-result is-${kind}`;
  clear(resultNode);
  resultNode.append(
    el('span', { className: 'scan-icon', 'aria-hidden': 'true', text: GLYPHS[kind] || 'i' }),
    el('div', {}, [
      el('p', { className: 'scan-title', text: title }),
      line ? el('p', { className: 'scan-line', text: line }) : null,
      sub ? el('p', { className: 'scan-sub', text: sub }) : null,
    ]),
  );
}

if (!getToken()) {
  showResult('notice', 'Staff login required', {
    line: 'Please log in with a staff account before checking in tickets.',
  });
} else {
  const user = getUser();
  if (user && user.role !== 'staff') {
    showResult('notice', 'Staff accounts only', {
      line: `Signed in as "${user.role}". Only staff accounts can check in tickets.`,
    });
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const code = String(codeInput.value || '').trim();
  const eventId = String(eventIdInput.value || '').trim();

  if (!code) {
    showResult('notice', 'No code entered', { line: 'Enter or scan a ticket code first.' });
    codeInput.focus();
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Checking...';
  try {
    const res = await checkinTicket({
      code,
      ...(eventId ? { eventId } : {}),
    });
    const quantity = Number(res.quantity) || 1;
    counts.admitted += 1;
    showResult('admitted', 'Admitted', {
      line: `Admit ${quantity} ${quantity === 1 ? 'guest' : 'guests'}`,
      sub: `Booking ${res.reference} \u00B7 checked in ${formatDate(res.checkedInAt)}`,
    });
    buzz('admitted');
    codeInput.value = '';
    codeInput.focus();
  } catch (err) {
    const errorCode = String(err?.error?.code || '');
    const firstUsed = err?.error?.details?.checkedInAt;
    const message = err?.error?.message || 'Check-in rejected.';
    const isDuplicate = Boolean(firstUsed) || /already|duplicate/i.test(errorCode);

    if (errorCode === 'NETWORK_ERROR') {
      showResult('notice', 'Connection problem', {
        line: message,
        sub: 'This ticket was not checked in. Try again.',
      });
      buzz('rejected');
    } else if (isDuplicate) {
      counts.duplicate += 1;
      showResult('duplicate', 'Already checked in', {
        line: message,
        sub: firstUsed ? `First used ${formatDate(firstUsed)}` : '',
      });
      buzz('duplicate');
    } else {
      counts.rejected += 1;
      showResult('rejected', 'Rejected', { line: message });
      buzz('rejected');
    }
    // Select the text so the next scan simply replaces it.
    codeInput.focus();
    codeInput.select();
  } finally {
    updateStats();
    submitBtn.disabled = false;
    submitBtn.textContent = 'Check in ticket';
  }
});

updateStats();
if (getToken()) {
  codeInput.focus();
}
