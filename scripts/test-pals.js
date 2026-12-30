// The mascots (public/pals.js), two squares acting out what is happening: waiting for a friend, winning, losing, a rematch offer, challenges, the empty throne, dead links, locked tabs, the streak card,
// empty lists and the logo in the corner; hidden from screen readers and still for people who ask for less motion. SHOTS=folder saves pictures. Run: node scripts/test-pals.js
const { chromium } = require('playwright');
process.env.PORT = process.env.TEST_PORT || String(4540 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = '';
const PORT = process.env.PORT, SHOTS = process.env.SHOTS, BASE = `http://localhost:${PORT}`, origLog = console.log; console.log = () => {}; require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const api = async (route, body, who) => { const r = await fetch(`${BASE}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
(async () => {
  await new Promise((r) => setTimeout(r, 300));
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const ann = await su('ann'), bob = await su('bob'), br = await chromium.launch();
  const open = async (who, path, o = {}) => {
    const c = await br.newContext({ viewport: { width: 1366, height: 768 }, ...o }), p = await c.newPage(); p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await c.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, who);
    await p.goto(BASE + path); return p;
  };
  const pal = (p, sel) => p.$eval(`${sel} .pals`, (e) => e.getBoundingClientRect().width ? e.dataset.pals : 'hidden').catch(() => null), shot = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` });
  const A = await open(ann, '/'); await A.waitForSelector('#dailycard .pals'); await A.waitForTimeout(500);
  ok('the streak card: the two say hello before the first streak', (await pal(A, '#dailycard')) === 'hello', await pal(A, '#dailycard')); await shot(A, 'p-home');
  ok('an empty list has them, with its words', await A.$$eval('.palempty', (l) => l.length > 0 && l.every((x) => x.querySelector('.pals') && x.textContent.trim().length > 10)), null);
  ok('screen readers skip every one', await A.$$eval('.pals', (l) => l.every((x) => x.getAttribute('aria-hidden') === 'true')), null);
  const logo = await A.evaluate(async () => { const out = {}; for (const k of ['look', 'hop', 'bump']) { const s = Pals.act(k), again = Pals.act(k), n = document.querySelector('.side .brand svg').getAnimations({ subtree: true }).length; await new Promise((q) => setTimeout(q, 2500)); out[k] = [s, again, n > 2, document.querySelector('.side .brand svg').getAnimations({ subtree: true }).length]; } return out; });
  ok('the logo in the corner looks around, hops and bumps, one at a time, then stands still again', Object.values(logo).every((x) => x.join() === 'true,false,true,0'), logo);
  const box = () => A.$eval('.side .brand svg', (e) => { const b = e.getBoundingClientRect(); return { x: b.x + b.width * 0.7, y: b.y + b.height * 0.7 }; }), state = () => A.$eval('.side .brand svg', (e) => [e.dataset.poke || '', ...[...e.querySelectorAll('.lgeyes')].map((x) => x.dataset.face)].join());
  const at = await box(), seen = []; for (let i = 0; i < 6; i++) { await A.mouse.click(at.x, at.y); seen.push(await state()); if (SHOTS) { await A.waitForTimeout(140); await A.screenshot({ path: `${SHOTS}/k${i}.png`, clip: { x: 0, y: 0, width: 150, height: 90 } }); } }
  ok('poke it again and again: squish, giggle, jump, spin, its friend hits back, flat', seen.map((x) => x.split(',')[0]).join() === 'squish,giggle,jump,spin,back,flat' && seen[5] === 'flat,wide,out', seen);
  await A.mouse.click(at.x, at.y); ok('flat: it is left alone until it gets up', /^flat/.test(await state()), await state()); await A.waitForFunction(() => !document.querySelector('.side .brand svg').dataset.poke); ok('then both are the plain logo again', await A.$eval('.side .brand svg', (e) => [...e.children].every((x) => !x.style.transform) && [...e.querySelectorAll('.lgeyes')].every((x) => x.getAttribute('opacity') === '0')));
  await A.mouse.move(at.x, at.y); await A.mouse.down(); await A.mouse.move(at.x + 90, at.y + 60, { steps: 5 }); const pulled = await A.$eval('.side .brand svg', (e) => e.children[1].getBoundingClientRect().x - e.children[0].getBoundingClientRect().x); if (SHOTS) await A.screenshot({ path: `${SHOTS}/k6.png`, clip: { x: 0, y: 0, width: 150, height: 90 } });
  ok('pull one away: it follows, on elastic, and the menu does not scroll', pulled > 35 && pulled < 80 && await A.$eval('.side', (e) => e.scrollWidth <= e.clientWidth), pulled); await A.mouse.up(); ok('let go: it springs back into the other', /^snap/.test(await state()), await state()); await A.waitForFunction(() => !document.querySelector('.side .brand svg').dataset.poke);
  // every picture of them does the same: each one, from its first square, then back to how it was
  const all = await A.evaluate(async () => {
    const wait = (ms) => new Promise((q) => setTimeout(q, ms)), box = document.createElement('div'); box.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#302e2b;display:flex;flex-wrap:wrap;gap:30px;padding:60px'; document.body.append(box);
    box.innerHTML = ['hello', 'wait', 'danger', 'won', 'lost', 'draw', 'happy', 'asleep', 'look', 'search', 'knock', 'crown', 'champ', 'saved', 'poke', 'oops'].map((k) => Pals.svg(k, 100)).join('');
    const l = [...box.children], was = l.map((s) => s.innerHTML), fire = (t, el, x, y) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, button: 0, pointerId: 7, clientX: x, clientY: y })), bad = [];
    const spot = (s, i) => { const g = [...s.children].filter((x) => x.querySelector('.palface'))[i]; return g && g.querySelector('rect'); };
    for (const s of l) for (const i of [0, 1]) { const r = spot(s, i); if (!r) continue; fire('pointerdown', r, 5, 5); fire('pointerup', r, 5, 5); if (!/squish|giggle/.test(s.dataset.poke)) bad.push([s.dataset.pals, i, s.dataset.poke]); }
    for (const s of l) { const r = spot(s, 0); fire('pointerdown', r, 5, 5); fire('pointermove', r, 95, 25); if (s.dataset.poke !== 'drag') bad.push([s.dataset.pals, 'drag']); fire('pointerup', r, 95, 25); if (s.dataset.poke !== 'snap') bad.push([s.dataset.pals, 'snap', s.dataset.poke]); }
    await wait(2200); l.forEach((s, k) => { const strip = (h) => h.replace(/ style="[^"]*"/g, ''); if (s.dataset.poke || strip(s.innerHTML) !== strip(was[k])) bad.push([s.dataset.pals, 'not as it was']); }); box.remove(); return bad;
  });
  ok('all 16 pictures: each square can be poked and pulled, then is as it was', !all.length, all);
  await A.click('#navTour'); await A.waitForSelector('#tourList [data-topen]'); await A.evaluate(() => { clearInterval(tourTimer); paintTourList([]); }); ok('no tournaments: they look around', (await pal(A, '#tourList')) === 'look', await pal(A, '#tourList')); await shot(A, 'p-tours');
  const g = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, ann);
  await A.goto(BASE + '/'); await A.waitForSelector('#dailycard .pals'); await A.evaluate((c) => enterGame(c, null), g.code); await A.waitForSelector('#invite .pals'); ok('waiting for a friend: an empty place next to you', (await pal(A, '#invite')) === 'wait', await pal(A, '#invite')); await shot(A, 'p-wait');
  await api('join', { code: g.code }, bob); const B = await open(bob, '/', { reducedMotion: 'reduce' }); await B.waitForSelector('#dailycard .pals'); await B.evaluate((c) => enterGame(c, null), g.code);
  await A.waitForSelector('#invite', { state: 'hidden' }); ok('nothing of them during the game', !(await A.$$eval('#game .pals', (l) => l.some((x) => x.getBoundingClientRect().width))), null); ok('and the logo stands still', !(await A.evaluate(() => Pals.act())));
  const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8; for (const [i, m] of ['f2f3', 'e7e5', 'g2g4', 'd8h4'].entries()) await api('move', { code: g.code, from: sq(m.slice(0, 2)), to: sq(m.slice(2)) }, i % 2 ? bob : ann);
  await A.waitForSelector('#over:not(.hidden)'); await B.waitForSelector('#over:not(.hidden)'); await A.waitForTimeout(1500);
  ok('you lost: your friend is on top; you won: you are', (await pal(A, '#opals')) === 'lost' && (await pal(B, '#opals')) === 'won', [await pal(A, '#opals'), await pal(B, '#opals')]); await shot(A, 'p-lost');
  { const b = await A.$eval('#opals .palhop rect', (e) => { const q = e.getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2]; }); await A.mouse.click(...b); ok('on the win/lose screen a real click pokes them', (await A.$eval('#opals .pals', (e) => e.dataset.poke)) === 'squish'); await A.waitForTimeout(150); await shot(A, 'p-lostpoke'); } await shot(B, 'p-won');
  await api('rematch', { code: g.code }, bob); await A.waitForSelector('#opals [data-pals="poke"]'); ok('a rematch offer: your friend pokes you', (await pal(A, '#opals')) === 'poke' && (await pal(B, '#opals')) === 'won', await pal(B, '#opals')); await shot(A, 'p-poke');
  ok('less motion: they stand still', await B.$$eval('#opals .pals *', (l) => l.every((x) => getComputedStyle(x).animationName === 'none')) && !(await B.evaluate(() => Pals.act())), null);
  // the places around the games
  const C = await open(ann, '/'); await C.waitForSelector('#dailycard .pals'); await C.waitForTimeout(400);
  await api('challenge', { to: 'ann', tc: { base: 300, inc: 0 } }, bob); await C.waitForSelector('#banners .bpal .pals'); ok('a challenge comes in: a poke, and the tab icon wakes up', (await pal(C, '#banners')) === 'poke' && await C.evaluate(() => new Promise((q) => { document.title = '● Your move · Chess'; setTimeout(() => { const on = document.querySelector('link[rel=icon]').href.startsWith('data:'); document.title = 'Chess'; setTimeout(() => q(on && document.querySelector('link[rel=icon]').href.endsWith('/logo.svg')), 60); }, 60); })), await pal(C, '#banners')); await shot(C, 'p-challenge');
  await C.click('#navWc'); await C.waitForSelector('.wc-champ'); ok('an empty throne: both look up at the crown', (await pal(C, '.wc-champ')) === 'crown', await pal(C, '.wc-champ')); await shot(C, 'p-throne');
  const V = await br.newContext({ viewport: { width: 1366, height: 768 } }), v = await V.newPage(); v.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await v.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await v.goto(BASE + '/'); await v.waitForSelector('#gland .glogo svg'); ok('the front page logo moves too', await v.evaluate(() => Pals.act('hop')) && !!(await v.$('#gland .glogo svg .lgeyes'))); await shot(v, 'p-front');
  await v.goto(BASE + '/?play=nope12345'); await v.waitForSelector('.gpanel .pals'); ok('a dead invite link: one of them is down', (await pal(v, '.gpanel')) === 'oops', await pal(v, '.gpanel')); await shot(v, 'p-badlink');
  await v.goto(BASE + '/learn-fork'); await v.waitForSelector('#navTour'); await v.click('#navTour'); await v.waitForSelector('#gate .pals'); ok('a tab that needs a server: knocking on the door', (await pal(v, '#gate')) === 'knock', await pal(v, '#gate')); await shot(v, 'p-gate');
  if (SHOTS) { await v.setContent(`<body style="background:#302e2b;color:#fff;font:600 15px sans-serif;margin:30px;display:grid;grid-template-columns:repeat(5,190px);gap:34px"></body>`); await v.addScriptTag({ path: 'public/pals.js' }); await v.evaluate(() => { document.body.innerHTML = ['search', 'knock', 'crown', 'champ', 'saved', 'poke', 'oops', 'hello', 'wait', 'danger', 'won', 'lost', 'draw', 'happy', 'asleep'].map((k) => `<div>${Pals.svg(k, 130)}<p>${k}</p></div>`).join(''); }); await v.waitForTimeout(200); await v.screenshot({ path: SHOTS + '/p-sheet.png' }); }
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
