// Anonymous matchmaking: the queue rules, joining/cancelling, pairing (once, never with yourself), stale entries, the anonymous
// game (no names, ratings, chat, video or spectators until it ends, in API responses and live events alike), and the reveal.
// Run: node scripts/test-matchmaking.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; process.env.ADMIN_KEY = 'k'; process.env.NO_CYCLE_SWEEP = '1';
const RT = require('../lib/realtime');
const pushed = []; const realPublish = RT.publish; RT.publish = async (topic, ev, data) => { pushed.push({ topic, ev, data: JSON.stringify(data || {}) }); return realPublish(topic, ev, data); };
const handler = require('../lib/app'), store = require('../lib/store'), MM = require('../lib/matchmaking');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b || '{}'); } catch {} resolve({ status: this.code, ...j, _raw: String(b || '') }); } }));
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const TC = { base: 300, inc: 0 };
(async () => {
  console.log('the queue rules');
  const t0 = 1e12; let q = MM.empty();
  ok('one entry per player', MM.join(q, { name: 'a', tc: TC, r: 1500 }, t0) && !MM.join(q, { name: 'A', tc: TC, r: 1500 }, t0), q.list);
  MM.join(q, { name: 'b', tc: TC, r: 1700 }, t0);
  ok('200 points apart: not paired at first', MM.match(q, t0 + 1000).length === 0, null);
  q.list.forEach((e) => { e.hb = t0 + 20000; });
  ok('the window widens with waiting time, then they are paired', MM.windowOf(q.list[0], t0 + 20000) === 200 && MM.match(q, t0 + 20000).length === 1 && q.list.length === 0, q.list);
  q = MM.empty(); MM.join(q, { name: 'a', tc: TC, r: 1500 }, t0); MM.join(q, { name: 'b', tc: { base: 60, inc: 0 }, r: 1500 }, t0);
  ok('different time controls never meet', MM.match(q, t0 + 1000).length === 0, null);
  q = MM.empty(); MM.join(q, { name: 'old', tc: TC, r: 1500 }, t0); MM.join(q, { name: 'new', tc: TC, r: 1650 }, t0 + 60000);
  ok('the narrower window of the two applies (fair to the one who just arrived)', MM.match(q, t0 + 61000).length === 0, null);
  q = MM.empty(); ['w1', 'w2', 'w3'].forEach((n, i) => MM.join(q, { name: n, tc: TC, r: [1500, 1560, 1520][i] }, t0 + i));
  const pr = MM.match(q, t0 + 100)[0];
  ok('the longest-waiting player is placed first, with the closest rating', pr.a.name === 'w1' && pr.b.name === 'w3', pr);
  MM.join(q, { name: 'w1', tc: TC, r: 1500 }, t0 + 200); MM.join(q, { name: 'w3', tc: TC, r: 1520 }, t0 + 200);
  const again = MM.match(q, t0 + 300);
  ok('two players who just met are not paired again straight away', !again.some((x) => [x.a.name, x.b.name].sort().join() === 'w1,w3'), again.map((x) => x.a.name + '-' + x.b.name));
  q = MM.empty(); MM.join(q, { name: 'z', tc: TC, r: 1500 }, t0);
  ok('a player who stops checking in (closed the tab) is dropped after 20 s', MM.prune(q, t0 + 19000).length === 0 && MM.prune(q, t0 + 21000)[0] === 'z' && !q.list.length, null);
  ok('the state never carries a rating', !/1500|r":/.test(JSON.stringify(MM.state((() => { const x = MM.empty(); MM.join(x, { name: 'z', tc: TC, r: 1500 }, t0); return x; })(), 'z', t0 + 1))), null);
  q = MM.empty(); MM.join(q, { name: 'm1', tcs: [{ tc: { base: 60, inc: 0 }, r: 1500 }, { tc: { base: 600, inc: 0 }, r: 1400 }] }, t0); MM.join(q, { name: 'm2', tc: { base: 600, inc: 0 }, r: 1420 }, t0);
  let mp = MM.match(q, t0 + 100);
  ok('several time controls at once: paired at the one both searched, with that time control\'s rating', mp.length === 1 && mp[0].tc.base === 600, mp);
  ok('a multi search counts in the waiting room at each of its time controls', (() => { const x = MM.empty(); MM.join(x, { name: 'm', tcs: [{ tc: TC, r: 1 }, { tc: { base: 60, inc: 0 }, r: 1 }] }, t0); const w = MM.waiting(x); return w['60+0'] === 1 && w[MM.tcKey(TC)] === 1; })(), null);
  q = MM.empty(); MM.join(q, { name: 'y1', tcs: [{ tc: TC, r: 1000 }], any: true }, t0); MM.join(q, { name: 'y2', tc: TC, r: 1900 }, t0);
  ok('"any rating" on one side only: no match 900 apart (the other did not agree)', MM.match(q, t0 + 1000).length === 0, null);
  q.list[1].any = true;
  ok('both open to any rating: paired 900 apart straight away', MM.match(q, t0 + 1000).length === 1, null);

  console.log('joining, cancelling, pairing');
  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const [A, B, C, D] = [await su('ann'), await su('bob'), await su('cat'), await su('dov')];
  ok('a time control that is not offered is refused', (await call('mm_join', { tc: { base: 7, inc: 0 } }, A)).status === 400, null);
  let r = await call('mm_join', { tc: TC }, A);
  ok('Ann is searching', r.state === 'searching' && r.waited >= 0, r);
  ok('joining again with the same time control is fine; with another it is refused (one queue at a time)', (await call('mm_join', { tc: TC }, A)).state === 'searching' && (await call('mm_join', { tc: { base: 60, inc: 0 } }, A)).status === 409, null);
  ok('cancel takes her out', (await call('mm_cancel', {}, A)).state === 'idle' && (await call('mm_poll', {}, A)).state === 'idle', null);
  await call('mm_join', { tc: TC }, A);
  r = await call('mm_join', { tc: TC }, B);
  const ra = await call('mm_poll', {}, A);
  ok('Bob joins and both are matched into the same game', r.state === 'matched' && ra.state === 'matched' && ra.code === r.code, [r, ra]);
  const code = r.code, room = await store.get('room:' + code);
  ok('the game is a real, rated game with both players seated, and marked anonymous', !!room && room.anon === true && !room.unrated && [room.players.w.name, room.players.b.name].sort().join() === 'ann,bob', room && room.players);
  ok('both were told only that their game is ready', pushed.filter((p) => p.ev === 'ping' && /"why":"mm"/.test(p.data)).every((p) => !/ann|bob/.test(p.data)) && pushed.filter((p) => /"why":"mm"/.test(p.data)).length === 2, null);
  ok('cancelling after the match does not undo it', (await call('mm_cancel', {}, B)).state === 'matched', null);
  ok('while in that game you cannot search again', (await call('mm_join', { tc: TC }, C)).state === 'searching' && (await call('mm_join', { tc: TC }, A)).status === 409, null);
  await call('mm_cancel', {}, C);

  console.log('nothing about the opponent before the game ends');
  const mark = pushed.length;
  const W = room.players.w.name === 'ann' ? A : B, Bk = W === A ? B : A, opp = (x) => (x === A ? 'bob' : 'ann');
  for (const [i, m] of ['e2e4', 'e7e5', 'g1f3', 'b8c6'].entries()) { const res = await call('move', { code, from: sq(m.slice(0, 2)), to: sq(m.slice(2, 4)) }, i % 2 ? Bk : W); if (res.status !== 200) throw new Error(JSON.stringify(res)); }
  for (const who of [A, B]) {
    const s1 = await call('room', { code }, who), s2 = await call('sync', { code, v: 0 }, who), me = await call('me', {}, who), mineG = (me.mine || []).find((g) => g.code === code);
    const raw = s1._raw + s2._raw;
    ok(`${who.name}'s view: "White" and "Black", no name, rating, rating change or avatar of either player`, !raw.includes('"' + opp(who) + '"') && !raw.includes('"' + who.name + '"') && !/"elo"|"ratings":\{|"delta":\{/.test(raw) && s1.players.w.name === 'White' && s1.players.b.name === 'Black' && s1.anon === true, s1.players);
    ok(`${who.name} still gets the board, clocks, moves and which side is theirs`, s1.you === (who === W ? 'w' : 'b') && s1.moves.length === 4 && !!s1.clock && s1.state, s1.you);
    ok(`${who.name}'s list of games in progress says "Anonymous opponent", with no rating`, !!mineG && mineG.opp === 'Anonymous opponent' && mineG.elo == null && !JSON.stringify(me.mine).includes(opp(who)), me.mine);
  }
  const spec = await call('room', { code }, C), sj = await call('join', { code }, C);
  ok('nobody else can open or join the game (it looks like no game at all)', spec.status === 404 && sj.status === 404, [spec.status, sj.status]);
  ok('chat is off for both, and so is video', (await call('game_chat_send', { code, text: 'hi' }, A)).status === 403 && (await call('game_chat', { code }, A)).msgs.length === 0 && (await call('rtc_signal', { code, to: 'b', t: 'offer', d: {} }, A)).status === 403 && (await call('cam_signal', { code, t: 'who' }, A)).status === 403, null);
  ok('it is not in the public live list', !((await store.get('live')) || []).some((g) => g.code === code), null);
  ok('no rematch for an anonymous game', (await call('rematch', { code }, A)).status === 400, null);
  const leak = pushed.slice(mark).filter((p) => /ann|bob/i.test(p.data));
  ok('no live event during the game carried a name', leak.length === 0, leak);

  console.log('after the game: the reveal');
  await call('resign', { code }, Bk);
  let done = await call('room', { code }, A);
  for (let i = 0; i < 40 && !done.ratings; i++) { await new Promise((r) => setTimeout(r, 25)); done = await call('room', { code }, A); }   // ratings are settled in the background
  ok('the result, the real names and the ratings, with the rating change', done.status.over && done.anon === 'revealed' && done.players.w.name === W.name && done.players.b.name === Bk.name && !!done.ratings && typeof done.delta.w === 'number', { p: done.players, d: done.delta });
  ok('the opponent learns it the same way', (await call('room', { code }, B)).players.w.name === W.name, null);

  console.log('many players at once, and stale entries');
  const many = []; for (let i = 0; i < 8; i++) many.push(await su('p' + i));
  const res = await Promise.all(many.map((p) => call('mm_join', { tc: { base: 180, inc: 2 } }, p)));
  const after = await Promise.all(many.map((p) => call('mm_poll', {}, p)));
  const codes = after.map((x) => x.code), byCode = {}; codes.forEach((c) => { byCode[c] = (byCode[c] || 0) + 1; });
  ok('8 players joining at the same moment: everyone is matched exactly once, two to a game', after.every((x) => x.state === 'matched') && Object.values(byCode).every((n) => n === 2) && Object.keys(byCode).length === 4, { res: res.map((x) => x.status || x.state), byCode });
  const rooms = await Promise.all(Object.keys(byCode).map((c) => store.get('room:' + c)));
  ok('every one of those games exists, with two different players', rooms.every((x) => x && x.players.w.name !== x.players.b.name), null);
  await call('mm_join', { tc: { base: 900, inc: 10 } }, D);
  const mq = await store.get('mmq'); mq.list.forEach((e) => { if (e.name === 'dov') e.hb -= 60000; }); await store.set('mmq', mq);
  await call('mm_join', { tc: { base: 900, inc: 10 } }, C);
  ok('a player whose tab went quiet is not matched; they are dropped from the queue', (await call('mm_poll', {}, C)).state === 'searching' && (await call('mm_poll', {}, D)).state === 'idle', null);
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
