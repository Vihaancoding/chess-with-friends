// Rating-gap lock (lib/gaplock.js): 5 rated games in a row against players rated more than 50 below you lock you out of
// such games until you play 3 against someone rated at most 100 below you. Run: node scripts/test-gaplock.js
const Gap = require('../lib/gaplock');
process.env.PORT = String(4640 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;

(async () => {
  // the rule on its own
  const u = { name: 'x' };
  for (let i = 0; i < 4; i++) ok(`game ${i + 1} against someone 60 below: no lock yet`, Gap.record(u, 1600, 1540) === null && !u.gap.locked);
  ok('a game against someone close resets the streak', (Gap.record(u, 1600, 1580), u.gap.streak === 0));
  for (let i = 0; i < 4; i++) Gap.record(u, 1600, 1500);
  ok('exactly 50 below does not count ("more than 50")', (Gap.record(u, 1600, 1550), u.gap.streak === 0));
  for (let i = 0; i < 4; i++) Gap.record(u, 1600, 1500);
  ok('the 5th in a row locks', Gap.record(u, 1600, 1500) === 'locked' && u.gap.locked && u.gap.need === 3);
  ok('locked: opponents more than 50 below are blocked', !!Gap.blocked(u, 1600, 1549));
  ok('locked: opponents within 50 (or higher) are fine', !Gap.blocked(u, 1600, 1550) && !Gap.blocked(u, 1600, 1900));
  ok('a game against someone 150 below does not count toward unlocking', (Gap.record(u, 1600, 1450), u.gap.need === 3));
  Gap.record(u, 1600, 1520); Gap.record(u, 1600, 1700);
  ok('3 games at most 100 below unlock', Gap.record(u, 1600, 1600) === 'unlocked' && !u.gap.locked && u.gap.streak === 0);
  const t = { name: 't' };
  for (let i = 0; i < 6; i++) Gap.record(t, 1600, 1400, { tour: true });
  ok('tournament games never build a streak', !t.gap.locked && t.gap.streak === 0);
  process.env.ELO_GAP_LOCK = 'off'; ok('ELO_GAP_LOCK=off: nothing is blocked', !Gap.blocked(u.gap.locked ? u : { name: 'y', gap: { locked: true, need: 3 } }, 1600, 1000)); delete process.env.ELO_GAP_LOCK;

  // through the real server
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const setR = async (who, r) => { const k = 'user:' + who.name.toLowerCase(), x = await store.get(k); await store.set(k, { ...x, ratings: { blitz: { r, rd: 50, vol: 0.06, n: 40 } } }); };
  const A = await su('hiro'), lows = [], M = await su('mid');
  for (let i = 0; i < 6; i++) lows.push(await su('low' + i));
  await setR(A, 1600); await setR(M, 1650); for (const l of lows) await setR(l, 1400);
  const play = async (host, guest) => {   // host opens a 3+0 game, guest joins, two moves each side, guest resigns
    const g = await api('create', { color: 'w', tc: { base: 180, inc: 0 } }, host);
    const j = await api('join', { code: g.code }, guest);
    if (j.status !== 200) return j;
    await api('move', { code: g.code, from: sq('e2'), to: sq('e4') }, host); await api('move', { code: g.code, from: sq('e7'), to: sq('e5') }, guest);
    await api('resign', { code: g.code }, guest);
    for (let i = 0; i < 40; i++) { const r = await api('room', { code: g.code }, host); if (r.ratings || (r.snap && r.snap.ratings)) break; await sleep(100); }
    await sleep(150);
    return { status: 200 };
  };
  for (let i = 0; i < 5; i++) await play(A, lows[i]);
  const me = await api('me', {}, A);
  ok('after 5 wins against players 200 below, the server reports the lock', me.gap && me.gap.locked && me.gap.need === 3, me.gap);
  const j = await play(A, lows[5]);
  ok('a weaker player can no longer join their game', j.status === 403 && /within 50/.test(j.error || j.message || JSON.stringify(j)), j);
  const ch = await api('challenge', { to: lows[5].name, tc: { base: 180, inc: 0 } }, A);
  ok('…or be challenged by them', ch.status === 403, ch.status);
  const ch2 = await api('challenge', { to: A.name, tc: { base: 180, inc: 0 } }, lows[5]);
  ok('…or challenge them', ch2.status === 403, ch2.status);
  for (let i = 0; i < 3; i++) await play(A, M);
  const me2 = await api('me', {}, A);
  ok('3 games against a close opponent lift it', me2.gap && !me2.gap.locked, me2.gap);
  ok('then weaker players can join again', (await play(A, lows[5])).status === 200);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
