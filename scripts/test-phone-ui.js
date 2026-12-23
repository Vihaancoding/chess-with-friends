// The site on phones: no page slides sideways, Play comes first, the Menu lists every page, boxes don't make an iPhone zoom.
// Run: node scripts/test-phone-ui.js   (needs Playwright)
process.env.PORT = String(4960 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const { chromium } = require('playwright'); const PORT = process.env.PORT, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0; const ok = (n, c, got) => { c ? passed++ : failed++; console.log(`  ${c ? '✓' : '✗'} ${n}`); if (!c) console.log('      got:', JSON.stringify(got)); };
(async () => {
  const log = console.log; console.log = () => {}; require('../server.js'); await sleep(300); console.log = log;
  const u = await (await fetch(`http://localhost:${PORT}/api?r=signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'ann@x.io', password: 'password1', username: 'ann' }) })).json();
  const br = await chromium.launch(), errs = [];
  const open = async (width, height) => { const c = await br.newContext({ viewport: { width, height } }); await c.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); }, { name: u.name, token: u.token });
    const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); await p.route(/cdn\.jsdelivr\.net/, (r) => r.abort()); await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)'); await sleep(900); await p.evaluate(() => { const b = document.querySelector('#splashOk'); if (b) b.click(); }); return p; };
  for (const [w, h] of [[390, 844], [320, 568]]) {
    const p = await open(w, h); const wide = [];
    ok(`${w}px: Play Chess is the first card`, await p.evaluate(() => { const t = (id) => document.getElementById(id).getBoundingClientRect(); return ['dailycard', 'tourcard', 'livecard', 'chatcard', 'onlinecard', 'srvstats'].every((id) => !t(id).height || t(id).top > t('playcard').top); }));
    ok(`${w}px: the top bar is one row and the pages row`, (await p.evaluate(() => document.querySelector('.side').offsetHeight)) < 115, await p.evaluate(() => document.querySelector('.side').offsetHeight));
    ok(`${w}px: nothing in the Play card is cut off`, !(await p.evaluate(() => [...document.querySelectorAll('#playcard button')].filter((b) => b.offsetWidth && b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim()))).length, await p.evaluate(() => [...document.querySelectorAll('#playcard button')].filter((b) => b.offsetWidth && b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim())));
    for (const id of ['navPlay', 'navTour', 'navWc', 'navRivals', 'navTune', 'navReels', 'navLearn', 'navPuzzles', 'navAnalysis', 'navStudy', 'navRecords']) {
      if (await p.evaluate(() => !document.querySelector('.side').classList.contains('open'))) await p.click('#navMenu');
      await p.click('#' + id); await sleep(700);
      const r = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, open: document.querySelector('.side').classList.contains('open'), zoom: [...document.querySelectorAll('input, textarea, select')].filter((e) => e.offsetWidth && !/checkbox|radio|range|color|file/.test(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16).length }));
      if (r.over > 0 || r.open || r.zoom) wide.push([id, r]);
    }
    ok(`${w}px: every page opens from the Menu, fits the width, and its boxes don't zoom`, !wide.length, wide);
    await p.focus('#navMenu'); await p.keyboard.press('Enter'); const f1 = await p.evaluate(() => document.activeElement.id); await p.keyboard.press('Escape'); const f2 = await p.evaluate(() => [document.activeElement.id, document.querySelector('.side').classList.contains('open')].join());
    ok(`${w}px: by keyboard the Menu opens on its first page, and Escape goes back to the button`, f1 === 'navPlay' && f2 === 'navMenu,false', [f1, f2]);
    await p.context().close();
  }
  const d = await open(1280, 720); ok('a laptop has no Menu button', !(await d.isVisible('#navMenu')));
  await d.click('#navTune'); await d.waitForSelector('#tnPrefs h2'); ok('the Live page no longer offers the Windows helper', !/Windows/.test(await d.textContent('#tnPrefs')));
  ok('no page errors', !errs.length, errs);
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log(e); process.exit(1); });
