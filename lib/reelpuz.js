// Reel puzzles: the numbered puzzle behind each cliffhanger reel (public/clips.js 'cliff'), solved by anyone at /p<number>
// (public/reelpuzzle.js), with no account. One shared document, "reelpz" = { v, list: [puzzle], pin }, newest first:
//   puzzle: { n number, g game id, ply, kind mate|find|punish, piece, st position, last the move before it, key the answer, at,
//             o opened, t first tries, r solved first try, s solved, p games started from it }
// Nobody's name is stored or shown. The counts are added up in memory and written together, to spare the database.
module.exports = function reelpuz({ store, fail, Chess, featOff }) {
  const KEY = 'reelpz', MAX = 200, FLUSH = +process.env.REELPZ_FLUSH_MS || 30e3, KINDS = ['mate', 'find', 'punish'], EV = ['o', 't', 'r', 's', 'p'];
  let mem = null, memAt = 0, timer = null; const add = new Map();
  const doc = async (fresh) => {
    if (fresh || !mem || Date.now() - memAt > 20e3) { const d = await store.get(KEY); mem = d && Array.isArray(d.list) ? d : { v: 0, list: [], pin: 0 }; memAt = Date.now(); }
    return mem;
  };
  async function edit(fn) {
    for (let i = 0; i < 6; i++) {
      const raw = await store.get(KEY), cur = raw && Array.isArray(raw.list) ? raw : { v: 0, list: [], pin: 0 }, next = fn(cur);
      if (!next) return cur;
      next.v = (cur.v || 0) + 1;
      if (raw ? await store.cas(KEY, next, raw.v == null ? null : raw.v) : await store.create(KEY, next)) { mem = next; memAt = Date.now(); return next; }
    }
    fail(503, 'Busy, try again.');
  }
  async function flush() {
    timer = null; if (!add.size) return;
    const batch = new Map(add); add.clear();
    await edit((d) => ({ ...d, list: d.list.map((p) => { const a = batch.get(p.n); return a ? { ...p, ...Object.fromEntries(EV.map((k) => [k, (p[k] || 0) + (a[k] || 0)])) } : p; }) })).catch((e) => console.error('puzzle counts not saved:', e && e.message));
  }
  function count(n, ...ks) {
    const a = add.get(n) || {}; for (const k of ks) a[k] = (a[k] || 0) + 1; add.set(n, a);
    if (!timer) { timer = setTimeout(flush, FLUSH); if (timer.unref) timer.unref(); }
  }
  const now = (p) => { const a = add.get(p.n) || {}; return Object.fromEntries(EV.map((k) => [k, (p[k] || 0) + (a[k] || 0)])); };
  const find = async (n) => { const p = (await doc()).list.find((x) => x.n === Math.floor(+n)); if (!p) fail(404, 'That puzzle is not here.'); return p; };
  const right = (p, m) => { if (p.kind !== 'mate') return m.from === p.key.from && m.to === p.key.to; const a = Chess.apply(p.st, m); return Chess.inCheck(a, a.turn) && !Chess.legalMoves(a).length; };   // any mate counts
  // the answer: the move, and how many got it (only once enough people tried for it to mean something)
  const answer = (p, m) => { const c = now(p); return { move: { from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}) }, san: Chess.notate(p.st, m), kind: p.kind, piece: p.piece || null, pct: c.t >= 10 ? Math.round((100 * c.r) / c.t) : null }; };
  const keyOf = (p) => Chess.legalMoves(p.st).find((m) => m.from === p.key.from && m.to === p.key.to && (m.promo || null) === (p.key.promo || null));

  return {
    // number a game's puzzle; the same position keeps its number. ply is the answer's half-move
    async publish(g, ply, kind, piece) {
      const hist = (g && g.hist) || []; ply = Math.floor(+ply);
      if (!KINDS.includes(kind) || !(ply >= 2 && ply <= hist.length)) fail(400, 'That game has no puzzle there.');
      let st = Chess.initial(), key = null;
      for (let i = 0; i < ply; i++) {
        const h = hist[i], m = Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || null) === (h.promo || (x.promo ? 'Q' : null)));
        if (!m) fail(400, 'That game could not be replayed.');
        if (i === ply - 1) key = m; else st = Chess.apply(st, m);
      }
      const p = { g: g.id, ply, kind, piece: kind === 'punish' ? String(piece || '').replace(/[^a-z]/g, '').slice(0, 8) : '', st: { ...st }, last: { from: hist[ply - 2].from, to: hist[ply - 2].to }, key: { from: key.from, to: key.to, ...(key.promo ? { promo: key.promo } : {}) }, at: Date.now() };
      if (kind === 'mate' && !right(p, key)) fail(400, 'That move is not mate.');
      let n = 0;
      await edit((d) => { const old = d.list.find((x) => x.g === p.g && x.ply === ply); if (old) { n = old.n; return null; } n = Math.max(0, ...d.list.map((x) => x.n)) + 1; return { ...d, list: [{ n, ...p }, ...d.list].slice(0, MAX) }; });
      return n;
    },
    async pin(n) { n = Math.floor(+n) || 0; const d = await edit((x) => (n && !x.list.some((p) => p.n === n) ? null : { ...x, pin: n })); return d.pin || 0; },
    async admin() { const d = await doc(true); return { pin: d.pin || 0, list: d.list.slice(0, 30).map((p) => ({ n: p.n, kind: p.kind, at: p.at, ...now(p) })) }; },
    routes: {
      // the puzzle to solve: number n, else the one the admin chose for /puzzle, else the newest. Never the answer
      async reel_puzzle(req, body) {
        const d = await doc(); if (!d.list.length) return { none: true, guest: !(await featOff()).includes('guest') };
        const p = d.list.find((x) => x.n === Math.floor(+body.n)) || d.list.find((x) => x.n === d.pin) || d.list[0], top = d.pin ? d.pin : d.list[0].n;
        count(p.n, 'o');
        return { n: p.n, asked: Math.floor(+body.n) || 0, kind: p.kind, piece: p.piece || null, st: p.st, last: p.last, guest: !(await featOff()).includes('guest'), others: d.list.filter((x) => x.n !== p.n && x.n <= top).slice(0, 12).map((x) => x.n) };   // not the ones whose video isn't out yet
      },
      async reel_puzzle_try(req, body) {
        const p = await find(body.n), ms = Chess.legalMoves(p.st).filter((m) => m.from === +body.from && m.to === +body.to), hit = ms.find((m) => right(p, m) && (p.kind === 'mate' || (m.promo || null) === (p.key.promo || null)));
        if (!ms.length) fail(400, 'That move is not possible.');
        const first = body.first === true; if (first) count(p.n, 't');
        if (!hit) return { right: false };
        count(p.n, 's', ...(first ? ['r'] : []));
        return { right: true, ...answer(p, hit) };
      },
      async reel_puzzle_show(req, body) { const p = await find(body.n); return body.hint ? { from: p.key.from } : answer(p, keyOf(p)); },
      async reel_puzzle_play(req, body) { count((await find(body.n)).n, 'p'); return {}; },
    },
    flush,
  };
};
