// Analysis board core: SAN, the move tree (variations, comments, NAGs), PGN import/export, and the Game Review
// rules (win chance, move classification, plain-English explanations, accuracy). Pure: no UI and no engine here;
// the review takes engine results as input. Shared by the browser (public/anboard.js) and Node
// (scripts/test-analysis.js). Engine scores are UCI style, from the side to move: { cp } or { mate }.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./chess.js'));
  else root.Analysis = factory(root.Chess);
})(typeof self !== 'undefined' ? self : this, function (Chess) {
  const FILES = 'abcdefgh';
  const sqName = (i) => FILES[i & 7] + (8 - (i >> 3));
  const sqOf = (s) => FILES.indexOf(s[0]) + (8 - +s[1]) * 8;
  const other = (c) => (c === 'w' ? 'b' : 'w');
  const uciOf = (m) => sqName(m.from) + sqName(m.to) + (m.promo ? m.promo.toLowerCase() : '');
  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  // ---------- FEN ----------
  function toFEN(st) {
    const rows = [];
    for (let r = 0; r < 8; r++) {
      let row = '', empty = 0;
      for (let c = 0; c < 8; c++) {
        const p = st.board[r * 8 + c];
        if (!p) { empty++; continue; }
        if (empty) { row += empty; empty = 0; }
        row += p[0] === 'w' ? p[1] : p[1].toLowerCase();
      }
      rows.push(row + (empty || ''));
    }
    const c = st.castle || {};
    const cas = (c.wK ? 'K' : '') + (c.wQ ? 'Q' : '') + (c.bK ? 'k' : '') + (c.bQ ? 'q' : '') || '-';
    return `${rows.join('/')} ${st.turn} ${cas} ${st.ep != null ? sqName(st.ep) : '-'} ${st.half || 0} ${st.full || 1}`;
  }
  // a position from FEN, checked: one king each, no pawns on the back ranks, the side not to move not in check
  function fromFEN(fen) {
    const f = String(fen || '').trim().split(/\s+/);
    if (f.length < 2 || !/^[pnbrqkPNBRQK1-8/]+$/.test(f[0]) || f[0].split('/').length !== 8 || !/^[wb]$/.test(f[1])) throw new Error('That is not a valid FEN.');
    for (const row of f[0].split('/')) if ([...row].reduce((n, ch) => n + (/\d/.test(ch) ? +ch : 1), 0) !== 8) throw new Error('That is not a valid FEN.');
    const st = Chess.fromFEN(f.slice(0, 4).join(' '));
    st.half = +f[4] || 0; st.full = Math.max(1, +f[5] || 1);
    const kings = (c) => st.board.filter((p) => p === c + 'K').length;
    if (kings('w') !== 1 || kings('b') !== 1) throw new Error('Each side needs exactly one king.');
    if (st.board.some((p, i) => p && p[1] === 'P' && (i < 8 || i >= 56))) throw new Error('Pawns cannot stand on the first or last rank.');
    if (Chess.inCheck(st, other(st.turn))) throw new Error('The side not to move is in check.');
    for (const [k, sq, p] of [['wK', 60, 'wK'], ['wQ', 60, 'wK'], ['bK', 4, 'bK'], ['bQ', 4, 'bK']]) if (st.castle[k] && st.board[sq] !== p) st.castle[k] = false;
    if (st.castle.wK && st.board[63] !== 'wR') st.castle.wK = false; if (st.castle.wQ && st.board[56] !== 'wR') st.castle.wQ = false;
    if (st.castle.bK && st.board[7] !== 'bR') st.castle.bK = false; if (st.castle.bQ && st.board[0] !== 'bR') st.castle.bQ = false;
    return st;
  }
  const next = (st, m) => { const n = Chess.apply(st, m); n.half = st.board[m.from][1] === 'P' || st.board[m.to] || m.enPassant ? 0 : (st.half || 0) + 1; n.full = (st.full || 1) + (st.turn === 'b' ? 1 : 0); return n; };

  // ---------- SAN ----------
  function san(st, m) {
    let s;
    if (m.castle) s = m.castle === 'K' ? 'O-O' : 'O-O-O';
    else {
      const p = st.board[m.from][1], cap = !!(st.board[m.to] || m.enPassant);
      if (p === 'P') s = (cap ? FILES[m.from & 7] + 'x' : '') + sqName(m.to) + (m.promo ? '=' + m.promo : '');
      else {
        const rivals = Chess.legalMoves(st).filter((x) => x.to === m.to && x.from !== m.from && st.board[x.from] === st.board[m.from]);
        let dis = '';
        if (rivals.length) {
          if (!rivals.some((x) => (x.from & 7) === (m.from & 7))) dis = FILES[m.from & 7];
          else if (!rivals.some((x) => (x.from >> 3) === (m.from >> 3))) dis = sqName(m.from)[1];
          else dis = sqName(m.from);
        }
        s = p + dis + (cap ? 'x' : '') + sqName(m.to);
      }
    }
    const after = Chess.apply(st, m), stt = Chess.status(after);
    return s + (stt.reason === 'checkmate' ? '#' : Chess.inCheck(after, after.turn) ? '+' : '');
  }
  const bare = (s) => String(s).replace(/[+#!?]+$/g, '').replace(/^0-0-0$/, 'O-O-O').replace(/^0-0$/, 'O-O').replace(/=?([QRBN])$/i, (x, p) => '=' + p.toUpperCase());
  // a SAN move in this position -> the legal move, or null (accepts e8Q for e8=Q, 0-0, and missing check marks)
  function parseSan(st, text) {
    const want = bare(text), legal = Chess.legalMoves(st);
    if (want === 'O-O' || want === 'O-O-O') return legal.find((m) => m.castle === (want === 'O-O' ? 'K' : 'Q')) || null;
    const x = /^([NBRQK])?([a-h])?([1-8])?x?([a-h][1-8])(?:=([QRBN]))?$/.exec(want);
    if (!x) return null;
    const [, pc = 'P', ff, fr, to, promo] = x, t = sqOf(to);
    const hits = legal.filter((m) => m.to === t && st.board[m.from][1] === pc && !m.castle && (!ff || FILES[m.from & 7] === ff) && (!fr || sqName(m.from)[1] === fr)
      && (m.promo || null) === (promo || (m.promo && pc === 'P' ? 'Q' : null)) && (!m.promo || promo || m.promo === 'Q'));
    return hits.length === 1 ? hits[0] : null;
  }
  const moveOfUci = (st, u) => Chess.legalMoves(st).find((m) => uciOf(m) === u || (u.length === 4 && m.promo === 'Q' && uciOf(m) === u + 'q')) || null;
  // a line of UCI moves as SAN, stopping at the first illegal one
  function lineSan(st, ucis, max = 99) {
    const out = [];
    for (const u of ucis.slice(0, max)) { const m = moveOfUci(st, u); if (!m) break; out.push({ san: san(st, m), st, m }); st = next(st, m); }
    return out;
  }
  // "12. Nf3 Nc6 13. d4" from a position and SAN list
  function numbered(st, sans) {
    let n = st.full || 1, w = st.turn === 'w', out = '';
    sans.forEach((s, i) => { if (w) out += `${n}. `; else if (i === 0) out += `${n}... `; out += s + ' '; if (!w) n++; w = !w; });
    return out.trim();
  }

  // ---------- the move tree ----------
  let ids = 0;
  const node = (parent, m, st) => ({ id: ++ids, parent, m, san: m ? san(parent.st, m) : null, uci: m ? uciOf(m) : null, st: m ? next(parent.st, m) : st, comment: '', nags: [], children: [] });
  function createTree(fen) {
    const st = fen ? fromFEN(fen) : Object.assign(Chess.initial(), { half: 0, full: 1 });
    return { root: node(null, null, st), headers: defaultHeaders(fen) };
  }
  const defaultHeaders = (fen) => { const h = { Event: 'Analysis', Site: '', Date: '????.??.??', White: '', Black: '', Result: '*' }; if (fen && fen !== START_FEN) { h.SetUp = '1'; h.FEN = fen; } return h; };
  // play m after n: the existing child when it is the same move, otherwise a new one (a variation if n already has a next move)
  function play(n, m) {
    const u = uciOf(m), had = n.children.find((c) => c.uci === u);
    if (had) return had;
    const c = node(n, m); n.children.push(c); return c;
  }
  function makeMain(n) { for (let c = n; c.parent; c = c.parent) { const sib = c.parent.children, i = sib.indexOf(c); if (i > 0) { sib.splice(i, 1); sib.unshift(c); } } }
  function promote(n) {                                  // one step: swap with the line it branches from
    for (let c = n; c.parent; c = c.parent) { const sib = c.parent.children, i = sib.indexOf(c); if (i > 0) { [sib[i - 1], sib[i]] = [sib[i], sib[i - 1]]; return true; } }
    return false;
  }
  function deleteFrom(n) { if (!n.parent) return null; const sib = n.parent.children; sib.splice(sib.indexOf(n), 1); return n.parent; }
  const mainline = (root) => { const out = []; for (let c = root.children[0]; c; c = c.children[0]) out.push(c); return out; };
  const pathTo = (n) => { const out = []; for (let c = n; c && c.parent; c = c.parent) out.unshift(c); return out; };
  const plyOf = (n) => pathTo(n).length;
  const isMainline = (n) => pathTo(n).every((c) => c.parent.children[0] === c);
  function find(root, id) { const st = [root]; while (st.length) { const c = st.pop(); if (c.id === id) return c; st.push(...c.children); } return null; }

  // ---------- PGN ----------
  const NAG_SYM = { 1: '!', 2: '?', 3: '!!', 4: '??', 5: '!?', 6: '?!' };
  const SYM_NAG = { '!': 1, '?': 2, '!!': 3, '??': 4, '!?': 5, '?!': 6 };
  const pgnEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  function commentOf(n) {
    const parts = [];
    if (n.cls) parts.push(`[%cls ${n.cls}]`);
    if (n.cmds) parts.push(n.cmds);
    if (n.comment) parts.push(n.comment.replace(/[{}]/g, ''));
    return parts.length ? ` {${parts.join(' ')}}` : '';
  }
  function toPGN(tree) {
    const h = { ...tree.headers }, order = ['Event', 'Site', 'Date', 'Round', 'White', 'Black', 'Result'];
    const keys = [...order.filter((k) => h[k] != null), ...Object.keys(h).filter((k) => !order.includes(k))];
    let out = keys.map((k) => `[${k} "${pgnEsc(h[k])}"]`).join('\n') + '\n\n';
    const words = [];
    const c0 = commentOf(tree.root); if (c0) words.push(c0.trim());
    const moveText = (n, forceNum) => {
      const st = n.parent.st, num = st.full || 1;
      return (st.turn === 'w' ? `${num}. ` : forceNum ? `${num}... ` : '') + n.san + n.nags.map((x) => ' $' + x).join('') + commentOf(n);
    };
    const walk = (n, force) => {                         // write what follows n: the main move, its alternatives in brackets, then on
      while (n.children.length) {
        const [main, ...alts] = n.children;
        words.push(moveText(main, force));
        force = !!commentOf(main);
        for (const a of alts) { words.push('(' + moveText(a, true)); walk(a, !!commentOf(a)); words[words.length - 1] += ')'; force = true; }
        n = main;
      }
    };
    walk(tree.root, true);
    words.push(h.Result || '*');
    // wrap at 80 columns
    let line = '';
    for (const w of words.join(' ').split(' ')) { if (line && (line + ' ' + w).length > 80) { out += line + '\n'; line = w; } else line = line ? line + ' ' + w : w; }
    return out + line + '\n';
  }
  function parsePGN(text) {
    text = String(text || '').replace(/\r/g, '');
    const headers = {};
    text = text.replace(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm, (x, k, v) => { headers[k] = v.replace(/\\(.)/g, '$1'); return ''; });
    const tree = createTree(headers.FEN || null);
    tree.headers = { ...defaultHeaders(headers.FEN), ...headers };
    const toks = text.match(/\{[^}]*\}|;[^\n]*|\(|\)|\$\d+|[!?]{1,2}|\d+\.(?:\.\.)?|1-0|0-1|1\/2-1\/2|\*|[^\s(){};$]+/g) || [];
    let cur = tree.root; const stack = [];
    const attach = (n, c) => {
      // [%cls] is ours (line breaks from wrapping count as spaces); clocks, evals, arrows and such ([%clk], [%eval], [%cal]…) are kept for the export, not shown as notes
      const m = c.match(/\[%cls\s+(\w+)\]/); if (m) n.cls = m[1];
      const cmds = (c.replace(/\[%cls\s+\w+\]/g, '').match(/\[%[^\]]*\]/g) || []).map((x) => x.replace(/\s+/g, ' ')).join(' '); if (cmds) n.cmds = n.cmds ? n.cmds + ' ' + cmds : cmds;
      const t = c.replace(/\[%[^\]]*\]/g, '').replace(/\s+/g, ' ').trim(); if (t) n.comment = n.comment ? n.comment + ' ' + t : t;
    };
    for (let t of toks) {
      if (t[0] === '{') { attach(cur, t.slice(1, -1).trim()); continue; }
      if (t[0] === ';') { attach(cur, t.slice(1).trim()); continue; }
      if (t === '(') { if (!cur.parent) throw new Error('A variation starts before any move.'); stack.push(cur); cur = cur.parent; continue; }
      if (t === ')') { if (!stack.length) throw new Error('Unbalanced brackets in the PGN.'); cur = stack.pop(); continue; }
      if (t[0] === '$') { if (cur.parent) cur.nags.push(+t.slice(1)); continue; }
      if (SYM_NAG[t]) { if (cur.parent) cur.nags.push(SYM_NAG[t]); continue; }
      if (/^\d+\.(\.\.)?$/.test(t) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)) continue;
      t = t.replace(/^\d+\.+/, '');
      const suf = t.match(/([!?]{1,2})$/); const mv = t.replace(/[!?]+$/, '');
      if (!mv) continue;
      const m = parseSan(cur.st, mv);
      if (!m) throw new Error(`Illegal move in the PGN: ${mv}`);
      cur = play(cur, m);
      if (suf && SYM_NAG[suf[1]]) cur.nags.push(SYM_NAG[suf[1]]);
    }
    if (stack.length) throw new Error('Unbalanced brackets in the PGN.');
    return tree;
  }

  // ---------- review: win chance, classification, explanations, accuracy ----------
  const CONFIG = {
    book: 14,            // plies that can be "Book" (if the position is in the opening list)
    best: 0.5, excellent: 2, good: 5, inaccuracy: 10, mistake: 20,   // win-chance loss, in percentage points
    brilliantLoss: 2, brilliantBefore: 90, brilliantAfter: 50, sacrifice: 2,
    great: 10,           // the second-best move loses at least this much
    miss: 10,            // a missed chance: the best reply would have gained this much
    winning: 70, losing: 30,
  };
  const V = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
  const NAME = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
  const winPct = (s) => (s == null ? null : s.mate != null ? (s.mate > 0 ? 100 : 0) : 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * s.cp)) - 1));
  const accuracy = (avgLoss) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * avgLoss) - 3.1669));
  const neg = (s) => (s == null ? null : s.mate != null ? { mate: -s.mate } : { cp: -s.cp });
  const white = (s, turn) => (turn === 'w' ? s : neg(s));
  // "+1.20", "−0.80", "M3", "−M2" (score from White's side)
  const fmtEval = (s) => (s == null ? '' : s.mate != null ? (s.mate > 0 ? 'M' + s.mate : s.mate < 0 ? '−M' + -s.mate : '#') : (s.cp > 0 ? '+' : s.cp < 0 ? '−' : '') + (Math.abs(s.cp) / 100).toFixed(2));
  const material = (st, c) => st.board.reduce((n, p) => n + (p && p[0] === c ? V[p[1]] : 0), 0);
  const balance = (st, c) => material(st, c) - material(st, other(c));

  // pieces of colour c that the side to move can win: attacked and undefended, or attacked by a cheaper piece
  function hanging(st, c) {
    if (st.turn === c) return [];
    const out = [], seen = new Set();
    for (const m of Chess.legalMoves(st)) {
      const t = st.board[m.to]; if (!t || t[0] !== c || t[1] === 'K' || seen.has(m.to)) continue;
      const a = st.board[m.from][1], after = Chess.apply(st, m);
      const defended = Chess.legalMoves(after).some((x) => x.to === m.to);
      if (!defended || V[a] < V[t[1]]) { seen.add(m.to); out.push({ sq: m.to, piece: t[1], by: a, defended }); }
    }
    return out.sort((x, y) => V[y.piece] - V[x.piece]);
  }
  // the piece on sq attacks two or more enemy pieces worth more than it, undefended ones, or the king
  function fork(st, sq) {
    const p = st.board[sq]; if (!p) return null;
    const mine = { ...st, turn: p[0], ep: null };
    const hits = Chess.pseudoMoves(mine).filter((m) => m.from === sq && st.board[m.to] && st.board[m.to][0] !== p[0]);
    const worth = hits.filter((m) => {
      const q = st.board[m.to][1];
      if (q === 'K' || V[q] > V[p[1]]) return true;
      return !Chess.pseudoMoves(Chess.apply(mine, m)).some((x) => x.to === m.to);    // undefended
    }).map((m) => st.board[m.to][1]);
    return worth.length >= 2 ? { piece: p[1], targets: worth } : null;
  }
  // material the side to move wins along a line (UCI), within `plies`: the best balance it reaches on its own turns
  function lineGain(st, ucis, plies = 4) {
    const c = st.turn, b0 = balance(st, c); let s = st, gain = 0;
    for (let i = 0; i < Math.min(plies, ucis.length); i++) { const m = moveOfUci(s, ucis[i]); if (!m) break; s = next(s, m); if (i % 2 === 1) gain = balance(s, c) - b0; }
    return gain;
  }
  // mover gives up material by force: after the move, along the engine's reply line, the mover's balance drops by >= 2
  // (measured after the mover's own follow-ups, so an exchange that is won straight back is not a sacrifice)
  function sacrifice(stBefore, m, replyPv) {
    const c = stBefore.turn, b0 = balance(stBefore, c);
    let s = next(stBefore, m), low = Infinity, taken = null, checks = 0;
    const pv = replyPv.slice(0, 6);
    for (const [i, u] of pv.entries()) {
      const mv = moveOfUci(s, u); if (!mv) break;
      const cap = s.board[mv.to]; s = next(s, mv);
      if (i % 2 === 0 && cap && cap[0] === c && !taken) taken = cap[1];
      if (i % 2 === 1 || i === pv.length - 1) { low = Math.min(low, balance(s, c) - b0); checks++; }
    }
    return checks && low <= -CONFIG.sacrifice ? { lost: -low, piece: taken } : null;
  }
  const colorName = (c) => (c === 'w' ? 'White' : 'Black');
  const what = (n) => (n >= 9 ? 'the queen' : n >= 5 ? 'a rook' : n >= 3 ? 'a piece' : n >= 2 ? 'two pawns' : 'a pawn');

  // Classify one move. ctx: { st (before), m, ply, best: {uci, score, pv}, second (score|null), after: {score, pv}
  //   (the engine on the position after the move, from the opponent's side), book (bool), prev ({cls, wpBefore}|null) }
  function classify(ctx) {
    const C = CONFIG, { st, m } = ctx, mover = st.turn, u = uciOf(m);
    const legal = Chess.legalMoves(st).length;
    const afterSt = next(st, m), stt = Chess.status(afterSt);
    const bestS = ctx.best.score;
    let played = stt.over ? (stt.reason === 'checkmate' ? { mate: 1 } : { cp: 0 }) : neg(ctx.after && ctx.after.score);
    if (u === ctx.best.uci && played == null) played = bestS;
    const wpBest = winPct(bestS), wpPlayed = played == null ? wpBest : winPct(played);
    const isBest = u === ctx.best.uci;
    const loss = isBest ? 0 : Math.max(0, wpBest - wpPlayed);
    const res = { cls: null, loss, wpBefore: wpBest, wpAfter: wpPlayed, played, mover };
    if (legal === 1) return { ...res, cls: 'forced' };
    if (ctx.book && ctx.ply <= C.book) return { ...res, cls: 'book' };
    const mates = played && played.mate != null && played.mate > 0;           // a sacrifice that forces mate counts even from a won position
    const sac = (isBest || loss < C.brilliantLoss) && (wpBest < C.brilliantBefore || mates) && wpPlayed >= C.brilliantAfter && sacrifice(st, m, (ctx.after && ctx.after.pv) || []);
    if (sac) return { ...res, cls: 'brilliant', sac };
    const wpSecond = ctx.second == null ? null : winPct(ctx.second);
    if (isBest && wpSecond != null && wpBest - wpSecond >= C.great) return { ...res, cls: 'great', only: wpBest - wpSecond };
    if (isBest || loss < C.best) return { ...res, cls: 'best' };
    if (loss < C.excellent) return { ...res, cls: 'excellent' };
    if (loss < C.good) return { ...res, cls: 'good' };
    const allowsMate = played && played.mate != null && played.mate < 0 && !(bestS.mate != null && bestS.mate < 0);
    const flipped = wpBest >= C.winning && wpPlayed <= C.losing;
    if (loss >= C.mistake || allowsMate || flipped) return { ...res, cls: 'blunder', allowsMate };
    const p = ctx.prev;
    if (p && (p.cls === 'mistake' || p.cls === 'blunder') && p.wpBefore != null && wpBest - (100 - p.wpBefore) >= C.miss && loss >= C.miss) return { ...res, cls: 'miss' };
    if (loss >= C.inaccuracy) return { ...res, cls: 'mistake' };
    return { ...res, cls: 'inaccuracy' };
  }

  // Why a move got its label, in plain English, from the engine lines. Ends with the evaluation change and the best move.
  function explain(ctx, r) {
    const { st, m } = ctx, mover = st.turn, them = other(mover), s0 = san(st, m), after = next(st, m);
    const bestM = moveOfUci(st, ctx.best.uci), bestSan = bestM ? san(st, bestM) : ctx.best.uci;
    const bestLine = lineSan(st, ctx.best.pv || [ctx.best.uci], 6).map((x) => x.san);
    const reply = lineSan(after, (ctx.after && ctx.after.pv) || [], 6), replySan = reply.map((x) => x.san);
    const dots = (st2, sans) => numbered(st2, sans);
    let text = '';
    switch (r.cls) {
      case 'brilliant': {
        const lost = r.sac.piece ? 'the ' + NAME[r.sac.piece] : what(r.sac.lost);
        text = `Brilliant: ${s0} gives up ${lost}, and it works${replySan.length ? `: ${dots(after, replySan.slice(0, 5))}` : ''}.`;
        break;
      }
      case 'great': text = `Great: ${s0} is the only move that holds. Every other move gives away at least ${Math.round(r.only)}% of the win chance.`; break;
      case 'forced': text = `${s0} was the only legal move.`; break;
      case 'book': text = `${s0} is a known opening move.`; break;
      case 'blunder': case 'mistake': case 'inaccuracy': case 'miss': {
        const label = { blunder: 'Blunder', mistake: 'Mistake', inaccuracy: 'Inaccuracy', miss: 'Miss' }[r.cls];
        const parts = [];
        if (r.allowsMate) parts.push(`${s0} allows mate in ${-r.played.mate}: ${dots(after, replySan)}.`);
        else if (ctx.best.score.mate != null && ctx.best.score.mate > 0) parts.push(`You had mate in ${ctx.best.score.mate} with ${bestSan}: ${dots(st, bestLine)}.`);
        if (!r.allowsMate) {
          const h = hanging(after, mover)[0];
          const gain = reply.length ? -lineGain(after, ctx.after.pv, 4) : 0;   // from the mover's side: negative = they win material
          if (h && reply.length && reply[0].m.to === h.sq) parts.push(`${s0} leaves the ${NAME[h.piece]} on ${sqName(h.sq)} ${h.defended ? 'open to a cheaper piece' : 'undefended'}; after ${dots(after, replySan.slice(0, 1))} ${colorName(them)} wins ${what(V[h.piece])}.`);
          else if (gain <= -2 && reply.length) parts.push(`After ${dots(after, replySan.slice(0, 4))} ${colorName(them)} wins ${what(-gain)}.`);
          if (reply.length > 0) { const nx = next(after, reply[0].m), fk = fork(nx, reply[0].m.to); if (fk && !parts.length) parts.push(`${s0} allows ${dots(after, [reply[0].san])}, a ${NAME[fk.piece]} fork of the ${fk.targets.map((t) => NAME[t]).join(' and ')}.`); }
          if (!parts.length && bestM) { const g = lineGain(st, ctx.best.pv || [], 4); if (g >= 2) parts.push(`Missed: ${bestSan} wins ${what(g)} (${dots(st, bestLine.slice(0, 4))}).`); else { const nx = next(st, bestM), fk = fork(nx, bestM.to); if (fk) parts.push(`Missed: ${bestSan} forks the ${fk.targets.map((t) => NAME[t]).join(' and ')}.`); } }
          if (r.cls === 'miss' && !parts.length) parts.push(`${colorName(them)}'s last move was a mistake, and ${s0} lets it slip; ${bestSan} would have kept the advantage.`);
        }
        if (!parts.length) parts.push(r.cls === 'inaccuracy' ? `${s0} is playable, but ${bestSan} was more accurate.` : `${s0} lets the advantage slip; ${bestSan} was better.`);
        text = `${label}: ${parts.join(' ')}`;
        break;
      }
      default: text = `${s0} is ${r.cls === 'best' ? 'the best move' : r.cls === 'excellent' ? 'an excellent move' : 'a good move'}.`;
    }
    const wb = white(ctx.best.score, mover), wa = r.played ? white(r.played, mover) : wb;
    return `${text} Eval: ${fmtEval(wb)} → ${fmtEval(wa)}.${r.cls === 'best' || r.cls === 'brilliant' || r.cls === 'great' || r.cls === 'book' || r.cls === 'forced' ? '' : ` Best was ${bestSan} (${fmtEval(wb)}).`}`;
  }

  // Review a line. moves: the tree nodes of the line in order; res: Map fen -> { lines: [{uci, score, pv}] } (engine, side to move);
  // isBook(st) -> bool. Writes cls/expl/loss onto the nodes and returns per-side accuracy and counts.
  function reviewLine(moves, res, isBook) {
    const sum = { w: { loss: 0, n: 0, counts: {} }, b: { loss: 0, n: 0, counts: {} } };
    let prev = null;
    moves.forEach((n, i) => {
      const st = n.parent.st, a = res.get(toFEN(st)), b = res.get(toFEN(n.st));
      const stt = Chess.status(n.st);
      if (!a || !a.lines.length || (!b && !stt.over)) { n.cls = null; n.expl = ''; prev = null; return; }
      const ctx = { st, m: n.m, ply: i + 1, best: a.lines[0], second: a.lines[1] ? a.lines[1].score : null, after: b && b.lines[0] ? b.lines[0] : null, book: isBook ? isBook(n.st) : false, prev };
      const r = classify(ctx);
      n.cls = r.cls; n.loss = r.loss; n.expl = explain(ctx, r); n.evalBefore = white(ctx.best.score, st.turn); n.evalAfter = r.played ? white(r.played, st.turn) : n.evalBefore;
      n.bestUci = ctx.best.uci; n.bestPv = ctx.best.pv || [ctx.best.uci];
      const s = sum[st.turn]; if (r.cls !== 'book' && r.cls !== 'forced') { s.loss += r.loss; s.n++; }
      s.counts[r.cls] = (s.counts[r.cls] || 0) + 1;
      prev = { cls: r.cls, wpBefore: r.wpBefore };
    });
    for (const c of ['w', 'b']) sum[c].accuracy = sum[c].n ? Math.round(accuracy(sum[c].loss / sum[c].n) * 10) / 10 : null;
    return sum;
  }

  // ---------- UCI "info" lines ----------
  function parseInfo(line) {
    if (!line.startsWith('info ') || !/ pv /.test(line)) return null;
    const t = line.split(' '), at = (k) => t.indexOf(k);
    const sc = at('score'); if (sc < 0 || t[sc + 3] === 'lowerbound' || t[sc + 3] === 'upperbound') return null;
    const pv = at('pv');
    return { depth: +t[at('depth') + 1], multipv: at('multipv') >= 0 ? +t[at('multipv') + 1] : 1, score: t[sc + 1] === 'mate' ? { mate: +t[sc + 2] } : { cp: +t[sc + 2] }, nodes: at('nodes') >= 0 ? +t[at('nodes') + 1] : 0, pv: t.slice(pv + 1) };
  }

  return { START_FEN, toFEN, fromFEN, san, parseSan, moveOfUci, uciOf, sqName, sqOf, next, lineSan, numbered,
    createTree, play, promote, makeMain, deleteFrom, mainline, pathTo, plyOf, isMainline, find, toPGN, parsePGN, NAG_SYM,
    CONFIG, winPct, accuracy, fmtEval, white, neg, material, balance, hanging, fork, lineGain, sacrifice, classify, explain, reviewLine, parseInfo };
});
