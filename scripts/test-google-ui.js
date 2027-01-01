// The "Continue with Google" button in a browser, with a pretend Google page. Run: node scripts/test-google-ui.js (needs Playwright). SHOTS=<folder> keeps pictures.
const G = require('./fake-google'), { chromium } = require('playwright');
process.env.PORT = process.env.TEST_PORT || String(4430 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; const B = `http://localhost:${process.env.PORT}`, SHOTS = process.env.SHOTS;
require('../server.js'); let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const post = (r, b) => fetch(`${B}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((x) => x.json());
(async () => {
  await new Promise((r) => setTimeout(r, 300)); const br = await chromium.launch(); let who = null, asked = null, ps = [];
  const page = async (o = {}) => { const cx = await br.newContext({ viewport: { width: 1366, height: 820 }, ...o }), p = await cx.newPage(); ps.push(p); p.on('pageerror', (e) => ok('no page error', false, e.message)); await p.route(/jsdelivr|fonts\.g/, (x) => x.abort());
    await p.route('https://accounts.google.com/**', (x) => { asked = new URL(x.request().url()).searchParams; const q = who ? { state: asked.get('state'), id_token: G.sign({ ...who, nonce: asked.get('nonce') }) } : { state: asked.get('state'), error: 'access_denied' }; x.fulfill({ status: 200, contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(asked.get('redirect_uri') + '#' + new URLSearchParams(q))})</script>` }); }); return p; };
  const shot = async (p, n) => { if (SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } }, me = (p) => p.evaluate(() => (JSON.parse(localStorage.getItem('chess:user')) || {}).name);
  const press = async (p, tab) => { await p.click(tab); await p.click('#gooBtn'); };
  try {
    let p = await page(); await p.goto(B + '/'); await p.click('#ctaUp'); await p.waitForSelector('#gooBtn'); ok('the button is on the sign-up form', await p.isVisible('#gooBtn')); await shot(p, 'g1-signup');
    who = { sub: '11', email: 'mia@gmail.com', given_name: 'Mia' }; await p.click('#gooBtn'); await p.waitForSelector('#gooName');
    ok('Google is asked for the right things', asked.get('client_id') === G.ID && asked.get('redirect_uri') === B + '/' && asked.get('response_type') === 'id_token' && asked.get('scope') === 'openid email profile', [...asked]);
    ok('the token is out of the address bar', p.url() === B + '/', p.url()); ok('a username is suggested', (await p.inputValue('#gooName')) === 'Mia' && !(await p.isVisible('#authForm'))); await shot(p, 'g2-name');
    await p.fill('#gooName', 'x'); await p.click('#gooBox [type=submit]'); await p.waitForFunction(() => document.querySelector('#gooErr').textContent); await p.fill('#gooName', 'mia'); await p.click('#gooBox [type=submit]'); await p.waitForSelector('#playcard'); ok('signed up and on the home page', (await me(p)) === 'mia');
    p = await page(); await p.goto(B + '/?game=ABCDE'); await p.waitForSelector('#gooBtn'); await p.click('#gooBtn'); await p.waitForFunction(() => localStorage.getItem('chess:user')); ok('on another device: in with one press', (await me(p)) === 'mia');
    await post('signup', { email: 'tom@gmail.com', password: 'password1', username: 'tom' }); who = { sub: '22', email: 'tom@gmail.com' };
    p = await page(); await p.goto(B + '/'); await press(p, '#ctaIn'); await p.waitForSelector('#gooPw'); ok('an existing account asks for its password', /already has an account/.test(await p.textContent('#gooBox'))); await shot(p, 'g3-link');
    await p.click('[data-goo=reset]'); ok('or a new one', /new password/i.test(await p.textContent('#gooBox h2'))); await p.click('[data-goo=back]'); await p.fill('#gooPw', 'password1'); await p.click('#gooBox [type=submit]'); await p.waitForSelector('#playcard'); ok('connected', (await me(p)) === 'tom');
    await post('signup', { email: 'sue@gmail.com', password: 'password1', username: 'sue' }); who = { sub: '33', email: 'sue@gmail.com' };
    p = await page(); await p.goto(B + '/'); await press(p, '#ctaIn'); await p.click('[data-goo=reset]'); await p.fill('#gooPw', 'brandnew1'); await p.click('#gooBox [type=submit]'); await p.waitForSelector('#recoverBox:not(.hidden)'); ok('a new password shows its recovery code', /-/.test(await p.textContent('#recCode')) && !(await p.isVisible('#gooRow'))); await p.click('#recDone'); await p.waitForSelector('#playcard');
    who = null; p = await page(); await p.goto(B + '/'); await press(p, '#ctaIn'); await p.waitForSelector('#authForm'); await p.waitForSelector('#gooBtn:enabled'); ok('changed your mind at Google: back at the form', (await p.isVisible('#emailIn')) && (await p.textContent('#werr')) === '' && p.url() === B + '/', p.url());
    await p.click('#forgotLink'); ok('not shown while recovering a password', !(await p.isVisible('#gooRow'))); await p.click('#backLink'); await p.click('#tabUp'); await p.click('[data-req=join]'); ok('nor on the request form', !(await p.isVisible('#gooRow')));
    p = await page(); await p.goto(`${B}/#state=abc&id_token=${G.sign({ sub: '11', email: 'mia@gmail.com', nonce: 'x' })}`); await p.waitForSelector('#ctaUp'); await p.waitForTimeout(600); ok("a link with somebody's token signs nobody in", !(await me(p)) && p.url() === B + '/', p.url());
    p = await page({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 Instagram 312.0' }); await p.goto(B + '/'); await p.click('#ctaUp'); await p.waitForSelector('#gooApp'); ok("in Instagram's browser: a hint in place of the button", !(await p.$('#gooBtn')));
  } catch (e) { failed++; console.error(e); await shot(ps.at(-1), 'gx'); }
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
