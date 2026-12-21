// Clip maker (admin page): turns a Damage Report card and its game into a short portrait video (1080x1920) for
// YouTube Shorts, Instagram Reels and TikTok. Drawn on a canvas and recorded in the browser (MediaRecorder), so the
// server does no work and sends nothing but the game's moves. MP4 where the browser can record it (Chrome, Edge,
// Safari), WebM otherwise. Loaded only when an admin opens the clip maker.
// Clips.make({ card, game, url, pieces, onProgress }) -> Promise<{ blob, type, ext, seconds }>
(function () {
  const W = 1080, H = 1920, FPS = 30;
  const BG = '#161512', INK = '#f2f1ec', MUTED = '#a09f9d', GREEN = '#81b64c', RED = '#e5392d', GOLD = '#f2c94c';
  const LIGHT = '#ebecd0', DARK = '#739552', HI = 'rgba(255, 255, 51, 0.45)';
  const FONT = (px, w = 800) => `${w} ${px}px "Noto Sans", system-ui, -apple-system, "Segoe UI", Arial, sans-serif`;
  const BOARD = 1000, BX = (W - BOARD) / 2, BY = 560, SQ = BOARD / 8;

  function pickType() {
    const types = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (const t of types) if (window.MediaRecorder && MediaRecorder.isTypeSupported(t)) return t;
    return '';
  }
  const canRecord = () => !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && pickType());

  function loadPieces(base) {
    const names = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'], out = {};
    const one = (n, src) => new Promise((ok, no) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = no; im.src = src + n + '.svg'; });
    return Promise.all(names.map((n) => one(n, base).catch(() => one(n, '/piece/cburnett/')).then((im) => { out[n] = im; }))).then(() => out);
  }

  // the positions after each move (index 0 = the start)
  function positions(hist) {
    let st = Chess.initial();
    const out = [{ board: st.board.slice(), last: null }];
    for (const h of hist) {
      const m = Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || null) === (h.promo || null));
      if (!m) break;
      st = Chess.apply(st, m);
      out.push({ board: st.board.slice(), last: { from: h.from, to: h.to } });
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
  // the biggest font (from the list) at which the text fits in maxLines
  function fit(ctx, text, maxW, maxLines, sizes, weight) {
    for (const px of sizes) { ctx.font = FONT(px, weight); const l = lines(ctx, text, maxW); if (l.length <= maxLines) return { px, l }; }
    const px = sizes[sizes.length - 1]; ctx.font = FONT(px, weight); return { px, l: lines(ctx, text, maxW).slice(0, maxLines) };
  }
  function textBlock(ctx, text, y, maxW, maxLines, sizes, color, weight = 800, lh = 1.12) {
    const f = fit(ctx, text, maxW, maxLines, sizes, weight);
    ctx.font = FONT(f.px, weight); ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    f.l.forEach((s, i) => ctx.fillText(s, W / 2, y + i * f.px * lh));
    return y + f.l.length * f.px * lh;
  }
  const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

  function drawBoard(ctx, pos, flip, pieces, alpha = 1) {
    ctx.save(); ctx.globalAlpha = alpha;
    for (let i = 0; i < 64; i++) {
      const r = Math.floor(i / 8), c = i % 8, vr = flip ? 7 - r : r, vc = flip ? 7 - c : c, x = BX + vc * SQ, y = BY + vr * SQ;
      ctx.fillStyle = (r + c) % 2 ? DARK : LIGHT; ctx.fillRect(x, y, SQ, SQ);
      if (pos.last && (i === pos.last.from || i === pos.last.to)) { ctx.fillStyle = HI; ctx.fillRect(x, y, SQ, SQ); }
      const p = pos.board[i];
      if (p && pieces[p]) ctx.drawImage(pieces[p], x + SQ * 0.04, y + SQ * 0.04, SQ * 0.92, SQ * 0.92);
    }
    ctx.restore();
  }
  function bar(ctx, name, rating, y, color, tag) {
    ctx.fillStyle = color === 'w' ? '#f0efe9' : '#2b2a27'; ctx.fillRect(BX, y + 14, 40, 40);
    ctx.strokeStyle = '#777'; ctx.lineWidth = 2; ctx.strokeRect(BX, y + 14, 40, 40);
    ctx.font = FONT(52, 800); ctx.fillStyle = INK; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(name, BX + 60, y + 34);
    const nw = ctx.measureText(name).width;
    if (rating) { ctx.font = FONT(40, 600); ctx.fillStyle = MUTED; ctx.fillText(String(rating), BX + 60 + nw + 20, y + 36); }
    if (tag) { ctx.font = FONT(40, 800); ctx.fillStyle = tag.color; ctx.textAlign = 'right'; ctx.fillText(tag.text, BX + BOARD, y + 36); }
  }

  async function make({ card, game, url, pieces: pieceBase, onProgress }) {
    if (!canRecord()) throw new Error('This browser cannot record video. Use Chrome or Edge on a computer.');
    const pieces = await loadPieces(pieceBase || '/piece/cburnett/');
    const all = positions(game.hist || []);
    const winC = card.result === 'w' || card.result === 'b' ? card.result : (game.result || 'w');
    const W_ = card.w || (game.players.w && game.players.w.name), B_ = card.b || (game.players.b && game.players.b.name);
    const winner = winC === 'w' ? W_ : B_, loser = winC === 'w' ? B_ : W_;
    const flip = winC === 'b';                                        // the winner sits at the bottom
    const plies = all.length - 1, low = card.low && card.low.ply > 0 && card.low.ply <= plies ? card.low : null;
    // timings (seconds)
    const HOOK = 2.2, PER = Math.max(0.14, Math.min(0.45, 8.5 / Math.max(1, plies))), PAUSE = low ? 1.3 : 0, HOLD = 0.8;
    const REPLAY = plies * PER + PAUSE + HOLD, ROAST = 3.6, END = 3.0;
    const T1 = HOOK, T2 = T1 + REPLAY, T3 = T2 + ROAST, TOTAL = T3 + END;
    const label = String(card.label || 'Damage').toUpperCase(), score = Math.round(card.score || 0);
    const accent = card.kind === 'comeback' ? GREEN : RED;
    const host = String(url || location.origin).replace(/^https?:\/\//, '').replace(/\/$/, '');

    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const plyAt = (t) => {                                            // which position the replay shows at time t (into it)
      let k = 0, x = t;
      for (let i = 1; i <= plies; i++) {
        if (x < PER) break;
        x -= PER; k = i;
        if (low && i === low.ply) { if (x < PAUSE) return { k, lowOn: true }; x -= PAUSE; }
      }
      return { k, lowOn: false };
    };

    function frame(t) {
      ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
      const g = ctx.createRadialGradient(W / 2, H * 0.42, 100, W / 2, H * 0.42, H * 0.75);
      g.addColorStop(0, '#2a2925'); g.addColorStop(1, BG); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      if (t < T1) {                                                   // the hook: the verdict
        const a = ease(t / 0.4);
        ctx.globalAlpha = a;
        ctx.font = FONT(56, 800); ctx.fillStyle = RED; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText('THE DAMAGE REPORT', W / 2, 430);
        ctx.font = FONT(150, 900); ctx.fillStyle = INK; ctx.fillText(label, W / 2, 560);
        ctx.font = FONT(330, 900); ctx.fillStyle = accent; ctx.fillText(String(Math.round(score * ease(t / 1.4))), W / 2, 740);
        textBlock(ctx, `${winner} vs ${loser}`, 1150, 940, 2, [72, 60, 50], INK, 800);
        textBlock(ctx, 'Watch what happened 👇', 1380, 940, 1, [54], MUTED, 700);
        ctx.globalAlpha = 1;
        return;
      }
      if (t < T3) {                                                   // the replay, then the roast over the final position
        const inRoast = t >= T2, r = inRoast ? { k: plies, lowOn: false } : plyAt(t - T1);
        const k = Math.min(r.k, plies), dim = inRoast ? 0.25 + 0.75 * (1 - ease((t - T2) / 0.5)) : 1;
        const top = flip ? 'w' : 'b', bot = flip ? 'b' : 'w', nm = { w: W_, b: B_ }, rt = { w: card.rw, b: card.rb };
        const over = k === plies && !inRoast;
        bar(ctx, nm[top], rt[top], BY - 90, top, over ? { text: top === winC ? 'WON' : 'LOST', color: top === winC ? GREEN : RED } : null);
        bar(ctx, nm[bot], rt[bot], BY + BOARD + 22, bot, over ? { text: bot === winC ? 'WON' : 'LOST', color: bot === winC ? GREEN : RED } : null);
        drawBoard(ctx, all[k], flip, pieces, dim);
        if (!inRoast) {                                               // the caption above
          textBlock(ctx, `Move ${Math.max(1, Math.ceil(k / 2))}`, 250, 940, 1, [64], MUTED, 800);
          textBlock(ctx, card.headline || `${winner} vs ${loser}`, 340, 960, 2, [64, 54, 46], INK, 800);
          if (r.lowOn) {                                              // the moment it went wrong
            ctx.fillStyle = 'rgba(229, 57, 45, 0.92)'; ctx.fillRect(0, BY + BOARD / 2 - 110, W, 220);
            textBlock(ctx, `${String(low.label).toUpperCase()} 💀`, BY + BOARD / 2 - 70, 1000, 1, [120, 100, 80], '#fff', 900);
          }
          const why = String(card.reason || '').toLowerCase(), end = /mate/.test(why) ? 'CHECKMATE.' : /resign/.test(why) ? `${loser} RESIGNED.` : /time|flag/.test(why) ? 'OUT OF TIME.' : /aband|left/.test(why) ? `${loser} RAN AWAY.` : '';
          if (over && end) textBlock(ctx, end, BY + BOARD + 150, 960, 1, [120, 96, 80, 64], GOLD, 900);
        } else {
          const a = ease((t - T2) / 0.5);
          ctx.globalAlpha = a;
          textBlock(ctx, 'THE VERDICT', 300, 940, 1, [56], RED, 800);
          ctx.fillStyle = 'rgba(22, 21, 18, 0.86)'; ctx.fillRect(40, BY + 40, W - 80, BOARD - 80);
          textBlock(ctx, card.line || `${winner} beat ${loser}.`, BY + 110, 940, 8, [84, 74, 66, 58, 50], INK, 800, 1.2);
          ctx.globalAlpha = 1;
        }
        return;
      }
      const a = ease((t - T3) / 0.5);                                 // the end card
      ctx.globalAlpha = a;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.font = FONT(200, 900); ctx.fillStyle = INK; ctx.fillText('CHESS', W / 2 - 30, 560);
      const cw = ctx.measureText('CHESS').width; ctx.fillStyle = GREEN; ctx.beginPath(); ctx.arc(W / 2 - 30 + cw / 2 + 40, 560 + 165, 26, 0, Math.PI * 2); ctx.fill();
      ctx.font = FONT(104, 900); ctx.fillStyle = INK; ctx.fillText('WITH FRIENDS', W / 2, 790);
      textBlock(ctx, 'Play your friends. Free. No ads.', 990, 960, 2, [62, 54], GREEN, 800);
      ctx.fillStyle = '#2b2a27'; ctx.fillRect(70, 1210, W - 140, 150);
      textBlock(ctx, host, 1250, W - 200, 1, [64, 56, 48, 40, 34], INK, 800);
      ctx.globalAlpha = 1;
    }

    const type = pickType(), stream = cv.captureStream(FPS), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const done = new Promise((ok) => { rec.onstop = ok; });
    frame(0); rec.start(500);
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
    rec.stop(); await done;
    stream.getTracks().forEach((x) => x.stop());
    const base = type.split(';')[0];
    return { blob: new Blob(chunks, { type: base }), type: base, ext: base === 'video/mp4' ? 'mp4' : 'webm', seconds: Math.round(TOTAL), canvas: cv, frame };
  }

  // the post text: a hook, the link and hashtags
  function caption(card, url) {
    const win = card.result === 'b' ? card.b : card.w, lose = card.result === 'b' ? card.w : card.b;
    const label = String(card.label || 'Damage').toLowerCase();
    return `${win} vs ${lose}: rated "${label}" (${Math.round(card.score || 0)}) by our Damage Report 💀\n\n${card.line || ''}\n\nPlay your friends free, no ads: ${url}\n\n#chess #chesstok #shorts #reels #chessmemes`;
  }

  self.Clips = { make, caption, canRecord, positions };
})();
