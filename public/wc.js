// WORLD CHAMPIONSHIP: the page (current cycle, title match, Champions wall). Loaded on demand by index.html.
// Uses the page's globals: $, api, esc, setHTML, show, view, user, stopLobby, stopGame, stopAdmin, stopTour, avImg, enterArchive, enterGame, enterTours.
(function () {
  const Z = (window.WcPage = { data: null, timer: 0 });
  const DAY = 86400e3;
  const day = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const when = (t) => new Date(t).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const left = (ms) => { if (ms <= 0) return 'now'; const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / 3600e3), m = Math.ceil((ms % 3600e3) / 60e3); return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`; };
  const pts = (x) => { const w = Math.floor(x), h = x - w >= 0.5; return w ? `${w}${h ? '½' : ''}` : h ? '½' : '0'; };
  const who = (n, size = 24) => `<span class="who">${avImg(n, size)}<span class="plink" data-name="${esc(n)}">${esc(n)}</span></span>`;
  const TROPHY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>';

  Z.enter = function () {
    stopLobby(); stopGame(); stopAdmin(); if (typeof stopTour === 'function') stopTour(); if (typeof stopRivals === 'function') stopRivals(); if (window.Lounge) Lounge.stop();
    view = 'wcpage'; gameCode = null; history.replaceState(null, '', '/?wc'); show('wcpage');
    document.title = 'World Championship · Chess';
    if (!Z.data) $('#wcpage').innerHTML = '<h1 class="ptitle">World Championship</h1><div class="muted">Loading…</div>';
    window.scrollTo(0, 0);
    Z.load();
    clearInterval(Z.timer); Z.timer = setInterval(() => { if (view !== 'wcpage') return clearInterval(Z.timer); if (!document.hidden) Z.load(); }, 15000);
  };
  Z.load = async function () {
    const r = await api('wc_get');
    if (view !== 'wcpage') return;
    if (!r.ok) { setHTML($('#wcpage'), `<h1 class="ptitle">World Championship</h1><div class="muted">${esc(r.error || 'Could not load the championship.')}</div>`); return; }
    Z.data = r; Z.paint();
  };

  function champCard(d) {
    if (!d.champ) return `<section class="wc-champ vacant"><div class="wc-tro">${TROPHY}</div><div><div class="wc-k">World Champion</div><div class="wc-name muted">The title is vacant</div><div class="muted">The first title match decides it.</div></div></section>`;
    const c = d.champ, days = Math.max(1, Math.round((d.now - c.since) / DAY));
    return `<section class="wc-champ"><div class="wc-tro">${TROPHY}</div><div><div class="wc-k">World Champion</div>
      <div class="wc-name">${who(c.name, 40)}</div>
      <div class="muted">Champion since ${esc(day(c.since))} (${days} day${days === 1 ? '' : 's'}) · ${c.defences || 0} title defence${c.defences === 1 ? '' : 's'}</div></div></section>`;
  }

  function cycleCard(d) {
    const c = d.cycle; if (!c) return '';
    const head = `<h2 class="ph"><span>Cycle #${c.no}</span><span class="muted wc-ph">${c.phase === 'qualify' ? 'The Candidates' : c.phase === 'match' ? 'Title match' : 'Finished'}</span></h2>`;
    if (c.phase === 'qualify') {
      const t = d.tour, open = t && t.phase === 'signup';
      return `<section class="panel wc-cycle">${head}
        <p>${open ? `Sign up for the Candidates: a knockout (best-of-3 matches, ${esc(tcText(d.cfg.qualTc))}). Its winner ${d.champ ? `challenges ${who(d.champ.name)} for the title` : 'and runner-up play for the vacant title'}.` : 'The Candidates are being played.'}</p>
        ${open ? `<div class="wc-row"><span class="muted">${t.n} signed up · starts ${esc(when(c.signupEnd))} (in ${esc(left(c.signupEnd - d.now))})</span></div>` : ''}
        ${d.champ && user && d.champ.name === user.name ? '<div class="muted">You are the Champion: you wait for the winner in the title match.</div>' : ''}
        <button class="primary" type="button" data-wctour="${esc(c.tour)}">${open ? 'Sign up for the Candidates' : 'Follow the Candidates'}</button></section>`;
    }
    if (c.phase === 'match' && c.match) return `<section class="panel wc-cycle">${head}${matchBoard(d, c.match, d.match)}</section>`;
    const r = c.result || {};
    const out = r.cancelled ? `<p>${esc(r.cancelled)}</p>` : `<p><b>${who(r.winner)}</b> ${r.retained ? 'kept the title' : 'won the title'}, ${esc(pts((r.score || {})[r.winner] || 0))}-${esc(pts((r.score || {})[r.loser] || 0))} against ${who(r.loser)}${r.why === 'deadline' ? ' (decided at the deadline)' : r.why === 'retains' ? ' (a level match: the Champion keeps the title)' : r.why === 'armageddon' ? ' (in Armageddon)' : ''}.</p>`;
    return `<section class="panel wc-cycle">${head}${out}<div class="muted">The next cycle opens ${esc(when(d.next))} (in ${esc(left(d.next - d.now))}).</div>
      ${user && user.admin ? '<button class="small" type="button" data-wcstart="1">Start the next cycle now</button>' : ''}</section>`;
  }

  function matchBoard(d, M, m) {
    const sc = (m && m.score) || {}, games = (m && m.games) || [], n = d.cfg.n;
    const a = sc[M.champ] || 0, b = sc[M.challenger] || 0, lead = a > b ? M.champ : b > a ? M.challenger : null;
    const side = (name, role) => `<div class="wc-side${lead === name ? ' lead' : ''}"><div class="wc-role">${role}</div>${who(name, 36)}<div class="wc-pts">${esc(pts(sc[name] || 0))}</div></div>`;
    const slots = Array.from({ length: Math.max(n, games.length + (m && m.live ? 1 : 0)) }, (_, i) => {
      const g = games[i];
      if (g) {
        const res = g.win ? (g.win === M.champ ? '1-0' : '0-1') : '½-½';
        return `<li class="wc-g"><span class="wc-gn">Game ${i + 1}${g.arma ? ' (Armageddon)' : ''}</span><span class="wc-gw">${esc(g.w)} (white)</span><b class="wc-gr">${g.win ? `${esc(g.win)} won` : 'Draw'}</b>${g.id ? `<button class="small" type="button" data-wcg="${esc(g.id)}">Replay</button>` : '<span></span>'}</li>`;
      }
      if (i === games.length && m && m.live) return `<li class="wc-g live"><span class="wc-gn">Game ${i + 1}</span><span class="wc-gw">${esc(m.players.w.name)} (white) · move ${Math.ceil(m.moves / 2)}</span><b class="wc-gr"><span class="wc-dot"></span>Live</b><button class="small primary" type="button" data-wcwatch="${esc(M.code)}">Watch</button></li>`;
      return `<li class="wc-g todo"><span class="wc-gn">Game ${i + 1}</span><span class="muted">To be played</span><span></span><span></span></li>`;
    }).join('');
    const mine = user && (user.name === M.champ || user.name === M.challenger);
    return `<div class="wc-board">${side(M.champ, M.vacant ? 'Candidates finalist' : 'Champion')}<div class="wc-vs">vs</div>${side(M.challenger, M.vacant ? 'Candidates winner' : 'Challenger')}</div>
      <dl class="wc-facts"><div><dt>Format</dt><dd>Best of ${n}, first to ${n / 2}½</dd></div><div><dt>If level</dt><dd>${M.vacant ? 'Armageddon decides' : `${esc(M.champ)} keeps the title`}</dd></div><div><dt>Clock</dt><dd>${esc(tcText(d.cfg.tc))}</dd></div><div><dt>Deadline</dt><dd>${esc(when(M.end))} <span class="muted">(${esc(left(M.end - d.now))})</span></dd></div></dl>
      <ol class="wc-games">${slots}</ol>
      ${mine ? `<button class="primary" type="button" data-wcwatch="${esc(M.code)}">Go to your title match</button>` : ''}`;
  }

  function wall(d) {
    if (!d.reigns.length) return '';
    return `<section class="panel"><h2 class="ph"><span>Champions wall</span></h2><table class="wc-wall"><thead><tr><th>Champion</th><th>Reign</th><th class="r">Days</th><th class="r">Defences</th><th>Took the title</th></tr></thead><tbody>
      ${d.reigns.map((r) => `<tr${r.to ? '' : ' class="now"'}><td>${who(r.name)}</td><td>${esc(day(r.from))} to ${r.to ? esc(day(r.to)) : '<b>now</b>'}</td><td class="r">${Math.max(1, Math.round(((r.to || d.now) - r.from) / DAY))}</td><td class="r">${r.defences || 0}</td><td><span class="wc-took">${r.beat ? `<span class="muted">${r.vacant ? 'vacant, beat' : 'from'}</span>${who(r.beat)}` : ''}${r.game ? `<button class="small" type="button" data-wcg="${esc(r.game)}">Game</button>` : ''}</span></td></tr>`).join('')}
    </tbody></table></section>`;
  }
  const tcText = (tc) => (tc ? `${tc.base / 60} min${tc.inc ? ` + ${tc.inc} s` : ''}${tc.stage ? `, then +${tc.stage.add / 60} min after move ${tc.stage.at} and ${tc.stage.inc} s a move` : ''}` : 'no clock');

  Z.paint = function () {
    const d = Z.data; if (!d) return;
    setHTML($('#wcpage'), `<header class="wc-head"><h1 class="ptitle">World Championship</h1><p class="muted">One title for the whole server. Every ${d.cfg.cycleDays} days the Candidates decide a Challenger, who plays the Champion in a best-of-${d.cfg.n} title match.</p></header>
      ${champCard(d)}${cycleCard(d)}${wall(d)}`);
  };
  document.addEventListener('click', async (e) => {
    if (view !== 'wcpage') return;
    const t = e.target.closest('[data-wctour]'); if (t) return enterTours(t.dataset.wctour);
    const g = e.target.closest('[data-wcg]'); if (g) return enterArchive(g.dataset.wcg, {});
    const w = e.target.closest('[data-wcwatch]'); if (w) return enterGame(w.dataset.wcwatch);
    if (e.target.closest('[data-wcstart]')) { const r = await api('admin_wc_start'); if (r.ok) { Z.data = r; Z.paint(); } }
  });
})();
