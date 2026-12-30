// Your 2026, wrapped: a full-screen show of a player's own year, one idea per screen, with two guesses to make before the answer is
// shown. The numbers come from lib/wrapped.js (route "wrapped"); a screen with nothing real to say is left out. It opens by itself on
// the home page the first time in 2027 (maybeWrapped in main.js) and never again; admins can preview theirs from the admin page.
// Uses the page's globals: $, esc, api, PIECE_HOME, PIECE_LOCAL, loadScript's CDN.
(function () {
  const W = (window.Wrapped = { open, resume, pause, slides, get paused() { return !!held; } });
  let D = null, S = [], at = 0, held = null, box = null, asked = false, opts = {}, turning = 0;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const img = (p, cls = '', alt = '') => `<img src="${PIECE_HOME}${p}.svg" onerror="this.onerror=null;this.src='${PIECE_LOCAL}${p}.svg'" class="${cls}" alt="${alt}" draggable="false">`;
  const num = (n) => Number(n).toLocaleString('en-US'), s = (n, w, many) => `${num(n)} ${n === 1 ? w : many || w + 's'}`;
  const sq = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
  const NAME = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
  const role = (r) => (r[0] === 'P' ? 'abcdefgh'[r[1]] + '-pawn' : /[QK]/.test(r[0]) ? NAME[r[0]] : `${+r[1] < 4 ? 'queenside' : 'kingside'} ${NAME[r[0]]}`);
  const span = (ms) => { const m = Math.round(ms / 60e3), h = Math.floor(m / 60); return ms < 60e3 ? `${Math.round(ms / 1000)} seconds` : h ? `${s(h, 'hour')}${m % 60 ? ` ${m % 60} min` : ''}` : s(m, 'minute'); };
  const secs = (ms) => (ms < 60e3 ? `${Math.floor(ms / 1000)} seconds` : `${Math.floor(ms / 60e3)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`);
  const hour = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const pct = (a, b) => Math.round((a / b) * 100);

  // what a distance is like, always the closest thing that is not longer
  const FAR = [[2, 'a long sofa'], [23.8, 'a tennis court, end to end'], [50, 'an Olympic pool'], [100, 'a football pitch'], [330, 'the Eiffel Tower, if you laid it down'], [828, 'the Burj Khalifa, if you laid it down'], [2737, 'the Golden Gate Bridge'], [8849, 'Mount Everest, straight up'], [42195, 'a full marathon']];
  const like = (m) => { const f = FAR.filter((x) => x[0] <= m).pop(); if (!f) return ''; const k = m / f[0]; return k < 1.15 ? `About as long as ${f[1]}.` : k < 1.9 ? `Longer than ${f[1]}.` : `That is ${f[1]}, ${Math.floor(k * 10) / 10} times over.`; };

  const TYPE = {
    sprinter: ['The Sprinter', 'You decide first and find out why later.', 'wN'], thinker: ['The Philosopher', 'Every move gets a hearing. Some get an appeal.', 'wB'],
    escape: ['The Escape Artist', 'A lost position is where you get comfortable.', 'wK'], owl: ['The Night Owl', 'Your best ideas have never seen daylight.', 'bQ'],
    boomerang: ['The Boomerang', 'You lose, you blink, you are back in the lobby.', 'wR'], peace: ['The Diplomat', 'Nobody gets hurt when you are in the room.', 'bB'],
    queen: ['The Queen’s Manager', 'One employee does everything. She has not had a day off.', 'wQ'], knight: ['The Horse Whisperer', 'You trust the only piece that cannot walk straight.', 'wN'],
    pawn: ['The Union Rep', 'You believe in the little guy, and the little guy bites.', 'wP'], all: ['The All-Rounder', 'You are impossible to prepare for. Possibly for you, too.', 'wR'],
  };

  const board = (cells, cls = '') => `<div class="wyb ${cls}">${Array.from({ length: 64 }, (_, i) => cells(i, (i + (i >> 3)) % 2 ? 'd' : 'l')).join('')}</div>`;

  // the screens: { id, c (colour), k (a small line above), h, p, v (the right side), run (after it is on), guess }
  function slides(d) {
    const out = [], add = (x) => out.push(x);
    add({ id: 'start', c: 'green', h: `${esc(d.name)}, your ${d.year} in chess`, p: `You played ${s(d.games, 'game')}${d.more ? ' (your latest ones are counted here)' : ''} and won ${num(d.res.win)}. You knew that already, so here is everything else.`, note: 'This opens once. Take your time.', next: 'Show me',
      v: `<div class="wycast">${['wR', 'wN', 'wB', 'wQ', 'wK', 'wP'].map((p, i) => img(p, 'wyc' + i)).join('')}</div>` });
    if (d.walk && d.walk.m >= 2) {
      const by = Object.entries(d.walk.by).sort((a, b) => b[1] - a[1]), mx = by[0][1];
      add({ id: 'walk', c: 'cream', k: 'On a real board', h: `Your pieces walked ${num(d.walk.m)} metres`, p: `${like(d.walk.m)} Your ${NAME[by[0][0]]}s went furthest.`.replace(/(queen|king)s went/, '$1 went'),
        v: `<div class="wyrace">${by.map(([t, m], i) => `<div><i style="--w:${Math.max(3, (m / mx) * 100)}%;--i:${i}">${img('w' + t)}</i><b>${num(Math.round(m))} m</b></div>`).join('')}</div>` });
    }
    if (d.square) {
      const q = d.square, mx = Math.max(...q.land);
      add({ id: 'square', c: 'dark', k: 'Take a guess', h: 'Which square did you land on most?', p: 'Pick it on the board.', guess: true,
        v: board((i, c) => `<button type="button" class="${c}" data-sq="${i}" aria-label="${sq(i)}"></button>`, 'ask'),
        answer(pick) {
          const fav = q.land[pick] === q.n ? pick : q.fav;   // a tie: their guess is right too
          const near = Math.max(Math.abs((pick >> 3) - (fav >> 3)), Math.abs((pick & 7) - (fav & 7)));
          return { h: pick === fav ? `${sq(fav)}. You know yourself.` : `It was ${sq(fav)}`, p: `${pick === fav ? '' : near === 1 ? `So close: ${sq(pick)} is right next door. ` : `You said ${sq(pick)}, where you landed ${s(q.land[pick], 'time')}. `}You put a piece on ${sq(fav)} ${num(q.n)} times. ${q.coldN === 0 ? (q.cold === 1 ? `The one square you never touched all year: ${sq(q.coldSq)}.` : `${q.cold} squares never saw you all year.`) : `Your least loved is ${sq(q.coldSq)}: ${s(q.coldN, 'visit')} all year.`}`,
            paint(el) { el.querySelectorAll('[data-sq]').forEach((b) => { const i = +b.dataset.sq; b.disabled = true; b.style.setProperty('--h', Math.sqrt(q.land[i] / mx).toFixed(2)); b.style.setProperty('--dl', ((i >> 3) + (i & 7)) * 35 + 'ms'); b.classList.add('hot'); if (i === fav) { b.classList.add('fav'); b.innerHTML = `<span>${num(q.n)}</span>`; } else if (i === pick) b.classList.add('said'); }); } };
        } });
    }
    if (d.mvp) {
      const m = d.mvp, i = m.idle;
      add({ id: 'mvp', c: 'gold', k: 'Employee of the year', h: `Your ${role(m.role)}`, p: `It made ${num(m.n)} of your ${num(m.of)} captures. ${i ? `Your ${role(i.role)} would like a word: it never left its starting square in ${i.n} of the ${s(i.of, 'game')} that went 15 moves or longer.` : ''}`,
        v: `<div class="wyframes"><figure class="big">${img('w' + m.role[0])}<figcaption>${esc(role(m.role))}<small>${s(m.n, 'capture')}</small></figcaption></figure>${i ? `<figure class="idle">${img('w' + i.role[0])}<figcaption>${esc(role(i.role))}<small>still at home</small></figcaption></figure>` : ''}</div>` });
    }
    if (d.first && d.first.others.length >= 2) {
      const f = d.first, list = [{ role: f.role, n: f.n }, ...f.others].sort((a, b) => a.role.localeCompare(b.role));
      add({ id: 'first', c: 'red', k: 'Take a guess', h: 'Who usually dies first?', p: 'One of your pieces is the first to be captured more often than any other.', guess: true,
        v: `<div class="wypick">${list.map((x) => `<button type="button" data-role="${x.role}">${img('w' + x.role[0])}<b>${esc(role(x.role))}</b><em>${num(x.n)}</em></button>`).join('')}</div>`,
        answer(pick) { const n = (list.find((x) => x.role === pick) || f).n, hit = n === f.n, r = hit ? pick : f.role; return { h: hit ? `Yes. Your ${role(r)}.` : `Your ${role(f.role)}`, p: `${hit ? 'You saw it coming. It did not. ' : `Not the ${role(pick)}. `}First off the board in ${f.n} of ${s(f.of, 'game')}. A moment of silence, please.`,
          paint(el) { el.querySelectorAll('[data-role]').forEach((b) => { b.disabled = true; b.classList.add(b.dataset.role === r ? 'dead' : 'ok'); if (b.dataset.role === pick) b.classList.add('said'); }); } }; } });
    }
    if (d.long) {
      const l = d.long, end = { win: 'You won that game, so it was worth it.', loss: 'You lost that game anyway.', draw: 'The game was a draw.' }[l.result], flip = l.color === 'b';
      add({ id: 'long', c: 'dark', k: 'Your longest think', h: `${secs(l.ms)}, for one move`, p: `Move ${l.no} against ${esc(l.opp)}. After all that: ${NAME[l.piece[1]]} to ${sq(l.to)}${l.took ? `, taking a ${NAME[l.took]}` : ''}. ${end} Your average move takes ${Math.max(1, Math.round(l.avg / 1000))} seconds.`.replace(' 1 seconds', ' 1 second'),
        v: board((n, c) => { const i = flip ? 63 - n : n, p = l.board[i]; return `<div class="${c}${i === l.from ? ' from' : i === l.to ? ' to' : ''}">${p ? img(p, i === l.from ? 'mv' : '') : ''}</div>`; }, 'still'),
        run(el) { const a = el.querySelector('.from'), b = el.querySelector('.to'), m = el.querySelector('.mv'); if (!m) return; const go = () => { m.style.transform = `translate(${b.offsetLeft - a.offsetLeft}px,${b.offsetTop - a.offsetTop}px)`; const t = b.querySelector('img'); if (t) t.style.opacity = 0; }; if (calm()) go(); else setTimeout(go, 1500); } });
    }
    if (d.pal) {
      const o = d.pal, lead = o.w - o.l, films = o.ms / 72e5;
      add({ id: 'pal', c: 'green', k: 'Most time together', h: `${span(o.ms)} across the board from ${esc(o.name)}`, p: `${s(o.n, 'game')}. ${films >= 1.5 ? `You could have watched ${Math.floor(films)} films together instead. ` : ''}${lead > 0 ? `You are ${lead} up, not that anyone is counting.` : lead < 0 ? `They are ${-lead} up. Something to fix in ${d.year + 1}.` : 'And you are exactly level. Suspicious.'}`,
        v: `<div class="wyduel"><div><b>${o.w}</b><span>${esc(d.name)}</span></div>${img('wK')}${img('bK')}<div><b>${o.l}</b><span>${esc(o.name)}</span></div>${o.d ? `<small>${s(o.d, 'draw')}</small>` : ''}</div>` });
    }
    if (d.clock) {
      const c = d.clock, mx = c.peak.n;
      add({ id: 'clock', c: 'dark', k: 'Your body clock', h: c.best ? `At ${hour(c.best.h)} you are dangerous` : `${hour(c.peak.h)} is chess time`, p: `${c.best ? `You score ${c.best.rate}% in games that end between ${hour(c.best.h)} and ${hour((c.best.h + 1) % 24)}. Between ${hour(c.bad.h)} and ${hour((c.bad.h + 1) % 24)} it is ${c.bad.rate}%. Maybe have a snack then.` : `More of your games end in that hour than any other: ${c.peak.n} of them.`}${c.night >= 3 ? ` And ${c.night} games finished after midnight. We won’t tell.` : ''}`,
        v: `<div class="wyday"><div class="bars">${c.hours.map((x) => `<i class="${c.best && x.h === c.best.h ? 'good' : c.bad && x.h === c.bad.h ? 'bad' : !c.best && x.h === c.peak.h ? 'good' : ''}" style="--v:${x.n ? Math.max(4, (x.n / mx) * 100) : 1}%;--i:${x.h}" title="${hour(x.h)}: ${s(x.n, 'game')}"></i>`).join('')}</div><div class="hrs"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span></div>${c.best ? `<div class="key"><span class="good">${hour(c.best.h)}, best</span><span class="bad">${hour(c.bad.h)}, worst</span></div>` : ''}</div>` });
    }
    if (d.escape) {
      const e = d.escape, b = e.back, h = e.shave, t = h && (h.ms / 1000).toFixed(1);
      add({ id: 'escape', c: 'gold', k: 'Great escape', h: b ? `${b.down} points down. You won.` : `You won with ${t} seconds left`, p: b ? `That was against ${esc(b.opp)}, who is probably still thinking about it. ${e.backs > 1 ? `You came back from a piece or more behind ${e.backs} times.` : ''}${h ? ` You also won a game with your clock down to ${t} seconds.` : ''}` : `Against ${esc(h.opp)}. Your clock got that low and you still found the moves.`,
        v: `<div class="wyhuge">${b ? `<b>−${b.down}</b><span>in material, and still a win</span>` : `<b>${t}</b><span>seconds on the clock</span>`}</div>` });
    }
    if (d.again) {
      const a = d.again;
      add({ id: 'again', c: 'red', k: 'After a loss', h: `“One more game,” ${a.n} times`, p: `You lost ${s(a.of, 'game')} with another still to come, and ${a.n} times you were playing again within 10 minutes. You won ${a.won} of those. ${a.won * 2 > a.n ? 'Anger suits you.' : a.won * 2 === a.n ? 'A coin toss, but a brave one.' : 'Next time, a glass of water first.'}`,
        v: `<div class="wydots${a.n > 24 ? ' many' : ''}">${Array.from({ length: Math.min(a.n, 60) }, (_, i) => `<i class="${i < Math.round(a.won * Math.min(1, 60 / a.n)) ? 'w' : ''}" style="--i:${i}"></i>`).join('')}<p><span class="w">won</span><span>didn’t</span></p></div>` });
    }
    {
      const o = d.odd, f = [], cas = o.castleK + o.castleQ;
      if (o.stroll) f.push([o.stroll.steps, `steps by your king in one game against ${esc(o.stroll.opp)}. ${{ win: 'It got home safe.', loss: 'It did not get home.', draw: 'It ended in a draw.' }[o.stroll.result]}`]);
      if (o.ep) f.push([o.ep, `en passant. ${o.ep === 1 ? 'Once is enough to brag.' : 'Yes, we counted.'}`]);
      if (o.under) f.push([o.under, `${o.under === 1 ? 'pawn' : 'pawns'} turned down being a queen. Show-off.`]);
      if (o.quickWin) f.push([Math.ceil(o.quickWin.plies / 2), `moves to checkmate ${esc(o.quickWin.opp)}, your quickest of the year.`]);
      if (o.day) f.push([o.day.n, `games on ${o.day.d} ${MON[o.day.mo - 1]}. What happened that day?`]);
      if (cas) f.push([pct(o.castleQ, cas) + '%', 'of your castling was queenside, the spicy side.']);
      if (d.think && d.think.quick) f.push([num(d.think.quick), 'moves played in under a second. No comment.']);
      if (f.length >= 2) add({ id: 'odd', c: 'cream', k: 'The small print', h: 'Things nobody asked us to count', p: '', v: `<ul class="wyodd">${f.slice(0, 5).map(([a, b], i) => `<li style="--i:${i}"><b>${a}</b><span>${b}</span></li>`).join('')}</ul>` });
    }
    const t = TYPE[d.type.key] || TYPE.all;
    add({ id: 'end', c: 'green', k: `In ${d.year} you were`, h: t[0], p: `${t[1]} The evidence: ${esc(d.type.why)}.`, last: true, v: '<div class="wycard"><canvas width="1080" height="1350" role="img" aria-label="Your year on one picture"></canvas></div>', run: (el) => card(el.querySelector('canvas'), d) });
    return out;
  }

  // ----- the picture to keep: only the player's own name and numbers, never an opponent's -----
  function facts(d) {
    const f = [];
    if (d.walk) f.push([`${num(d.walk.m)} m`, 'walked by my pieces']);
    if (d.square) f.push([sq(d.square.fav), 'my favourite square']);
    if (d.mvp) f.push([role(d.mvp.role), `my deadliest piece, ${s(d.mvp.n, 'capture')}`]);
    if (d.escape && d.escape.back) f.push([`−${d.escape.back.down}`, 'my biggest comeback, in points']);
    if (d.long) f.push([secs(d.long.ms), 'my longest think']);
    f.push([num(d.games), 'games played']);
    return f.slice(0, 4);
  }
  // one screen as a picture: its number (a), what it is (b), a line more (c), and a drawing: a piece, the board by visits, or the hours.
  // In the player's own words, and "a friend" where the screen names an opponent: they did not ask to be posted.
  function moment(id, d) {
    const o = d.odd, cas = o.castleK + o.castleQ, day = o.day && o.day.n >= 4 ? o.day : null, M = {
      walk: () => ({ a: `${num(d.walk.m)} m`, b: 'walked by my pieces on a real board', c: like(d.walk.m), piece: 'w' + Object.entries(d.walk.by).sort((x, y) => y[1] - x[1])[0][0] }),
      square: () => ({ a: sq(d.square.fav), b: `my favourite square: ${s(d.square.n, 'visit')}`, heat: d.square }),
      mvp: () => ({ a: `My ${role(d.mvp.role)}`, b: `made ${num(d.mvp.n)} of my ${num(d.mvp.of)} captures`, piece: 'w' + d.mvp.role[0] }),
      first: () => ({ a: `My ${role(d.first.role)}`, b: `always dies first: ${d.first.n} of ${s(d.first.of, 'game')}`.replace('always', d.first.n === d.first.of ? 'always' : 'usually'), c: 'A moment of silence, please.', piece: 'w' + d.first.role[0], dead: true }),
      long: () => ({ a: secs(d.long.ms), b: 'my longest think, for one move', c: { win: 'I won that game, so it was worth it.', loss: 'I lost that game anyway.', draw: 'It was a draw.' }[d.long.result], piece: 'w' + d.long.piece[1] }),
      pal: () => ({ a: span(d.pal.ms), b: 'of chess against the same friend', c: `${s(d.pal.n, 'game')}. ${d.pal.w > d.pal.l ? `I am ${d.pal.w - d.pal.l} up, not that anyone is counting.` : d.pal.w < d.pal.l ? `They are ${d.pal.l - d.pal.w} up. For now.` : 'Exactly level. Suspicious.'}`, piece: 'wK' }),
      clock: () => ({ a: hour(d.clock.best ? d.clock.best.h : d.clock.peak.h), b: d.clock.best ? 'is when I am dangerous' : 'is chess time', c: d.clock.best ? `I score ${d.clock.best.rate}% then, and ${d.clock.bad.rate}% at ${hour(d.clock.bad.h)}.` : `${s(d.clock.peak.n, 'game')} ended in that hour.`, bars: d.clock }),
      escape: () => (d.escape.back ? { a: `−${d.escape.back.down}`, b: 'points down, and I still won', c: d.escape.backs > 1 ? `I came back from a piece or more behind ${d.escape.backs} times.` : '', piece: 'wK' } : { a: `${(d.escape.shave.ms / 1000).toFixed(1)} s`, b: 'left on my clock, and I still won', piece: 'wK' }),
      again: () => ({ a: `${d.again.n} times`, b: 'I lost and said “one more game”', c: `Within 10 minutes. I won ${d.again.won} of those.`, piece: 'wR' }),
      odd: () => (o.under ? { a: String(o.under), b: `${o.under === 1 ? 'pawn' : 'pawns'} turned down being a queen`, c: 'Show-off.', piece: 'wP' } : o.quickWin ? { a: s(Math.ceil(o.quickWin.plies / 2), 'move'), b: 'to my quickest checkmate', piece: 'wQ' } : o.ep ? { a: String(o.ep), b: 'en passant', c: o.ep === 1 ? 'Once is enough to brag.' : 'Yes, we counted.', piece: 'wP' }
        : o.stroll ? { a: String(o.stroll.steps), b: 'steps by my king in one game', piece: 'wK' } : day ? { a: s(day.n, 'game'), b: `on ${day.d} ${MON[day.mo - 1]}`, c: 'What happened that day?', piece: 'wN' }
        : cas ? { a: pct(o.castleQ, cas) + '%', b: 'of my castling was queenside', c: 'The spicy side.', piece: 'wK' } : d.think && d.think.quick ? { a: num(d.think.quick), b: `${d.think.quick === 1 ? 'move' : 'moves'} played in under a second`, c: 'No comment.', piece: 'wN' } : null),
    }; return M[id] ? M[id]() : null;
  }
  const BODY = '"Noto Sans", system-ui, sans-serif', FILL = { green: ['#fff', '#f7e27a'], cream: ['#262522', '#4f6b36'], dark: ['#fff', '#f7c631'], gold: ['#262522', '#5c4200'], red: ['#fff', '#ffd9a8'] };
  const piece = (p) => new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = PIECE_LOCAL + p + '.svg'; });
  const fitTo = (x, txt, n, w, f) => { do x.font = f(n); while (x.measureText(txt).width > w && (n -= 3) > 16); return n; };
  const ANTON = (n) => `400 ${n}px Anton, Impact, sans-serif`;
  const foot = (x, y) => { x.fillStyle = '#81b64c'; x.fillRect(0, y, 1080, 100); x.fillStyle = '#1f1e1b'; fitTo(x, `Play a friend at ${location.host}`, 38, 940, (n) => `800 ${n}px ${BODY}`); x.fillText(`Play a friend at ${location.host}`, 70, y + 63); };
  // up = room at the top of a story (1080 x 1920), where the app puts its own buttons; the bottom of a story stays empty for the same reason
  async function draw(cv, d, m, c) {
    const x = cv.getContext('2d'), up = cv.height > 1500 ? 230 : 0, [ink, acc] = FILL[c], im = m.piece && await piece(m.piece), top = 175 + up, h = up ? 600 : 540;
    x.fillStyle = GROUND[c]; x.fillRect(0, 0, 1080, cv.height); x.textBaseline = 'alphabetic';
    x.fillStyle = ink; fitTo(x, `${d.name}’s ${d.year} in chess`, 48, 940, ANTON); x.fillText(`${d.name}’s ${d.year} in chess`, 70, 118 + up);
    if (m.heat) { const q = h / 8, L = (1080 - h) / 2, mx = Math.max(...m.heat.land); for (let i = 0; i < 64; i++) { const a = Math.sqrt(m.heat.land[i] / mx), mix = (p, r) => Math.round(p + (r - p) * a); x.fillStyle = i === m.heat.fav ? '#f7c631' : `rgb(${mix(58, 200)},${mix(56, 48)},${mix(52, 34)})`; x.fillRect(L + (i & 7) * q, top + (i >> 3) * q, q + 0.6, q + 0.6); } }
    else if (m.bars) { const w = 940 / 24, mx = m.bars.peak.n, hot = m.bars.best || m.bars.peak; m.bars.hours.forEach((b) => { const H = b.n ? Math.max(14, (b.n / mx) * (h - 50)) : 5; x.fillStyle = b.h === hot.h ? '#81b64c' : m.bars.bad && b.h === m.bars.bad.h ? '#fa412d' : '#6b6965'; x.fillRect(70 + b.h * w, top + h - 50 - H, w - 6, H); }); x.fillStyle = ink; x.font = `700 28px ${BODY}`; [[0, '12am'], [6, '6am'], [12, '12pm'], [18, '6pm']].forEach(([k, t]) => x.fillText(t, 70 + k * w, top + h)); }
    else { const q = h / 2; for (let r = 0; r < 2; r++) for (let k = -1; k < 6; k++) { x.fillStyle = (r + k) & 1 ? '#739552' : '#ebecd0'; x.fillRect(540 - q + (k - 1) * q, top + r * q, q + 0.6, q + 0.6); } if (im) { x.save(); x.translate(540, top + h / 2); if (m.dead) x.rotate(1.75); x.shadowColor = '#0009'; x.shadowBlur = 30; x.drawImage(im, -h * 0.47, -h * 0.47, h * 0.94, h * 0.94); x.restore(); } }
    let y = top + h + 40; const n = (x.fillStyle = acc, fitTo(x, m.a, 210, 940, ANTON)); y += n * 0.92; x.fillText(m.a, 70, y);
    x.fillStyle = ink; const nb = fitTo(x, m.b, 52, 940, (k) => `800 ${k}px ${BODY}`); y += nb + 30; x.fillText(m.b, 70, y);
    if (m.c) { const nc = fitTo(x, m.c, 38, 940, (k) => `600 ${k}px ${BODY}`); x.globalAlpha = 0.85; x.fillText(m.c, 70, y + nc + 24); x.globalAlpha = 1; }
    foot(x, up ? 1500 : 1250);
  }
  async function card(cv, d) {
    const x = cv.getContext('2d'), t = TYPE[d.type.key] || TYPE.all, up = cv.height > 1500 ? 230 : 0, pic = await piece(t[2]);
    x.fillStyle = '#739552'; x.fillRect(0, 0, 1080, cv.height); x.fillStyle = '#ebecd0';
    for (let r = up ? -2 : 0; r < 3; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2 === 0 && c >= 4 + Math.abs(r - 1)) x.fillRect(c * 135, r * 135 + up, 135, 135);
    if (pic) x.drawImage(pic, 650, 100 + up, 400, 400);
    x.textBaseline = 'alphabetic'; x.fillStyle = '#fff'; x.font = ANTON(44); x.fillText(`${d.name}’s ${d.year}`, 70, 120 + up);
    x.fillStyle = '#262522'; x.fillRect(0, 700 + up, 1080, cv.height);
    x.fillStyle = '#fff'; fitTo(x, t[0], 150, 940, ANTON); x.fillText(t[0], 70, 640 + up);
    facts(d).forEach(([a, b], i) => { const X = 70 + (i % 2) * 490, Y = 850 + up + (i >> 1) * 210; x.fillStyle = '#f7c631'; fitTo(x, a, 92, 440, ANTON); x.fillText(a, X, Y); x.fillStyle = '#d9d8d4'; fitTo(x, b, 30, 440, (n) => `600 ${n}px ${BODY}`); x.fillText(b, X, Y + 52); });
    foot(x, up ? 1500 : 1250);
  }

  // ----- the show -----
  const CSS = `
  @font-face{font-family:Anton;src:url(/fonts/anton.woff2) format('woff2');font-display:swap}
  .wy{position:fixed;inset:0;z-index:95;overflow:hidden;background:var(--g);color:var(--t);--g:#739552;--t:#fff;--a:#262522;--soft:#ffffffe0;outline:none}
  .wy.cream{--g:#ebecd0;--t:#262522;--a:#4f6b36;--soft:#262522d9}.wy.dark{--g:#262522;--t:#fff;--a:#f7c631;--soft:#ffffffc9}.wy.gold{--g:#f7c631;--t:#262522;--a:#6b4d00;--soft:#262522e0}.wy.red{--g:#b3261a;--t:#fff;--a:#ffd9a8;--soft:#ffffffe6}.wy.green{--g:#567a36;--a:#f7e27a}
  .wy .bar{position:absolute;top:22px;left:40px;right:110px;display:flex;gap:6px;z-index:3}.wy .bar i{flex:1;height:5px;background:currentColor;opacity:.25}.wy .bar i.on{opacity:1}
  .wy .x{position:absolute;top:8px;right:28px;z-index:4;background:none;box-shadow:none;color:var(--t);min-height:36px;padding:4px 10px;font-size:1.1rem}.wy .x.sure{background:var(--t);color:var(--g);font-size:.95rem;top:36px}
  .wy .sl{position:absolute;inset:0;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:64px;align-items:center;max-width:1240px;margin:0 auto;padding:64px 48px 40px}
  .wy .tx{min-width:0}.wy .k{font-weight:800;font-size:1.15rem;color:var(--a);margin:0 0 10px}
  .wy h2{font:400 clamp(2.8rem,5.6vw,5.2rem)/1.06 Anton,Impact,sans-serif;margin:0 0 20px;letter-spacing:.002em;overflow-wrap:anywhere;text-wrap:balance}
  .wy .p{font-size:1.28rem;line-height:1.5;font-weight:600;color:var(--soft);max-width:33em;margin:0 0 26px}.wy .note{font-size:1rem;font-weight:700;color:var(--soft);margin:14px 0 0}
  .wy .go{display:flex;gap:10px;flex-wrap:wrap}.wy .go button{background:var(--t);color:var(--g);box-shadow:none;font-size:1.1rem;padding:12px 24px;border-radius:6px;text-shadow:none}.wy .go .b{background:none;color:var(--t);box-shadow:inset 0 0 0 2px currentColor}.wy .go button:active{transform:translateY(2px)}
  .wy :focus-visible{outline:3px solid var(--t);outline-offset:3px}
  .wy .vs{display:grid;place-items:center;min-width:0}
  .wyb{width:min(100%,68vh);aspect-ratio:1;display:grid;grid-template-columns:repeat(8,1fr);grid-template-rows:repeat(8,1fr)}
  .wyb>*{position:relative;border:0;border-radius:0;padding:0;min-height:0;min-width:0;box-shadow:none;display:grid;place-items:center}.wyb .l{background:#ebecd0}.wyb .d{background:#739552}.wyb img{width:92%;height:92%;position:relative;z-index:1;transition:transform .9s cubic-bezier(.6,0,.2,1),opacity .3s .6s}.wyb .mv{z-index:2}
  .wyb.still .from,.wyb.still .to{background:#f7c631}.wyb.ask button:hover:not(:disabled){filter:none;background:#f7c631}.wyb button:active{transform:none}.wyb button:disabled{opacity:1}
  .wyb .hot::before{content:"";position:absolute;inset:0;background:color-mix(in srgb,#b3261a calc(var(--h)*100%),#1f1e1b);animation:wyin .3s var(--dl) backwards}.wyb .hot span{position:relative;font:400 1.35rem Anton,sans-serif;color:#262522}.wyb .fav::before{background:#f7c631}.wyb .said::after{content:"";position:absolute;inset:3px;border:3px solid #fff}
  .wycast{display:grid;grid-template-columns:repeat(3,1fr);width:min(100%,64vh)}.wycast img{width:100%;aspect-ratio:1;padding:8%;background:#ebecd0;animation:wypop .45s cubic-bezier(.2,1.3,.5,1) backwards}.wycast img:nth-child(even){background:#739552}${[0, 1, 2, 3, 4, 5].map((i) => `.wyc${i}{animation-delay:${0.25 + i * 0.09}s!important}`).join('')}
  .wyrace{width:100%;display:grid;gap:10px}.wyrace div{display:flex;align-items:center;gap:12px}.wyrace i{display:flex;justify-content:flex-end;flex:none;width:max(64px,calc(var(--w)*.8));height:64px;background:#739552;animation:wyrun 1.1s calc(.3s + var(--i)*.08s) cubic-bezier(.2,.8,.2,1) backwards}.wyrace div:nth-child(even) i{background:#4f6b36}.wyrace img{width:60px;height:60px}.wyrace b{font:400 1.5rem Anton,sans-serif;white-space:nowrap}
  .wyframes{display:flex;align-items:flex-end;gap:28px}.wyframes figure{margin:0;background:#262522;color:#fff;padding:16px 16px 14px;text-align:center;font-weight:800;font-size:1.15rem}.wyframes figcaption::first-letter{text-transform:uppercase}.wyframes small{display:block;font-weight:600;opacity:.8;font-size:.95rem}.wyframes img{display:block;background:#739552;width:min(300px,20vw);aspect-ratio:1;margin-bottom:12px;padding:6%}.wyframes .idle{transform:rotate(4deg)}.wyframes .idle img{width:min(150px,11vw);background:#a09f9d;filter:grayscale(1)}
  .wypick{display:grid;grid-template-columns:1fr 1fr;gap:14px;width:min(100%,500px)}.wypick button{display:grid;justify-items:center;gap:2px;background:#ebecd0;color:#262522;box-shadow:none;border-radius:6px;padding:16px;font-size:1.05rem;position:relative}.wypick button:hover:not(:disabled){filter:none;background:#f7c631}.wypick b::first-letter{text-transform:uppercase}.wypick img{width:min(120px,17vh);height:min(120px,17vh);transition:transform .7s cubic-bezier(.5,0,.3,1.4)}.wypick button:disabled{opacity:1}.wypick em{font:400 1.5rem Anton,sans-serif;visibility:hidden}.wypick :disabled em{visibility:visible}.wypick .ok{background:#ffffff40;color:#fff}.wypick .dead{background:#f7c631}.wypick .dead img{transform:rotate(100deg)}.wypick .said{box-shadow:inset 0 0 0 4px #fff}
  .wyduel{display:grid;grid-template-columns:1fr 1fr;justify-items:center;gap:4px 24px;width:min(100%,480px)}.wyduel>div{text-align:center;order:2;min-width:0;max-width:100%}.wyduel img{width:100%;max-width:210px}.wyduel b{display:block;font:400 5.4rem/1.05 Anton,sans-serif}.wyduel span{font-weight:800;font-size:1.1rem;overflow-wrap:anywhere}.wyduel small{grid-column:1/-1;order:3;font-size:1.05rem;font-weight:700;margin-top:8px}
  .wyday{width:100%}.wyday .bars{display:flex;align-items:flex-end;gap:4px;height:min(46vh,380px)}.wyday .bars i{flex:1;height:var(--v);background:#6b6965;animation:wyup .6s calc(.2s + var(--i)*.025s) cubic-bezier(.2,.8,.2,1) backwards;transform-origin:bottom}.wyday .good{background:#81b64c!important}.wyday .bad{background:#fa412d!important}.wyday .hrs{display:flex;justify-content:space-between;margin-top:8px;color:var(--soft);font-weight:700}.wyday .key{display:flex;gap:10px;margin-top:16px}.wyday .key span{padding:4px 12px;font-weight:800;color:#1f1e1b}
  .wyhuge{text-align:center}.wyhuge b{display:block;font:400 min(24vw,46vh)/1.05 Anton,sans-serif;animation:wypop .6s .2s cubic-bezier(.2,1.3,.5,1) backwards}.wyhuge span{font-size:1.3rem;font-weight:800}
  .wydots{display:flex;flex-wrap:wrap;gap:12px;width:min(100%,460px)}.wydots i{width:44px;height:44px;border-radius:50%;box-shadow:inset 0 0 0 4px #fff;animation:wypop .35s calc(.2s + var(--i)*.04s) backwards}.wydots i.w{background:#f7c631;box-shadow:none}.wydots p{flex-basis:100%;display:flex;gap:20px;font-weight:800;margin:10px 0 0;font-size:1.05rem}.wydots span::before{content:"";display:inline-block;width:14px;height:14px;border-radius:50%;box-shadow:inset 0 0 0 3px #fff;margin-right:8px}.wydots span.w::before{background:#f7c631;box-shadow:none}
  .wyodd{list-style:none;margin:0;padding:0;width:100%}.wyodd li{display:grid;grid-template-columns:130px 1fr;gap:20px;align-items:center;padding:12px 0;border-top:3px solid #262522;font-weight:700;font-size:1.12rem;line-height:1.35;animation:wyin .4s calc(.2s + var(--i)*.12s) backwards}.wyodd b{font:400 3rem/1.1 Anton,sans-serif;color:#4f6b36;text-align:right}
  .wycard canvas{display:block;height:min(74vh,680px);width:auto;max-width:100%;box-shadow:14px 14px 0 #262522}
  .wysh{position:absolute;inset:0;z-index:8;display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);place-items:center;padding:20px;background:#000a}.wyshb{display:flex;gap:32px;align-items:center;background:#262522;color:#fff;border-radius:10px;padding:26px;max-width:100%;max-height:100%;overflow:auto;box-sizing:border-box}.wyshb canvas{display:block;height:min(74vh,620px);width:auto;border-radius:6px;box-shadow:0 0 0 2px #ffffff40}
  .wysht{width:250px}.wysht h3{font:400 2.1rem/1.1 Anton,Impact,sans-serif;margin:0 0 8px}.wysht p{margin:0 0 18px;font-weight:600;line-height:1.4;color:#ffffffc9}.wysha{display:grid;gap:10px}.wysha button,.wyshs button{background:#fff;color:#262522;box-shadow:none;text-shadow:none;font-size:1.05rem;padding:11px 16px;border-radius:6px}.wysha .b{background:none;color:#fff;box-shadow:inset 0 0 0 2px #ffffff66}.wysha button:disabled{opacity:.5}
  .wyshs{display:grid;grid-template-columns:1fr 1fr;gap:4px;background:#ffffff14;border-radius:8px;padding:4px;margin-bottom:14px}.wyshs button{background:none;color:#fff;padding:7px}.wyshs [aria-pressed=true]{background:#f7c631;color:#262522}.wysht .wyshm{margin:12px 0 0;min-height:2.8em;color:#f7e27a}
  @media (max-width:820px) and (min-height:521px){.wysh{padding:12px}.wyshb{flex-direction:column;gap:12px;padding:16px}.wyshb canvas{height:min(calc(100vh - 390px),420px);min-height:150px}.wysht{width:min(300px,100%)}.wysht h3{font-size:1.6rem}.wysht p{margin-bottom:10px}.wysha{grid-template-columns:1fr 1fr}.wysha button{padding:8px 4px;font-size:.98rem}.wysht .wyshm{margin:8px 0 0}}
  @media (max-height:520px){.wysh{padding:8px}.wyshb{padding:12px 18px;gap:20px}.wyshb canvas{height:86vh}.wysht h3{font-size:1.3rem;margin:0}.wysht p{margin-bottom:6px;font-size:.85rem}.wysha{grid-template-columns:1fr 1fr;gap:6px}.wysha button{padding:6px;font-size:.9rem;min-height:36px}.wyshs{margin-bottom:6px}.wysht .wyshm{min-height:1.4em;margin-top:6px}}
  .wy .chk{position:absolute;inset:0;z-index:5;display:grid;grid-template-columns:repeat(8,1fr);grid-template-rows:repeat(5,1fr);pointer-events:none}.wy .chk i{background:var(--n);transform:scale(0);animation:wychk .3s var(--d) ease-out forwards}.wy .chk.out i{transform:scale(1.02);animation:wychko .3s var(--d) ease-in forwards}
  @keyframes wychk{to{transform:scale(1.02)}}@keyframes wychko{to{transform:scale(0)}}@keyframes wyin{from{opacity:0}}@keyframes wypop{from{transform:scale(0)}}@keyframes wyup{from{transform:scaleY(0)}}@keyframes wyrun{from{width:64px}}
  /* a phone held upright: words, then the picture in all the room that is left, then the buttons under the thumb */
  @media (max-width:820px) and (min-height:521px){.wy .bar{left:20px;right:64px;top:20px;gap:4px}.wy .x{right:8px;top:2px;min-width:44px;min-height:44px}.wy .x.sure{top:36px;right:14px}
  .wy .sl{display:flex;flex-direction:column;align-items:stretch;gap:0;padding:52px 20px calc(18px + env(safe-area-inset-bottom))}.wy .tx{display:contents}.wy .k{font-size:1rem;margin:0 0 6px}.wy h2{font-size:clamp(2rem,10.4vw,3.6rem);margin:0 0 10px}.wy .p{font-size:clamp(1rem,4.3vw,1.3rem);line-height:1.4;margin:0}
  .wy .vs{order:1;flex:1;min-height:0;margin:18px 0;container-type:size}.wy .note{order:2;text-align:center;margin:0 0 12px}.wy .go{order:3;flex-wrap:nowrap}.wy .go button{flex:1;min-height:54px;padding:10px 8px;white-space:nowrap}.wy .go [data-back]{flex:0 0 32%;order:-1}
  .wyb{width:min(100cqw,100cqh)}.wycast{width:min(100cqw,150cqh)}.wyrace{height:100cqh;max-height:440px;gap:6px;grid-auto-rows:minmax(0,1fr)}.wyrace div{min-height:0}.wyrace i{height:100%;align-items:center}.wyrace img{height:min(100%,60px)}
  .wyframes{gap:14px}.wyframes figure{padding:10px 10px 8px;font-size:1rem}.wyframes img{width:min(46cqw,100cqh - 90px,300px);margin-bottom:8px}.wyframes .idle img{width:min(28cqw,60cqh - 60px,180px)}.wyframes .idle figcaption{font-size:.85rem;max-width:28cqw}
  .wypick{height:100cqh;max-height:460px;grid-auto-rows:minmax(0,1fr);gap:10px}.wypick button{align-content:center;padding:4px;line-height:1.15;min-height:0;font-size:clamp(.85rem,3.9vw,1.05rem)}.wypick img{width:min(26cqw,50cqh - 78px,120px);height:auto;aspect-ratio:1}.wypick em{font-size:1.25rem}
  .wyduel img{width:min(36cqw,100cqh - 140px,210px)}.wyduel b{font-size:4rem}.wyday .bars{height:min(100cqh - 82px,360px)}.wyhuge b{font-size:min(44cqw,62cqh)}.wydots{gap:8px;justify-content:center}.wydots i{width:38px;height:38px}.wydots.many i{width:22px;height:22px}.wydots p{justify-content:center}
  .wyodd li{grid-template-columns:76px 1fr;gap:14px;padding:8px 0;font-size:1rem;line-height:1.3}.wyodd b{font-size:2.1rem}.wycard canvas{height:auto;width:min(100cqw - 10px,80cqh - 10px);box-shadow:8px 8px 0 #262522}}
  /* a phone on its side, or a very short window */
  @media (max-height:520px){.wy .bar{top:14px}.wy .x{top:0}.wy .sl{gap:32px;padding:36px 28px 14px}.wy .k{font-size:.95rem;margin-bottom:4px}.wy h2{font-size:clamp(1.6rem,4.4vw,2.6rem);margin-bottom:8px}.wy .p{font-size:.98rem;line-height:1.38;margin-bottom:12px}.wy .note{margin-top:8px}.wy .go button{min-height:44px;padding:8px 18px;font-size:1rem}
  .wyrace{gap:5px}.wyrace i{height:40px}.wyrace img{width:38px;height:38px}.wyframes img{width:min(20vw,38vh)}.wyframes .idle img{width:min(12vw,22vh)}.wypick{gap:8px}.wypick button{padding:6px;line-height:1.15;min-height:0}.wypick img{height:17vh;width:17vh}.wyduel img{max-width:30vh}.wyduel b{font-size:3.4rem}.wyday .bars{height:42vh}.wyodd li{padding:4px 0;font-size:.92rem;line-height:1.25;grid-template-columns:80px 1fr}.wyodd b{font-size:1.7rem}.wydots i{width:26px;height:26px}.wycard canvas{height:76vh}}
  @media (prefers-reduced-motion:reduce){.wy *,.wy *::before{animation:none!important;transition:none!important}}`;
  const GROUND = { green: '#567a36', cream: '#ebecd0', dark: '#262522', gold: '#f7c631', red: '#b3261a' };

  function open(data, o = {}) {
    if (box) return; opts = o; D = data; S = slides(D); at = o.at || 0; held = null; asked = false;
    if (!$('#wyCss')) { const c = document.createElement('style'); c.id = 'wyCss'; c.textContent = CSS; document.head.appendChild(c); }
    box = document.createElement('div'); box.id = 'wrapped'; box.className = 'wy'; box.tabIndex = -1; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', `Your ${D.year}, wrapped`);
    document.body.appendChild(box); document.documentElement.style.overflow = 'hidden'; document.addEventListener('keydown', keys, true); box.addEventListener('click', click); swipes(box);
    paint(); box.focus({ preventScroll: true });
    if (document.fonts) document.fonts.load('40px Anton').then(() => { if (box && S[at].last) S[at].run(box); }).catch(() => {});
  }
  function shut() { if (!box) return; box.remove(); box = null; SH = null; turning += turning % 2; document.documentElement.style.overflow = ''; document.removeEventListener('keydown', keys, true); }
  function close() { shut(); held = null; if (opts.done) opts.done(); }
  // a game started while it was open: out of the way at once, and back at the same screen in the lobby
  function pause() { if (!box) return; held = { data: D, o: { ...opts, at } }; shut(); }
  function resume() { if (!held) return false; const h = held; open(h.data, h.o); return true; }

  function paint() {
    const x = S[at]; box.className = 'wy ' + x.c; asked = false; box.scrollTop = 0;
    box.innerHTML = `<div class="bar" aria-hidden="true">${S.map((_, i) => `<i class="${i <= at ? 'on' : ''}"></i>`).join('')}</div><button type="button" class="x" data-wx aria-label="Close">✕</button>
      <section class="sl" data-id="${x.id}"><div class="tx" aria-live="polite">${x.k ? `<p class="k">${x.k}</p>` : ''}<h2>${x.h}</h2>${x.p ? `<p class="p">${x.p}</p>` : ''}<div class="go">${buttons(x)}</div>${x.note && !opts.preview ? `<p class="note">${x.note}</p>` : ''}</div><div class="vs">${x.v}</div></section>`;
    if (x.run) x.run(box);
  }
  const buttons = (x) => (x.last ? '<button type="button" data-share>Share</button><button type="button" class="b" data-end>Back to chess</button>' : x.guess && !x.told ? '<button type="button" class="b" data-tell>Just tell me</button>' : `<button type="button" data-next>${x.next || 'Next'}</button>${moment(x.id, D) ? '<button type="button" class="b" data-share>Share</button>' : ''}`) + (at && !x.last ? '<button type="button" class="b" data-back>Back</button>' : '');
  // the next colour comes in square by square, like a board being laid
  function go(to) {
    if (to < 0 || to >= S.length || to === at || turning % 2) return; const t = ++turning; S[to].told = false;
    const show = () => { at = to; paint(); box.focus({ preventScroll: true }); }; if (calm()) { show(); turning++; return; }
    const c = document.createElement('div'); c.className = 'chk'; c.style.setProperty('--n', GROUND[S[to].c]); c.innerHTML = Array.from({ length: 40 }, (_, i) => { const r = i >> 3, f = i & 7; return `<i style="--d:${(to > at ? f : 7 - f) * 28 + ((r + f) % 2) * 130}ms"></i>`; }).join('');
    box.appendChild(c); setTimeout(() => { if (!box || turning !== t) return; show(); const o = c.cloneNode(true); o.className = 'chk out'; box.appendChild(o); setTimeout(() => o.remove(), 700); turning++; }, 640);
  }
  function tell(pick) {
    const x = S[at]; if (!x.guess || x.told) return; x.told = true;
    const a = x.answer(pick != null ? pick : x.id === 'square' ? D.square.fav : D.first.role);
    if (pick == null) { a.h = x.id === 'square' ? sq(D.square.fav) : `Your ${role(D.first.role)}`; a.p = a.p.replace('You saw it coming. It did not. ', ''); }
    a.paint(box.querySelector('.vs')); box.querySelector('h2').innerHTML = a.h; box.querySelector('.p').innerHTML = a.p; box.querySelector('.k').textContent = 'The answer'; box.querySelector('.go').innerHTML = buttons(x);
    if (pick == null) box.querySelectorAll('.said').forEach((e) => e.classList.remove('said'));
    box.querySelector('[data-next]').focus({ preventScroll: true });
  }
  // closing early asks once, because it does not open again
  function leave() { if (asked || opts.preview || S[at].last) return close(); asked = true; const b = box.querySelector('.x'); b.classList.add('sure'); b.textContent = 'Close for good?'; b.setAttribute('aria-label', 'Close for good? It does not open again.'); }
  function click(e) {
    const b = e.target.closest('button'); if (!b) return;
    if ('wx' in b.dataset) return leave(); if ('end' in b.dataset) return close(); if ('next' in b.dataset) return go(at + 1); if ('back' in b.dataset) return go(at - 1);
    if ('tell' in b.dataset) return tell(null); if (b.dataset.sq) return tell(+b.dataset.sq); if (b.dataset.role) return tell(b.dataset.role);
    if ('share' in b.dataset) return share(b); if ('shx' in b.dataset) return unshare();
    if (b.dataset.shape) return shape(b.dataset.shape); if (SH && SH.f && 'send' in b.dataset) return send(); if (SH && SH.f && 'copy' in b.dataset) return copy(); if (SH && SH.f && 'save' in b.dataset) return save();
  }
  // a swipe turns the page (never past a guess that is still open)
  function swipes(el) {
    let x0 = null, y0 = 0; el.addEventListener('touchstart', (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; }, { passive: true });
    el.addEventListener('touchend', (e) => { if (x0 === null || !box || SH) return; const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0, x = S[at]; x0 = null; if (Math.abs(dx) < 50 || Math.abs(dy) > Math.abs(dx) * 0.7) return; if (dx > 0) go(at - 1); else if (!x.guess || x.told) go(at + 1); }, { passive: true });
  }
  // ----- sharing: this screen (or the whole year, at the end) as a picture, made in the browser; nothing is put online by us -----
  let SH = null;                                                                 // the open panel: { el, from (the button), shape, f (the finished picture) }
  const fileOf = () => new File([SH.f], `my-chess-${D.year}${S[at].last ? '' : '-' + S[at].id}.png`, { type: 'image/png' });
  const sends = () => { try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.png', { type: 'image/png' })] })); } catch { return false; } };
  const copies = () => !!(navigator.clipboard && navigator.clipboard.write && window.ClipboardItem);
  function share(from) {
    if (SH || turning % 2) return; const el = document.createElement('div'), a = sends(), c = copies(); el.className = 'wysh';
    el.innerHTML = `<div class="wyshb" role="dialog" aria-modal="true" aria-labelledby="wyshh"><canvas width="1080" height="1920" role="img" aria-label="The picture you are sharing"></canvas><div class="wysht"><h3 id="wyshh">${S[at].last ? 'Share your year' : 'Share this one'}</h3><p>${S[at].last ? 'Your name and your numbers.' : 'Your name and this number.'} No opponent is named.</p>
      <div class="wyshs" role="group" aria-label="Shape"><button type="button" data-shape="story">Story</button><button type="button" data-shape="post">Post</button></div>
      <div class="wysha">${a ? '<button type="button" data-send>Send it</button>' : ''}${c ? `<button type="button"${a ? ' class="b"' : ''} data-copy>Copy picture</button>` : ''}<button type="button"${a || c ? ' class="b"' : ''} data-save>Save picture</button><button type="button" class="b" data-shx>Close</button></div><p class="wyshm" role="status"></p></div></div>`;
    el.addEventListener('pointerdown', (e) => { if (e.target === el) { e.preventDefault(); unshare(); } });
    box.appendChild(el); SH = { el, from }; shape('story'); el.querySelector('.wysha button').focus({ preventScroll: true });
  }
  function unshare() { if (!SH) return; const f = SH.from; SH.el.remove(); SH = null; if (f && f.isConnected) f.focus({ preventScroll: true }); }
  async function shape(k) {
    const me = SH, cv = document.createElement('canvas'); me.shape = k; me.f = null; note('');
    me.el.querySelectorAll('[data-shape]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.shape === k)); me.el.querySelectorAll('[data-send],[data-copy],[data-save]').forEach((b) => { b.disabled = true; });
    cv.width = 1080; cv.height = k === 'story' ? 1920 : 1350; const x = S[at];
    if (document.fonts) await Promise.all([document.fonts.load('40px Anton'), document.fonts.load('800 40px "Noto Sans"')]).catch(() => {});
    let f = null; try { if (x.last) await card(cv, D); else await draw(cv, D, moment(x.id, D), x.c); f = await new Promise((ok) => cv.toBlob(ok, 'image/png')); } catch {}
    if (SH !== me || me.shape !== k) return;   // closed, or the other shape was picked meanwhile
    if (!f) return note('The picture could not be made. Pick a shape to try again.');
    const on = me.el.querySelector('canvas'); on.width = cv.width; on.height = cv.height; on.getContext('2d').drawImage(cv, 0, 0); me.f = f;   // ready before the press: browsers only allow sharing straight from one
    me.el.querySelectorAll('button').forEach((b) => { b.disabled = false; });
  }
  const note = (t) => { if (SH) SH.el.querySelector('.wyshm').textContent = t; };
  async function send() { try { await navigator.share({ files: [fileOf()], text: `My ${D.year} in chess. Play me at ${location.origin}` }); } catch (e) { if (e.name !== 'AbortError') note('That did not work here. Save the picture instead.'); } }
  async function copy() { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': SH.f })]); note('Copied. Paste it in any chat.'); } catch { note('Copying is blocked here. Save the picture instead.'); } }
  function save() { const a = document.createElement('a'), f = fileOf(); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); note('Saved to your downloads.'); }
  function keys(e) {
    if (e.key === 'Tab') { if (SH) { const l = [...SH.el.querySelectorAll('button:not(:disabled)')], i = l.indexOf(document.activeElement); e.preventDefault(); l[(i + (e.shiftKey ? -1 : 1) + l.length) % l.length].focus(); } return; }
    e.stopPropagation();                                              // the page behind has shortcuts of its own
    if (SH) { if (e.key === 'Escape') { e.preventDefault(); unshare(); } return; }
    if (e.key === 'Escape') { e.preventDefault(); leave(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); const x = S[at]; if (x.guess && !x.told) tell(null); else go(at + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); }
  }
})();
