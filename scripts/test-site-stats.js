// The home page's server stats: games, moves, checkmates, draws and more, each game counted once, and the card shows them.
// Run: node scripts/test-site-stats.js (~20 s, needs Playwright)
process.env.PORT = String(4880 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { ...(await r.json()), http: r.status }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;

(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), C = await su('cat');
  const play = async (W, Bk, line) => {
    const g = await api('create', { color: 'w', tc: { base: 600, inc: 0 } }, W); await api('join', { code: g.code }, Bk);
    const mv = line.split(' '); for (let i = 0; i < mv.length; i++) await api('move', { code: g.code, from: sq(mv[i].slice(0, 2)), to: sq(mv[i].slice(2, 4)) }, i % 2 ? Bk : W);
    return g.code;
  };
  await play(A, B, 'f2f3 e7e5 g2g4 d8h4');                                  // fool's mate: 4 moves, checkmate
  await play(C, A, 'e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7');                   // scholar's mate: 7 moves, checkmate
  { const c = await play(B, C, 'd2d4 d7d5'); await api('draw_offer', { code: c }, B); await api('draw_accept', { code: c }, C); }   // a draw, 2 moves
  { const c = await play(A, C, 'e2e4'); await api('resign', { code: c }, C); }                                                       // a resignation, 1 move
  await sleep(500);
  const r = await api('site_stats', {}, A), t = r.totals || {};
  ok('4 games, each once', t.games === 4, t);
  ok('14 moves', t.moves === 14, t.moves);
  ok('2 checkmates, 1 draw, 1 resignation', t.checkmates === 2 && t.draws === 1 && t.resignations === 1, t);
  ok('3 players, longest game 7 moves, 4 today', t.players === 3 && t.longest === 7 && t.today === 4, t);
  ok('needs sign in', !(await api('site_stats', {})).totals, null);

  const { chromium } = require('playwright'); const br = await chromium.launch();
  const p = await br.newPage({ viewport: { width: 1366, height: 860 } });
  await p.addInitScript((u) => localStorage.setItem('chess:user', JSON.stringify(u)), A);
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#srvstats .ssbig');
  const txt = (await p.textContent('#srvstats')).replace(/\s+/g, ' ');
  ok('the card shows games, moves, checkmates and draws', /4 ?Games played/.test(txt) && /14 ?Moves played/.test(txt) && /2 ?Checkmates/.test(txt) && /1 ?Draws/.test(txt), txt);
  ok('and the smaller totals', /Resignations ?1/.test(txt) && /Players ?3/.test(txt), txt);
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
