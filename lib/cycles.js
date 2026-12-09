// Competitive match cycles. Pure functions: lib/app.js keeps the state document ("cycles", one per server), loads ratings,
// creates the game rooms, applies rating adjustments and sends notifications. Nothing here touches the store, the clock or ratings.
//
//  - Every rated player is entered (app.js keeps the list; cycles are compulsory, there is no Away). A cycle opens when it is due
//    and at least MIN eligible players are entered (not sitting out, entered at least an hour before a scheduled start). Each player gets up to GAMES opponents close to their rating
//    (band widened step by step only when needed, wider for provisional players, three different opponents preferred, last
//    cycle's pairs avoided, ties broken by overlapping preferred hours). Colours are 2-1 or 1-2 and balanced across cycles.
//  - Games are ordinary rated games at the cycle's time control: the result of a fixture is whatever the normal settlement says.
//    A game that ends unrated frees the fixture to be played again; a second abort (resigning before move 2) by the same player
//    is a no-show for them.
//  - Pressing Play means "I showed up". At the deadline an unplayed fixture is judged on that: only one side showed up = the
//    other is a no-show (the one who showed up gets the game as completed, with no rating change); both showed up but never
//    played = scheduling failure (nobody blamed); neither = both no-shows. A game still being played is
//    recorded when it ends.
//  - Reliability: a no-show with no other no-show in the last GRACE (1.5 cycles = 72 h) is a warning only; otherwise it is a strike and (if the admin
//    setting is on) a labelled Normal-rating deduction that grows each time (PEN, 2×PEN, 3×PEN… up to PEN_MAX per no-show, never
//    below the floor). A cycle with every game played resets the growth. Two strikes sit the player
//    out of the next SIT cycles.
//  - Groups and seeds: each draw splits the players by rating into groups of about GROUP (at least MIN each), and each group is
//    a cycle of its own, seeded by its average rating: Cycle #1 has the highest rated players, the last one the lowest.
//    Opponents come from your own group. Inside a group every player also has a seed (#1 = highest rated), used to break ties.
//    Standings are per group: a win or a game the opponent didn't show up for = 1 point, a draw = ½; ties go to more wins, then
//    fewer losses, then the better seed (level players share a place). When every game of a closed draw is decided the final
//    standings are kept, and the top three of each group get gold, silver and bronze in the all-time table (doc.all: per player
//    cycles, points, W/D/L, medals, best finish, best group seed).
//  - Inactive accounts: a player who misses every game of a cycle (never pressed Play), or has no rated game for IDLE (14 days),
//    is marked inactive and left out of the next draws; they can still play normal games. BACK (3) rated games after being
//    marked put them back in from the next draw.
//  - Banned and deleted accounts forfeit: every scheduled game they have not played is decided for the opponent at once
//    (a completed game, 1 point, no rating change), and the gone player is not drawn again.
//  - An admin can pause: nothing opens or closes while paused, and the deadline, reminders and next start move by the paused time.
const PERIOD = 48 * 3600e3, GAMES = 3, MIN = 4, BANDS = [100, 200, 300], PROV_EXTRA = 100, TC = { base: 300, inc: 3 }, HIST = 6, LOG = 50;
const HOUR = 3600e3, DAY = 24 * HOUR, READY_MIN = 1, GRACE = 1.5 * PERIOD, PEN = 5, PEN_MAX = 50, SIT = 2;
const CUTOFF = HOUR, REMIND = [24, 6, 1], ADJ = 100, SOON = 10 * 60e3, GROUP = 6, IDLE = 14 * DAY, BACK = 3;
const TCS = [{ base: 180, inc: 2 }, { base: 300, inc: 0 }, { base: 300, inc: 3 }, { base: 600, inc: 0 }, { base: 900, inc: 10 }];   // the admin's choices

const pairKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
const empty = () => norm({ v: 0, n: 0, entered: [], cur: null, hist: [], next: null, paused: null, log: [] });
// fills fields added after the first version, so older documents keep working
function norm(doc) {
  for (const [k, v] of [['eat', {}], ['away', {}], ['rel', {}], ['pref', {}], ['adj', []], ['all', {}], ['inact', {}], ['gone', {}], ['set', { tc: { ...TC }, penalty: true }]]) if (doc[k] == null) doc[k] = v;
  for (const c of [doc.cur, ...(doc.hist || [])]) if (c) { if (!c.rem) c.rem = []; for (const f of c.fx) { if (!f.ready) f.ready = {}; if (!f.aborts) f.aborts = {}; } }
  return doc;
}

