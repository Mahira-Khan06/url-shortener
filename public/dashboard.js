const listEl = document.getElementById('links');
const emptyEl = document.getElementById('empty');
const summaryEl = document.getElementById('summary');
const errorEl = document.getElementById('error');

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function updateSummary() {
  const count = listEl.children.length;
  emptyEl.hidden = count !== 0;
  summaryEl.textContent = count === 0 ? 'Nothing here yet.' : `${plural(count, 'link')} created while logged in.`;
}

function statusText(link) {
  if (link.expired) return 'Expired';
  if (link.expiresAt) return `Expires ${window.formatDate(link.expiresAt, true)}`;
  return 'Never expires';
}

function buildCard(link) {
  const { el } = window;
  const card = el('article', 'link-card');

  const top = el('div', 'link-top');
  const short = el('a', 'link-short', link.shortUrl);
  short.href = link.shortUrl;
  short.target = '_blank';
  short.rel = 'noopener';
  const copy = el('button', 'small-button', 'Copy');
  copy.type = 'button';
  copy.addEventListener('click', async () => {
    await window.copyText(link.shortUrl);
    copy.textContent = 'Copied';
    setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
  });
  top.append(short, copy);

  const target = el('p', 'link-target', link.longUrl);

  const meta = el(
    'p',
    'link-meta',
    `${plural(link.clicks, 'click')} · Created ${window.formatDate(link.createdAt)} · ${statusText(link)}`
  );
  if (link.expired) card.classList.add('is-expired');

  const actions = el('div', 'link-actions');
  const stats = el('a', 'small-link', 'Stats');
  stats.href = `/stats/${encodeURIComponent(link.code)}`;
  const qr = el('a', 'small-link', 'QR code');
  qr.href = `/api/qr/${encodeURIComponent(link.code)}?download=1`;
  const del = el('button', 'small-button danger', 'Delete');
  del.type = 'button';
  del.addEventListener('click', async () => {
    if (!window.confirm('Delete this link? Anyone who uses it afterwards will get a "not found" page.')) return;
    del.disabled = true;
    const { ok, data } = await window.api(`/api/links/${encodeURIComponent(link.code)}`, { method: 'DELETE' });
    if (!ok) {
      del.disabled = false;
      errorEl.textContent = data.error || 'Could not delete that link.';
      return;
    }
    card.remove();
    errorEl.textContent = '';
    updateSummary();
  });
  actions.append(stats, qr, del);

  card.append(top, target, meta, actions);
  return card;
}

async function load() {
  const user = await window.userPromise;
  if (!user) {
    window.location.replace('/login');
    return;
  }

  const { ok, status, data } = await window.api('/api/links');
  if (status === 401) {
    window.location.replace('/login');
    return;
  }
  if (!ok) {
    summaryEl.textContent = '';
    errorEl.textContent = data.error || 'Could not load your links.';
    return;
  }

  data.links.forEach((link) => listEl.appendChild(buildCard(link)));
  updateSummary();
}

load();
