// Server stability under concurrent requests: shared records changed at the same moment keep every change, a double accept
// starts one game, broken request bodies are 4xx (never 500 or a hang), and live-update connections are cleaned up correctly.
// Run: node scripts/test-stability-server.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; process.env.ADMIN_KEY = 'k'; process.env.NO_CYCLE_SWEEP = '1';
process.env.DEV_DB_LATENCY_MS = '3';                    // every database call waits a little, so concurrent requests really interleave
const { EventEmitter } = require('events');
const handler = require('../lib/app'), store = require('../lib/store'), RT = require('../lib/realtime');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const resOf = (resolve) => ({ setHeader() {}, on() {}, writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b || '{}'); } catch {} resolve({ ...j, status: this.code }); } });
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, resOf(resolve)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const su = async (n, email) => { const r = await call('signup', { email: email || n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token, status: r.status, error: r.error }; };
const TC = { base: 300, inc: 0 };

(async () => {
  console.log('leaderboard');
  const names = ['aa', 'bb', 'cc', 'dd', 'ee', 'ff', 'gg', 'hh', 'ii', 'jj'];
  const us = await Promise.all(names.map((n) => su(n)));
  ok('ten sign-ups at once all succeed', us.every((u) => u.token), us.map((u) => u.status));
  const lb = await store.get('lb');
  ok('every one of them is on the leaderboard', names.every((n) => lb[n]), Object.keys(lb));
  const lobby = await call('me', {}, us[0]);
  const listed = (lobby.online || []).map((x) => x.name);
  ok('the version field never shows up as a player', lobby.status === 200 && names.every((n) => listed.includes(n)) && !listed.includes('v') && !JSON.stringify(lobby).includes('"name":"v"'), listed);

  console.log('sign-up races');
  const twins = await Promise.all([su('Twin', 't1@x.io'), su('twin', 't2@x.io'), su('TWIN', 't3@x.io')]);
  const won = twins.filter((t) => t.token);
  ok('one name, three sign-ups at once: exactly one account', won.length === 1 && twins.filter((t) => t.status === 409).length === 2, twins.map((t) => t.status));
  const me = won[0] && await call('me', {}, won[0]);
  ok('and that account still works', me && me.status === 200 && me.user && me.user.name === won[0].name, me);
  const sameMail = await Promise.all([su('mailx', 'same@x.io'), su('mailz', 'same@x.io')]);
  ok('one email, two sign-ups at once: one account', sameMail.filter((t) => t.token).length === 1, sameMail.map((t) => t.status));
  const loser = ['mailx', 'mailz'].find((n) => !sameMail.find((t) => t.name === n && t.token));
  ok('the losing name is free again', !(await store.get('user:' + loser)), loser);

  console.log('challenges');
  const [A, B, C, D] = us;
  const sent = await Promise.all([A, B, C].map((x) => call('challenge', { to: D.name, tc: TC }, x)));
  ok('three challenges to one player at once are all sent', sent.every((r) => r.status === 200 && r.id), sent);
  const ping = await call('ping', {}, D);
  ok('and all three are in their inbox', ping.inbox.length === 3 && ['aa', 'bb', 'cc'].every((n) => ping.inbox.some((c) => c.from === n)), ping.inbox);
  const fromA = ping.inbox.find((c) => c.from === 'aa');
  const acc = await Promise.all([call('accept', { id: fromA.id }, D), call('accept', { id: fromA.id }, D)]);
  ok('accepting twice at once (double click, two tabs) starts one game', acc.filter((r) => r.code).length === 1 && acc.filter((r) => r.status === 404).length === 1, acc.map((r) => r.status));
  const code = acc.find((r) => r.code).code;
  const after = await call('ping', {}, D);
  ok('the other challenges are still waiting', after.inbox.length === 2, after.inbox);
  const fromB = after.inbox.find((c) => c.from === 'bb');
  await Promise.all([call('decline', { id: fromB.id }, D), call('cancel', {}, C)]);
  const left = await call('ping', {}, D);
  ok('a decline and a cancel at the same moment both land', left.inbox.length === 0, left.inbox);
  const outA = await call('ping', {}, A), outB = await call('ping', {}, B);
  ok('the challengers see accepted / declined', outA.outbox && outA.outbox.status === 'accepted' && outA.outbox.code === code && outB.outbox && outB.outbox.status === 'declined', [outA.outbox, outB.outbox]);

  console.log('presence');
  const W = (await call('room', { code }, A)).players.w.name === 'aa' ? A : D, Bk = W === A ? D : A;
  await store.del('pres:' + code);
  for (let i = 0; i < 3; i++) {
    await Promise.all([call('room', { code }, W), call('room', { code }, Bk), call('room', { code }, B), call('room', { code }, C)]);
    await sleep(60);                                     // the presence write runs after the response
    const p = await store.get('pres:' + code);
    ok('both players and both spectators polling at once are all marked present (' + (i + 1) + ')', p && p.w && p.b && p.spec && p.spec.bb && p.spec.cc, p);
    await sleep(3100);                                   // stamps are refreshed at most every 3 s
  }

  console.log('broken requests');
  const raw = (body) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=challenge', headers: { 'x-name': A.name, 'x-token': A.token }, body }, resOf(resolve)));
  for (const [what, body] of [['broken JSON', '{"to":'], ['null', null], ['the string "null"', 'null'], ['an array', '[1,2]'], ['a number', '5']]) {
    const r = await raw(body);
    ok(`a body of ${what} is a 4xx, not a server error`, r.status >= 400 && r.status < 500, r);
  }
  const streamed = (chunks, opts = {}) => new Promise((resolve) => {
    const req = new EventEmitter(); req.method = 'POST'; req.url = '/api?r=challenge'; req.headers = { 'x-name': A.name, 'x-token': A.token }; req.destroy = () => {};
    const t = setTimeout(() => resolve({ status: 'hang' }), 3000);
    handler(req, resOf((r) => { clearTimeout(t); resolve(r); }));
    setImmediate(() => { for (const c of chunks) req.emit('data', Buffer.from(c)); if (opts.abort) req.emit('aborted'); else if (!opts.noEnd) req.emit('end'); });
  });
  ok('an oversized body is answered 413 at once (it used to hang until the 9.5 s guard)', (await streamed(['{"to":"' + 'x'.repeat(20000) + '"}'], { noEnd: true })).status === 413, null);
  ok('an aborted upload is answered, not left hanging', (await streamed(['{"to":'], { abort: true })).status === 400, null);
  ok('a normal streamed body still works', (await streamed([JSON.stringify({ to: 'nobody-here' })])).status === 404, null);

  console.log('live-update connections (local streams)');
  if (RT.mode !== 'sse') ok('sse mode', false, RT.mode);
  else {
    const timers = []; const realST = global.setTimeout;
    global.setTimeout = (fn, ms, ...a) => { if (ms === 30000) { const t = { fn, cleared: false }; timers.push(t); return t; } return realST(fn, ms, ...a); };
    const realCT = global.clearTimeout; global.clearTimeout = (t) => { if (t && t.fn) t.cleared = true; else realCT(t); };
    const fakeRes = () => { const r = new EventEmitter(); r.writeHead = () => {}; r.write = () => true; r.end = () => r.emit('ended'); return r; };
    const open = (conn) => { const req = new EventEmitter(); req.method = 'GET'; req.url = `/api/events?conn=${conn}`; req.headers = {}; const res = fakeRes(); RT.sseHandler(req, res); return { req, res }; };
    const add = (conn) => { const req = new EventEmitter(); req.method = 'POST'; req.url = `/api/events?conn=${conn}&add=lobby`; req.headers = { 'x-name': us[0].name, 'x-token': us[0].token }; return RT.sseHandler(req, fakeRes()); };
    const base = RT.stats().conns;
    const s1 = open('c1'); await add('c1'); const s2 = open('c1');        // a reconnect on the same conn replaces the first stream
    s1.req.emit('close');                                // the first stream's close arrives after the reconnect
    for (const t of timers) if (!t.cleared) t.fn();      // 30 s pass
    ok('a reconnect keeps its topics after the old stream closes', RT.stats().conns === base + 1 && RT.stats().topics >= 1, RT.stats());
    s2.req.emit('close'); for (const t of timers) if (!t.cleared) t.fn();
    ok('the conn is cleaned up 30 s after its last stream closes', RT.stats().conns === base, RT.stats());
    for (let i = 0; i < 50; i++) await add('junk' + i);
    for (const t of timers) if (!t.cleared) t.fn();
    ok('topic changes for conns with no stream do not stay in memory', RT.stats().conns === base, RT.stats());
    global.setTimeout = realST; global.clearTimeout = realCT;
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
