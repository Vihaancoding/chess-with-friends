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
    if (!Z.data) { $('#wcpage').innerHTML = '<h1 class="ptitle">World Championship</h1><div class="muted">Loading…</div>'; ED.for = null; }
    window.scrollTo(0, 0);
    Z.load();
    clearInterval(Z.timer); Z.timer = setInterval(() => { if (view !== 'wcpage') return clearInterval(Z.timer); if (!document.hidden) Z.load(); }, 15000);
  };
  Z.load = async function () {
    const r = await api('wc_get');
    if (view !== 'wcpage') return;
    if (!r.ok) { ED.for = null; setHTML($('#wcpage'), `<h1 class="ptitle">World Championship</h1><div class="muted">${esc(r.error || 'Could not load the championship.')}</div>`); return; }
    Z.data = r; Z.paint();
  };

  function champCard(d) {
    if (!d.champ) return `<section class="wc-champ vacant"><div class="wc-tro">${TROPHY}</div><div><div class="wc-k">World Champion</div><div class="wc-name muted">The title is vacant</div><div class="muted">The first title match decides it.</div></div></section>`;
    const c = d.champ, days = Math.max(1, Math.round((d.now - c.since) / DAY));
    return `<section class="wc-champ"><div class="wc-tro">${TROPHY}</div><div><div class="wc-k">World Champion</div>
      <div class="wc-name">${who(c.name, 40)}</div>
      <div class="muted">Champion since ${esc(day(c.since))} (${days} day${days === 1 ? '' : 's'}) · ${c.defences || 0} title defence${c.defences === 1 ? '' : 's'}</div>${user && user.name.toLowerCase() === c.name.toLowerCase() ? '<button class="small primary wc-cbtn" type="button" data-wcedit="1">Draw your king and set your board</button>' : ''}</div></section>`;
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
      ${d.reigns.map((r) => `<tr${r.to ? '' : ' class="now"'}><td><span class="wc-wn">${who(r.name)}<img class="wc-kth" data-wck="${esc(r.name)}" data-at="${esc((d.perks[r.name] || {}).kingAt || 0)}" alt="" title="${esc(r.name)}'s king">${user && user.admin && (d.perks[r.name] || {}).kingAt ? `<button class="small" type="button" data-wckrm="${esc(r.name)}" title="Take this drawing down">Remove drawing</button>` : ''}</span></td><td>${esc(day(r.from))} to ${r.to ? esc(day(r.to)) : '<b>now</b>'}</td><td class="r">${Math.max(1, Math.round(((r.to || d.now) - r.from) / DAY))}</td><td class="r">${r.defences || 0}</td><td><span class="wc-took">${r.beat ? `<span class="muted">${r.vacant ? 'vacant, beat' : 'from'}</span>${who(r.beat)}` : ''}${r.game ? `<button class="small" type="button" data-wcg="${esc(r.game)}">Game</button>` : ''}</span></td></tr>`).join('')}
    </tbody></table></section>`;
  }
  const tcText = (tc) => (tc ? `${tc.base / 60} min${tc.inc ? ` + ${tc.inc} s` : ''}${tc.stage ? `, then +${tc.stage.add / 60} min after move ${tc.stage.at} and ${tc.stage.inc} s a move` : ''}` : 'no clock');

  // the Champion's perks: coronation, Championship points, Beat the Champion, records
  function coronCard(d) {
    const c = d.coron; if (!c) return '';
    return `<section class="wc-coron"><img class="wc-kimg" data-wck="${esc(c.name)}" data-at="${esc(d.perks[c.name] ? d.perks[c.name].kingAt : 0)}" alt="${esc(c.name)}'s king"><div><div class="wc-k">${c.defence ? 'Title defended' : 'Coronation'}</div>
      <div class="wc-cn">${who(c.name)}'s king is on every board on the server</div><div class="muted">${esc(left(c.until - d.now))} left. Anyone can switch it off in Board, pieces &amp; sounds.</div></div></section>`;
  }
  function recordsCard(d) {
    const r = d.records || {}, cell = (t, x, v) => `<div class="wc-rec"><div class="wc-role">${t}</div>${x ? `${who(x.name)}<b>${v}</b>` : '<span class="muted">No one yet</span>'}</div>`;
    return `<section class="panel"><h2 class="ph"><span>Title records</span></h2><div class="wc-recs">
      ${cell('Most titles', r.titles, r.titles && `${r.titles.n} title${r.titles.n === 1 ? '' : 's'}`)}
      ${cell('Longest reign', r.reign, r.reign && `${((x) => `${x} day${x === 1 ? '' : 's'}`)(Math.max(1, Math.round(r.reign.ms / DAY)))}`)}
      ${cell('Most defences', r.defences, r.defences && `${r.defences.n}`)}
      ${cell('Most wins over a Champion', r.beats, r.beats && `${r.beats.n}`)}</div></section>`;
  }
  function boards(d) {
    const pts = d.points || [], bts = d.beats || [];
    const list = (L, unit, empty) => L.length ? `<ol class="wc-lb">${L.slice(0, 10).map((x, i) => `<li><span class="wc-rk">${i + 1}</span>${who(x.name)}<b>${x.n}${unit}</b></li>`).join('')}</ol>` : `<div class="muted">${empty}</div>`;
    const log = (d.beatLog || []).slice(0, 5).map((x) => `<li>${who(x.name)}<span class="muted">beat ${esc(x.champ)} · ${esc(day(x.at))}</span>${x.game ? `<button class="small" type="button" data-wcg="${esc(x.game)}">Game</button>` : ''}</li>`).join('');
    return `<div class="wc-two"><section class="panel"><h2 class="ph"><span>Championship points</span></h2><p class="muted wc-note">${d.cfg.candWin} for every Candidates match won, ${d.cfg.candFinal} more for reaching the final. Separate from your rating.</p>${list(pts, ' pts', 'Points are given when the Candidates finish.')}</section>
      <section class="panel"><h2 class="ph"><span>Beat the Champion</span></h2><p class="muted wc-note">Win a rated game against the reigning Champion and you get the badge. Every win counts.</p>${list(bts, '×', d.champ ? `Nobody has beaten ${esc(d.champ.name)} yet.` : 'There is no Champion yet.')}${log ? `<ul class="wc-log">${log}</ul>` : ''}</section></div>`;
  }

  // ----- the Champion's editor: their board and their king (kept out of the 15 s repaint, so a drawing isn't lost) -----
  const PAL = ['#1b1b1b', '#ffffff', '#f7c631', '#e5534b', '#4b8ef0', '#81b64c', '#a66ee8', '#f08c3c'];
  const KG = 200;                                          // the drawing is KG x KG pixels
  const ED = { for: null, color: '#1b1b1b', size: 8, erase: false, undo: [], drawing: false };
  function editor(d) {
    const el = $('#wcEdit'); if (!el) return;
    const mine = d.champ && user && d.champ.name.toLowerCase() === user.name.toLowerCase();
    if (!mine) { el.innerHTML = ''; ED.for = null; return; }
    if (ED.for === d.champ.name) return;
    ED.for = d.champ.name; ED.undo = [];
    const p = d.perks[d.champ.name] || {}, b = p.board || { name: `${d.champ.name}'s Board`, l: '#f3e7c4', d: '#b8862f' };
    el.innerHTML = `<section class="panel wc-edit"><h2 class="ph"><span>Your Champion's perks</span><span class="muted wc-ph">Only you can change these</span></h2>
      <div class="wc-ed2">
        <div><h3>Your board</h3><p class="muted wc-note">Used in every game you play as Champion, for you, your opponent and everyone watching.</p>
          <label class="wc-lab">Name<input id="wcbName" maxlength="32" value="${esc(b.name)}"></label>
          <div class="wc-cols"><label class="wc-lab">Light squares<input type="color" id="wcbL" value="${esc(b.l)}"></label><label class="wc-lab">Dark squares<input type="color" id="wcbD" value="${esc(b.d)}"></label></div>
          <div class="wc-mini" id="wcbPrev"></div>
          <button class="primary" type="button" id="wcbSave">Save board</button> <span class="muted" id="wcbMsg"></span></div>
        <div><h3>Your king</h3><p class="muted wc-note">Draw the king your games are played with. For ${d.cfg.coronDays} days after you win the title (${d.cfg.coronDefDays} after a defence) it is on every board on the server.</p>
          <div class="wc-pad"><canvas id="wcCanvas" width="${KG}" height="${KG}" aria-label="Drawing pad for your king"></canvas><div class="wc-guide" aria-hidden="true"></div></div>
          <div class="wc-tools"><div class="wc-pal">${PAL.map((c) => `<button type="button" class="wc-sw${c === ED.color ? ' on' : ''}" data-wcc="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}<input type="color" id="wcCol" value="${ED.color}" aria-label="Any colour"></div>
            <div class="wc-tb"><button type="button" class="small${ED.size === 4 ? ' on' : ''}" data-wcs="4">Thin</button><button type="button" class="small${ED.size === 8 ? ' on' : ''}" data-wcs="8">Medium</button><button type="button" class="small${ED.size === 16 ? ' on' : ''}" data-wcs="16">Thick</button>
              <button type="button" class="small" data-wce="1">Eraser</button><button type="button" class="small" data-wcu="1">Undo</button><button type="button" class="small" data-wcx="1">Clear</button></div></div>
          <div class="wc-kprev"><span class="muted">On the board:</span><span class="wc-kp l"><img id="wcKw" class="wck w" alt="as white"></span><span class="wc-kp d"><img id="wcKb" class="wck b" alt="as black"></span></div>
          <button class="primary" type="button" id="wckSave">Save my king</button> <span class="muted" id="wckMsg"></span></div>
      </div></section>`;
    const cv = $('#wcCanvas'), cx = cv.getContext('2d');
    if (p.kingAt) api('wc_king', { name: d.champ.name }).then((r) => { if (!r.ok) return; const im = new Image(); im.onload = () => { if (ED.undo.length) return; cx.drawImage(im, 0, 0, KG, KG); prevKing(); }; im.src = r.img; });
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * KG / r.width, (e.clientY - r.top) * KG / r.height]; };
    cv.addEventListener('pointerdown', (e) => {
      e.preventDefault(); cv.setPointerCapture(e.pointerId); ED.undo.push(cx.getImageData(0, 0, KG, KG)); if (ED.undo.length > 40) ED.undo.shift();
      ED.drawing = true; const [x, y] = pos(e); cx.globalCompositeOperation = ED.erase ? 'destination-out' : 'source-over';
      cx.strokeStyle = cx.fillStyle = ED.color; cx.lineWidth = ED.size; cx.lineCap = cx.lineJoin = 'round';
      cx.beginPath(); cx.arc(x, y, ED.size / 2, 0, Math.PI * 2); cx.fill(); cx.beginPath(); cx.moveTo(x, y);
    });
    cv.addEventListener('pointermove', (e) => { if (!ED.drawing) return; const [x, y] = pos(e); cx.lineTo(x, y); cx.stroke(); });
    const end = () => { if (ED.drawing) { ED.drawing = false; prevKing(); } };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    const prevBoard = () => { const l = $('#wcbL').value, k = $('#wcbD').value; $('#wcbPrev').innerHTML = Array.from({ length: 16 }, (_, i) => `<i style="background:${((i >> 2) + i) % 2 ? k : l}"></i>`).join(''); };
    $('#wcbL').addEventListener('input', prevBoard); $('#wcbD').addEventListener('input', prevBoard); prevBoard();
    $('#wcCol').addEventListener('input', (e) => pick(e.target.value));
    $('#wcbSave').addEventListener('click', async () => {
      const r = await api('wc_perks_save', { board: { name: $('#wcbName').value, l: $('#wcbL').value, d: $('#wcbD').value } });
      $('#wcbMsg').textContent = r.ok ? 'Saved. Your next games use it.' : r.error || 'Could not save.'; if (r.ok) { Z.data = r; paintMain(); }
    });
    $('#wckSave').addEventListener('click', async () => {
      if (blank()) { $('#wckMsg').textContent = 'Draw your king first.'; return; }
      const r = await api('wc_perks_save', { king: cv.toDataURL('image/png') });
      $('#wckMsg').textContent = r.ok ? 'Saved. Your king is on the board.' : r.error || 'Could not save.'; if (r.ok) { Z.data = r; paintMain(); }
    });
    prevKing();
  }
  function blank() { const a = $('#wcCanvas').getContext('2d').getImageData(0, 0, KG, KG).data; for (let i = 3; i < a.length; i += 4) if (a[i]) return false; return true; }
  function prevKing() { const u = $('#wcCanvas').toDataURL('image/png'); $('#wcKw').src = u; $('#wcKb').src = u; }
  function pick(c) { ED.color = c; ED.erase = false; document.querySelectorAll('[data-wcc]').forEach((b) => b.classList.toggle('on', b.dataset.wcc === c)); document.querySelector('[data-wce]').classList.remove('on'); }
  document.addEventListener('click', (e) => {
    if (view !== 'wcpage' || !e.target.closest('#wcEdit')) return;
    const c = e.target.closest('[data-wcc]'); if (c) return pick(c.dataset.wcc);
    const z = e.target.closest('[data-wcs]'); if (z) { ED.size = +z.dataset.wcs; document.querySelectorAll('[data-wcs]').forEach((b) => b.classList.toggle('on', b === z)); return; }
    if (e.target.closest('[data-wce]')) { ED.erase = !ED.erase; e.target.closest('[data-wce]').classList.toggle('on', ED.erase); return; }
    const cx = $('#wcCanvas').getContext('2d');
    if (e.target.closest('[data-wcu]')) { const u = ED.undo.pop(); if (u) { cx.putImageData(u, 0, 0); prevKing(); } return; }
    if (e.target.closest('[data-wcx]')) { ED.undo.push(cx.getImageData(0, 0, KG, KG)); cx.clearRect(0, 0, KG, KG); prevKing(); }
  });
  // drawn kings in the page (coronation card, the wall): fetched once each
  const KIMG = {};
  function fillKings() {
    document.querySelectorAll('#wcMain img[data-wck]').forEach(async (im) => {
      const n = im.dataset.wck, at = +im.dataset.at; if (!at) { im.remove(); return; }
      const k = n.toLowerCase() + ':' + at;
      if (!KIMG[k]) KIMG[k] = api('wc_king', { name: n }).then((r) => (r.ok ? r.img : null));
      const src = await KIMG[k]; if (src) im.src = src; else im.remove();
    });
  }

  function paintMain() {
    const d = Z.data; if (!d) return;
    setHTML($('#wcMain'), `<header class="wc-head"><h1 class="ptitle">World Championship</h1><p class="muted">One title for the whole server. Every ${d.cfg.cycleDays} days the Candidates decide a Challenger, who plays the Champion in a best-of-${d.cfg.n} title match.</p></header>
      ${champCard(d)}${coronCard(d)}${cycleCard(d)}${boards(d)}${recordsCard(d)}${wall(d)}`);
    fillKings();
  }
  Z.paint = function () {
    const d = Z.data; if (!d) return;
    if (!$('#wcMain')) $('#wcpage').innerHTML = '<div id="wcMain"></div><div id="wcEdit"></div>';
    paintMain(); editor(d);
  };
  document.addEventListener('click', async (e) => {
    if (view !== 'wcpage') return;
    const t = e.target.closest('[data-wctour]'); if (t) return enterTours(t.dataset.wctour);
    const g = e.target.closest('[data-wcg]'); if (g) return enterArchive(g.dataset.wcg, {});
    const w = e.target.closest('[data-wcwatch]'); if (w) return enterGame(w.dataset.wcwatch);
    if (e.target.closest('[data-wcedit]')) { const x = $('#wcEdit'); if (x) x.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    const k = e.target.closest('[data-wckrm]');
    if (k) { if (!confirm(`Take down ${k.dataset.wckrm}'s king? It disappears from every board at once.`)) return; const r = await api('admin_wc_king_remove', { name: k.dataset.wckrm }); if (r.ok) { Z.data = r; Z.paint(); } return; }
    if (e.target.closest('[data-wcstart]')) { const r = await api('admin_wc_start'); if (r.ok) { Z.data = r; Z.paint(); } }
  });
})();
