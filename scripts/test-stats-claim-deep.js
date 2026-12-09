// Count faster finds games deep in the queue (the first 40 can all be your own games), says why none came back, and a reloaded tab takes back the games it held.
// Run: node scripts/test-stats-claim-deep.js (~30 s)
process.env.PORT = String(4870 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { ...(await r.json()), http: r.status }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const LINES = ['d2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6', 'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5 c4d5 f6d5'];

(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), C = await su('cat'), D = await su('dan');
  const game = async (W, Bk, k) => {
    const g = await api('create', { color: 'w', tc: { base: 600, inc: 0 } }, W); await api('join', { code: g.code }, Bk);
    const mv = LINES[k % 3].split(' '); for (let i = 0; i < mv.length; i++) await api('move', { code: g.code, from: sq(mv[i].slice(0, 2)), to: sq(mv[i].slice(2, 4)) }, i % 2 ? Bk : W);
    await api('draw_offer', { code: g.code }, W); await api('draw_accept', { code: g.code }, Bk);
  };
  for (let k = 0; k < 45; k++) await game(A, B, k);           // 45 of ann's games first in the queue
  for (let k = 0; k < 3; k++) await game(C, B, k);            // then 3 she can count
  await sleep(500);
  ok('48 games wait', (await api('stats_board', {}, A)).pending === 48, null);
  const r = await api('stats_sync', { tab: 't1', want: 8 }, A);
  ok('ann gets the 3 games past her own first 45', (r.jobs || []).length === 3, r.jobs && r.jobs.length);
  ok('and is told the rest are her own games', r.why && r.why.own === 45, r.why);
  const r2 = await api('stats_sync', { tab: 't9', want: 8 }, B);
  ok('bob played every game: none, and the reason says so', (r2.jobs || []).length === 0 && r2.why && r2.why.own + r2.why.held === 48 && r2.why.own >= 45, r2.why);
  { // the server remembers games an account played, and stops reading them
    const store = require('../lib/store.js'), mown = await store.get('mown:bob');
    ok('bob\'s own games are remembered', Array.isArray(mown) && mown.length >= 45, mown && mown.length);
    let reads = 0; const og = store.getMany; store.getMany = async (keys, f) => { reads += keys.filter((k) => /^game:/.test(k)).length; return og(keys, f); };
    const r3 = await api('stats_sync', { tab: 't9', want: 8 }, B); store.getMany = og;
    ok('so the next look reads none of those games again', (r3.jobs || []).length === 0 && reads === 0, reads);
  }
  { // a visitor's one background engine only looks at the start of the queue
    const r4 = await api('stats_job', { tab: 'v' }, D);
    ok('stats_job still hands out a game', !!r4.job, r4);
  }
  // ann's tab reloads (a new tab id): a minute later the games are still held; after 2 minutes her new tab takes them back
  ok('another tab of the same account waits while the hold is fresh', ((await api('stats_sync', { tab: 't2', want: 8 }, A)).jobs || []).length === 0, null);
  const store = require('../lib/store.js'); for (const j of r.jobs) { const l = await store.get('mlease:' + j.id); l.at -= 130e3; await store.set('mlease:' + j.id, l); }
  ok('then her new tab takes them back', ((await api('stats_sync', { tab: 't2', want: 8 }, A)).jobs || []).length === 3, null);
  { const held = new Set(r.jobs.map((j) => j.id)), dj = (await api('stats_sync', { tab: 'x', want: 16 }, D)).jobs || [];
    ok('another account gets other games, never the ones her tab holds', dj.length > 0 && !dj.some((j) => held.has(j.id)), dj.map((j) => j.id)); }
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
