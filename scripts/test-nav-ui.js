// Moving around: Back and Forward, the page title and the sidebar highlight, dialogs and the challenge pop-up,
// a double click on Create, and cancelling a game nobody has joined.
// Run: node scripts/test-nav-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = '5307'; process.env.SUPABASE_URL = '';
const BASE = 'http://localhost:5307', log = console.log; console.log = () => {};
require('../server.js'); console.log = log;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`${BASE}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob');
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1280, height: 720 } }), p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); }, A);
  await p.goto(BASE + '/'); await sleep(1200);
  const at = () => p.evaluate(() => ({ view: document.body.dataset.view, url: location.pathname + location.search, title: document.title, on: [...document.querySelectorAll('.side .nav button.on')].map((b) => b.id).join() }));

  await p.click('#navTour'); await sleep(500); let s = await at();
  ok('Tournaments has its own title and is highlighted', s.view === 'tours' && /Tournaments/.test(s.title) && s.on === 'navTour', s);
  await p.click('#navRivals'); await sleep(500);
  await p.evaluate(() => enterProfile('bob')); await sleep(600); s = await at();
  ok('a profile has an address, and nothing is highlighted', s.url === '/?profile=bob' && s.on === '', s);
  await p.goBack(); await sleep(600); s = await at(); ok('Back goes to the page before', s.view === 'rivals' && s.on === 'navRivals', s);
  await p.goBack(); await sleep(600); s = await at(); ok('…and the one before that', s.view === 'tours', s);
  await p.goForward(); await sleep(600); s = await at(); ok('Forward works too', s.view === 'rivals', s);
  await p.goto(BASE + '/?profile=bob'); await sleep(1200); ok('a profile link opens the profile', (await at()).view === 'profile', await at());

  await p.evaluate(() => enterLobby()); await sleep(800);
  await p.click('#join'); ok('Join with no code says so', /code first/.test(await p.textContent('#err')), await p.textContent('#err'));
  await p.evaluate(() => openSkins()); await sleep(200);
  ok('a dialog takes the keyboard', await p.evaluate(() => document.querySelector('#skinModal').contains(document.activeElement)));
  await api('challenge', { to: 'ann', tc: { base: 300, inc: 0 } }, B); await p.waitForSelector('#chatToast.chmid.show', { timeout: 15000 }); await sleep(300);
  ok('a challenge shows above the dialog', await p.evaluate(() => { const b = document.querySelector('#chatToast [data-ch], #chatToast button').getBoundingClientRect(); return document.querySelector('#chatToast').contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); }));
  await p.keyboard.press('Enter'); await sleep(500); ok('Enter in a dialog does not accept it', (await at()).view === 'lobby', await at());
  await p.keyboard.press('Escape'); await sleep(200);
  ok('Escape closes only the pop-up', await p.evaluate(() => !document.querySelector('#chatToast').classList.contains('show') && !document.querySelector('#skinModal').classList.contains('hidden')));
  await p.evaluate(() => document.querySelector('#skinModal').classList.add('hidden'));

  await p.dblclick('#create'); await sleep(1200); const code = await p.evaluate(() => gameCode), mine = (await api('me', {}, A)).mine;
  ok('a double click on Create makes one game', code && mine.length <= 1, mine);
  ok('only a player in it can cancel', (await api('game_cancel', { code }, B)).status === 403);
  const inv = await api('guest_link', { code }, A);
  await p.click('#cancelGame'); await sleep(900); ok('Cancel game goes back home', (await at()).view === 'lobby', await at());
  const j = await api('join', { code }, B); ok('nobody can join it afterwards', j.status === 404, j);
  if (inv.invite) { const g = await api('guest_join', { inv: inv.invite, name: 'gus' }); ok('…nor through its guest link', g.status === 404, g); }
  const c2 = (await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, A)).code; await api('join', { code: c2 }, B);
  const late = await api('game_cancel', { code: c2 }, A); ok('a game with two players cannot be cancelled', late.status === 400, late);
  // a replay that does not exist hides the board; the next game must bring it back
  const board = () => p.evaluate(() => document.querySelector('#game .boardcol').offsetHeight > 100);
  await p.evaluate(() => enterArchive('nosuchgame')); await sleep(700); ok('a broken replay link shows no board', !(await board()));
  await p.evaluate((c) => enterGame(c), c2); await sleep(900); ok('…and the next game has its board', await board());
  // a draw offer answered with a move
  await api('move', { code: c2, from: 52, to: 36 }, A); await api('move', { code: c2, from: 12, to: 28 }, B); await sleep(700);
  await api('draw_offer', { code: c2 }, A); await sleep(700); await api('move', { code: c2, from: 62, to: 45 }, A); await sleep(700);
  ok('my own move leaves my draw offer standing', !/declined/.test(await p.textContent('#chatToast')), await p.textContent('#chatToast'));
  await api('move', { code: c2, from: 1, to: 18 }, B); await sleep(900);
  ok('a draw offer answered with a move says it was declined', /declined/.test(await p.textContent('#chatToast')), await p.textContent('#chatToast'));
  // the Live page's boards: the real position, for a game nobody analyses
  const row = (await api('live_feed', {}, B)).rows.find((r) => r.code === c2); ok('a live game nobody analyses has its board and move number', row && row.moves === 4 && row.board.slice(72, 74) === 'wP', row);
  // Back, then a click elsewhere before the page has opened
  await p.evaluate(() => enterLobby()); await sleep(500);
  await p.route(/r=join/, async (x) => { await sleep(1200); await x.continue(); });
  await p.goBack(); await sleep(200); await p.click('#navLearn'); await sleep(1800); s = await at();
  ok('a click while a game is still opening wins', s.view === 'learn' && !/game=/.test(s.url), s);
  await p.goBack(); await sleep(1800); s = await at(); ok('…and is its own step in the history', /game=/.test(s.url) && s.view === 'game', s);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log(e); process.exit(1); });