// preferred hours: [from, to] in UTC hours (to exclusive; may wrap past midnight). Returns the set of hours.
const hoursOf = (p) => { if (!p) return null; const s = new Set(); for (let h = p[0]; s.size < 24; h = (h + 1) % 24) { if (h === p[1] && s.size) break; s.add(h); } return s; };
const overlap = (a, b) => { const x = hoursOf(a), y = hoursOf(b); if (!x || !y) return 0; let n = 0; for (const h of x) if (y.has(h)) n++; return n; };

// entrants: [{ name, r, prov?, hours?, lock? }] (r = Normal rating in the cycle's time control). avoid: pair keys to skip if possible.
// prev: name -> Whites minus Blacks last cycle (colours are balanced across cycles). Returns [{ a, b, w }]: w plays White.
// Deterministic: the same input always gives the same fixtures.
function pair(entrants, avoid = new Set(), opts = {}) {
  const games = opts.games || GAMES, bands = opts.bands || BANDS, prev = opts.prev || {};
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
          && Math.abs(q.r - p.r) <= band + (p.prov || q.prov ? PROV_EXTRA : 0) && (repeat || !avoid.has(pairKey(p.name, q.name)))
          && !(p.lock && q.r < p.r - p.lock) && !(q.lock && p.r < q.r - q.lock));   // rating-gap lock (lib/gaplock.js): lock = how far below is allowed
        if (!cands.length) continue;
        if (!best || cands.length < best.cands.length || (cands.length === best.cands.length && need.get(p.name) > need.get(best.p.name))) best = { p, cands };
      }
      if (!best) break;
      const q = best.cands.slice().sort((x, y) => Math.abs(x.r - best.p.r) - Math.abs(y.r - best.p.r) || overlap(y.hours, best.p.hours) - overlap(x.hours, best.p.hours)
        || need.get(y.name) - need.get(x.name) || x.name.localeCompare(y.name))[0];
      add(best.p.name, q.name);
    }
  }
  return balance(orient(out, ps.map((p) => p.name)), prev);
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
// across cycles: flip a game's colours when that brings both players closer to even over the two cycles (everyone stays within ±1)
function balance(fx, prev) {
  const c = new Map();
  const bump = (n, d) => c.set(n, (c.get(n) || 0) + d);
  for (const f of fx) { bump(f.w, 1); bump(f.w === f.a ? f.b : f.a, -1); }
  const cost = (n, v) => Math.abs(v + (prev[n] || 0));
  for (let pass = 0, moved = true; moved && pass < 20; pass++) {
    moved = false;
    for (const f of fx) {
      const w = f.w, b = w === f.a ? f.b : f.a, cw = c.get(w), cb = c.get(b);
      if (cw - 2 < -1 || cb + 2 > 1) continue;
      if (cost(w, cw - 2) + cost(b, cb + 2) < cost(w, cw) + cost(b, cb)) { f.w = b; c.set(w, cw - 2); c.set(b, cb + 2); moved = true; }
    }
  }
  return fx;
}
const colourBalance = (cy) => { const m = {}; if (cy) for (const f of cy.fx) { const b = f.w === f.a ? f.b : f.a; m[f.w] = (m[f.w] || 0) + 1; m[b] = (m[b] || 0) - 1; } return m; };

