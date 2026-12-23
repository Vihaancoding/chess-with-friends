// VISITORS: the admin page's panel of who opened the site, when, and whether they have an account (loaded on demand by
// the admin page; the data comes from lib/visits.js). Uses the page's globals: $, api, esc, setHTML, view, user, adServers.
(function () {
  const Z = (window.Visits = { data: null, days: 1, kind: 'all', q: '', open: new Set(), at: 0, seq: 0, load, paint });
  const PERIOD = { 1: 'Last 24 hours', 7: 'Last 7 days', 30: 'Last 30 days' };
  const KIND = {
    account: ['Account', 'ok', 'Signed in to a current account'],
    signedout: ['Signed out', '', 'Not signed in, but this browser has been used with an account'],
    guest: ['Guest', '', 'Playing as a guest, without an account'],
    none: ['No account', '', 'Not signed in, and no account was used in this browser before'],
    deleted: ['Deleted', 'red', 'This account no longer exists'],
  };
  const TABS = [['all', 'Everyone'], ['on', 'Online now'], ['account', 'Accounts'], ['guest', 'Guests'], ['none', 'No account']];
  const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const ago = (t, now) => { const m = Math.round((now - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  const dur = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? 'under 1 min' : m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : ''); };
  const srvName = (id) => { const s = adServers.length > 1 && adServers.find((x) => x.id === id); return s ? s.name : ''; };

  async function load(force) {
    if (!force && Date.now() - Z.at < 60e3) return;                // the admin page refreshes every 10 s; this list needn't
    Z.at = Date.now();
    const seq = ++Z.seq, r = await api('admin_visits', { days: Z.days, kind: Z.kind, q: Z.q.trim() });   // the server filters, over everyone in the period
    if (view !== 'admin' || seq !== Z.seq) return;
    if (r.ok) { Z.data = r; paint(); } else if (!Z.data) { Z.at = 0; setHTML($('#adVisList'), `<div class="muted">${esc(r.error || 'Could not load the visitors.')}</div>`); }
  }
  const secs = (n) => (n < 60 ? n + ' s' : dur(n * 1000));
  const whyHTML = (w) => (w ? `<span title="${w.sure ? 'Something that was seen happening' : 'A guess from what they did last'}">${esc(w.t)}</span><div class="muted vsub">${esc(w.ev)}</div>` : '');
  const list = (xs, f) => xs.map(([t, n]) => `<span class="vchp">${esc(t)} <b>${f(n)}</b></span>`).join('');
  // one bar list: how many people, longest first. One measure, one colour; the number is always written out.
  const bars = (title, sub, xs, of, tip) => `<div class="vbars"><h3>${title}</h3><div class="muted vsub">${sub}</div>${xs.length ? xs.map((x) => `<div class="vbar" title="${esc(tip(x))}"><span>${esc(x.t)}</span><b>${x.n}</b><i><u style="width:${Math.max(2, Math.round((100 * x.n) / Math.max(1, of)))}%"></u></i></div>`).join('') : '<div class="muted vsub" style="margin-top:8px">Nothing yet.</div>'}</div>`;
  function row(r, now) {
    const [label, cls, tip] = KIND[r.kind], open = Z.open.has(r.id), srv = srvName(r.srv), fresh = r.joined && r.joined > now - Z.days * 86400e3;
    const who = r.name ? `<b>${esc(r.name)}</b>` : `<b>Visitor ${esc(r.id.slice(2, 6).toUpperCase())}</b>`;
    const sub = r.kind === 'signedout' ? `Same browser as ${esc(r.was)}` : r.joined ? `Joined ${new Date(r.joined).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}${srv ? ' · ' + esc(srv) : ''}` : srv ? esc(srv) : '';
    return `<tr><td>${who}${user && r.name === user.name ? '<span class="badge">you</span>' : ''}${r.admin ? '<span class="badge gold">admin</span>' : ''}${r.auto ? '<span class="badge" title="A helper or test browser, not a person. Left out of the totals.">automated</span>' : ''}${sub ? `<div class="muted vsub">${sub}</div>` : ''}</td>
      <td><span class="badge vk ${cls}" title="${tip}">${label}</span>${fresh ? '<span class="badge gold">new</span>' : ''}</td>
      <td title="${esc(when(r.last))}">${r.on ? '<span class="von">Online now</span>' : esc(ago(r.last, now))}<div class="muted vsub">${esc(when(r.last))}</div></td>
      <td class="r">${r.n}<div class="muted vsub">${dur(r.ms)}</div></td>
      <td>${r.pages.length ? esc(r.pages.slice(0, 2).map((x) => x[0]).join(', ')) + (r.pages.length > 2 ? ` <span class="muted">+${r.pages.length - 2}</span>` : '') : '<span class="muted">Not recorded</span>'}${r.did.length ? `<div class="muted vsub">${esc(r.did.slice(0, 2).map(([t, n]) => t + (n > 1 ? ' ×' + n : '')).join(', '))}</div>` : ''}</td>
      <td>${r.on ? '<span class="muted">Still here</span>' : whyHTML(r.why) || '<span class="muted">Not recorded</span>'}</td>
      <td><div class="acts"><button class="small" data-vopen="${esc(r.id)}" aria-expanded="${open}">${open ? 'Hide' : 'Details'}</button></div></td></tr>`
      + (open ? `<tr class="vtimes"><td colspan="7"><div class="muted">${r.devices.map(esc).join(', ')}${r.from ? ` · came from ${esc(r.from)}` : ''}${r.land ? ` · opened ${esc(r.land)}` : ''}</div>${r.visits.map((v) => `<div>${esc(when(v.a))}${v.z - v.a >= 60e3 ? ` to ${esc(clock(v.z))} <span class="muted">· ${dur(v.z - v.a)}</span>` : ''} ${v.end ? `<span class="muted">· last seen: ${esc(v.end)}</span>` : ''}${v.why ? ` <span class="muted">· ${esc(v.why.t)}</span>` : ''}<div>${list(v.pages, secs)}${list(v.did, (n) => '×' + n)}${v.bad.map(([t, n]) => `<span class="vchp bad">⚠ ${esc(t)} <b>×${n}</b></span>`).join('')}</div></div>`).join('')}${r.n > r.visits.length ? `<div class="muted">and ${r.n - r.visits.length} earlier</div>` : ''}</td></tr>` : '');
  }
  function paint() {
    const d = Z.data; if (!d) return;
    const s = d.stats, rows = d.rows;
    setHTML($('#adVisStats'), [[s.online, 'Online now'], [s.account, 'Account holders' + (s.fresh ? ` · ${s.fresh} new` : '')], [s.guest, 'Guests'], [s.none + s.signedout, 'Not signed in' + (s.signedout ? ` · ${s.signedout} known` : '')], [s.visits, 'Visits']]
      .map(([v, k]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join(''));
    setHTML($('#adVisSum'), bars('Likely why they left', `${d.sum.gone} without an account who left. Best guesses.`, d.sum.why, d.sum.gone, (x) => `${x.n} of ${d.sum.gone} people`)
      + bars('Pages used', `Of ${d.sum.people} people, admins not counted`, d.sum.pages, d.sum.people, (x) => `${x.n} people, ${secs(x.x)} in all`)
      + bars('Things done', `Of ${d.sum.people} people, admins not counted`, d.sum.did, d.sum.people, (x) => `${x.n} people, ${x.x} times in all`));
    setHTML($('#adVisTabs'), TABS.map(([k, t]) => `<button type="button" data-vkind="${k}" aria-pressed="${Z.kind === k}">${t} <span class="muted">${d.tabs[k]}</span></button>`).join(''));
    setHTML($('#adVisList'), rows.length ? `<table><thead><tr><th>Who</th><th>Account?</th><th>Last here</th><th class="r">Visits</th><th>Used</th><th>Likely why they left</th><th></th></tr></thead><tbody>${rows.map((r) => row(r, d.now)).join('')}</tbody></table>${d.total > d.rows.length ? `<div class="muted" style="margin-top:8px">Showing the latest ${d.rows.length} of ${d.total}.</div>` : ''}`
      : `<div class="muted">${Z.q.trim() || Z.kind !== 'all' ? 'Nobody matches.' : 'No visits recorded yet.'}</div>`);
  }
  $('#adVis').addEventListener('click', (e) => {
    const k = e.target.closest('[data-vkind]'), o = e.target.closest('[data-vopen]');
    if (k) { Z.kind = k.dataset.vkind; paint(); load(true); }
    if (o) { const id = o.dataset.vopen; if (!Z.open.delete(id)) Z.open.add(id); paint(); }
  });
  $('#adVisDays').addEventListener('change', (e) => { Z.days = +e.target.value; load(true); });
  $('#adVisQ').addEventListener('input', (e) => { Z.q = e.target.value; clearTimeout(Z.wait); Z.wait = setTimeout(() => load(true), 250); });
  setHTML($('#adVisDays'), Object.entries(PERIOD).map(([d, t]) => `<option value="${d}">${t}</option>`).join(''));
})();
