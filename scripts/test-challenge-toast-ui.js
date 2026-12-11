// A challenge pops up like a chat message wherever you are (the lobby and your own game too; mid-game it can only be declined, not
// game), with Accept and Decline. Run: node scripts/test-challenge-toast-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4480 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const sq = (q) => 'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8;
  const A = await su('ann'), B = await su('bob'), C = await su('cat');
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); }, A);
  await p.goto(`http://localhost:${PORT}/?reels`); await sleep(1500);
  await api('challenge', { to: 'ann', tc: { base: 300, inc: 0 } }, B);
  await p.waitForSelector('#chatToast.show [data-tca="accept"]', { timeout: 15000 }).catch(() => {});
  const txt = await p.evaluate(() => $('#chatToast').classList.contains('show') ? $('#chatToast').textContent : '');
  ok('on another page, a challenge pops up like a message: who, time control, Accept and Decline', /bob/.test(txt) && /challenge/i.test(txt) && /5 \+ 0/.test(txt) && /Accept/.test(txt) && /Decline/.test(txt), txt);
  await sleep(400);
  const box = await p.evaluate(() => { const r = $('#chatToast').getBoundingClientRect(); return { cy: r.top + r.height / 2, h: innerHeight }; });
  ok('it pops up in the middle of the screen', Math.abs(box.cy - box.h / 2) < 20, box);
  const look = await p.evaluate(() => { const t = $('#chatToast'), cs = getComputedStyle(t), m = t.querySelector('.chp-m'); return { align: cs.textAlign, bl: cs.borderLeftWidth, br: cs.borderRightWidth, line: m ? m.innerText : '', oneLine: m ? m.getBoundingClientRect().height < 30 : false, focus: document.activeElement && document.activeElement.dataset.tca }; });
  ok('a real pop-up: centred text, rating and time control on one line, an even border, Accept focused', look.align === 'center' && /^1\d{3} · \w+ 5 \+ 0$/.test(look.line) && look.oneLine && look.bl === look.br && look.focus === 'accept', look);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.click('#chatToast [data-tca="decline"]'); await sleep(800);
  const ob = await api('ping', {}, B);
  ok('Decline: the pop-up goes, and the challenger is told', !(await p.evaluate(() => $('#chatToast').classList.contains('show'))) && ob.outbox && ob.outbox.status === 'declined', ob.outbox);
  await api('cancel', {}, B);
  await api('challenge', { to: 'ann', tc: { base: 300, inc: 0 } }, C);
  await p.waitForSelector('#chatToast.show [data-tca="accept"]', { timeout: 15000 }).catch(() => {});
  await p.click('#chatToast [data-tca="accept"]'); await sleep(1500);
  const g = await p.evaluate(() => ({ view, code: gameCode, you: snap && snap.you }));
  ok('Accept: straight into the game', g.view === 'game' && g.code && g.code !== 'ARCHIVE', g);
  // during your own game: the same ping, but only Decline (accepting would start a second game while your clock runs)
  await api('challenge', { to: 'ann', tc: { base: 300, inc: 0 } }, B); await sleep(2500);
  const mid = await p.evaluate(() => ({ show: $('#chatToast').classList.contains('show'), acc: !!$('#chatToast [data-tca="accept"]'), dec: !!$('#chatToast [data-tca="decline"]'), txt: $('#chatToast').innerText, mid: $('#chatToast').classList.contains('chmid') }));
  ok('during your own game: a ping with Decline only, at the top (off the board)', mid.show && !mid.mid && !mid.acc && mid.dec && /bob/.test(mid.txt) && /Finish your game/.test(mid.txt), mid);
  await api('cancel', {}, B); await sleep(2500);
  // on the lobby: the pop-up too, as well as the banner
  await p.evaluate(() => enterLobby()); await sleep(800);
  await api('challenge', { to: 'ann', tc: { base: 180, inc: 2 } }, B); await sleep(2500);
  ok('on the lobby: a ping with Accept, and the banner', await p.evaluate(() => $('#chatToast').classList.contains('show') && !!$('#chatToast [data-tca="accept"]')) && /bob/.test(await p.textContent('#banners')));
  await p.keyboard.press('Escape'); await sleep(300);
  ok('Esc closes it', !(await p.evaluate(() => $('#chatToast').classList.contains('show'))));
  // watching someone else's game: the full pop-up, with Accept
  await api('cancel', {}, B); await sleep(1500);
  const W1 = await su('wil'), W2 = await su('xan');
  const wg = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, W1); await api('join', { code: wg.code }, W2);
  await api('move', { code: wg.code, from: sq('e2'), to: sq('e4') }, W1); await api('move', { code: wg.code, from: sq('e7'), to: sq('e5') }, W2);
  await p.evaluate((c) => watchLive(c), wg.code); await sleep(1500);
  await api('challenge', { to: 'ann', tc: { base: 300, inc: 0 } }, B); await sleep(2500);
  const wv = await p.evaluate(() => ({ view, you: snap && snap.you, show: $('#chatToast').classList.contains('show'), mid: $('#chatToast').classList.contains('chmid'), acc: !!$('#chatToast [data-tca="accept"]') }));
  ok('while watching a game: the centred pop-up, with Accept', wv.view === 'game' && wv.you === 's' && wv.show && wv.mid && wv.acc, wv);
  // RAISE THE STAKES: challenging someone you have a tournament match with offers that match instead
  console.log('tournament: raise the stakes');
  await api('resign', { code: g.code }, A); await sleep(300);
  const D = await su('dan');
  await api('admin_claim', { key: 'k' }, A);
  let t = await api('tour_create', { name: 'Winter Cup', tc: { base: 300, inc: 0 }, cfg: { kind: 'gko', size: 4, adv: 2, gn: 1, kn: 1, max: 8 } }, A);
  const tid = t.tour.id;
  for (const w of [B, C, D]) await api('tour_join', { id: tid }, w);
  t = await api('tour_start', { id: tid }, A);
  const fx = t.tour.groups.flatMap((x) => x.fixtures).find((f) => (f.a === 'ann' || f.b === 'ann'));
  const opp = fx.a === 'ann' ? fx.b : fx.a;
  await p.evaluate(() => enterReels()); await sleep(600);
  await p.evaluate((o) => challenge(o), opp);
  await p.waitForSelector('#chatToast.show [data-tst="play"]', { timeout: 10000 }).catch(() => {});
  const st = await p.evaluate(() => ($('#chatToast').classList.contains('show') ? $('#chatToast').textContent : ''));
  ok('challenging your tournament opponent: "raise the stakes" on your screen, in the same style as the other pop-ups, with the tournament, the stage and both choices', /Raise the stakes/.test(st) && st.includes(opp) && /Winter Cup/.test(st) && /Play the tournament match/.test(st) && /Keep it friendly/.test(st), st);
  if (process.env.SHOT2) { await sleep(500); await p.screenshot({ path: process.env.SHOT2, clip: { x: 340, y: 0, width: 600, height: 170 } }); }
  const who = { bob: B, cat: C, dan: D }[opp];
  ok('the friendly challenge was still sent meanwhile', (await api('ping', {}, who)).inbox.some((c) => c.from === 'ann'));
  await p.click('#chatToast [data-tst="play"]'); await sleep(1500);
  const tg = await p.evaluate(() => ({ view, code: gameCode }));
  const room = tg.code ? await api('room', { code: tg.code }, A) : null;
  ok('"Play the tournament match": the friendly challenge is withdrawn and the tournament match opens', tg.view === 'game' && room && room.tour && room.tour.fx === fx.id && !(await api('ping', {}, who)).inbox.some((c) => c.from === 'ann'), { tg, tour: room && room.tour });
  const other = ['bob', 'cat', 'dan'].find((n) => n !== opp && !t.tour.groups.flatMap((x) => x.fixtures).some((f) => [f.a, f.b].includes('ann') && [f.a, f.b].includes(n)));
  if (other) {
    await p.evaluate(() => enterReels()); await sleep(500);
    await p.evaluate((o) => challenge(o), other); await sleep(1500);
    ok('no tournament match between you: no stakes pop-up', !(await p.evaluate(() => !!$('#chatToast.show [data-tst]'))));
  }
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
