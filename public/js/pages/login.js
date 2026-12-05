import { login, signup } from '../api.js';
import { setSession } from '../session.js';
import { renderNav } from '../ui.js';

const navNode = document.getElementById('site-nav');
const loginForm = document.getElementById('login-form');
const loginSubmit = document.getElementById('login-submit');
const signupForm = document.getElementById('signup-form');
const signupSubmit = document.getElementById('signup-submit');
const messageNode = document.getElementById('auth-message');

renderNav(navNode, { active: 'login' });

function showMessage(text, type = 'info') {
  messageNode.className = `message ${type}`.trim();
  messageNode.textContent = text;
}

function redirectAfterAuth(user) {
  if (user?.role === 'organizer') {
    window.location.href = '/organizer.html';
    return;
  }
  window.location.href = '/tickets.html';
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(loginForm);
  const email = String(data.get('email') || '').trim();
  const password = String(data.get('password') || '');

  loginSubmit.disabled = true;
  loginSubmit.textContent = 'Logging in...';
  showMessage('Signing you in...', 'info');

  try {
    const result = await login({ email, password });
    setSession(result);
    renderNav(navNode, { active: 'login' });
    showMessage(`Logged in as ${result.user.email} (${result.user.role}).`, 'success');
    redirectAfterAuth(result.user);
  } catch (err) {
    showMessage(err?.error?.message || 'Unable to log in.', 'error');
  } finally {
    loginSubmit.disabled = false;
    loginSubmit.textContent = 'Log in';
  }
});

signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(signupForm);
  const email = String(data.get('email') || '').trim();
  const password = String(data.get('password') || '');
  const role = String(data.get('role') || 'attendee');

  if (password.length < 8) {
    showMessage('Password must be at least 8 characters.', 'error');
    return;
  }

  signupSubmit.disabled = true;
  signupSubmit.textContent = 'Creating account...';
  showMessage('Creating your account...', 'info');

  try {
    const result = await signup({ email, password, role });
    setSession(result);
    renderNav(navNode, { active: 'login' });
    showMessage(`Account created for ${result.user.email} (${result.user.role}).`, 'success');
    redirectAfterAuth(result.user);
  } catch (err) {
    showMessage(err?.error?.message || 'Unable to sign up.', 'error');
  } finally {
    signupSubmit.disabled = false;
    signupSubmit.textContent = 'Create account';
  }
});