// Anonymous matchmaking (pure rules; lib/app.js keeps the queue document, creates the rooms and hides identities).
// Queue document "mmq": { v, list: [{ name, tc, tcs, rs, ps, any, r, prov, at, hb }], made: { lname: { code, at, tc, w, b } }, recent: [{ k, at }] }
//  - one entry per player; an entry needs a heartbeat (the searching page polls) and is dropped when it goes quiet
//  - a player may search several time controls at once (tcs, in their order of preference; rs / ps = their rating and
//    provisional flag in each); tc / r / prov are the first one's (entries from before that have only those)
//  - pairing: a time control both searched, rating gap within a window that widens the longer both have waited (the narrower
//    of the two windows applies, so neither player is matched further away than they have agreed to by waiting; "any" = the
//    player accepts any rating gap, which only counts when both chose it); the longest-waiting player is placed first, with the
//    closest rating, at the first of their time controls that works; two players who just met are not paired again straight away
//  - the time control is picked after the pairing (made[..].pick): the time controls both searched (usually all of them) are
//    offered to both for PICK_MS; the same pick = that one, different picks = a coin flip between them, no pick = the other's
//    pick, or DEFAULT_TC. With only one possible time control there is nothing to pick.
//  - the ratings stay here: the routes never return them
const TCS = [{ base: 60, inc: 0 }, { base: 180, inc: 0 }, { base: 180, inc: 2 }, { base: 300, inc: 0 }, { base: 600, inc: 0 }, { base: 900, inc: 10 }];
const tcKey = (tc) => `${tc.base}+${tc.inc}`;
const STALE = 20e3, MAX_WAIT = 15 * 60e3, START = 100, STEP = 50, EVERY = 10e3, CAP = 400, PROV_EXTRA = 100, MADE_TTL = 10 * 60e3, RECENT_MS = 10 * 60e3;
const PICK_MS = 15e3, DEFAULT_TC = { base: 300, inc: 0 };
const empty = () => ({ v: 0, list: [], made: {}, recent: [] });
const norm = (q) => { const d = q ? JSON.parse(JSON.stringify(q)) : empty(); d.list = d.list || []; d.made = d.made || {}; d.recent = d.recent || []; return d; };
const validTc = (tc) => !!tc && TCS.some((t) => t.base === +tc.base && t.inc === +tc.inc);
const windowOf = (e, now, prov = e.prov) => (e.any ? Infinity : Math.min(CAP, START + STEP * Math.floor(Math.max(0, now - e.at) / EVERY)) + (prov ? PROV_EXTRA : 0));
const tcsOf = (e) => (e.tcs && e.tcs.length ? e.tcs : [e.tc]);
const rOf = (e, k) => (e.rs && e.rs[k] != null ? e.rs[k] : e.r);
const provOf = (e, k) => (e.ps && k in e.ps ? !!e.ps[k] : !!e.prov);
const shares = (a, b) => { const ks = new Set(tcsOf(b).map(tcKey)); return tcsOf(a).some((t) => ks.has(tcKey(t))); };
const pk = (a, b) => [a.toLowerCase(), b.toLowerCase()].sort().join('|');
// drop quiet or expired entries and old results; returns the names dropped from the queue
function prune(q, now) {
  const gone = q.list.filter((e) => now - e.hb > STALE || now - e.at > MAX_WAIT).map((e) => e.name);
  q.list = q.list.filter((e) => !gone.includes(e.name));
  for (const [k, m] of Object.entries(q.made)) if (now - m.at > MADE_TTL) delete q.made[k];
  q.recent = q.recent.filter((x) => now - x.at < RECENT_MS);
  return gone;
}
const find = (q, name) => q.list.find((e) => e.name.toLowerCase() === name.toLowerCase()) || null;
// join: false when this player is already searching (one queue at a time). e: { name, tc, r, prov } for one time control, or
// { name, tcs: [{ tc, r, prov }], any } for several
function join(q, e, now) {
  if (find(q, e.name)) return false;
  delete q.made[e.name.toLowerCase()];
  const opts = e.tcs && e.tcs.length ? e.tcs : [{ tc: e.tc, r: e.r, prov: e.prov }];
  const tcs = opts.map((o) => ({ base: +o.tc.base, inc: +o.tc.inc })), rs = {}, ps = {};
  opts.forEach((o, i) => { rs[tcKey(tcs[i])] = Math.round(o.r || 0); ps[tcKey(tcs[i])] = !!o.prov; });
  q.list.push({ name: e.name, tc: tcs[0], tcs, rs, ps, ...(e.any ? { any: true } : {}), r: rs[tcKey(tcs[0])], prov: ps[tcKey(tcs[0])], at: now, hb: now });
  return true;
}
const beat = (q, name, now) => { const e = find(q, name); if (e) e.hb = now; return !!e; };
const cancel = (q, name) => { const n = q.list.length; q.list = q.list.filter((e) => e.name.toLowerCase() !== name.toLowerCase()); return q.list.length < n; };
// the time control a and b can play now (a's order of preference) with its rating gap, or null
function fit(a, b, now) {
  const bk = new Set(tcsOf(b).map(tcKey));
  for (const tc of tcsOf(a)) {
    const k = tcKey(tc); if (!bk.has(k)) continue;
    const gap = Math.abs(rOf(a, k) - rOf(b, k));
    if (gap <= Math.min(windowOf(a, now, provOf(a, k)), windowOf(b, now, provOf(b, k)))) return { tc, gap };
  }
  return null;
}
// every pairing possible now: [{ a, b, tc }] (queue entries and the time control they play), removed from the queue
function match(q, now) {
  const out = [], used = new Set(), recent = new Set(q.recent.map((x) => x.k));
  const order = q.list.slice().sort((x, y) => x.at - y.at || (x.name < y.name ? -1 : 1));
  for (const a of order) {
    if (used.has(a.name)) continue;
    const cands = order.filter((b) => b !== a && !used.has(b.name) && b.name.toLowerCase() !== a.name.toLowerCase() && !recent.has(pk(a.name, b.name)))
      .map((b) => ({ b, f: fit(a, b, now) })).filter((x) => x.f);
    if (!cands.length) continue;
    const { b, f } = cands.sort((x, y) => x.f.gap - y.f.gap || x.b.at - y.b.at)[0];
    const bk = new Set(tcsOf(b).map(tcKey)), opts = tcsOf(a).filter((t) => bk.has(tcKey(t)));
    used.add(a.name); used.add(b.name); out.push({ a, b, tc: f.tc, opts });
    q.recent.push({ k: pk(a.name, b.name), at: now });
  }
  q.list = q.list.filter((e) => !used.has(e.name));
  return out;
}
// what the searching player is told: never a rating or a name
function state(q, name, now) {
  const m = q.made[name.toLowerCase()];
  if (m && !m.tc) return { state: 'picking', opts: m.opts, mine: (m.pick || {})[name.toLowerCase()] || null, left: Math.max(0, m.until - now) };
  if (m) return { state: 'matched', code: m.code };
  const e = find(q, name);
  if (!e) return { state: 'idle' };
  return { state: 'searching', tc: e.tc, tcs: tcsOf(e), any: !!e.any, waited: now - e.at, widening: !e.any && windowOf(e, now) < CAP + (e.prov ? PROV_EXTRA : 0), searching: q.list.filter((x) => shares(x, e)).length };
}
// the waiting room: how many are searching at each time control (counts only, never who)
function waiting(q) { const out = {}; for (const t of TCS) out[tcKey(t)] = 0; for (const e of q.list) for (const t of tcsOf(e)) if (out[tcKey(t)] != null) out[tcKey(t)]++; return out; }
// the time control of a pairing in its pick phase, once it can be decided (both picked, or the time is up); rnd() -> [0, 1)
function decide(m, now, rnd) {
  if (m.tc) return m.tc;
  const picks = Object.values(m.pick || {}), got = picks.filter(Boolean);
  if (got.length < 2 && now < m.until) return null;
  const valid = got.map((k) => m.opts.find((t) => tcKey(t) === k)).filter(Boolean);
  m.tc = valid.length === 2 && tcKey(valid[0]) !== tcKey(valid[1]) ? valid[rnd() < 0.5 ? 0 : 1] : valid[0] || m.opts.find((t) => tcKey(t) === tcKey(DEFAULT_TC)) || m.opts[0];
  m.how = valid.length === 2 ? (tcKey(valid[0]) === tcKey(valid[1]) ? 'same' : 'flip') : valid.length ? 'one' : 'none';
  return m.tc;
}
module.exports = { decide, PICK_MS, DEFAULT_TC, tcsOf, waiting, TCS, tcKey, STALE, MAX_WAIT, START, STEP, EVERY, CAP, empty, norm, validTc, windowOf, prune, find, join, beat, cancel, match, state };
