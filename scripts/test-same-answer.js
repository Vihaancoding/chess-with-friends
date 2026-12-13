// Unchanged answers: a client that names the tag of the answer it holds (x-have) gets an empty 204 when the answer would
// be the same, and the full answer with a new tag (x-v) as soon as anything in it changes. No x-have: exactly as before.
// Also: no Server-Timing header unless asked for (x-timing), so every answer is a little smaller.
// Run: node scripts/test-same-answer.js
process.env.PORT = 5030 + Math.floor(Math.random() * 40); process.env.NO_CYCLE_SWEEP = '1'; process.env.SUPABASE_URL = '';
require('../server.js');
let pass = 0, fail = 0;
const ok = (c, m, got) => { c ? pass++ : fail++; console.log((c ? '✓ ' : '✗ ') + m + (c || got === undefined ? '' : '  got: ' + JSON.stringify(got))); };
const raw = (r, b, w, h) => fetch(`http://localhost:${process.env.PORT}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(w ? { 'x-name': w.name, 'x-token': w.token } : {}), ...(h || {}) }, body: JSON.stringify(b || {}) });
const api = async (r, b, w) => (await raw(r, b, w)).json();
(async () => {
  await new Promise((r) => setTimeout(r, 400));
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const a = await su('ann'), b = await su('bob');
  const plain = await raw('me', {}, a);
  ok(plain.status === 200 && !plain.headers.get('x-v'), 'no x-have: a normal answer, no tag');
  ok(!plain.headers.get('server-timing'), 'no Server-Timing header by default');
  ok(!!(await raw('me', {}, a, { 'x-timing': '1' })).headers.get('server-timing'), 'Server-Timing when asked for');
  const r1 = await raw('me', {}, a, { 'x-have': '' }), tag = r1.headers.get('x-v'), j1 = await r1.json();
  ok(r1.status === 200 && /^[\w-]{12}$/.test(tag || '') && j1.user && j1.user.name === 'ann', 'first ask: the answer and its tag', tag);
  const r2 = await raw('me', {}, a, { 'x-have': tag });
  ok(r2.status === 204 && r2.headers.get('x-v') === tag && (await r2.text()) === '', 'same answer: an empty 204 with the same tag');
  ok((await raw('me', {}, a, { 'x-have': 'xxxxxxxxxxxx' })).status === 200, 'a wrong tag: the full answer');
  await api('chat_send', { text: 'hello there' }, b);
  const r3 = await raw('me', {}, a, { 'x-have': tag }), j3 = await r3.json();
  ok(r3.status === 200 && r3.headers.get('x-v') !== tag && j3.chat.some((m) => m.text === 'hello there'), 'something changed: the new answer with a new tag');
  ok((await raw('me', {}, b, { 'x-have': tag })).status === 200, "another player's tag never matches my answer");
  const e = await raw('profile', { name: 'nobody-here' }, a, { 'x-have': '' });
  ok(e.status >= 400 && !e.headers.get('x-v'), 'errors are never tagged', e.status);
  const t = await raw('tour_list', {}, a, { 'x-have': '' }), tt = t.headers.get('x-v');
  ok(t.status === 200 && (!tt || (await raw('tour_list', {}, a, { 'x-have': tt })).status === 204), 'works on other polled routes too (tour_list)');
  const w1 = await raw('wc_get', {}, a, { 'x-have': '' }), wt = w1.headers.get('x-v'), wj = await w1.json();
  await new Promise((r) => setTimeout(r, 30));
  const w2 = await raw('wc_get', {}, a, { 'x-have': wt });
  ok(typeof wj.now === 'number' && w2.status === 204 && +w2.headers.get('x-now') > wj.now, "an answer that only differs by the server's clock (now): 204 plus x-now", [w2.status, w2.headers.get('x-now'), wj.now]);
  {   // the lobby answer carries what the page shows: no W/L/D on leaderboard rows, no duplicate blitz board
    const { code } = await api('create', { tc: { base: 180, inc: 0 }, color: 'w' }, a); await api('join', { code }, b);
    for (const [i, [f, t]] of [[52, 36], [12, 28], [62, 45], [1, 18]].entries()) await api('move', { code, from: f, to: t, ply: i }, i % 2 ? b : a);
    await api('resign', { code }, b);
    let m = null; for (let i = 0; i < 40 && !(m && m.leaderboards.blitz.length); i++) { m = await api('me', {}, a); await new Promise((r) => setTimeout(r, 50)); }
    const row = m.leaderboards.blitz[0] || {};
    ok(row.name && row.r && row.n === 1 && !('w' in row) && !('l' in row) && !('d' in row) && !('leaderboard' in m), 'leaderboard rows: name, rating, games only', row);
  }
  ok(!!plain.headers.get('content-length') && !plain.headers.get('transfer-encoding'), 'answers carry Content-Length (not chunked)');
  // the page: the second identical question is answered from its copy
  const { chromium } = require('playwright'), br = await chromium.launch(), pg = await br.newPage(), st = [];
  pg.on('response', (r) => { if (/r=wc_get/.test(r.url())) st.push(r.status()); });
  await pg.addInitScript((u) => localStorage.setItem('chess:user', JSON.stringify(u)), a);
  await pg.goto(`http://localhost:${process.env.PORT}/`);
  await pg.waitForFunction(() => typeof view !== 'undefined' && view === 'lobby');
  const [p1, p2] = await pg.evaluate(async () => { const x = await api('wc_get'); await new Promise((r) => setTimeout(r, 20)); const y = await api('wc_get'); return [x, y]; });
  ok(st.slice(-1)[0] === 204 && p2.ok && p2.status === 200 && JSON.stringify({ ...p1, now: 0 }) === JSON.stringify({ ...p2, now: 0 }) && p2.now > p1.now, 'api(): a 204 gives back the same answer, with the fresh clock', st);
  const p3 = await pg.evaluate(async () => { const x = await api('me'); x.chat.push({ junk: 1 }); return api('me'); });
  ok(!p3.chat.some((m) => m.junk), "changing an answer never changes the kept copy");
  await br.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
