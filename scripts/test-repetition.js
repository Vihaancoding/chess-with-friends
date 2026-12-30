// A draw by repetition still counts right although positions that can't come back (before a capture or a pawn move) are forgotten.
// Run: node scripts/test-repetition.js
process.env.SUPABASE_URL = ''; process.env.NO_CYCLE_SWEEP = '1';
const handler = require('../lib/app'), store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, on() {}, writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b || '{}'); } catch {} resolve({ ...j, http: this.code }); } }));
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
(async () => {
  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob');
  const game = async () => { const g = await call('create', { color: 'w', tc: { base: 300, inc: 0 } }, A); await call('join', { code: g.code }, B); let i = 0; const play = async (l) => { for (const u of l.split(' ')) { const r = await call('move', { code: g.code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, i++ % 2 ? B : A); if (r.http !== 200) throw new Error(u + ': ' + r.error); } }; return { play, over: async () => (await call('room', { code: g.code }, A)).status, kept: async () => Object.keys((await store.get('room:' + g.code)).positions).length }; };
  const BACK = 'g1f3 g8f6 f3g1 f6g8';
  let g = await game(); await g.play(BACK); ok('the same position twice: the game goes on', !(await g.over()).over, await g.over());
  await g.play(BACK); ok('three times, counting the start: a draw', (await g.over()).over && /repetition/i.test(JSON.stringify(await g.over())), await g.over());
  g = await game(); await g.play(BACK + ' e2e4 d7d5'); ok('a pawn move forgets what came before', (await g.kept()) === 1, await g.kept());
  await g.play('e4d5 d8d5'); ok('so does a capture', (await g.kept()) === 1, await g.kept());
  await g.play(BACK); ok('after it the count starts from the new position', !(await g.over()).over, await g.over());
  await g.play(BACK); ok('and three times is a draw again', (await g.over()).over && /repetition/i.test(JSON.stringify(await g.over())), await g.over());
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
