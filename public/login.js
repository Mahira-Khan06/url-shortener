const form = document.getElementById('auth-form');
const usernameInput = document.getElementById('username');
const passwordInput = document.getElementById('password');
const passwordHint = document.getElementById('password-hint');
const errorEl = document.getElementById('error');
const submitBtn = document.getElementById('submit-btn');
const titleEl = document.getElementById('title');
const subtitleEl = document.getElementById('subtitle');
const switchText = document.getElementById('switch-text');
const switchBtn = document.getElementById('switch-btn');

let mode = 'login';

const COPY = {
  login: {
    title: 'Log in',
    subtitle: 'See, manage and delete the links you create.',
    button: 'Log in',
    switchText: 'New here?',
    switchButton: 'Create an account',
    autocomplete: 'current-password',
    endpoint: '/api/login',
  },
  register: {
    title: 'Create an account',
    subtitle: 'Free, and no email needed. Pick a username and a password.',
    button: 'Create account',
    switchText: 'Already have an account?',
    switchButton: 'Log in',
    autocomplete: 'new-password',
    endpoint: '/api/register',
  },
};

function setMode(next) {
  mode = next;
  const c = COPY[mode];
  titleEl.textContent = c.title;
  subtitleEl.textContent = c.subtitle;
  submitBtn.textContent = c.button;
  switchText.textContent = c.switchText;
  switchBtn.textContent = c.switchButton;
  passwordInput.autocomplete = c.autocomplete;
  passwordHint.hidden = mode !== 'register';
  errorEl.textContent = '';
  document.title = c.title;
}

switchBtn.addEventListener('click', () => setMode(mode === 'login' ? 'register' : 'login'));

window.userPromise.then((user) => {
  if (user) window.location.replace('/dashboard');
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorEl.textContent = '';

  const username = usernameInput.value.trim();
  const password = passwordInput.value;
  if (!username || !password) {
    errorEl.textContent = 'Enter a username and a password.';
    return;
  }

  submitBtn.disabled = true;
  const label = submitBtn.textContent;
  submitBtn.textContent = 'Please wait';

  try {
    const { ok, data } = await window.api(COPY[mode].endpoint, {
      method: 'POST',
      body: { username, password },
    });
    if (!ok) {
      errorEl.textContent = data.error || 'Something went wrong. Try again.';
      return;
    }
    window.location.href = '/dashboard';
  } catch {
    errorEl.textContent = 'Could not reach the server. Check your connection and try again.';
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = label;
  }
});
