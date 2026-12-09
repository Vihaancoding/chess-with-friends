// Anonymous matchmaking (pure rules; lib/app.js keeps the queue document, creates the rooms and hides identities).
// Queue document "mmq": { v, list: [{ name, tc, r, prov, at, hb }], made: { lname: { code, at, tc, w, b } }, recent: [{ k, at }] }
//  - one entry per player; an entry needs a heartbeat (the searching page polls) and is dropped when it goes quiet
//  - pairing: same time control, rating gap within a window that widens the longer both have waited (the narrower of the two
//    windows applies, so neither player is matched further away than they have agreed to by waiting); the longest-waiting
//    player is placed first, with the closest rating; two players who just met are not paired again straight away
//  - the ratings stay here: the routes never return them
const TCS = [{ base: 60, inc: 0 }, { base: 180, inc: 0 }, { base: 180, inc: 2 }, { base: 300, inc: 0 }, { base: 600, inc: 0 }, { base: 900, inc: 10 }];
const tcKey = (tc) => `${tc.base}+${tc.inc}`;
const STALE = 20e3, MAX_WAIT = 15 * 60e3, START = 100, STEP = 50, EVERY = 10e3, CAP = 400, PROV_EXTRA = 100, MADE_TTL = 10 * 60e3, RECENT_MS = 10 * 60e3;
const empty = () => ({ v: 0, list: [], made: {}, recent: [] });
const norm = (q) => { const d = q ? JSON.parse(JSON.stringify(q)) : empty(); d.list = d.list || []; d.made = d.made || {}; d.recent = d.recent || []; return d; };
const validTc = (tc) => !!tc && TCS.some((t) => t.base === +tc.base && t.inc === +tc.inc);
const windowOf = (e, now) => Math.min(CAP, START + STEP * Math.floor(Math.max(0, now - e.at) / EVERY)) + (e.prov ? PROV_EXTRA : 0);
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
// join: false when this player is already searching (one queue at a time)
function join(q, e, now) {
  if (find(q, e.name)) return false;
  delete q.made[e.name.toLowerCase()];
  q.list.push({ name: e.name, tc: { base: +e.tc.base, inc: +e.tc.inc }, r: Math.round(e.r || 0), prov: !!e.prov, at: now, hb: now });
  return true;
}
const beat = (q, name, now) => { const e = find(q, name); if (e) e.hb = now; return !!e; };
const cancel = (q, name) => { const n = q.list.length; q.list = q.list.filter((e) => e.name.toLowerCase() !== name.toLowerCase()); return q.list.length < n; };
// every pairing possible now: [{ a, b }] (queue entries), removed from the queue
function match(q, now) {
  const out = [], used = new Set(), recent = new Set(q.recent.map((x) => x.k));
  const order = q.list.slice().sort((x, y) => x.at - y.at || (x.name < y.name ? -1 : 1));
  for (const a of order) {
    if (used.has(a.name)) continue;
    const cands = order.filter((b) => b !== a && !used.has(b.name) && b.name.toLowerCase() !== a.name.toLowerCase() && tcKey(b.tc) === tcKey(a.tc)
      && Math.abs(a.r - b.r) <= Math.min(windowOf(a, now), windowOf(b, now)) && !recent.has(pk(a.name, b.name)));
    if (!cands.length) continue;
    const b = cands.sort((x, y) => Math.abs(x.r - a.r) - Math.abs(y.r - a.r) || x.at - y.at)[0];
    used.add(a.name); used.add(b.name); out.push({ a, b });
    q.recent.push({ k: pk(a.name, b.name), at: now });
  }
  q.list = q.list.filter((e) => !used.has(e.name));
  return out;
}
// what the searching player is told: never a rating or a name
function state(q, name, now) {
  const m = q.made[name.toLowerCase()];
  if (m) return { state: 'matched', code: m.code };
  const e = find(q, name);
  if (!e) return { state: 'idle' };
  return { state: 'searching', tc: e.tc, waited: now - e.at, widening: windowOf(e, now) < CAP + (e.prov ? PROV_EXTRA : 0), searching: q.list.filter((x) => tcKey(x.tc) === tcKey(e.tc)).length };
}
// the waiting room: how many are searching at each time control (counts only, never who)
function waiting(q) { const out = {}; for (const t of TCS) out[tcKey(t)] = 0; for (const e of q.list) if (out[tcKey(e.tc)] != null) out[tcKey(e.tc)]++; return out; }
module.exports = { waiting, TCS, tcKey, STALE, MAX_WAIT, START, STEP, EVERY, CAP, empty, norm, validTc, windowOf, prune, find, join, beat, cancel, match, state };
