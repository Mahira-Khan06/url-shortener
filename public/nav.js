(function () {
  async function api(path, options = {}) {
    const opts = { method: 'GET', headers: {}, credentials: 'same-origin', ...options };
    if (opts.body && typeof opts.body !== 'string') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(path, opts);

    let data = {};
    try {
      data = await res.json();
    } catch {
      /* keep the empty object */
    }
    return { ok: res.ok, status: res.status, data };
  }

  function formatDate(value, withTime = false) {
    if (!value) return '';
    const iso = /^\d{4}-\d{2}-\d{2} \d{2}:/.test(value) ? `${value.replace(' ', 'T')}Z` : value;
    const options = withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' };
    return new Date(iso).toLocaleString(undefined, options);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {

      const temp = document.createElement('textarea');
      temp.value = text;
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      temp.remove();
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const userPromise = api('/api/me')
    .then((r) => r.data.user || null)
    .catch(() => null);

  function renderNav(user) {
    const nav = document.getElementById('nav');
    if (!nav) return;
    nav.textContent = '';

    if (user) {
      const links = el('a', 'nav-link', 'My links');
      links.href = '/dashboard';
      const name = el('span', 'nav-user', user.username);
      const logout = el('button', 'nav-button', 'Log out');
      logout.type = 'button';
      logout.addEventListener('click', async () => {
        await api('/api/logout', { method: 'POST' });
        window.location.href = '/';
      });
      nav.append(links, name, logout);
    } else {
      const login = el('a', 'nav-link', 'Log in');
      login.href = '/login';
      nav.append(login);
    }
  }

  userPromise.then(renderNav);

  window.api = api;
  window.formatDate = formatDate;
  window.copyText = copyText;
  window.el = el;
  window.userPromise = userPromise;
})();
