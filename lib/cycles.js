// Competitive match cycles. Pure functions: lib/app.js keeps the state document ("cycles", one per server), loads ratings,
// creates the game rooms and calls these. Nothing here touches the store, the clock or ratings.
//
//  - Players opt in once ("entered"). A cycle opens when it is due and at least MIN players have entered, gives each player up to
//    GAMES opponents close to their rating (band widened step by step only when needed, three different opponents preferred),
//    and lasts PERIOD. When it ends the next one opens at once (if enough players are entered).
//  - Games are ordinary rated games at the cycle's time control: the result of a fixture is whatever the normal settlement says.
//    A game that ends unrated (aborted, fewer than 2 moves, expired) frees the fixture to be played again before the deadline.
//  - At the deadline, fixtures never started are "unplayed" (no rating change, no penalty). A game still being played then is
//    recorded when it ends.
//  - An admin can pause: nothing opens or closes while paused, and the deadline and next start move by the paused time.
const PERIOD = 48 * 3600e3, GAMES = 3, MIN = 4, BANDS = [100, 200, 300], TC = { base: 300, inc: 3 }, HIST = 6, LOG = 50;

const pairKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
const empty = () => ({ v: 0, n: 0, entered: [], cur: null, hist: [], next: null, paused: null, log: [] });

// entrants: [{ name, r }] (r = Normal rating in the cycle's time control). avoid: pair keys to skip if possible (last cycle).
// Returns [{ a, b, w }]: w is who plays White. Deterministic: the same input always gives the same fixtures.
function pair(entrants, avoid = new Set(), opts = {}) {
  const games = opts.games || GAMES, bands = opts.bands || BANDS;
  const ps = entrants.slice().sort((x, y) => x.r - y.r || x.name.localeCompare(y.name));
  const need = new Map(ps.map((p) => [p.name, games])), done = new Set(), out = [];
  const add = (a, b) => { done.add(pairKey(a, b)); need.set(a, need.get(a) - 1); need.set(b, need.get(b) - 1); out.push({ a, b }); };
  const passes = [...bands.map((band) => ({ band, repeat: false })), { band: bands[bands.length - 1], repeat: true }];
  for (const { band, repeat } of passes) {
    for (;;) {
      // the most constrained player first: fewest possible opponents, then most games still to give
      let best = null;
      for (const p of ps) {
        if (need.get(p.name) <= 0) continue;
        const cands = ps.filter((q) => q.name !== p.name && need.get(q.name) > 0 && !done.has(pairKey(p.name, q.name))
          && Math.abs(q.r - p.r) <= band && (repeat || !avoid.has(pairKey(p.name, q.name))));
        if (!cands.length) continue;
        if (!best || cands.length < best.cands.length || (cands.length === best.cands.length && need.get(p.name) > need.get(best.p.name))) best = { p, cands };
      }
      if (!best) break;
      const q = best.cands.slice().sort((x, y) => Math.abs(x.r - best.p.r) - Math.abs(y.r - best.p.r) || need.get(y.name) - need.get(x.name) || x.name.localeCompare(y.name))[0];
      add(best.p.name, q.name);
    }
  }
  return orient(out, ps.map((p) => p.name));
}
// colours: walk Euler circuits (odd-degree players joined through a dummy) and give White to the player each edge leaves from.
// Every player then has as many Whites as Blacks, or one more of either: with 3 games, 1 or 2 Whites each.
function orient(edges, names) {
  const DUMMY = '\u0000', adj = new Map([...names, DUMMY].map((n) => [n, []])), es = edges.map((e) => ({ a: e.a, b: e.b, used: false, w: null }));
  const deg = new Map(names.map((n) => [n, 0]));
  for (const e of es) { deg.set(e.a, deg.get(e.a) + 1); deg.set(e.b, deg.get(e.b) + 1); }
  for (const n of names) if (deg.get(n) % 2) es.push({ a: n, b: DUMMY, used: false, w: null, dummy: true });
  es.forEach((e, i) => { adj.get(e.a).push(i); adj.get(e.b).push(i); });
  const ptr = new Map([...adj.keys()].map((n) => [n, 0]));
  for (const start of [...names, DUMMY]) {
    const stack = [start];
    while (stack.length) {
      const v = stack[stack.length - 1], list = adj.get(v);
      let k = ptr.get(v);
      while (k < list.length && es[list[k]].used) k++;
      ptr.set(v, k);
      if (k === list.length) { stack.pop(); continue; }
      const e = es[list[k]]; e.used = true; e.w = v; stack.push(e.a === v ? e.b : e.a);
    }
  }
  return es.filter((e) => !e.dummy).map((e) => ({ a: e.a, b: e.b, w: e.w }));
}

