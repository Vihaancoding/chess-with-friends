// stats_sync against a slow database (each read/write delayed, like the live one): every call answers well inside the 10 s limit, and every game still gets recorded.
// Run: node scripts/test-stats-sync-slow.js (~1 min)
process.env.PORT = String(4860 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
process.env.STATS_AUDIT = '0';   // one helper here: no second account to check its numbers (scripts/test-security.js covers that)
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
  const A = await su('ann'), B = await su('bob'), H = await su('hal');
  for (let k = 0; k < 8; k++) {
    const g = await api('create', { color: 'w', tc: { base: 600, inc: 0 } }, A); await api('join', { code: g.code }, B);
    const mv = LINES[k % 3].split(' '); for (let i = 0; i < mv.length; i++) await api('move', { code: g.code, from: sq(mv[i].slice(0, 2)), to: sq(mv[i].slice(2, 4)) }, i % 2 ? B : A);
    await api('draw_offer', { code: g.code }, A); await api('draw_accept', { code: g.code }, B);
  }
  await sleep(500);
  ok('8 games wait to be counted', (await api('stats_board', {}, A)).pending === 8, null);
  // from here on every database call takes 60 ms
  const store = require('../lib/store.js'), DELAY = +process.env.DELAY || 60;
  for (const f of ['get', 'getMany', 'set', 'cas', 'create', 'del']) { const o = store[f]; store[f] = async (...a) => { await sleep(DELAY); return o(...a); }; }
  let have = [], out = [], slowest = 0, calls = 0, errors = 0, done = 0;
  for (let round = 0; round < 60; round++) {
    const sent = out.splice(0, 8), t = Date.now(), r = await api('stats_sync', { tab: 'x', done: sent, want: 8, have }, H); calls++;
    slowest = Math.max(slowest, Date.now() - t);
    if (r.http !== 200) { errors++; if (errors < 4) console.log('      call failed:', JSON.stringify(r).slice(0, 300)); out.unshift(...sent); continue; }
    const again = new Set(r.retry); out.unshift(...sent.filter((x) => again.has(x.id)));   // the server ran short of time: next call
    for (const x of r.results) {
      if (x.error) { errors++; console.log('      error:', x.error); }
      if (x.done) done++;
      if (x.next) out.push({ id: x.id, res: x.next.need.map((i) => ({ i, s: 0 })) });
      if (x.done || x.gone) have = have.filter((h) => h !== x.id);
    }
    for (const j of r.jobs) { have.push(j.id); out.push({ id: j.id, res: j.need.map((i) => ({ i, s: 0 })) }); }
    if (r.pending === 0 && !out.length) break;
  }
  console.log(`      (${calls} calls, slowest ${slowest} ms, ${DELAY} ms per database call)`);
  ok('every call answers inside the 10 s limit', slowest < 9000, slowest);
  ok('no errors', errors === 0, errors);
  ok('every game gets recorded', (await api('stats_board', {}, A)).pending === 0, (await api('stats_board', {}, A)).pending);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
