// The site poll on the main page: vote once, see the results, change your answer; one vote per account; admins see totals.
// Run: node scripts/test-sitepoll-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4880 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const app = require('../lib/app');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob');
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); }, A);
  app.setSitePoll(null);
  await p.goto(`http://localhost:${PORT}/`); await sleep(1500);
  ok('no poll set: no card on the main page', await p.evaluate(() => $('#sitePoll').classList.contains('hidden')));
  ok('...and nothing to vote on', (await api('poll_vote', { id: 'rooms-2026-12', opt: 0 }, A)).status === 404);
  app.setSitePoll('rooms');                                               // the Rooms poll as it ran
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#sitePoll:not(.hidden) [data-spv]', { timeout: 8000 }).catch(() => {});
  const t = await p.textContent('#sitePoll');
  ok('the poll is on the main page: Rooms is going away, with the three answers', /Rooms is going away/.test(t) && /please keep it/.test(t) && /remove it/.test(t) && /never used it/.test(t), t);
  ok('no results before voting', !(await p.$('#sitePoll .spbar')));
  if (process.env.SHOT) await (await p.$('#sitePoll')).screenshot({ path: process.env.SHOT + '-1.png' });
  await p.click('#sitePoll [data-spv="1"]'); await sleep(500);
  ok('after voting: the results, with my answer marked', (await p.$$('#sitePoll .spbar')).length === 3 && /100% · 1/.test(await p.textContent('#sitePoll .spbar.me')) && /1 vote so far/.test(await p.textContent('#sitePoll')), await p.textContent('#sitePoll'));
  await api('poll_vote', { id: 'rooms-2026-12', opt: 0 }, B);
  await api('poll_vote', { id: 'rooms-2026-12', opt: 0 }, B);
  await p.click('#sitePoll [data-spv="0"]'); await sleep(500);
  ok('changing my answer moves my vote (one vote per account)', /2 votes so far/.test(await p.textContent('#sitePoll')) && /100% · 2/.test(await p.textContent('#sitePoll .spbar.me')), await p.textContent('#sitePoll'));
  if (process.env.SHOT) await (await p.$('#sitePoll')).screenshot({ path: process.env.SHOT + '-2.png' });
  ok('a bad answer is refused', (await api('poll_vote', { id: 'rooms-2026-12', opt: 9 }, B)).status === 400);
  await api('admin_claim', { key: 'k' }, A);
  await p.evaluate(() => enterAdmin()); await sleep(1500);
  ok('admins see the totals in the Admin panel', /2 votes/.test(await p.textContent('#adPoll')) && /I use Rooms, please keep it/.test(await p.textContent('#adPoll')), await p.textContent('#adPoll'));
  // the live poll (Proving Week proposal): shown, five answers, votes recorded under its own id
  app.setSitePoll('proving');
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#sitePoll:not(.hidden) [data-spv]', { timeout: 8000 }).catch(() => {});
  const pt = await p.textContent('#sitePoll');
  ok('Proving Week poll: question, explanation and five answers incl. keeping things as they are', /Proving Week/.test(pt) && /Nothing is decided yet/.test(pt) && (await p.$$('#sitePoll [data-spv]')).length === 5 && /Keep things as they are/.test(pt), pt);
  if (process.env.SHOT) await (await p.$('#sitePoll')).screenshot({ path: process.env.SHOT + '-3.png' });
  await p.click('#sitePoll [data-spv="3"]'); await sleep(500);
  const pv = await api('poll_get', {}, A);
  ok('a vote is recorded on the new poll (my answer, 1 vote), separate from the Rooms poll', pv.poll.id === 'proving-week-2026-12' && pv.poll.mine === 3 && pv.poll.counts.join() === '0,0,0,1,0', pv.poll);
  // the live poll: pause time limit, with a box for players' own ideas
  app.setSitePoll('pause');
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#sitePoll:not(.hidden) #spIdea', { timeout: 8000 }).catch(() => {});
  const qt = await p.textContent('#sitePoll');
  ok('pause poll: question, the idea, five answers and an idea box', /time limit on pauses/.test(qt) && /never come back/.test(qt) && (await p.$$('#sitePoll [data-spv]')).length === 5 && !!(await p.$('#spIdea')), qt);
  ok('the pause poll is the one running', (await api('poll_get', {}, B)).poll.id === 'pause-limit-2026-12');
  await p.fill('#spIdea', 'Let the other player claim a draw after 3 minutes'); await p.click('#sitePoll [type="submit"]'); await sleep(600);
  ok('sending an idea shows it back, with Edit', /claim a draw after 3 minutes/.test(await p.textContent('#sitePoll .spmine')) && !!(await p.$('#sitePoll [data-spi="edit"]')), await p.textContent('#sitePoll'));
  await p.click('#sitePoll [data-spv="3"]'); await sleep(500);
  ok('voting keeps the idea', /claim a draw/.test(await p.textContent('#sitePoll')) && (await api('poll_get', {}, A)).poll.myIdea.length > 10);
  await p.click('#sitePoll [data-spi="edit"]'); await sleep(200);
  ok('Edit opens the box with my idea in it', /claim a draw/.test(await p.inputValue('#spIdea')));
  await sleep(5200);
  await p.fill('#spIdea', 'Claim a draw after 3 minutes, or a win after an emergency pause'); await p.click('#sitePoll [type="submit"]'); await sleep(600);
  ok('the edited idea replaces the old one', /or a win after an emergency pause/.test(await p.textContent('#sitePoll .spmine')));
  ok('too short is refused', (await api('poll_idea', { id: 'pause-limit-2026-12', t: 'no' }, B)).status === 400);
  ok('an idea for an old poll is refused', (await api('poll_idea', { id: 'rooms-2026-12', t: 'something long enough' }, B)).status === 404);
  await api('poll_idea', { id: 'pause-limit-2026-12', t: 'Ban people who abandon paused games' }, B);
  await p.evaluate(() => enterAdmin()); await sleep(1500);
  const ad = await p.textContent('#adPoll');
  ok('admins read every idea, with who wrote it and how they voted', /Players' ideas \(2\)/.test(ad) && /bob/.test(ad) && /Ban people who abandon/.test(ad) && /voted: Fix it another way/.test(ad), ad);
  ok('players never see other people\'s ideas', !(await api('poll_get', {}, B)).poll.ideas);
  if (process.env.SHOT) { await p.evaluate(() => enterLobby()); await sleep(1500); await (await p.$('#sitePoll')).screenshot({ path: process.env.SHOT + '-4.png' }); }
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
