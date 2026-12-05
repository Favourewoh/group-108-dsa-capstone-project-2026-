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
  formatCents,
  formatDate,
  renderErrorState,
  renderLoadingState,
  renderNav,
} from '../ui.js';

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

function tierForm(eventItem) {
  const nameInput = el('input', {
    type: 'text',
    placeholder: 'Regular',
    required: true,
  });
  const priceInput = el('input', {
    type: 'number',
    min: '0',
    step: '1',
    placeholder: '500000',
    required: true,
  });
  const capInput = el('input', {
    type: 'number',
    min: '1',
    step: '1',
    placeholder: '100',
    required: true,
  });
  const submitBtn = el('button', {
    type: 'submit',
    className: 'button button-small',
    text: 'Add tier',
  });

  const form = el('form', { className: 'tier-add-form' }, [
    el('div', { className: 'field' }, [
      el('label', { text: 'Tier name' }),
      nameInput,
    ]),
    el('div', { className: 'field' }, [
      el('label', { text: 'Price (cents/kobo)' }),
      priceInput,
    ]),
    el('div', { className: 'field' }, [
      el('label', { text: 'Capacity' }),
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

function organizerEventCard(eventItem) {
  const tiers = eventItem.tiers || [];
  const isPublished = eventItem.status === 'published';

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

  const tierItems =
    tiers.length === 0
      ? [el('p', { className: 'muted small', text: 'No tiers yet. Add one below before publishing.' })]
      : tiers.map((t) =>
          el('li', {
            className: 'small',
            text: `${t.name} — ${formatCents(t.priceCents)} (capacity: ${t.capacity}, left: ${
              t.seatsLeft ?? t.seatsAvailable ?? t.capacity
            })`,
          }),
        );

  return el('article', { className: 'tier-card' }, [
    el('div', { className: 'tier-head' }, [
      el('div', {}, [
        el('h3', { text: eventItem.title }),
        el('p', {
          text: `${eventItem.venue || 'Venue TBA'} • ${eventItem.city || 'City TBA'} • ${formatDate(
            eventItem.date ?? eventItem.startsAt,
          )}`,
        }),
      ]),
      el('div', { className: 'badge-row' }, [
        el('span', {
          className: `badge ${isPublished ? 'available' : ''}`.trim(),
          text: eventItem.status,
        }),
        toggleBtn,
      ]),
    ]),
    el('ul', { className: 'tier-list' }, tierItems),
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
      el('div', { className: 'empty-state' }, [
        el('span', { text: 'Please ' }),
        el('a', { href: '/login.html', text: 'log in as an organizer' }),
        el('span', { text: ' to manage events.' }),
      ]),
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
        el('div', {
          className: 'empty-state',
          text: 'Create your first event using the form on the left.',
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