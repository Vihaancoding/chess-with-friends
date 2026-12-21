// Clip maker (admin page): turns a Damage Report card and its game into a short portrait video (1080x1920) for
// YouTube Shorts, Instagram Reels and TikTok. It is made to look like someone screen-recorded the real game and edited
// it on their phone: it starts on the board, pieces slide with move sounds, the clocks run, the blunder gets a "??",
// a zoom and a shake, and the captions are short outlined meme text. Drawn on a canvas and recorded in the browser
// (MediaRecorder), so the server does no work. MP4 where the browser can record it (Chrome, Edge, Safari), WebM
// otherwise. Loaded only when an admin opens the clip maker.
// Clips.make({ card, game, url, pieces, lines, onProgress }): lines are the AI's captions (lib/clipai.js), if any
//   -> Promise<{ blob, type, ext, seconds }>
(function () {
  const W = 1080, H = 1920, FPS = 30;
  const BG = '#302e2b', INK = '#ffffff', MUTED = '#9e9b98', RED = '#ca3431', BLUNDER = '#fa412d';
  const LIGHT = '#ebecd0', DARK = '#739552', HI = 'rgba(255, 255, 51, 0.5)';
  const FONT = (px, w = 800) => `${w} ${px}px "Noto Sans", system-ui, -apple-system, "Segoe UI", Arial, sans-serif`;
  const BOARD = 1040, BX = (W - BOARD) / 2, BY = 670, SQ = BOARD / 8;

  function pickType(audio) {
    const types = [...(audio ? ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'] : []),
      'video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (const t of types) if (window.MediaRecorder && MediaRecorder.isTypeSupported(t)) return t;
    return '';
  }
  const canRecord = () => !!(window.VideoEncoder || (window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && pickType(false)));

  function loadPieces(base) {
    const names = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'], out = {};
    const one = (n, src) => new Promise((ok, no) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = no; im.src = src + n + '.svg'; });
    return Promise.all(names.map((n) => one(n, base).catch(() => one(n, '/piece/cburnett/')).then((im) => { out[n] = im; }))).then(() => out);
  }

  // the positions after each move (index 0 = the start), with what the move did (for the sound)
  function positions(hist) {
    let st = Chess.initial();
    const out = [{ board: st.board.slice(), last: null }];
    for (const h of hist) {
      const m = Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || null) === (h.promo || null));
      if (!m) break;
      const n0 = st.board.filter(Boolean).length;
      const san = Chess.notate(st, m);
      st = Chess.apply(st, m);
      out.push({ san, board: st.board.slice(), last: { from: h.from, to: h.to }, cap: st.board.filter(Boolean).length < n0, chk: Chess.inCheck(st, st.turn) });
    }
    return out;
  }

  function lines(ctx, text, maxW) {
    const words = String(text).split(/\s+/), out = [];
    let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t; }
    if (cur) out.push(cur);
    return out;
  }
  function fit(ctx, text, maxW, maxLines, sizes, weight) {
    for (const px of sizes) { ctx.font = FONT(px, weight); const l = lines(ctx, text, maxW); if (l.length <= maxLines) return { px, l }; }
    const px = sizes[sizes.length - 1]; ctx.font = FONT(px, weight); return { px, l: lines(ctx, text, maxW).slice(0, maxLines) };
  }
  // the caption people put on reels: white, heavy, a thick black outline, centred on y
  function meme(ctx, text, cy, { sizes = [80, 70, 60, 52], maxLines = 3, maxW = 940, alpha = 1 } = {}) {
    if (!text || alpha <= 0) return;
    const f = fit(ctx, text, maxW, maxLines, sizes, 900), lh = f.px * 1.18, y0 = cy - (f.l.length * lh) / 2;
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.font = FONT(f.px, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
    ctx.lineWidth = f.px * 0.16; ctx.strokeStyle = '#000'; ctx.fillStyle = INK;
    f.l.forEach((s, i) => { ctx.strokeText(s, W / 2, y0 + i * lh); ctx.fillText(s, W / 2, y0 + i * lh); });
    ctx.restore();
  }
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  const ease = (x) => 1 - Math.pow(1 - clamp01(x), 3);
  const pop = (x) => { x = clamp01(x); return 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2); };   // overshoots, then settles
  function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const hue = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };

  // parts of the site a clip can show off now and then (only what the site really has)
  const FEATURES = [
    { icon: '💀', title: 'The Damage Report', line: 'every game you finish gets rated and roasted', cap: 'btw the site roasts every game you play' },
    { icon: '⚔️', title: 'Rivalries', line: 'your head-to-head record with every friend', cap: 'it also keeps score vs each friend 👀' },
    { icon: '🏆', title: 'Tournaments', line: 'run one for your friends, the site does the pairings', cap: 'you can run tournaments for your friends too' },
    { icon: '🧩', title: 'Puzzles', line: 'type what you want to practise, like "knight forks"', cap: 'and puzzles where you just type what you want' },
    { icon: '🔥', title: 'Win streaks', line: 'see who is on a run right now', cap: 'there are streak boards too' },
    { icon: '🔗', title: 'Play with a link', line: 'send a link, your friend is in. free, no ads', cap: 'no ads, you just send your friend a link' },
  ];
  // made-up usernames, a new pair for every clip
  const ADJ = ['sneaky', 'tilted', 'sleepy', 'spicy', 'lowkey', 'chaotic', 'sweaty', 'feral', 'silent', 'lucky', 'cursed', 'casual', 'grumpy', 'turbo', 'mid', 'goated', 'shy', 'salty', 'dizzy', 'brave'];
  const NOUN = ['knight', 'pawn', 'bishop', 'rook', 'queen', 'gambit', 'fork', 'castle', 'checkmate', 'blunder', 'endgame', 'tempo', 'zugzwang', 'pin', 'skewer', 'sac', 'stalemate', 'opening', 'king', 'pawnstorm'];
  const cap1 = (x) => x[0].toUpperCase() + x.slice(1), rnd = (a) => a[Math.floor(Math.random() * a.length)], num = () => Math.floor(Math.random() * 99) + 1;
  const STYLES = [() => cap1(rnd(ADJ)) + cap1(rnd(NOUN)) + num(), () => `${rnd(ADJ)}_${rnd(NOUN)}`, () => cap1(rnd(NOUN)) + 'Enjoyer' + num(), () => `${rnd(NOUN)}${rnd(NOUN)}${num()}`, () => cap1(rnd(ADJ)) + cap1(rnd(NOUN))];
  function fakeNames() { const a = rnd(STYLES)(); let b = a; while (b.toLowerCase() === a.toLowerCase()) b = rnd(STYLES)(); return [a, b]; }
  // the players stay anonymous: made-up names, also inside the card's text; no ratings
  function anon(card) {
    const [fw, fb] = fakeNames();
    const names = [[card.w, fw], [card.b, fb]].filter(([n]) => n).sort((x, y) => String(y[0]).length - String(x[0]).length);
    const scrub = (s) => { let o = String(s || ''); for (const [n, a] of names) o = o.replace(new RegExp(String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), a); return o; };
    const keep = ['id', 'result', 'reason', 'plies', 'moves', 'tc', 'cat', 'kind', 'score', 'band', 'label', 'at'];   // nothing else leaves (other fields can carry names)
    return { ...Object.fromEntries(keep.filter((k) => k in card).map((k) => [k, card[k]])), w: fw, b: fb, headline: scrub(card.headline), line: scrub(card.line), detail: scrub(card.detail), ...(card.low ? { low: { ply: card.low.ply, move: card.low.move, label: scrub(card.low.label) } } : {}) };
  }
  // the built-in lines rotate from clip to clip (a counter in this browser), so even without the AI they change
  const turn = () => { let n = 0; try { n = +(localStorage.getItem('chess:clipn') || 0) + 1; localStorage.setItem('chess:clipn', String(n)); } catch {} return n; };
  async function make({ card, game, url, pieces: pieceBase, lines: ai, onProgress }) {
    if (!canRecord()) throw new Error('This browser cannot record video. Use Chrome or Edge on a computer.');
    const pieces = await loadPieces(pieceBase || '/piece/cburnett/');
    const all = positions(game.hist || []);
    const winC = card.result === 'w' || card.result === 'b' ? card.result : (game.result === 'b' ? 'b' : 'w');
    const nm = { w: card.w || (game.players.w && game.players.w.name) || 'White', b: card.b || (game.players.b && game.players.b.name) || 'Black' };
    const rt = { w: card.rw, b: card.rb }, winner = nm[winC], loser = nm[winC === 'w' ? 'b' : 'w'];
    const flip = winC === 'b';                                        // the winner sits at the bottom, like it's their recording
    const plies = all.length - 1, low = card.low && card.low.ply > 0 && card.low.ply <= plies ? card.low : null;
    const seed = hue(card.id || winner + loser) + turn(), pick = (a) => a[seed % a.length];
    const L = ai || {};
    const feat = seed % 3 === 0 ? FEATURES[Math.floor(seed / 3) % FEATURES.length] : null;   // about one clip in three shows off another part of the site
    const lowN = low ? Math.ceil(low.ply / 2) : 0;
    const why = String(card.reason || game.reason || '').toLowerCase();
    const how = /mate/.test(why) ? 'mate' : /resign/.test(why) ? 'resign' : /time|flag/.test(why) ? 'time' : /aband|left/.test(why) ? 'left' : '';
    // clocks: each mover's time after every move, when the game had a clock
    const base = game.tc && game.tc.base ? game.tc.base * 1000 : 0, ck = base && Array.isArray(game.ck) && game.ck.length >= plies ? game.ck : null;
    const clockOf = (c, k) => { if (!base) return null; if (ck) for (let i = k; i >= 1; i--) if ((i % 2 ? 'w' : 'b') === c) return ck[i - 1]; return base; };

    // timings (seconds)
    const LEAD = 0.5, PER = Math.max(0.6, Math.min(0.9, 22 / Math.max(1, plies))), SLIDE = Math.min(0.2, PER * 0.35), PAUSE = low ? 1.9 : 0;
    const T2 = LEAD + plies * PER + PAUSE + 1.1, T3 = T2 + 3.8, TF = T3 + (feat ? 2.8 : 0), TOTAL = TF + 2.2;
    const lowAt = low ? LEAD + low.ply * PER : 0, lowEnd = lowAt + PAUSE;
    const host = String(url || location.origin).replace(/^https?:\/\//, '').replace(/\/$/, '');

    // the captions, in the voice of someone posting their friend's game
    const hook = L.hook || (low ? pick([`watch move ${lowN} 💀`, `${loser} was doing fine until move ${lowN}…`, `wait for move ${lowN} 😭`, `${winner} vs ${loser}. watch move ${lowN}`])
      : pick([`${loser} thought this was a normal game 💀`, `${winner} vs ${loser}… this one hurt`, `${loser} did not see this coming`]));
    const lowCap = L.low || (low ? pick([`${String(low.label || 'blunder').toLowerCase()} 😭`, 'nah why would you play that 💀', `move ${lowN}. why.`, 'bro had ONE job 😭']) : '');
    const after = L.after || pick(['and it only gets worse', 'it gets worse btw', 'no recovery from that', '…anyway']);
    const wait = L.wait || pick(['wait for it…', 'here it comes', 'watch this 👀']), cta = L.cta || pick(['play your friends here 👇', 'your turn. link 👇', 'try it with your friends 👇']);
    const endCap = L.end || (how === 'mate' ? pick(['checkmate. gg', 'and that’s mate 💀']) : how === 'resign' ? `${loser} resigned 🏳️` : how === 'time' ? `${loser} flagged 💀` : how === 'left' ? `${loser} just left 💀` : 'gg');
    const roast = card.line || `${winner} beat ${loser}.`;

    // which move is on the board at time t, how far it has slid (0..1), and how far into the blunder pause
    const at = (t) => {
      let x = t - LEAD;
      if (x < 0) return { k: 0, s: 1, lowT: -1 };
      for (let i = 1; i <= plies; i++) {
        if (x < PER) return { k: i, s: Math.min(1, x / SLIDE), lowT: -1 };
        x -= PER;
        if (low && i === low.ply) { if (x < PAUSE) return { k: i, s: 1, lowT: x }; x -= PAUSE; }
      }
      return { k: plies, s: 1, lowT: -1 };
    };

    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const sqXY = (i) => { const r = Math.floor(i / 8), c = i % 8, vr = flip ? 7 - r : r, vc = flip ? 7 - c : c; return [BX + vc * SQ, BY + vr * SQ]; };

    function drawBoard(pos, prev, s) {
      for (let i = 0; i < 64; i++) {
        const [x, y] = sqXY(i), r = Math.floor(i / 8), c = i % 8;
        ctx.fillStyle = (r + c) % 2 ? DARK : LIGHT; ctx.fillRect(x, y, SQ, SQ);
        if (pos.last && (i === pos.last.from || i === pos.last.to)) { ctx.fillStyle = HI; ctx.fillRect(x, y, SQ, SQ); }
      }
      ctx.font = FONT(24, 700); ctx.textBaseline = 'top';            // the coordinates, like the site's board
      for (let v = 0; v < 8; v++) {
        const file = 'abcdefgh'[flip ? 7 - v : v], rank = flip ? v + 1 : 8 - v;
        ctx.textAlign = 'left'; ctx.fillStyle = v % 2 ? LIGHT : DARK; ctx.fillText(String(rank), BX + 6, BY + v * SQ + 4);
        ctx.textAlign = 'right'; ctx.fillStyle = v % 2 ? LIGHT : DARK; ctx.fillText(file, BX + (v + 1) * SQ - 6, BY + BOARD - 30);
      }
      const moving = s < 1 && pos.last ? pos.last.to : -1;
      for (let i = 0; i < 64; i++) {
        const p = i === moving ? prev.board[i] : pos.board[i];       // a captured piece stays until the mover lands
        if (p && pieces[p]) { const [x, y] = sqXY(i); ctx.drawImage(pieces[p], x + SQ * 0.03, y + SQ * 0.03, SQ * 0.94, SQ * 0.94); }
      }
      if (moving >= 0) {
        const p = pos.board[moving], [x0, y0] = sqXY(pos.last.from), [x1, y1] = sqXY(moving), e = ease(s);
        if (p && pieces[p]) ctx.drawImage(pieces[p], x0 + (x1 - x0) * e + SQ * 0.03, y0 + (y1 - y0) * e + SQ * 0.03, SQ * 0.94, SQ * 0.94);
      }
    }
    function badge(i, text, color, scale = 1) {                       // the round marker in a square's corner ("??", "#")
      if (i < 0 || scale <= 0) return;
      const [x, y] = sqXY(i), r = SQ * 0.22 * scale, cx = x + SQ - SQ * 0.14, cy = y + SQ * 0.14;
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      ctx.lineWidth = 4 * scale; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.font = FONT(Math.round(r * 1.05), 900); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, cx, cy + r * 0.06);
    }
    function bar(c, y, k, active) {                                   // a player row like the game page: avatar, name, rating, clock
      rrect(ctx, BX, y, 76, 76, 8); ctx.fillStyle = `hsl(${hue(nm[c]) % 360}, 45%, 45%)`; ctx.fill();
      ctx.font = FONT(44, 800); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(nm[c]).slice(0, 1).toUpperCase(), BX + 38, y + 40);
      ctx.font = FONT(40, 700); ctx.textAlign = 'left'; ctx.fillStyle = INK; ctx.fillText(nm[c], BX + 96, y + 38);
      const w = ctx.measureText(nm[c]).width;
      if (rt[c]) { ctx.font = FONT(36, 500); ctx.fillStyle = MUTED; ctx.fillText(`(${rt[c]})`, BX + 96 + w + 14, y + 39); }
      const ms = clockOf(c, k);
      if (ms == null) return;
      const bw = 220, bx = BX + BOARD - bw;
      rrect(ctx, bx, y + 4, bw, 72, 6); ctx.fillStyle = c === 'w' ? (active ? '#ffffff' : '#989795') : (active ? '#262421' : '#21201d'); ctx.fill();
      ctx.font = FONT(46, 700); ctx.textAlign = 'right';
      ctx.fillStyle = active && ms < 20e3 ? RED : c === 'w' ? '#262421' : active ? '#fff' : '#8b8987';
      ctx.fillText(clock(ms), bx + bw - 22, y + 42);
    }
    function moveList(k) {                                            // the move list under the board, like the game page
      const y = BY + BOARD + 116, h = 76;
      rrect(ctx, BX, y, BOARD, h, 10); ctx.fillStyle = '#262421'; ctx.fill();
      const toks = [];
      for (let i = Math.max(1, k - 12); i <= k; i++) { if (i % 2 || i === Math.max(1, k - 12)) toks.push({ t: `${Math.ceil(i / 2)}.${i % 2 ? '' : '..'}`, num: true }); toks.push({ t: all[i].san || '', cur: i === k }); }
      ctx.font = FONT(38, 700); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      let x = BX + BOARD - 20; const placed = [];
      for (let i = toks.length - 1; i >= 0; i--) { const w = ctx.measureText(toks[i].t).width + (toks[i].num ? 10 : 30); if (x - w < BX + 20) break; x -= w; placed.unshift([toks[i], x, w]); }
      for (const [tk, px, w] of placed) {
        if (tk.cur) { rrect(ctx, px - 4, y + 12, w - 16, h - 24, 8); ctx.fillStyle = '#4b4847'; ctx.fill(); }
        ctx.fillStyle = tk.num ? MUTED : INK; ctx.fillText(tk.t, px + (tk.cur ? 8 : 4), y + h / 2 + 2);
      }
      if (!k) { ctx.fillStyle = MUTED; ctx.fillText('…', BX + 24, y + h / 2); }
    }
    function sticker(a) {                                             // the Damage Report card, slapped on like a sticker
      const s = pop(a), w = 560, h = 270;
      if (s <= 0) return;
      ctx.save(); ctx.translate(W / 2, BY + BOARD * 0.5); ctx.rotate(-0.06); ctx.scale(s, s);
      ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10;
      rrect(ctx, -w / 2, -h / 2, w, h, 26); ctx.fillStyle = '#fff'; ctx.fill(); ctx.shadowColor = 'transparent';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = FONT(30, 800); ctx.fillStyle = RED; ctx.fillText('DAMAGE REPORT', 0, -h / 2 + 46);
      ctx.font = FONT(72, 900); ctx.fillStyle = '#1c1b19'; ctx.fillText(String(card.label || 'Damage'), 0, 8, w - 40);
      ctx.font = FONT(44, 800); ctx.fillStyle = MUTED; ctx.fillText(`${Math.round(card.score || 0)} / 100`, 0, h / 2 - 50);
      ctx.restore();
    }

    function frame(t) {
      ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
      const done = t >= T2, r = done ? { k: plies, s: 1, lowT: -1 } : at(t);
      const pos = all[r.k], prev = all[Math.max(0, r.k - 1)];
      const top = flip ? 'w' : 'b', bot = flip ? 'b' : 'w', turn = r.k % 2 ? 'b' : 'w', over = r.k === plies && r.s >= 1;

      // the blunder: a quick zoom into the square with a shake, easing back out before play goes on
      ctx.save();
      ctx.beginPath(); ctx.rect(0, BY - 130, W, BOARD + 340); ctx.clip();   // the zoom stays under the caption
      if (r.lowT >= 0 && pos.last) {
        const [x, y] = sqXY(pos.last.to), cx = x + SQ / 2, cy = y + SQ / 2;
        const z = 1 + 0.22 * ease(r.lowT / 0.25) * (1 - ease((r.lowT - (PAUSE - 0.35)) / 0.35));
        const sh = r.lowT < 0.35 ? Math.sin(r.lowT * 90) * 14 * (1 - r.lowT / 0.35) : 0;
        ctx.translate(cx + sh, cy); ctx.scale(z, z); ctx.translate(-cx, -cy);
      }
      bar(top, BY - 96, r.k, !over && turn === top);
      bar(bot, BY + BOARD + 20, r.k, !over && turn === bot);
      moveList(r.k);
      drawBoard(pos, prev, r.s);
      if (low && r.k === low.ply) badge(pos.last.to, '??', BLUNDER, r.lowT >= 0 ? pop(r.lowT / 0.3) : 1);
      if (over && how === 'mate') badge(pos.board.indexOf(winC === 'w' ? 'bK' : 'wK'), '#', RED);   // the mated king
      ctx.restore();

      // the captions
      if (!done) {
        if (t < 2.6) meme(ctx, hook, 370, { sizes: [96, 84, 72, 60], alpha: ease(t / 0.15) });
        else if (r.lowT >= 0) meme(ctx, lowCap, 370, { sizes: [110, 96, 84, 72], alpha: ease(r.lowT / 0.12) });
        else if (low && lowAt - t > 0 && lowAt - t < 1.6) meme(ctx, wait, 370, { sizes: [96, 84] });
        else if (over) meme(ctx, endCap, 370, { sizes: [110, 96, 84, 72] });
        else if (low && t > lowEnd && t < lowEnd + 1.8) meme(ctx, after, 370, { sizes: [96, 84, 72] });
      } else if (t < T3) {
        sticker((t - T2) / 0.35);
        meme(ctx, roast, 360, { sizes: [78, 70, 62, 54, 48], maxLines: 5, alpha: ease((t - T2 - 0.4) / 0.2) });
      } else if (t < TF) {                                          // "btw the site also has…"
        const a = ease((t - T3) / 0.3), w = 820, h = 420, y = BY + BOARD / 2 - h / 2 + 80 * (1 - a);
        ctx.fillStyle = `rgba(0, 0, 0, ${0.55 * a})`; ctx.fillRect(0, 0, W, H);
        meme(ctx, feat.cap, 360, { sizes: [88, 78, 68, 58], alpha: a });
        ctx.save(); ctx.globalAlpha = a; ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 30;
        rrect(ctx, (W - w) / 2, y, w, h, 32); ctx.fillStyle = '#fff'; ctx.fill(); ctx.shadowColor = 'transparent';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = FONT(110, 400); ctx.fillText(feat.icon, W / 2, y + 100);
        ctx.font = FONT(60, 900); ctx.fillStyle = '#1c1b19'; ctx.fillText(feat.title, W / 2, y + 220, w - 60);
        ctx.font = FONT(40, 600); ctx.fillStyle = '#5d5b58'; lines(ctx, feat.line, w - 100).slice(0, 2).forEach((l, i) => ctx.fillText(l, W / 2, y + 300 + i * 52));
        ctx.restore();
      } else {
        const a = ease((t - TF) / 0.25);
        meme(ctx, cta, 310, { sizes: [88, 78, 68], alpha: a });
        ctx.save(); ctx.globalAlpha = a;
        ctx.font = FONT(50, 800); const tw = Math.min(900, ctx.measureText(host).width + 80);
        rrect(ctx, (W - tw) / 2, 450, tw, 96, 48); ctx.fillStyle = '#fff'; ctx.fill();
        ctx.fillStyle = '#1c1b19'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(host, W / 2, 500, 840);
        ctx.restore();
      }
    }

    // the sounds, at fixed times on the clip's timeline: a short knock (wood on wood) as each move lands, two for a
    // capture, a click on check, and a low thud at the blunder
    const cues = [];
    for (let k = 1; k <= plies; k++) {
      const land = LEAD + (k - 1) * PER + (low && k > low.ply ? PAUSE : 0) + SLIDE, p = all[k];
      if (p.cap) cues.push([land, 1.1, 650], [land + 0.05, 0.8, 500]); else cues.push([land, 0.9, 720]);
      if (p.chk) cues.push([land + 0.08, 0.5, 1500]);
    }
    function sound(ac, dest, base) {                                  // schedules every cue on an audio context, from time base
      for (const [t, vol, freq] of cues) {
        const n = Math.floor(ac.sampleRate * 0.05), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
        const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t0 = base + t;
        f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2; g.gain.value = vol;
        src.buffer = buf; src.connect(f); f.connect(g); g.connect(dest); src.start(t0);
        const o = ac.createOscillator(), og = ac.createGain();
        o.type = 'triangle'; o.frequency.setValueAtTime(130, t0); o.frequency.exponentialRampToValueAtTime(80, t0 + 0.07);
        og.gain.setValueAtTime(vol * 0.3, t0); og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);
        o.connect(og); og.connect(dest); o.start(t0); o.stop(t0 + 0.1);
      }
      if (low) {
        const t0 = base + lowAt + 0.02, o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(110, t0); o.frequency.exponentialRampToValueAtTime(38, t0 + 0.5);
        g.gain.setValueAtTime(0.6, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6);
        o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + 0.65);
      }
    }
    const extra = { seconds: Math.round(TOTAL), canvas: cv, frame, marks: { lowAt, T2, T3, TF }, feat: feat && feat.title };
    const fast = await encode({ TOTAL, frame, cv, sound, onProgress }).catch(() => null);
    if (fast) return { ...fast, ...extra };

    // the fallback (no WebCodecs): record the canvas live, so the tab has to stay in front
    let ac = null, dest = null;
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); dest = ac.createMediaStreamDestination(); if (ac.state === 'suspended') ac.resume().catch(() => {}); } catch { ac = null; }
    const type = pickType(!!ac), withSound = !!ac && /opus|mp4a/.test(type);
    const stream = new MediaStream([...cv.captureStream(FPS).getVideoTracks(), ...(withSound ? dest.stream.getAudioTracks() : [])]);
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 }), chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise((ok) => { rec.onstop = ok; });
    frame(0); rec.start(500);
    if (withSound) try { sound(ac, dest, ac.currentTime); } catch {}
    const t0 = performance.now();
    await new Promise((ok) => {
      const tick = () => {
        const t = (performance.now() - t0) / 1000;
        frame(Math.min(t, TOTAL));
        if (onProgress) onProgress(Math.min(1, t / TOTAL));
        if (t >= TOTAL + 0.3) return ok();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    rec.stop(); await stopped;
    stream.getTracks().forEach((x) => x.stop());
    if (ac) ac.close().catch(() => {});
    const mime = type.split(';')[0];
    return { blob: new Blob(chunks, { type: mime }), type: mime, ext: mime === 'video/mp4' ? 'mp4' : 'webm', sound: withSound, live: true, ...extra };
  }

  // The fast way (Chrome, Edge, recent Safari and Firefox): draw each frame, encode it with WebCodecs and write the MP4
  // with mp4-muxer (loaded by the page as self.Mp4Muxer). It does not run in real time, so it is quicker than the clip
  // and keeps going when the tab is in the background. null when the browser cannot: then the clip is recorded live.
  async function encode({ TOTAL, frame, cv, sound, onProgress }) {
    const vcfg = { codec: 'avc1.640028', width: W, height: H, bitrate: 8e6, framerate: FPS };
    if (!self.Mp4Muxer || !window.VideoEncoder || !window.VideoFrame || !(await VideoEncoder.isConfigSupported(vcfg)).supported) return null;
    const RATE = 48000;
    let au = null;                                                  // AAC where the browser has it (Windows, Mac), Opus otherwise
    if (window.AudioEncoder && window.OfflineAudioContext) {
      for (const [codec, m] of [['mp4a.40.2', 'aac'], ['opus', 'opus']]) {
        const cfg = { codec, sampleRate: RATE, numberOfChannels: 1, bitrate: 128000 };
        if ((await AudioEncoder.isConfigSupported(cfg).catch(() => ({}))).supported) { au = { cfg, m }; break; }
      }
    }
    const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), fastStart: 'in-memory', firstTimestampBehavior: 'offset',
      video: { codec: 'avc', width: W, height: H, frameRate: FPS }, ...(au ? { audio: { codec: au.m, sampleRate: RATE, numberOfChannels: 1 } } : {}) });
    let err = null;
    const ve = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => { err = e; } });
    ve.configure(vcfg);
    const N = Math.ceil(TOTAL * FPS), dq = 'ondequeue' in ve;
    for (let i = 0; i <= N; i++) {
      if (err) throw err;
      frame(Math.min(i / FPS, TOTAL));
      const vf = new VideoFrame(cv, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      ve.encode(vf, { keyFrame: i % (FPS * 2) === 0 }); vf.close();
      if (ve.encodeQueueSize > 4) {                                   // let the encoder catch up (events still fire in a background tab)
        if (dq) await new Promise((ok) => { const f = () => { if (ve.encodeQueueSize <= 2 || err) { ve.removeEventListener('dequeue', f); ok(); } }; ve.addEventListener('dequeue', f); f(); });
        else await ve.flush();
      }
      if (onProgress) onProgress(i / N);
    }
    await ve.flush(); ve.close();
    if (err) throw err;
    let withSound = false;
    if (au) {
      try {
        const oac = new OfflineAudioContext(1, Math.ceil(TOTAL * RATE), RATE);
        sound(oac, oac.destination, 0);
        const pcm = (await oac.startRendering()).getChannelData(0);
        let aerr = null;
        const ae = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => { aerr = e; } });
        ae.configure(au.cfg);
        for (let off = 0; off < pcm.length; off += 4800) {
          const n = Math.min(4800, pcm.length - off);
          const ad = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: n, numberOfChannels: 1, timestamp: Math.round((off / RATE) * 1e6), data: pcm.slice(off, off + n) });
          ae.encode(ad); ad.close();
        }
        await ae.flush(); ae.close();
        withSound = !aerr;
      } catch {}
    }
    muxer.finalize();
    return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), type: 'video/mp4', ext: 'mp4', sound: withSound, live: false };
  }

  // the post text: short and casual, the link, a few hashtags
  function caption(card, url, ai) {
    const lose = card.result === 'b' ? card.w : card.b;
    const n = card.low && card.low.ply ? Math.ceil(card.low.ply / 2) : 0;
    if (ai && ai.post) return `${ai.post}\n\nplay your friends free, no ads: ${url}\n\n#chess #chessmemes #chesstok #shorts`;
    return `${n ? `wait for move ${n} 💀` : `${lose} was not ready 💀`}\n\nplay your friends free, no ads: ${url}\n\n#chess #chessmemes #chesstok #shorts`;
  }

  self.Clips = { make, caption, canRecord, positions, anon };
})();
