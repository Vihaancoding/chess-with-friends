// The 7-day course (/7days, the link in the Instagram bio): inside the site, every day opens its lesson and comes back, finished days
// are ticked, and the clock is the visitor's own seven days. Run: node scripts/test-7days.js (needs Playwright)
const PORT = (process.env.PORT = process.env.TEST_PORT || '4737'); Object.assign(process.env, { SUPABASE_URL: '', SUPABASE_SERVICE_KEY: '', NO_CYCLE_SWEEP: '1' });
const { chromium } = require('playwright'), B = `http://localhost:${PORT}`, log = console.log; console.log = () => {}; require('../server.js'); console.log = log;
let passed = 0, failed = 0; const ok = (n, c, g) => { c ? passed++ : failed++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : '\n      got: ' + JSON.stringify(g)); };
(async () => {
  await new Promise((r) => setTimeout(r, 300));
  const br = await chromium.launch(), p = await br.newPage({ viewport: { width: 1366, height: 860 } }), errs = []; p.on('pageerror', (e) => errs.push(e.message)); await p.route(/fonts\.g|jsdelivr/, (x) => x.abort());
  const shot = (n) => process.env.SHOT && p.screenshot({ path: `${process.env.SHOT}-${n}.png` });
  const open = async () => { await p.goto(B + '/7days'); await p.waitForSelector('.wkgo'); await p.waitForFunction(() => window.COURSES); };
  const nums = () => p.$$eval('.wkdays i', (l) => l.map((x) => x.textContent).join('')), go = () => p.$eval('.wkgo', (a) => a.textContent + ' ' + a.getAttribute('href')), clock = () => p.textContent('#wkClock');
  await open(); await shot('new');
  ok('it is a page of the site, with the menu, and starts at day 1', await p.isVisible('#navLearn') && (await nums()) === '1234567' && (await go()) === 'Start day 1 /learn-scholar', [await nums(), await go()]);
  const c0 = await clock(); await p.waitForTimeout(1300); ok('the clock waits at seven full days until they start', /^7days00hours00minutes00seconds/.test(c0) && c0 === (await clock()), c0);
  const titles = [];
  for (let i = 0; i < 6; i++) { await p.click(`.wkdays li:nth-child(${i + 1}) a`); await p.waitForSelector('#lboard .sq'); titles.push(await p.textContent('#ltitle')); if (i < 5) { await p.click('#lBack'); await p.waitForSelector('.wkgo:visible'); } }
  ok('each day opens its own lesson, and Back returns to the course', titles.join('|') === "Stopping Scholar's Mate|The knight fork|The pin|Discovered attacks|Back-rank mate|Checkmate with a queen", titles);
  await p.click('#lBack'); await p.waitForSelector('.wkgo:visible'); const c1 = await clock(); await p.waitForTimeout(1300); const c2 = await clock();
  ok('once started the clock runs', /^6days23hours/.test(c1) && c1 !== c2 && p.url() === B + '/7days', [c1, c2, p.url()]);
  await p.click('.wkgo'); await p.waitForSelector('#lboard .sq');   // play day 1 to the end, for real
  for (let i = 0; i < 60 && !(await p.evaluate(() => $('#lNext').dataset.go === 'home' && !$('#lNext').classList.contains('hidden'))); i++) { await p.evaluate(() => { if (!$('#lNext').classList.contains('hidden')) return $('#lNext').click(); if (LS.busy) return; const m = lessonSolution(); if (!m) return; $(`#lboard [data-sq="${m.from}"]`).click(); $(`#lboard [data-sq="${m.to}"]`).click(); }); await p.waitForTimeout(350); }
  ok('finishing a lesson leads back to the 7 days', (await p.textContent('#lNext')) === 'Back to your 7 days', await p.textContent('#lNext')); await p.click('#lNext'); await p.waitForSelector('.wkgo:visible'); await shot('day2');
  ok('the day is ticked and the button goes to the next', (await nums()) === '✓234567' && (await go()) === 'Go to day 2 /learn-fork', [await nums(), await go()]);
  await p.evaluate(() => localStorage.setItem('chess:week', Date.now() - 8 * 864e5)); await open(); ok('after seven days it says so', /7 days are up, with 1 of 6/.test(await clock()), await clock());
  await p.click('#wkAgain'); ok('and gives seven more', /^(7days00|6days23)/.test(await clock()), await clock());
  await p.evaluate(() => WEEK.forEach((w) => markLessonDone(w[1]))); await open(); ok('with six done, the button is to play a friend', (await go()) === 'Day 7: play your friend /' && /All six/.test(await clock()), await go());
  await p.click('#navLearn'); await p.waitForSelector('#wkCard:visible'); await shot('learn'); ok('the Learn page leaves the course and links to it', await p.isHidden('#weekHome')); await p.click('#wkCard'); await p.waitForSelector('.wkgo:visible');
  await p.click('#navLearn'); await p.click('#lessonList .lrow'); await p.waitForSelector('#lboard .sq'); ok('a lesson from the normal list goes back to the list', (await p.textContent('#lBack')) === 'Back to course');
  await p.goto(B + '/'); await p.waitForSelector('.lpsolo a[href="/7days"]'); if (process.env.SHOT) await (await p.$('.lpsolo')).screenshot({ path: process.env.SHOT + '-home.png' }); ok('the home page links to it', true);
  await p.evaluate(() => localStorage.clear()); await p.setViewportSize({ width: 390, height: 844 }); await open(); await shot('phone'); ok('fits a phone, where the bio link is opened', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  ok('no page errors', !errs.length, errs); await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('  ✗', e.stack); process.exit(1); });