// what the cycle system should do now: 'close' the current cycle, 'open' a new one, or null
function due(doc, now) {
  if (doc.paused) return null;
  if (doc.cur && now >= doc.cur.endAt) return 'close';
  if (!doc.cur && doc.entered.length >= MIN && (doc.next == null || now >= doc.next)) return 'open';
  return null;
}
// a new cycle from rated entrants ([{name, r}]); avoids last cycle's pairings where it can
function open(doc, entrants, now) {
  const last = doc.hist[0], avoid = new Set(last ? last.fx.map((f) => pairKey(f.a, f.b)) : []);
  const n = doc.n + 1, fx = pair(entrants, avoid).map((f, i) => ({ id: n + '-' + (i + 1), a: f.a, b: f.b, w: f.w, ra: 0, rb: 0, room: null, res: null }));
  const rs = new Map(entrants.map((e) => [e.name, e.r]));
  for (const f of fx) { f.ra = rs.get(f.a); f.rb = rs.get(f.b); }
  doc.n = n;
  doc.cur = { n, openAt: now, endAt: now + PERIOD, tc: { ...TC }, players: entrants.map((e) => e.name), fx };
  doc.next = now + PERIOD;
  return doc.cur;
}
// the deadline: fixtures without a game in progress are unplayed; live ones stay open and are recorded when they end
function close(doc, now, isLive = () => false) {
  const c = doc.cur; if (!c) return null;
  for (const f of c.fx) if (!f.res && !(f.room && isLive(f))) { f.res = 'unplayed'; f.at = now; }
  c.closedAt = now;
  doc.hist = [c, ...doc.hist].slice(0, HIST);
  doc.cur = null;
  if (doc.next == null || doc.next < now) doc.next = now;
  return c;
}
const findFx = (doc, id) => { for (const c of [doc.cur, ...doc.hist]) { if (!c) continue; const f = c.fx.find((x) => x.id === id); if (f) return { c, f }; } return null; };
// a finished game for a fixture. res: 'w' | 'b' | 'draw' for a rated result, null for an unrated end (the fixture is free again,
// unless its cycle has closed, then it is unplayed). Returns false when there is nothing to record (already recorded, other room).
function record(doc, id, code, res, extra = {}, now = Date.now()) {
  const hit = findFx(doc, id); if (!hit) return false;
  const { c, f } = hit;
  if (f.res || f.room !== code) return false;
  if (res) { f.res = res; f.at = now; Object.assign(f, extra); return true; }
  f.room = null;                                   // unrated: play it again
  if (c.closedAt) { f.res = 'unplayed'; f.at = now; }
  return true;
}
function pause(doc, by, now) {
  if (doc.paused) return false;
  doc.paused = { by, at: now };
  doc.log = [{ act: 'pause', by, at: now }, ...doc.log].slice(0, LOG);
  return true;
}
// resume: everything time-based moves on by the time spent paused, so the remaining time is intact
function resume(doc, by, now) {
  if (!doc.paused) return false;
  const d = Math.max(0, now - doc.paused.at);
  if (doc.cur) doc.cur.endAt += d;
  if (doc.next != null) doc.next += d;
  doc.paused = null;
  doc.log = [{ act: 'resume', by, at: now, ms: d }, ...doc.log].slice(0, LOG);
  return true;
}
const left = (doc, end, now) => Math.max(0, end - (doc.paused ? doc.paused.at : now));
// what one player sees
function view(doc, name, now) {
  const c = doc.cur, mine = (cy) => (cy ? cy.fx.filter((f) => f.a === name || f.b === name).map((f) => {
    const me = f.a === name ? 'a' : 'b', opp = me === 'a' ? f.b : f.a;
    const res = !f.res ? null : f.res === 'unplayed' ? 'unplayed' : f.res === 'draw' ? 'draw' : f.res === (f.w === name ? 'w' : 'b') ? 'win' : 'loss';
    return { id: f.id, opp, oppElo: me === 'a' ? f.rb : f.ra, color: f.w === name ? 'w' : 'b', room: f.room, res };
  }) : []);
  const last = doc.hist[0];
  return {
    paused: !!doc.paused, entered: doc.entered.includes(name), entrants: doc.entered.length, min: MIN, games: GAMES, tc: TC,
    cur: c ? { n: c.n, openAt: c.openAt, endAt: c.endAt, left: left(doc, c.endAt, now), inIt: c.players.includes(name), fx: mine(c), count: c.fx.length,
      played: c.fx.filter((f) => f.res && f.res !== 'unplayed').length } : null,
    next: doc.next == null ? null : Math.max(doc.next, now), nextLeft: doc.next == null ? null : left(doc, doc.next, now),
    last: last && last.players.includes(name) ? { n: last.n, fx: mine(last) } : null,
  };
}
module.exports = { PERIOD, GAMES, MIN, BANDS, TC, pairKey, empty, pair, due, open, close, record, findFx, pause, resume, view };
