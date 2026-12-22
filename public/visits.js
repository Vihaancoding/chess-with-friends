// VISITORS: the admin page's panel of who opened the site, when, and whether they have an account (loaded on demand by
// the admin page; the data comes from lib/visits.js). Uses the page's globals: $, api, esc, setHTML, view, user, adServers.
(function () {
  const Z = (window.Visits = { data: null, days: 1, kind: 'all', q: '', open: new Set(), at: 0, load, paint });
  const PERIOD = { 1: 'Last 24 hours', 7: 'Last 7 days', 30: 'Last 30 days' };
  const KIND = {
    account: ['Account', 'ok', 'Signed in to a current account'],
    signedout: ['Signed out', '', 'Not signed in, but this browser has been used with an account'],
    guest: ['Guest', '', 'Playing as a guest, without an account'],
    none: ['No account', '', 'Never signed in on this browser'],
    deleted: ['Deleted', 'red', 'This account no longer exists'],
  };
  const TABS = [['all', 'Everyone'], ['on', 'Online now'], ['account', 'Accounts'], ['guest', 'Guests'], ['none', 'No account']];
  const inTab = (r, k) => (k === 'all' ? true : k === 'on' ? r.on : k === 'none' ? r.kind === 'none' || r.kind === 'signedout' : r.kind === k);
  const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const ago = (t, now) => { const m = Math.round((now - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  const dur = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? 'under 1 min' : m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : ''); };
  const srvName = (id) => { const s = adServers.length > 1 && adServers.find((x) => x.id === id); return s ? s.name : ''; };

  async function load(force) {
    if (!force && Date.now() - Z.at < 30e3) return;                // the admin page refreshes every 10 s; this list needn't
    Z.at = Date.now();
    const days = Z.days, r = await api('admin_visits', { days });
    if (view !== 'admin' || days !== Z.days) return;
    if (r.ok) { Z.data = r; paint(); } else if (!Z.data) { Z.at = 0; setHTML($('#adVisList'), `<div class="muted">${esc(r.error || 'Could not load the visitors.')}</div>`); }
  }
  function row(r, now) {
    const [label, cls, tip] = KIND[r.kind], open = Z.open.has(r.id), srv = srvName(r.srv), fresh = r.joined && r.joined > now - Z.days * 86400e3;
    const who = r.name ? `<b>${esc(r.name)}</b>` : `<b>Visitor ${esc(r.id.slice(2, 6).toUpperCase())}</b>`;
    const sub = r.kind === 'signedout' ? `Same browser as ${esc(r.was)}` : r.joined ? `Joined ${new Date(r.joined).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}${srv ? ' · ' + esc(srv) : ''}` : srv ? esc(srv) : '';
    return `<tr><td>${who}${user && r.name === user.name ? '<span class="badge">you</span>' : ''}${r.admin ? '<span class="badge gold">admin</span>' : ''}${r.auto ? '<span class="badge" title="A helper or test browser, not a person. Left out of the totals.">automated</span>' : ''}${sub ? `<div class="muted vsub">${sub}</div>` : ''}</td>
      <td><span class="badge vk ${cls}" title="${tip}">${label}</span>${fresh ? '<span class="badge gold">new</span>' : ''}</td>
      <td title="${esc(when(r.last))}">${r.on ? '<span class="von">Online now</span>' : esc(ago(r.last, now))}<div class="muted vsub">${esc(when(r.last))}</div></td>
      <td class="r">${r.n}</td><td class="r">${dur(r.ms)}</td>
      <td class="muted">${r.devices.map(esc).join('<br>')}${r.from ? `<div class="vsub">from ${esc(r.from)}</div>` : ''}</td>
      <td><div class="acts"><button class="small" data-vopen="${esc(r.id)}" aria-expanded="${open}">${open ? 'Hide' : 'Times'}</button></div></td></tr>`
      + (open ? `<tr class="vtimes"><td colspan="7">${r.visits.map((v) => `<div>${esc(when(v.a))}${v.z - v.a >= 60e3 ? ` to ${esc(clock(v.z))} <span class="muted">· ${dur(v.z - v.a)}</span>` : ''} <span class="muted">· ${esc(v.d)}</span></div>`).join('')}${r.n > r.visits.length ? `<div class="muted">and ${r.n - r.visits.length} earlier</div>` : ''}</td></tr>` : '');
  }
  function paint() {
    const d = Z.data; if (!d) return;
    const s = d.stats, q = Z.q.trim().toLowerCase();
    setHTML($('#adVisStats'), [[s.online, 'Online now'], [s.account, 'Account holders' + (s.fresh ? ` · ${s.fresh} new` : '')], [s.guest, 'Guests'], [s.none + s.signedout, 'Not signed in' + (s.signedout ? ` · ${s.signedout} known` : '')], [s.visits, 'Visits']]
      .map(([v, k]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join(''));
    setHTML($('#adVisTabs'), TABS.map(([k, t]) => `<button type="button" data-vkind="${k}" aria-pressed="${Z.kind === k}">${t} <span class="muted">${d.rows.filter((r) => inTab(r, k)).length}</span></button>`).join(''));
    const rows = d.rows.filter((r) => inTab(r, Z.kind) && (!q || (r.name + ' ' + r.was).toLowerCase().includes(q)));
    setHTML($('#adVisList'), rows.length ? `<table><thead><tr><th>Who</th><th>Account?</th><th>Last here</th><th class="r">Visits</th><th class="r">Time on site</th><th>Device</th><th></th></tr></thead><tbody>${rows.map((r) => row(r, d.now)).join('')}</tbody></table>${d.total > d.rows.length ? `<div class="muted" style="margin-top:8px">Showing the latest ${d.rows.length} of ${d.total}.</div>` : ''}`
      : `<div class="muted">${q || Z.kind !== 'all' ? 'Nobody matches.' : 'No visits recorded yet.'}</div>`);
  }
  $('#adVis').addEventListener('click', (e) => {
    const k = e.target.closest('[data-vkind]'), o = e.target.closest('[data-vopen]');
    if (k) { Z.kind = k.dataset.vkind; paint(); }
    if (o) { const id = o.dataset.vopen; if (!Z.open.delete(id)) Z.open.add(id); paint(); }
  });
  $('#adVisDays').addEventListener('change', (e) => { Z.days = +e.target.value; load(true); });
  $('#adVisQ').addEventListener('input', (e) => { Z.q = e.target.value; paint(); });
  setHTML($('#adVisDays'), Object.entries(PERIOD).map(([d, t]) => `<option value="${d}">${t}</option>`).join(''));
})();
