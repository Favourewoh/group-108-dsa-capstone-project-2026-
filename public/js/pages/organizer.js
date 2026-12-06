import {
  addTier,
  createEvent,
  listMyEvents,
  publishEvent,
  unpublishEvent,
} from '../api.js';
import { getToken, getUser } from '../session.js';
import {
  clear,
  el,
  emptyState,
  formatCents,
  formatDate,
  renderErrorState,
  renderLoadingState,
  renderNav,
  statusBadge,
} from '../ui.js';

const LOW_SEATS = 10;

const navNode = document.getElementById('site-nav');
const createEventForm = document.getElementById('create-event-form');
const createEventSubmit = document.getElementById('create-event-submit');
const eventsListNode = document.getElementById('my-events-list');
const summaryNode = document.getElementById('my-events-summary');
const messageNode = document.getElementById('org-message');

renderNav(navNode, { active: 'organizer' });

function showMessage(text, type = 'info') {
  messageNode.className = `message ${type}`.trim();
  messageNode.textContent = text;
}

function tierLeft(tier) {
  const left = tier.seatsLeft ?? tier.seatsAvailable ?? tier.capacity;
  return Math.max(0, Number(left) || 0);
}

function tierSold(tier) {
  const capacity = Number(tier.capacity) || 0;
  return Math.max(0, Math.min(capacity, capacity - tierLeft(tier)));
}

function meterFor(sold, capacity, label) {
  let meterClass = 'meter';
  const left = capacity - sold;
  if (capacity > 0 && left <= 0) meterClass += ' is-full';
  else if (capacity > 0 && (left <= LOW_SEATS || left / capacity <= 0.1)) meterClass += ' is-low';
  return el('progress', {
    className: meterClass,
    max: String(Math.max(1, capacity)),
    value: String(sold),
    'aria-label': label,
  });
}

function tierForm(eventItem) {
  const idBase = `tier-${eventItem.id}`;

  const nameInput = el('input', {
    id: `${idBase}-name`,
    type: 'text',
    placeholder: 'Regular',
    required: true,
  });
  const priceInput = el('input', {
    id: `${idBase}-price`,
    type: 'number',
    min: '0',
    step: '1',
    placeholder: '500000',
    required: true,
  });
  const capInput = el('input', {
    id: `${idBase}-cap`,
    type: 'number',
    min: '1',
    step: '1',
    placeholder: '100',
    required: true,
  });
  const priceHint = el('p', { className: 'field-hint', text: 'Enter kobo, e.g. 500000 = \u20A65,000' });
  const submitBtn = el('button', {
    type: 'submit',
    className: 'button button-small',
    text: 'Add tier',
  });

  priceInput.addEventListener('input', () => {
    const value = Number(priceInput.value);
    if (priceInput.value !== '' && Number.isInteger(value) && value >= 0) {
      clear(priceHint);
      priceHint.append('= ', el('strong', { text: formatCents(value) }));
    } else {
      priceHint.textContent = 'Enter kobo, e.g. 500000 = \u20A65,000';
    }
  });

  const form = el('form', { className: 'tier-add-form' }, [
    el('div', { className: 'field' }, [
      el('label', { for: `${idBase}-name`, text: 'Tier name' }),
      nameInput,
    ]),
    el('div', { className: 'field' }, [
      el('label', { for: `${idBase}-price`, text: 'Price (kobo)' }),
      priceInput,
      priceHint,
    ]),
    el('div', { className: 'field' }, [
      el('label', { for: `${idBase}-cap`, text: 'Capacity' }),
      capInput,
    ]),
    el('div', { className: 'actions' }, [submitBtn]),
  ]);

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const name = String(nameInput.value || '').trim();
    const priceCents = Number(priceInput.value);
    const capacity = Number(capInput.value);

    submitBtn.disabled = true;
    submitBtn.textContent = 'Adding...';
    try {
      await addTier(eventItem.id, { name, priceCents, capacity });
      showMessage(`Added tier "${name}" to "${eventItem.title}".`, 'success');
      await loadMyEvents();
    } catch (err) {
      showMessage(err?.error?.message || 'Could not add ticket tier.', 'error');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Add tier';
    }
  });

  return form;
}

function statBlock(label, value) {
  return el('div', { className: 'stat' }, [
    el('span', { text: label }),
    el('strong', { text: String(value) }),
  ]);
}

function tierRow(tier) {
  const capacity = Number(tier.capacity) || 0;
  const sold = tierSold(tier);
  const left = tierLeft(tier);
  return el('li', { className: 'tier-row' }, [
    el('div', { className: 'tier-row-top' }, [
      el('strong', { text: tier.name }),
      el('span', { text: formatCents(tier.priceCents) }),
    ]),
    meterFor(sold, capacity, `${tier.name}: ${sold} of ${capacity} sold`),
    el('p', { className: 'small', text: `${sold} of ${capacity} sold \u00B7 ${left} left` }),
  ]);
}

