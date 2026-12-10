// Server records (pure rules; lib/app.js stores the document and announces). Every value comes from the server's own
// game data: the archived game (moves the server validated, result, rating change), the win streaks rebuilt from the
// archive, and the move stats Stockfish produced for the game (checked twice, by two different browsers, before a
// record from them counts). No route accepts a value from a player.
//
// Document "records": { v, season: { id, no, start, end }, cfg: { len }, all: { cat: entry }, sea: { cat: entry },
//   hist: { all: { cat: [entry] }, sea: { cat: [entry] } }, past: [{ no, start, end, recs }], seen: [key] }
// entry: { name, val, at, game, cat2 (time control for ratings), prev: { name, val, at, held } | null }
const CATS = {
  brilliant: { label: 'Most brilliant moves in a game', short: 'Brilliant moves', unit: (v) => `${v} brilliant move${v === 1 ? '' : 's'}`, hi: true, min: 1, fx: 'gold' },
  accuracy: { label: 'Highest accuracy in a game', short: 'Accuracy', unit: (v) => `${v.toFixed(1)}% accuracy`, hi: true, min: 50, fx: 'gold' },
  blunders: { label: 'Most blunders in a game', short: 'Blunders', unit: (v) => `${v} blunder${v === 1 ? '' : 's'}`, hi: true, min: 3, fx: 'blunder' },
  mate: { label: 'Fastest checkmate', short: 'Fastest mate', unit: (v) => `mate in ${v} move${v === 1 ? '' : 's'}`, hi: false, max: 40, fx: 'gold' },
  streak: { label: 'Longest win streak', short: 'Win streak', unit: (v) => `${v} wins in a row`, hi: true, min: 3, fx: 'fire' },
  rating: { label: 'Highest rating', short: 'Rating', unit: (v) => `${v} rating`, hi: true, min: 1, fx: 'gold' },
  upset: { label: 'Biggest upset', short: 'Upset', unit: (v) => `beat a player ${v} points higher`, hi: true, min: 100, fx: 'gold' },
  // game records: held by both players together (entry.vs is the other one)
  longest: { label: 'Longest game', short: 'Longest game', unit: (v) => `${v} moves`, hi: true, min: 40, fx: 'gold', game: true },
  competitive: { label: 'Most competitive game', short: 'Most competitive', unit: (v) => `the lead changed hands ${v} times`, hi: true, min: 3, fx: 'fire', game: true },
  marathon: { label: 'Longest game by time', short: 'Marathon', unit: (v) => `${v} minutes on the clock`, hi: true, min: 10, fx: 'gold', game: true },
  closecall: { label: 'Closest call', short: 'Closest call', unit: (v) => `won with ${(v / 1000).toFixed(1)} s left`, hi: false, max: 10000, fx: 'gold' },
  checks: { label: 'Most checks in a game', short: 'Checks', unit: (v) => `${v} checks`, hi: true, min: 8, fx: 'gold' },
};
const Chess = require('../public/chess.js');
const VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
// Replays a game: how many checks each side gave, and how often the material lead changed hands. A lead only counts
// once it lasts two plies, so the middle of an exchange (take, take back) is not a lead change.
function facts(hist) {
  let st = Chess.initial();
  const checks = { w: 0, b: 0 }, sign = [];
  for (const h of hist || []) {
    const m = Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || null) === (h.promo || null));
    if (!m) break;
    const mover = st.turn;
    st = Chess.apply(st, m);
    if (Chess.status(st).check) checks[mover]++;
    let d = 0; for (const pc of st.board) if (pc) d += (pc[0] === 'w' ? 1 : -1) * VAL[pc[1]];
    sign.push(Math.sign(d));
  }
  let lead = 0, changes = 0;
  for (let i = 0; i + 1 < sign.length; i++) {
    if (!sign[i] || sign[i] !== sign[i + 1]) continue;
    if (lead && sign[i] !== lead) changes++;
    lead = sign[i];
  }
  return { checks, changes };
}
const ORDER = Object.keys(CATS);
const ACC_MIN_MOVES = 20;              // accuracy only counts for a side that made at least this many moves
const HIST_MAX = 20, PAST_MAX = 24, SEEN_MAX = 600;
const DAY = 86400e3;

