// Swipe posts for Instagram: 2 to 10 pictures (1080x1350, JPEG) people swipe through, drawn on a canvas. Slides.make(kind) makes
//   swpuz: a real numbered puzzle (lib/reelpuz.js): the position, a hint, the answer · swfeat: one feature of the site, told in a few
//   pictures (SETS, in turn) · swtip: a chess tip (public/tips.js)
// -> { pics: [JPEG blobs], cap, name }. Posted by public/autopost.js; Slides.panel() is the admin page's "make one and look at it".
// The look: poster lettering (Anton, public/fonts) with *one part* in yellow, like the captions of the reels; a board seen from the side with
// standing pieces; and on feature posts one long floor under all the pictures, with a big piece standing half on each of two pictures.
// The names, scores and chats in the pictures are made up. Uses the page's globals: $, api, esc, setHTML, loadScript, Clips, Chess, PIECE_HOME.
(function () {
  const W = 1080, H = 1350, M = 64, INK = '#fff', SOFT = '#c9d1bf', GREEN = '#8fce4f', YEL = '#ffd83d', RED = '#f03a2a', CARD = '#1d211a';
  const NAMES = { swpuz: 'puzzle', swfeat: 'site feature', swtip: 'chess tip' }, PIECE = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' }, cap1 = (s) => s.replace(/(^|[.?!] )(\p{L})/gu, (x) => x.toUpperCase());
  let c = null, X = null, art = null, lettering = false; const solid = new Map();             // the canvas, the flat piece pictures, and the shaded ones

  // ---------- drawing ----------
  const POSTER = (px) => `${px}px "Chess Poster", Impact, "Arial Narrow", sans-serif`;
  const grad = (x0, y0, x1, y1, ...stops) => { const g = X.createLinearGradient(x0, y0, x1, y1); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
  const glow = (x, y, r, col) => { const g = X.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); X.fillStyle = g; X.fillRect(0, 0, W, H); };
  const shade = (blur, dy, col = 'rgba(0,0,0,.6)') => { X.shadowColor = col; X.shadowBlur = blur; X.shadowOffsetY = dy; };
  const box = (x, y, w, h, r, fill) => { X.fillStyle = fill; Clips.rrect(X, x, y, w, h, r); X.fill(); };
  const at = (fn, x = 0, y = 0, rot = 0) => { X.save(); X.translate(x, y); X.rotate((rot * Math.PI) / 180); fn(); X.restore(); };
  const text = (s, x, y, px, { w = 600, col = INK, al = 'left', it = '' } = {}) => { X.font = it + Clips.FONT(px, w); X.fillStyle = col; X.textAlign = al; X.textBaseline = 'alphabetic'; X.fillText(s, x, y); return X.measureText(s).width; };
  const big = (s, x, y, px, { col = INK, al = 'left' } = {}) => { X.font = POSTER(px); X.fillStyle = col; X.textAlign = al; X.textBaseline = 'alphabetic'; X.fillText(s, x, y); return X.measureText(s).width; };
  // the headline, in capitals, the *starred* part yellow, as big as fits; a line under it. -> where it ends
  function head(h, sub, { max = 200, lines = 3, y = 56, tall = 560 } = {}) {
    let on = false; const words = h.toUpperCase().split(' ').map((w) => { const a = w.startsWith('*'); if (a) on = true; const o = { t: w.replace(/\*/g, ''), y: on }; if (w.slice(a ? 1 : 0).includes('*')) on = false; return o; });
    const wrap = (room) => { const sp = X.measureText(' ').width, out = [[]]; let x = 0; for (const w of words) { const n = X.measureText(w.t).width; if (x && x + n > room) { out.push([]); x = 0; } out[out.length - 1].push({ ...w, x }); x += n + sp; } return out; };
    let px = max, rows; for (; ; px -= 4) {
      X.font = POSTER(px); rows = wrap(W - 2 * M);
      if (px <= 60 || (rows.length <= lines && rows.length * px * 1.16 <= tall && rows.every((r) => { const l = r[r.length - 1]; return l.x + X.measureText(l.t).width <= W - 2 * M; }))) break;
    }
    X.font = POSTER(px); const widest = (q) => Math.max(...q.map((l) => l[l.length - 1].x + X.measureText(l[l.length - 1].t).width)); for (let m = W - 2 * M - 20; m > 300; m -= 20) { const q = wrap(m); if (q.length > rows.length || widest(q) > W - 2 * M) break; rows = q; }   // even lines: no word left alone
    at(() => { shade(24, 6, 'rgba(0,0,0,.75)'); rows.forEach((r, i) => r.forEach((w) => big(w.t, M + w.x, y + px * (0.98 + i * 1.16), px, { col: w.y ? YEL : INK }))); });
    y += rows.length * px * 1.16 + 6; if (sub) { X.font = Clips.FONT(42, 600); at(() => { shade(12, 3); Clips.lines(X, sub, W - 2 * M).forEach((t, i) => { text(t, M, y + 46 + i * 54, 42, { w: 600, col: SOFT }); }); }); y += 26 + 54 * Clips.lines(X, sub, W - 2 * M).length; }
    return y;
  }
  // a piece as a solid thing: light from the left, dark on the right, a bright edge
  function piece(k, px) {
    px = Math.round(px); const id = k + px; if (solid.has(id)) return solid.get(id);
    const o = document.createElement('canvas'); o.width = o.height = px; const x = o.getContext('2d'); x.drawImage(art[k], 0, 0, px, px); x.globalCompositeOperation = 'source-atop';
    const g = x.createLinearGradient(px * 0.15, 0, px * 0.9, px * 0.25); (k[0] === 'w' ? ['rgba(255,255,255,0)', 'rgba(120,130,95,.12)', 'rgba(30,40,15,.62)'] : ['rgba(190,215,150,.42)', 'rgba(70,85,55,.18)', 'rgba(0,0,0,.45)']).forEach((s, i) => g.addColorStop(i / 2, s)); x.fillStyle = g; x.fillRect(0, 0, px, px);
    const v = x.createLinearGradient(0, px * 0.55, 0, px * 0.95); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(10,18,4,.5)'); x.fillStyle = v; x.fillRect(0, 0, px, px);
    if ((k[0] === 'b' || k === 'wK') && px > 150) {                                          // black pieces on a dark ground: light all around their edge
      const r = document.createElement('canvas'), z = r.getContext('2d'), e = Math.max(2, px * 0.008); r.width = r.height = px; for (let a = 0; a < 12; a++) z.drawImage(art[k], Math.cos(a / 1.91) * e, Math.sin(a / 1.91) * e, px, px);
      z.globalCompositeOperation = 'source-in'; const f = z.createLinearGradient(0, 0, px, px); f.addColorStop(0, '#e9f5cf'); f.addColorStop(1, '#7d9a58'); z.fillStyle = f; z.fillRect(0, 0, px, px); x.globalCompositeOperation = 'destination-over'; x.drawImage(r, 0, 0);
    }
    if (solid.size > 120) solid.clear(); solid.set(id, o); return o;
  }
  // standing with its foot at x, y; o: rot (fallen over), flip
  function stand(k, x, y, px, { rot = 0, sh = 1 } = {}) {
    if (sh) at(() => { X.scale(1, 0.2); X.filter = `blur(${Math.round(px * 0.03)}px)`; X.fillStyle = `rgba(0,0,0,${0.6 * sh})`; X.beginPath(); X.arc(px * 0.09, 0, px * (rot ? 0.46 : 0.36), 0, 7); X.fill(); }, x, y - px * 0.03);
    at(() => { X.drawImage(piece(k, px), -px / 2, rot ? -px / 2 : -px * 0.89, px, px); }, x, rot ? y - px * 0.36 : y, rot);
  }
  const quad = (p, fill) => { X.fillStyle = fill; X.beginPath(); p.forEach(([a, b], i) => (i ? X.lineTo(a, b) : X.moveTo(a, b))); X.closePath(); X.fill(); };
  // the dark room, lit from above
  function room(x = W / 2, y = 760, col = 'rgba(112,160,62,.55)') { X.fillStyle = grad(0, 0, 0, H, '#10150c', '#141b0e', '#0a0d07'); X.fillRect(0, 0, W, H); glow(x, y, 820, col); }
  // the floor that goes on from picture to picture: i of n. A square is 270 wide at the front
  function floor(i, n) {
    const mid = (n * W) / 2, y0 = 1010, rows = 7, row = (r) => { const z = 1 + r * 0.42; return { y: y0 + (H + 60 - y0) / z, k: 0.55 + 0.45 / z }; };
    for (let r = 0; r < rows; r++) { const a = row(r), b = row(r + 1); for (let q = -14; q < n * 4 + 14; q++) { const X0 = (u, s) => mid + (u * 270 - mid) * s - i * W; if (Math.max(X0(q + 1, a.k), X0(q + 1, b.k)) < 0 || Math.min(X0(q, a.k), X0(q, b.k)) > W) continue; quad([[X0(q, a.k), a.y], [X0(q + 1, a.k), a.y], [X0(q + 1, b.k), b.y], [X0(q, b.k), b.y]], (q + r) & 1 ? '#4e6b33' : '#c9ccac'); } }
    X.fillStyle = grad(0, y0 + 40, 0, H, 'rgba(12,17,8,1)', 'rgba(12,17,8,.55)', 'rgba(12,17,8,.12)'); X.fillRect(0, y0 - 10, W, H - y0 + 10);
    X.fillStyle = grad(0, y0 - 90, 0, y0 + 60, 'rgba(12,17,8,0)', 'rgba(12,17,8,.9)', 'rgba(12,17,8,0)'); X.fillRect(0, y0 - 90, W, 150);
  }
  // "swipe", its left edge at x, y
  function swipe(x = W - M - 226, y = H - 118) { at(() => { shade(20, 6); box(0, 0, 226, 74, 37, YEL); X.shadowColor = 'transparent'; big('SWIPE', 36, 55, 44, { col: '#14180f' }); X.strokeStyle = '#14180f'; X.lineWidth = 7; X.lineCap = X.lineJoin = 'round'; X.beginPath(); X.moveTo(150, 37); X.lineTo(192, 37); X.moveTo(176, 21); X.lineTo(192, 37); X.lineTo(176, 53); X.stroke(); }, x, y); }
  // the board seen from the side, pieces standing on it. cx, cy: its middle on the picture; k: size; yaw: turned. bare: nobody on it, lights off
  function scene(st, { cx = W / 2, cy = 930, k = 1, yaw = -24, bare = false, last, cam = 11.5, up = 7.2 } = {}) {
    const a = (yaw * Math.PI) / 180, pit = Math.atan2(up, cam), D = Math.hypot(up, cam), P = (u, v, h = 0) => { const x = u - 4, z = v - 4, x1 = x * Math.cos(a) - z * Math.sin(a), z1 = x * Math.sin(a) + z * Math.cos(a), d = D - z1 * Math.cos(pit) - h * Math.sin(pit), y = z1 * Math.sin(pit) - h * Math.cos(pit), s = (1500 * k) / d; return [cx + x1 * s, cy + y * s, s, d]; };
    at(() => { X.filter = 'blur(40px)'; quad([P(-0.6, -0.2, -1.4), P(8.6, -0.2, -1.4), P(8.9, 9.2, -1.4), P(-0.6, 9.2, -1.4)], 'rgba(0,0,0,.75)'); });
    const e = 0.35, t = 0.55; quad([P(-e, 8 + e), P(8 + e, 8 + e), P(8 + e, 8 + e, -t), P(-e, 8 + e, -t)], '#2c2213'); if (yaw < 0) quad([P(-e, -e), P(-e, 8 + e), P(-e, 8 + e, -t), P(-e, -e, -t)], '#1c160c'); else quad([P(8 + e, -e), P(8 + e, 8 + e), P(8 + e, 8 + e, -t), P(8 + e, -e, -t)], '#1c160c');
    quad([P(-e, -e), P(8 + e, -e), P(8 + e, 8 + e), P(-e, 8 + e)], '#4a3a22');
    for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) { const s = v * 8 + u, dark = (u + v) & 1; quad([P(u, v), P(u + 1, v), P(u + 1, v + 1), P(u, v + 1)], bare ? (dark ? '#20241c' : '#2f3429') : last && (s === last.from || s === last.to) ? (dark ? '#c9c431' : '#f5ee6d') : dark ? '#6f9150' : '#ecedd2'); }
    const lit = P(4, 4), g = X.createRadialGradient(lit[0] - 120 * k, lit[1] - 120 * k, 60 * k, lit[0], lit[1], 760 * k); g.addColorStop(0, 'rgba(255,255,225,.16)'); g.addColorStop(0.45, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.62)'); quad([P(-e, -e), P(8 + e, -e), P(8 + e, 8 + e), P(-e, 8 + e)], g);
    if (!bare) [...st.board.keys()].filter((s) => st.board[s]).map((s) => ({ s, p: P((s % 8) + 0.5, Math.floor(s / 8) + 0.62) })).sort((x, y) => y.p[3] - x.p[3]).forEach(({ s, p }) => stand(st.board[s], p[0], p[1], p[2] * 1.32));
    return P;
  }
  // the readable board, from edge to edge at the bottom. o: last, flip, arrows ['e2e4'], spot (everything else goes dark)
  function flat(st, o = {}) {
    const q = W / 8, y = H - W, xy = (s) => { const n = o.flip ? 63 - s : s; return [(n % 8) * q, y + Math.floor(n / 8) * q]; }, mid = (s) => { const [a, b] = xy(s); return [a + q / 2, b + q / 2]; };
    for (let s = 0; s < 64; s++) { const [a, b] = xy(s), dark = (Math.floor(s / 8) + s) % 2, hot = o.last && (s === o.last.from || s === o.last.to); X.fillStyle = hot ? (dark ? '#bfc12f' : '#f6f07a') : dark ? '#6f9150' : '#ecedd2'; X.fillRect(a, b, q + 0.5, q + 0.5); }
    X.fillStyle = grad(0, y, W, H, 'rgba(255,255,230,.10)', 'rgba(0,0,0,0)', 'rgba(0,20,0,.22)'); X.fillRect(0, y, W, W);
    for (let v = 0; v < 8; v++) { const d = '#6f9150', l = '#ecedd2'; text(String(o.flip ? v + 1 : 8 - v), 8, y + v * q + 29, 25, { w: 800, col: v % 2 ? l : d }); text('abcdefgh'[o.flip ? 7 - v : v], (v + 1) * q - 8, H - 10, 25, { w: 800, al: 'right', col: v % 2 ? d : l }); }
    for (const u of o.arrows || []) {
      const sq = (n) => 'abcdefgh'.indexOf(u[n]) + (8 - +u[n + 1]) * 8, [x0, y0] = mid(sq(0)), [x1, y1] = mid(sq(2)), d = Math.hypot(x1 - x0, y1 - y0);
      at(() => { shade(14, 5, 'rgba(0,0,0,.45)'); X.fillStyle = '#ff9f1a'; X.beginPath(); [[0, -0.12], [d / q - 0.45, -0.12], [d / q - 0.45, -0.33], [d / q + 0.06, 0], [d / q - 0.45, 0.33], [d / q - 0.45, 0.12], [0, 0.12]].forEach(([a, b], i) => (i ? X.lineTo(a * q, b * q) : X.moveTo(a * q, b * q))); X.closePath(); X.fill(); }, x0, y0, (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI);
    }
    const men = (only) => { for (let s = 0; s < 64; s++) if (st.board[s] && (only == null || s === only)) { const [a, b] = xy(s), k = only == null ? 1 : 1.22; at(() => { shade(9, 5, 'rgba(0,0,0,.5)'); X.drawImage(art[st.board[s]], a + (q - q * k * 0.98) / 2, b + (q - q * k * 0.98) / 2, q * k * 0.98, q * k * 0.98); }); } };
    men();
    if (o.spot != null) { const [a, b] = mid(o.spot), g = X.createRadialGradient(a, b, q * 0.72, a, b, q * 1.9); g.addColorStop(0, 'rgba(6,10,3,0)'); g.addColorStop(1, 'rgba(6,10,3,.86)'); X.fillStyle = g; X.fillRect(0, y, W, W); men(o.spot); X.lineWidth = 9; X.strokeStyle = YEL; X.beginPath(); X.arc(a, b, q * 0.76, 0, 7); X.stroke(); }
    X.fillStyle = grad(0, y, 0, y + 34, 'rgba(0,0,0,.45)', 'rgba(0,0,0,0)'); X.fillRect(0, y, W, 34);
  }
  // the strip over that board: a headline and a small line
  const strip = (h, sub, col) => { room(W / 2, 100, col || 'rgba(112,160,62,.4)'); head(h, sub, { max: 132, lines: 2, y: 22, tall: sub ? 186 : 236 }); };

  // ---------- the things in the feature posts ----------
  // a big round button, seen a little from above
  function arcade(label, cx = W / 2, cy = 960, r = 330, [hi, col, lo] = ['#ff7a62', RED, '#8d140b']) {
    const el = (y, a, b, f) => { X.fillStyle = f; X.beginPath(); X.ellipse(cx, y, a, b, 0, 0, 7); X.fill(); };
    at(() => { X.filter = 'blur(34px)'; el(cy + 175, r * 1.35, r * 0.5, 'rgba(0,0,0,.8)'); });
    el(cy + 150, r * 1.26, r * 0.62, '#0b0d09'); el(cy + 104, r * 1.26, r * 0.62, grad(cx - r, 0, cx + r, 0, '#5b6055', '#c6cbbd', '#484d43')); el(cy + 98, r * 1.13, r * 0.53, '#15180f');
    el(cy + 74, r, r * 0.5, lo); X.fillStyle = grad(cx - r, 0, cx + r, 0, lo, col, lo); X.fillRect(cx - r, cy - 30, 2 * r, 104); el(cy - 30, r, r * 0.5, grad(cx, cy - 30 - r * 0.5, cx, cy - 30 + r * 0.5, hi, col, col));
    at(() => { X.globalAlpha = 0.5; el(cy - 30 - r * 0.31, r * 0.62, r * 0.09, grad(0, cy - r * 0.45, 0, cy - r * 0.2, '#fff', 'rgba(255,255,255,0)')); });
    const rows = label.split('|'), px = rows.length > 1 ? r * 0.31 : r * 0.44; at(() => { X.scale(1, 0.78); shade(8, 4, 'rgba(90,0,0,.8)'); rows.forEach((t, i) => big(t, 0, (i - (rows.length - 1) / 2) * px * 1.12 + px * 0.42, px, { al: 'center' })); }, cx, cy - 24);
  }
  // chat bubbles: [name, piece, words, me?] or ['!', words]
  function chat(y, rows) {
    for (const [who, k, t, me] of rows) {
      if (who === '!') { at(() => { shade(30, 12); const px = 92; X.font = POSTER(px); const w = X.measureText(k).width + 80; box(-w / 2, -84, w, 148, 14, RED); X.shadowColor = 'transparent'; big(k, 0, 25, px, { al: 'center' }); }, W / 2, y + 100, -4); y += 218; continue; }
      X.font = Clips.FONT(50, 700); const w = X.measureText(t).width + 72, x = me ? W - M - 118 - w : M + 118;
      at(() => { shade(22, 8); box(x, y + 40, w, 104, 34, me ? '#4f8a2a' : '#f3f4ea'); }); text(t, x + 36, y + 109, 50, { w: 700, col: me ? INK : '#1a1e14' }); text(who, me ? W - M - 122 : x + 6, y + 26, 30, { w: 700, col: SOFT, al: me ? 'right' : 'left' });
      const px = me ? W - M - 48 : M + 48; X.fillStyle = me ? '#3a6a1c' : '#39402f'; X.beginPath(); X.arc(px, y + 92, 50, 0, 7); X.fill(); X.drawImage(piece(k, 88), px - 44, y + 47, 88, 88); y += 176;
    }
  }
  function crown(x, y, d, rot = 0) { at(() => { shade(50, 0, 'rgba(255,205,60,.75)'); X.scale(d / 24, d / 24); X.translate(-12, -12.5); const p = new Path2D(Clips.CROWN); X.fillStyle = grad(2, 0, 22, 6, '#fff0a0', '#f7c631', '#b77d10'); X.fill(p); X.shadowColor = 'transparent'; X.lineWidth = 0.7; X.lineJoin = 'round'; X.strokeStyle = '#5a3d00'; X.stroke(p); X.fillStyle = '#b77d10'; X.fillRect(4.4, 16.6, 15.2, 1.2); for (const [a, col] of [[7, RED], [12, '#58b6ff'], [17, RED]]) { X.fillStyle = col; X.beginPath(); X.arc(a, 14.2, 1, 0, 7); X.fill(); } }, x, y, rot); }
  const crowned = (k, x, y, px) => { stand(k, x, y, px); crown(x, y - px * 0.8, px * 0.42, 0); };
  function plate(t, sub, y) { at(() => { X.font = POSTER(92); const w = Math.max(X.measureText(t).width, sub ? 0 : 0) + 90; X.font = Clips.FONT(40, 700); const w2 = Math.max(w, X.measureText(sub).width + 90); shade(30, 10); box(-w2 / 2, 0, w2, 182, 20, CARD); X.shadowColor = 'transparent'; big(t, 0, 96, 88, { al: 'center' }); text(sub, 0, 152, 40, { w: 700, al: 'center', col: YEL }); }, W / 2, y); }
  function paused(y) { at(() => { shade(60, 20, 'rgba(0,0,0,.85)'); box(-330, 0, 660, 330, 26, CARD); X.shadowColor = 'transparent'; big('GAME PAUSED', 0, 112, 92, { al: 'center' }); text('Both clocks are stopped', 0, 172, 38, { w: 600, al: 'center', col: SOFT }); box(-150, 212, 300, 84, 16, '#5d8f34'); box(-150, 206, 300, 82, 16, '#81b64c'); text('I’m back', 0, 260, 42, { w: 800, al: 'center' }); }, W / 2, y); }
  // big lines of text, each with a small one under it
  function rules(y, rows) { const h = Math.min(230, (1010 - y) / rows.length); rows.forEach(([a, b], i) => { const t = y + 30 + i * h; big(String(i + 1), M + 34, t + 96, 104, { col: YEL, al: 'center' }); const f = Clips.FONT(38, 600); X.font = f; at(() => { shade(12, 4); let px = 76; for (X.font = POSTER(px); X.measureText(a.toUpperCase()).width > W - 2 * M - 110; X.font = POSTER(px)) px -= 3; big(a.toUpperCase(), M + 110, t + 56, px); text(b, M + 112, t + 110, 38, { col: SOFT }); }); }); }
  function versus(a, b) { stand('wK', 262, 1200, 560); stand('bK', W - 262, 1200, 560); at(() => { shade(40, 10); big(String(a), 262, 720, 300, { al: 'center', col: a > b ? GREEN : INK }); big(String(b), W - 262, 720, 300, { al: 'center', col: b > a ? GREEN : INK }); big('VS', W / 2, 1010, 130, { al: 'center', col: YEL }); }); for (const [t, x] of [['MIA', 262], ['TOM', W - 262]]) at(() => { shade(16, 6); box(x - 92, 1222, 184, 78, 14, CARD); X.shadowColor = 'transparent'; big(t, x, 1282, 54, { al: 'center' }); }); }
  function form(label, btn, y = 560) { at(() => { shade(70, 26, 'rgba(0,0,0,.8)'); box(-430, 0, 860, 430, 34, CARD); X.shadowColor = 'transparent'; box(-380, 50, 760, 140, 18, '#0f120c'); text(label, -340, 141, 60, { w: 700 }); box(-380, 232, 760, 150, 20, '#4d7a29'); box(-380, 220, 760, 146, 20, '#81b64c'); big(btn.toUpperCase(), 0, 324, 86, { al: 'center' }); }, W / 2, y, -3); }
  // the last picture: what to do now
  function end(h, s) { const y = head(h, s, { max: 210, tall: 640 }); at(() => { shade(40, 12); box(-W / 2 + M, 0, W - 2 * M, 214, 26, YEL); X.shadowColor = 'transparent'; big('LINK IN THE CAPTION', 0, 112, 98, { al: 'center', col: '#14180f' }); text('Free. No ads. Nothing to install.', 0, 174, 42, { w: 800, al: 'center', col: '#3c3a10' }); }, W / 2, Math.max(y + 50, 640)); }

  // ---------- the site's features ---------- (how they really work: lib/app.js game_shutup, pause_emergency; lib/king.js)
  // pics: [headline, small line, what is drawn (given where the headline ends), light?]; between: the piece on the edge after each picture
  const mate = () => Chess.fromFEN('r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7'), RL = 'rgba(200,52,36,.5)', GL = 'rgba(214,164,40,.45)';
  const SETS = [
    { id: 'shutup', name: 'the SHUT UP button', post: 'yes the shut up button is real. yes we needed it. tag the friend who’d get it first', between: ['bN', 'wN', 'bN', 'wK'], pics: [
      ['Our chess site has a *SHUT UP* button', '', () => arcade('SHUT UP', W / 2 - 30, 930, 320), RL],
      ['Friends can *watch* you play', '', (y) => chat(Math.max(y + 20, 430), [['Leo, watching', 'bN', 'that was free'], ['Leo, watching', 'bN', 'how do you miss that'], ['Mia', 'wQ', 'leo please', 1]])],
      ['So you *press it*', '', (y) => chat(y + 30, [['Leo, watching', 'bN', 'I’d have won by now'], ['!', 'MIA TOLD LEO TO SHUT UP'], ['Tom', 'bK', 'finally 😭']]), RL],
      ['The *rules*', '', (y) => rules(y, [['They can watch, not type', 'until the game is over'], ['Only for people watching', 'you can’t do it to your opponent'], ['Both press it: DOUBLE SHUT UP', 'absolute silence']])]], end: ['Who gets it *first?*', 'Send them this.'] },
    { id: 'pause', name: 'the emergency pause', post: 'not saying we play chess in class. but this button helps. who would you play?', between: [null, null, null, 'wP'], pics: [
      ['How to play chess *in class*', '', () => scene(mate(), { cy: 850, k: 0.9 })],
      ['The teacher *walks over*', '', () => arcade('EMERGENCY|PAUSE', W / 2, 890, 370), RL],
      ['Boom. Board *gone*', '', () => { scene(null, { cy: 850, k: 0.9, bare: true }); paused(640); }, 'rgba(90,100,80,.35)'],
      ['The *rules*', '', (y) => rules(y, [['You get one per game', 'so don’t waste it'], ['Only you can unpause it', 'take as long as you need'], ['Don’t fake it', 'your friend can report you']])]], end: ['Who are you playing *in class?*', 'Send them this.'] },
    { id: 'crown', name: 'the crown', post: 'five wins in a row and you’re king. then everyone wants to beat you', between: ['bP', null, 'bQ', 'wP'], pics: [
      ['Win 5 in a row. Wear the *crown*', '', () => crowned('wK', W / 2 - 40, 1270, 640), GL],
      ['Now *everyone* wants you out', '', () => { crowned('wK', W / 2, 1120, 460); [['bR', 150, 1190, 330], ['bB', W - 150, 1190, 330], ['bN', 330, 1290, 380], ['bQ', W - 330, 1290, 380]].forEach((p) => stand(...p)); }, RL],
      ['One loss and it’s *gone*', '', () => { stand('wK', 440, 1220, 620, { rot: 78 }); crown(860, 1130, 250, 24); }],
      ['The next *longest streak* takes it', '', () => { crowned('bK', W / 2, 1110, 500); plate('MIA', '5 wins in a row', 1130); }, GL]], end: ['Think you’d *keep it?*', 'Make a club with your friends.'] },
    { id: 'score', name: 'the score between friends', post: 'who’s actually better, you or your friend? the site keeps count', between: [null, null, 'wR'], pics: [
      ['Who’s actually *better?*', '', () => versus('?', '?')],
      ['“I’m pretty sure I’m *winning*”', '', () => versus(7, 5)],
      ['The site *keeps count*', '', (y) => rules(y, [['Every game counts', 'from your very first one'], ['It shows who’s on a run', 'your last games against each other'], ['No more arguing', 'well, less arguing']])]], end: ['*Settle it*', 'Send this to the friend who says they’re better.'] },
    { id: 'link', name: 'playing with a link', post: 'you can play a friend without an account. type a name, send the link, done', between: [null, 'wN', 'bN', null], pics: [
      ['Play a friend. *No account*', '', () => scene(mate(), { cy: 850, k: 0.9, yaw: 24 })],
      ['1. Type *your name*', '', () => form('Mia', 'Play a friend now', 440)],
      ['2. Send *the link*', '', () => form('your game’s link', 'Copy', 440)],
      ['3. *Play*', '', () => scene(mate(), { cy: 800, k: 0.92, yaw: -24 })]], end: ['That’s *it*', 'Now send it to somebody.'] },
    { id: 'all', name: 'all of it', post: 'we built a chess site for our friends and it got out of hand', between: [null, 'bN', null, 'bP', null, 'wK'], pics: [
      ['We made a chess site. It got *out of hand*', '', () => scene(mate(), { cy: 890, k: 0.88 })],
      ['A *SHUT UP* button', 'for friends who talk while they watch', () => arcade('SHUT UP', W / 2, 850, 330), RL],
      ['A *teacher* button', 'one press and the board is gone', () => { scene(null, { cy: 890, k: 0.88, bare: true }); paused(690); }, 'rgba(90,100,80,.35)'],
      ['A *crown* for the best streak', '', () => crowned('wK', W / 2, 1270, 620), GL],
      ['It keeps *the score*', '', () => versus(7, 5)],
      ['And *the rest*', '', (y) => rules(y, [['Tournaments', 'the site does the pairings'], ['Puzzles', 'a new one every day'], ['Lessons', 'short ones, no account needed']])]], end: ['Which one *first?*', 'Tell us in the comments.'] },
  ];
  // picture i of a feature post: the room, the long floor, what it shows, and the halves of the pieces on its edges
  function feature1(S, i) {
    const n = S.pics.length + 1, last = i === n - 1, [h, sub, pic, light] = last ? [] : S.pics[i]; room(W / 2, 800, last ? undefined : light); floor(i, n);
    const edge = (k, x) => k && stand(k, x, 1300, 470);
    if (last) end(S.end[0], S.end[1]); else { const o = { max: i ? 190 : 210, tall: i ? 400 : 480 }; X.save(); X.globalAlpha = 0; const y = head(h, sub, o); X.restore(); pic(y); head(h, sub, o); }
    edge(S.between[i - 1], 0); edge(S.between[i], W); if (!i) swipe(S.id === 'score' ? W / 2 - 113 : undefined);
  }

  // ---------- making one ----------
  const tail = (tags) => `\n\n${tags}\n.\n.\n.\n${Clips.KEYWORDS}`;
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
    out.push(() => { strip(F.mateIn ? `${side}: mate in *${F.mateIn}*` : `${side} to move. *Find the move*`, `Rated ${F.rating}. Answer inside.`); flat(st0, { last: last0, flip }); swipe(W - M - 226, 172); });
    out.push(() => { strip(`Hint: *this ${PIECE[st0.board[first.from][1]]}*`, 'Got it now?'); flat(st0, { last: last0, flip, spot: first.from }); });
    for (let i = 1; i < F.line.length; i += 2) {
      const before = i > 1 ? `They play ${F.line[i - 1].san}. Then this.` : ''; if (i > 1) go(F.line[i - 1].uci);
      const s0 = st, m = Chess.findUci(st, F.line[i].uci), end1 = i >= F.line.length - 2; go(F.line[i].uci); const s1 = st, l1 = last;
      out.push(() => { strip(`*${sanWords(s0, m)}*`, before || (end1 ? 'That’s the one.' : 'That’s the first move.'), end1 ? 'rgba(214,164,40,.45)' : ''); flat(s1, { last: l1, flip, arrows: [F.line[i].uci] }); });
    }
    out.push(() => { room(); floor(0, 1); stand(F.side + 'K', W / 2, 1310, 420); end('Did you *see it?*', 'Send it to a friend who wouldn’t.'); });
    return { draw: out, name: `chess-swipe-puzzle-${r.n}`, cap: `puzzle #${r.n}. ${side.toLowerCase()} to move${F.mateIn ? `, checkmate in ${F.mateIn}` : ''}. swipe for a hint, then the answer\n\nbe honest, did you see it?\n\nmore like this, you don’t need an account:\n\n${location.origin}/p${r.n}${tail('#chess #chesspuzzle #chesstactics #chesstok')}` };
  }
  async function feature(pick) {
    let i = SETS.findIndex((s) => s.id === pick); if (i < 0) { const r = await api('admin_reel_puzzle', { feat: true }); if (!r.ok) throw new Error(r.error || 'Could not pick a feature.'); i = (r.feat - 1) % SETS.length; }
    const S = SETS[i], draw = [...S.pics, 0].map((_, k) => () => feature1(S, k));
    return { draw, name: `chess-swipe-${S.id}`, cap: `${S.post}\n\nyou just send your friend a link and play, it’s free: ${location.origin}${tail('#chess #chessmemes #chesstok #playchess')}` };
  }
  async function tip() {
    if (!window.COURSES) await loadScript('lessons.js'); if (!window.ChessTips) await loadScript('tips.js');
    const r = await api('admin_reel_puzzle', { tip: true }); if (!r.ok) throw new Error(r.error || 'Could not pick a tip.');
    const x = ChessTips.tip(COURSES, r.tip), flip = x.side === 'b', says = []; let st = x.st;
    x.mv.forEach((m, i) => { st = Chess.apply(st, m); if (x.say[i]) says.push([x.say[i], st, m, (x.show || {})[i + 1]]); });
    const plain = (t) => t.replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u{fe0f}]/gu, '').replace(/ +/g, ' ').trim();   // the poster letters have no emojis
    const draw = [() => { strip(plain(x.hook), 'Swipe to see how.', 'rgba(214,164,40,.45)'); flat(x.st, { flip }); swipe(W - M - 226, 172); }, ...says.slice(0, 8).map(([t, s, m, arrows]) => () => { strip(plain(t)); flat(s, { last: m, flip, arrows }); }), () => { room(W / 2, 800, 'rgba(214,164,40,.45)'); floor(0, 1); stand(x.side + 'N', W / 2, 1310, 420); end(plain(x.rule), 'Save this for your next game.'); }];
    return { draw, name: `chess-swipe-tip-${x.slug}`, cap: `chess tip: ${x.rule}\n\nsave it for your next game. the whole lesson, no account needed:\n\n${location.origin}/learn-${x.slug}${tail('#chess #chesstips #learnchess #chesstok')}` };
  }
  async function make(kind, { say = () => {}, pick } = {}) {
    if (!self.Clips) await loadScript('clips.js'); say('Making the pictures…');
    art = art || await Clips.loadPieces(PIECE_HOME); await document.fonts.load(Clips.FONT(40, 800)).catch(() => {});
    if (!lettering) { const f = new FontFace('Chess Poster', 'url(/fonts/anton.woff2)'); await f.load(); document.fonts.add(f); lettering = true; }
    if (!c) { c = document.createElement('canvas'); c.width = W; c.height = H; X = c.getContext('2d'); }
    const o = await (kind === 'swfeat' ? feature(pick) : kind === 'swtip' ? tip() : puzzle()), pics = [];
    for (const [i, d] of o.draw.entries()) { X.setTransform(1, 0, 0, 1, 0, 0); d(); pics.push(await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This browser could not make the picture.'))), 'image/jpeg', 0.92))); }
    return { pics, cap: o.cap, name: o.name };
  }

  // ---------- the admin page ----------
  let urls = [];
  function panel() {
    const el = $('#swipeBox'); if (!el) return;
    setHTML(el, `<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><select id="swKind" aria-label="Which swipe post" style="width:auto"><option value="swpuz">Puzzle</option><option value="swtip">Chess tip</option>${SETS.map((s) => `<option value="${s.id}">Feature: ${esc(s.name)}</option>`).join('')}</select><button type="button" class="primary" id="swMake">Make it</button></div>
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
