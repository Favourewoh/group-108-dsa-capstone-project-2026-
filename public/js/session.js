const TOKEN_KEY = 'ticketing_auth_token';
const USER_KEY = 'ticketing_auth_user';

export function getToken() {
  try {
    return window.sessionStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function getUser() {
  try {
    const raw = window.sessionStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setSession({ token, user } = {}) {
  try {
    if (typeof token === 'string' && token.trim() !== '') {
      window.sessionStorage.setItem(TOKEN_KEY, token.trim());
    }
    if (user && typeof user === 'object') {
      window.sessionStorage.setItem(USER_KEY, JSON.stringify(user));
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function clearSession() {
  try {
    window.sessionStorage.removeItem(TOKEN_KEY);
    window.sessionStorage.removeItem(USER_KEY);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function isAuthenticated() {
  return Boolean(getToken());
}

export function hasRole(...roles) {
  const user = getUser();
  if (!user || !user.role) return false;
  return roles.flat().includes(user.role);
}