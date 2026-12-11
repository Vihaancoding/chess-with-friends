// Play reminders: a pop-up on any page that keeps nudging you to play the games waiting for you. Most pressing first
// (an opponent already in the room), words that change each time, Later waits 30 minutes, never during a game.
// Run: node scripts/test-nudge-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4910 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), C = await su('cat');
  const c = await api('tour_create', { name: 'Nudge cup', tc: { base: 300, inc: 0 }, cfg: { kind: 'rr' }, join: false }, A); const id = c.tour.id;
  for (const p of [A, B, C]) await api('tour_join', { id }, p);
  await api('tour_start', { id }, A);
  const n = await api('nudge_get', {}, A);
  ok('the server lists ann\'s waiting tournament match', n.tours.length === 1 && n.tours[0].id === id && /bob|cat/.test(n.tours[0].opp) && !n.title, n);

  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await p.addInitScript((u) => { localStorage.setItem('chess:user', JSON.stringify(u)); localStorage.setItem('chess:help', '0'); }, A);
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)'); await sleep(1200);
  const pop = () => p.evaluate(() => { const t = $('#chatToast'); return { show: t.classList.contains('show'), mid: t.classList.contains('chmid'), txt: t.innerText, cy: (() => { const r = t.getBoundingClientRect(); return Math.round(r.top + r.height / 2 - innerHeight / 2); })() }; });
  const fire = async () => { await p.evaluate(() => hideChatToast()); await p.evaluate(() => nudgeTick(true)); await sleep(500); return pop(); };
  let s = await fire();
  ok('a centred pop-up nudges ann to play her match', s.show && s.mid && Math.abs(s.cy) < 20 && /vs (bob|cat)|is next|is ready|ready when you are/i.test(s.txt) && /Play now/.test(s.txt) && /Later/.test(s.txt), s);
  const t1 = s.txt; s = await fire();
  ok('the next reminder uses different words', s.show && s.txt !== t1, [t1, s.txt]);
  ok('it says how many more games are waiting (none here)', !/more game/.test(s.txt), s.txt);
  // an opponent waiting in the room jumps to the front, with its own words
  const fx = n.tours[0].fx, opp = n.tours[0].opp, O = opp === 'bob' ? B : C;
  await api('tour_play', { id, fx }, O);
  s = await fire();
  ok(`${opp} is in the room: the pop-up says they're waiting`, new RegExp(`${opp} is waiting for you`).test(s.txt) && /Join the game|Play now/.test(s.txt), s.txt);
  // Later: no reminder for 30 minutes on its own (the timer path, not forced)
  await p.click('#chatToast [data-ngo="later"]'); await sleep(300);
  const st = await p.evaluate(() => JSON.parse(localStorage.getItem('chess:nudge')));
  ok('Later closes it and waits 30 minutes', !(await pop()).show && st.until - Date.now() > 29 * 60e3, st);
  await p.evaluate(() => nudgeTick()); await sleep(500);
  ok('...the regular check stays quiet meanwhile', !(await pop()).show);
  // Play goes straight to the game
  s = await fire(); await p.click('#chatToast [data-ngo="play"]'); await sleep(1800);
  const g = await p.evaluate(() => ({ view, code: gameCode }));
  ok('Play / Join takes ann into the match', g.view === 'game' && g.code && g.code !== 'ARCHIVE', g);
  await p.evaluate(() => nudgeTick(true)); await sleep(500);
  ok('never during a game', !(await pop()).show);
  // watching someone else's game: the reminder still comes
  const D = await su('dan'), E = await su('eve'), sq = (q) => 'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8;
  const wg = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, D); await api('join', { code: wg.code }, E);
  await api('move', { code: wg.code, from: sq('e2'), to: sq('e4') }, D); await api('move', { code: wg.code, from: sq('e7'), to: sq('e5') }, E);
  await p.evaluate((c) => watchLive(c), wg.code); await sleep(1500);
  const sp = await p.evaluate(() => [view, snap && snap.you]);
  await p.evaluate(() => nudgeTick(true)); await sleep(600);
  ok('while watching a game, the reminder still shows', sp[0] === 'game' && sp[1] === 's' && (await pop()).show, [sp, await pop()]);
  if (process.env.SHOT) { await p.evaluate(() => enterLobby()); await sleep(1000); await p.evaluate(() => nudgeTick(true)); await sleep(600); await p.screenshot({ path: process.env.SHOT }); }
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
