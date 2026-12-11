// Agreed pause: a "Resume" lasts a minute, and the game only restarts while the player who pressed first is still there.
// (Stops: press Resume, wait for the opponent to go offline, then resume onto their clock.)  Run: node scripts/test-resume-expiry.js
process.env.PORT = String(4890 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; delete process.env.STATS_SERVER;
const realNow = Date.now; let off = 0; Date.now = () => realNow() + off;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;

(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob');
  const g = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, A); await api('join', { code: g.code }, B);
  const c = g.code, room = (who) => api('room', { code: c }, who);
  await api('move', { code: c, from: sq('e2'), to: sq('e4') }, A); await api('move', { code: c, from: sq('e7'), to: sq('e5') }, B);
  const pause = async () => { await api('pause_request', { code: c }, A); await api('pause_respond', { code: c, accept: true }, B); };

  await pause();
  let s = await room(A); ok('paused by agreement', s.paused && s.pauseKind === 'mutual', s.paused);
  // 1: both press within the minute, both here: it resumes
  await room(B); let r = await api('unpause', { code: c }, B);
  ok('bob presses Resume: told he is waiting for ann, for a minute', r.waiting === 'ann' && r.ttl === 60000, r);
  s = await room(A); ok('ann sees bob\'s Resume, with its age', s.resumeReady.join() === 'b' && s.resumeAge.b >= 0 && s.resumeAge.b < 5000, [s.resumeReady, s.resumeAge]);
  await api('unpause', { code: c }, A); s = await room(A);
  ok('ann presses within the minute: the game goes on', !s.paused, s.paused);

  // 2: bob presses, then goes away for over a minute: his Resume is gone, ann's press only starts her own
  await api('move', { code: c, from: sq('g1'), to: sq('f3') }, A); await pause();
  await room(B); await api('unpause', { code: c }, B);
  off += 61e3;
  s = await room(A); ok('after a minute bob\'s Resume has expired', s.paused && s.resumeReady.length === 0, s.resumeReady);
  r = await api('unpause', { code: c }, A); s = await room(A);
  ok('ann pressing now does not restart the game: it is her own request', s.paused && s.resumeReady.join() === 'w' && r.waiting === 'bob', [s.paused, s.resumeReady, r]);
  const clockB = s.clock.b; off += 5e3; s = await room(A);
  ok('bob\'s clock is not running', s.clock.b === clockB, [clockB, s.clock.b]);

  // 3: bob presses inside the minute but has left the game page since: no restart either
  off += 61e3; await room(B); await api('unpause', { code: c }, B);       // bob here, presses
  off += 20e3;                                                          // bob closes the tab (no heartbeats); 20 s later
  r = await api('unpause', { code: c }, A); s = await room(A);
  ok('bob pressed 20 s ago but left: ann pressing does not restart onto his clock', s.paused && r.waiting === 'bob', [s.paused, r]);
  await room(B); await api('unpause', { code: c }, B); s = await room(B);
  ok('bob comes back and presses while ann\'s Resume stands: the game goes on', !s.paused, s.paused);

  // no limit on how many times you can ask to pause
  let asked = 0;
  for (let i = 0; i < 5; i++) { const q = await api('pause_request', { code: c }, A); if (q.ok) asked++; await api('pause_respond', { code: c, accept: false }, B); }
  ok('ann can ask to pause 5 times in one game (no limit)', asked === 5, asked);
  // 4: the pause screen counts the minute down
  const { chromium } = require('playwright');
  await api('move', { code: c, from: sq('b8'), to: sq('c6') }, B); await pause();
  await room(B); await api('unpause', { code: c }, B);
  const br = await chromium.launch(), pg = await br.newPage({ viewport: { width: 1280, height: 860 } });
  pg.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); });
  await pg.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await pg.addInitScript((u) => { localStorage.setItem('chess:user', JSON.stringify(u)); localStorage.setItem('chess:help', '0'); }, A);
  await pg.goto(`http://localhost:${PORT}/?game=${c}`); await pg.waitForSelector('#pausedOv:not(.hidden)', { timeout: 10000 }).catch(() => {});
  await sleep(800);
  const t1 = await pg.textContent('#pausedTxt'); await sleep(2100); const t2 = await pg.textContent('#pausedTxt');
  const sec = (t) => +((t.match(/0:(\d\d)/) || [])[1] || -1);
  ok('ann sees "press Resume within 0:5x", counting down', /ready to continue/.test(t1) && sec(t1) >= 50 && sec(t2) <= sec(t1) - 2, [t1, t2]);
  if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT, clip: await (await pg.$('#boardwrap')).boundingBox() });
  await pg.click('#resumeBtn'); await sleep(1500);
  ok('ann presses it: the game goes on', !(await room(A)).paused && await pg.evaluate(() => $('#pausedOv').classList.contains('hidden')));
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
