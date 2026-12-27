// What search engines see (lib/seo.js): robots.txt, the sitemap, and that every page has its own title and address, before and after its
// scripts run. Run: node scripts/test-seo.js (needs Playwright)
const PORT = (process.env.PORT = process.env.TEST_PORT || '4721'), O = 'https://chess.test'; Object.assign(process.env, { APP_URL: O, SUPABASE_URL: '', SUPABASE_SERVICE_KEY: '', NO_CYCLE_SWEEP: '1' });
const { chromium } = require('playwright'), B = `http://localhost:${PORT}`, log = console.log; console.log = () => {}; require('../server.js'); console.log = log;
let passed = 0, failed = 0; const ok = (n, c, g) => { c ? passed++ : failed++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : '\n      got: ' + JSON.stringify(g)); };
const get = async (p) => { const r = await fetch(B + p); return { s: r.status, t: r.headers.get('content-type'), b: await r.text() }; }, one = (h, re) => (h.match(re) || [])[1], title = (h) => one(h, /<title>([^<]*)/), canon = (h) => one(h, /rel="canonical" href="([^"]*)/);
const plain = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
(async () => {
  await new Promise((r) => setTimeout(r, 300)); const rob = await get('/robots.txt'), map = await get('/sitemap.xml'), urls = [...map.b.matchAll(/<loc>([^<]*)/g)].map((m) => m[1]);
  ok('robots.txt lets everyone in and points to the sitemap', rob.s === 200 && /text\/plain/.test(rob.t) && rob.b.includes(`Sitemap: ${O}/sitemap.xml`) && !/Disallow/.test(rob.b), rob);
  ok('the sitemap lists the home page, puzzles, the lesson list and every lesson, once', /xml/.test(map.t) && urls.length === new Set(urls).size && urls.length > 25 && ['/', '/puzzle', '/?learn', '/learn-fork'].every((p) => urls.includes(O + p)), urls.length);
  const pages = await Promise.all(urls.map(async (u) => ({ u, ...(await get(u.slice(O.length))) })));
  ok('each one opens and names itself as its own address', pages.every((p) => p.s === 200 && canon(p.b) === p.u), pages.filter((p) => canon(p.b) !== p.u).map((p) => [p.u, canon(p.b)]));
  ok('no two share a title or description', new Set(pages.map((p) => title(p.b))).size === pages.length && new Set(pages.map((p) => one(p.b, /name="description" content="([^"]*)/))).size === pages.length);
  const f = pages.find((p) => p.u.endsWith('/learn-fork')).b, home = pages[0].b; ok('a lesson\'s words are there without scripts, and its link preview is its own', /<noscript><h1>The knight fork<\/h1>/.test(f) && one(f, /og:title" content="([^"]*)/) === title(f) && one(home, /og:title" content="([^"]*)/) !== title(home));
  const j = JSON.parse(one(home, /ld\+json">([^]*?)<\/script>/)); const v = await get('/google8d3deedf827997c9.html'); ok('the site\'s name for Google, and the file that proves whose site it is', j.name === 'Chess With Friends' && j.url === O + '/' && v.b === 'google-site-verification: google8d3deedf827997c9.html');
  ok('a numbered puzzle counts as /puzzle; an unknown lesson and an invite as the home page', canon((await get('/p12')).b) === O + '/puzzle' && canon((await get('/learn-nope')).b) === O + '/' && canon((await get('/?play=x')).b) === O + '/' && (await get('/nope')).s === 404);
  const br = await chromium.launch(), p = await br.newPage({ viewport: { width: 1366, height: 768 } }), errs = []; p.on('pageerror', (e) => errs.push(e.message)); await p.route(/fonts\.g|jsdelivr/, (x) => x.abort());
  for (const [u, sel] of [['/', '#lpMore'], ['/puzzle', '#pzPlay .sq'], ['/?learn', '#lessonList a'], ['/learn-fork', '#ltitle:has-text("fork")']]) { await p.goto(B + u); await p.waitForSelector(sel); await p.waitForTimeout(300); const want = plain(title((await get(u)).b)); ok(`${u}: the title is the same once the page has drawn itself`, (await p.title()) === want, [await p.title(), want]); }
  await p.goto(B + '/?learn'); const a = p.locator('#lessonList a').nth(1); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT }); const href = await a.getAttribute('href'); await a.click(); await p.waitForSelector('#ltitle:has-text("Italian")'); ok('a lesson in the list is a real link, and opens in place', href === '/learn-italian' && (await p.evaluate(() => location.pathname)) === href, href);
  ok('no page errors', !errs.length, errs); await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('  ✗', e.stack); process.exit(1); });
