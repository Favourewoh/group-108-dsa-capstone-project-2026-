import { clearSession, getUser } from './session.js';

/* ------------------------------------------------------------------ */
/* DOM helpers                                                         */
/* ------------------------------------------------------------------ */

export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) {
      continue;
    }
    if (key === 'className') {
      node.className = value;
      continue;
    }
    if (key === 'text') {
      node.textContent = value;
      continue;
    }
    if (key === 'dataset' && typeof value === 'object') {
      for (const [dataKey, dataValue] of Object.entries(value)) {
        node.dataset[dataKey] = String(dataValue);
      }
      continue;
    }
    if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
      continue;
    }
    if (key === 'disabled' || key === 'required' || key === 'checked') {
      node[key] = Boolean(value);
      continue;
    }
    if (key === 'value') {
      node.value = value;
      continue;
    }
    node.setAttribute(key, value === true ? '' : String(value));
  }

  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) {
      continue;
    }
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }

  return node;
}

export function clear(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

export function formatCents(cents) {
  const amount = Number(cents);
  const safe = Number.isInteger(amount) ? amount : 0;
  return `\u20A6${(safe / 100).toLocaleString('en-NG')}`;
}

export function formatDate(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return String(isoString ?? '');
  }
  return date.toLocaleString('en-NG', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Pieces of a date for compact "calendar chip" UIs. */
export function formatDateParts(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return { month: 'TBA', day: '--', weekday: '', time: '' };
  }
  return {
    month: date.toLocaleString('en-NG', { month: 'short' }),
    day: String(date.getDate()),
    weekday: date.toLocaleString('en-NG', { weekday: 'short' }),
    time: date.toLocaleString('en-NG', { hour: 'numeric', minute: '2-digit' }),
  };
}

/** Milliseconds -> "MM:SS" (never negative). */
export function formatClock(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** Stable 0-5 index from an id, used to pick an event cover gradient. */
export function coverIndex(id) {
  let hash = 0;
  for (const ch of String(id ?? '')) {
    hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  }
  return hash % 6;
}

/* ------------------------------------------------------------------ */
/* Status badges                                                       */
/* ------------------------------------------------------------------ */

const STATUS_MAP = {
  paid: { label: 'Paid', tone: 'success' },
  pending: { label: 'Pending payment', tone: 'warn' },
  checked_in: { label: 'Checked in', tone: 'accent' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  refunded: { label: 'Refunded', tone: 'neutral' },
  expired: { label: 'Expired', tone: 'neutral' },
  draft: { label: 'Draft', tone: 'warn' },
  published: { label: 'Published', tone: 'success' },
  offered: { label: 'Offer open', tone: 'accent' },
};

export function statusInfo(status) {
  const key = String(status ?? '').toLowerCase();
  if (STATUS_MAP[key]) return STATUS_MAP[key];
  const readable = key.replace(/_/g, ' ');
  return {
    label: readable ? readable.charAt(0).toUpperCase() + readable.slice(1) : 'Unknown',
    tone: 'neutral',
  };
}

/** tone: success | warn | danger | accent | neutral */
export function badge(text, tone = 'neutral') {
  return el('span', { className: `badge ${tone}` }, [
    el('span', { className: 'badge-dot', 'aria-hidden': 'true' }),
    text,
  ]);
}

export function statusBadge(status) {
  const info = statusInfo(status);
  return badge(info.label, info.tone);
}

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

export function renderNav(navContainer, { active = '' } = {}) {
  if (!navContainer) return;
  clear(navContainer);
  navContainer.classList.add('nav-bar');

  const user = getUser();
  const links = [
    { href: '/', label: 'Events', key: 'events' },
    { href: '/tickets.html', label: 'My tickets', key: 'tickets' },
    { href: '/organizer.html', label: 'Organizer', key: 'organizer' },
    { href: '/checkin.html', label: 'Check-in', key: 'checkin' },
  ];

  for (const item of links) {
    const isActive = active === item.key;
    navContainer.append(
      el('a', {
        href: item.href,
        className: `nav-link${isActive ? ' active' : ''}`,
        'aria-current': isActive ? 'page' : false,
        text: item.label,
      }),
    );
  }

  if (user) {
    navContainer.append(
      el('span', {
        className: 'session-pill',
        title: `${user.email} (${user.role})`,
        text: `${user.email} \u00B7 ${user.role}`,
      }),
      el('button', {
        type: 'button',
        className: 'button button-secondary button-small',
        text: 'Log out',
        onClick: () => {
          clearSession();
          window.location.href = '/login.html';
        },
      }),
    );
  } else {
    const isActive = active === 'login';
    navContainer.append(
      el('a', {
        href: '/login.html',
        className: `nav-link nav-link-cta${isActive ? ' active' : ''}`,
        'aria-current': isActive ? 'page' : false,
        text: 'Log in / Sign up',
      }),
    );
  }
}

/* ------------------------------------------------------------------ */
/* Loading / error / empty states                                      */
/* ------------------------------------------------------------------ */

export function renderLoadingState(container, text = 'Loading...') {
  clear(container);
  container.append(
    el('div', { className: 'loading-state', role: 'status', 'aria-live': 'polite' }, [
      el('span', { className: 'spinner', 'aria-hidden': 'true' }),
      el('span', { text }),
    ]),
  );
}

export function renderErrorState(container, message = 'Something went wrong.') {
  clear(container);
  container.append(
    el('div', { className: 'error-state', role: 'alert', text: message }),
  );
}

/** Friendly empty state node. `actions` is an array of nodes (links/buttons). */
export function emptyState({ title = '', text = '', actions = [] } = {}) {
  return el('div', { className: 'empty-state' }, [
    title ? el('p', { className: 'empty-title', text: title }) : null,
    text ? el('p', { className: 'empty-text', text }) : null,
    actions.length > 0 ? el('div', { className: 'actions' }, actions) : null,
  ]);
}
