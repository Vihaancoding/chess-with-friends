// VISITORS: the admin page's panel of the people without an account, or not signed in, who opened the site: when, what they used and why they left (loaded on demand by
// the admin page; the data comes from lib/visits.js). Uses the page's globals: $, api, esc, setHTML, view, adServers.
(function () {
  const Z = (window.Visits = { data: null, days: 1, kind: 'all', q: '', open: new Set(), at: 0, seq: 0, load, paint });
  const PERIOD = { 1: 'Last 24 hours', 7: 'Last 7 days', 30: 'Last 30 days' };
  const KIND = {
    signedout: ['Signed out', '', 'Not signed in, but this browser has been used with an account'],
    guest: ['Guest', '', 'Playing as a guest, without an account'],
    none: ['No account', '', 'Not signed in, and no account was used in this browser before'],
  };
  // ready-made messages: [name, text, button, the reasons for leaving it answers]. The text can be changed before sending.
  const PRESETS = [
    ['Play a friend', "New here? You can play a friend right now. It's free and you don't need an account.", 'friend', 'front bounce look'],
    ['No opponent', "Still looking for someone to play? Start a game and send a friend the link. They don't need an account.", 'friend', 'waiting invite'],
    ['No server code', "Need a server code to sign up? You can request access instead, and an admin will look at it.", 'access', 'code gate form signup'],
    ['More puzzles', 'Up for another puzzle? There are more to solve, and you don\'t need an account.', 'puzzle', 'pzl pzl0 lp'],
    ['Another game', 'Good to see you back! Up for another game?', 'friend', 'lost mid done'],
    ['Learn', 'New to chess? The lessons are free and you don\'t need an account.', 'learn', ''],
    ['Own server', 'Want a chess server for your class or friends? Tell us what to call it, and an admin will look at your request.', 'server', ''],
    ['Welcome back', 'Welcome back! Log in to get to your games and rating.', 'login', 'login'],
    ['Sorry', 'Sorry the site gave you trouble last time. Please give it another try.', '', 'error net slow gname'],
  ];
  const GO = { '': 'No button', friend: 'Play a friend', puzzle: 'Try a puzzle', learn: 'See the lessons', signup: 'Sign up', login: 'Log in', access: 'Request access', server: 'Request a server' };
  const GOT = ['Message not seen yet', 'Message seen', 'Message closed', 'Used the message button'];
  const TABS = [['all', 'Everyone'], ['on', 'Online now'], ['guest', 'Guests'], ['none', 'Not signed in']];
  const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const ago = (t, now) => { const m = Math.round((now - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  const dur = (ms) => { const s = Math.round(ms / 1000), m = Math.round(s / 60); return s < 1 ? 'under 1 s' : s < 60 ? s + ' s' : s < 600 ? Math.floor(s / 60) + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : '') : m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : ''); };
  const srvName = (id) => { const s = adServers.length > 1 && adServers.find((x) => x.id === id); return s ? s.name : ''; };

  async function load(force) {
    if (!force && Date.now() - Z.at < 60e3) return;                // the admin page refreshes every 10 s; this list needn't
    Z.at = Date.now();
    const seq = ++Z.seq, r = await api('admin_visits', { days: Z.days, kind: Z.kind, q: Z.q.trim() });   // the server filters, over everyone in the period
    if (view !== 'admin' || seq !== Z.seq) return;
    if (r.ok) { Z.data = r; paint(); } else if (!Z.data) { Z.at = 0; setHTML($('#adVisList'), `<div class="muted">${esc(r.error || 'Could not load the visitors.')}</div>`); }
  }
  const secs = (n) => dur(n * 1000);
  const whyHTML = (w) => (w ? `<span title="${w.sure ? 'Something that was seen happening' : 'A guess from what they did last'}">${esc(w.t)}</span><div class="muted vsub">${esc(w.ev)}</div>` : '');
  const list = (xs, f) => xs.map(([t, n]) => `<span class="vchp">${esc(t)} <b>${f(n)}</b></span>`).join('');
  // one bar list: how many people, longest first. One measure, one colour; the number is always written out.
  const bars = (title, sub, xs, of, tip) => `<div class="vbars"><h3>${title}</h3><div class="muted vsub">${sub}</div>${xs.length ? xs.map((x) => `<div class="vbar" title="${esc(tip(x))}"><span>${esc(x.t)}</span><b>${x.n}</b><i><u style="width:${Math.max(2, Math.round((100 * x.n) / Math.max(1, of)))}%"></u></i></div>`).join('') : '<div class="muted vsub" style="margin-top:8px">Nothing yet.</div>'}</div>`;
  // ---------- writing a message ----------
  const nameOf = (r) => r.name || 'Visitor ' + r.vid.slice(0, 4).toUpperCase();
  function compose(rows) {
    const one = rows.length === 1 && rows[0], guests = rows.filter((r) => r.kind === 'guest').length, w = one && one.why && one.why.k;
    Z.to = rows.map((r) => r.vid);
    $('#adVisMsg').innerHTML = `<h3>Message ${one ? esc(nameOf(one)) : `${rows.length} visitors`}</h3>
      <div class="vpre" role="group" aria-label="Ready-made messages">${PRESETS.map((p, i) => `<button type="button" data-vpre="${i}" aria-pressed="false">${p[0]}</button>`).join('')}</div>
      <textarea id="vmText" rows="3" maxlength="240" aria-label="Message" placeholder="Pick one above or write your own"></textarea>
      <div class="vmrow"><label for="vmBtn" class="muted">Button</label><select id="vmBtn">${Object.entries(GO).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select><span class="muted vsub" id="vmLen"></span><span class="sp"></span>
        ${one && one.msg && !one.msg.s ? '<button type="button" id="vmBack">Take back unseen message</button>' : ''}<button type="button" id="vmNo">Cancel</button><button class="primary" type="submit" id="vmGo">Send${one ? '' : ' to ' + rows.length}</button></div>
      <div class="muted vsub">Shows once in the corner of the site: within about 2 minutes if they are here, otherwise if they come back in the same browser within 14 days. Never over a game.${guests ? ' Guests only get a button for puzzles or lessons.' : ''}</div><div id="vmErr" role="alert"></div>`;
    $('#adVisMsg').classList.remove('hidden');
    const i = one ? (one.kind === 'signedout' ? 7 : PRESETS.findIndex((p) => w && p[3].split(' ').includes(w))) : -1;   // the one that fits why they left
    if (i >= 0) pick(i); else count();
    $('#adVisMsg').scrollIntoView({ block: 'nearest' }); $('#vmText').focus({ preventScroll: true });
  }
  const count = () => { const n = $('#vmText').value.length; $('#vmLen').textContent = n ? `${n} of 240` : ''; };
  function pick(i) { $('#vmText').value = PRESETS[i][1]; $('#vmBtn').value = PRESETS[i][2]; document.querySelectorAll('[data-vpre]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.vpre === i))); count(); }
  const shut = () => { $('#adVisMsg').classList.add('hidden'); $('#adVisMsg').innerHTML = ''; };
  async function send(body) {
    $('#vmErr').textContent = ''; $('#vmGo').disabled = true;
    const r = await api('admin_visit_msg', { to: Z.to, ...body });
    if (!r.ok) { if ($('#vmGo')) { $('#vmGo').disabled = false; $('#vmErr').textContent = r.error || 'Could not send it. Your text is still here.'; } return; }
    shut(); load(true);
  }
  $('#adVisMsg').addEventListener('submit', (e) => { e.preventDefault(); send({ text: $('#vmText').value, btn: $('#vmBtn').value }); });
  $('#adVisMsg').addEventListener('input', (e) => { if (e.target.id === 'vmText') count(); });
  $('#adVisMsg').addEventListener('click', (e) => {
    const p = e.target.closest('[data-vpre]');
    if (p) pick(+p.dataset.vpre); else if (e.target.id === 'vmNo') shut(); else if (e.target.id === 'vmBack') send({ cancel: true });
  });
  function row(r, now) {
    const [label, cls, tip] = KIND[r.kind], open = Z.open.has(r.id), srv = srvName(r.srv);
    const who = r.name ? `<b>${esc(r.name)}</b>` : `<b>Visitor ${esc(r.id.slice(2, 6).toUpperCase())}</b>`;
    const sub = r.kind === 'signedout' ? `Same browser as ${esc(r.was)}` : srv ? esc(srv) : '';
    return `<tr><td>${who}${r.auto ? '<span class="badge" title="A helper or test browser, not a person. Left out of the totals.">automated</span>' : ''}${sub ? `<div class="muted vsub">${sub}</div>` : ''}${r.msg ? `<div class="muted vsub" title="${esc(r.msg.t)}">${GOT[r.msg.s]}</div>` : ''}</td>
      <td><span class="badge vk ${cls}" title="${tip}">${label}</span></td>
      <td title="${esc(when(r.last))}">${r.on ? '<span class="von">Online now</span>' : esc(ago(r.last, now))}<div class="muted vsub">${esc(when(r.last))}</div></td>
      <td class="r">${r.n}<div class="muted vsub vdur" title="Time with the site on screen and in use">${dur(r.ms)}${r.on ? ' so far' : ''}</div></td>
      <td>${r.pages.length ? esc(r.pages.slice(0, 2).map((x) => x[0]).join(', ')) + (r.pages.length > 2 ? ` <span class="muted">+${r.pages.length - 2}</span>` : '') : '<span class="muted">Not recorded</span>'}${r.did.length ? `<div class="muted vsub">${esc(r.did.slice(0, 2).map(([t, n]) => t + (n > 1 ? ' ×' + n : '')).join(', '))}</div>` : ''}</td>
      <td>${r.on ? '<span class="muted">Still here</span>' : whyHTML(r.why) || '<span class="muted">Not recorded</span>'}</td>
      <td><div class="acts">${r.auto ? '' : `<button class="small" data-vmsg="${esc(r.id)}">Message</button>`}<button class="small" data-vopen="${esc(r.id)}" aria-expanded="${open}">${open ? 'Hide' : 'Details'}</button></div></td></tr>`
      + (open ? `<tr class="vtimes"><td colspan="7"><div class="muted">${r.devices.map(esc).join(', ')}${r.from ? ` · came from ${esc(r.from)}` : ''}${r.land ? ` · opened ${esc(r.land)}` : ''}</div>${r.visits.map((v) => `<div>${esc(when(v.a))}${v.z - v.a >= 60e3 ? ` to ${esc(clock(v.z))}` : ''} <span class="muted">· ${dur(v.ms)} on the site</span> ${v.end ? `<span class="muted">· last seen: ${esc(v.end)}</span>` : ''}${v.why ? ` <span class="muted">· ${esc(v.why.t)}</span>` : ''}<div>${list(v.pages, secs)}${list(v.did, (n) => '×' + n)}${v.bad.map(([t, n]) => `<span class="vchp bad">⚠ ${esc(t)} <b>×${n}</b></span>`).join('')}</div>${v.err ? `<div class="muted">The error said: ${esc(v.err)}</div>` : ''}</div>`).join('')}${r.n > r.visits.length ? `<div class="muted">and ${r.n - r.visits.length} earlier</div>` : ''}</td></tr>` : '');
  }
  function paint() {
    const d = Z.data; if (!d) return;
    const s = d.stats, rows = d.rows;
    setHTML($('#adVisStats'), [[s.online, 'Online now'], [s.guest, 'Guests'], [s.none + s.signedout, 'Not signed in' + (s.signedout ? ` · ${s.signedout} known` : '')], [s.visits, 'Visits']]
      .map(([v, k]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join(''));
    setHTML($('#adVisSum'), bars('Likely why they left', `${d.sum.gone} visitors who left. Best guesses.`, d.sum.why, d.sum.gone, (x) => `${x.n} of ${d.sum.gone} people`)
      + bars('Pages used', `Of ${d.sum.people} visitors`, d.sum.pages, d.sum.people, (x) => `${x.n} people, ${secs(x.x)} in all`)
      + bars('Things done', `Of ${d.sum.people} visitors`, d.sum.did, d.sum.people, (x) => `${x.n} people, ${x.x} times in all`));
    setHTML($('#adVisTabs'), TABS.map(([k, t]) => `<button type="button" data-vkind="${k}" aria-pressed="${Z.kind === k}">${t} <span class="muted">${d.tabs[k]}</span></button>`).join('') + (rows.some((r) => !r.auto) ? `<button type="button" class="vall" data-vall>Message all ${rows.filter((r) => !r.auto).length}</button>` : ''));
    setHTML($('#adVisList'), rows.length ? `<table><thead><tr><th>Who</th><th>Type</th><th>Last here</th><th class="r">Visits</th><th>Used</th><th>Likely why they left</th><th></th></tr></thead><tbody>${rows.map((r) => row(r, d.now)).join('')}</tbody></table>${d.total > d.rows.length ? `<div class="muted" style="margin-top:8px">Showing the latest ${d.rows.length} of ${d.total}.</div>` : ''}`
      : `<div class="muted">${Z.q.trim() || Z.kind !== 'all' ? 'Nobody matches.' : 'No visits recorded yet.'}</div>`);
  }
  $('#adVis').addEventListener('click', (e) => {
    const k = e.target.closest('[data-vkind]'), o = e.target.closest('[data-vopen]');
    const m = e.target.closest('[data-vmsg]'), r = m && Z.data.rows.find((x) => x.id === m.dataset.vmsg);
    if (r) compose([r]);
    if (e.target.closest('[data-vall]')) compose(Z.data.rows.filter((x) => !x.auto));
    if (k) { Z.kind = k.dataset.vkind; paint(); load(true); }
    if (o) { const id = o.dataset.vopen; if (!Z.open.delete(id)) Z.open.add(id); paint(); }
  });
  $('#adVisDays').addEventListener('change', (e) => { Z.days = +e.target.value; load(true); });
  $('#adVisQ').addEventListener('input', (e) => { Z.q = e.target.value; clearTimeout(Z.wait); Z.wait = setTimeout(() => load(true), 250); });
  setHTML($('#adVisDays'), Object.entries(PERIOD).map(([d, t]) => `<option value="${d}">${t}</option>`).join(''));
})();
