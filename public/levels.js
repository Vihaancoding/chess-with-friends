// "3 levels" (the 'levels' format in the clip maker): three real puzzles, each harder than the last. The first two are answered in the video, the
// third is left open for the comments and can be solved at /p<num>. Levels.make({ num, levels: [puzzle, puzzle, puzzle], url, pieces, ac, onProgress })
// -> what Clips.make gives. levels comes from lib/reelpuz.js; only the first two have a win. Uses Clips, Chess and the drawing kit of versus.js.
(function () {
  const W = 1080, H = 1920, C = self.Clips, { FONT, meme, clamp01, ease } = C, S = 860, X = (W - S) / 2, Y = 570, COL = ['#81b64c', '#e0a030', '#fa412d'];
  // when each level starts, when its answer lands (the third has none), and where the end begins
  const START = [0, 5.7, 11.2], LAND = [4.3, 9.8, 99], TF = 16.4, TOTAL = TF + 3.4;

  async function make({ num, levels, url, pieces: base, ac, onProgress }) {
    if (!C.canRecord()) throw new Error('This browser cannot record video. Use Chrome or Edge on a computer.');
    const pieces = await C.loadPieces(base || '/piece/cburnett/'), addr = `${String(url || location.origin).replace(/^https?:\/\//, '').replace(/\/$/, '')}/p${num}`;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d'), { text, box, board, glass } = Versus.kit(ctx, pieces);
    const L = levels.map((p) => {
      const s0 = Chess.fromFEN(p.fen), m0 = Chess.findUci(s0, p.setup), st = Chess.apply(s0, m0), win = p.win && Chess.findUci(st, p.win.u);
      return { p, flip: p.side === 'b', ask: { st, last: m0 }, won: win && { st: Chess.apply(st, win), last: win }, goal: p.mateIn ? `checkmate in ${p.mateIn === 1 ? 'one' : p.mateIn}` : 'find the best move' };
    });
    const say = [[0, '3 puzzles. can you get them all?'], [1.7, `level 1. ${L[0].goal}`], [LAND[0], `${L[0].p.win.san}. ok, that was easy`], [START[1], `level 2. ${L[1].goal}`], [LAND[1], `${L[1].p.win.san}. still with me?`],
      [START[2], `level 3. ${L[2].goal}`], [START[2] + 2.4, 'no answer this time. do you see it?'], [TF, 'what level did you get to? comment your move 👇']];
    const cues = [[0.1, 1, 700], ...START.slice(1).map((t) => [t, 1.3, 500]), ...LAND.slice(0, 2).map((t) => [t + 0.15, 1.5, 1300]), ...[0, 1, 2].flatMap((i) => [3, 2, 1].map((k) => [(i < 2 ? LAND[i] : TF) - k * 0.7, 0.5, 2200])), [TF, 1.6, 260]];
    const level = (i, t, dx) => {
      const l = L[i], done = l.won && t >= LAND[i], at = t - START[i] - 0.45;
      board(X + dx, Y, S, done ? l.won : l.ask, { flip: l.flip, a: clamp01(done ? (t - LAND[i]) / 0.25 : at / 0.35), mark: done ? '✓' : '' });
      text(`${l.p.side === 'w' ? 'white' : 'black'} to move`, X + dx + 4, Y + S + 48, 40, { a: 'left', w: 900, max: 420 }); text(`rated ${l.p.rating}`, X + dx + S - 4, Y + S + 48, 40, { a: 'right', c: '#bababa', max: 400 });
      const left = done ? 0 : 1 - clamp01((t - START[i]) / ((i < 2 ? LAND[i] : TF) - START[i]));
      box(X + dx, Y + S + 88, S, 14, 7, '#3a3834'); if (left > 0.01) box(X + dx, Y + S + 88, S * left, 14, 7, COL[i]);
    };
    const back = glass(cv, X, Y, S);
    function frame(t) {
      back();
      const i = t >= START[2] ? 2 : t >= START[1] ? 1 : 0, go = i ? ease((t - START[i]) / 0.35) : 1;
      if (go < 1) level(i - 1, START[i] - 0.01, -W * go); level(i, t, W * (1 - go));
      for (let k = 0; k < 3; k++) {                                          // the three steps: passed, this one, still to come
        const x = W / 2 + (k - 1) * 150, on = k <= i, past = t >= LAND[k]; if (k) box(x - 112, 247, 74, 8, 4, on ? COL[k] : '#4a4742');
        ctx.beginPath(); ctx.arc(x, 251, k === i ? 44 : 36, 0, 7); ctx.fillStyle = on ? COL[k] : '#4a4742'; ctx.fill(); text(past ? '✓' : String(k + 1), x, 254, k === i ? 48 : 40, { w: 900 });
      }
      let c = say[0]; for (const x of say) if (t >= x[0]) c = x;
      meme(ctx, c[1], 430, { sizes: [80, 70, 62], maxLines: 2, maxW: 900, age: t - c[0] + (c[0] ? 0 : 1) });
      if (t >= TF + 0.5) { const a = ease((t - TF - 0.5) / 0.25); ctx.save(); ctx.globalAlpha = a; ctx.font = FONT(38, 800); const w = Math.min(900, ctx.measureText(addr).width + 60); box((W - w) / 2, Y + S + 74, w, 82, 41, '#fff'); text(addr, W / 2, Y + S + 117, 38, { c: '#1c1b19', max: 840 }); ctx.restore(); }
    }
    await document.fonts.load(FONT(40, 800)).catch(() => {}); frame(0); back.again();          // once before the video, so its first frame has the board behind it too
    return C.film({ TOTAL, frame, cv, ac, onProgress, cues, drop: START[2], seed: num, extra: { format: 'levels', num, part: 0, story: '', seconds: Math.round(TOTAL), canvas: cv, frame } });
  }
  const caption = (out, url) => `3 puzzles, each one harder than the last. how far did you get?\n\ncomment your level, and your move for level 3 👇\n\nfollow for a new puzzle every day ♟️\n\nsolve level 3 here, no account needed:\n${url}/p${out.num}\n\n#chess #chesspuzzle #chesstactics #chesstok #shorts\n.\n.\n.\n${C.KEYWORDS}`;
  self.Levels = { make, caption };
})();
