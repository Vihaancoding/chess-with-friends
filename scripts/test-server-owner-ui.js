// The server owner's page in the browser: "My server" in the menu for the owner only, the page with the server's
// name, code and players, muting a player, and the admin's Set owner button. Run: node scripts/test-server-owner-ui.js
const { chromium } = require('playwright');
process.env.PORT = String(4520 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const PORT = process.env.PORT, SHOT = process.env.SHOT, origLog = console.log; console.log = () => {}; require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return r.json(); };
(async () => {
  await sleep(300);
  const su = async (n, server) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n, server }); return { name: r.name, token: r.token }; };
  const adm = await su('boss'); await api('admin_claim', { key: 'k' }, adm);
  const mk = await api('admin_server_new', { name: 'Club' }, adm), code = (await api('admin_servers', {}, adm)).servers.find((x) => x.id === mk.id).code;
  const own = await su('olivia', code), pl = await su('pete', code);
  await api('admin_server_edit', { id: mk.id, owner: 'olivia' }, adm);
  const br = await chromium.launch();
  const open = async (who) => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); p.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'pete' : undefined));
    await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await ctx.addInitScript((x) => localStorage.setItem('chess:user', JSON.stringify(x)), { ...who, srv: who === adm ? '1' : mk.id, ns: who === adm ? '' : 'srv' + mk.id + ':' });
    await p.goto(`http://localhost:${PORT}/`); await sleep(2500); return p;
  };
  const O = await open(own);
  ok('the owner has My server in the menu', !(await O.$eval('#navOwner', (e) => e.classList.contains('hidden'))), null);
  await O.click('#userMenuBtn'); await O.click('#navOwner'); await O.waitForSelector('#owPlayers table');
  const txt = await O.textContent('#owner');
  ok('the page shows the server, its code and its players', /Club/.test(txt) && /Join code/.test(txt) && /pete/.test(txt), txt.slice(0, 300));
  await O.click('[data-owmute="pete"]'); await sleep(600);
  ok('muting a player shows it', /muted/.test(await O.textContent('#owPlayers')), null);
  await O.selectOption('[data-owout="pete"]', '24'); await O.waitForSelector('[data-ow="back"]');
  ok('a time-out shows, with a button to end it', /time-out until/.test(await O.textContent('#owPlayers')), null);
  await O.fill('#owAnnIn', 'Final on Friday'); await O.click('#owAnn button'); await O.waitForFunction(() => /posted the announcement/.test(document.querySelector('#owLog').textContent), null, { timeout: 5000 });
  ok('what she did is listed', /gave pete a time-out/.test(await O.textContent('#owLog')), await O.textContent('#owLog'));
  await O.fill('#owFind', 'zz'); ok('finding a player filters the list', /Nobody matches/.test(await O.textContent('#owPlayers')), null); await O.fill('#owFind', '');
  if (SHOT) await O.screenshot({ path: SHOT + '-owner.png', fullPage: true });
  const P = await open(pl);
  ok('a player has no My server', await P.$eval('#navOwner', (e) => e.classList.contains('hidden')), null);
  const A = await open(adm);
  await A.click('#userMenuBtn'); await A.click('#navAdmin'); await A.click('#adt-servers'); await A.waitForSelector('[data-act="srvowner"]');
  ok('the admin sees who owns each server', /Owner: olivia/.test(await A.textContent('#adsrv')), null);
  await A.click('[data-act="srvpage"]'); await A.waitForSelector('#owSet .owset'); ok("the admin opens the owner's page", /an owner gets for this server/.test(await A.textContent('#owSrv')), await A.textContent('#owSrv'));
  if (SHOT) await A.screenshot({ path: SHOT + '-admin.png' });
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
