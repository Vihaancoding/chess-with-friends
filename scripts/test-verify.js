// Email verification: new accounts confirm their email before using the site; old accounts and sites without email are
// unaffected; the link works once, on any device; resend is rate limited; the page continues by itself once confirmed.
// Run: node scripts/test-verify.js   (the browser part needs Playwright)
process.env.PORT = String(4680 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
process.env.VERIFY_EMAIL = '1';                                          // on without an email service: the link is printed
const links = []; const origLog = console.log;
console.log = (...a) => { const m = /\?verify=([\w-]+)/.exec(a.join(' ')); if (m) links.push(m[1]); };
require('../server.js');
const store = require('../lib/store'), { chromium } = require('playwright');
const PORT = process.env.PORT;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; origLog('  ✓', n); } else { failed++; origLog('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
(async () => {
  await sleep(300);
  origLog('the server');
  let r = await api('signup', { email: 'newbie@example.com', password: 'password1', username: 'newbie' });
  const N = { name: r.name, token: r.token };
  ok('a new account is unverified, with a hint of the address (not the whole address)', r.unverified === true && r.emailHint === 'ne••••@example.com', r);
  ok('a confirmation link was sent', links.length === 1);
  ok('until confirmed, the site refuses everything else', (await api('me', {}, N)).status === 403 && (await api('ping', {}, N)).status === 403 && (await api('create', { tc: { base: 300, inc: 0 } }, N)).status === 403);
  ok('...but it can check and resend', (await api('verify_status', {}, N)).verified === false && (await api('verify_resend', {}, N)).ok);
  ok('resend is limited to once a minute', (await api('verify_resend', {}, N)).status === 429 && links.length === 2);
  ok('signing in again still works (and says it is unverified)', (await api('resume', N)).unverified === true);
  ok('a wrong link is refused', (await api('verify_email', { token: 'nope' })).status === 400);
  r = await api('verify_email', { token: links[0] });
  ok('the link confirms the account (no sign-in needed: it works on any device)', r.ok && r.name === 'newbie', r);
  ok('then the site works', (await api('me', {}, N)).status === 200 && (await api('verify_status', {}, N)).verified === true && !(await api('resume', N)).unverified);
  ok('a link works once', (await api('verify_email', { token: links[0] })).status === 400);
  const old = { name: 'oldtimer', email: 'old@example.com', salt: 'x', hash: 'y', token: 'tok-old', elo: 1200, w: 0, l: 0, d: 0, created: 1, srv: '1' };
  await store.set('user:oldtimer', old);
  ok('accounts made before verification existed are not affected', (await api('me', {}, { name: 'oldtimer', token: 'tok-old' })).status === 200);
  process.env.VERIFY_EMAIL = '';
  r = await api('signup', { email: 'nomail@example.com', password: 'password1', username: 'nomail' });
  ok('a site with no email service: new accounts are verified at once (no way to send a link)', !r.unverified && (await api('me', {}, { name: r.name, token: r.token })).status === 200, r);
  process.env.VERIFY_EMAIL = '1';

  origLog('the browser');
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; origLog('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await p.goto(`http://localhost:${PORT}/`); await sleep(800);
  await p.fill('#nameIn', 'fresh'); await p.fill('#emailIn', 'fresh@example.com'); await p.fill('#passIn', 'password1');
  const srv = await p.$('#srvIn'); if (srv && await srv.isVisible()) await p.fill('#srvIn', '');
  await p.click('#go'); await sleep(1200);
  if (await p.isVisible('#recDone')) { await p.click('#recDone'); await sleep(800); }
  ok('after signing up: the "Confirm your email" screen, with the masked address', await p.isVisible('#verifyBox') && (await p.textContent('#vfEmail')) === 'fr•••@example.com', await p.textContent('#vfEmail'));
  if (process.env.SHOT) await (await p.$('#welcome .panel')).screenshot({ path: process.env.SHOT });
  await p.click('#vfDone'); await sleep(600);
  ok('"I\'ve confirmed it" before confirming says so', /Not confirmed yet/.test(await p.textContent('#vfMsg')));
  const tab = await ctx.newPage(); await tab.goto(`http://localhost:${PORT}/?verify=${links[links.length - 1]}`); await sleep(1500);
  ok('opening the link (another tab here; could be a phone): confirmed and straight in', await tab.evaluate(() => view) === 'lobby', await tab.evaluate(() => view));
  await sleep(5800);
  ok('the first tab notices by itself and continues to the site', await p.evaluate(() => view) === 'lobby' && !(await p.isVisible('#verifyBox')), await p.evaluate(() => view));
  const ctx2 = await br.newContext(); const q = await ctx2.newPage(); await q.goto(`http://localhost:${PORT}/?verify=${links[links.length - 1]}`); await sleep(1200);
  ok('a used link on a signed-out device explains itself', /expired or was already used/.test(await q.textContent('#werr')), await q.textContent('#werr'));
  await br.close();
  origLog(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
