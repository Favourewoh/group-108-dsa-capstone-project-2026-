import { clearSession, getUser } from './session.js';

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
    navContainer.append(
      el('a', {
        href: item.href,
        className: `nav-link${active === item.key ? ' active' : ''}`,
        text: item.label,
      }),
    );
  }

  if (user) {
    navContainer.append(
      el('span', {
        className: 'session-pill',
        text: `${user.email} (${user.role})`,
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
    navContainer.append(
      el('a', {
        href: '/login.html',
        className: `nav-link${active === 'login' ? ' active' : ''}`,
        text: 'Log in / Sign up',
      }),
    );
  }
}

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