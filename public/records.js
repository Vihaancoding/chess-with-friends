// SERVER RECORDS: the Hall of Fame page and the record announcements (loaded on demand by index.html).
// Uses the page's globals: $, api, esc, setHTML, show, view, stopLobby, stopGame, stopAdmin, stopTour, avImg, enterArchive, sfx.
(function () {
  const Z = (window.Records = { data: null, tab: 'all' });
  const DAY = 86400e3;
  const UNIT = {
    brilliant: (v) => [v, v === 1 ? 'brilliant move' : 'brilliant moves'], accuracy: (v) => [v.toFixed(1) + '%', 'accuracy'], blunders: (v) => [v, v === 1 ? 'blunder' : 'blunders'],
    mate: (v) => [v, v === 1 ? 'move to mate' : 'moves to mate'], streak: (v) => [v, 'wins in a row'], rating: (v) => [v, 'rating'], upset: (v) => ['+' + v, 'rating gap beaten'],
    longest: (v) => [v, 'moves'], competitive: (v) => [v, v === 1 ? 'lead change' : 'lead changes'], marathon: (v) => [v, v === 1 ? 'minute' : 'minutes'],
    closecall: (v) => [(v / 1000).toFixed(1) + ' s', 'left on the clock'], checks: (v) => [v, v === 1 ? 'check' : 'checks'],
  };
  const ICON = { brilliant: '!!', accuracy: '◎', blunders: '??', mate: '#', streak: '🔥', rating: '★', upset: '⚡', longest: '↔', competitive: '⇄', marathon: '⏱', closecall: '⏳', checks: '+' };
  const when = (t) => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const day = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const span = (ms) => { const d = Math.floor(ms / DAY), h = Math.floor(ms / 3600e3), m = Math.max(1, Math.round(ms / 60e3)); return d >= 1 ? `${d} day${d === 1 ? '' : 's'}` : h >= 1 ? `${h} hour${h === 1 ? '' : 's'}` : `${m} minute${m === 1 ? '' : 's'}`; };
  const valHTML = (cat, v) => { const [n, u] = UNIT[cat](v); return `<b class="rcv">${esc(String(n))}</b><span class="rcu">${esc(u)}</span>`; };
  // the title's records, from the World Championship (lib/wc.js records())
  const titleRecs = (wc) => {
    const r = wc.records || {}, row = (t, x, v) => (x ? `<div class="rcwr rctr"><span class="rci">👑</span><b class="rctl">${t}</b>${who(x.name)}<span class="muted">${v}</span></div>` : '');
    const h = row('Most titles', r.titles, r.titles && `${r.titles.n}`) + row('Longest reign', r.reign, r.reign && ((x) => `${x} day${x === 1 ? '' : 's'}`)(Math.max(1, Math.round(r.reign.ms / 86400e3)))) + row('Most title defences', r.defences, r.defences && `${r.defences.n}`) + row('Most wins over a reigning Champion', r.beats, r.beats && `${r.beats.n}`);
    return h ? `<h2 class="rch2">Title records</h2><div class="rcwall">${h}</div>` : '';
  };
  const who = (name) => `<span class="who">${avImg(name, 24)}<span class="plink" data-name="${esc(name)}">${esc(name)}</span></span>`;
  const whoOf = (e) => (e.vs ? `<span class="rcpair">${who(e.name)}<span class="muted">vs</span>${who(e.vs)}</span>` : who(e.name));   // game records belong to both players
  const nm = (e) => (e.vs ? `${e.name} vs ${e.vs}` : e.name);

  // ---------------------------------------------------------------- the Hall of Fame
  Z.enter = async function () {
    stopLobby(); stopGame(); stopAdmin(); if (typeof stopTour === 'function') stopTour(); if (typeof stopRivals === 'function') stopRivals(); if (window.Lounge) Lounge.stop();
    view = 'records'; gameCode = null; setUrl('/?records'); show('records');
    document.title = 'Hall of Fame · Chess';
    const el = $('#records');
    if (!$('#rcHome')) el.innerHTML = `<div id="rcHome"><header class="rchead"><div><h1 class="ptitle">Hall of Fame</h1><div class="muted rcsub">Server records, set in real games. Brilliant moves, blunders and accuracy are checked by Stockfish twice, in two different browsers, before they count.</div></div><div class="lbtabs" id="rcTabs"></div></header><div id="rcGrid" class="rcgrid"></div><div id="rcFeed"></div></div>`;
    if (!Z.data) setHTML($('#rcGrid'), '<div class="muted">Loading…</div>');
    else Z.paint();
    window.scrollTo(0, 0);
    const [r, w] = await Promise.all([api('records_get'), api('wc_get')]);
    if (view !== 'records') return;
    Z.wc = w.ok ? w : null;
    if (!r.ok) { setHTML($('#rcGrid'), `<div class="muted">${esc(r.error || 'Could not load the records.')}</div>`); return; }
    Z.data = r; Z.paint();
  };
  Z.paint = function () {
    const d = Z.data; if (!d || !$('#rcGrid')) return;
    const s = d.season, left = s.left > DAY ? `${Math.ceil(s.left / DAY)} days left` : `${Math.max(1, Math.ceil(s.left / 3600e3))} hours left`;
    setHTML($('#rcTabs'), `<button data-rct="all" class="${Z.tab === 'all' ? 'on' : ''}">All time</button><button data-rct="sea" class="${Z.tab === 'sea' ? 'on' : ''}">Season ${s.no}</button>`);
    const rows = Z.tab === 'all' ? d.all : d.sea;
    const intro = Z.tab === 'sea' ? `<div class="rcnote muted">Season ${s.no}: ${esc(day(s.start))} to ${esc(day(s.end))} (${esc(left)}). Season records start again each ${s.len === 'month' ? 'month' : `${s.len} days`}; all-time records never reset.</div>` : '';
    setHTML($('#rcGrid'), intro + rows.map((x) => {
      const r = x.rec;
      if (!r) return `<div class="rccard fx-${x.fx} empty"><div class="rcl"><span class="rci">${esc(ICON[x.cat])}</span>${esc(x.label)}</div><div class="rcnone muted">No record yet. ${x.hi ? 'Set the first one.' : 'Be the first.'}</div></div>`;
      const p = r.prev;
      return `<div class="rccard fx-${x.fx}"><div class="rcl"><span class="rci">${esc(ICON[x.cat])}</span>${esc(x.label)}</div>
        <div class="rcval">${valHTML(x.cat, r.val)}</div>
        <div class="rcwho">${whoOf(r)}<span class="muted">${esc(day(r.at))}${r.cat2 ? ` · ${esc(r.cat2)}` : ''}</span></div>
        <div class="rcprev muted">${p ? `Previous: ${esc(nm(p))}, ${esc(UNIT[x.cat](p.val).join(' '))}.${p.held >= 60e3 ? ` It stood for ${esc(span(p.held))}.` : ''}` : 'The first holder.'}</div>
        ${r.game ? `<button class="small rcgo" data-rcg="${esc(r.game)}">Watch the game</button>` : ''}</div>`;
    }).join(''));
    const wc = Z.wc, wall = wc && wc.reigns && wc.reigns.length ? `<h2 class="rch2">Champions wall</h2><div class="rcwall">${wc.reigns.map((r) => `<div class="rcwr${r.to ? '' : ' now'}"><span class="rci">🏆</span>${who(r.name)}<span class="muted">${esc(day(r.from))} to ${r.to ? esc(day(r.to)) : 'now'} · ${r.defences || 0} defence${r.defences === 1 ? '' : 's'}${r.beat ? ` · ${r.vacant ? 'won the vacant title against' : 'won it from'} ${esc(r.beat)}` : ''}</span></div>`).join('')}<button class="small" type="button" data-rcwc="1">World Championship</button></div>${titleRecs(wc)}` : '';
    const past = Z.tab === 'sea' && d.past.length ? `<h2 class="rch2">Past seasons</h2>${d.past.map((p) => `<div class="rcpast"><b>Season ${p.no}</b> <span class="muted">${esc(day(p.start))} to ${esc(day(p.end))}</span><div class="rcpastl">${p.recs.map((r) => `<span>${esc(r.label)}: <b>${esc(nm(r))}</b> (${esc(UNIT[r.cat](r.val).join(' '))})</span>`).join('')}</div></div>`).join('')}` : '';
    const feed = d.feed.length ? `<h2 class="rch2">Latest records broken</h2><div class="rcfeed">${d.feed.map((f) => `<div class="rcfrow fx-${f.cat === 'blunders' ? 'blunder' : f.cat === 'streak' ? 'fire' : 'gold'}"><span class="rci">${esc(ICON[f.cat])}</span><div><b>${esc(f.scope === 'all' ? 'Server record' : 'Season record')}: ${esc(f.label)}</b><div class="muted">${esc(f.text)}</div></div><span class="muted rcft">${esc(when(f.at))}</span>${f.game ? `<button class="small" data-rcg="${esc(f.game)}">Game</button>` : ''}</div>`).join('')}</div>` : '';
    setHTML($('#rcFeed'), wall + past + feed);
  };
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-rcwc]')) { enterWc(); return; }
    const t = e.target.closest('#records [data-rct]'); if (t) { Z.tab = t.dataset.rct; Z.paint(); return; }
    const g = e.target.closest('#records [data-rcg], #recfx [data-rcg]'); if (g) { Z.close(); enterArchive(g.dataset.rcg, { back: view === 'records' ? 'records' : null }); return; }
    const h = e.target.closest('#recfx [data-rchall]'); if (h) { Z.close(); Z.enter(); return; }
    if (e.target.closest('#recfx')) Z.close();
  });

  // ---------------------------------------------------------------- the announcement
  // Big and brief, then gone: gold and lit pieces for brilliant moves and the other records, fire and a counter for a
  // streak, a red alert with falling pieces for blunders. Never shown over your own game (index.html makes it a toast there).
  let timer = null, q = [];
  Z.close = function () { clearTimeout(timer); const o = $('#recfx'); if (!o) return; o.classList.add('out'); setTimeout(() => { o.remove(); const n = q.shift(); if (n) Z.announce(n); }, 260); };
  const PIECES = ['wQ', 'wK', 'wN', 'wB', 'wR', 'bQ', 'bN', 'bB'];
  const bits = (fx) => {
    if (fx === 'blunder') return Array.from({ length: 14 }, (_, i) => `<img class="rcfall" src="/piece/cburnett/${PIECES[i % PIECES.length]}.svg" alt="" style="left:${(i * 7.3 + 3) % 96}%;animation-delay:${(i % 7) * 0.16}s;animation-duration:${1.6 + (i % 4) * 0.35}s;--rot:${(i % 2 ? 1 : -1) * (160 + i * 23)}deg">`).join('');
    if (fx === 'fire') return Array.from({ length: 16 }, (_, i) => `<i class="rcflame" style="left:${(i * 6.4 + 2) % 98}%;animation-delay:${(i % 8) * 0.12}s;animation-duration:${1.1 + (i % 3) * 0.3}s"></i>`).join('');
    return Array.from({ length: 6 }, (_, i) => `<img class="rclit" src="/piece/cburnett/${PIECES[i]}.svg" alt="" style="left:${8 + i * 16.5}%;animation-delay:${i * 0.12}s">`).join('');
  };
  Z.announce = function (e) {
    if ($('#recfx')) { q = [...q.filter((x) => x.cat !== e.cat), e].slice(-3); return; }
    const o = document.createElement('div'); o.id = 'recfx'; o.className = `recfx fx-${String(e.fx).replace(/\W/g, '')}`; o.setAttribute('role', 'alert'); o.setAttribute('aria-live', 'assertive');
    const prev = e.prev ? `Previous record: ${esc(nm(e.prev))}, ${esc(UNIT[e.cat](e.prev.val).join(' '))}` : 'The first record in this category';
    o.innerHTML = `<div class="rcbits" aria-hidden="true">${bits(e.fx)}</div>
      <div class="rcbox"><div class="rchd">${esc(e.head)}</div><div class="rctt">${esc(e.title)}</div>
        <div class="rcbig">${e.fx === 'fire' ? `<b class="rcv" id="rcCount">${e.prev ? +e.prev.val || 0 : 0}</b><span class="rcu">${esc(UNIT[e.cat](e.val)[1])}</span>` : valHTML(e.cat, e.val)}</div>
        <div class="rcname">${avImg(e.name, 32)}<b>${esc(e.name)}</b>${e.vs ? `<span class="muted">vs</span>${avImg(e.vs, 32)}<b>${esc(e.vs)}</b>` : ''}</div>
        ${e.fx === 'blunder' ? `<div class="rcjoke">${esc(e.text.split('. ').slice(-1)[0])}</div>` : ''}
        <div class="rcmeta">${prev} · ${esc(when(e.at))}</div>
        <div class="rcacts">${e.game ? `<button class="small primary" data-rcg="${esc(e.game)}">Watch the game</button>` : ''}<button class="small" data-rchall="1">Hall of Fame</button></div></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add('in'));
    if (e.fx === 'fire') {                                                     // the streak counts up to the new record
      const el = $('#rcCount'), from = e.prev ? e.prev.val : 0, to = e.val, t0 = performance.now(), dur = 1400;
      const step = (t) => { const k = Math.min(1, (t - t0 - 450) / dur); if (el.isConnected) { el.textContent = Math.round(from + (to - from) * (k <= 0 ? 0 : k >= 1 ? 1 : 1 - 2 ** (-10 * k))); if (k < 1) requestAnimationFrame(step); } };
      requestAnimationFrame(step);
    }
    try { sfx(e.fx === 'blunder' ? 'end' : 'challenge'); } catch {}
    timer = setTimeout(Z.close, 8000);
  };
  if (Z.pending) { const p = Z.pending; Z.pending = null; Z.announce(p); }
})();
