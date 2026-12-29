// The admin page's promotional email panel and the unsubscribe page, in the browser. Run: node scripts/test-promo-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = process.env.TEST_PORT || String(4600 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; process.env.RESEND_API_KEY = 'x'; process.env.MAIL_FROM = 'Chess <c@x.io>';
for (const k of ['ANTHROPIC_API_KEY', 'LLAMA_API_KEY', 'GMAIL_SCRIPT_URL', 'BREVO_API_KEY', 'SMTP_USER']) delete process.env[k];
const mails = [], realFetch = global.fetch; global.fetch = async (u, o) => (/resend\.com/.test(String(u)) ? (mails.push(JSON.parse(o.body)), { ok: true, text: async () => '' }) : realFetch(u, o));
const PORT = process.env.PORT, SHOTS = process.env.SHOTS, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const post = (r, b) => realFetch(`http://localhost:${PORT}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((x) => x.json());
(async () => {
  await new Promise((r) => setTimeout(r, 300));
  const r = await post('signup', { email: 'ann@x.io', password: 'password1', username: 'ann' }); await post('signup', { email: 'bob@x.io', password: 'password1', username: 'bob' });
  await store.set('user:ann', { ...(await store.get('user:ann')), admin: true });
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1280, height: 950 } }), p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); });
  await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { if (self === top) localStorage.setItem('chess:user', JSON.stringify(x)); }, { ...r, admin: true });
  const shot = (n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` }), P = (f) => p.evaluate(f);

  console.log('the promotional email panel');
  await p.goto(`http://localhost:${PORT}/?admin=emails`); await p.waitForFunction(() => view === 'admin' && /Send to 2 people/.test((document.querySelector('#pmSend') || {}).textContent), null, { timeout: 15000 });
  const inFrame = () => P(() => document.querySelector('#pmView').shadowRoot.textContent);
  ok('it shows the email as it will arrive, and how many people get it', /Fancy a game/.test(await inFrame()) && /Goes to 2 people/.test(await p.textContent('#pmWho')), null);
  await p.locator('#adPromo').scrollIntoViewIfNeeded(); if (SHOTS) await p.locator('#adPromo').screenshot({ path: SHOTS + '/promo.png' });
  await p.selectOption('#pmTpl', 'daily'); await p.fill('#pm_head', 'Puzzle time'); await p.waitForFunction(() => !document.querySelector('#pmSend').disabled);
  await p.waitForTimeout(700); ok('changes show in the preview', /Puzzle time/.test(await inFrame()), await inFrame());
  // an answer to the old text that arrives after a change must not bring the button back
  await p.route(/admin_promo/, async (x) => { await new Promise((r) => setTimeout(r, 400)); x.continue(); }); await p.fill('#pm_head', 'Puzzle tim'); await p.waitForTimeout(600); await p.fill('#pm_head', 'Puzzle time'); await p.waitForTimeout(400);
  ok('while the count is out of date, Send is off', await p.isDisabled('#pmSend'), null); await p.unroute(/admin_promo/); await p.waitForFunction(() => !document.querySelector('#pmSend').disabled);
  let asked = ''; p.once('dialog', (d) => { asked = d.message(); d.dismiss(); }); await p.click('#pmSend'); await p.waitForTimeout(300);
  ok('it asks first, and "Cancel" sends nothing', /to 2 people/.test(asked) && !mails.length, [asked, mails.length]);
  p.once('dialog', (d) => d.accept()); await p.click('#pmSend'); await p.waitForFunction(() => /^Sent to 2 people/.test(document.querySelector('#pmOut').textContent), null, { timeout: 15000 });
  ok('then it sends to both and says so', mails.length === 2 && mails.every((x) => /Puzzle time/.test(x.html)), mails.length);
  await p.waitForFunction(() => /Nobody left/.test(document.querySelector('#pmWho').textContent));
  ok('and it can not be sent to them again', await p.isDisabled('#pmSend'), null);
  await p.goto(/Stop these emails: (\S+)$/.exec(mails[0].text)[1].replace(/^https?:\/\/[^/]+/, `http://localhost:${PORT}`)); await shot('unsub'); await p.click('button');
  ok('the unsubscribe page works in a browser', /no more of these emails/.test(await p.textContent('h1')), await p.textContent('h1'));
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
