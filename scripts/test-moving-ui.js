// Moving to a new address: the old site (netlify.toml sends every path to public/moving.html) passes you to the same
// page on the new one and takes your sign-in along, so you arrive signed in. The new site takes it only from the old
// address, only when nobody is signed in there, and only if the server accepts it.
// Run: node scripts/test-moving-ui.js (needs Playwright). "Old" is 127.0.0.1, "new" is localhost: two origins, one server.
const { chromium } = require('playwright');
process.env.PORT = String(4720 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; process.env.NO_CYCLE_SWEEP = '1'; process.env.NO_BW_METER = '1';
process.env.RESEND_API_KEY = 'x'; process.env.MAIL_FROM = 'Chess <c@x.io>';
const mails = [], realFetch = global.fetch;
global.fetch = async (url, o) => { if (/resend\.com/.test(String(url))) { const b = JSON.parse(o.body); mails.push({ to: b.to[0], text: b.text }); return { ok: true, text: async () => '' }; } return realFetch(url, o); };
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const fs = require('fs'), path = require('path');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OLD = `http://127.0.0.1:${PORT}`, NEW = `http://localhost:${PORT}`;
const api = async (route, body) => { const r = await fetch(`${NEW}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const moving = fs.readFileSync(path.join(__dirname, '../public/moving.html'), 'utf8').replace(/var NEW = '[^']*'/, `var NEW = '${NEW}'`);
const main = fs.readFileSync(path.join(__dirname, '../public/main.js'), 'utf8').replace(/const HANDOFF_FROM = \[[^\]]*\]/, `const HANDOFF_FROM = ['${OLD}']`);
(async () => {
  await sleep(300);
  const A = await api('signup', { email: 'mo@x.io', password: 'password1', username: 'mover' }), B = await api('signup', { email: 'st@x.io', password: 'password1', username: 'stayer' });
  ok('the page points at the new address by default', /var NEW = 'https:\/\/[\w.-]+'/.test(fs.readFileSync(path.join(__dirname, '../public/moving.html'), 'utf8')), null);
  const br = await chromium.launch();
  const open = async (oldUser, newUser) => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); });
    await ctx.route(/fonts\.g|jsdelivr/, (x) => x.abort());
    await ctx.route(/\/moving\.html/, (x) => x.fulfill({ contentType: 'text/html', body: moving }));
    await ctx.route(/\/main\.js$/, (x) => x.fulfill({ contentType: 'text/javascript', body: main }));
    await ctx.addInitScript(([o, n, oldH]) => {
      localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0');
      const u = location.host === oldH ? o : n;
      if (u && !sessionStorage.getItem('seeded')) { localStorage.setItem('chess:user', JSON.stringify(u)); sessionStorage.setItem('seeded', '1'); }
    }, [oldUser, newUser, `127.0.0.1:${PORT}`]);
    return p;
  };
  console.log('signed in on the old address');
  let p = await open({ name: A.name, token: A.token, topic: A.topic, srv: A.srv });
  await p.goto(`${OLD}/moving.html?tours`); await p.waitForURL(`${NEW}/**`, { timeout: 10000 }); await p.waitForSelector('#tours:not(.hidden), #lobby:not(.hidden)', { timeout: 10000 });
  ok('you land on the same page at the new address', p.url().startsWith(`${NEW}/`) && /tours/.test(p.url()), p.url());
  ok('signed in, as you', (await p.evaluate(() => user && user.name)) === 'mover', await p.evaluate(() => user && user.name));
  ok('the sign-in is gone from the address bar', !p.url().includes('handoff') && !p.url().includes(A.token), p.url());
  ok('and it is saved for next time', JSON.parse(await p.evaluate(() => localStorage.getItem('chess:user'))).token === A.token, null);
  console.log('safety');
  p = await open({ name: A.name, token: 'wrong-token' });
  await p.goto(`${OLD}/moving.html`); await p.waitForURL(`${NEW}/**`); await p.waitForSelector('#welcome:not(.hidden)', { timeout: 10000 });
  ok('a sign-in the server refuses is not used: the sign-in page', !(await p.evaluate(() => localStorage.getItem('chess:user'))), null);
  p = await open({ name: A.name, token: A.token }, { name: B.name, token: B.token, topic: B.topic, srv: B.srv });
  await p.goto(`${OLD}/moving.html`); await p.waitForURL(`${NEW}/**`); await p.waitForSelector('#lobby:not(.hidden)', { timeout: 10000 });
  ok('already signed in on the new address: you stay who you are', (await p.evaluate(() => user.name)) === 'stayer', await p.evaluate(() => user.name));
  p = await open(null);
  await p.goto(`${NEW}/#handoff=${encodeURIComponent(JSON.stringify({ name: A.name, token: A.token }))}`); await p.waitForSelector('#welcome:not(.hidden)', { timeout: 10000 });
  ok('a sign-in link from anywhere else is ignored', !(await p.evaluate(() => localStorage.getItem('chess:user'))) && !p.url().includes('handoff'), p.url());
  p = await open(null);
  await p.goto(`${OLD}/moving.html?game=ABC`); await p.waitForURL(`${NEW}/**`);
  ok('not signed in on the old address: just the same page at the new one', p.url().startsWith(`${NEW}/?game=ABC`) && !p.url().includes('handoff'), p.url());
  console.log('the sign-in link in an email to everyone');
  const store = require('../lib/store'); const au = await store.get('user:mover'); await store.set('user:mover', { ...au, admin: true });
  await fetch(`${NEW}/api?r=admin_email_all`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-name': A.name, 'x-token': A.token }, body: JSON.stringify({ subject: 'Moved', text: 'Hi {name}: {link}' }) });
  const link = ((mails.find((m) => m.to === 'st@x.io') || {}).text || '').match(/https?:\/\/\S+/);
  p = await open(null);
  await p.goto(link[0].replace(/^https?:\/\/[^/]+/, NEW)); await p.waitForSelector('#lobby:not(.hidden)', { timeout: 10000 });
  ok('opening it: the site, already signed in as that player', (await p.evaluate(() => user && user.name)) === 'stayer' && !p.url().includes('signin'), p.url());
  p = await open(null);
  await p.goto(link[0].replace(/^https?:\/\/[^/]+/, NEW)); await p.waitForSelector('#welcome:not(.hidden)', { timeout: 10000 });
  ok('a second time: the sign-in page, saying why', /expired or was already used/.test(await p.textContent('#werr')), await p.textContent('#werr'));
  console.log('sign-in links in the admin panel (no email)');
  p = await open({ name: A.name, token: A.token, topic: A.topic, srv: A.srv }, { name: A.name, token: A.token, topic: A.topic, srv: A.srv });
  await p.goto(`${NEW}/`); await p.waitForSelector('#lobby:not(.hidden)'); await p.evaluate(() => enterAdmin('players')); await p.waitForSelector('#slMake');
  await p.click('#slMake'); await p.waitForSelector('#slList [data-slcopy]', { timeout: 8000 });
  const rows = await p.$$eval('#slList .row', (xs) => xs.map((x) => [x.querySelector('b').textContent, x.querySelector('input').value]));
  ok('a link for each player, ready to copy as a message', rows.length === 2 && rows.map((r) => r[0]).join() === 'mover,stayer' && rows.every((r) => /\?signin=/.test(r[1])), rows);
  await p.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await p.click('#slList [data-slcopy="1"]'); await sleep(300);
  const clip = await p.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  ok('Copy message: a friendly message with that player\'s link', /^Hi stayer!/.test(clip) && clip.includes(rows[1][1]), clip);
  const q = await open(null);
  await q.goto(rows[1][1].replace(/^https?:\/\/[^/]+/, NEW)); await q.waitForSelector('#lobby:not(.hidden)', { timeout: 10000 });
  ok('the link opens the site signed in as that player', (await q.evaluate(() => user && user.name)) === 'stayer', null);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
