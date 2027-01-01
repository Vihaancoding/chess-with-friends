// Which errors on a page count as "The page broke" in the visitor list: the site's own, not those of scripts a browser adds. Run: node scripts/test-page-errors.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = process.env.TEST_PORT || String(4410 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = '';
require('../server.js'); const B = `http://localhost:${process.env.PORT}`; let failed = 0;
const ok = (n, c, g) => { console.log(c ? '  ✓' : '  ✗', n, c ? '' : JSON.stringify(g)); if (!c) failed++; };
(async () => {
  await new Promise((r) => setTimeout(r, 300)); const br = await chromium.launch(), p = await br.newPage(); await p.route(/jsdelivr|fonts\.g/, (x) => x.abort());
  await p.goto(B + '/'); await p.waitForFunction(() => typeof ourFile === 'function' && typeof VISIT === 'object');
  const err = (message, filename) => p.evaluate(([message, filename]) => { VISIT.err = ''; dispatchEvent(new ErrorEvent('error', { message, filename, lineno: 1 })); return VISIT.err; }, [message, filename]);
  const gone = 'Uncaught Error: Error invoking postMessage: Java object is gone', log = 'navigation_performance_logger_android';
  for (const f of [log, 'iabjs://' + log, B + '/' + log, B + '/']) { const e = await err(gone, f); ok(`Instagram's own script is not counted (${f.replace(B, '')})`, !e, e); }
  { const e = await err('x is null', 'chrome-extension://abc/a.js'); ok('an extension is not counted', !e, e); }
  { const e = await err('x is null', B + '/main.js?v=3'); ok('our own file is', e === 'x is null (main.js:1)', e); }
  { const e = await p.evaluate(() => { self.CDN = 'https://cdn.jsdelivr.net/gh/a/b@c/public/'; VISIT.err = ''; dispatchEvent(new ErrorEvent('error', { message: 'x is null', filename: self.CDN + 'race.js', lineno: 7 })); return VISIT.err; }); ok('also when it came from the CDN', e === 'x is null (race.js:7)', e); }
  await br.close(); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
