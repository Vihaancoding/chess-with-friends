// Reel puzzles: the numbered puzzle behind each cliffhanger reel (public/clips.js 'cliff'), solved by anyone at /p<number> on the site's
// own puzzle page (public/puzzles.js, Z.reel), with no account. They are real Lichess puzzles (lib/puzzles.js).
// Every number has its puzzle from the start (numbered, below), so any /p<number> opens, made into a reel or not, and a reel made later has that same one.
// One shared document, "reelpz" = { v, list: [puzzle], pin, turn (of the mix), offer (false: posts don't offer a free server) }, newest first:
//   puzzle: { n number, at, lv the kind of reel (LEVELS), id, fen, mv (the opponent's move first), rating, themes, op opening, game, pop, plays,
//             o opened, t first tries, r solved with no mistake, s solved, p games started from it }
//   The first ones came from the site's own games and have st, last, key and kind instead of fen and mv; their links still work.
// The counts are added up in memory and written together, to spare the database.
module.exports = function reelpuz({ store, fail, Chess, PZ, explain, featOff }) {
  const KEY = 'reelpz', MAX = 200, FLUSH = +process.env.REELPZ_FLUSH_MS || 30e3, EV = ['o', 't', 'r', 's', 'p'];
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
    if (!mem || !mem.list.some((p) => p.n === n)) return;                        // only a reel's puzzle keeps counts
    const a = add.get(n) || {}; for (const k of ks) a[k] = (a[k] || 0) + 1; add.set(n, a);
    if (!timer) { timer = setTimeout(flush, FLUSH); if (timer.unref) timer.unref(); }
  }
  const now = (p) => { const a = add.get(p.n) || {}; return Object.fromEntries(EV.map((k) => [k, (p[k] || 0) + (a[k] || 0)])); };
  // number n's puzzle, always the same one: 1000 to 1700, up to three moves, every other one a checkmate, none twice (a step that shares no factor with the pool's size)
  const pools = [[], []], gcd = (a, b) => (b ? gcd(b, a % b) : a);
  function numbered(n) {
    if (!(n >= 1 && n < 1e6)) return null;
    let rows; try { rows = PZ.load().rows; } catch { return null; }             // read already: at() waits for PZ.ready()
    const all = pools[0].length ? null : PZ.find(PZ.normalizeFilter({ min: 1000, max: 1700, maxLen: 3 }).filter); if (all) for (const i of all) pools[rows[i].themes.includes('mate') ? 1 : 0].push(rows[i].id);
    const pool = pools[n % 2], len = pool.length; if (!len) return null;
    let step = Math.floor(len * 0.618) || 1; while (gcd(step, len) > 1) step++;
    const r = PZ.load().byId.get(pool[(Math.floor(n / 2) * step) % len]);
    return { n, id: r.id, fen: r.fen, mv: r.mv, rating: r.rating, themes: r.themes, op: r.opening || '', game: r.game || '', pop: r.pop, plays: r.plays };
  }
  // a reel's own puzzle is stored with it; only the others need the index
  const at = async (d, n) => { n = Math.floor(+n); const p = d.list.find((x) => x.n === n); if (p || !(n >= 1)) return p; await PZ.ready().catch(() => {}); return numbered(n); };
  const find = async (n) => { const p = await at(await doc(), n); if (!p) fail(404, 'That puzzle is not here.'); return p; };
  const uci = (m) => Chess.sqName(m.from) + Chess.sqName(m.to) + (m.promo ? m.promo.toLowerCase() : '');
  const rowOf = (p) => ({ id: p.id, fen: p.fen, mv: p.mv, len: p.mv.length / 2, rating: p.rating, themes: p.themes, opening: p.op, game: p.game, pop: p.pop, plays: p.plays });
  const mateIn = (p) => (p.mv ? (p.themes.some((t) => /^mate/.test(t)) ? p.mv.length / 2 : 0) : p.kind === 'mate' ? 1 : 0);
  // the kinds of puzzle reel: easy is a mate in 1, hard is rated 1500 or more, abc shows three moves to pick from. mix takes turns
  const LEVELS = ['easy', 'abc', 'hard'], bare = (st, m) => Chess.notate(st, m).replace(/[+#]/g, '');
  // the three moves of an abc reel, always the same for a puzzle: its solution and two others that look like something (checks and captures first), each to its own square. null: there aren't two
  function choices(p) {
    const st = PZ.stateAfter(rowOf(p), 1), right = Chess.findUci(st, p.mv[1]), out = [right], hash = (s) => { let h = p.n; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
    const other = Chess.legalMoves(st).map((m) => { const nx = Chess.apply(st, m); return { m, mate: Chess.status(nx).reason === 'checkmate', w: (st.board[m.to] ? 1 : 0) + (Chess.inCheck(nx, nx.turn) ? 1 : 0), h: hash(uci(m)) }; }).filter((x) => !x.mate).sort((a, b) => b.w - a.w || a.h - b.h);
    for (const { m } of other) if (out.length < 3 && !out.some((x) => x.to === m.to)) out.push(m);
    if (out.length < 3) return null;
    out.splice(p.n % 3, 0, out.shift());
    return out.map((m) => ({ u: uci(m), san: bare(st, m) }));
  }
  const fits = (p, lv) => (lv === 'easy' ? mateIn(p) === 1 : lv === 'hard' ? p.rating >= 1500 : lv === 'abc' ? !!choices(p) : true);
  // how many solved it without a mistake, once enough people tried for it to mean something
  const pct = (p) => { const c = now(p); return c.t >= 10 ? Math.round((100 * c.r) / c.t) : null; };
  // what the solver sees: never the answer. An old one has no opponent's move to show, only the position
  const shown = (p) => (p.mv ? { ...PZ.present(rowOf(p)), rating: p.rating } : { id: 'old' + p.n, pos: p.st, last: p.last, setup: null, side: p.st.turn, steps: 1, rating: 0 });
  function check(p, step, move) {
    if (p.mv) return PZ.checkMove(rowOf(p), step, move);
    const m = step === 1 && Chess.findUci(p.st, move); if (!m) return { ok: false, bad: 'illegal' };
    const mate = Chess.status(Chess.apply(p.st, m)).reason === 'checkmate', ok = p.kind === 'mate' ? mate : m.from === p.key.from && m.to === p.key.to && (m.promo || null) === (p.key.promo || null);
    return { ok, done: ok, mate, reply: null, next: null };
  }
  // the verified solution and what it does, once it is solved or given up
  function answer(p) {
    if (p.mv) { const facts = PZ.reviewFacts(rowOf(p)); return { facts, text: explain(facts), pct: pct(p), ...(p.lv === 'abc' ? { pick: 'ABC'[p.n % 3] } : {}) }; }
    const m = Chess.legalMoves(p.st).find((x) => x.from === p.key.from && x.to === p.key.to && (x.promo || null) === (p.key.promo || null));
    return { facts: null, line: [uci(m)], san: Chess.notate(p.st, m), pct: pct(p) };
  }

  return {
    // the next number's puzzle, for a reel (past any that an earlier reel already had)
    // level: one of LEVELS, 'mix' for the next of them, nothing for any puzzle. Numbers that don't fit are passed over; they still open
    async publish(level) {
      let p = null, offer = true; await PZ.ready().catch(() => {});
      await edit((d) => {
        offer = d.offer !== false; const used = new Set(d.list.map((x) => x.id)); let n = Math.max(0, ...d.list.map((x) => x.n)) + 1; const turn = level === 'mix' ? (d.turn || 0) + 1 : d.turn || 0, lv = level === 'mix' ? LEVELS[(turn - 1) % 3] : LEVELS.includes(level) ? level : '';
        while ((p = numbered(n)) && (used.has(p.id) || !fits(p, lv))) n++;
        if (!p) fail(503, 'There is no puzzle to use.');
        p = { ...p, ...(lv ? { lv } : {}), at: Date.now(), ...Object.fromEntries(EV.map((k) => [k, 0])) }; return { ...d, ...(turn ? { turn } : {}), list: [p, ...d.list].slice(0, MAX) };
      });
      return { n: p.n, offer, puzzle: { ...shown(p), mateIn: mateIn(p), lv: p.lv || '', ...(p.lv === 'abc' ? { abc: choices(p) } : {}) } };
    },
    // which chess tip reel is next (public/tips.js): 1, 2, 3… round and round
    async tip() { const d = await edit((x) => ({ ...x, tip: (x.tip || 0) + 1 })); return { tip: d.tip }; },
    // which "us vs the big chess app" reel is next (public/versus.js): review, ads, puzzles, and round again. The third one needs a new numbered puzzle
    async versus() { const d = await edit((x) => ({ ...x, vs: (x.vs || 0) + 1 })); if (d.vs % 3) return { vs: d.vs }; const p = await this.publish(); return { vs: d.vs, num: p.n, puzzle: p.puzzle }; },
    // which feature the next swipe post shows (public/slides.js), in the same way
    async feat() { const d = await edit((x) => ({ ...x, feat: (x.feat || 0) + 1 })); return { feat: d.feat, off: await featOff() }; },
    async pin(n) { n = Math.floor(+n) || 0; const d = await edit((x) => (n && !x.list.some((p) => p.n === n) ? null : { ...x, pin: n })); return d.pin || 0; },
    // the offer of a free server, in every post's caption (public/main.js, capOffer) and at the end of a puzzle reel: on unless switched off
    async offer(on) { await edit((x) => ({ ...x, offer: on })); return on; },
    async admin() { const d = await doc(true); return { pin: d.pin || 0, offer: d.offer !== false, list: d.list.slice(0, 30).map((p) => ({ n: p.n, lv: p.lv || '', kind: mateIn(p) ? `mate in ${mateIn(p)}` : p.kind || 'best move', at: p.at, ...now(p) })) }; },
    routes: {
      // the puzzle to solve: number n, else the one the admin chose for /puzzle, else the newest. Never the answer
      async reel_puzzle(req, body) {
        const d = await doc(); const p = await at(d, body.n) || d.list.find((x) => x.n === d.pin) || d.list[0] || await at(d, 1), top = d.pin || (d.list[0] || { n: 0 }).n;
        if (!p) return { none: true, guest: !(await featOff()).includes('guest') };
        count(p.n, 'o');
        return { n: p.n, puzzle: shown(p), mateIn: mateIn(p), piece: p.piece || null, guest: !(await featOff()).includes('guest'), others: (d.list.length ? d.list.map((x) => x.n) : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).filter((n) => n !== p.n && (!top || n <= top)).slice(0, 12) };   // not the ones newer than the pinned one
      },
      // one move, answered like puzzle_move. fresh: no mistake, hint or earlier visit so far (only for the counts)
      async reel_puzzle_try(req, body) {
        const p = await find(body.n), step = Math.floor(+body.step) || 1, c = check(p, step, String(body.move || '').slice(0, 5)), fresh = body.fresh === true;
        if (c.bad) fail(400, 'That is not a legal move here.');
        if (fresh && step === 1) count(p.n, 't');
        if (!c.ok) return { correct: false };
        if (!c.done) return { correct: true, reply: c.reply, next: c.next };
        count(p.n, 's', ...(fresh ? ['r'] : []));
        return { correct: true, done: true, mate: c.mate, ...answer(p) };
      },
      // a hint for a step (hint 1: the piece, 2: the move), or the whole answer
      async reel_puzzle_show(req, body) {
        const p = await find(body.n), step = Math.floor(+body.step) || 1; if (!body.hint) return answer(p);
        const level = +body.hint >= 2 ? 2 : 1, h = p.mv ? (step % 2 ? PZ.hintFor(rowOf(p), step, level) : null) : { from: Chess.sqName(p.key.from), ...(level > 1 ? { to: Chess.sqName(p.key.to) } : {}), piece: PZ.PIECES[p.st.board[p.key.from][1]] };
        if (!h) fail(400, 'No hint for that step.');
        return { hint: h, level };
      },
      async reel_puzzle_play(req, body) { count((await find(body.n)).n, 'p'); return {}; },
    },
    flush,
  };
};