function organizerEventCard(eventItem) {
  const tiers = eventItem.tiers || [];
  const isPublished = eventItem.status === 'published';

  const totalCapacity = tiers.reduce((sum, t) => sum + (Number(t.capacity) || 0), 0);
  const totalSold = tiers.reduce((sum, t) => sum + tierSold(t), 0);

  const toggleBtn = el('button', {
    type: 'button',
    className: `button button-small ${isPublished ? 'button-secondary' : ''}`.trim(),
    text: isPublished ? 'Unpublish' : 'Publish',
    onClick: async () => {
      toggleBtn.disabled = true;
      toggleBtn.textContent = isPublished ? 'Unpublishing...' : 'Publishing...';
      try {
        if (isPublished) {
          await unpublishEvent(eventItem.id);
          showMessage(`Event "${eventItem.title}" moved back to draft.`, 'info');
        } else {
          await publishEvent(eventItem.id);
          showMessage(`Event "${eventItem.title}" is now published.`, 'success');
        }
        await loadMyEvents();
      } catch (err) {
        showMessage(err?.error?.message || 'Could not change publish status.', 'error');
        toggleBtn.disabled = false;
        toggleBtn.textContent = isPublished ? 'Unpublish' : 'Publish';
      }
    },
  });

  const tierSection =
    tiers.length === 0
      ? el('p', { className: 'muted small', text: 'No tiers yet. Add one below before publishing.' })
      : el('ul', { className: 'tier-list' }, tiers.map(tierRow));

  return el('article', { className: 'org-event' }, [
    el('div', { className: 'org-event-head' }, [
      el('div', {}, [
        el('h3', { text: eventItem.title }),
        el('p', {
          className: 'event-meta',
          text: `${eventItem.venue || 'Venue TBA'} \u00B7 ${eventItem.city || 'City TBA'} \u00B7 ${formatDate(
            eventItem.date ?? eventItem.startsAt,
          )}`,
        }),
      ]),
      el('div', { className: 'org-event-actions' }, [statusBadge(eventItem.status), toggleBtn]),
    ]),
    el('div', { className: 'stat-row' }, [
      statBlock('Tiers', tiers.length),
      statBlock('Capacity', totalCapacity),
      statBlock('Sold', totalCapacity > 0 ? `${totalSold} (${Math.round((totalSold / totalCapacity) * 100)}%)` : '0'),
    ]),
    tierSection,
    tierForm(eventItem),
  ]);
}

async function loadMyEvents() {
  const token = getToken();
  const user = getUser();

  if (!token) {
    summaryNode.textContent = 'Sign in required.';
    clear(eventsListNode);
    eventsListNode.append(
      emptyState({
        title: 'Log in as an organizer',
        text: 'Please log in as an organizer to manage events.',
        actions: [el('a', { className: 'button', href: '/login.html', text: 'Log in or sign up' })],
      }),
    );
    return;
  }

  if (user && user.role !== 'organizer') {
    summaryNode.textContent = `Signed in as ${user.role}.`;
    renderErrorState(
      eventsListNode,
      'Only organizer accounts can create and publish events. Sign up or log in with an organizer account.',
    );
    return;
  }

  summaryNode.textContent = 'Loading your events...';
  renderLoadingState(eventsListNode, 'Loading your events...');

  try {
    const data = await listMyEvents();
    const list = Array.isArray(data) ? data : data.events || [];
    clear(eventsListNode);

    if (list.length === 0) {
      summaryNode.textContent = '0 events created yet.';
      eventsListNode.append(
        emptyState({
          title: 'No events yet',
          text: 'Create your first event using the form to get started.',
        }),
      );
      return;
    }

    summaryNode.textContent = `${list.length} event${list.length === 1 ? '' : 's'}.`;
    for (const item of list) {
      eventsListNode.append(organizerEventCard(item));
    }
  } catch (err) {
    summaryNode.textContent = 'Could not load events.';
    renderErrorState(eventsListNode, err?.error?.message || 'Failed to load organizer events.');
  }
}

createEventForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(createEventForm);
  const title = String(data.get('title') || '').trim();
  const city = String(data.get('city') || '').trim();
  const venue = String(data.get('venue') || '').trim();
  const rawStartsAt = String(data.get('startsAt') || '').trim();

  const parsedMs = Date.parse(rawStartsAt);
  if (!Number.isFinite(parsedMs)) {
    showMessage('Enter a valid event date and time.', 'error');
    return;
  }
  const startsAt = new Date(parsedMs).toISOString();

  createEventSubmit.disabled = true;
  createEventSubmit.textContent = 'Creating...';
  showMessage('Creating event...', 'info');

  try {
    const created = await createEvent({ title, city, venue, startsAt });
    createEventForm.reset();
    showMessage(`Draft event "${created.title}" created. Add a ticket tier to publish.`, 'success');
    await loadMyEvents();
  } catch (err) {
    showMessage(err?.error?.message || 'Could not create event.', 'error');
  } finally {
    createEventSubmit.disabled = false;
    createEventSubmit.textContent = 'Create event';
  }
});

await loadMyEvents();
