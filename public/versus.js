// "The big chess app" against this site, side by side (the 'vs' format in the clip maker). Three stories, one after the other: review, ads, puzzles.
// It never shows or names the other app: a plain grey made-up one stands in for it. Only what their own pages say about the free plan (checked 27 Dec 2026):
//   one game review a day    https://www.chess.com/article/view/chesscom-features
//   three rated puzzles a day https://support.chess.com/en/articles/8608686-how-do-puzzles-work-on-chess-com
//   ads until you pay         https://www.chess.com/blog/instructor-diego/which-chess-com-subscription-is-actually-worth-it
// Look at those again now and then: if one changes, change or drop its story here. CHECKED is on the video.
// Versus.make({ n, puzzle, num, url, pieces, ac, onProgress }) -> what Clips.make gives. Uses Clips and Chess.
(function () {
  const CHECKED = 'dec 2026', W = 1080, H = 1920, C = self.Clips, { FONT, rrect, meme, clamp01, ease, pop } = C;
  const X0 = 112, CW = 418, X1 = W - X0 - CW, Y = 560, CH = 1000, SQ = CW / 8, BY = Y + 96;       // two columns inside what Instagram never covers
  const GREEN = '#81b64c', GREY = '#8a8a8a', RED = '#fa412d';
  const line = (s) => { let st = Chess.initial(); const out = [{ st, last: null }]; for (const u of s.split(' ')) { const m = Chess.findUci(st, u); st = Chess.apply(st, m); out.push({ st, last: m }); } return out; };
  const LEGAL = 'e2e4 e7e5 g1f3 d7d6 f1c4 c8g4 b1c3 g7g6 f3e5 g4d1 c4f7 e8e7 c3d5', BLACKBURNE = 'e2e4 e7e5 g1f3 b8c6 f1c4 c6d4 f3e5 d8g5 e5f7 g5g2 h1f1 g2e4 c4e2 d4f3', CARO = 'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 b8d7 d1e2 g8f6 e4d6';
  const KINDS = ['review', 'ads', 'puzzles'];
  // what this, public/levels.js and public/beats.js draw with
  function kit(ctx, pieces) {
  const text = (s, x, y, px, o = {}) => { ctx.font = FONT(px, o.w || 800); ctx.textAlign = o.a || 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = o.c || '#fff'; ctx.fillText(s, x, y, o.max || CW - 24); };
  const box = (x, y, w, h, r, fill) => { rrect(ctx, x, y, w, h, r); ctx.fillStyle = fill; ctx.fill(); };
  // a board of side S. them: theirs is grey. a: how far the last move has slid (1: landed). mark: a round badge on the last move's square
  function board(x, y, S, p, { them, flip, a = 1, mark, dim = 0 } = {}) {
    const q = S / 8, xy = (i) => { const r = Math.floor(i / 8), c = i % 8; return [x + (flip ? 7 - c : c) * q, y + (flip ? 7 - r : r) * q]; };
    for (let i = 0; i < 64; i++) { const [u, v] = xy(i); ctx.fillStyle = (Math.floor(i / 8) + i) % 2 ? (them ? '#777' : '#739552') : them ? '#c9c9c9' : '#ebecd0'; ctx.fillRect(u, v, q + 0.5, q + 0.5); }
    if (p.last) for (const i of [p.last.from, p.last.to]) { const [u, v] = xy(i); ctx.fillStyle = them ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,51,0.5)'; ctx.fillRect(u, v, q, q); }
    if (S >= 700) for (let v = 0; v < 8; v++) {                              // a full size board has its letters and numbers, so a move can be commented
      text(String(flip ? v + 1 : 8 - v), x + 8, y + v * q + 20, 25, { a: 'left', w: 700, c: v % 2 ? '#ebecd0' : '#739552' }); text('abcdefgh'[flip ? 7 - v : v], x + (v + 1) * q - 24, y + S - 19, 25, { a: 'left', w: 700, c: v % 2 ? '#739552' : '#ebecd0' });
    }
    p.st.board.forEach((k, i) => { if (!k || (p.last && i === p.last.to)) return; const [u, v] = xy(i); ctx.drawImage(pieces[k], u, v, q, q); });
    if (p.last) { const [u, v] = xy(p.last.from), [s, t] = xy(p.last.to), e = ease(a), k = p.st.board[p.last.to]; ctx.drawImage(pieces[k], u + (s - u) * e, v + (t - v) * e, q, q);
      if (mark && a >= 1) { ctx.beginPath(); ctx.arc(Math.min(x + S - 18, s + q * 0.92), Math.max(y + 18, t + q * 0.08), S / 18, 0, 7); ctx.fillStyle = { '✓': GREEN, '!!': GREEN, '?': '#e0a030' }[mark] || RED; ctx.fill(); text(mark, Math.min(x + S - 18, s + q * 0.92), Math.max(y + 18, t + q * 0.08) + 2, S / 16, { w: 900 }); } }
    if (dim) { ctx.fillStyle = `rgba(20,20,20,${dim})`; ctx.fillRect(x, y, S, S); }
  }
  function logo(x, y, s) { ctx.save(); ctx.translate(x, y); ctx.scale(s / 64, s / 64); box(4, 4, 38, 38, 7, '#769656'); box(22, 22, 38, 38, 7, '#eeeed2'); ctx.restore(); }
    // the background of the puzzle reels: the board at x, y itself, blurred and dark, a few frames behind (the blur is slow). again(): the next frame blurs anew
    function glass(cv, x, y, S) {
      const soft = document.createElement('canvas'), sx = soft.getContext('2d'), dark = ctx.createRadialGradient(W / 2, H * 0.55, 200, W / 2, H * 0.55, H * 0.75); soft.width = 360; soft.height = 640; let n = 0;
      dark.addColorStop(0, 'rgba(0,0,0,0.45)'); dark.addColorStop(1, 'rgba(0,0,0,0.85)');
      const back = () => {
        if (n++ % 3 === 0) { sx.filter = 'blur(18px)'; sx.drawImage(cv, x, y, S, S, -60, -60, 480, 760); sx.filter = 'none'; }
        ctx.globalAlpha = 1; ctx.fillStyle = '#1b1a17'; ctx.fillRect(0, 0, W, H); ctx.imageSmoothingQuality = 'high'; ctx.globalAlpha = 0.85; ctx.drawImage(soft, 0, 0, W, H); ctx.globalAlpha = 1; ctx.fillStyle = dark; ctx.fillRect(0, 0, W, H);
      };
      back.again = () => { n = 0; }; return back;
    }
    return { text, box, board, logo, glass };
  }

  async function make({ n = 1, puzzle, num = 0, url, pieces: base, ac, onProgress }) {
    if (!C.canRecord()) throw new Error('This browser cannot record video. Use Chrome or Edge on a computer.');
    const kind = KINDS[(((n - 1) % 3) + 3) % 3], pieces = await C.loadPieces(base || '/piece/cburnett/'), host = String(url || location.origin).replace(/^https?:\/\//, '').replace(/\/$/, '');
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d'), cues = [];
    const { text, box, board, logo } = kit(ctx, pieces);
    function columns() {
      box(X0 - 8, Y, CW + 16, CH, 20, '#3a3a3a'); box(X1 - 8, Y, CW + 16, CH, 20, '#211f1c'); ctx.lineWidth = 4; ctx.strokeStyle = GREEN; rrect(ctx, X1 - 8, Y, CW + 16, CH, 20); ctx.stroke();
      text('the big chess app', X0 + CW / 2, Y + 50, 36, { c: '#c4c4c4' });
      ctx.font = FONT(44, 800); const w = ctx.measureText('Chess.').width, x = X1 + (CW - w - 66) / 2; logo(x, Y + 24, 52); text('Chess', x + 66, Y + 50, 44, { a: 'left' }); const w2 = ctx.measureText('Chess').width; text('.', x + 66 + w2, Y + 50, 44, { a: 'left', c: GREEN });
    }
    const button = (x, y, w, h, s, bg, px = 34, down = 0) => { if (!down) box(x, y + 6, w, h, 14, 'rgba(0,0,0,0.35)'); box(x, y + (down ? 5 : 0), w, h, 14, bg); text(s, x + w / 2, y + h / 2 + (down ? 5 : 0) + 2, px, { max: w - 20 }); };
    // the wall they put up: a: seconds since it came
    function wall(a, l1, l2, btn) {
      if (a <= 0) return; const s = pop(a / 0.25), cx = X0 + CW / 2, cy = BY + CW / 2, sh = Math.sin(a * 60) * 9 * Math.max(0, 1 - a / 0.4);
      ctx.save(); ctx.translate(cx + sh, cy); ctx.scale(s, s); ctx.translate(-cx, -cy); box(X0 + 14, BY + 34, CW - 28, 350, 18, '#f1f1f1');
      text('🔒', cx, BY + 88, 62); text(l1, cx, BY + 160, 34, { c: '#222', w: 900, max: CW - 60 }); text(l2, cx, BY + 208, 30, { c: '#555', max: CW - 60 }); button(X0 + 50, BY + 256, CW - 100, 80, btn, GREY, 36); ctx.restore();
    }
    const say = (list, t) => { let c = null; for (const x of list) if (t >= x[0]) c = x; if (c) meme(ctx, c[1], 425, { sizes: [72, 64, 56], maxLines: 2, maxW: 850, age: t - c[0] + (c[0] ? 0 : 1) }); };
    let TF, scene, cta, addr = host, hits = [];

    if (kind === 'review') {
      // three lost games: the move that lost each one, and what the site's own review says was better (checked with Stockfish)
      const G = [[LEGAL, 10, 1, 'you took the queen', 'takes the knight'], [BLACKBURNE, 9, 0, 'you got greedy', 'bishop f7, check'], [CARO, 10, 1, 'you let the mate in', 'knight d to f6']].map(([l, k, flip, bad, best]) => { const p = line(l); return { p, k, flip, bad, best }; });
      const S = [0, 6.1, 9.7]; TF = 13.4; hits = [S[1] + 0.9, S[2] + 0.9];
      const REV = S.map((s, i) => s + (i ? 1.1 : 2.3)); REV.forEach((t) => cues.push([t - 0.15, 1.1, 900], [t + 0.35, 1, 1600]));
      scene = (t) => {
        const i = t >= S[2] ? 2 : t >= S[1] ? 1 : 0, g = G[i], r = t - REV[i], end = g.p[g.p.length - 1], bad = g.p[g.k];
        for (const x of [X0, X1]) {
          const them = x === X0, open = !them || i === 0, rev = r > 0 && open;
          board(x, BY, CW, rev ? bad : end, { them, flip: g.flip, a: rev ? clamp01(r / 0.3) : 1, mark: rev ? '??' : '#', dim: r > 0 && !open ? 0.55 : 0 });
          if (rev) { box(x + 6, BY + CW + 24, CW - 12, 226, 14, them ? '#4a4a4a' : '#2f2c28'); text('Blunder', x + 30, BY + CW + 66, 40, { a: 'left', c: RED, w: 900 }); text(g.bad, x + 30, BY + CW + 116, 32, { a: 'left', max: CW - 60 }); text('better: ' + g.best, x + 30, BY + CW + 186, 32, { a: 'left', c: them ? '#ddd' : GREEN, max: CW - 60 }); }
          else if (r <= 0) { text('you lost', x + CW / 2, BY + CW + 66, 44, { w: 900 }); button(x + 40, BY + CW + 126, CW - 80, 96, 'Game review', them ? GREY : GREEN, 38, r > -0.15); }
          else { text('free reviews left', x + CW / 2, BY + CW + 72, 34, { c: '#c4c4c4' }); text('0', x + CW / 2, BY + CW + 166, 110, { c: RED, w: 900 }); }
          text(them ? '1 free review a day' : 'review every game', x + CW / 2, Y + CH - 126, 38, { c: them ? '#c4c4c4' : GREEN, w: 900 }); text(them ? 'then you pay or wait' : 'free', x + CW / 2, Y + CH - 74, 32, { c: them ? '#a5a5a5' : '#fff' });
        }
        if (i) wall(r, 'No free reviews left', 'Come back tomorrow, or', 'Pay monthly');
        say([[0, 'you lost. so you check what went wrong'], [REV[0] + 0.7, 'ok. fair enough'], [S[1], 'then you lose again'], [REV[1] + 0.3, 'oh. come back tomorrow 🙄'], [S[2], 'and again 💀'], [REV[2] + 0.3, 'one of these still works']], t);
      };
      cta = 'review every game. free 😌';
    } else if (kind === 'ads') {
      const p = line(LEGAL), T0 = 1.1, PER = 0.78, at = (k) => T0 + (k - 1) * PER, AD = [1.5, 3.4, 5.2, 7, 8.6], over = at(p.length - 1) + 0.3; TF = over + 3.3; hits = [over + 0.7];
      for (let k = 1; k < p.length; k++) cues.push([at(k) + 0.2, 0.9, 720]); AD.forEach((t) => cues.push([t, 1.2, 1500]));
      const COL = ['#e0a030', '#c25b8a', '#4f8fc0', '#9a6bc7', '#cf6a3a'], ADS = ['BUY THIS', 'NEW! HOT!', 'DOWNLOAD', 'SPIN TO WIN', 'ONE MORE AD'], AH = [0, 0, 0, 0, 0];
      scene = (t) => {
        let k = 0; for (let i = 1; i < p.length; i++) if (t >= at(i)) k = i; const a = k ? clamp01((t - at(k)) / 0.2) : 1, won = t >= over;
        board(X1, BY, CW, p[k], { a, mark: k === p.length - 1 ? '#' : '' });
        // every ad takes a slice of their column, so their board gets smaller
        const room = CH - 96 - 170, hs = AD.map((s, i) => 88 * ease((t - s) / 0.25)), used = hs.reduce((x, y) => x + y + (y > 1 ? 8 : 0), 0), B = Math.min(CW, room - used), up = hs.map((h, i) => (i % 2 ? 0 : h)), top = up.reduce((x, y) => x + y + (y > 1 ? 8 : 0), 0);
        let y = BY; const ad = (i, yy) => { if (hs[i] < 2) return; ctx.save(); ctx.beginPath(); ctx.rect(X0, yy, CW, hs[i]); ctx.clip(); box(X0, yy, CW, 88, 10, COL[i]); text(ADS[i], X0 + CW / 2, yy + 46, 40, { w: 900 }); box(X0 + CW - 52, yy + 6, 46, 30, 6, 'rgba(0,0,0,0.45)'); text('ad', X0 + CW - 29, yy + 21, 22); ctx.restore(); };
        [0, 2, 4].forEach((i) => { ad(i, y); if (hs[i] > 1) y += hs[i] + 8; }); board(X0 + (CW - B) / 2, y, B, p[k], { them: true, a, mark: k === p.length - 1 && B > 200 ? '#' : '' }); y += B + 10; [1, 3].forEach((i) => { ad(i, y); if (hs[i] > 1) y += hs[i] + 8; });
        if (won) { text('you won', X1 + CW / 2, BY + CW + 66, 44, { w: 900 }); button(X1 + 40, BY + CW + 126, CW - 80, 96, 'Rematch', GREEN, 38); wall(t - over - 0.7, 'Tired of ads?', 'We can fix that', 'Pay monthly'); }
        else { text('ads so far', X1 + CW / 2, BY + CW + 72, 34, { c: '#bababa' }); text('0', X1 + CW / 2, BY + CW + 166, 110, { c: GREEN, w: 900 }); }
        text('ads until you pay', X0 + CW / 2, Y + CH - 126, 38, { c: '#c4c4c4', w: 900 }); text('on the free plan', X0 + CW / 2, Y + CH - 74, 32, { c: '#a5a5a5' }); text('no ads', X1 + CW / 2, Y + CH - 126, 38, { c: GREEN, w: 900 }); text('for anyone', X1 + CW / 2, Y + CH - 74, 32);
        say([[0, 'same game. two chess sites'], [AD[0], 'wait what is that'], [AD[1], 'why is there another one'], [AD[2], 'where is the board going 😭'], [AD[4], 'i can’t see my pieces'], [over, 'mate. i think? 💀']], t);
      };
      cta = 'no ads. just chess';
    } else {
      // three quick mates on both, then the fourth: this reel's own puzzle (/p<num>), locked over there
      const M = [LEGAL, CARO, BLACKBURNE].map((l) => { const p = line(l); return { a: p[p.length - 2], b: p[p.length - 1], flip: l === BLACKBURNE }; }), s0 = Chess.fromFEN(puzzle.fen), m0 = Chess.findUci(s0, puzzle.setup || ''), Q = m0 ? { st: Chess.apply(s0, m0), last: m0 } : { st: s0, last: null };
      const S = [0, 2, 3.5], F = 5.1, side = puzzle.side || Q.st.turn; TF = F + 6; addr = host + '/p' + num; hits = [F + 0.9]; S.forEach((s, i) => cues.push([s + (i ? 0.75 : 1.2), 1.1, 1300])); for (let i = 0; i < 4; i++) cues.push([F + 2 + i, 0.6, 2200]);
      scene = (t) => {
        const four = t >= F, i = t >= S[2] ? 2 : t >= S[1] ? 1 : 0, go = S[i] + (i ? 0.55 : 1), done = four ? 3 : i + (t >= go + 0.2 ? 1 : 0);
        for (const x of [X0, X1]) {
          const them = x === X0;
          if (four) board(x, BY, CW, Q, { them, flip: side === 'b', a: clamp01((t - F - 0.2) / 0.3), dim: them ? 0.6 * clamp01((t - F - 0.7) / 0.2) : 0 });
          else board(x, BY, CW, t >= go ? M[i].b : M[i].a, { them, flip: M[i].flip, a: t >= go ? clamp01((t - go) / 0.2) : 1, mark: t >= go ? '✓' : '' });
          text('puzzles today', x + CW / 2, BY + CW + 60, 34, { c: them ? '#c4c4c4' : '#bababa' });
          for (let d = 0; d < 3; d++) { const cx = x + CW / 2 + (d - 1) * 104, on = d < done; ctx.beginPath(); ctx.arc(cx, BY + CW + 142, 40, 0, 7); ctx.fillStyle = on ? (them ? GREY : GREEN) : '#555'; ctx.fill(); if (on) text('✓', cx, BY + CW + 145, 44, { w: 900 }); }
          if (four && t > F + 0.8) text(them ? '3 of 3 used' : `now this one: ${side === 'w' ? 'white' : 'black'} to move`, x + CW / 2, BY + CW + 222, 32, { c: them ? RED : GREEN, max: CW - 30 });
          text(them ? '3 rated puzzles a day' : 'as many as you want', x + CW / 2, Y + CH - 126, 38, { c: them ? '#c4c4c4' : GREEN, w: 900 }); text(them ? 'then you pay or wait' : 'free', x + CW / 2, Y + CH - 74, 32, { c: them ? '#a5a5a5' : '#fff' });
        }
        if (four) wall(t - F - 0.9, 'That was number 3', 'Come back tomorrow, or', 'Pay monthly');
        say([[0, 'solving puzzles on two chess sites'], [S[1], 'two. easy'], [S[2], 'three. i’m on fire 🔥'], [F, 'ok number four'], [F + 1, 'you ran out. of puzzles?? 😭'], [F + 3.2, `the right one still works. ${puzzle.mateIn ? 'mate in ' + puzzle.mateIn : 'best move'}?`]], t);
      };
      cta = 'solve it yourself. link in the caption';
    }
    hits.forEach((t) => cues.push([t, 1.6, 260]));
    const TOTAL = TF + 2.8, bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#26241f'); bg.addColorStop(1, '#1b1a17');
    function frame(t) {
      ctx.globalAlpha = 1; ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H); ctx.imageSmoothingQuality = 'high'; columns(); scene(Math.min(t, TF));
      text(`their free plan, checked ${CHECKED}`, W / 2, Y + CH + 34, 26, { c: '#8f8b86', w: 600, max: 800 });
      if (t >= TF) {
        const a = ease((t - TF) / 0.25); ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = 'rgba(20,19,17,0.93)'; ctx.fillRect(0, 0, W, H); logo(W / 2 - 90, 560, 180); ctx.restore();
        meme(ctx, cta, 900, { sizes: [92, 80, 70], maxW: 850, alpha: a, age: t - TF }); ctx.save(); ctx.globalAlpha = a; ctx.font = FONT(46, 800); const w = Math.min(850, ctx.measureText(addr).width + 70); box((W - w) / 2, 1080, w, 96, 48, '#fff'); text(addr, W / 2, 1130, 46, { c: '#1c1b19', max: 800 }); ctx.restore();
      }
    }
    await document.fonts.load(FONT(40, 800)).catch(() => {});
    return C.film({ TOTAL, frame, cv, ac, onProgress, cues, drop: hits[hits.length - 1], seed: n * 5 + 1, extra: { format: 'vs', num, part: 0, story: kind, seconds: Math.round(TOTAL), canvas: cv, frame } });
  }
  function caption(out, url) {
    const top = { review: 'the big chess app gives you one free game review a day. i lose way more than once a day', ads: 'i just wanted to play chess', puzzles: `they stop you after 3. have a go at the fourth one, puzzle #${out.num}, no account needed` }[out.story];
    return `${top}\n\n${out.story === 'puzzles' ? `${url}/p${out.num}` : `we play here, it’s free and there’s no ads: ${url}`}\n\n#chess #chessmemes #chesstok #shorts\n.\n.\n.\n${C.KEYWORDS}`;
  }
  self.Versus = { make, caption, KINDS, kit };
})();
