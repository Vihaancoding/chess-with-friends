// Server records: the rules (lib/records.js), records set from real games, announcements (once each), simultaneous breaks,
// the second Stockfish reading before an engine-based record counts, seasons and their reset, private games left out.
// Run: node scripts/test-records.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; delete process.env.STATS_SERVER; process.env.ADMIN_KEY = 'k';
const RT = require('../lib/realtime');
const pushed = []; const realPublish = RT.publish; RT.publish = async (topic, ev, data) => { if (ev === 'record') pushed.push({ topic, data }); return realPublish(topic, ev, data); };
const handler = require('../lib/app'), store = require('../lib/store'), Rec = require('../lib/records'), Dmg = require('../lib/damage');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b || '{}'); } catch {} resolve({ status: this.code, ...j }); } }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const play = async (code, A, B, moves) => { for (let i = 0; i < moves.length; i++) { const r = await call('move', { code, from: sq(moves[i].slice(0, 2)), to: sq(moves[i].slice(2, 4)) }, i % 2 ? B : A); if (r.status !== 200) throw new Error('move ' + moves[i] + ' ' + JSON.stringify(r)); } };
const until = async (f, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await sleep(150); } return null; };
const SCHOLAR = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'], FOOL = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
(async () => {
  console.log('the rules');
  const now = Date.UTC(2026, 11, 9, 12);
  let d = Rec.fresh(now);
  ok('a season is a calendar month by default', d.season.start === Date.UTC(2026, 11, 1) && d.season.end === Date.UTC(2027, 0, 1), d.season);
  let ev = Rec.offer(d, { cat: 'brilliant', name: 'ann', val: 2, game: 'g1' }, now);
  ok('the first value sets both the all-time and the season record', ev.length === 2 && d.all.brilliant.val === 2 && d.sea.brilliant.val === 2 && d.all.brilliant.prev === null, ev);
  ok('the same game is never offered twice', Rec.offer(d, { cat: 'brilliant', name: 'ann', val: 9, game: 'g1' }, now).length === 0, d.all.brilliant);
  ok('a tie does not take the record', Rec.offer(d, { cat: 'brilliant', name: 'bob', val: 2, game: 'g2' }, now).length === 0, null);
  ev = Rec.offer(d, { cat: 'brilliant', name: 'bob', val: 3, game: 'g3', at: now + 3600e3 }, now);
  ok('a better value takes it, and keeps who held it before and for how long', ev.length === 2 && d.all.brilliant.name === 'bob' && d.all.brilliant.prev.name === 'ann' && d.all.brilliant.prev.held === 3600e3 && d.hist.all.brilliant.length === 2, d.all.brilliant);
  ok('lower is better for the fastest mate', Rec.offer(d, { cat: 'mate', name: 'ann', val: 4, game: 'm1' }, now).length === 2 && Rec.offer(d, { cat: 'mate', name: 'bob', val: 6, game: 'm2' }, now).length === 0 && Rec.offer(d, { cat: 'mate', name: 'bob', val: 2, game: 'm3' }, now).length === 2, d.all.mate);
  ok('below the minimum nothing counts (2 blunders, a 2-win streak, a 50-point upset)', Rec.offer(d, { cat: 'blunders', name: 'x', val: 2, game: 'b' }, now).length === 0 && Rec.offer(d, { cat: 'streak', name: 'x', val: 2, game: 's' }, now).length === 0 && Rec.offer(d, { cat: 'upset', name: 'x', val: 50, game: 'u' }, now).length === 0, null);
  ok('two readings of one game: the lower one counts', JSON.stringify(Rec.agree([{ cat: 'blunders', name: 'a', val: 5 }, { cat: 'brilliant', name: 'b', val: 2 }], [{ cat: 'blunders', name: 'a', val: 4 }])) === JSON.stringify([{ cat: 'blunders', name: 'a', val: 4 }]), null);
  ok('the season rolls over at its end: the season table empties, the all-time table stays, the old season is kept', !Rec.roll(d, now) && Rec.roll(d, Date.UTC(2027, 0, 1, 0, 0, 1)) && !Object.keys(d.sea).length && d.all.brilliant.val === 3 && d.past[0].recs.brilliant.val === 3 && d.season.no === 2, d.season);
  ok('a season can be a number of days instead', Rec.setLen(d, 7, Date.UTC(2027, 0, 5)) && d.season.end - d.season.start === 7 * 86400e3 && d.season.no === 3 && !Rec.setLen(d, 0, now) && !Rec.setLen(d, 'year', now), d.season);
  const c = Rec.copy('blunders', { name: 'bob', val: 7, prev: { name: 'ann', val: 5 } }, 'all');
  ok('the announcement names the record, the new value and the previous one', c.head === 'NEW SERVER RECORD' && /bob: 7 blunders\. Previous: ann, 5 blunders\./.test(c.text), c);

  console.log('records from real games, announced to everyone once');
  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), C = await su('cat');
  const g1 = await call('create', { color: 'w', tc: { base: 300, inc: 0 } }, A); await call('join', { code: g1.code }, B);
  await play(g1.code, A, B, SCHOLAR);
  const a1 = await until(() => pushed.find((p) => p.data.cat === 'mate'));
  ok('a checkmate in 4 sets the fastest-mate record and everyone on the lobby channel hears it', !!a1 && a1.topic === 'lobby' && a1.data.head === 'NEW SERVER RECORD' && a1.data.name === 'ann' && a1.data.val === 4 && a1.data.prev === null && a1.data.game && a1.data.at > 0, a1 && a1.data);
  const g2 = await call('create', { color: 'w', tc: { base: 300, inc: 0 } }, C); await call('join', { code: g2.code }, B);
  await play(g2.code, C, B, FOOL);
  const a2 = await until(() => pushed.find((p) => p.data.cat === 'mate' && p.data.val === 2));
  ok('mate in 2 breaks it: the announcement has the previous holder and the game to replay', !!a2 && a2.data.name === 'bob' && a2.data.prev.name === 'ann' && a2.data.prev.val === 4 && /Previous: ann, mate in 4 moves/.test(a2.data.text), a2 && a2.data);
  const r = await call('records_get', {}, C);
  const mate = r.all.find((x) => x.cat === 'mate').rec;
  ok('the Hall of Fame has it: holder, value, previous holder, date, how long the old one stood, and the game', mate.name === 'bob' && mate.val === 2 && mate.prev.name === 'ann' && mate.prev.held >= 0 && mate.at > 0 && (await call('game_get', { id: mate.game }, A)).status === 200, mate);
  ok('the season table has it too, and the feed lists the latest breaks', r.sea.find((x) => x.cat === 'mate').rec.val === 2 && r.feed[0].cat === 'mate' && r.season.no >= 1 && r.season.left > 0, r.feed);
  const g3 = await call('create', { color: 'w', tc: { base: 300, inc: 0 } }, A); await call('join', { code: g3.code }, C);
  await play(g3.code, A, C, SCHOLAR); await sleep(1500);
  ok('a slower mate announces nothing', pushed.filter((p) => p.data.cat === 'mate').length === 2, pushed.map((p) => p.data.cat + p.data.val));
  const gid = mate.game, game = await store.get('game:' + gid), n0 = pushed.length;
  await handler.recordsAfterGame(game, null); await handler.recordsAfterGame(game, null);
  ok('offering the same game again (a retry) changes and announces nothing', pushed.length === n0, null);
  ok('games from a private room or pass and play are left out', (await handler.recordsAfterGame({ ...game, id: 'p1', lounge: 'L1', hist: game.hist.slice(0, 2) }, null)).length === 0 && (await handler.recordsAfterGame({ ...game, id: 'p2', local: true }, null)).length === 0, null);

  console.log('two records broken at the same moment');
  const n1 = pushed.length;
  await Promise.all([5, 7, 6, 4].map((v, i) => handler.recordsOffer([{ cat: 'upset', name: ['ann', 'bob', 'cat', 'ann'][i], val: 100 * v, game: 'sim' + i, at: Date.now() }])));
  const up = (await call('records_get', {}, A)).all.find((x) => x.cat === 'upset').rec, ups = pushed.slice(n1).filter((p) => p.data.cat === 'upset');
  ok('the best one stands, whatever order they land in', up.val === 700 && up.name === 'bob', up);
  ok('no announcement twice, and none for a value that was already beaten when it landed', new Set(ups.map((p) => p.data.val)).size === ups.length && ups.some((p) => p.data.val === 700) && ups.every((p) => p.data.val >= 400), ups.map((p) => p.data.val));
  const hist = (await call('records_get', {}, A)).hist.all.upset;
  ok('every holder is in the history, best last-in first', hist[0].val === 700 && hist.every((x, i) => !i || x.val < hist[i - 1].val), hist.map((x) => x.val));

  console.log('engine records need a second, independent Stockfish reading');
  const sg = await store.get('game:' + a1.data.game), rep = Dmg.replay(sg.hist);
  const evA = [20, -800, 800, -800, 800, -800, 800, -800], evB = [20, -800, 800, -800, 800, -800, 20, 20];   // 4 and 3 blunders for ann; 3 for bob
  const n2 = pushed.length;
  await handler.recordsFromStats(sg, rep, evA, ['helper1'], null);
  ok('the first reading sets nothing yet, and the game goes back in the queue for someone else', pushed.length === n2 && (await store.get('mq')).ids.includes(sg.id) && (await store.get('mrecheck:' + sg.id)).exclude[0] === 'helper1', (await store.get('mq')));
  const job1 = await call('stats_job', {}, { ...C, name: 'helper1' });
  ok('the browser that did the first reading is not given the recheck', !job1.job || job1.job.id !== sg.id, job1);
  await handler.recordsFromStats(sg, rep, evB, ['helper1'], await store.get('rcheck:' + sg.id));
  ok('the same browser again does not count as a second reading', pushed.length === n2, null);
  await handler.recordsFromStats(sg, rep, evB, ['helper2'], await store.get('rcheck:' + sg.id));
  const bl = pushed.slice(n2).find((p) => p.data.cat === 'blunders');
  ok('a second browser confirms it, and the lower reading counts (3 blunders, not 4)', !!bl && bl.data.name === 'ann' && bl.data.val === 3 && bl.data.fx === 'blunder', pushed.slice(n2).map((p) => p.data));
  ok('once confirmed it is never offered again', (await handler.recordsFromStats(sg, rep, evA, ['helper3'], await store.get('rcheck:' + sg.id))).length === 0, null);

  console.log('the win-streak record');
  { // a held record extended by its own holder keeps the earlier holder as 'previous' (not 'ann, 3 wins, stood for 1 minute')
    const t = Date.UTC(2026, 11, 9, 12); let e = Rec.fresh(t);
    Rec.offer(e, { cat: 'streak', name: 'bob', val: 3, game: 's1', at: t }, t);
    Rec.offer(e, { cat: 'streak', name: 'ann', val: 4, game: 's2', at: t + 86400e3 }, t);
    Rec.offer(e, { cat: 'streak', name: 'ann', val: 5, game: 's3', at: t + 86400e3 + 60e3 }, t);
    ok('extending your own streak keeps the previous holder and how long theirs stood', e.all.streak.val === 5 && e.all.streak.prev.name === 'bob' && e.all.streak.prev.held === 86400e3, e.all.streak.prev);
    // a record saved the old way (holder as their own previous) is shown with the last different holder
    e.all.streak.prev = { name: 'ann', val: 4, at: t + 86400e3, held: 60e3 };
    const v = Rec.view(e, t).all.find((x) => x.cat === 'streak').rec;
    ok('old records with the holder as their own previous show the real previous holder', v.prev && v.prev.name === 'bob' && v.prev.held === 86400e3, v.prev);
    // games are often counted long after they're played: an older game can beat a newer record
    const o = Rec.fresh(t);
    Rec.offer(o, { cat: 'brilliant', name: 'bob', val: 2, game: 'n1', at: t }, t);
    Rec.offer(o, { cat: 'brilliant', name: 'ann', val: 3, game: 'o1', at: t - 7 * 86400e3 }, t);
    ok('an older game beating a newer record: previous holder kept, no "stood for" (not "1 minute")', o.all.brilliant.prev.name === 'bob' && o.all.brilliant.prev.held === null, o.all.brilliant.prev);
    o.all.brilliant.prev.held = 0;                                   // saved the old way
    ok('a "stood for" of 0 saved before is not shown', Rec.view(o, t).all.find((x) => x.cat === 'brilliant').rec.prev.held === null, null);
  }
  { // the record is checked against everyone's rebuilt streak: private-room wins don't count, and a wrong value is corrected
    const t0 = Date.now() - 3600e3, row = (k, res, priv) => ({ id: 'z' + k, at: t0 + k * 60e3, result: res, moves: 30, ...(priv ? { priv: 1 } : {}) });
    await store.set('games:ann', [row(1, 'win'), row(2, 'win'), row(3, 'win', 1), row(4, 'win', 1), row(5, 'win'), row(6, 'win'), row(7, 'loss')]);
    await store.set('games:bob', [row(1, 'win'), row(2, 'win'), row(3, 'win')]);
    await store.set('games:cat', [row(1, 'loss')]);
    const rr = await store.get('records'); rr.all.streak = { name: 'cat', val: 9, at: t0, game: null, prev: null }; await store.set('records', rr);
    await store.del('recstrkfix'); for (const n of ['ann', 'bob', 'cat']) await store.del('strk:' + n);
    const rg = await call('records_get', {}, A), st = rg.all.find((x) => x.cat === 'streak').rec, ss = rg.sea.find((x) => x.cat === 'streak').rec;
    ok('the win-streak record is corrected from the players\' games, private-room wins left out (ann: 4, not 6 or 9)', st && st.name === 'ann' && st.val === 4, st);
    ok('the season record too', ss && ss.name === 'ann' && ss.val === 4, ss);
  }

  console.log('seasons');
  const raw = await store.get('records'); raw.season.end = Date.now() - 1000; await store.set('records', raw);
  const s2 = await call('records_get', {}, A);
  ok('when a season ends, the season table resets and the all-time records stay', s2.season.no === raw.season.no + 1 && s2.sea.every((x) => !x.rec) && s2.all.find((x) => x.cat === 'mate').rec.val === 2 && s2.past[0].recs.some((x) => x.cat === 'mate'), s2.season);
  ok('only an admin can change the season length', (await call('admin_records_season', { len: 7 }, A)).status === 403 || (await call('admin_records_season', { len: 7 }, A)).status === 401, null);
  await call('admin_claim', { key: 'k' }, C);
  const s3 = await call('admin_records_season', { len: 14 }, C);
  ok('an admin sets a 14-day season: a new season starts now', s3.status === 200 && s3.season.len === 14 && s3.season.left > 13 * 86400e3, s3.season);
  ok('records cannot be written from outside: the routes take no values', !Object.keys(handler).includes('records_set'), null);
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