// who can be paired into the next cycle: entered, not sitting out, and (for a scheduled start) joined before the cutoff
function eligible(doc, now) {
  const n = doc.n + 1;
  return doc.entered.filter((x) => !((doc.rel[x] && doc.rel[x].sit) >= n)
    && !(doc.next != null && doc.eat[x] != null && doc.eat[x] > doc.next - CUTOFF));
}
// what the cycle system should do now: 'close' the current cycle, 'open' a new one, 'skip' a scheduled start without enough
// players (the next cycle then opens as soon as enough are eligible), or null
function due(doc, now) {
  if (doc.paused) return null;
  if (doc.cur && now >= doc.cur.endAt) return 'close';
  if (doc.cur || !(doc.next == null || now >= doc.next)) return null;
  if (eligible(doc, now).length >= MIN) return 'open';
  return doc.next != null ? 'skip' : null;
}
function enter(doc, name, on, now) {
  const has = doc.entered.includes(name);
  if (on === has) return false;
  if (on) { doc.entered = [...doc.entered, name]; doc.eat[name] = now; } else { doc.entered = doc.entered.filter((n) => n !== name); delete doc.eat[name]; }
  return true;
}
// a new cycle from rated entrants ([{name, r, prov, hours}]); avoids last cycle's pairings where it can
function open(doc, entrants, now) {
  const last = doc.hist[0], avoid = new Set(last ? last.fx.map((f) => pairKey(f.a, f.b)) : []);
  const ents = entrants.map((e) => ({ ...e, hours: e.hours || doc.pref[e.name] || null }));
  const n = doc.n + 1, groups = split(ents), fx = [], seed = {}, gof = {};
  for (const grp of groups) {
    for (const f of pair(grp.ents, avoid, { prev: colourBalance(last), bands: [...BANDS, 1e6] })) fx.push({ id: n + '-' + (fx.length + 1), a: f.a, b: f.b, w: f.w, ra: 0, rb: 0, room: null, res: null, ready: {}, aborts: {}, g: grp.g });
    grp.ents.forEach((e, i) => { seed[e.name] = i + 1; gof[e.name] = grp.g; });
  }
  const rs = new Map(entrants.map((e) => [e.name, e.r]));
  for (const f of fx) { f.ra = rs.get(f.a); f.rb = rs.get(f.b); }
  doc.n = n;
  doc.cur = { n, openAt: now, endAt: now + PERIOD, tc: { ...(doc.set.tc || TC) }, players: entrants.map((e) => e.name), fx, rem: [], seed, gof,
    groups: groups.map((x) => ({ g: x.g, avg: x.avg, size: x.ents.length })) };
  doc.next = now + PERIOD;
  return doc.cur;
}
// the groups of a draw: highest rated first, about GROUP players each and never fewer than MIN; sizes differ by at most one.
// Each group's entrants are sorted best first (their seeds inside the group), and the group number is its seed (#1 = best average).
function split(ents) {
  const ps = ents.slice().sort((x, y) => (y.r || 0) - (x.r || 0) || (x.name < y.name ? -1 : 1));
  const k = Math.max(1, Math.min(Math.round(ps.length / GROUP), Math.floor(ps.length / MIN))), base = Math.floor(ps.length / k), extra = ps.length % k, out = [];
  for (let g = 0, at = 0; g < k; g++) { const size = base + (g < extra ? 1 : 0), list = ps.slice(at, at + size); at += size; out.push({ g: g + 1, ents: list, avg: Math.round(list.reduce((t, e) => t + (e.r || 0), 0) / (list.length || 1)) }); }
  return out;
}
// cycles drawn before groups existed: split them the same way, from the ratings on their fixtures (so they show "#2 of 3", not "#1 of 1")
const legacy = (c) => { const r = ratingsOf(c); return split(c.players.filter((p) => p in r).map((name) => ({ name, r: r[name] }))); };
// which group a player is in
const groupOf = (c, name) => (c.gof ? c.gof[name] || 0 : ((legacy(c).find((x) => x.ents.some((e) => e.name === name)) || {}).g || 0));
const groupsOf = (c) => c.groups || legacy(c).map((x) => ({ g: x.g, avg: x.avg, size: x.ents.length }));
const ratingsOf = (c) => { const r = {}; for (const f of c.fx) { r[f.a] = f.ra || 0; r[f.b] = f.rb || 0; } return r; };
// "I'm ready" (pressing Play): one press per 10 minutes is kept as evidence
function ready(doc, id, name, now) {
  const hit = findFx(doc, id); if (!hit) return false;
  const { c, f } = hit, list = f.ready[name] || [];
  if (c.closedAt || f.res || (f.a !== name && f.b !== name)) return false;
  if (list.length && now - list[list.length - 1] < 10 * 60e3) return false;
  f.ready[name] = [...list, now].slice(-20);
  return true;
}
const wasReady = (f, name) => ((f.ready && f.ready[name]) || []).length >= READY_MIN;   // showed up: pressed Play at least once
// the verdict on a fixture nobody played by the deadline
function judge(f, now, gone = {}) {
  if (gone[f.a] || gone[f.b]) return forfeitFx(f, gone[f.a] ? f.a : f.b, now);
  const ra = wasReady(f, f.a), rb = wasReady(f, f.b);
  f.res = 'unplayed'; f.at = now;
  if (ra && rb) { f.why = 'sched'; f.ns = []; } else { f.why = 'ns'; f.ns = [ra ? null : f.a, rb ? null : f.b].filter(Boolean); }
}
// the deadline: fixtures without a game in progress are judged; live ones stay open and are recorded when they end.
// Returns { cycle, pens: [{ name, pts }], sit, strikes } (lists of names) for app.js to act on.
function close(doc, now, isLive = () => false) {
  const c = doc.cur; if (!c) return null;
  for (const f of c.fx) if (!f.res && !(f.room && isLive(f))) judge(f, now, doc.gone);
  c.closedAt = now;
  const out = { cycle: c, ...settleRel(doc, c, now) };
  doc.hist = [c, ...doc.hist].slice(0, HIST);
  doc.cur = null;
  finalize(doc, c);
  if (doc.next == null || doc.next < now) doc.next = now;
  return out;
}
// the reliability record, strikes, sit-outs and (optional) rating deductions for a closed cycle
function settleRel(doc, c, now) {
  const pens = [], sit = [], strikes = [], warns = [], inactive = [];
  for (const name of c.players) {
    const mine = c.fx.filter((f) => f.a === name || f.b === name);
    const r = doc.rel[name] = doc.rel[name] || { owed: 0, played: 0, ns: [], st: 0, sit: 0, miss: 0 };
    let owed = 0, own = 0, pts = 0;
    for (const f of mine) {
      if (f.why === 'sched' || (f.why === 'gone' && f.ns.includes(name))) continue;   // a banned or deleted account: no strike, it is out anyway
      owed++; r.owed++;
      if (!(f.ns && f.ns.includes(name))) { r.played++; continue; }
      own++;
      r.ns = r.ns.filter((t) => now - t < GRACE);
      const free = !r.ns.length;
      r.ns.push(now);
      if (free) { warns.push(name); continue; }                     // the warning
      r.st++; strikes.push(name);
      if (doc.set.penalty) { r.esc = (r.esc || 0) + 1; pts += Math.min(PEN_MAX, PEN * r.esc); }   // each drop bigger than the last
    }
    if (owed && !own) r.esc = 0;                                    // a clean cycle resets the growth
    const real = mine.filter((f) => f.why !== 'gone');                // games against a banned or deleted account don't count either way
    if (real.length && real.every((f) => f.ns && f.ns.includes(name)) && !doc.gone[name] && !doc.inact[name]) { doc.inact[name] = { at: now, why: 'ns', n: c.n }; inactive.push(name); }   // missed every game
    if (pts) { pens.push({ name, pts }); doc.adj = [{ id: c.n + ':' + name, name, pts, n: c.n, tc: c.tc, at: now, applied: false }, ...doc.adj].slice(0, ADJ); }
    if (r.st >= 2) { r.sit = c.n + SIT; r.st = 0; sit.push(name); }
  }
  if (inactive.length) doc.entered = doc.entered.filter((x) => !inactive.includes(x));
  return { pens, sit, strikes: [...new Set(strikes)], warns: [...new Set(warns)], inactive };
}
const findFx = (doc, id) => { for (const c of [doc.cur, ...doc.hist]) { if (!c) continue; const f = c.fx.find((x) => x.id === id); if (f) return { c, f }; } return null; };
// a finished game for a fixture. res: 'w' | 'b' | 'draw' for a rated result, null for an unrated end (the fixture is free again,
// unless its cycle has closed, then it is unplayed). abortedBy: who resigned before move 2 (a second time is a no-show).
// Returns false when there is nothing to record (already recorded, other room).
function record(doc, id, code, res, extra = {}, now = Date.now(), abortedBy = null) {
  const hit = findFx(doc, id); if (!hit) return false;
  const { c, f } = hit;
  if (f.res || f.room !== code) return false;
  if (res) { f.res = res; f.at = now; Object.assign(f, extra); finalize(doc, c); return true; }   // a late result can complete a closed cycle
  f.room = null;                                   // unrated: play it again
  const gone = doc.gone[f.a] ? f.a : doc.gone[f.b] ? f.b : null;
  if (gone) { forfeitFx(f, gone, now); finalize(doc, c); return true; }   // ...unless a player has been banned or deleted since
  if (abortedBy) {
    f.aborts[abortedBy] = (f.aborts[abortedBy] || 0) + 1;
    if (f.aborts[abortedBy] >= 2) { f.res = 'unplayed'; f.at = now; f.why = 'abort'; f.ns = [abortedBy]; finalize(doc, c); return true; }
  }
  if (c.closedAt) { f.res = 'unplayed'; f.at = now; f.why = 'late'; f.ns = []; finalize(doc, c); }
  return true;
}
// an agreed time coming up: 10 minutes before it, and when it arrives; each once per fixture. [{ f, kind: 'soon' | 'now' }]
function timeReminders(doc, now) {
  const c = doc.cur, out = []; if (!c || doc.paused || c.closedAt) return out;
  for (const f of c.fx) {
    if (f.res || !f.prop || !f.prop.ok) continue;
    const sent = f.prem || (f.prem = []), at = f.prop.at;
    if (now >= at - SOON && now < at && !sent.includes('soon') && !sent.includes('now')) { sent.push('soon'); out.push({ f, kind: 'soon' }); }
    else if (now >= at && now < at + 30 * 60e3 && !sent.includes('now')) { sent.push('now'); out.push({ f, kind: 'now' }); }
  }
  return out;
}
// reminders due now (24 h, 6 h and 1 h before the deadline), each once per cycle
function reminders(doc, now) {
  const c = doc.cur; if (!c || doc.paused) return [];
  const out = [];
  for (const h of REMIND) if (c.endAt - now <= h * HOUR && c.endAt - c.openAt > h * HOUR && !c.rem.includes(h)) { c.rem.push(h); out.push(h); }
  return out;
}
// players who still have a game to play in the current cycle
const owing = (c) => [...new Set(c.fx.filter((f) => !f.res).flatMap((f) => [f.a, f.b]))];
function setPref(doc, name, p) {
  if (!p) { delete doc.pref[name]; return true; }
  const a = Math.floor(+p[0]), b = Math.floor(+p[1]);
  if (!(a >= 0 && a < 24 && b >= 0 && b < 24) || a === b) return false;
  doc.pref[name] = [a, b];
  return true;
}
// a proposed time for a fixture (by either player), which the other can accept
function propose(doc, id, name, at, accept, now) {
  const hit = findFx(doc, id); if (!hit) return false;
  const { c, f } = hit;
  if (c.closedAt || f.res || (f.a !== name && f.b !== name)) return false;
  if (accept) { if (!f.prop || f.prop.by === name || f.prop.ok) return false; f.prop.ok = true; return true; }
  if (!(at > now && at < c.endAt)) return false;
  f.prop = { by: name, at, ok: false };
  return true;
}
// a technical problem reported by a player, for an admin to look at
function report(doc, id, name, why, now) {
  const hit = findFx(doc, id); if (!hit) return false;
  const { f } = hit;
  if (f.a !== name && f.b !== name) return false;
  f.rep = { by: name, why: String(why || '').slice(0, 200), at: now };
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
// admin settings (from the next cycle): time control and whether no-show strikes cost rating points
function settings(doc, by, s, now) {
  const set = { ...doc.set };
  if (s.tc) { const t = TCS.find((x) => x.base === +s.tc.base && x.inc === +s.tc.inc); if (!t) return false; set.tc = { ...t }; }
  if (s.penalty != null) set.penalty = !!s.penalty;
  doc.set = set;
  doc.log = [{ act: 'set', by, at: now, tc: set.tc, penalty: set.penalty }, ...doc.log].slice(0, LOG);
  return true;
}
const left = (doc, end, now) => Math.max(0, end - (doc.paused ? doc.paused.at : now));
// a player's own result for a fixture: win / loss / draw, noshow (theirs), fwin (opponent's no-show: completed), sched, unplayed
// ---------- inactive, banned and deleted accounts ----------
function forfeitFx(f, name, now) { f.res = 'unplayed'; f.at = now; f.why = 'gone'; f.ns = [name]; }
// a banned or deleted account: every fixture it has not played goes to the opponent (games being played finish normally).
// Returns the forfeited fixtures [{ id, opp }] (empty when there was nothing to do).
function forfeit(doc, name, why, now, isLive = () => false, keep = false) {
  const out = [];
  if (!keep) doc.gone[name] = { at: now, why };
  doc.entered = doc.entered.filter((x) => x !== name);
  for (const c of [doc.cur, ...doc.hist]) {
    if (!c) continue;
    let hit = false;
    for (const f of c.fx) if (!f.res && (f.a === name || f.b === name) && !(f.room && isLive(f))) { forfeitFx(f, name, now); out.push({ id: f.id, opp: f.a === name ? f.b : f.a }); hit = true; }
    if (hit && c.closedAt) finalize(doc, c);
  }
  return out;
}
// an admin marks a player inactive: out of the draws until an admin marks them active again (playing rated games does not
// bring them back), and their unplayed games in a running cycle go to the opponents. Returns the forfeited fixtures, or null
// when nothing changed.
function markInactive(doc, name, by, now, isLive = () => false) {
  if (doc.inact[name] && doc.inact[name].why === 'admin') return null;
  doc.inact[name] = { at: now, why: 'admin', by };
  doc.log = [{ act: 'inactive', by, at: now, name }, ...doc.log].slice(0, LOG);
  return forfeit(doc, name, 'inactive', now, isLive, true);
}
// an admin marks a player active again: back in from the next draw (any kind of inactive mark)
function markActive(doc, name, by, now) {
  if (!doc.inact[name]) return false;
  delete doc.inact[name];
  doc.log = [{ act: 'active', by, at: now, name }, ...doc.log].slice(0, LOG);
  return true;
}
// an unban: the player can be drawn again (games already forfeited stay forfeited)
const unforfeit = (doc, name) => { if (!doc.gone[name]) return false; delete doc.gone[name]; return true; };
// rated games since a time, from a list of game times
const since = (times, at) => times.filter((t) => t > at).length;
// who is in the next draws. players: [{ name, last, games: [times of rated games] }] (last: latest rated game, if known) (every rated, unbanned player). Marks players
// with no rated game for IDLE inactive, brings back inactive players with BACK games since, and sets doc.entered.
// Returns { idle: [names newly inactive], back: [names back in] }.
function sync(doc, players, now) {
  const idle = [], back = [], act = [];
  for (const p of players) {
    if (doc.gone[p.name]) continue;
    const last = Math.max(p.last || 0, ...p.games), i = doc.inact[p.name];
    if (i) {
      if (i.why !== 'admin' && since(p.games, i.at) >= BACK) { delete doc.inact[p.name]; back.push(p.name); act.push(p.name); }
      continue;
    }
    if (now - last > IDLE) { doc.inact[p.name] = { at: now, why: 'idle' }; idle.push(p.name); continue; }
    act.push(p.name);
  }
  act.sort();
  doc.entered = act;
  for (const n of Object.keys(doc.eat)) if (!act.includes(n)) delete doc.eat[n];
  return { idle, back };
}
// what an inactive player sees: why, and how many rated games they have played towards coming back
const inactView = (doc, name, games) => { const i = doc.inact[name]; return i ? { why: i.why, at: i.at, need: i.why === 'admin' ? 0 : BACK, done: i.why === 'admin' ? 0 : Math.min(BACK, since(games || [], i.at)) } : null; };

// ---------- ranking ----------
const PTS = { win: 1, fwin: 1, draw: 0.5 };
// seeds: from the draw; cycles drawn before seeding existed are seeded from the ratings on their fixtures
function seeds(c) {
  if (c.seed) return c.seed;
  const out = {}; for (const x of legacy(c)) x.ents.forEach((e, i) => { out[e.name] = i + 1; }); return out;   // seed inside the group
}
// the standings of one group, best first: [{ name, rank, seed, pts, w, d, l, played, left }] (left = games not decided yet)
function standings(c, g = 1) {
  const sd = seeds(c), rows = new Map();
  for (const name of c.players) if (groupOf(c, name) === g) rows.set(name, { name, seed: sd[name] || 0, pts: 0, w: 0, d: 0, l: 0, played: 0, left: 0 });
  for (const f of c.fx) for (const name of [f.a, f.b]) {
    const r = rows.get(name); if (!r) continue;
    const res = resultFor(f, name);
    if (!res) { r.left++; continue; }
    r.pts += PTS[res] || 0;
    if (res === 'win' || res === 'fwin') r.w++; else if (res === 'draw') r.d++; else if (res === 'loss' || res === 'noshow' || res === 'forfeit') r.l++;
    if (res === 'win' || res === 'loss' || res === 'draw') r.played++;
  }
  const list = [...rows.values()].filter((r) => c.fx.some((f) => f.a === r.name || f.b === r.name))
    .sort((x, y) => y.pts - x.pts || y.w - x.w || x.l - y.l || (x.seed || 1e9) - (y.seed || 1e9));
  list.forEach((r, i) => { const p = list[i - 1]; r.rank = p && p.pts === r.pts && p.w === r.w && p.l === r.l ? p.rank : i + 1; });   // level players share a place
  return list;
}
// a closed cycle with every game decided: keep its final standings and add it to the all-time table (once)
function finalize(doc, c) {
  if (!c || !c.closedAt || c.final || c.fx.some((f) => !f.res)) return false;
  c.final = groupsOf(c).flatMap((x) => standings(c, x.g).map((r) => ({ name: r.name, g: x.g, rank: r.rank, seed: r.seed, pts: r.pts, w: r.w, d: r.d, l: r.l })));
  doc.all = doc.all || {};
  for (const r of c.final) {
    const a = doc.all[r.name] = doc.all[r.name] || { cycles: 0, pts: 0, w: 0, d: 0, l: 0, gold: 0, silver: 0, bronze: 0, best: 0 };
    a.cycles++; a.pts += r.pts; a.w += r.w; a.d += r.d; a.l += r.l;
    if (r.pts > 0 && r.rank <= 3) a[['gold', 'silver', 'bronze'][r.rank - 1]]++;   // a medal needs at least half a point
    if (!a.best || r.rank < a.best) a.best = r.rank;
    if (!a.top || r.g < a.top) a.top = r.g;                                       // the best group (cycle seed) ever played in
  }
  return true;
}
// the all-time table, best first: medals (gold, then silver, then bronze), then points, then cycles played
function allTime(doc) {
  const list = Object.entries(doc.all || {}).map(([name, a]) => ({ name, ...a }))
    .sort((x, y) => y.gold - x.gold || y.silver - x.silver || y.bronze - x.bronze || y.pts - x.pts || x.cycles - y.cycles || (x.name < y.name ? -1 : 1));
  list.forEach((r, i) => { r.rank = i + 1; });
  return list;
}
function resultFor(f, name) {
  if (!f.res) return null;
  if (f.res === 'unplayed' && f.why === 'gone') return f.ns.includes(name) ? 'forfeit' : 'fwin';
  if (f.res === 'unplayed') return f.why === 'sched' ? 'sched' : f.ns && f.ns.includes(name) ? 'noshow' : f.ns && f.ns.length ? 'fwin' : 'unplayed';
  return f.res === 'draw' ? 'draw' : f.res === (f.w === name ? 'w' : 'b') ? 'win' : 'loss';
}
const record30 = (doc, name, now) => {
  const r = doc.rel[name];
  const warned = !!(r && r.ns.some((t) => now - t < GRACE));
  // nextDrop: what the next missed game costs (0 = a warning only)
  const nextDrop = warned && doc.set.penalty ? Math.min(PEN_MAX, PEN * (((r && r.esc) || 0) + 1)) : 0;
  return r ? { played: r.played, owed: r.owed, strikes: r.st, graceUsed: warned, nextDrop, sitUntil: r.sit > doc.n ? r.sit : 0 } : { played: 0, owed: 0, strikes: 0, graceUsed: false, nextDrop: 0, sitUntil: 0 };
};
// every group of a draw: its seed, size, average rating and who leads it
function groupInfo(c) { return groupsOf(c).map((x) => { const top = standings(c, x.g)[0]; return { g: x.g, size: x.size, avg: x.avg, lead: top && top.pts > 0 ? { name: top.name, pts: top.pts } : null }; }); }
// what one player sees
function view(doc, name, now) {
  const c = doc.cur, mine = (cy) => (cy ? cy.fx.filter((f) => f.a === name || f.b === name).map((f) => {
    const me = f.a === name ? 'a' : 'b', opp = me === 'a' ? f.b : f.a;
    return { id: f.id, opp, oppElo: me === 'a' ? f.rb : f.ra, color: f.w === name ? 'w' : 'b', room: f.room, res: resultFor(f, name),
      ready: ((f.ready || {})[name] || []).length, iReady: wasReady(f, name), oppReady: wasReady(f, opp), oppPresses: ((f.ready || {})[opp] || []).length, oppHours: doc.pref[opp] || null,
      prop: f.prop || null, rep: f.rep && f.rep.by === name ? f.rep : null, aborts: (f.aborts || {})[name] || 0, gone: f.why === 'gone', oppSeed: seeds(cy)[opp] || 0 };
  }) : []);
  // a table cut to the top 30, plus your own row if you are further down
  const cut = (list) => { const top = list.slice(0, 30), me = list.find((r) => r.name === name); return me && !top.includes(me) ? [...top, me] : top; };
  const lastDone = doc.hist.find((h) => h.final) || null;
  const last = doc.hist[0], tc = c ? c.tc : doc.set.tc;
  return {
    paused: !!doc.paused, entered: doc.entered.includes(name), entrants: doc.entered.length, min: MIN, games: GAMES, tc, nextTc: doc.set.tc,
    pref: doc.pref[name] || null, rel: record30(doc, name, now), inactive: inactView(doc, name, []), idleDays: IDLE / DAY,
    eligible: eligible(doc, now).includes(name), penalty: !!doc.set.penalty,
    cur: c ? { n: c.n, openAt: c.openAt, endAt: c.endAt, left: left(doc, c.endAt, now), inIt: c.players.includes(name), fx: mine(c), count: c.fx.length,
      played: c.fx.filter((f) => f.res && f.res !== 'unplayed').length } : null,
    next: doc.next == null ? null : Math.max(doc.next, now), nextLeft: doc.next == null ? null : left(doc, doc.next, now),
    last: last && last.players.includes(name) ? { n: last.n, fx: mine(last) } : null,
    seed: c && c.players.includes(name) ? { g: groupOf(c, name), of: groupsOf(c).length, me: seeds(c)[name] || 0, size: (groupsOf(c).find((x) => x.g === groupOf(c, name)) || {}).size || 0 } : null,
    ranks: {
      cur: c ? (() => { const g = groupOf(c, name) || 1, rows = standings(c, g); return { n: c.n, g, of: groupsOf(c).length, rows: cut(rows), size: rows.length, groups: groupInfo(c) }; })() : null,
      last: lastDone ? (() => { const g = (lastDone.final.find((r) => r.name === name) || {}).g || 1, rows = lastDone.final.filter((r) => (r.g || 1) === g); return { n: lastDone.n, g, of: groupsOf(lastDone).length, rows: cut(rows), size: rows.length }; })() : null,
      all: { rows: cut(allTime(doc)), size: Object.keys(doc.all || {}).length },
    },
  };
}
module.exports = { IDLE, BACK, forfeit, unforfeit, markInactive, markActive, sync, inactView, PERIOD, GAMES, MIN, BANDS, TC, TCS, GRACE, PEN, PEN_MAX, SIT, CUTOFF, pairKey, empty, norm, pair, eligible, due, enter, open,
  ready, wasReady, close, record, findFx, reminders, timeReminders, owing, seeds, standings, finalize, allTime, split, groupOf, groupsOf, GROUP, setPref, propose, report, pause, resume, settings, resultFor, record30, view, overlap };
