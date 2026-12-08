// Study chat helpers shared by the server (lib/studyai.js) and the browser (study.js): read a line of moves in SAN from a
// position and keep only the legal ones, so a move the AI made up is never shown as if it were real.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./chess.js'));
  else root.StudySan = factory(root.Chess);
})(typeof self !== 'undefined' ? self : this, function (Chess) {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const clean = (s) => String(s || '').replace(/[+#!?]+$/g, '').replace(/^0-0-0$/, 'O-O-O').replace(/^0-0$/, 'O-O').replace(/=?([QRBN])$/i, (m, p) => '=' + p.toUpperCase());
  const sq = (n) => 'abcdefgh'.indexOf(n[0]) + (8 - +n[1]) * 8;

  // one SAN move -> the legal move object, or null
  function parse(state, san) {
    const s = clean(san);
    if (!s) return null;
    const legal = Chess.legalMoves(state);
    if (s === 'O-O' || s === 'O-O-O') return legal.find((m) => m.castle === (s === 'O-O' ? 'K' : 'Q')) || null;
    const m = s.match(/^([KQRBN])?([a-h])?([1-8])?x?([a-h][1-8])(=([QRBN]))?$/);
    if (!m) return null;
    const piece = m[1] || 'P', to = sq(m[4]), promo = m[6];
    const hits = legal.filter((x) => state.board[x.from][1] === piece && x.to === to && (x.promo || null) === (promo || null)
      && (!m[2] || Chess.sqName(x.from)[0] === m[2]) && (!m[3] || Chess.sqName(x.from)[1] === m[3]));
    return hits.length === 1 ? hits[0] : null;
  }
  // "1. e4 e5 2. Nf3" or ["e4","e5"] -> { moves: [{san, uci}], bad: first move that failed or null }
  function line(fen, sans) {
    let st;
    try { st = Chess.fromFEN(fen || START); } catch (e) { return { moves: [], bad: '(position)' }; }
    const list = Array.isArray(sans) ? sans : String(sans || '').replace(/\d+\.(\.\.)?/g, ' ').split(/\s+/);
    const out = [];
    for (const raw of list.map((x) => String(x).trim()).filter(Boolean).slice(0, 24)) {
      if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(raw)) break;
      const mv = parse(st, raw);
      if (!mv) return { moves: out, bad: raw };
      out.push({ san: Chess.notate(st, mv), uci: Chess.sqName(mv.from) + Chess.sqName(mv.to) + (mv.promo ? mv.promo.toLowerCase() : '') });
      st = Chess.apply(st, mv);
    }
    return { moves: out, bad: null };
  }
  // a FEN the board code accepts (8 ranks, both kings, side to move), else null
  function validFen(fen) {
    const f = String(fen || '').trim();
    if (!/^([pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+ [wb]( [KQkq-]+)?( (-|[a-h][36]))?( \d+ \d+)?$/.test(f)) return null;
    const rows = f.split(' ')[0].split('/');
    if (rows.some((r) => r.replace(/\d/g, (d) => '.'.repeat(+d)).length !== 8)) return null;
    const b = f.split(' ')[0];
    if ((b.match(/K/g) || []).length !== 1 || (b.match(/k/g) || []).length !== 1) return null;
    return f;
  }
  return { START, parse, line, validFen };
});
