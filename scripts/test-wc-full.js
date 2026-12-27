// The Candidates start as soon as they are full (16 players), and sign-ups close in the cycle too (banner, page).
// Also: Candidates started early by hand close sign-ups on the next check. Run: node scripts/test-wc-full.js
process.env.PORT = String((process.argv[2] === 'hand' ? 4990 : 4900) + Math.floor(Math.random() * 9));   // the second copy, started below, has its own range
process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const realNow = Date.now; let off = 0; Date.now = () => realNow() + off;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const DAY = 86400e3;
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const P = []; for (let i = 0; i < 17; i++) P.push(await su('pl' + String(i).padStart(2, '0')));
  let w = await api('wc_get', {}, P[0]); const tid = w.cycle.tour;
  if (process.argv[2] === 'hand') {                                   // an admin starts the Candidates early, before they are full
    await api('admin_claim', { key: 'k' }, P[16]);
    for (let i = 0; i < 4; i++) await api('tour_join', { id: tid }, P[i]);
    await api('tour_start', { id: tid }, P[16]);
    off += 31e3; w = await api('wc_get', {}, P[0]);
    ok('started by hand: sign-ups close in the cycle on the next check', w.tour.phase === 'ko' && w.cycle.signupEnd <= Date.now(), [w.tour.phase, w.cycle.signupEnd - Date.now()]);
    console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
  }
  ok('Title Race #1 opens with the Candidates taking sign-ups', w.cycle.phase === 'qualify' && w.tour.phase === 'signup' && w.cycle.signupEnd > Date.now() + 2 * DAY, w.tour);
  for (let i = 0; i < 15; i++) await api('tour_join', { id: tid }, P[i]);
  w = await api('wc_get', {}, P[0]);
  ok('15 of 16: still taking sign-ups', w.tour.phase === 'signup' && w.tour.n === 15, w.tour);
  const last = await api('tour_join', { id: tid }, P[15]);
  ok('the 16th sign-up fills it: the Candidates start at once', last.tour && last.tour.phase === 'ko' && last.tour.players.length === 16 && last.tour.ko.rounds[0].length === 8, last.tour && last.tour.phase);
  w = await api('wc_get', {}, P[0]);
  ok('sign-ups are closed in the cycle too (no "sign-ups close in 3 days")', w.cycle.phase === 'qualify' && w.cycle.signupEnd <= Date.now(), [w.cycle.signupEnd - Date.now()]);
  const me = await api('me', {}, P[0]);
  ok('the main-page banner data says the same', me.wc && me.wc.cycle.signupEnd <= Date.now(), me.wc && me.wc.cycle);
  ok('a 17th player can\'t join any more', !(await api('tour_join', { id: tid }, P[16])).tour || (await api('tour_get', { id: tid }, P[16])).tour.players.length === 16, null);
  const g = await api('tour_get', { id: tid }, P[0]);
  ok('the tournament chat says why it started', g.chat.some((m) => /full \(16 players\)/.test(m.t)), g.chat.map((m) => m.t));
  const hand = require('child_process').spawnSync(process.execPath, [__filename, 'hand'], { encoding: 'utf8' });
  const hl = (hand.stdout || '').split('\n').filter((l) => /✓|✗|got:/.test(l)); hl.forEach((l) => console.log(l));
  if (hand.status && !hl.some((l) => /✗/.test(l))) console.log('  ✗ started by hand: it stopped early\n', (hand.stderr || '').slice(0, 800));
  passed += hl.filter((l) => /✓/.test(l)).length; failed += hl.filter((l) => /✗/.test(l)).length + (hand.status && !hl.some((l) => /✗/.test(l)) ? 1 : 0);
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
