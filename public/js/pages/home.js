import { listEvents } from '../api.js';
import { clear, el, formatCents, formatDate, renderErrorState, renderLoadingState, renderNav } from '../ui.js';

const navNode = document.getElementById('site-nav');
const form = document.getElementById('filters-form');
const resetButton = document.getElementById('reset-filters');
const citySelect = document.getElementById('city');
const listNode = document.getElementById('events-list');
const summaryNode = document.getElementById('results-summary');

renderNav(navNode, { active: 'events' });

function readCriteria() {
  const data = new FormData(form);
  return {
    q: String(data.get('q') || '').trim(),
    city: String(data.get('city') || '').trim(),
    maxPriceCents: String(data.get('maxPriceCents') || '').trim(),
    sort: String(data.get('sort') || 'date'),
  };
}

function eventCard(event) {
  const soldOut = Number(event.seatsLeft) <= 0;
  const minPrice =
    event.minPriceCents === null || event.minPriceCents === undefined
      ? 'No tickets yet'
      : `From ${formatCents(event.minPriceCents)}`;

  return el('article', { className: 'event-card' }, [
    el('div', { className: 'badge-row' }, [
      el('span', {
        className: `badge ${soldOut ? 'soldout' : 'available'}`,
        text: soldOut ? 'Sold out' : `${event.seatsLeft} seats left`,
      }),
      el('span', { className: 'badge', text: event.city || 'City TBA' }),
    ]),
    el('h3', {}, [
      el('a', {
        href: `/event.html?id=${encodeURIComponent(event.id)}`,
        text: event.title,
      }),
    ]),
    el('p', {
      className: 'event-meta',
      text: `${event.venue || 'Venue TBA'} • ${formatDate(event.date ?? event.startsAt)}`,
    }),
    el('p', { className: 'price-line', text: minPrice }),
    el('p', {
      className: 'event-meta',
      text: soldOut ? 'No seats available right now.' : 'Tickets available.',
    }),
    el('div', { className: 'actions' }, [
      el('a', {
        className: 'button',
        href: `/event.html?id=${encodeURIComponent(event.id)}`,
        text: 'View event',
      }),
    ]),
  ]);
}

function renderEvents(events) {
  clear(listNode);
  if (events.length === 0) {
    summaryNode.textContent = 'No published events match these filters.';
    listNode.append(
      el('div', {
        className: 'empty-state',
        text: 'Try clearing a filter or choosing a different city.',
      }),
    );
    return;
  }

  summaryNode.textContent = `${events.length} event${events.length === 1 ? '' : 's'} found.`;
  for (const event of events) {
    listNode.append(eventCard(event));
  }
}

async function loadCities() {
  try {
    const result = await listEvents({ sort: 'date' });
    const existing = new Set([...citySelect.options].map((opt) => opt.value.toLowerCase()));
    const cities = [...new Set((result.events || []).map((event) => event.city).filter(Boolean))].sort(
      (a, b) => a.localeCompare(b),
    );
    for (const city of cities) {
      if (!existing.has(city.toLowerCase())) {
        citySelect.append(el('option', { value: city, text: city }));
      }
    }
  } catch {
    // City dropdown remains usable with "All cities"
  }
}

async function loadEvents() {
  summaryNode.textContent = 'Loading events...';
  renderLoadingState(listNode, 'Loading published events...');
  try {
    const result = await listEvents(readCriteria());
    renderEvents(result.events || []);
  } catch (err) {
    summaryNode.textContent = 'Could not load events.';
    renderErrorState(listNode, err?.error?.message || 'Something went wrong while loading events.');
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  void loadEvents();
});

resetButton.addEventListener('click', () => {
  form.reset();
  void loadEvents();
});

await loadCities();
await loadEvents();