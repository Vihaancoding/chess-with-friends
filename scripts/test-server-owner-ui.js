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
  const own = await su('olivia', code), pl = await su('pete', code), quinn = await su('quinn', code);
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
  ok('a suspension shows, with a button to lift it', /suspended until/.test(await O.textContent('#owPlayers')), null);
  await O.fill('#owAnnIn', 'Final on Friday'); await O.click('#owAnn button'); await O.waitForFunction(() => /posted the announcement/.test(document.querySelector('#owLog').textContent), null, { timeout: 5000 });
  ok('what she did is listed', /suspended pete/.test(await O.textContent('#owLog')), await O.textContent('#owLog'));
  await O.fill('#owFind', 'zz'); ok('finding a player filters the list', /Nobody matches/.test(await O.textContent('#owPlayers')), null); await O.fill('#owFind', '');
  if (SHOT) await O.screenshot({ path: SHOT + '-owner.png', fullPage: true });
  ok('no games: the week says so', /No games in the last 7 days/.test(await O.textContent('#owWeek')), await O.textContent('#owWeek'));
  await O.click('[data-ow="chatlock"]'); await O.waitForFunction(() => /Only you and your helpers/.test(document.querySelector('#owSet').textContent)); ok('she locks the chat', true);
  await api('owner_suspend', { name: 'pete', hours: 0 }, own); await api('owner_mute', { name: 'pete', muted: false }, own);
  const Q = await open(quinn); ok('a player sees it is locked', await Q.$eval('#chatIn', (e) => e.disabled && /locked/.test(e.placeholder)), await Q.$eval('#chatIn', (e) => e.placeholder));
  { const tc = { base: 300, inc: 0 }; for (const [a, b] of [[pl, quinn], [quinn, pl], [pl, quinn]]) { const g = await api('create', { tc, color: 'w' }, a); await api('join', { code: g.code }, b); for (const [w, from, to, n] of [[a, 52, 36, 0], [b, 12, 28, 1]]) await api('move', { code: g.code, from, to, n }, w); await api('resign', { code: g.code }, quinn); } }
  require('../lib/app').weekMem.clear(); await sleep(400); await O.reload(); await O.waitForSelector('#owCard', { timeout: 15000 }); await O.waitForFunction(() => /games this week/.test(document.querySelector('#owPlayers').textContent));
  ok('the card is drawn, and players show how much they play', /3 games this week\. Player of the week: pete/.test(await O.getAttribute('#owCard', 'aria-label')) && /3 games this week/.test(await O.textContent('#owPlayers')), [await O.getAttribute('#owCard', 'aria-label'), await O.textContent('#owPlayers')]);
  if (SHOT) { require('fs').writeFileSync(SHOT + '-card.png', Buffer.from((await O.evaluate(() => document.querySelector('#owCard').toDataURL('image/png'))).split(',')[1], 'base64')); }
  await O.evaluate(() => { navigator.clipboard.writeText = async (t) => { window.copied = t; }; }); await O.click('[data-owk="text"]'); ok('the message has the join link', /pete is player of the week\. Join us: http.*\?join=[A-Z0-9]{6}$/.test(await O.evaluate(() => window.copied)), await O.evaluate(() => window.copied));
  { const [d] = await Promise.all([O.waitForEvent('download'), O.click('[data-owk="save"]')]); ok('the picture can be saved', d.suggestedFilename() === 'chess-week.png'); }
  await O.waitForSelector('[data-owfair]'); await O.selectOption('[data-owfair]', 'quinn'); await O.waitForSelector('[data-ow="fairask"]'); ok('fair play opens a player', /Normal/.test(await O.textContent('#owFair')) && /hint, not proof/.test(await O.textContent('#owner')), await O.textContent('#owFair'));
  if (SHOT) await O.screenshot({ path: SHOT + '-owner2.png', fullPage: true });
  await O.click('[data-ow="fairask"]'); await O.waitForFunction(() => /asked the admins to look at quinn/.test(document.querySelector('#owLog').textContent)); ok('and asks the admins', true);
  await O.click('[data-ow="helper"][data-v="pete"]'); await O.waitForFunction(() => /helper/.test(document.querySelector('#owPlayers').textContent)); const H = await open(pl);
  await H.click('#userMenuBtn'); await H.click('#navOwner'); await H.waitForSelector('#owPlayers table'); const seen = await H.textContent('#owner');
  ok('a helper gets a small page: mute only', /You are a helper/.test(seen) && !/Join code/.test(seen) && !(await H.isVisible('#owSet')) && !(await H.isVisible('#owFair')) && !(await H.$('[data-owout]')) && !(await H.$('[data-ow="helper"]')) && !!(await H.$('[data-owmute="quinn"]')) && !(await H.$('[data-owmute="olivia"]')), seen.slice(0, 500));
  if (SHOT) await H.screenshot({ path: SHOT + '-helper.png', fullPage: true });
  await O.click('[data-ow="helper"][data-v="pete"]'); await sleep(500);
  const P = await open(pl);
  ok('a player has no My server', await P.$eval('#navOwner', (e) => e.classList.contains('hidden')), null);
  const A = await open(adm);
  await A.click('#userMenuBtn'); await A.click('#navAdmin'); await A.click('#adt-servers'); await A.waitForSelector('[data-act="srvowner"]');
  ok('the admin sees who owns each server', /Owner: olivia/.test(await A.textContent('#adsrv')), null);
  await A.click('[data-act="srvpage"]'); await A.waitForSelector('#owSet .owset'); ok("the admin opens the owner's page", /an owner gets for this server/.test(await A.textContent('#owSrv')), await A.textContent('#owSrv'));
  if (SHOT) await A.screenshot({ path: SHOT + '-admin.png' });
  const O2 = await open(own); await O2.click('#userMenuBtn'); await O2.click('#navOwner'); await O2.waitForSelector('[data-ow="hand"]'); await O2.click('[data-ow="hand"]'); await sleep(900);
  ok('handing it over takes her back home, and pete has it', await O2.$eval('#navOwner', (e) => e.classList.contains('hidden')) && (await api('me', {}, pl)).user.owner === true);
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
