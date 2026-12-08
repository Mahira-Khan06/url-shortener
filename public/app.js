const form = document.getElementById('shorten-form');
const input = document.getElementById('url-input');
const aliasInput = document.getElementById('alias-input');
const expirySelect = document.getElementById('expiry-select');
const aliasPrefix = document.getElementById('alias-prefix');
const optionsEl = document.querySelector('.options');
const submitBtn = document.getElementById('submit-btn');
const errorEl = document.getElementById('error');
const resultEl = document.getElementById('result');
const resultLabel = document.getElementById('result-label');
const shortUrlEl = document.getElementById('short-url');
const originalEl = document.getElementById('original');
const expiryNoteEl = document.getElementById('expiry-note');
const copyBtn = document.getElementById('copy-btn');
const qrImg = document.getElementById('qr-img');
const statsLink = document.getElementById('stats-link');
const qrDownload = document.getElementById('qr-download');
const authHint = document.getElementById('auth-hint');

let copyTimer;

// Shows "localhost:3000/" or "your-domain.com/" in front of the alias box.
aliasPrefix.textContent = `${location.host}/`;

// Logged-out visitors can still shorten links, so just point out what they miss.
window.userPromise.then((user) => {
  authHint.hidden = Boolean(user);
});

function showError(message) {
  errorEl.textContent = message;
}

function showResult(data) {
  const code = encodeURIComponent(data.code);

  resultLabel.textContent = data.existing
    ? 'This URL was already shortened. Here is the existing link.'
    : 'Your short link';
  shortUrlEl.textContent = data.shortUrl;
  shortUrlEl.href = data.shortUrl;
  originalEl.textContent = `Redirects to ${data.longUrl}`;
  expiryNoteEl.textContent = data.expiresAt ? `Expires ${window.formatDate(data.expiresAt, true)}` : '';
  qrImg.src = `/api/qr/${code}`;
  statsLink.href = `/stats/${code}`;
  qrDownload.href = `/api/qr/${code}?download=1`;
  copyBtn.textContent = 'Copy';
  resultEl.hidden = false;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  showError('');
  resultEl.hidden = true;

  const url = input.value.trim();
  if (!url) {
    showError('Enter a URL to shorten.');
    input.focus();
    return;
  }

  const payload = { url };
  const alias = aliasInput.value.trim();
  if (alias) payload.alias = alias;
  if (expirySelect.value) payload.expiresInHours = Number(expirySelect.value);

  submitBtn.disabled = true;
  submitBtn.textContent = 'Shortening';

  try {
    const { ok, status, data } = await window.api('/api/shorten', { method: 'POST', body: payload });

    if (!ok) {
      showError(data.error || 'Something went wrong. Try again.');
      // Alias problems live inside the collapsed options, so open them.
      if (status === 409 || (status === 400 && /alias/i.test(data.error || ''))) {
        optionsEl.open = true;
        aliasInput.focus();
      }
      return;
    }
    showResult(data);
  } catch {
    showError('Could not reach the server. Check your connection and try again.');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Shorten';
  }
});

copyBtn.addEventListener('click', async () => {
  await window.copyText(shortUrlEl.textContent);
  copyBtn.textContent = 'Copied';
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1800);
});
