const form = document.getElementById('shorten-form');
const input = document.getElementById('url-input');
const submitBtn = document.getElementById('submit-btn');
const errorEl = document.getElementById('error');
const resultEl = document.getElementById('result');
const shortUrlEl = document.getElementById('short-url');
const originalEl = document.getElementById('original');
const copyBtn = document.getElementById('copy-btn');

let copyTimer;

function showError(message) {
  errorEl.textContent = message;
}

function showResult(data) {
  shortUrlEl.textContent = data.shortUrl;
  shortUrlEl.href = data.shortUrl;
  originalEl.textContent = `Redirects to ${data.longUrl}`;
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

  submitBtn.disabled = true;
  submitBtn.textContent = 'Shortening';

  try {
    const res = await fetch('/api/shorten', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await res.json();

    if (!res.ok) {
      showError(data.error || 'Something went wrong. Try again.');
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
