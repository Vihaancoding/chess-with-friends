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
};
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
    const entry = { name: cand.name, val: cand.val, at, game: cand.game || null, ...(cand.cat2 ? { cat2: cand.cat2 } : {}), prev: cur ? { name: cur.name, val: cur.val, at: cur.at, game: cur.game || null, held: Math.max(0, at - cur.at) } : null };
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
  if (win && streaks && streaks[win] && streaks[win].last === g.id && streaks[win].cur >= 3) out.push({ cat: 'streak', name: g.players[win].name, val: streaks[win].cur });
  return out.map((x) => ({ ...x, game: g.id, at }));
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
  return { head, title: c.label, text: `${entry.name}: ${u}.${p ? ` Previous: ${p.name}, ${c.unit(p.val)}.` : ' The first holder.'}${fun}` };
}
function view(d, now) {
  const tab = (t) => ORDER.map((k) => ({ cat: k, label: CATS[k].label, short: CATS[k].short, fx: CATS[k].fx, hi: CATS[k].hi, rec: t[k] || null }));
  return { season: { no: d.season.no, start: d.season.start, end: d.season.end, len: d.cfg.len, left: Math.max(0, d.season.end - now) }, all: tab(d.all), sea: tab(d.sea), hist: d.hist, past: d.past.slice(0, 6).map((p) => ({ no: p.no, start: p.start, end: p.end, recs: ORDER.filter((k) => p.recs[k]).map((k) => ({ cat: k, label: CATS[k].label, ...p.recs[k] })) })) };
}
module.exports = { CATS, ORDER, ACC_MIN_MOVES, seasonAt, fresh, norm, roll, setLen, beats, offer, fromStats, fromGame, wouldBreak, agree, copy, view };
