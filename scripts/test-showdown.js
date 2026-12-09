// STREAK SHOWDOWN, opt-in: two players on the same streak (3+) are invited; only if both accept is it a live server event
// (the game is made at once and everyone can watch). Declined, unanswered for 24 hours, or one plays someone else first:
// it ends quietly. Crown showdowns at the top; private games never settle one; each game applied once; the pop-ups.
// Run: node scripts/test-showdown.js (the browser part needs Playwright)
process.env.PORT = String(4780 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const RT = require('../lib/realtime');
const pushed = []; const realPublish = RT.publish; RT.publish = async (topic, ev, data) => { if (ev === 'showdown' || (data && data.why === 'showdown')) pushed.push({ topic, ev, data }); return realPublish(topic, ev, data); };
const origLog = console.log; console.log = () => {}; require('../server.js'); console.log = origLog;
const SD = require('../lib/showdown'), app = require('../lib/app'), store = require('../lib/store'), { chromium } = require('playwright');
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
  ok('one player on 3: nothing yet', !r.events.length && r.state.hot.ann.cur === 3);
  r = SD.apply(r.state, g('bob', 'x2', 'w'), { w: D(3), b: D(0) }, 2);
  ok('a second player reaches 3: both are INVITED (nothing public yet)', r.events.length === 1 && r.events[0].type === 'invite' && r.events[0].sd.status === 'invite' && r.events[0].sd.a === 'ann' && r.events[0].sd.b === 'bob', r.events);
  const invited = r.state;
  let a1 = SD.answer(invited, invited.list[0].id, 'ann', true, 3);
  ok('one accepts: still waiting for the other', a1.events[0].type === 'accepted' && a1.state.list[0].status === 'invite');
  let a2 = SD.answer(a1.state, invited.list[0].id, 'bob', true, 4);
  ok('both accept: the showdown is ON', a2.events[0].type === 'start' && a2.state.list[0].status === 'on');
  ok('a third player cannot answer it', !!SD.answer(invited, invited.list[0].id, 'cat', true, 3).error);
  let no = SD.answer(invited, invited.list[0].id, 'bob', false, 3);
  ok('one says not now: it ends quietly (only the other player is told)', no.events[0].type === 'declined' && no.state.list[0].status === 'off');
  let late = SD.answer(invited, invited.list[0].id, 'ann', true, 2 + SD.INVITE_MS + 1);
  ok('not answered within 24 hours: it lapses', SD.INVITE_MS === 24 * 3600e3 && !!late.error && late.state.list[0].status === 'off', late.state.list[0]);
  ok('still open after 15 minutes', !SD.answer(invited, invited.list[0].id, 'ann', true, 2 + 15 * 60e3 + 1).error);
  let w = SD.apply(a2.state, g('ann', 'bob', 'w'), { w: D(4), b: D(0) }, 5);
  ok('they play: the winner is named, with the new streak', w.events[0].type === 'end' && w.events[0].sd.winner === 'ann' && /ann beat bob and is now on 4/.test(SD.copy(w.events[0]).text), w.events);
  let d = SD.apply(a2.state, g('bob', 'ann', 'draw'), { w: D(0), b: D(0) }, 5);
  ok('a draw: both streaks are over', d.events[0].sd.status === 'draw' && /Both 3-game streaks are over/.test(SD.copy(d.events[0]).text));
  let off = SD.apply(a2.state, g('ann', 'cat', 'w'), { w: D(4), b: D(0) }, 5);
  ok('one of them plays someone else first: called off quietly', !off.events.length && off.state.list[0].status === 'off');
  let early = SD.apply(invited, g('ann', 'bob', 'w'), { w: D(4), b: D(0) }, 3);
  ok('playing each other before both accepted is not a showdown (no announcement)', !early.events.some((e) => e.type === 'end') && early.state.list[0].status === 'off');
  let pv = SD.apply(a2.state, g('ann', 'bob', 'w', { private: true }), { w: D(4), b: D(0) }, 5);
  ok('a private-room game never settles one in public', !pv.events.length && pv.state.list[0].status === 'off');
  let cr = SD.apply({ hot: { k: { name: 'king', cur: 7, ts: 1 }, q: { name: 'q', cur: 4, ts: 1 } } }, g('rival', 'x', 'w'), { w: D(7), b: D(0) }, 2, 5);
  ok('a tie for the top streak (5+): a crown showdown', cr.events[0] && cr.events[0].sd.crown && SD.copy({ type: 'start', sd: cr.events[0].sd }).head === 'CROWN SHOWDOWN IS LIVE.', cr.events);

  console.log('real games through the site');
  const su = async (n) => { const x = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: x.name, token: x.token }; };
  const P = {}; for (const n of ['ann', 'bob', 'o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'viewer']) P[n] = await su(n);
  const play = async (code, wp, bp) => { for (let i = 0; i < MV.length; i++) await api('move', { code, from: sq(MV[i].slice(0, 2)), to: sq(MV[i].slice(2, 4)) }, i % 2 ? bp : wp); await sleep(80); };
  const win = async (wp, bp) => { const gm = await api('create', { color: 'w', tc: { base: 600, inc: 0 } }, wp); await api('join', { code: gm.code }, bp); await play(gm.code, wp, bp); return gm.code; };
  for (const o of ['o1', 'o2', 'o3']) await win(P.ann, P[o]);
  for (const o of ['o4', 'o5']) await win(P.bob, P[o]);
  const br = await chromium.launch();
  const open = async (who) => { const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage(); p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort()); await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); }, who); await p.goto(`http://localhost:${PORT}/?reels`); await sleep(1500); return p; };
  const pv1 = await open(P.viewer), pa = await open(P.ann), pb = await open(P.bob);
  await win(P.bob, P.o6); await sleep(1500);
  ok('bob reaches 3: ann and bob are invited, and the whole site hears it is called', pushed.filter((x) => x.data.why === 'showdown' && x.data.type === 'invite').length === 2 && pushed.filter((x) => x.topic === 'lobby' && x.data.type === 'invite').length === 1, pushed.map((x) => [x.topic, x.data.type]));
  const vt0 = await pv1.evaluate(() => ($('#chatToast').classList.contains('show') ? $('#chatToast').textContent : ''));
  if (process.env.SHOT) { await pv1.evaluate(() => loadHunt(true)); await sleep(800); await pv1.screenshot({ path: process.env.SHOT + '-called.png' }); }
  ok('a spectator sees STREAK SHOWDOWN CALLED with both names', /STREAK SHOWDOWN CALLED/.test(vt0) && /ann and bob are both on 3/.test(vt0), vt0);
  const hv = await api('streak_hunt', {}, P.viewer);
  ok('the home page lists it under showdowns called', hv.showdowns.called.length === 1 && hv.showdowns.called[0].a === 'ann' && !hv.showdowns.mine.length, hv.showdowns);
  const at = await pa.evaluate(() => ($('#chatToast').classList.contains('show') ? $('#chatToast').textContent : ''));
  ok('ann gets the invitation: who, the streak, Accept showdown / Not now', /bob/.test(at) && /also on 3 wins in a row/.test(at) && /Accept showdown/.test(at) && /Not now/.test(at), at);
  if (process.env.SHOT) await pa.screenshot({ path: process.env.SHOT + '-invite.png', clip: { x: 340, y: 0, width: 600, height: 180 } });
  await pa.click('#chatToast [data-sdyes]'); await sleep(1000);
  const bt = await pb.evaluate(() => $('#chatToast').textContent);
  ok('ann accepts: bob is told, and can still accept', /ann/.test(bt) && /accepted the showdown/.test(bt) && /Accept showdown/.test(bt), bt);
  const acc = pushed.find((x) => x.topic === 'lobby' && x.data.type === 'accepted');
  ok('everyone hears ann is in, waiting on bob', acc && /ann accepted the showdown. Waiting on bob/.test(acc.data.text), acc && acc.data);
  await pb.click('#chatToast [data-sdyes]'); await sleep(2000);
  const st = pushed.find((x) => x.topic === 'lobby' && x.data.type === 'start');
  ok('bob accepts too: STREAK SHOWDOWN IS LIVE goes to the whole site, with the game to watch', st && st.data.sd.code && /STREAK SHOWDOWN IS LIVE/.test(st.data.head), st && st.data);
  const code = st && st.data.sd.code;
  const [ga, gb] = [await pa.evaluate(() => ({ view, code: gameCode })), await pb.evaluate(() => ({ view, code: gameCode }))];
  ok('both players are sent straight into the showdown game', ga.view === 'game' && gb.view === 'game' && ga.code === code && gb.code === code, { ga, gb, code });
  const vt = await pv1.evaluate(() => ({ t: $('#chatToast').textContent, w: $('#chatToast').dataset.watch }));
  ok('everyone else: the live showdown, tap to WATCH LIVE', /STREAK SHOWDOWN IS LIVE/.test(vt.t) && /WATCH LIVE/.test(vt.t) && vt.w === code, vt);
  const h = await api('streak_hunt', {}, P.viewer);
  ok('the Streak Hunt lists it under live showdowns, with the game', h.showdowns.on.length === 1 && h.showdowns.on[0].code === code, h.showdowns);
  if (process.env.SHOT) { await pv1.evaluate(() => enterLobby()); await sleep(2000); const el = await pv1.$('#shcard'); await el.scrollIntoViewIfNeeded(); await el.screenshot({ path: process.env.SHOT + '-panel.png' }); }
  const room = await api('room', { code }, P.ann);
  await play(code, room.players.w.name === 'ann' ? P.ann : P.bob, room.players.w.name === 'ann' ? P.bob : P.ann); await sleep(1500);
  const end = pushed.find((x) => x.topic === 'lobby' && x.data.type === 'end');
  ok('the showdown game decides it: SHOWDOWN SETTLED to everyone', end && end.data.sd.winner === room.players.w.name && /SHOWDOWN SETTLED/.test(end.data.head), end && end.data);
  const h2 = await api('streak_hunt', {}, P.viewer);
  ok('and it moves to the results', !h2.showdowns.on.length && h2.showdowns.done[0].code === code, h2.showdowns);
  const n0 = pushed.length; const gid = (await api('games', { name: 'ann' }, P.ann)).games[0].id;
  const g0 = await store.get('game:' + gid);
  await app.showdownAfterGame(g0, { w: { cur: 4, last: g0.id }, b: { cur: 0, last: g0.id } });
  ok('the same game twice (a duplicate result event): nothing happens again', pushed.length === n0);
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
