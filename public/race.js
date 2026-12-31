// Puzzle races on the puzzle page: up to 8 players, the same puzzles in the same order, most solved when the time is up wins (lib/race.js has
// the rules and every solution). The waiting room, the race and the result all live in #pzRace. Loaded when the Race tab or a race link is opened.
// Uses the page's globals: $, api, esc, setUrl, setText, user, view, rtSubscribe, Chess, BoardKit, pieceHTML, showToast, and Puzzles (puzzles.js).
(function () {
  const Z = window.Puzzles, SIDE = { w: 'White', b: 'Black' }, NAMES = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
  const EMPTY = { board: Array(64).fill(null), turn: 'w', castle: {}, ep: null, half: 0, full: 1 };
  const pick = { level: 'medium', mins: 3, open: true }, plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  try { const k = JSON.parse(localStorage.getItem('chess:race')); if (k) { if (['easy', 'medium', 'hard'].includes(k.level)) pick.level = k.level; if ([1, 3, 5].includes(k.mins)) pick.mins = k.mins; if (typeof k.open === 'boolean') pick.open = k.open; } } catch {}
  let T = null, listT = 0;                                              // the race on the page; the timer behind the list of open ones
  const uciOf = (m) => Chess.sqName(m.from) + Chess.sqName(m.to) + (m.promo ? m.promo.toLowerCase() : ''), mmss = (ms) => { const s = Math.ceil(Math.max(0, ms) / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const link = (code) => `${location.origin}/?race=${code}`, isMe = (n) => !!T.R.me && n === T.R.me;

  // ---------------------------------------------------------------- the Race tab
  Z.paintRaceTab = function (box) {
    const seg = (name, label, list, now) => `<div class="pzblock"><div class="pzlabel">${label}</div><div class="pzseg small" role="radiogroup" aria-label="${label}">${list.map(([v, l]) => `<button type="button" role="radio" aria-checked="${v === now}" class="${v === now ? 'on' : ''}" data-rc${name}="${v}">${l}</button>`).join('')}</div></div>`;
    box.innerHTML = `<div class="rcintro">${Pals.svg('race', 104)}<p class="pzp">Everyone gets the same puzzles, and they get harder as you go. Solve the most before the time runs out. A wrong move loses that puzzle. Your puzzle rating is safe.</p></div>
      ${seg('level', 'Starts', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']], pick.level)}${seg('mins', 'Time', [[1, '1 minute'], [3, '3 minutes'], [5, '5 minutes']], pick.mins)}
      <div class="pzstart"><label class="pzcheck"><input type="checkbox" id="rcOpen" ${pick.open ? 'checked' : ''}> Anyone on this server can join</label>
        <div class="pzgo"><span class="pzcount" id="rcMine"></span><button class="primary" id="pzStart" data-rcnew>Create a race</button></div><div class="pzmsg bad" id="rcErr" role="alert"></div></div>
      <div class="rclist" id="rcList" aria-live="polite"></div>`;
    list();
  };
  async function list() {
    clearTimeout(listT); const on = () => view === 'puzzles' && Z.mode === 'race' && !T && $('#rcList') && $('#rcList').offsetParent; if (!on()) return;
    const r = document.hidden ? {} : await api('race_list'); if (!on()) return;
    listT = setTimeout(list, 8000); if (!r.ok) return;
    if (r.off) { $('#pzStart').disabled = true; return setText($('#rcErr'), 'Puzzle races are switched off.'); }
    if (r.mine) $('#rcMine').textContent = `${plural(r.mine.n, 'race')}, ${plural(r.mine.w, 'win')}, best score ${r.mine.best}`;
    const h = r.races.length ? '<div class="pzlabel">Open races</div>' + r.races.map((x) => `<div class="rcrow"><div><b>${esc(x.host)}</b> <span class="muted">${x.label}, ${x.mins} min · ${plural(x.n, 'player')} waiting</span></div><button class="small" data-rcjoin="${esc(x.code)}">Join</button></div>`).join('') : '';
    if ($('#rcList').innerHTML !== h) $('#rcList').innerHTML = h;
  }

  // ---------------------------------------------------------------- coming and going
  const box = () => { let b = $('#pzRace'); if (!b) { b = document.createElement('div'); b.id = 'pzRace'; $('#puzzles').appendChild(b); } return b; };
  function stop() { if (!T) return; clearInterval(T.tick); clearTimeout(T.poll); if (T.off) T.off(); if (T.kit) T.kit.destroy(); T = null; }
  Z.raceHide = function () { stop(); const b = $('#pzRace'); if (b) { b.innerHTML = ''; b.classList.add('hidden'); } };
  async function toSetup() { Z.raceHide(); Z.mode = 'race'; try { localStorage.setItem('chess:race', JSON.stringify(pick)); } catch {} await Z.enter({ mode: 'race' }); const m = view === 'puzzles' && !T && $('#pzHome .pzmodes'); if (m) m.scrollIntoView({ block: 'center' }); }
  Z.raceOpen = async function (code) {
    Z.raceHide(); clearTimeout(listT); $('#pzHome').classList.add('hidden'); $('#pzPlay').classList.add('hidden'); const b = box(); b.classList.remove('hidden'); b.innerHTML = '<div class="pzempty muted">Joining the race…</div>';
    const r = await api('race_join', { code }); if (view !== 'puzzles' || T) return;
    if (!r.ok) { b.innerHTML = `<div class="pzempty rcgone">${Pals.svg('oops', 92)}<b>${esc(r.error || 'Could not join the race.')}</b><div class="rcend"><button class="primary" data-rchome>Puzzle races</button></div></div>`; return; }
    begin(r);
  };
  function begin(r) {
    stop(); setUrl('/?race=' + r.code); $('#pzHome').classList.add('hidden'); $('#pzPlay').classList.add('hidden'); box().classList.remove('hidden'); box().innerHTML = '';
    const X = T = { code: r.code, R: r, P: null, kit: null, live: false, shown: '', asking: false, startT: 0, endT: 0 };
    X.off = rtSubscribe('room:race:' + r.code, { race: (d) => {
      if (T !== X || d.code !== X.code) return;
      if (d.p) { const p = X.R.players.find((q) => q.name === d.p.name); if (p) { Object.assign(p, d.p); if (X.R.st !== 'wait') standings(); } return; }
      if (d.next) { X.R.next = d.next; X.R.nextBy = d.by; return paint(); }
      look();
    } }, (on) => { if (T !== X) return; const was = X.live; X.live = on; if (on && !was) look(); });
    X.tick = setInterval(() => { if (T !== X) return; if (view !== 'puzzles') return stop(); clock(); }, 100);
    take(r); poll();
  }
  function poll() {   // pushes bring everything at once; this is for a missed one, and says "still here" in the waiting room
    const X = T; if (!X) return; clearTimeout(X.poll);
    X.poll = setTimeout(async () => { if (T !== X) return; if (X.R.st !== 'over' || !X.live) await look(); if (T === X) poll(); }, X.R.st === 'over' ? 8000 : X.live ? 20000 : 1500);
  }
  async function look() {
    const X = T; if (!X) return; if (X.asking) { X.more = true; return; } X.asking = true;
    const r = await api('race_get', { code: X.code }); X.asking = false; if (T !== X) return;
    if (r.ok) take(r); else if (r.status === 404 && X.R.st !== 'over') { stop(); box().innerHTML = `<div class="pzempty rcgone">${Pals.svg('oops', 92)}<b>${esc(r.error)}</b><div class="rcend"><button class="primary" data-rchome>Puzzle races</button></div></div>`; return; }
    if (X.more) { X.more = false; look(); }
  }
  // what the server says now
  function take(r) {
    const X = T, now = Date.now(); if (X.R.st === 'over' && r.st !== 'over') return;                                   // an answer from before the end
    if (r.st === 'count') X.startT = now + r.startsIn;
    if (r.st === 'count' || r.st === 'run') X.endT = (r.st === 'count' ? X.startT : now) + r.left;
    if (X.R.nextBy && !r.nextBy) r.nextBy = X.R.nextBy;
    X.R = r; X.due = false; paint();
    if (r.st === 'run' && r.puzzle && (!X.P || (r.puzzle.n > X.P.n && !X.P.busy))) puzzle(r.puzzle);
  }
  function clock() {
    const X = T, now = Date.now(), st = X.R.st, c = $('#rcClock'), big = $('#rcCount span');
    if (st === 'count') { const s = Math.ceil((X.startT - now) / 1000); if (big && s > 0) setText(big, String(s)); if (now >= X.startT && !X.due) { X.due = true; look(); } }
    if (c) { const left = X.endT - Math.max(now, X.startT); setText(c, mmss(left)); c.classList.toggle('low', st === 'run' && left < 15000); }
    if (st === 'run' && now >= X.endT) { if (X.P && !X.P.over) { X.P.over = true; if (X.kit) { X.kit.clearSel(); X.kit.paint(); } prompt(); } if (now >= X.endT + 500 && !X.due) { X.due = true; look(); } }
  }

  // ---------------------------------------------------------------- the three screens
  const bar = (R) => `<div class="pzbar-top"><button class="small" data-rcleave>← Leave</button><div class="pzsession"><span>${R.label} · ${plural(R.mins, 'minute')}</span></div></div>`;
  function paint() {
    const R = T.R;
    if (R.st === 'wait') return waiting(R);
    if (R.st === 'over') return result(R);
    if (T.shown !== 'race') {
      T.shown = 'race';
      box().innerHTML = `${bar(R)}<div class="pzplay"><div class="pzboardcol"><div class="pzplayer" id="rcTop">&nbsp;</div>
          <div class="pzboardwrap"><div id="rcBoard" class="pzboard" role="grid" aria-label="Puzzle board"></div><div id="rcPromo" class="pzpromo hidden"></div><div id="rcFlash" class="pzflash" aria-hidden="true"></div><div id="rcCount" class="rccount">${Pals.svg('race', 150)}<span role="status"></span></div></div>
          <div class="pzplayer" id="rcBottom">&nbsp;</div></div>
        <div class="pzpanel"><section class="pzcard"><div class="rcclock" id="rcClock" role="timer" aria-label="Time left"></div><div id="rcPrompt" aria-live="polite"></div></section><section class="pzcard" aria-label="Standings"><div class="pzlabel">Solved</div><ol class="rcstand rctrack" id="rcTrack"></ol></section></div></div>`;
      T.kit = BoardKit.mount($('#rcBoard'), {
        state: () => (T && T.P ? T.P.st : EMPTY), last: () => T && T.P && T.P.last, flip: () => !!(T && T.P && T.P.side === 'b'),
        movable: (c) => { const P = T && T.P; return !!P && !P.busy && !P.over && c[0] === P.side && P.st.turn === P.side; },
        onMove: (ms) => { const P = T && T.P; if (!P || P.busy || P.over) return; if (ms.length > 1) promo(ms); else move(ms[0]); },
        marks: (sq) => (T && T.P && T.P.wrong === sq ? 'pzwrong' : ''), label: (sq, p) => esc(Chess.sqName(sq)) + (p ? ' ' + (p[0] === 'w' ? 'white ' : 'black ') + NAMES[p[1]] : ''),
      });
      T.kit.paint();
    }
    $('#rcCount').classList.toggle('hidden', R.st !== 'count'); standings(); prompt(); clock();
  }
  function waiting(R) {
    T.shown = 'wait'; const host = isMe(R.host), n = R.players.length, there = new Set(R.players.map((p) => p.name)), on = (R.online || []).filter((x) => !there.has(x));
    const h = `${bar(R)}<div class="rcwait"><header class="pzhead rctop">${Pals.svg(n > 1 ? 'race' : 'wait', 104)}<div><h1>Puzzle race</h1><p>${host ? n > 1 ? 'Start when everyone is here.' : 'Invite someone, or start on your own to set a score.' : `Waiting for ${esc(R.host)} to start.`}</p></div></header>
      <section class="pzcard"><div class="pzlabel">Players <span class="pzhint">${n} of ${R.max}</span></div><ul class="rcpeople">${R.players.map((p) => `<li>${Pals.tile(p.c, 'open', 28)}<b>${esc(p.name)}</b>${isMe(p.name) ? ' <span class="muted">you</span>' : ''}${p.name === R.host ? ' <span class="pzpill">host</span>' : ''}</li>`).join('')}</ul>
        ${host ? '<button class="primary rcwide" data-rcstart>Start the race</button>' : ''}<div class="pzmsg bad" id="rcErr" role="alert"></div></section>
      <section class="pzcard"><div class="pzlabel">Invite</div><div class="rclink"><input readonly value="${esc(link(R.code))}" aria-label="Link to this race"><button data-rccopy>Copy link</button></div>
        ${on.length ? `<div class="pzlabel rcon">Online now</div><div class="pzths">${on.map((x) => `<button type="button" class="pzth" data-rcinvite="${esc(x)}" ${T.asked && T.asked.has(x) ? 'disabled' : ''}>${T.asked && T.asked.has(x) ? 'Invited ' : ''}${esc(x)}</button>`).join('')}</div>` : ''}</section></div>`;
    if (T.html !== h) { T.html = h; box().innerHTML = h; }
  }
  const rows = (R) => R.players.map((p) => `<li class="${isMe(p.name) ? 'me' : ''}${p.left ? ' gone' : ''}"><span class="rcpl">${p.place || ''}</span>${Pals.tile(p.c, p.left ? 'shut' : p.place === 1 && p.ok ? 'happy' : 'open', 26)}<span class="rcnm">${esc(p.name)}${p.left ? ' <span class="muted">left</span>' : ''}</span><span class="rcbad muted">${p.bad ? plural(p.bad, 'mistake') : ''}</span><b>${p.ok}</b></li>`).join('');
  function standings() {
    const R = T.R; let place = 0;
    R.players.sort((a, b) => b.ok - a.ok || a.bad - b.bad).forEach((p, i, l) => { if (!i || p.ok !== l[i - 1].ok || p.bad !== l[i - 1].bad) place = i + 1; p.place = place; });
    track();
  }
  // beside the board: a lane for everyone, their tile as far along as their score. Lanes keep their order, only the tiles move, and only when someone solves one
  function track() {
    const el = $('#rcTrack'), l = T.R.players.slice().sort((a, b) => a.c - b.c); if (!el) return; const top = Math.max(...l.map((p) => p.ok)), far = Math.max(8, top + 2), key = l.map((p) => p.c).join();
    if (el.dataset.key !== key) { el.dataset.key = key; el.classList.toggle('many', l.length > 4); el.innerHTML = l.map((p) => `<li class="${isMe(p.name) ? 'me' : ''}"><div class="rclane"><i></i></div><b></b><div class="rctag"><span class="rcnm">${esc(p.name)}</span>${isMe(p.name) ? ' <span class="muted">you</span>' : ''} <span class="rcbad muted"></span></div></li>`).join(''); }
    l.forEach((p, i) => {
      const li = el.children[i], fig = li.querySelector('i'), k = p.left ? 'shut' : !top || p.ok < top ? 'open' : 'happy';
      li.classList.toggle('gone', p.left); if (fig.dataset.k !== k) { fig.dataset.k = k; fig.innerHTML = Pals.tile(p.c, k); }
      fig.style.left = `calc(${(p.ok / far).toFixed(3)} * (100% - 34px))`; setText(li.querySelector('b'), String(p.ok)); setText(li.querySelector('.rcbad'), p.left ? 'left' : p.bad ? plural(p.bad, 'mistake') : '');
    });
  }
  function prompt() {
    const P = T.P, el = $('#rcPrompt'); if (!el) return;
    el.innerHTML = T.R.st === 'count' ? '<div class="pzmsg"><b>Get ready.</b></div>' : !P ? '' : P.over ? '<div class="pzmsg"><b>Time is up.</b></div>' : `<div class="pzprompt-top"><span class="pzpc ${P.side}"></span><span class="pzwho">${SIDE[P.side]} to play</span></div><div class="pzmsg ${P.err ? 'bad' : ''}">${P.err ? esc(P.err) : `<span class="muted">Puzzle ${P.n + 1}. ${P.steps > 1 ? `Move ${(P.step + 1) / 2} of ${P.steps}.` : 'One move.'}</span>`}</div>`;
    const me = P && P.side, line = (c, who) => `<span class="pzpc ${c}"></span><span>${SIDE[c]}</span><span class="muted">${who}</span>`; if (me) { setHTML($('#rcTop'), line(me === 'w' ? 'b' : 'w', 'opponent')); setHTML($('#rcBottom'), line(me, 'you')); }
  }
  function result(R) {
    if (T.kit) { T.kit.destroy(); T.kit = null; } T.shown = 'over';
    const me = R.players.find((p) => isMe(p.name)), top = R.players.filter((p) => p.place === 1), won = me && me.place === 1 && me.ok;
    const title = R.players.length < 2 ? `You solved ${me ? me.ok : 0}` : !top[0].ok ? 'Nobody solved one' : top.length > 1 ? (won ? 'You share first place' : `${top.map((p) => esc(p.name)).join(' and ')} share first place`) : won ? 'You won!' : `${esc(top[0].name)} won`;
    const scene = !top[0].ok ? 'oops' : R.players.length < 2 ? 'happy' : top.length > 1 && won ? 'draw' : won ? 'champ' : me ? 'lost' : 'champ';
    const h = `${bar(R).replace('← Leave', '← Puzzle races')}<div class="rcwait"><header class="pzhead rctop">${Pals.svg(scene, 104)}<div><h1>${title}</h1>${me && R.players.length > 1 ? `<p>You solved ${plural(me.ok, 'puzzle')}${me.bad ? ` and missed ${me.bad}` : ', with no mistakes'}.</p>` : ''}</div></header>
      <section class="pzcard"><div class="pzlabel">Solved</div><ol class="rcstand">${rows(R)}</ol>
        ${me ? `<button class="primary rcwide" data-rcagain>${R.next ? `Join ${R.nextBy ? esc(R.nextBy) + "'s" : 'the'} rematch` : 'Race again'}</button><div class="pzmsg bad" id="rcErr" role="alert"></div>` : ''}</section>
      ${R.miss && R.miss.length ? `<section class="pzcard"><div class="pzlabel">The ones you missed</div>${R.miss.map((m) => `<div class="pzmiss"><span>${esc(m.theme)} <span class="muted">· ${m.rating}</span></span><button class="small" data-pzretry="${esc(m.id)}">Retry</button></div>`).join('')}</section>` : ''}</div>`;
    if (T.html !== h) { T.html = h; box().innerHTML = h; }
  }

  // ---------------------------------------------------------------- solving
  function puzzle(x) {
    const X = T; let st = Chess.fromFEN(x.fen); const setup = Chess.findUci(st, x.setup), P = X.P = { ...x, st, last: null, busy: true, over: false, wrong: null, err: '' };
    $('#rcPromo').classList.add('hidden'); X.kit.reset(); X.kit.paint(); prompt();
    if (x.line && x.line.length) { st = Chess.apply(st, setup); let m = setup; for (const u of x.line) { m = Chess.findUci(st, u); st = Chess.apply(st, m); } P.st = st; P.last = { from: m.from, to: m.to }; P.busy = false; X.kit.paint(); return; }   // back in the middle of one
    setTimeout(() => { if (T !== X || X.P !== P || !X.kit) return; P.st = Chess.apply(st, setup); P.last = { from: setup.from, to: setup.to }; P.busy = false; X.kit.paint(); X.kit.slide(setup.from, setup.to); }, 220);
  }
  function promo(ms) {
    const P = T.P, b = $('#rcPromo'); P.busy = true; b._ms = ms;
    b.innerHTML = `<div class="pzpromo-in" role="dialog" aria-label="Promote to"><div class="pzlabel">Promote to</div>${['Q', 'R', 'B', 'N'].map((k) => `<button data-rcpromo="${k}" aria-label="${({ Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' })[k]}">${pieceHTML(P.side + k)}</button>`).join('')}<button class="small" data-rcpromo="">Cancel</button></div>`; b.classList.remove('hidden');
  }
  const flash = (good) => { const f = $('#rcFlash'); if (!f) return; f.className = 'pzflash'; void f.offsetWidth; f.textContent = good ? '✓' : '✗'; f.className = 'pzflash show ' + (good ? 'good' : 'bad'); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function move(m) {
    const X = T, P = X.P, prev = P.st, was = P.last, here = () => T === X && X.P === P && X.kit; P.busy = true; P.err = '';
    P.st = Chess.apply(prev, m); P.last = { from: m.from, to: m.to }; X.kit.paint(); X.kit.slide(m.from, m.to);
    const r = await api('race_move', { code: X.code, n: P.n, step: P.step, move: uciOf(m) }); if (!here()) return;
    if (r.ok && r.over) return take(r);
    if (!r.ok) { P.st = prev; P.last = was; P.busy = false; P.err = r.error || 'The move did not get through. Try again.'; X.kit.paint(); return prompt(); }
    if (r.stale) { if (r.puzzle) puzzle(r.puzzle); else look(); return; }
    if (!r.done) {
      await sleep(180); if (!here()) return;
      const a = Chess.findUci(P.st, r.reply); P.st = Chess.apply(P.st, a); P.last = { from: a.from, to: a.to }; P.step += 2; P.busy = false; X.kit.paint(); X.kit.slide(a.from, a.to); return prompt();
    }
    const me = X.R.players.find((p) => isMe(p.name)); if (me) { me.ok = r.solved; me.bad = r.bad; standings(); }
    flash(r.correct); if (!r.correct) { P.st = prev; P.last = was; P.wrong = m.to; X.kit.paint(); }
    await sleep(r.correct ? 260 : 600); if (!here()) return;
    if (r.puzzle) puzzle(r.puzzle); else { P.over = true; $('#rcPrompt').innerHTML = '<div class="pzmsg good"><b>You did them all.</b> Waiting for the others.</div>'; look(); }
  }

  // ---------------------------------------------------------------- buttons
  const err = (t) => { const e = $('#rcErr'); if (e) e.textContent = t || ''; else showToast('⚠', esc(t), ''); };
  document.addEventListener('change', (e) => { if (e.target.id === 'rcOpen') pick.open = e.target.checked; });
  document.addEventListener('click', async (e) => {
    if (view !== 'puzzles') return; const q = (s) => e.target.closest(s); let b;
    if ((b = q('[data-rclevel]'))) { pick.level = b.dataset.rclevel; return Z.paintMode(); }
    if ((b = q('[data-rcmins]'))) { pick.mins = +b.dataset.rcmins; return Z.paintMode(); }
    if ((b = q('[data-rcnew]'))) {
      try { localStorage.setItem('chess:race', JSON.stringify(pick)); } catch {} b.disabled = true; err('');
      const r = await api('race_create', pick); b.disabled = false; if (view !== 'puzzles' || T) return; return r.ok ? begin(r) : err(r.error);
    }
    if ((b = q('[data-rcjoin]'))) return Z.raceOpen(b.dataset.rcjoin);
    if (q('[data-rchome]')) return toSetup();
    if (!T) return; const X = T;
    if ((b = q('[data-rcleave]'))) {
      if (X.R.st !== 'over') { if ((X.R.st === 'run' || X.R.st === 'count') && !X.sure) { X.sure = true; b.textContent = 'Leave the race?'; setTimeout(() => { if (T === X && b.isConnected) { X.sure = false; b.textContent = '← Leave'; } }, 3000); return; } api('race_leave', { code: X.code }); }
      return toSetup();
    }
    if ((b = q('[data-rcstart]'))) { b.disabled = true; const r = await api('race_start', { code: X.code }); if (T !== X) return; b.disabled = false; return r.ok ? take(r) : err(r.error); }
    if ((b = q('[data-rcagain]'))) { b.disabled = true; const r = await api('race_again', { code: X.code }); if (T !== X) return; b.disabled = false; return r.ok ? begin(r) : err(r.error); }
    if ((b = q('[data-rccopy]'))) { try { await navigator.clipboard.writeText(link(X.code)); b.textContent = 'Copied'; } catch { b.previousElementSibling.select(); b.textContent = 'Press copy'; } setTimeout(() => { if (b.isConnected) b.textContent = 'Copy link'; }, 1500); return; }
    if ((b = q('[data-rcinvite]'))) {
      const name = b.dataset.rcinvite; b.disabled = true; const r = await api('race_invite', { code: X.code, name }); if (T !== X) return;
      if (r.ok) { (X.asked = X.asked || new Set()).add(name); setTimeout(() => { X.asked.delete(name); if (T === X && X.R.st === 'wait') paint(); }, 20000); paint(); } else { b.disabled = false; err(r.error); } return;
    }
    if ((b = q('[data-rcpromo]'))) { const bx = $('#rcPromo'), m = (bx._ms || []).find((x) => x.promo === b.dataset.rcpromo); bx.classList.add('hidden'); if (!X.P) return; X.P.busy = false; if (m && !X.P.over) move(m); else if (X.kit) { X.kit.clearSel(); X.kit.paint(); } }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (T) look(); else list(); } });
})();
