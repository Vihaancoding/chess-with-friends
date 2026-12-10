// Lag compensation: a move made in time on the player's screen is not lost on time because of the network, the
// compensation is capped (a second a move, from a small bank), and a flag can't be claimed while a move may be on its way.
// Run: node scripts/test-clock-lag.js (~10 s)
process.env.PORT = String(4890 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const realNow = Date.now; let off = 0; Date.now = () => realNow() + off;      // the server runs in this process: move its clock forward
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { ...(await r.json()), http: r.status }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const mv = (who, code, u, ply, cl) => api('move', { code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)), ply, ...(cl != null ? { cl } : {}) }, who);

(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob');
  const start = async () => {                                               // a 30 s game, both have moved once: white's clock runs
    const g = await api('create', { color: 'w', tc: { base: 30, inc: 0 } }, A); await api('join', { code: g.code }, B);
    await mv(A, g.code, 'e2e4', 0); await mv(B, g.code, 'e7e5', 1);
    return g.code;
  };
  const room = (code) => api('room', { code }, A);

  { // white moves with 0.4 s left on screen, but the move gets to the server 0.2 s after their clock ran out there
    const c = await start(); off += 30200;
    const r = await mv(A, c, 'g1f3', 2, 400);
    ok('the move counts: the network\'s 0.6 s is given back', r.ok, r);
    const s = await room(c); ok('and the game goes on', !s.result && !s.over && !(s.outcome && s.outcome.over), s.result || s.outcome);
  }
  { // the same, from an old browser that doesn't say what it showed
    const c = await start(); off += 30200;
    const r = await mv(A, c, 'g1f3', 2);
    ok('without the clock reading it is lost on time, as before', !r.ok && /time/i.test(r.error), r);
  }
  { // a tampered browser claims a full clock: only a second comes back
    const c = await start(); off += 31500;
    const r = await mv(A, c, 'g1f3', 2, 30000);
    ok('1.5 s past zero is lost on time whatever the browser claims', !r.ok && /time/i.test(r.error), r);
  }
  { // the bank: 1 s a move at first, then only what was refilled (0.5 s a move)
    const c = await start(); let ply = 2, got = [];
    const W = ['g1f3', 'f1c4', 'b1c3', 'd2d3', 'c1e3', 'd1d2'], Bl = ['b8c6', 'g8f6', 'f8c5', 'd7d6', 'c8e6', 'd8d7'];
    for (let i = 0; i < 6; i++) {
      const before = (await room(c)).clock.w;
      off += 2000; await mv(A, c, W[i], ply++, before - 2000 + 5000);       // always claims 5 s more than the server has
      got.push(before - (await room(c)).clock.w);
      await mv(B, c, Bl[i], ply++);
    }
    const back = got.map((x) => 2000 - x);                                  // how much was given back each move (~ ms)
    ok('at most 1 s back a move', back.every((x) => x <= 1100), back);
    ok('the bank runs down to half a second a move', back[0] >= 900 && back[5] <= 600 && back[5] >= 400, back);
  }
  { // the opponent's screen can't claim the flag in the second after zero, a move may be on its way
    const c = await start(); off += 30500;
    let s = await api('room', { code: c }, B);
    ok('0.5 s past zero: no flag yet', !JSON.stringify(s).includes('timeout'), s.result);
    off += 1000;
    s = await api('room', { code: c }, B);
    ok('1.5 s past zero: lost on time', JSON.stringify(s).includes('timeout'), s.result);
  }
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
