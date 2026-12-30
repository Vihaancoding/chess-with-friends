// The attacks found in the security audit, each tried against the real server: live updates nobody else may hear, no script from a pushed
// message, private and anonymous games staying private, bans, votes, deleted owners, forged move stats and requests that stopped the server.
// Run: node scripts/test-security.js (~25 s, needs Playwright)
process.env.PORT = String(5340 + Math.floor(Math.random() * 40)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; process.env.NO_CYCLE_SWEEP = '1'; process.env.EMERG_MAX_MS = '1500'; process.env.LITE = '1';
process.env.SUPABASE_ANON_KEY = 'left-over'; process.env.STATS_AUDIT = '1'; delete process.env.STATS_SERVER; delete process.env.VERCEL;
const PORT = process.env.PORT, log = console.log; console.log = () => {};
require('../lib/app'); const store = require('../lib/store'), RT = require('../lib/realtime'), net = require('net'), http = require('http'); require('../server.js'); console.log = log;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hdr = (who) => (who ? { 'x-name': who.name, 'x-token': who.token } : {});
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...hdr(who) }, body: JSON.stringify(body || {}) }); return { http: r.status, ...(await r.json().catch(() => ({}))) }; };
const raw = (line) => new Promise((done) => { const s = net.connect(PORT, 'localhost', () => s.write(`${line}\r\nHost: x\r\nConnection: close\r\n\r\n`)); let o = ''; s.on('data', (d) => { o += d; }); s.on('close', () => done(o.split('\r\n')[0])); s.on('error', () => done('')); });
// a listener on the live updates: opens a stream, asks for topics (signed in as who, or not at all), and keeps what arrives
let cn = 0;
async function listen(topics, who, inUrl) {
  const conn = 'sec' + (++cn), got = []; let req;
  await new Promise((up) => { req = http.get(`http://localhost:${PORT}/api/events?conn=${conn}${inUrl ? '&topics=' + topics.join(',') : ''}`, (res) => { res.on('data', (d) => { if (/^event/m.test(d)) got.push(String(d)); }); up(); }); });
  const r = await fetch(`http://localhost:${PORT}/api/events?conn=${conn}&add=${encodeURIComponent(topics.join(','))}`, { method: 'POST', headers: hdr(who) });
  return { got, http: r.status, ok: (await r.json()).ok, close: () => req.destroy() };
}
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const play = async (code, ucis, w, b) => { let i = 0; for (const u of ucis.split(' ')) { await api('move', { code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, i % 2 ? b : w); i++; } };
const TC = { base: 300, inc: 0 };

(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token, topic: r.topic }; };
  const P = {}; for (const n of ['root', 'ann', 'bob', 'cat', 'dan', 'eve', 'fay', 'gus']) P[n] = await su(n);
  const { root, ann, bob, cat, dan, eve, fay, gus } = P; await api('admin_claim', { key: 'k' }, root);

  console.log('requests that stopped the server');
  for (const l of ['GET // HTTP/1.1', 'GET /% HTTP/1.1', 'GET /%00 HTTP/1.1', 'POST //api HTTP/1.1', 'GET http:// HTTP/1.1']) { const r = await raw(l); ok(`${l.slice(0, -9)}: answered, still running`, /^HTTP\/1\.1 [234]\d\d/.test(r) && (await api('config')).http === 200, r); }

  console.log('live updates');
  const cfg = await api('config');
  ok('no key for sending is ever given to a browser', cfg.rt === 'sse' && !cfg.anon && !cfg.url, cfg);
  const L = await api('lounge_create', { name: 'Secret room' }, ann), lt = 'lobby:l-' + L.id;
  await api('lounge_invite', { id: L.id, name: 'bob' }, ann); await api('lounge_reply', { id: L.id, accept: true }, bob); await api('lounge_invite', { id: L.id, name: 'cat' }, ann); await api('lounge_reply', { id: L.id, accept: false }, cat);
  const anon = await listen(['lobby', lt, ann.topic], null, true), forged = await listen(['lobby'], { name: 'ann', token: 'x' }), outsider = await listen(['lobby', lt, ann.topic, 'srv2:lobby'], cat), member = await listen([lt, bob.topic], bob);
  ok('without signing in: nothing', anon.http === 401 && forged.http === 401 && !anon.ok.length, [anon.http, forged.http]);
  ok('signed in: only the own server\'s lobby, not a room they declined, someone\'s private channel or another server', outsider.ok.join() === 'lobby', outsider.ok);
  ok('a member hears their room and their own channel', member.ok.length === 2, member.ok);
  await api('lounge_chat', { id: L.id, text: 'psst' }, ann); await api('chat_send', { text: 'hello all' }, ann); await sleep(150);
  ok('the room\'s chat reaches its member only', member.got.some((x) => /psst/.test(x)) && !outsider.got.some((x) => /psst/.test(x)) && !anon.got.length, [member.got.length, outsider.got.length, anon.got.length]);
  await api('lounge_kick', { id: L.id, name: 'bob' }, ann); member.got.length = 0; await api('lounge_chat', { id: L.id, text: 'bob is gone' }, ann); await sleep(150);
  ok('after being removed they hear nothing more', !member.got.some((x) => /bob is gone/.test(x)), member.got);
  await api('challenge', { to: 'cat', tc: TC }, ann); const inbox = (await api('me', {}, cat)).inbox || [];
  ok('a challenge no longer carries the sender\'s private channel', inbox.length === 1 && !JSON.stringify(inbox).includes(ann.topic) && !inbox[0].fromTopic, inbox);
  const acc = await listen([ann.topic], ann); const ac = await api('accept', { id: inbox[0].id }, cat); await sleep(150);
  ok('and the challenger is still told at once that it was accepted', acc.got.some((x) => x.includes('accepted') && x.includes(ac.code)), acc.got);
  await api('resign', { code: ac.code }, ann); for (const x of [anon, forged, outsider, member, acc]) x.close();

  console.log('private-room games');
  await api('lounge_reply', { id: L.id, accept: true }, bob); await api('lounge_invite', { id: L.id, name: 'dan' }, ann); await api('lounge_reply', { id: L.id, accept: true }, dan);
  await api('challenge', { to: 'dan', tc: TC, lounge: L.id }, ann); const pg = await api('accept', { id: ((await api('me', {}, dan)).inbox || [])[0].id }, dan);
  const annW = pg.snap.players.w.name === 'ann'; await play(pg.code, 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6', annW ? ann : dan, annW ? dan : ann); const spy = await listen(['room:' + pg.code], cat); ok('an outsider can\'t follow one live', !spy.ok.length, spy.ok); spy.close();
  await api('resign', { code: pg.code }, dan); await sleep(400);
  const st = await api('style_games', { name: 'dan' }, cat), own = await api('style_games', { name: 'dan' }, dan);
  ok('the player-style feature leaves them out for others, not for the player', st.games.length === 0 && own.games.length === 1, [st.games.length, own.games.length]);
  ok('so does the public rivalry page', (await api('rivalry_public', { a: 'ann', b: 'dan' }, cat)).http === 404 && (await api('rivalry_public', { a: 'ann', b: 'dan' }, ann)).http === 200, null);
  const jobs = (await api('stats_sync', { tab: 'z', want: 16 }, cat)).jobs || [];
  ok('move counting hands out no names of theirs', jobs.length >= 1 && !JSON.stringify(jobs).match(/"(ann|dan)"/), jobs.map((j) => [j.w, j.b])); await api('stats_sync', { tab: 'z', release: jobs.map((j) => j.id) }, cat);

  console.log('anonymous games');
  await api('mm_join', { tc: TC }, eve); await api('mm_join', { tc: TC }, fay); const ag = (await api('mm_poll', {}, eve)).code || (await api('mm_poll', {}, fay)).code;
  const ew = (await api('room', { code: ag }, eve)).you === 'w', W = ew ? eve : fay, B = ew ? fay : eve; await play(ag, 'e2e4 e7e5 g1f3 b8c6', W, B);
  const s1 = await api('game_shutup', { code: ag, target: fay.name }, eve), s2 = await api('game_shutup', { code: ag, target: 'gus' }, eve);
  ok('SHUT UP answers the same for the opponent and a stranger', s1.http === 403 && s1.error === s2.error, [s1, s2]);
  await api('fair_report', { code: ag, what: 'a layer over the board' }, fay);
  await api('pause_request', { code: ag }, eve); await api('pause_respond', { code: ag, accept: true }, fay); const up = await api('unpause', { code: ag }, eve);
  ok('resuming after a pause doesn\'t name them', up.waiting === 'your opponent', up); await api('unpause', { code: ag }, fay); await api('presence', { code: ag }, eve);
  await api('room', { code: ag }, eve); await api('unpause', { code: ag }, eve); await api('unpause', { code: ag }, fay);
  await api('pause_emergency', { code: ag }, fay); await api('unpause', { code: ag }, fay);
  const es = await api('room', { code: ag }, eve); ok('nor does the game itself: fair-play notice and emergency pause included', es.http === 200 && es.fw && !/"fay"/.test(JSON.stringify(es)), [es.fw, es.emergAsk]);
  const lob = await listen(['lobby'], gus); const le = await api('live_eval', { code: ag, role: 'verify', res: [] }, gus); await sleep(100);
  ok('and it is never announced to the lobby', le.http === 409 && !lob.got.length, [le, lob.got]); lob.close();
  const sp = await listen(['room:' + ag], gus); ok('nor open to listeners', !sp.ok.length, sp.ok); sp.close();

  console.log('the emergency pause ends by itself');
  const g = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, bob); await api('join', { code: g.code }, gus); await play(g.code, 'e2e4 e7e5', bob, gus);
  await api('pause_emergency', { code: g.code }, bob); const p1 = await api('room', { code: g.code }, gus); await sleep(2600); const p2 = await api('room', { code: g.code }, gus);
  ok('the clocks run again from when the time was up', p1.paused && !p2.paused && p1.clock.w - p2.clock.w > 700 && p1.clock.w - p2.clock.w < 2300, [p1.clock, p2.clock, p2.paused]);
  ok('the opponent is asked about it, and it can\'t be taken again', p2.emergAsk && p2.emergAsk.dur === 1500 && (await api('pause_emergency', { code: g.code }, bob)).http === 400, p2.emergAsk);
  ok('and the game goes on', (await api('move', { code: g.code, from: sq('g1'), to: sq('f3') }, bob)).http === 200, null);
  { let k = 0; for (const u of ['b8c6', 'f1c4', 'g8f6']) await api('move', { code: g.code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, k++ % 2 ? bob : gus); }
  await api('resign', { code: g.code }, bob); await sleep(300);

  console.log('forged move stats');
  const J = async (who, tab) => (await api('stats_sync', { tab, want: 16 }, who)).jobs || [], fin = async (who, tab, j, f) => { let r = { done: false }, n = j; for (let k = 0; k < 8 && !r.done; k++) { r = (await api('stats_sync', { tab, done: [{ id: n.id, res: n.need.map((i) => ({ i, s: f(i) })) }] }, who)).results[0]; if (r.next) n = r.next; else break; } return r; };
  const other = async () => (await api('stats_board', {}, root)).rows.filter((x) => ['bob', 'gus'].includes(x.name)).length, find = (l) => l.find((j) => [j.w, j.b].includes('bob') && [j.w, j.b].includes('gus'));
  let j = find(await J(cat, 'c')); ok('a score no engine would give is refused', /possible/.test((await api('stats_submit', { tab: 'c', id: j.id, res: [{ i: 1, s: 9000 }] }, cat)).error || ''), null);
  j = find(await J(cat, 'c2')) || j; const f1 = await fin(cat, 'c2', j, (i) => (i % 2 ? 900 : -900));
  ok('one account\'s numbers don\'t count by themselves', f1.done && (await other()) === 0, [f1, await other()]);
  ok('and it can\'t confirm them itself', !find(await J(cat, 'c3')), null);
  const au = find(await J(dan, 'd')), f2 = await fin(dan, 'd', au, () => 0);
  ok('a second account that disagrees throws them out', au.need.length <= 8 && f2.again && (await other()) === 0, [au && au.need, f2]);
  const j3 = find(await J(eve, 'e')), f3 = await fin(eve, 'e', j3, () => 0), j4 = find(await J(fay, 'f')), f4 = await fin(fay, 'f', j4, () => 0);
  ok('two that agree make the game count', f3.done && f4.done && !f4.again && (await other()) === 2, [f3, f4, await other()]);

  console.log('bans');
  const old = async (n, x) => { const u = await store.get('user:' + n); await store.set('user:' + n, { ...u, ...x }); };
  const fl = await api('admin_fair_flag', { name: 'gus' }, root), v0 = await api('fair_vote', { id: fl.id, opt: 'perm' }, cat); await old('cat', { created: Date.now() - 9 * 86400e3 }); const v1 = await api('fair_vote', { id: fl.id, opt: 'warn' }, cat); await old('cat', { w: 10 });
  ok('a fresh account, or one that never plays, has no vote on a ban', v0.http === 403 && v1.http === 403 && (await api('fair_vote', { id: fl.id, opt: 'warn' }, cat)).http === 200, [v0, v1]);
  const lb = await listen(['lobby'], gus), bn = await api('admin_fair_decide', { id: fl.id, act: 'perm' }, root), me = await api('me', {}, gus); await api('chat_send', { text: 'after the ban' }, ann); await sleep(150);   // 'me': the page that explains the ban
  ok('a ban cuts their open live updates at once', bn.http === 200 && lb.ok.length === 1 && !lb.got.some((x) => /after the ban/.test(x)), [bn, lb.got]); lb.close();
  const open = []; for (const [r, b] of [['me', {}], ['mm_poll', {}], ['create', { tc: TC }]]) open.push((await api(r, b, gus)).http);
  ok('a banned account stays out right after the page told it so', open.slice(1).every((x) => x === 403) && me.http === 200, open);
  ok('and hears no live updates', (await listen(['lobby'], gus)).http === 403, null);

  console.log('deleted accounts');
  await api('admin_server_new', { name: 'Club' }, root); const sv = (await api('admin_servers', {}, root)).servers.find((x) => x.name === 'Club'); await api('admin_move', { name: 'fay', to: sv.id }, root); await api('admin_server_edit', { id: sv.id, owner: 'fay' }, root);
  ok('(fay owns a server)', (await api('owner_server', {}, fay)).http === 200, null);
  await api('admin_delete', { name: 'fay' }, root); const again = await api('signup', { email: 'evil@x.io', password: 'password1', username: 'fay', server: sv.code });
  ok('signing up with a deleted owner\'s name doesn\'t give their server', again.http === 200 && (await api('owner_server', {}, again)).http === 403, again.error);
  await api('admin_delete', { name: 'dan' }, root); const dan2 = await su('dan');
  ok('nor a deleted player\'s rooms or private games', dan2.token && !((await api('games', { name: 'dan' }, dan2)).games || []).some((x) => x.priv) && (await api('lounge_get', { id: L.id }, dan2)).http === 403, null);

  console.log('in the browser: a pushed message can\'t run script');
  const { chromium } = require('playwright'), br = await chromium.launch(), pg2 = await br.newPage({ viewport: { width: 1366, height: 860 } });
  await pg2.addInitScript((u) => { if (!localStorage.getItem('chess:user')) localStorage.setItem('chess:user', JSON.stringify(u)); window.__hit = []; }, cat);
  const ext = []; pg2.on('request', (q) => { if (/supabase|jsdelivr/.test(q.url())) ext.push(q.url()); });
  await pg2.goto(`http://localhost:${PORT}/`); await pg2.waitForSelector('#lobby:not(.hidden)'); await pg2.waitForFunction(() => document.querySelector('#rtDot').classList.contains('on'), null, { timeout: 8000 });
  ok('live updates are on, without any outside service', !ext.length, ext);
  const X = (n) => `<img src=x onerror="window.__hit.push('${n}')">`, now = Date.now();
  const push = async (ev, d, n) => { await RT.publish(n || 'lobby', ev, d); await sleep(350); };
  await push('sbreak', { id: 'x', victim: 'zz', breaker: 'yy', head: 'h', tail: '', level: X('level'), len: X('len') });
  await push('record', { cat: 'streak', fx: 'fire', head: 'h', title: 't', name: 'ann', val: 6, prev: { name: 'bob', val: X('prev') }, at: now });
  await push('ping', { why: 'tourstrike', name: 'cup', left: X('left') }, cat.topic);
  await push('ping', { why: 'challenge', ch: { id: X('id'), from: 'bob', fromElo: X('elo'), tc: TC, ts: now, place: { k: X('k'), of: X('of') } } }, cat.topic);
  await push('showdown', { type: 'invite', sd: { id: 's', a: 'cat', b: 'bob', n: X('n') } }, 'lobby');
  await push('kingfall', { now, until: now + 60000, king: null, ev: { id: 'k1', type: 'kingslayer', by: 'a', fallen: 'b', heir: 'c', streak: X('streak'), heirStreak: X('heir') } });
  await sleep(5200); ok('none of the values ran', (await pg2.evaluate(() => window.__hit)).length === 0, await pg2.evaluate(() => window.__hit));
  await api('chat_send', { text: 'live line' }, ann); ok('real live messages still arrive', await pg2.waitForFunction(() => /live line/.test(document.body.textContent), null, { timeout: 3000 }).then(() => true, () => false), null);
  await br.close();

  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
