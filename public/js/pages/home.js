import { listEvents } from '../api.js';
import {
  badge,
  clear,
  coverIndex,
  el,
  emptyState,
  formatCents,
  formatDate,
  formatDateParts,
  renderErrorState,
  renderLoadingState,
  renderNav,
} from '../ui.js';

const LOW_SEATS = 10;

const navNode = document.getElementById('site-nav');
const form = document.getElementById('filters-form');
const resetButton = document.getElementById('reset-filters');
const citySelect = document.getElementById('city');
const listNode = document.getElementById('events-list');
const summaryNode = document.getElementById('results-summary');

renderNav(navNode, { active: 'events' });

let requestSeq = 0;

function readCriteria() {
  const data = new FormData(form);
  return {
    q: String(data.get('q') || '').trim(),
    city: String(data.get('city') || '').trim(),
    maxPriceCents: String(data.get('maxPriceCents') || '').trim(),
    sort: String(data.get('sort') || 'date'),
  };
}

function availabilityBadge(seatsLeft) {
  const seats = Number(seatsLeft);
  if (!Number.isFinite(seats)) return null;
  if (seats <= 0) return badge('Sold out', 'danger');
  if (seats <= LOW_SEATS) return badge(`Only ${seats} left`, 'warn');
  return badge(`${seats} seats left`, 'success');
}

function priceLabel(minPriceCents) {
  if (minPriceCents === null || minPriceCents === undefined) return 'No tickets yet';
  if (Number(minPriceCents) === 0) return 'Free';
  return `From ${formatCents(minPriceCents)}`;
}

function eventCard(event) {
  const when = event.date ?? event.startsAt;
  const parts = formatDateParts(when);
  const soldOut = Number(event.seatsLeft) <= 0;
  const href = `/event.html?id=${encodeURIComponent(event.id)}`;

  return el('article', { className: 'event-card' }, [
    el('div', { className: `event-cover cover-${coverIndex(event.id)}`, 'aria-hidden': 'true' }, [
      el('div', { className: 'date-chip' }, [
        el('span', { className: 'date-chip-month', text: parts.month }),
        el('span', { className: 'date-chip-day', text: parts.day }),
      ]),
    ]),
    el('div', { className: 'event-body' }, [
      el('div', { className: 'badge-row' }, [
        availabilityBadge(event.seatsLeft),
        el('span', { className: 'badge', text: event.city || 'City TBA' }),
      ]),
      el('h3', {}, [el('a', { className: 'event-link', href, text: event.title })]),
      el('p', { className: 'event-meta', text: event.venue || 'Venue TBA' }),
      el('p', { className: 'event-meta', text: formatDate(when) }),
      el('div', { className: 'event-foot' }, [
        el('p', { className: 'price-line', text: priceLabel(event.minPriceCents) }),
        el('span', { className: 'card-cta', 'aria-hidden': 'true', text: soldOut ? 'Join waitlist \u2192' : 'View event \u2192' }),
      ]),
    ]),
  ]);
}

function renderEvents(events) {
  clear(listNode);
  if (events.length === 0) {
    summaryNode.textContent = 'No published events match these filters.';
    listNode.append(
      emptyState({
        title: 'No events found',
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
  const seq = ++requestSeq;
  summaryNode.textContent = 'Loading events...';
  renderLoadingState(listNode, 'Loading published events...');
  try {
    const result = await listEvents(readCriteria());
    if (seq !== requestSeq) return;
    renderEvents(result.events || []);
  } catch (err) {
    if (seq !== requestSeq) return;
    summaryNode.textContent = 'Could not load events.';
    renderErrorState(listNode, err?.error?.message || 'Something went wrong while loading events.');
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  void loadEvents();
});

// Selects apply instantly; the text box applies on Enter / "Apply filters".
form.addEventListener('change', (event) => {
  if (event.target instanceof HTMLSelectElement) {
    void loadEvents();
  }
});

resetButton.addEventListener('click', () => {
  form.reset();
  void loadEvents();
});

await loadCities();
await loadEvents();
