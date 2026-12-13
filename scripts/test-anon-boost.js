// Anonymous games: the time control picked after pairing (same pick / coin flip / default), the ×1.5 rating boost and its
// limits (short games, the same pair again), the "up for the challenge?" call and its skips ("duty").
// Run: node scripts/test-anon-boost.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; process.env.ADMIN_KEY = 'k'; process.env.NO_CYCLE_SWEEP = '1';
const RT = require('../lib/realtime');
const pushed = []; const realPublish = RT.publish; RT.publish = async (topic, ev, data) => { pushed.push({ topic, ev, data }); return realPublish(topic, ev, data); };
const handler = require('../lib/app'), store = require('../lib/store'), MM = require('../lib/matchmaking');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b || '{}'); } catch {} resolve({ status: this.code, ...j }); } }));
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const LONG = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'c2c3', 'g8f6', 'd2d3', 'd7d6', 'e1g1', 'e8g8', 'f1e1', 'a7a6', 'a2a4', 'h7h6', 'h2h3', 'f8e8', 'b1d2', 'c8e6'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  console.log('the time control, picked once paired');
  const t0 = 1e12, opts = [{ base: 60, inc: 0 }, { base: 300, inc: 0 }, { base: 600, inc: 0 }];
  const mk = (a, b) => ({ opts, until: t0 + MM.PICK_MS, pick: { a, b } });
  let m = mk('600+0', null);
  ok('one pick, time left: not decided yet', MM.decide(m, t0 + 1000, () => 0) === null, m);
  m = mk('600+0', '600+0'); MM.decide(m, t0 + 1000, () => 0);
  ok('both pick the same: that one, straight away', m.tc.base === 600 && m.how === 'same', m);
  const flips = new Set(); for (const x of [0, 0.9]) { m = mk('60+0', '600+0'); MM.decide(m, t0 + 1000, () => x); flips.add(m.tc.base); ok(`different picks: a coin flip between the two (${x})`, m.how === 'flip' && [60, 600].includes(m.tc.base), m); }
  ok('the coin can land either way', flips.size === 2, [...flips]);
  m = mk('60+0', null); MM.decide(m, t0 + MM.PICK_MS, () => 0);
  ok('only one picked in time: that pick', m.tc.base === 60 && m.how === 'one', m);
  m = mk(null, null); MM.decide(m, t0 + MM.PICK_MS, () => 0);
  ok('nobody picked: 5 + 0', m.tc.base === 300 && m.tc.inc === 0 && m.how === 'none', m);

  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const [A, B, C, D, E, F] = [await su('ann'), await su('bob'), await su('cat'), await su('dov'), await su('eve'), await su('fay')];
  let r = await call('mm_join', {}, A);
  ok('searching with no time control: any', r.state === 'searching' && (r.tcs || []).length === MM.TCS.length, r);
  const callEv = pushed.find((p) => p.topic === 'lobby' && p.ev === 'mmwait');
  ok('everyone online is asked: a call with an id and the boost, never who', !!callEv && !!callEv.data.call && callEv.data.boost === 1.5 && !/ann/.test(JSON.stringify(callEv.data)), callEv);
  r = await call('mm_join', {}, B);
  ok('paired: both now pick, from every time control', r.state === 'picking' && r.opts.length === MM.TCS.length && r.left > 0 && r.mine === null, r);
  ok('picking says nothing about the opponent', !/ann|"r":|elo/i.test(JSON.stringify(await call('mm_poll', {}, A))), null);
  ok('a time control that was not offered is ignored', (await call('mm_pick', { tc: '7+0' }, A)).mine === null, null);
  r = await call('mm_pick', { tc: '600+0' }, A);
  ok('Ann picks: still picking, her pick is kept', r.state === 'picking' && r.mine === '600+0', r);
  r = await call('mm_pick', { tc: '60+0' }, B);
  ok('Bob picks another: decided at once, matched', r.state === 'matched' && !!r.code, r);
  const code = r.code, room = await store.get('room:' + code);
  ok('the game is one of the two picks, the same for both', !!room && [60, 600].includes(room.tc.base) && (await call('mm_poll', {}, A)).code === code, room && room.tc);

  console.log('the ×1.5 boost');
  const play = async (code, list, end) => {
    const rm = await store.get('room:' + code), W = rm.players.w.name === list[0].name ? list[0] : list[1], Bk = W === list[0] ? list[1] : list[0];
    for (const [i, mv] of end.entries()) { const res = await call('move', { code, from: sq(mv.slice(0, 2)), to: sq(mv.slice(2, 4)) }, i % 2 ? Bk : W); if (res.status !== 200) throw new Error(mv + ' ' + JSON.stringify(res)); }
    await call('resign', { code }, Bk);
    let done = await call('room', { code }, W);
    for (let i = 0; i < 80 && !done.ratings; i++) { await sleep(25); done = await call('room', { code }, W); }
    return { done, W, Bk };
  };
  const g1 = await play(code, [A, B], LONG);
  ok('a full game: boosted ×1.5, both ways', g1.done.boost === 1.5 && g1.done.delta.w > 0 && g1.done.delta.b < 0, { b: g1.done.boost, off: g1.done.boostOff, d: g1.done.delta });
  const wu = await store.get('user:' + g1.W.name), h = (wu.ratings && Object.values(wu.ratings).find((x) => x.hist && x.hist.length)) || {};
  ok('the rating history says so', JSON.stringify(h.hist || []).includes('anonymous ×1.5'), h.hist);
  ok('a usual win from 1200 against 1200 is about +40 here (≈ +60 when boosted)', g1.done.delta.w >= 50, g1.done.delta);

  // the same pair again: seed two anonymous games between Cat and Dov this week
  await store.set('pairlog:cat|dov', { v: 2, list: [Date.now() - 1000, Date.now() - 500] });
  await call('mm_join', { tc: { base: 300, inc: 0 } }, C); r = await call('mm_join', { tc: { base: 300, inc: 0 } }, D);
  ok('one time control in common: no pick phase, straight to the game', r.state === 'matched', r);
  const g2 = await play(r.code, [C, D], LONG);
  ok('a third game between the same two this week: not boosted ("again")', !g2.done.boost && g2.done.boostOff === 'again', { b: g2.done.boost, off: g2.done.boostOff });

  await call('mm_join', { tc: { base: 300, inc: 0 } }, E); r = await call('mm_join', { tc: { base: 300, inc: 0 } }, F);
  const g3 = await play(r.code, [E, F], ['e2e4', 'e7e5']);
  ok('under 10 moves each: not boosted ("short")', !g3.done.boost && g3.done.boostOff === 'short', { b: g3.done.boost, off: g3.done.boostOff });

  console.log('Not now, and having to play one');
  const [G, H] = [await su('gus'), await su('hal')];
  const setCall = (id, by = 'zed') => store.set('mmcall', { id, at: Date.now(), by }, 300);
  await setCall('c1');
  r = await call('mm_skip', { call: 'c1' }, G);
  ok('Not now counts one skip', r.duty && r.duty.skips === 1 && !r.duty.on, r);
  ok('the same call twice is one skip', (await call('mm_skip', { call: 'c1' }, G)).duty.skips === 1, null);
  ok('a call that is not the current one does not count', (await call('mm_skip', { call: 'old' }, G)).duty.skips === 1, null);
  await setCall('c4', 'gus');
  ok('your own call does not count', (await call('mm_skip', { call: 'c4' }, G)).duty.skips === 1, null);
  ok('a rated challenge is fine before 3', (await call('challenge', { to: 'hal', tc: { base: 300, inc: 0 } }, G)).status === 200, null);
  await call('cancel', {}, G);
  await setCall('c2'); await call('mm_skip', { call: 'c2' }, G); await setCall('c3'); r = await call('mm_skip', { call: 'c3' }, G);
  ok('3 skips this week: your next rated game has to be anonymous', r.duty.on && r.duty.skips === 3, r);
  ok('mm_get says so too', (await call('mm_get', {}, G)).duty.on === true, null);
  const ch = await call('challenge', { to: 'hal', tc: { base: 300, inc: 0 } }, G);
  ok('a rated challenge is refused, saying why', ch.status === 409 && /anonymous/.test(ch.error || ''), ch);
  ok('so is opening a rated game', (await call('create', { tc: { base: 300, inc: 0 } }, G)).status === 409, null);
  await call('mm_join', { tc: { base: 300, inc: 0 } }, G); r = await call('mm_join', { tc: { base: 300, inc: 0 } }, H);
  ok('anonymous is still open to you', r.state === 'matched', r);
  await play(r.code, [G, H], LONG);
  for (let i = 0; i < 40 && (await call('mm_get', {}, G)).duty.on; i++) await sleep(25);
  ok('one anonymous game played: free again, skips start from zero', (await call('mm_get', {}, G)).duty.skips === 0, null);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
