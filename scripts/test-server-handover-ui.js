// The handover as the new owner sees it: sign up with the invite link, get the crown once, reach the invite link. And the admin's
// two buttons. Run: node scripts/test-server-handover-ui.js (needs Playwright)
const PORT = (process.env.PORT = process.env.TEST_PORT || '4741'); Object.assign(process.env, { SUPABASE_URL: '', SUPABASE_SERVICE_KEY: '', NO_CYCLE_SWEEP: '1', ADMIN_KEY: 'k' });
const { chromium } = require('playwright'), B = `http://localhost:${PORT}`, log = console.log; console.log = () => {}; require('../server.js'); console.log = log;
let passed = 0, failed = 0; const ok = (n, c, g) => { c ? passed++ : failed++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : '\n      got: ' + JSON.stringify(g)); };
const call = async (r, body, who) => (await fetch(`${B}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body) })).json();
const signup = (username, server) => call('signup', { email: username + '@x.io', password: 'password1', username, server });
(async () => {
  await new Promise((r) => setTimeout(r, 300));
  const br = await chromium.launch(), errs = [];
  const open = async (who) => { const c = await br.newContext({ viewport: { width: 1366, height: 860 } }), p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => errs.push(e.message)); await p.route(/fonts\.g|jsdelivr/, (x) => x.abort());
    if (who) { await p.goto(B + '/robots.txt'); await p.evaluate((w) => localStorage.setItem('chess:user', JSON.stringify(w)), who); } return p; };
  const shot = (p, n) => process.env.SHOT && p.screenshot({ path: `${process.env.SHOT}-${n}.png` });
  const adm = await signup('boss'); await call('admin_claim', { key: 'k' }, adm);

  const a = await open({ ...adm, admin: true }); let yes = true;
  a.on('dialog', (d) => (d.type() === 'prompt' ? d.accept('Knight Club') : yes ? d.accept() : d.dismiss()));
  await a.goto(B + '/'); await a.waitForSelector('#navAdmin:not(.hidden)', { state: 'attached' }); await a.click('#userMenuBtn'); await a.click('#navAdmin'); await a.click('#adt-servers'); await a.click('#adNewSrv');
  await a.waitForSelector('#adsrv tr:nth-child(2)'); ok('New server for someone else says the first to sign up owns it', /first to sign up owns it/.test(await a.textContent('#adsrv tr:nth-child(2)')), await a.textContent('#adsrv'));
  await shot(a, 'admin'); const srv = (await call('admin_servers', {}, adm)).servers[1];
  await a.context().grantPermissions(['clipboard-read', 'clipboard-write']); await a.click('[data-act=srvmsg]'); await a.waitForFunction(() => document.querySelector('[data-act=srvmsg]').textContent === 'Copied!');
  { const t = await a.evaluate(() => navigator.clipboard.readText()); ok('Copy message copies the DM, with the server name and its link', t.includes('Knight Club is ready') && t.includes(`\n${B}/?join=${srv.code}\n`), t); }

  const p = await open(); await p.goto(`${B}/?join=${srv.code}`); await p.waitForSelector('#authForm:visible');
  const w = await signup('winner', srv.code); const q = await open(w); await q.goto(B + '/'); await q.waitForSelector('#crownBox[open]');
  for (const t of [250, 450, 700]) { await q.waitForTimeout(t); await shot(q, 'crown' + t); }
  ok('the winner gets the crown, with the server name', (await q.textContent('#crownT')) === 'Knight Club is yours', await q.textContent('#crownBox'));
  await q.click('#crGo'); await q.waitForFunction((c) => document.body.innerText.includes(c) || [...document.querySelectorAll('input')].some((x) => x.value.includes(c)), srv.code);
  ok('the button opens the page with their invite link', !(await q.$('#crownBox')), null); await shot(q, 'owner');
  await q.goto(B + '/'); await q.waitForSelector('#navOwner:not(.hidden)', { state: 'attached' }); await q.waitForTimeout(600); ok('once owned, there is no message to send', !/Copy message/.test((await a.reload(), await a.waitForSelector('#adsrv tr:nth-child(2)', { state: 'attached' }), await a.textContent('#adsrv tr:nth-child(2)'))), null); ok('it comes once', !(await q.$('#crownBox')), null);
  const f = await open(await signup('friend', srv.code)); await f.goto(B + '/'); await f.waitForSelector('#meName:visible'); await f.waitForTimeout(600); ok('a friend who joins later gets none', !(await f.$('#crownBox')), null);

  yes = false; if (!(await a.isVisible('#adNewSrv'))) await a.click('#adt-servers'); await a.click('#adNewSrv'); await a.waitForSelector('#adsrv tr:nth-child(3) [data-act=srvhand]'); yes = true;
  await a.click('#adsrv tr:nth-child(3) [data-act=srvhand]'); await a.waitForSelector('#adsrv tr:nth-child(3) .badge'); ok('a server made earlier can be handed over', (await call('admin_servers', {}, adm)).servers[2].hand === 1, null);
  ok('no page errors', !errs.length, errs); await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('  ✗', e.stack); process.exit(1); });
