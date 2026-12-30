// Guest-first play in two real browsers, one per player: the landing page, the invite link, three games with the running score,
// Keep this rivalry, the club preview, creating the club, and the friend joining later. Run: node scripts/test-guest-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4600 + Math.floor(Math.random() * 90)); process.env.SUPABASE_URL = ''; process.env.SUPABASE_SERVICE_KEY = '';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const BASE = `http://localhost:${PORT}`;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (p, name) => process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : null;

async function open(br, name) {
  const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log(`  ✗ page error (${name}):`, e.message); });
  await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript(() => localStorage.setItem('chess:help', '0'));
  p.on('dialog', (d) => d.accept());
  return p;
}
const sq = (s) => (8 - +s[1]) * 8 + 'abcdefgh'.indexOf(s[0]);
const moves = (p) => p.evaluate(() => (snap ? snap.moves.length : -1));
async function mv(p, uci) {
  const n = await moves(p);
  await p.click(`#board [data-sq="${sq(uci.slice(0, 2))}"]`); await p.click(`#board [data-sq="${sq(uci.slice(2, 4))}"]`);
  for (let i = 0; i < 40 && (await moves(p)) === n; i++) await sleep(100);
}
async function waitMoves(p, n) { for (let i = 0; i < 60 && (await moves(p)) < n; i++) await sleep(100); }
const FOOL = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];                   // black mates in two: quick games
const LONG = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8c5', 'c1g5', 'd7d6'];   // ten plies, then White resigns
async function playLine(white, black, line) {
  for (let i = 0; i < line.length; i++) { const p = i % 2 ? black : white; await mv(p, line[i]); await waitMoves(i % 2 ? white : black, i + 1); }
}
const text = (p, sel) => p.textContent(sel).then((t) => t.replace(/\s+/g, ' ').trim());
const visible = (p, sel) => p.isVisible(sel);

