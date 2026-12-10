// Hall of Fame game records: longest game, most competitive, marathon, closest call, most checks. The rules, and the one-time fill from saved games.
// Run: node scripts/test-records-games.js (~10 s)
process.env.PORT = String(4850 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { ...(await r.json()), http: r.status }; };
const Rec = require('../lib/records.js'), Chess = require('../public/chess.js'), store = require('../lib/store.js');
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const line = (l) => l.split(' ').map((u) => ({ from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }));
// a long legal game: the same deterministic pick each time (no randomness), stopping before the game ends
function longGame(plies) {
  let st = Chess.initial(); const hist = [];
  for (let i = 0; i < plies; i++) {
    const ms = Chess.legalMoves(st).filter((m) => { const n = Chess.apply(st, m); return !Chess.status(n).over; });
    if (!ms.length) break;
    const m = ms[(i * 7 + 3) % ms.length]; hist.push({ from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}) }); st = Chess.apply(st, m);
  }
  return hist;
}

(async () => {
  // ----- the rules -----
  ok('take and take back is not a lead change', Rec.facts(line('e2e4 d7d5 e4d5 d8d5')).changes === 0, Rec.facts(line('e2e4 d7d5 e4d5 d8d5')));
  ok('winning the queen after being a pawn down is one', Rec.facts(line('e2e4 d7d5 e4d5 g8f6 d1g4 c8g4 a2a3')).changes === 1, null);
  ok('checks are counted for the side giving them', Rec.facts(line('e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7')).checks.w === 1, null);
  const hist = longGame(100), P = { w: { name: 'ann' }, b: { name: 'bob' } };
  const ck = hist.map((_, i) => (i === hist.length - 2 ? 2300 : 60000));     // white's clock after their last move: 2.3 s
  const g = { id: 'G1', players: P, result: 'w', reason: 'resignation', tc: { base: 300, inc: 0 }, dur: 23 * 60e3, hist, ck, endedAt: Date.now() };
  const c = Object.fromEntries(Rec.gameCands(g).map((x) => [x.cat + (x.cat === 'checks' ? ':' + x.name : ''), x]));
  ok('longest game: 50 moves, held by both players', c.longest && c.longest.val === 50 && c.longest.name === 'ann' && c.longest.vs === 'bob', c.longest);
  ok('marathon: 23 minutes', c.marathon && c.marathon.val === 23 && c.marathon.vs === 'bob', c.marathon);
  ok('closest call: the winner had 2.3 s left', c.closecall && c.closecall.val === 2300 && c.closecall.name === 'ann', c.closecall);
  ok('no closest call without a clock', !Rec.gameCands({ ...g, tc: null }).some((x) => x.cat === 'closecall' || x.cat === 'marathon'), null);
  ok('no closest call for a draw', !Rec.gameCands({ ...g, result: 'draw' }).some((x) => x.cat === 'closecall'), null);
  { const d = Rec.fresh(Date.now()); const ev = Rec.offer(d, { ...c.longest, game: 'G1', at: Date.now() }, Date.now());
    ok('a game record keeps both names', ev.length === 2 && d.all.longest.vs === 'bob', d.all.longest);
    ok('and the announcement names both', /ann vs bob: 50 moves/.test(Rec.copy('longest', d.all.longest, 'all').text), Rec.copy('longest', d.all.longest, 'all').text);
    ok('under 40 moves is not a record', Rec.offer(d, { cat: 'longest', name: 'x', vs: 'y', val: 39, game: 'G2' }, Date.now()).length === 0, null); }

  // ----- the fill from saved games: an old game (last year) and one from this season -----
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), C = await su('cat');
  await store.set('lb', { ann: {}, bob: {}, cat: {} });
  const yearAgo = Date.now() - 365 * 86400e3;
  const old = { ...g, id: 'OLD1', code: 'OLDAA', endedAt: yearAgo, saved: yearAgo };
  const now1 = { ...g, id: 'NEW1', code: 'NEWAA', players: { w: { name: 'cat' }, b: { name: 'bob' } }, hist: longGame(90), ck: null, dur: 12 * 60e3, endedAt: Date.now() - 60e3 };
  for (const x of [old, now1]) await store.set('game:' + x.id, x);
  await store.set('games:ann', [{ id: 'OLD1', at: yearAgo, opp: 'bob' }]);
  await store.set('games:bob', [{ id: 'OLD1', at: yearAgo, opp: 'ann' }, { id: 'NEW1', at: now1.endedAt, opp: 'cat' }]);
  await store.set('games:cat', [{ id: 'NEW1', at: now1.endedAt, opp: 'bob' }]);
  const r = await api('records_get', {}, A); await sleep(500);
  const r2 = await api('records_get', {}, A), all = Object.fromEntries(r2.all.map((x) => [x.cat, x.rec])), sea = Object.fromEntries(r2.sea.map((x) => [x.cat, x.rec]));
  ok('the old 50-move game is the all-time longest', all.longest && all.longest.val === 50 && all.longest.name === 'ann' && all.longest.vs === 'bob', all.longest);
  ok('this season\'s longest is this season\'s 45-move game', sea.longest && sea.longest.val === 45 && sea.longest.name === 'cat', sea.longest);
  ok('the old game is not in this season', !sea.marathon || sea.marathon.val === 12, sea.marathon);
  ok('all-time marathon: 23 minutes', all.marathon && all.marathon.val === 23, all.marathon);
  ok('the fill made no announcements', !(r2.feed || []).length, r2.feed);
  ok('it runs once', !!(await store.get('recseed:games1')), null);
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
