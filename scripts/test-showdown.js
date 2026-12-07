// STREAK SHOWDOWN: two players on the same streak (3+) settle it head to head; crown showdowns at the top; called off when one
// plays someone else; private games never settle one in public; each game applied once; the pop-ups in the browser.
// Run: node scripts/test-showdown.js (the browser part needs Playwright)
process.env.PORT = String(4780 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const RT = require('../lib/realtime');
const pushed = []; const realPublish = RT.publish; RT.publish = async (topic, ev, data) => { if (ev === 'showdown' || (data && data.why === 'showdown')) pushed.push({ topic, ev, data }); return realPublish(topic, ev, data); };
const origLog = console.log; console.log = () => {}; require('../server.js'); console.log = origLog;
const SD = require('../lib/showdown'), app = require('../lib/app'), { chromium } = require('playwright');
const PORT = process.env.PORT;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const MV = ['e2e4', 'a7a6', 'f1c4', 'a6a5', 'd1h5', 'a5a4', 'a2a3', 'b7b6', 'h2h3', 'b6b5', 'h5f7'];   // white mates in 11 plies

(async () => {
  await sleep(300);
  console.log('the rules');
  const g = (w, b, result, extra = {}) => ({ id: w + b + Math.random(), code: 'C', w, b, result, ...extra });
  const D = (cur) => ({ cur });
  let r = SD.apply({}, g('ann', 'x1', 'w'), { w: D(3), b: D(0) }, 1);
  ok('one player on 3: no showdown yet', !r.events.length && r.state.hot.ann.cur === 3);
  r = SD.apply(r.state, g('bob', 'x2', 'w'), { w: D(3), b: D(0) }, 2);
  ok('a second player reaches 3: STREAK SHOWDOWN, the earlier one first', r.events.length === 1 && r.events[0].type === 'start' && r.events[0].sd.a === 'ann' && r.events[0].sd.b === 'bob' && r.events[0].sd.n === 3 && !r.events[0].sd.crown, r.events);
  const started = r.state;
  let w = SD.apply(started, g('ann', 'bob', 'w'), { w: D(4), b: D(0) }, 3);
  ok('they play: the winner is named, with the new streak, and the loser\'s streak is over', w.events[0].type === 'end' && w.events[0].sd.status === 'won' && w.events[0].sd.winner === 'ann' && w.events[0].sd.now === 4 && /ann beat bob and is now on 4/.test(SD.copy(w.events[0]).text), w.events);
  let d = SD.apply(started, g('bob', 'ann', 'draw'), { w: D(0), b: D(0) }, 3);
  ok('a draw: both streaks are over', d.events[0].sd.status === 'draw' && /Both 3-game streaks are over/.test(SD.copy(d.events[0]).text), d.events);
  let off = SD.apply(started, g('ann', 'cat', 'w'), { w: D(4), b: D(0) }, 3);
  ok('one of them plays someone else first: called off quietly (no announcement)', !off.events.length && off.state.list[0].status === 'off', off);
  let pv = SD.apply(started, g('ann', 'bob', 'w', { private: true }), { w: D(4), b: D(0) }, 3);
  ok('a private-room game between them is never announced: called off', !pv.events.length && pv.state.list[0].status === 'off');
  let again = SD.apply(started, g('bob', 'x3', 'draw'), { w: D(0), b: D(0) }, 4);
  again = SD.apply(again.state, g('bob', 'x4', 'w'), { w: D(1), b: D(0) }, 5);
  ok('the same pair at the same length is never a second showdown', !SD.apply({ hot: { ann: { name: 'ann', cur: 3, ts: 1 }, bob: { name: 'bob', cur: 3, ts: 2 } }, list: [{ id: SD.pairId('ann', 'bob', 3), status: 'off' }] }, g('bob', 'x5', 'w'), { w: D(3), b: D(0) }, 6).events.length);
  let cr = SD.apply({ hot: { k: { name: 'king', cur: 7, ts: 1 }, q: { name: 'q', cur: 4, ts: 1 } } }, g('rival', 'x', 'w'), { w: D(7), b: D(0) }, 2, 5);
  ok('a tie for the top streak (5+): CROWN SHOWDOWN', cr.events[0] && cr.events[0].sd.crown && SD.copy(cr.events[0]).head === 'CROWN SHOWDOWN.', cr.events);

  console.log('real games through the site');
  const su = async (n) => { const x = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: x.name, token: x.token }; };
  const P = {}; for (const n of ['ann', 'bob', 'o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'viewer']) P[n] = await su(n);
  const win = async (wp, bp) => { const gm = await api('create', { color: 'w', tc: { base: 600, inc: 0 } }, wp); await api('join', { code: gm.code }, bp); for (let i = 0; i < MV.length; i++) await api('move', { code: gm.code, from: sq(MV[i].slice(0, 2)), to: sq(MV[i].slice(2, 4)) }, i % 2 ? bp : wp); await sleep(80); return gm.code; };
  for (const o of ['o1', 'o2', 'o3']) await win(P.ann, P[o]);
  for (const o of ['o4', 'o5']) await win(P.bob, P[o]);
  ok('no showdown while only one player is on 3', !pushed.length, pushed);
  const br = await chromium.launch();
  const open = async (who) => { const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage(); p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort()); await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); }, who); await p.goto(`http://localhost:${PORT}/?reels`); await sleep(1500); return p; };
  const pv1 = await open(P.viewer), pa = await open(P.ann);
  await win(P.bob, P.o6);
  await sleep(1500);
  const st = pushed.find((x) => x.ev === 'showdown' && x.data.type === 'start');
  ok('bob reaches 3: a showdown starts, announced to the whole site and pinged to both players', st && st.topic === 'lobby' && st.data.sd.a === 'ann' && st.data.sd.b === 'bob' && pushed.filter((x) => x.data.why === 'showdown').length === 2, pushed.map((x) => [x.topic, x.data.type]));
  const vt = await pv1.evaluate(() => ($('#chatToast').classList.contains('show') ? $('#chatToast').textContent : ''));
  ok('everyone else sees STREAK SHOWDOWN', /STREAK SHOWDOWN/.test(vt) && /ann and bob are both on 3 wins in a row/.test(vt), vt);
  const at = await pa.evaluate(() => ($('#chatToast').classList.contains('show') ? $('#chatToast').textContent : ''));
  ok('a player in it gets their own pop-up with Challenge', /bob/.test(at) && /also on 3 wins in a row/.test(at) && /Challenge bob/.test(at), at);
  const h = await api('streak_hunt', {}, P.viewer);
  ok('the Streak Hunt shows the live showdown', h.showdowns && h.showdowns.on.length === 1 && h.showdowns.on[0].n === 3, h.showdowns);
  await pa.click('#chatToast [data-sdch]'); await sleep(1000);
  const out = await api('ping', {}, P.bob);
  ok('Challenge from the pop-up sends the challenge', out.inbox.some((c) => c.from === 'ann'), out.inbox);
  const code = await win(P.ann, P.bob); await sleep(1500);
  const end = pushed.find((x) => x.ev === 'showdown' && x.data.type === 'end');
  ok('they play: SHOWDOWN SETTLED, ann on 4, bob\'s streak over', end && end.data.sd.winner === 'ann' && end.data.sd.now === 4 && end.data.sd.code === code && /ann beat bob and is now on 4 wins in a row/.test(end.data.text), end && end.data);
  const vt2 = await pv1.evaluate(() => $('#chatToast').textContent);
  ok('...announced to everyone, tap to watch the game', /SHOWDOWN SETTLED/.test(vt2) && await pv1.evaluate(() => !!$('#chatToast').dataset.game), vt2);
  const h2 = await api('streak_hunt', {}, P.viewer);
  ok('and it moves to the results', !h2.showdowns.on.length && h2.showdowns.done[0].winner === 'ann', h2.showdowns);
  const n0 = pushed.length; const gid = (await api('games', { name: 'ann' }, P.ann)).games[0].id;
  const g0 = await require('../lib/store').get('game:' + gid);
  await app.showdownAfterGame(g0, { w: { cur: 4, last: g0.id }, b: { cur: 0, last: g0.id } });
  ok('the same game twice (a duplicate result event): nothing happens again', pushed.length === n0);
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
