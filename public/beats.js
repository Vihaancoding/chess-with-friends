// Four short reels, each a list of beats on one board (the clip maker's 'elo', 'send', 'blink' and 'ask' formats):
//   elo:   one position, the moves a 400, a 1000 and a 2000 would play (lib/elobank.js)   blink: a mate in 1, three seconds, no answer
//   send:  an opening trap that stops for A or B, one of which walks into it (TRAPS)                                ask:   a question beginners have, answered on the board (ASKS, in turn)
// Beats.make({ kind, turn, num, puzzle, elo, url, pieces, ac, onProgress }) -> what Clips.make gives. Uses Clips, Chess and the drawing kit of versus.js.
// scripts/test-beats.js plays every line here. The elo labels are a joke about a real position: the first move does lose the queen, the last is the solution.
(function () {
  const W = 1080, H = 1920, C = self.Clips, { FONT, meme, clamp01, ease, pop } = C, S = 860, X = (W - S) / 2, Y = 570;
  const RED = '#fa412d', YEL = '#e0a030', GREEN = '#81b64c', KINDS = ['elo', 'send', 'blink', 'ask'];
  // ask: how many moves are played before the friend has to choose; the line goes on with the losing choice, safe is the other one
  const TRAPS = [
    { name: 'scholar’s mate', by: 'w', ask: 5, safe: 'g7g6', line: 'e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7', end: 'checkmate in 4 moves 💀' },
    { name: 'the englund trap', by: 'b', ask: 10, safe: 'b1c3', line: 'd2d4 e7e5 d4e5 b8c6 g1f3 d8e7 c1f4 e7b4 f4d2 b4b2 d2c3 f8b4 d1d2 b4c3 d2c3 b2c1', end: 'checkmate by move 8 💀' },
    { name: 'legal’s mate', by: 'w', ask: 9, safe: 'd6e5', line: 'e2e4 e7e5 g1f3 d7d6 f1c4 c8g4 b1c3 g7g6 f3e5 g4d1 c4f7 e8e7 c3d5', end: 'took the queen. checkmate 💀' },
    { name: 'the fried liver', by: 'w', ask: 9, safe: 'c6a5', line: 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5 d7d5 e4d5 f6d5 g5f7 e8f7 d1f3', end: 'now the king has to run 😭' },
    { name: 'the budapest trap', by: 'b', ask: 14, safe: 'f3e5', line: 'd2d4 g8f6 c2c4 e7e5 d4e5 f6g4 g1f3 b8c6 c1f4 f8b4 b1d2 d8e7 a2a3 g4e5 a3b4 e5d3', end: 'took the bishop. checkmate 💀' },
    { name: 'the blackburne trap', by: 'b', ask: 6, safe: 'f3d4', line: 'e2e4 e7e5 g1f3 b8c6 f1c4 c6d4 f3e5 d8g5 e5f7 g5g2 h1f1 g2e4 c4e2 d4f3', end: 'checkmate with a knight 💀' },
    { name: 'the caro-kann trap', by: 'w', ask: 9, safe: 'e7e6', line: 'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 b8d7 d1e2 g8f6 e4d6', end: 'checkmate on move 6 💀' },
  ];
  // steps: [what it says, the move ('<' back to where it asked), seconds, the badge]. wait: what it says while the viewer thinks
  const stuck = (elo, by, pos, steps, cap) => ({ elo, q: `why am i stuck at ${elo} elo?`, by, [pos.includes('/') ? 'fen' : 'pre']: pos, steps, end: 'what elo are you stuck at? 👇', cap });
  const ASKS = [
    stuck(500, 'b', 'e2e4 d7d5 e4d5 d8d5 b1c3', [['you see a nice pawn move', 'a7a6', 1.4], ['and your queen is gone', 'c3d5', 1.8, '??'], ['before every move, look at what they can take', '<', 2.2], ['queen first. then your plan', 'd5a5', 2, '✓']], 'look for free pieces first. the openings can wait'),
    stuck(800, 'w', 'e2e4 c7c5 g1f3 d7d6 c2c3 g8f6 f1e2 f6e4', [['you just castle', 'e1g1', 1.6, '?'], ['look at every check first', '<', 2], ['check. and their knight is free', 'd1a4', 2.4, '!!']], 'look at every check before you move. every one'),
    { q: 'is it ever worth giving up your queen?', by: 'w', wait: 'would you give up the queen here?', fen: 'r4r1k/6pp/7N/8/2Q5/8/5PPP/6K1 w - - 0 1', steps: [['watch this', 'c4g8', 1.5], ['they have to take it', 'f8g8', 1.5], ['yes. it’s worth it 😌', 'h6f7', 2.2, '#']], end: 'ever done this in a real game? 👇', cap: 'it has a name too: smothered mate' },
    stuck(300, 'b', 'e2e4 e7e5 f1c4 b8c6 d1h5', [['you attack their queen', 'g8f6', 1.4], ['and it’s checkmate', 'h5f7', 1.8, '#'], ['first ask: what do they want?', '<', 2], ['they wanted that pawn. block it', 'g7g6', 2, '✓']], 'after every move they make, ask what they want'),
    stuck(1000, 'w', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 b8d7 c4d5 e6d5', [['free pawn. their knight is pinned', 'c3d5', 1.5], ['it moves anyway', 'f6d5', 1.3], ['so you take the queen', 'g5d8', 1.3], ['check. you have to give yours back', 'f8b4', 2.2, '??'], ['pinned doesn’t mean stuck', '<', 1.8], ['just play your game', 'e2e3', 1.8, '✓']], 'a pinned piece can still move if the check behind it is big enough'),
    stuck(700, 'b', 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5', [['you kick the knight', 'h7h6', 1.4], ['queen and rook, both hit', 'g5f7', 1.9, '??'], ['count who attacks that pawn: two', '<', 2], ['so block the bishop', 'd7d5', 2, '✓']], 'count the attackers, then count the defenders'),
    { q: 'fast games or slow games to get better?', by: 'w', wait: 'you have 3 seconds. go', fen: '4r1k1/5ppp/8/3n4/Q7/8/5PPP/3R2K1 w - - 0 1', steps: [['free knight!', 'd1d5', 1.4], ['oh no', 'e8e1', 1.8, '#'], ['same position, with time to look', '<', 1.8], ['there it is', 'a4e8', 2, '#']], end: 'slow ones. which are you? 👇', cap: 'play slower while you’re learning. you can’t find a move you never had time to look for' },
    stuck(1200, 'w', '4k3/8/3K4/4P3/8/8/8/8 w - - 0 1', [['you push the pawn', 'e5e6', 1.3], ['', 'e8d8', 0.8], ['', 'e6e7', 0.8], ['', 'd8e8', 0.8], ['stalemate. a draw', 'd6e6', 1.8, '½'], ['same position again', '<', 1.4], ['king first. now it wins', 'd6e6', 2, '✓']], 'king in front of the pawn, not behind it'),
    stuck(400, 'w', 'e2e4 d7d6 d2d4 c8g4', [['you follow your plan', 'b1c3', 1.4], ['and your queen is gone', 'g4d1', 1.7, '??'], ['look at that bishop again', '<', 1.8], ['it was free the whole time', 'd1g4', 2.2, '✓']], 'after every move they make, check if it’s just free'),
    stuck(900, 'b', 'e2e4 e7e5 g1f3 g8f6 f3e5 f6e4 d1e2', [['you save your knight', 'e4f6', 1.4], ['check from the queen. and yours is hit', 'e5c6', 2.2, '??'], ['look at what’s lined up with your king', '<', 2], ['so put something in the way', 'd8e7', 2, '✓']], 'when a queen lines up with your king, stop and look'),
    stuck(1400, 'b', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 b8c6 f1c4 g7g6 d4c6 b7c6 e4e5', [['you take the free pawn', 'd6e5', 1.4], ['check. your king has to take', 'c4f7', 1.4], ['', 'e8f7', 0.9], ['and your queen is gone', 'd1d8', 1.8, '??'], ['who guards your queen?', '<', 1.8], ['move the knight. keep the file shut', 'f6g4', 2, '✓']], 'before you open a file, look at who is standing on it'),
    stuck(600, 'b', 'd2d4 d7d5 b1c3 g8f6 c1f4 e7e6 c3b5', [['you just develop', 'f8e7', 1.4], ['king and rook, both hit', 'b5c7', 1.9, '??'], ['see where their knight can jump', '<', 2], ['and guard that square', 'b8a6', 2, '✓']], 'follow their knights. every move'),
    stuck(1100, 'w', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 d7d6 d2d4 b7b5 a4b3 c6d4 f3d4 e5d4', [['you take the pawn back', 'd1d4', 1.4], ['your queen has to move', 'c7c5', 1.2], ['', 'd4e3', 0.9], ['and your bishop is trapped', 'c5c4', 2, '??'], ['which piece is running out of squares?', '<', 2], ['give it a way out', 'c2c3', 2, '✓']], 'it even has a name: the noah’s ark trap'),
    stuck(1300, 'w', 'd2d4 d7d5 c2c4 e7e5 d4e5 d5d4 e2e3 f8b4 c1d2 d4e3', [['you take the bishop', 'd2b4', 1.4], ['check', 'e3f2', 1], ['', 'e1e2', 0.9], ['it turns into a knight. check again', 'f2g1n', 2.2, '??'], ['one move earlier', '<', 1.4], ['just take the pawn', 'f2e3', 2, '✓']], 'look at their checks too, not just yours'),
    stuck(1500, 'b', 'd2d4 d7d5 g1f3 g8f6 c2c4 e7e6 c1g5 b8d7 e2e3 f8e7 b1c3 e8g8 a1c1 f8e8 d1c2 a7a6 c4d5 e6d5 f1d3 c7c6 e1g1 f6e4 g5f4', [['you hold the knight', 'f7f5', 1.3], ['they give up a knight', 'c3d5', 1.2], ['', 'c6d5', 0.9], ['your queen has nowhere to go', 'f4c7', 2, '??'], ['how many squares does your queen have?', '<', 2], ['back it up with a knight', 'd7f6', 2, '✓']], 'count your queen’s escape squares'),
  ];
  const start = (fen) => (fen ? Chess.fromFEN(fen) : Chess.initial());
  function play(at, u) { const m = Chess.findUci(at.st, u); if (!m) throw new Error(`Not a legal move here: ${u}`); return { st: Chess.apply(at.st, m), last: m }; }
  const run = (at, line) => line.split(' ').filter(Boolean).reduce((a, u) => [...a, play(a[a.length - 1], u)], [at]);

  // -> { flip, end, beats: [{ d seconds, at the position, go: its last move slides in, say, mark, col, tag, bar: seconds counted down, pick: the moves to choose from }] }
  function script({ kind, turn = 1, puzzle, elo }) {
    if (kind === 'send') {
      const T = TRAPS[(turn - 1) % TRAPS.length], u = T.line.split(' '), all = run({ st: start(), last: null }, T.line), at = all[T.ask], per = Math.min(0.45, 3 / T.ask), n = u.length - T.ask, bad = turn % 2 ? 'B' : 'A', ok = bad === 'A' ? 'B' : 'A';
      const pick = [[bad, u[T.ask]], [ok, T.safe]].sort((a, b) => (a[0] < b[0] ? -1 : 1)), hook = 'send this to the friend who says they’d beat you';
      return { flip: T.by === 'w', name: T.name, end: `${ok} was safe. what did they pick? 👇`, beats: [{ d: 0.7, at: all[0], say: hook }, ...all.slice(1, T.ask + 1).map((x) => ({ d: per, at: x, go: true, say: hook })),
        { d: 3.4, at, say: 'A or B? one is a trap', bar: 3, pick, foot: `they’re ${T.by === 'w' ? 'black' : 'white'}` },
        ...all.slice(T.ask + 1).map((x, i) => ({ d: i === n - 1 ? 2 : i ? Math.min(0.8, 2.6 / (n - 1)) : 1, at: x, go: true, say: i === n - 1 ? T.end : i ? `${bad} walks into ${T.name}` : `picked ${bad}? uh oh`, mark: i === n - 1 ? (Chess.status(x.st).over ? '#' : '✓') : i ? '' : '??' }))] };
    }
    if (kind === 'ask') {
      const A = ASKS[(turn - 1) % ASKS.length], pre = run({ st: start(A.fen), last: null }, A.pre || ''), ask = pre[pre.length - 1]; let at = ask, was = '';
      return { flip: A.by === 'b', name: A.q, cap: A.cap, end: A.end, beats: [{ d: 1.8, at: ask, say: A.q }, { d: 3.1, at: ask, say: A.wait || 'what would you play here?', bar: 3, foot: `you’re ${A.by === 'w' ? 'white' : 'black'}` }, ...A.steps.map(([say, u, d, mark]) => { at = u === '<' ? ask : play(at, u); was = say || was; return { d, at, go: u !== '<', say: was, mark }; })] };
    }
    const ask = play({ st: start(puzzle.fen), last: null }, puzzle.setup), flip = puzzle.side === 'b', side = flip ? 'black' : 'white';
    if (kind === 'blink') return { flip, name: '', end: '', beats: [{ d: 3, at: ask, go: true, say: 'mate in 1. you have 3 seconds', bar: 3, foot: `${side} to move. pause it if you have to 👀` }, { d: 0.8, at: ask, say: 'time’s up. what was it? 👇', foot: `${side} to move` }] };
    const bad = play(ask, elo.bad), taken = play(bad, elo.takes), safe = play(ask, elo.safe), best = play(ask, puzzle.win.u);
    return { flip, name: '', end: 'send it to the friend who’s the 400 😂', beats: [{ d: 2, at: ask, go: true, say: 'send this to a friend. what elo are they?', foot: `${side} to move` }, { d: 3.2, at: ask, say: 'what would they play?', bar: 3, foot: `${side} to move` },
      { d: 1, at: bad, go: true, say: 'a 400 plays this', tag: ['400 elo', RED], mark: '??' }, { d: 1.2, at: taken, go: true, say: 'bye queen 😭', tag: ['400 elo', RED] }, { d: 1.7, at: safe, go: true, say: 'looks fine. but misses it', tag: ['1000 elo', YEL], mark: '?' }, { d: 2.2, at: best, go: true, say: `${puzzle.win.san}. sees it`, tag: ['2000 elo', GREEN], mark: '!!' }] };
  }

  async function make({ url, pieces: base, ac, onProgress, ...o }) {
    if (!C.canRecord()) throw new Error('This browser cannot record video. Use Chrome or Edge on a computer.');
    const pieces = await C.loadPieces(base || '/piece/cburnett/'), P = script(o);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d'), { text, box, board, glass } = Versus.kit(ctx, pieces), back = glass(cv, X, Y, S);
    let T = 0; const cues = [];
    for (const b of P.beats) { b.t = T; T += b.d; if (b.go) cues.push([b.t + 0.18, 1, 800]); if (b.mark) cues.push([b.t + 0.22, 1.5, /^\?/.test(b.mark) ? 200 : 1400]); for (let k = 1; k <= (b.bar || 0); k++) cues.push([b.t + b.d - b.bar + k - 1, 0.6, 2200]); }
    const TF = T, TOTAL = TF + (P.end ? 2.6 : 0), pill = (s, y, px, bg, col) => { ctx.font = FONT(px, 800); const w = Math.min(900, ctx.measureText(s).width + 64); box((W - w) / 2, y, w, px * 2.1, px, bg); text(s, W / 2, y + px * 1.1, px, { c: col, max: 850 }); };
    // a choice: its move as an arrow with its letter where it starts from
    const mid = (sq) => { const f = sq.charCodeAt(0) - 97, k = 8 - sq[1], q = S / 8; return [X + ((P.flip ? 7 - f : f) + 0.5) * q, Y + ((P.flip ? 7 - k : k) + 0.5) * q]; };
    function arrow(l, u, col, a) {
      const [x1, y1] = mid(u.slice(0, 2)), [x2, y2] = mid(u.slice(2, 4)), g = Math.atan2(y2 - y1, x2 - x1), hx = x2 - Math.cos(g) * 34, hy = y2 - Math.sin(g) * 34; ctx.save(); ctx.globalAlpha = 0.92 * clamp01(a); ctx.strokeStyle = ctx.fillStyle = col; ctx.lineWidth = 20; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(hx, hy); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x2 + Math.cos(g) * 12, y2 + Math.sin(g) * 12); for (const d of [1, -1]) ctx.lineTo(hx - Math.sin(g) * 34 * d, hy + Math.cos(g) * 34 * d); ctx.fill();
      ctx.beginPath(); ctx.arc(x1, y1, 40, 0, 7); ctx.fill(); ctx.restore(); if (a > 0.3) text(l, x1, y1 + 2, 50, { w: 900 });
    }
    // when a line first came up: it is not popped in again when the next beat says the same
    P.beats.forEach((b, i) => { const a = P.beats[i - 1]; b.since = a && a.say === b.say ? a.since : b.t; });
    function frame(t) {
      back(); let b = P.beats[0]; for (const x of P.beats) if (t >= x.t) b = x; const over = P.end && t >= TF;
      board(X, Y, S, b.at, { flip: P.flip, a: b.go ? clamp01((t - b.t) / 0.22) : 1, mark: b.mark || '' });
      if (b.pick && !over) b.pick.forEach(([l, u], i) => arrow(l, u, i ? '#f0a020' : '#2f8fe0', pop((t - b.t - i * 0.12) / 0.2)));
      if (b.tag && !over) { const s = pop((t - b.t) / 0.2); ctx.save(); ctx.translate(W / 2, 262); ctx.scale(s, s); ctx.translate(-W / 2, -262); pill(b.tag[0], 210, 50, b.tag[1], '#fff'); ctx.restore(); }
      meme(ctx, over ? P.end : b.say, 430, { sizes: [84, 74, 64], maxLines: 2, maxW: 900, age: over ? t - TF : t - b.since + (b.since ? 0 : 1) });
      if (b.bar && !over) { const left = Math.min(b.bar, b.t + b.d - t), n = Math.ceil(left); box(X, Y + S + 88, S, 16, 8, 'rgba(0,0,0,0.5)'); if (left > 0.05) { box(X, Y + S + 88, (S * left) / b.bar, 16, 8, n > 2 ? GREEN : n > 1 ? YEL : RED); text(String(n), X + S - 24, Y + S + 48, 52, { w: 900, max: 80 }); } }
      if (b.foot && !over) text(b.foot, X + 4, Y + S + 48, 38, { a: 'left', max: S - 90 });
      if (over) { const a = ease((t - TF - 0.3) / 0.25); if (a > 0) { ctx.save(); ctx.globalAlpha = a; pill(`play ${o.kind === 'ask' ? 'your friends' : 'them'} free, no account. link in bio`, Y + S + 40, 40, '#fff', '#1c1b19'); ctx.restore(); } }
    }
    await document.fonts.load(FONT(40, 800)).catch(() => {}); frame(0); back.again();
    const ask = P.beats.find((b) => b.bar);
    return C.film({ TOTAL, frame, cv, ac, onProgress, cues, drop: ask.t + ask.d, seed: (o.num || o.turn || 1) * 3 + KINDS.indexOf(o.kind), extra: { format: o.kind, num: o.num || 0, part: 0, story: P.name, note2: P.cap || '', seconds: Math.round(TOTAL), canvas: cv, frame } });
  }
  function caption(out, url) {
    const top = { elo: 'send this to the friend who’s definitely the 400 😂', send: `${out.story}. send this to the friend who always says they’d beat you`, blink: `puzzle #${out.num}. mate in 1. did you get it in 3 seconds? comment your move 👇`, ask: `${out.story} ${out.note2}` }[out.format];
    return `${top}\n\n${out.num ? `try this position yourself: ${url}/p${out.num}` : `play your friends free, no account and no ads: ${url}`}\n\nfollow for a new one every day ♟️\n\n#chess #chessmemes #chesstok #chesspuzzle #shorts\n.\n.\n.\n${C.KEYWORDS}`;
  }
  self.Beats = { make, caption, script, KINDS, TRAPS, ASKS };
})();