(async () => {
  await sleep(300);
  const brA = await chromium.launch(), brB = await chromium.launch();            // two separate browsers: nothing is shared
  const A = await open(brA, 'Alex'), B = await open(brB, 'Sam');

  console.log('landing page');
  await A.goto(BASE + '/'); await sleep(600);
  ok('wordmark and tagline', /Chess\./.test(await text(A, '.glogo')) && /Play your friends\.\s*No sign-up needed\./.test(await text(A, '.gtag')), await text(A, '#gland'));
  ok('the logo is two overlapping tiles', (await A.$$('.glogo svg rect')).length === 2);
  ok('one name box and a big button', (await text(A, '#gStart')) === 'Play a friend now' && await visible(A, '#gName'));
  ok('small Log in and Sign up links', (await text(A, '.glinks')).includes('Log in') && (await text(A, '.glinks')).includes('Sign up'));
  ok('the account forms are tucked away until asked for', !(await visible(A, '#authPanel')));
  const bgImg = await A.evaluate(() => [...document.querySelectorAll('#gland, #gland *, #welcome')].map((e) => getComputedStyle(e).backgroundImage).filter((x) => x !== 'none'));
  ok('no gradients on the landing page', bgImg.length === 0, bgImg);
  await A.click('#ctaIn'); await sleep(200);
  ok('Log in opens the normal form', await visible(A, '#authPanel') && await visible(A, '#emailIn'));
  await A.reload(); await sleep(500);
  await shot(A, '1-landing');
  await A.click('#gStart'); await sleep(200);
  ok('a name is needed', /Pick a name/.test(await text(A, '#gErr')));

  console.log('Alex starts a game');
  await A.fill('#gName', 'Alex'); await A.click('#gStart'); await sleep(1200);
  ok('Alex lands on the board with the link to send', await visible(A, '#board') && /Send this link to your friend/.test(await text(A, '#gSide')), await text(A, '#gSide'));
  const link = await text(A, '#gLinkTxt');
  ok('the link is written out, with a Copy button', /\/\?play=[\w-]+$/.test(link) && await visible(A, '#gCopy'), link);
  const code = await A.evaluate(async () => (await api('guest_rivalry')).code);
  const body = await text(A, 'body');
  ok('the game code is nowhere on the page or in the address', !body.includes(code) && !A.url().includes(code), A.url());
  ok('no sidebar for a guest', !(await visible(A, 'nav.side')));
  await shot(A, '2-host');

  console.log('Sam opens the link in another browser');
  await B.goto(link); await sleep(800);
  ok('"Alex invited you"', /Alex invited you/.test(await text(B, '#guest')), await text(B, '#guest'));
  await shot(B, '3-invite');
  await B.fill('#gjName', 'Sam'); await B.click('#gjForm button'); await sleep(1500);
  ok('Sam plays at once, with no account', await visible(B, '#board') && !(await visible(B, 'nav.side')));
  ok('the code is not in Sam\'s address either', !B.url().includes(code), B.url());
  for (let i = 0; i < 30 && !/Alex vs Sam/.test(await text(A, '#gSide')); i++) await sleep(200);
  ok('Alex sees Sam arrive: the running score is beside the board', /Alex vs Sam/.test(await text(A, '#gSide')) && /Alex 0–0 Sam/.test(await text(A, '#gSide')), await text(A, '#gSide'));

  console.log('game 1: Sam mates Alex');
  await playLine(A, B, FOOL); await sleep(1500);
  ok('both get the rivalry card with the score at once (not 0–0)', /Alex 0–1 Sam/.test(await text(A, '#gOver')) && /Sam 1–0 Alex/.test(await text(B, '#gOver')), [await text(A, '#gOver'), await text(B, '#gOver')]);
  ok('it lists the game: who won, how, in how many moves', /Sam won/.test(await text(A, '#gOver .glist')) && /checkmate/.test(await text(A, '#gOver .glist')) && /2 moves/.test(await text(A, '#gOver .glist')), await text(A, '#gOver .glist'));
  ok('…and when the rivalry is deleted', /deleted in 7 days/.test(await text(A, '#gOver')));
  await shot(A, '4-over');

  console.log('games 2 and 3: rematches as guests');
  await A.click('#gOver [data-g=rematch]'); await sleep(2800);
  ok('after one tap: waiting for the other, who sees the request', /Waiting for Sam/.test(await text(A, '#gOver')) && /Alex wants a rematch/.test(await text(B, '#gOver')), [await text(A, '#gOver'), await text(B, '#gOver')]);
  await B.click('#gOver [data-g=rematch]'); await sleep(1500);
  for (let i = 0; i < 15 && !/Game 2 of 3/.test(await text(A, '#gSide')); i++) await sleep(100);   // the score beside the board is refreshed every 2.5 s
  ok('game 2 starts for both, Sam with White', !(await visible(A, '#gOver')) && !(await visible(B, '#gOver')) && /Game 2 of 3/.test(await text(A, '#gSide')), await text(A, '#gSide'));
  await playLine(B, A, FOOL); await sleep(1500);
  ok('game 2: Alex mates Sam, 1–1', /Alex 1–1 Sam/.test(await text(A, '#gOver')) && /Sam 1–1 Alex/.test(await text(B, '#gOver')), await text(A, '#gOver'));
  await A.click('#gOver [data-g=rematch]'); await B.click('#gOver [data-g=rematch]'); await sleep(1500);
  await playLine(A, B, LONG); await sleep(300);
  await A.click('#resign'); await sleep(1800);
  ok('game 3: Sam wins by resignation, 1–2', /Alex 1–2 Sam/.test(await text(A, '#gOver')) && /resignation/.test(await text(A, '#gOver .glist')), await text(A, '#gOver'));
  ok('three games are listed and there is no fourth', (await A.$$('#gOver .glist li')).length === 3 && (await A.$$('#gOver [data-g=rematch]')).length === 0, await text(A, '#gOver'));

  console.log('Keep this rivalry');
  await shot(A, '5-over3');
  await A.click('#gOver [data-g=keep]'); await sleep(1500);
  ok('Alex sees the club before it exists', /Alex & Sam's Club/.test(await text(A, '#guest h1')), await text(A, '#guest'));
  const prev = await text(A, '#guest');
  ok('a 2-row leaderboard with W and L', (await A.$$('#guest .gtable tbody tr')).length === 2 && /Sam.*2.*1/.test(await text(A, '#guest .gtable')), await text(A, '#guest .gtable'));
  ok('the match history is Match #1 to #3', /Match #1/.test(prev) && /Match #2/.test(prev) && /Match #3/.test(prev));
  ok('the last game\'s Damage Report is there', await visible(A, '#guest .dmgcd'), prev.slice(0, 300));
  ok('three reasons', (await A.$$('#guest .greasons li')).length === 3 && /Keep the record/.test(prev) && /Rematch in one tap/.test(prev) && /one code/.test(prev));
  await shot(A, '6-preview');
  for (let i = 0; i < 20 && !/Alex wants to keep this rivalry/.test(await text(B, '#gOver')); i++) await sleep(500);
  ok('Sam sees "Alex wants to keep this rivalry"', /Alex wants to keep this rivalry/.test(await text(B, '#gOver')), await text(B, '#gOver'));
  await shot(B, '7-sam-wants');

  console.log('creating the club');
  await A.click('#gMake'); await sleep(300);
  ok('the club name and username are filled in', (await A.inputValue('#gmClub')) === "Alex & Sam's Club" && (await A.inputValue('#gmUser')) === 'Alex');
  await A.fill('#gmClub', 'Alex & Sam FC'); await A.fill('#gmUser', 'AlexC'); await A.fill('#gmEm', 'alex@x.io'); await A.fill('#gmPw', 'short');
  await A.click('#gmForm button[type=submit]'); await sleep(200);
  ok('a short password is refused before anything happens', /at least 8/.test(await text(A, '#gmErr')));
  A.on('console', (m) => { if (process.env.DEBUG) console.log('   [A console]', m.type(), m.text()); });
  await A.fill('#gmPw', 'password1'); await A.click('#gmForm button[type=submit]'); await sleep(900);
  if (process.env.DEBUG) console.log('   [A body]', (await text(A, 'body')).slice(0, 400), await A.evaluate(() => !!document.querySelector('#gAnim')));
  ok('the animation plays: both names, a board, the club name', await visible(A, '#gAnim'));
  await shot(A, '8-anim-a'); await sleep(1500); await shot(A, '8-anim-b');
  for (let i = 0; i < 40 && !(await A.$('#gInv')); i++) await sleep(250);
  ok('the invite code and the one-time recovery code are shown', /^[A-Z0-9]{6}$/.test(await text(A, '#gInv')) && /^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/.test(await text(A, '#gRec')), await text(A, '#guest'));
  await shot(A, '9-codes');
  const inviteCode = await text(A, '#gInv');
  await A.click('#gGo'); await sleep(2500);
  ok('then a new game waiting in the club, with the sidebar and the real username', await visible(A, '#board') && await visible(A, 'nav.side') && /AlexC/.test(await text(A, '#top') + await text(A, '#bottom')), await text(A, '#status'));
  ok('the rivalry score came with them', /Alex & Sam FC|AlexC/.test(await text(A, 'body')));
  await shot(A, '10-club-game');

  console.log('Sam joins');
  for (let i = 0; i < 20 && !/made/.test(await text(B, '#gOver')); i++) await sleep(500);
  const card = await text(B, '#gOver');
  ok('Sam\'s card: "<name> made <club>. Your 2–1 is saved there"', /AlexC made Alex & Sam FC\. Your 2–1 is saved there/.test(card), card);
  await shot(B, '11-join-card');
  await B.fill('#gjEm', 'sam@x.io'); await B.fill('#gjPw', 'password1'); await B.click('#gJoin button[type=submit]'); await sleep(1500);
  ok('Sam gets his codes', /^[A-Z0-9]{6}$/.test(await text(B, '#gInv')) && (await text(B, '#gInv')) === inviteCode, await text(B, '#guest'));
  await B.click('#gGo'); await sleep(2500);
  ok('and is seated in the waiting game against AlexC', await visible(B, '#board') && /AlexC/.test(await text(B, '#top') + await text(B, '#bottom')) && /Sam/.test(await text(B, '#top') + await text(B, '#bottom')), await text(B, '#status'));
  for (let i = 0; i < 30 && !/Sam/.test(await text(A, '#top') + await text(A, '#bottom')); i++) await sleep(300);
  ok('AlexC sees Sam arrive', /Sam/.test(await text(A, '#top') + await text(A, '#bottom')));

  await brA.close(); await brB.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
