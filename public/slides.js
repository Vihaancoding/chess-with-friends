// Swipe posts for Instagram: 2 to 10 pictures (1080x1350, JPEG) people swipe through, drawn on a canvas. Slides.make(kind) makes
//   swpuz: a real numbered puzzle (lib/reelpuz.js): the position, a hint, the answer · swfeat: one feature of the site, told in a few
//   pictures (SETS, in turn) · swtip: a chess tip (public/tips.js)
// -> { pics: [JPEG blobs], cap, name }. Posted by public/autopost.js; Slides.panel() is the admin page's "make one and look at it".
// The names, scores and chats in the pictures are made up. Uses the page's globals: $, api, esc, setHTML, loadScript, Clips, Chess, PIECE_HOME.
(function () {
  const W = 1080, H = 1350, M = 60, BG = '#302e2b', PANEL = '#262522', DEEP = '#1f1e1b', INK = '#fff', MUTED = '#b5b3b0', GREEN = '#81b64c', GOLD = '#f7c631', RED = '#fa412d';
  const NAMES = { swpuz: 'puzzle', swfeat: 'site feature', swtip: 'chess tip' }, PIECE = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' }, cap1 = (s) => s.replace(/(^|[.?!] )(\p{L})/gu, (x) => x.toUpperCase());
  let c = null, X = null, art = null, soft = MUTED;                        // the canvas, the piece pictures, the colour of small text (lighter on a green cover)

  // ---------- drawing ----------
  const box = (x, y, w, h, r, fill) => { X.fillStyle = fill; Clips.rrect(X, x, y, w, h, r); X.fill(); };
  const text = (s, x, y, px, { w = 600, col = INK, al = 'left', it = '' } = {}) => { X.font = it + Clips.FONT(px, w); X.fillStyle = col; X.textAlign = al; X.textBaseline = 'alphabetic'; X.fillText(s, x, y); return X.measureText(s).width; };
  const mid = (s, y, px, o) => text(s, W / 2, y, px, { al: 'center', ...o });
  function para(s, x, y, px, maxW, o = {}) { X.font = Clips.FONT(px, o.w || 600); const l = Clips.lines(X, s, maxW); l.forEach((t, i) => text(t, o.al === 'center' ? x + maxW / 2 : x, y + i * px * 1.3, px, o)); return y + l.length * px * 1.3; }
  // the headline and the line under it; -> where the picture can start
  function head(h, s, big) {
    X.font = Clips.FONT(80, 800); const f = Clips.fit(X, h, W - 2 * M, big ? 4 : 2, big ? [104, 92, 80] : [76, 68, 60, 54], 800); let y = M + f.px * 0.95;
    for (const l of f.l) { text(l, M, y, f.px, { w: 800 }); y += f.px * 1.14; }
    if (s) { y += 2; y = para(s, M, y, big ? 46 : 42, W - 2 * M, { col: soft }); }
    return y - 10;
  }
  function foot(i, n) {
    box(M, H - 74, 22, 22, 5, soft === MUTED ? '#739552' : '#2f4a1e'); box(M + 11, H - 63, 22, 22, 5, '#ebecd0'); const w = text('Chess', M + 46, H - 44, 32, { w: 800 }); text('.', M + 46 + w, H - 44, 32, { w: 800, col: soft === MUTED ? GREEN : INK });
    if (i < n - 1) text(i ? '→' : 'swipe →', W - M, H - 44, 32, { w: 700, al: 'right', col: i ? MUTED : INK });
  }
  // a board of width bw at x, y; o: last, flip, arrows ['e2e4'], ring (a square), bare (no pieces, as when paused)
  function board(st, x, y, bw, o = {}) {
    const q = bw / 8, at = (s) => (o.flip ? 63 - s : s), xy = (s) => [x + (at(s) % 8) * q, y + Math.floor(at(s) / 8) * q];
    X.save(); Clips.rrect(X, x, y, bw, bw, 10); X.clip();
    for (let s = 0; s < 64; s++) {
      const [a, b] = xy(s), dark = (Math.floor(s / 8) + s) % 2; X.fillStyle = o.bare ? (dark ? '#262422' : '#2d2b28') : dark ? '#739552' : '#ebecd0'; X.fillRect(a, b, q + 0.5, q + 0.5);
      if (!o.bare && o.last && (s === o.last.from || s === o.last.to)) { X.fillStyle = 'rgba(255,255,51,.5)'; X.fillRect(a, b, q + 0.5, q + 0.5); }
      if (o.ring === s) { X.lineWidth = q * 0.09; X.strokeStyle = '#f7c631'; X.strokeRect(a + q * 0.05, b + q * 0.05, q * 0.9, q * 0.9); }
    }
    if (!o.bare) {
      for (let v = 0; v < 8; v++) { const px = Math.round(q * 0.2), col = v % 2 ? '#ebecd0' : '#739552'; text(String(o.flip ? v + 1 : 8 - v), x + q * 0.06, y + v * q + px, px, { w: 700, col }); text('abcdefgh'[o.flip ? 7 - v : v], x + (v + 1) * q - q * 0.06, y + bw - q * 0.07, px, { w: 700, al: 'right', col: v % 2 ? '#739552' : '#ebecd0' }); }
      for (const u of o.arrows || []) {
        const p = (n) => { const [a, b] = xy('abcdefgh'.indexOf(u[n]) + (8 - +u[n + 1]) * 8); return [a + q / 2, b + q / 2]; }, [x0, y0] = p(0), [x1, y1] = p(2), d = Math.hypot(x1 - x0, y1 - y0), g = Math.atan2(y1 - y0, x1 - x0);
        X.save(); X.translate(x0, y0); X.rotate(g); X.globalAlpha = 0.85; X.fillStyle = '#f7a31c'; X.beginPath(); X.moveTo(q * 0.3, -q * 0.1); X.lineTo(d - q * 0.38, -q * 0.1); X.lineTo(d - q * 0.38, -q * 0.27); X.lineTo(d, 0); X.lineTo(d - q * 0.38, q * 0.27); X.lineTo(d - q * 0.38, q * 0.1); X.lineTo(q * 0.3, q * 0.1); X.closePath(); X.fill(); X.restore();
      }
      for (let s = 0; s < 64; s++) if (st.board[s]) { const [a, b] = xy(s); X.drawImage(art[st.board[s]], a + q * 0.03, b + q * 0.03, q * 0.94, q * 0.94); }
    }
    X.restore();
  }
  // the biggest board that fits under y
  const under = (y, st, o) => { const bw = Math.min(W - 2 * M, H - 104 - y); board(st, (W - bw) / 2, y, bw, o); return [(W - bw) / 2, bw]; };
  const centre = (y, h) => y + Math.max(20, (H - 100 - y - h) / 2);        // where a card h high sits in what is left under y

  // ---------- the site's own things, drawn ----------
  const GAME = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R b KQkq - 0 5';
  function chat(y0, list) {                                                // [who, words, spectator?] or ['!', 'an announcement']
    const row = 128, h = list.length * row + 70, y = centre(y0, h); box(M, y, W - 2 * M, h, 24, PANEL);
    list.forEach(([who, t, sp], i) => {
      const b = y + 116 + i * row; if (who === '!') { text('🤐 ' + t, M + 40, b, 52, { w: 800, it: 'italic ', col: '#ff9d92' }); return; }
      let x = M + 40; x += text(who, x, b, 50, { w: 800 }) + 16; if (sp) { X.font = Clips.FONT(22, 800); const w = X.measureText('SPECTATOR').width; box(x, b - 30, w + 20, 36, 8, '#45433f'); text('SPECTATOR', x + 10, b - 4, 22, { w: 800, col: '#cfcdca' }); x += w + 34; } text(t, x, b, 50);
    });
  }
  function button(y, t, col = GREEN, dark = '#45753c', w = 560, h = 116) { box((W - w) / 2, y + h * 0.07, w, h, h * 0.18, dark); box((W - w) / 2, y, w, h, h * 0.18, col); const f = Clips.fit(X, t, w - 90, 1, [0.44, 0.38, 0.33].map((k) => Math.round(h * k)), 800); mid(t, y + h / 2 + f.px * 0.36, f.px, { w: 800 }); }
  const bigButton = (y, t, col, dark) => button(centre(y, 230), t, col, dark, W - 2 * M, 210);
  function paused(y0) { const [x, bw] = under(y0, null, { bare: true }), y = y0 + bw / 2 - 170, w = Math.min(720, bw - 60); box((W - w) / 2, y, w, 340, 24, DEEP); mid('Game paused', y + 86, 54, { w: 800 }); mid('Emergency pause.', y + 146, 34, { col: MUTED }); mid('Clocks are stopped.', y + 192, 34, { col: MUTED }); box(W / 2 - 120, y + 226, 240, 78, 14, GREEN); mid('I’m back', y + 278, 36, { w: 800 }); return x; }
  function crown(x, y, d) { X.save(); X.translate(x, y); X.scale(d / 24, d / 24); X.translate(-12, -12); const p = new Path2D(Clips.CROWN); X.fillStyle = GOLD; X.fill(p); X.lineWidth = 0.9; X.lineJoin = 'round'; X.strokeStyle = '#6b4e00'; X.stroke(p); X.restore(); }
  function king(y0, who, line, col = GOLD) { const y = centre(y0, 640); box(M, y, W - 2 * M, 640, 24, PANEL); crown(W / 2, y + 205, 320); mid(who, y + 450, 110, { w: 800 }); mid(line, y + 550, 56, { w: 700, col }); }
  function score(y0, a, b, dots) {
    const h = dots ? 640 : 500, y = centre(y0, h); box(M, y, W - 2 * M, h, 24, PANEL);
    for (const [n, v, x, o] of [['Mia', a, 290, b], ['Tom', b, W - 290, a]]) { text(n, x, y + 110, 60, { w: 800, al: 'center' }); text(String(v), x, y + 380, 280, { w: 800, al: 'center', col: v > o ? GREEN : INK }); }
    mid('–', y + 325, 120, { col: MUTED });
    if (dots) { const w = dots.length * 72; [...dots].forEach((d, i) => { X.fillStyle = d === 'w' ? GREEN : '#e0432f'; X.beginPath(); X.arc(W / 2 - w / 2 + 36 + i * 72, y + 490, 23, 0, 7); X.fill(); }); mid('Mia’s last 5 games', y + 580, 38, { col: MUTED }); }
  }
  function list(y0, rows) { const row = Math.min(220, (H - 120 - y0) / rows.length), y = centre(y0, rows.length * row); rows.forEach(([ic, a, b], i) => { const t = y + i * row; box(M, t, W - 2 * M, row - 18, 20, PANEL); const m = t + (row - 18) / 2; text(ic, M + 36, m + 26, 72); text(a, M + 160, m - 8, 50, { w: 800 }); text(b, M + 160, m + 48, 38, { col: MUTED }); }); }
  function form(y0, label, btn) { const y = centre(y0, 480); box(M, y, W - 2 * M, 480, 24, PANEL); box(M + 50, y + 54, W - 2 * M - 100, 150, 18, DEEP); text(label, M + 92, y + 150, 58, { w: 700 }); button(y + 246, btn, GREEN, '#45753c', W - 2 * M - 100, 164); }
  const green = () => { soft = '#e6efdb'; X.fillStyle = '#5b8a3a'; X.fillRect(0, 0, W, H); };
  // the last picture: what to do now
  function end(h, s, url) { green(); const y = head(h, s, true), b = centre(y, 340); box(M, b, W - 2 * M, 340, 24, PANEL); mid('Free. No ads.', b + 110, 60, { w: 800 }); mid('Nothing to install.', b + 188, 60, { w: 800 }); const f = Clips.fit(X, url, W - 2 * M - 60, 1, [48, 44, 40, 36, 32], 800); mid(f.l[0], b + 278, f.px, { w: 800, col: GREEN }); }

  // ---------- the site's features ---------- (how they really work: lib/app.js game_shutup, pause_emergency; lib/king.js)
  const board0 = (y, o) => under(y, Chess.fromFEN(GAME), o);
  const SETS = [
    { id: 'shutup', post: 'yes the shut up button is real. yes we needed it. tag the friend who’d get it first', pics: [
      ['Our chess site has a SHUT UP button', 'For the friend who talks during your game.', (y) => bigButton(y, 'SHUT UP', RED, '#8f2116'), true],
      ['Your friends can watch you play', 'Live, with a chat. So this happens:', (y) => chat(y, [['Leo', 'that was free', 1], ['Leo', 'how do you miss that', 1], ['Mia', 'leo please'], ['Leo', 'I’d have won this by now', 1]])],
      ['So you press it', 'And everybody in the game sees it.', (y) => chat(y, [['Leo', 'how do you miss that', 1], ['!', 'Mia told Leo to SHUT UP.'], ['Tom', 'finally']])],
      ['The rules', '', (y) => list(y, [['👀', 'They can still watch', 'but they can’t type any more'], ['🙅', 'Only for people watching', 'you can’t do it to your opponent'], ['🤐', 'You can both press it', 'that’s a DOUBLE SHUT UP'], ['🔄', 'It ends with the game', 'next game they’re back']])]], end: ['Who gets it first?', 'Play your friends and find out. The link is in the caption.'] },
    { id: 'pause', post: 'not saying we play chess in class. but this button helps. who would you play?', pics: [
      ['How to play chess in class and not get caught', '', (y) => board0(y), true],
      ['The teacher walks over', 'You press emergency pause.', (y) => bigButton(y, '🚨 Emergency pause', '#c8412f', '#7d2318')],
      ['The pieces are gone', 'Both clocks stop, so nobody loses on time.', (y) => paused(y)],
      ['The rules', '', (y) => list(y, [['1️⃣', 'You get one per game', 'so don’t waste it'], ['🔓', 'Only you can unpause it', 'take as long as you need'], ['🚩', 'Don’t fake it', 'your friend can report you']])]], end: ['Who would you play in class?', 'Send them this. The link is in the caption.'] },
    { id: 'crown', post: 'five wins in a row and you’re king. then everyone wants to beat you', pics: [
      ['Win 5 in a row and everyone comes for you', '', (y) => king(y, 'Tom', 'King of the Server'), true],
      ['The longest win streak wears the crown', 'Everybody in your club can see it.', (y) => king(y, 'Tom', '6 wins in a row')],
      ['Then somebody beats you', 'It only takes one game.', (y) => score(y, 1, 0)],
      ['And the crown is gone', 'It goes to the next longest streak.', (y) => list(y, [['📉', 'Tom', 'was king with 6 in a row'], ['👑', 'Mia', '5 wins in a row, new King of the Server'], ['😤', 'Leo', '4 in a row. one more']])]], end: ['Think you’d keep it?', 'Make a club with your friends. The link is in the caption.'] },
    { id: 'score', post: 'who’s actually better, you or your friend? the site keeps count', pics: [
      ['Who’s actually better, you or your friend?', '', (y) => score(y, '?', '?'), true],
      ['“I’m pretty sure I’m winning”', 'No you’re not. The site keeps the score.', (y) => score(y, 7, 5, 'lwwlw')],
      ['It counts from your very first game', '', (y) => list(y, [['⚔️', 'The score between you two', 'every game counts'], ['🔥', 'Who’s on a run', 'your last games'], ['🔁', 'Play again', 'because it’s never settled']])]], end: ['Settle it', 'Send this to the friend who says they’re better. The link is in the caption.'] },
    { id: 'link', post: 'you can play a friend without an account. you just send a link', pics: [
      ['Play chess with a friend without an account', 'Three steps.', (y) => board0(y), true],
      ['1. Type your name', 'Any name.', (y) => form(y, 'Mia', 'Play a friend now')],
      ['2. Send the link', 'In any chat you like.', (y) => form(y, 'the link to your game', 'Copy')],
      ['3. Play', 'They pick a name too, and the game starts.', (y) => board0(y)]], end: ['That’s it', 'Now send it to somebody. The link is in the caption.'] },
    { id: 'all', post: 'we built a chess site for our friends and it got out of hand', pics: [
      ['We made a chess site for our friends. It got out of hand', '', (y) => board0(y), true],
      ['There’s a SHUT UP button', 'For friends who talk while they watch.', (y) => chat(y, [['Leo', 'that was free', 1], ['Mia', 'leo please'], ['!', 'Mia told Leo to SHUT UP.']])],
      ['An emergency pause', 'For when the teacher walks over.', (y) => paused(y)],
      ['A crown', 'For the longest win streak. Everyone wants to end it.', (y) => king(y, 'Tom', '6 wins in a row')],
      ['And it keeps the score', 'With every friend, from the first game.', (y) => score(y, 7, 5, 'lwwlw')],
      ['And the rest', '', (y) => list(y, [['🏆', 'Tournaments', 'the site does the pairings'], ['🧩', 'Puzzles', 'a new one every day'], ['📚', 'Lessons', 'short ones, no account needed']])]], end: ['Which one would you use first?', 'Tell us in the comments. The link is in the caption.'] },
  ];

  // ---------- making one ----------
  const host = () => location.host, tail = (tags) => `\n\n${tags}\n.\n.\n.\n${Clips.KEYWORDS}`;
  function sanWords(st, m) {                                               // "Knight takes d6, check"
    const p = st.board[m.from][1], nx = Chess.apply(st, m), x = Chess.status(nx).reason === 'checkmate' ? '. Checkmate' : Chess.inCheck(nx, nx.turn) ? ', check' : '';
    if (p === 'K' && Math.abs((m.from % 8) - (m.to % 8)) === 2) return 'Castles' + x;
    return `${cap1(PIECE[p])} ${st.board[m.to] || m.enPassant ? 'takes' : 'to'} ${Chess.sqName(m.to)}${m.promo ? `, and it’s a ${PIECE[m.promo.toUpperCase()]}` : ''}${x}`;
  }
  async function puzzle() {
    const r = await api('admin_reel_puzzle', { make: true }); if (!r.ok) throw new Error(r.error || 'Could not put the puzzle on the site.');
    const a = await api('reel_puzzle_show', { n: r.n }); if (!a.ok || !a.facts) throw new Error(a.error || 'Could not get the answer.');
    const F = a.facts, side = F.side === 'w' ? 'White' : 'Black', flip = F.side === 'b', out = []; let st = Chess.fromFEN(F.fen), last = null; const go = (u) => { const m = Chess.findUci(st, u); st = Chess.apply(st, m); last = m; };
    go(F.line[0].uci); const st0 = st, last0 = last, first = Chess.findUci(st, F.line[1].uci), goal = F.mateIn ? `Checkmate in ${F.mateIn}` : 'Find the best move';
    out.push(() => under(head(`${side} to move. ${goal}.`, `Rated ${F.rating}. Swipe for a hint, then the answer.`), st0, { last: last0, flip }));
    out.push(() => under(head(`Hint: look at this ${PIECE[st0.board[first.from][1]]}`, 'The answer is next.'), st0, { last: last0, flip, ring: first.from }));
    for (let i = 1; i < F.line.length; i += 2) {
      const before = i > 1 ? `They play ${F.line[i - 1].san}. Then:` : ''; if (i > 1) go(F.line[i - 1].uci);
      const s0 = st, m = Chess.findUci(st, F.line[i].uci); go(F.line[i].uci); const s1 = st, l1 = last;
      out.push(() => under(head(`${sanWords(s0, m)}.`, before || (F.line.length > 2 ? 'That’s the first move.' : F.mate ? 'That’s it.' : 'That’s the best move.')), s1, { last: l1, flip, arrows: [F.line[i].uci] }));
    }
    out.push(() => end('Did you see it?', 'Send it to a friend who wouldn’t. There’s a new puzzle every day.', host()));
    return { draw: out, name: `chess-swipe-puzzle-${r.n}`, cap: `puzzle #${r.n}. ${side.toLowerCase()} to move${F.mateIn ? `, checkmate in ${F.mateIn}` : ''}. swipe for a hint, then the answer\n\nbe honest, did you see it?\n\nmore like this, you don’t need an account:\n\n${location.origin}/p${r.n}${tail('#chess #chesspuzzle #chesstactics #chesstok')}` };
  }
  async function feature(pick) {
    let i = SETS.findIndex((s) => s.id === pick); if (i < 0) { const r = await api('admin_reel_puzzle', { feat: true }); if (!r.ok) throw new Error(r.error || 'Could not pick a feature.'); i = (r.feat - 1) % SETS.length; }
    const S = SETS[i], draw = S.pics.map(([h, s, pic, big]) => () => { if (big) green(); pic(head(h, s, big) + 10); }); draw.push(() => end(S.end[0], S.end[1], host()));
    return { draw, name: `chess-swipe-${S.id}`, cap: `${S.post}\n\nyou just send your friend a link and play, it’s free: ${location.origin}${tail('#chess #chessmemes #chesstok #playchess')}` };
  }
  async function tip() {
    if (!window.COURSES) await loadScript('lessons.js'); if (!window.ChessTips) await loadScript('tips.js');
    const r = await api('admin_reel_puzzle', { tip: true }); if (!r.ok) throw new Error(r.error || 'Could not pick a tip.');
    const x = ChessTips.tip(COURSES, r.tip), flip = x.side === 'b', says = []; let st = x.st;
    x.mv.forEach((m, i) => { st = Chess.apply(st, m); if (x.say[i]) says.push([x.say[i], st, m, (x.show || {})[i + 1]]); });
    const draw = [() => under(head(cap1(x.hook), 'Swipe to see how.', true), x.st, { flip }), ...says.slice(0, 8).map(([t, s, m, arrows]) => () => under(head(cap1(t), ''), s, { last: m, flip, arrows })), () => end(cap1(x.rule), 'Save this for your next game. The whole lesson is on the site.', host())];
    return { draw, name: `chess-swipe-tip-${x.slug}`, cap: `chess tip: ${x.rule}\n\nsave it for your next game. the whole lesson, no account needed:\n\n${location.origin}/learn-${x.slug}${tail('#chess #chesstips #learnchess #chesstok')}` };
  }
  async function make(kind, { say = () => {}, pick } = {}) {
    if (!self.Clips) await loadScript('clips.js'); say('Making the pictures…');
    art = art || await Clips.loadPieces(PIECE_HOME); await document.fonts.load(Clips.FONT(40, 800)).catch(() => {});
    if (!c) { c = document.createElement('canvas'); c.width = W; c.height = H; X = c.getContext('2d'); }
    const o = await (kind === 'swfeat' ? feature(pick) : kind === 'swtip' ? tip() : puzzle()), pics = [];
    for (const [i, d] of o.draw.entries()) { X.setTransform(1, 0, 0, 1, 0, 0); soft = MUTED; X.fillStyle = BG; X.fillRect(0, 0, W, H); d(); foot(i, o.draw.length); pics.push(await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This browser could not make the picture.'))), 'image/jpeg', 0.92))); }
    return { pics, cap: o.cap, name: o.name };
  }

  // ---------- the admin page ----------
  let urls = [];
  function panel() {
    const el = $('#swipeBox'); if (!el) return;
    setHTML(el, `<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><select id="swKind" aria-label="Which swipe post" style="width:auto"><option value="swpuz">Puzzle</option><option value="swtip">Chess tip</option>${SETS.map((s) => `<option value="${s.id}">Feature: ${esc(s.pics[0][0])}</option>`).join('')}</select><button type="button" class="primary" id="swMake">Make it</button></div>
      <div class="muted" id="swMsg" role="status" style="font-size:.85rem;font-weight:600;margin-top:6px">This only makes it, so you can look at it or post it yourself. To have them posted for you, switch on the swipe posts in the plan above.</div><div id="swOut"></div>`);
    $('#swMake').onclick = async () => {
      const b = $('#swMake'), v = $('#swKind').value, say = (t) => { $('#swMsg').textContent = t; }; b.disabled = true;
      try {
        const o = await make(NAMES[v] ? v : 'swfeat', { say, pick: v }); urls.forEach((u) => URL.revokeObjectURL(u)); urls = o.pics.map((p) => URL.createObjectURL(p));
        setHTML($('#swOut'), `<div style="display:flex;gap:10px;overflow-x:auto;margin-top:10px;padding-bottom:8px">${urls.map((u, i) => `<a href="${u}" download="${esc(o.name)}-${i + 1}.jpg" title="Download picture ${i + 1}" style="flex:none"><img src="${u}" alt="Picture ${i + 1} of ${urls.length}" style="width:216px;border-radius:8px;display:block"></a>`).join('')}</div><button type="button" id="swAll" style="margin:6px 0 8px">Download all ${urls.length}</button><textarea id="swCap" rows="6" aria-label="Caption" style="width:100%">${esc(o.cap)}</textarea>`);
        $('#swAll').onclick = async () => { for (const a of $('#swOut').querySelectorAll('a')) { a.click(); await new Promise((ok) => setTimeout(ok, 300)); } }; say(`${urls.length} pictures. Click one to download it.`);
      } catch (e) { say(`Not made: ${e.message || e}`); }
      b.disabled = false;
    };
  }
  window.Slides = { make, panel, SETS };
})();
