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

let copyTimer;

// Shows "localhost:3000/" or "your-domain.com/" in front of the alias box.
aliasPrefix.textContent = `${location.host}/`;

function showError(message) {
  errorEl.textContent = message;
}

function formatDate(iso) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function showResult(data) {
  resultLabel.textContent = data.existing
    ? 'This URL was already shortened. Here is the existing link.'
    : 'Your short link';
  shortUrlEl.textContent = data.shortUrl;
  shortUrlEl.href = data.shortUrl;
  originalEl.textContent = `Redirects to ${data.longUrl}`;
  expiryNoteEl.textContent = data.expiresAt ? `Expires ${formatDate(data.expiresAt)}` : '';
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
    const res = await fetch('/api/shorten', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    let data = {};
    try {
      data = await res.json();
    } catch {
      /* keep the empty object */
    }

    if (!res.ok) {
      showError(data.error || 'Something went wrong. Try again.');
      // Alias problems live inside the collapsed options, so open them.
      if (res.status === 409 || (res.status === 400 && /alias/i.test(data.error || ''))) {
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
  const text = shortUrlEl.textContent;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Fallback for browsers or contexts without the Clipboard API
    const temp = document.createElement('textarea');
    temp.value = text;
    document.body.appendChild(temp);
    temp.select();
    document.execCommand('copy');
    temp.remove();
  }
  copyBtn.textContent = 'Copied';
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1800);
});
