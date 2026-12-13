// The rating leaderboard: provisional players (rating not settled yet) rank below every established player, whatever their
// rating, so a new account can't top the board off one or two wins; players with no rated game for 14 days drop below the
// active ones until they play. Banned players stay last. Run: node scripts/test-leaderboard-prov.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; delete process.env.VERCEL; process.env.ADMIN_KEY = 'k';
const handler = require('../lib/app'), store = require('../lib/store'), R = require('../lib/rating');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b || '{}'); } catch {} resolve({ status: this.code, ...j }); } }));

(async () => {
  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const P = {}; for (const n of ['ann', 'bob', 'cat', 'dan', 'eve']) P[n] = await su(n);

  // a new account that won its first games: high rating but still provisional
  let fresh = { ...R.START, n: 0 };
  for (const opp of [{ r: 1600, rd: 60 }, { r: 1550, rd: 60 }]) [fresh] = R.rateGame(fresh, { ...opp, vol: 0.06 }, 1);
  ok('two wins over established players put a new account above them', fresh.r > 1700 && R.provisional(fresh), [Math.round(fresh.r), Math.round(fresh.rd)]);

  const entry = (r, prov, n, last = Date.now()) => ({ ratings: Object.fromEntries(R.CATS.map((c) => [c, c === 'bullet' ? { r, prov, n, last } : { r: 1200, prov: true, n: 0 }])), w: 0, l: 0, d: 0 });
  const raw = await store.inServer('1', () => store.get('lb'));
  await store.inServer('1', () => store.set('lb', { ...raw,
    ann: entry(1600, false, 80), bob: entry(1550, false, 60), cat: entry(Math.round(fresh.r), true, 2), eve: entry(1800, false, 50, Date.now() - 20 * 864e5), dan: { ...entry(1900, false, 40), ban: Date.now() + 864e5 } }));

  const lb = (await call('me', {}, P.ann)).leaderboards.bullet.map((x) => [x.name, x.r, !!x.prov, !!x.banned]);
  ok('established players first, by rating', lb[0][0] === 'ann' && lb[1][0] === 'bob', lb);
  ok('a top player with no rated game for 20 days keeps the rating but drops below the active ones', lb[2][0] === 'eve' && lb[2][1] === 1800, lb);
  ok('the provisional newcomer comes after them despite the higher rating', lb[3][0] === 'cat' && lb[3][2], lb);
  ok('banned players stay last', lb[4][0] === 'dan' && lb[4][3], lb);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
