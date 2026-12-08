// Going through earlier games of a match: open a finished game from the match panel, hop between games, return to the live game.
// Run: node scripts/test-match-review-ui.js          (needs Playwright)
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const PORT = 4010 + Math.floor(Math.random() * 9);
const SHOTS = process.env.SHOTS || '';                             // a folder to save screenshots in (optional)
let failed = 0, passed = 0;
const ok = (name, cond, got) => { if (cond) { passed++; console.log('  ✓', name); } else { failed++; console.log('  ✗', name, '\n      got:', JSON.stringify(got)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => {
  const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) });
  return { status: r.status, ...(await r.json()) };
};
const sq = (q) => 'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8;
const MATE = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'];

let srv = null;
process.on('exit', () => { if (srv) srv.kill(); });          // never leave a server behind on the port

(async () => {
  srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, SUPABASE_URL: '' }, stdio: 'ignore' });
  await sleep(800);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const ann = await su('ann'), bob = await su('bob');
  const by = { ann, bob };
  const br = await chromium.launch();
  const open = async (u, viewport) => {
    const ctx = await br.newContext({ viewport });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { if (!/outerHTML/.test(e.message)) { failed++; console.log('  ✗ page error:', e.message); } });
    await page.route(/cdn\.jsdelivr\.net/, (r) => r.abort());
    await ctx.addInitScript((x) => localStorage.setItem('chess:user', JSON.stringify(x)), u);
    return page;
  };
  const shot = (page, name) => SHOTS && page.screenshot({ path: path.join(SHOTS, name + ".png") });
  const A = await open(ann, { width: 1280, height: 860 }), B = await open(bob, { width: 1280, height: 860 });
  await A.goto(`http://localhost:${PORT}/`);
  await A.waitForSelector('#fmtPick');
  await A.click('#fmtPick [data-f="bo3"]');
  await A.click('#tcgrid [data-v="300,0"]');
  await A.click('.colorpick [data-c="w"]');
  await A.click('#create');
  await A.waitForFunction(() => typeof gameCode === 'string' && gameCode.length === 5);
  const code = await A.evaluate(() => gameCode);
  await B.goto(`http://localhost:${PORT}/?game=${code}`);
  await B.waitForFunction(() => snap && snap.players.w && snap.players.b);
  const seats = async () => { const r = await api('room', { code }, ann); return { w: by[r.players.w.name], b: by[r.players.b.name] }; };
  const play = async (ucis) => { const s = await seats(); for (const [i, u] of ucis.entries()) await api('move', { code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, i % 2 ? s.b : s.w); };

  let first = true;
  console.log('between games');
  ok('no game to open before one is played', (await A.$$eval('#mpDots i[data-mg]', (x) => x.length)) === 0 && await A.isHidden('#mpHint'));
  await play(MATE);
  await A.waitForSelector('#over:not(.hidden) #omatch:not(.hidden)');
  await A.waitForSelector("#omatch .omgames [data-mg=\"0\"]");
  ok("the result card lists the game to go through", true);
  await A.waitForFunction(() => document.querySelectorAll('#mpDots i[data-mg]').length === 1);
  ok('the finished game is clickable', await A.isVisible('#mpHint'));
  await A.click(first ? "#omatch [data-mg=\"0\"]" : "#mpDots i[data-mg=\"0\"]"); first = false;
  await A.waitForFunction(() => isArchive() && archive.game && archive.game.moves.length === 7, null, { timeout: 15000 });
  ok('game 1 opens like a normal finished game', /Back to live game/.test(await A.textContent('#leave')), await A.textContent('#leave'));
  ok('the strip lists game 1 and the live game', await A.isVisible('#archmatch') && /Game 1/.test(await A.textContent('#amGames')) && /Live game/.test(await A.textContent('#amGames')), await A.textContent('#amGames'));
  ok('the match panel is hidden in the replay', await A.isHidden('#matchpanel'));
  await shot(A, 'review-1-replay');
  await A.click('#amGames [data-amlive]');
  await A.waitForFunction((c) => gameCode === c && snap && snap.match, code);
  ok('Live game goes back to the match', await A.isHidden('#archmatch') && await A.isVisible('#matchpanel'));

  console.log('during game 2');
  await api('rematch', { code }, ann); await api('rematch', { code }, bob);
  await A.waitForFunction(() => snap && !snap.status.over && snap.match.games.length === 1);
  await play(['e2e4', 'e7e5']);
  await A.click(first ? "#omatch [data-mg=\"0\"]" : "#mpDots i[data-mg=\"0\"]"); first = false;
  await A.waitForFunction(() => isArchive() && archive.game);
  ok('game 1 opens while game 2 is live', true);
  await play(MATE.slice(2));                                       // game 2 finishes while ann is replaying
  await A.click('#leave');
  await A.waitForFunction((c) => gameCode === c && snap && snap.match && snap.match.games.length === 2, code);
  ok('Back returns to the match', true);

  console.log('after the match');
  await A.waitForFunction(() => document.querySelectorAll('#mpDots i[data-mg]').length === 2);
  await A.click('#mpDots i[data-mg="1"]');
  await A.waitForFunction(() => isArchive() && archive.game && archive.game.moves.length === 7, null, { timeout: 15000 });
  ok('game 2 opens (retries while it is saved)', true);
  const btns = await A.$$eval('#amGames button', (x) => x.map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')));
  ok('game 2 is highlighted', btns.length === 3 && /^Game 2.*\*$/.test(btns[1]), btns);
  const g2 = await A.evaluate(() => archive.id);
  await A.click('#amGames button:first-child');
  await A.waitForFunction((id) => isArchive() && archive.game && archive.id !== id, g2);
  ok('the strip hops to game 1', /Game 1.*\*/.test((await A.$$eval('#amGames button.on', (x) => x.map((b) => b.textContent + '*')))[0] || ''));
  await shot(A, 'review-2-hop');
  await A.click('#leave');
  await A.waitForFunction((c) => gameCode === c && snap && snap.match, code);
  ok('back on the match', await A.isVisible('#matchpanel'));

  console.log(`\n${passed} passed, ${failed} failed`);
  await br.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
