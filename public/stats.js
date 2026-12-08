const errorEl = document.getElementById('error');
const contentEl = document.getElementById('content');
const headingEl = document.getElementById('heading');
const chartEl = document.getElementById('chart');

const code = decodeURIComponent(window.location.pathname.split('/').filter(Boolean)[1] || '');

function shortDay(day) {

  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function drawChart(daily) {
  const { el } = window;
  chartEl.textContent = '';

  const max = Math.max(1, ...daily.map((d) => d.count));
  const total = daily.reduce((sum, d) => sum + d.count, 0);
  chartEl.setAttribute('aria-label', `Bar chart of clicks per day for the last ${daily.length} days. ${total} clicks in total.`);

  daily.forEach((d) => {
    const col = el('div', 'bar-col');
    const bar = el('div', d.count === 0 ? 'bar zero' : 'bar');
    if (d.count > 0) bar.style.height = `${Math.max(4, (d.count / max) * 100)}%`;
    col.title = `${shortDay(d.day)}: ${d.count} click${d.count === 1 ? '' : 's'}`;
    col.appendChild(bar);
    chartEl.appendChild(col);
  });

  document.getElementById('axis-start').textContent = shortDay(daily[0].day);
  document.getElementById('axis-end').textContent = shortDay(daily[daily.length - 1].day);
  document.getElementById('axis-peak').textContent = total === 0 ? 'No clicks yet' : `Busiest day: ${max}`;
}

function drawReferrers(list) {
  const { el } = window;
  const ul = document.getElementById('referrers');
  ul.textContent = '';
  document.getElementById('no-referrers').hidden = list.length > 0;

  list.forEach((r) => {
    const li = el('li');
    li.append(el('span', 'ref-name', r.referrer), el('span', 'ref-count', String(r.count)));
    ul.appendChild(li);
  });
}

async function load() {
  if (!code) {
    errorEl.textContent = 'Open this page from a short link, like /stats/your-code.';
    return;
  }

  const { ok, data } = await window.api(`/api/stats/${encodeURIComponent(code)}`);
  if (!ok) {
    errorEl.textContent = data.error || 'Could not load the stats for this link.';
    return;
  }

  document.title = `Stats for ${data.code}`;
  headingEl.textContent = data.shortUrl.replace(/^https?:\/\//, '');
  document.getElementById('target').textContent = `Redirects to ${data.longUrl}`;
  document.getElementById('clicks').textContent = data.clicks.toLocaleString();
  document.getElementById('last-click').textContent = data.lastClickedAt
    ? window.formatDate(data.lastClickedAt, true)
    : 'None yet';
  document.getElementById('created').textContent = window.formatDate(data.createdAt);
  document.getElementById('expiry').textContent = data.expired
    ? 'Expired'
    : data.expiresAt
      ? window.formatDate(data.expiresAt, true)
      : 'Never';

  drawChart(data.dailyClicks);
  drawReferrers(data.topReferrers);

  const encoded = encodeURIComponent(data.code);
  document.getElementById('qr-img').src = `/api/qr/${encoded}`;
  document.getElementById('qr-download').href = `/api/qr/${encoded}?download=1`;

  contentEl.hidden = false;
}

load();