// seasons: 'month' (calendar months, UTC) or a number of days counted from the first season's start
function seasonAt(len, now, first) {
  if (len === 'month' || !len) {
    const d = new Date(now), start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    return { id: 'm' + new Date(start).toISOString().slice(0, 7), start, end };
  }
  const days = Math.max(1, Math.round(+len)), base = first || now, k = Math.floor((now - base) / (days * DAY));
  const start = base + k * days * DAY;
  return { id: `d${days}-${start}`, start, end: start + days * DAY };
}
const fresh = (now, len = 'month') => { const s = seasonAt(len, now); return { v: 0, cfg: { len }, season: { ...s, no: 1 }, all: {}, sea: {}, hist: { all: {}, sea: {} }, past: [], seen: [] }; };
function norm(doc, now) {
  const d = doc ? JSON.parse(JSON.stringify(doc)) : fresh(now);
  for (const [k, v] of [['cfg', { len: 'month' }], ['all', {}], ['sea', {}], ['hist', { all: {}, sea: {} }], ['past', []], ['seen', []]]) if (!d[k]) d[k] = v;
  if (!d.season) d.season = { ...seasonAt(d.cfg.len, now), no: 1 };
  return d;
}
// start a new season when the current one has ended (its records are kept in "past"); true when it changed
function roll(d, now) {
  if (now < d.season.end) return false;
  if (Object.keys(d.sea).length) d.past = [{ no: d.season.no, start: d.season.start, end: d.season.end, recs: d.sea }, ...d.past].slice(0, PAST_MAX);
  const s = seasonAt(d.cfg.len, now, d.cfg.len === 'month' ? null : d.season.end);          // the next season starts where the last one ended
  d.season = { ...s, no: (d.season.no || 1) + 1 }; d.sea = {}; d.hist.sea = {};
  return true;
}
// change the season length; the running season ends now and a new one starts
function setLen(d, len, now) {
  if (!(len === 'month' || (Number.isInteger(+len) && +len >= 1 && +len <= 365))) return false;
  d.cfg.len = len === 'month' ? 'month' : +len; d.season.end = now; roll(d, now);
  return true;
}
const beats = (cat, val, cur) => {
  const c = CATS[cat];
  if (c.hi ? val < c.min : val > c.max) return false;
  if (!cur) return true;
  return c.hi ? val > cur.val : val < cur.val;
};
// who held it before: a holder who betters their own record (a streak that keeps going) keeps the earlier holder as 'previous'
// held: how long the old record stood, only when the new one came later. Games are often counted long after they're played
// (a backlog), so an older game can beat a newer record: then there's no 'stood for' (null).
const heldFor = (from, to) => (to - from >= 60e3 ? to - from : null);
const prevOf = (cur, name, at) => !cur ? null : cur.name.toLowerCase() === String(name).toLowerCase() ? cur.prev || null : { name: cur.name, ...(cur.vs ? { vs: cur.vs } : {}), val: cur.val, at: cur.at, game: cur.game || null, held: heldFor(cur.at, at) };
// set a record to what the server's own data says (top: { name, val, at, game } or null), quietly; true when it changed.
// Used for the win streak, which is checked against every player's rebuilt streak so a missed or wrong value is corrected.
function fixTop(d, scope, cat, top, now) {
  const tab = scope === 'all' ? d.all : d.sea, cur = tab[cat];
  if (!top || !beats(cat, top.val, null)) { if (!cur) return false; delete tab[cat]; return true; }
  if (cur && cur.name.toLowerCase() === top.name.toLowerCase() && cur.val === top.val) return false;
  const at = top.at || now, keep = cur && cur.name.toLowerCase() !== top.name.toLowerCase() && beats(cat, top.val, cur);   // a real break keeps who held it
  tab[cat] = { name: top.name, val: top.val, at, game: top.game || null, prev: keep ? prevOf(cur, top.name, at) : cur && cur.name.toLowerCase() === top.name.toLowerCase() ? cur.prev || null : null };
  return true;
}
// a candidate { cat, name, val, game, at, key, cat2 } against both tables; returns what it broke: [{ scope, entry }]
function offer(d, cand, now) {
  if (!CATS[cand.cat] || !Number.isFinite(cand.val) || !cand.name) return [];
  const key = `${cand.cat}|${cand.key || cand.game || ''}|${cand.name.toLowerCase()}`;
  if (d.seen.includes(key)) return [];                                       // this game (or streak) was already offered
  d.seen = [key, ...d.seen].slice(0, SEEN_MAX);
  const out = [];
  for (const [scope, tab] of [['all', d.all], ['sea', d.sea]]) {
    const cur = tab[cand.cat];
    if (!beats(cand.cat, cand.val, cur)) continue;
    const at = cand.at || now;
    const entry = { name: cand.name, ...(cand.vs ? { vs: cand.vs } : {}), val: cand.val, at, game: cand.game || null, ...(cand.cat2 ? { cat2: cand.cat2 } : {}), prev: prevOf(cur, cand.name, at) };
    tab[cand.cat] = entry;
    const h = d.hist[scope]; h[cand.cat] = [entry, ...(h[cand.cat] || [])].slice(0, HIST_MAX);
    out.push({ scope, entry });
  }
  return out;
}
// the candidates in one finished game's move stats ({ w: {...}, b: {...} } from Dmg.moveStats)
function fromStats(g, ms) {
  const out = [];
  for (const c of ['w', 'b']) {
    const s = ms[c], name = g.players[c].name; if (!s) continue;
    if (s.brilliant) out.push({ cat: 'brilliant', name, val: s.brilliant });
    if (s.blunder) out.push({ cat: 'blunders', name, val: s.blunder });
    if (s.n >= ACC_MIN_MOVES) out.push({ cat: 'accuracy', name, val: Math.round((10 * s.accSum) / s.n) / 10 });
  }
  return out.map((x) => ({ ...x, game: g.id, at: g.endedAt || g.saved }));
}
// the candidates from the game record itself (mate speed, upset, rating) and the winner's streak
function fromGame(g, streaks) {
  const out = [], at = g.endedAt || g.saved, win = g.result === 'w' || g.result === 'b' ? g.result : null;
  if (win && g.reason === 'checkmate') out.push({ cat: 'mate', name: g.players[win].name, val: Math.ceil((g.hist || []).length / 2) });
  if (g.rated && g.ratings) {
    if (win) { const lose = win === 'w' ? 'b' : 'w', gap = g.ratings[lose].before - g.ratings[win].before; if (gap > 0 && !g.ratings[lose].prov) out.push({ cat: 'upset', name: g.players[win].name, val: gap }); }
    for (const c of ['w', 'b']) if (!g.ratings[c].prov) out.push({ cat: 'rating', name: g.players[c].name, val: g.ratings[c].after, cat2: g.cat, key: `${g.id}` });
  }
  // the streak as the records count it: private-room games left out (s.rec), else the plain streak
  const s = win && streaks && streaks[win], r = s && (s.rec || s);
  if (r && r.last === g.id && r.cur >= 3) out.push({ cat: 'streak', name: g.players[win].name, val: r.cur });
  out.push(...gameCands(g));
  return out.map((x) => ({ ...x, game: g.id, at }));
}
// the longest / most competitive / marathon / closest call / most checks candidates of one finished game
function gameCands(g) {
  const out = [], hist = g.hist || [], W = g.players.w.name, B = g.players.b.name, win = g.result === 'w' || g.result === 'b' ? g.result : null;
  const moves = Math.ceil(hist.length / 2), f = facts(hist);
  out.push({ cat: 'longest', name: W, vs: B, val: moves });
  if (f.changes) out.push({ cat: 'competitive', name: W, vs: B, val: f.changes });
  if (g.tc && g.dur > 0) out.push({ cat: 'marathon', name: W, vs: B, val: Math.round(g.dur / 60e3) });
  for (const c of ['w', 'b']) if (f.checks[c]) out.push({ cat: 'checks', name: g.players[c].name, val: f.checks[c] });
  if (win && g.tc && Array.isArray(g.ck) && g.ck.length === hist.length && hist.length >= 20) {   // the winner's clock after their last move
    let left = null; for (let i = g.ck.length - 1; i >= 0; i--) if ((i % 2 ? 'b' : 'w') === win) { left = g.ck[i]; break; }
    if (left != null && left > 0) out.push({ cat: 'closecall', name: g.players[win].name, val: left });
  }
  return out;
}
// whether any candidate would set a record (used to decide on the second Stockfish check)
const wouldBreak = (d, cands) => cands.some((x) => beats(x.cat, x.val, d.all[x.cat]) || beats(x.cat, x.val, d.sea[x.cat]));
// two independent move-stats readings of one game: the lower of the two counts (blunders and brilliant moves and accuracy alike)
function agree(a, b) {
  const m = new Map(b.map((x) => [`${x.cat}|${x.name}`, x]));
  return a.map((x) => { const y = m.get(`${x.cat}|${x.name}`); return y ? { ...x, val: Math.min(x.val, y.val) } : null; }).filter(Boolean);
}
// the announcement text
function copy(cat, entry, scope) {
  const c = CATS[cat], u = c.unit(entry.val), p = entry.prev;
  const head = scope === 'all' ? 'NEW SERVER RECORD' : 'NEW SEASON RECORD';
  const fun = cat === 'blunders' ? ` ${['The board has seen things.', 'Someone check on them.', 'Historic. For the wrong reasons.', 'A masterclass in what not to do.'][entry.val % 4]}` : '';
  const nm = (e) => (e.vs ? `${e.name} vs ${e.vs}` : e.name);
  return { head, title: c.label, text: `${nm(entry)}: ${u}.${p ? ` Previous: ${nm(p)}, ${c.unit(p.val)}.` : ' The first holder.'}${fun}` };
}
// records saved before prevOf named the holder as their own 'previous' (a streak extended a minute later): show the
// last different holder from the history instead
function cleanPrev(e, h) {
  if (e && e.prev && e.prev.name.toLowerCase() !== e.name.toLowerCase()) return e.prev.held != null && e.prev.held < 60e3 ? { ...e, prev: { ...e.prev, held: null } } : e;
  if (!e || !e.prev) return e;
  const l = h || [], i = l.findIndex((x) => x.name.toLowerCase() !== e.name.toLowerCase() && x.at <= e.at), o = l[i];
  const brokeAt = i > 0 ? l[i - 1].at : e.at;                          // it stood until this holder first beat it
  return { ...e, prev: o ? { name: o.name, val: o.val, at: o.at, game: o.game || null, held: heldFor(o.at, brokeAt) } : null };
}
function view(d, now) {
  const tab = (t, sc) => ORDER.map((k) => ({ cat: k, label: CATS[k].label, short: CATS[k].short, fx: CATS[k].fx, hi: CATS[k].hi, rec: cleanPrev(t[k], (d.hist[sc] || {})[k]) || null }));
  return { season: { no: d.season.no, start: d.season.start, end: d.season.end, len: d.cfg.len, left: Math.max(0, d.season.end - now) }, all: tab(d.all, 'all'), sea: tab(d.sea, 'sea'), hist: d.hist, past: d.past.slice(0, 6).map((p) => ({ no: p.no, start: p.start, end: p.end, recs: ORDER.filter((k) => p.recs[k]).map((k) => ({ cat: k, label: CATS[k].label, ...p.recs[k] })) })) };
}
module.exports = { facts, gameCands, CATS, ORDER, ACC_MIN_MOVES, seasonAt, fresh, norm, roll, setLen, beats, offer, fixTop, fromStats, fromGame, wouldBreak, agree, copy, view };
