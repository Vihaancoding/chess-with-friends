// Static files from a CDN (lib/cdn.js): index.html points its scripts, stylesheet, lazy scripts, worker imports and the
// Stockfish wasm at the CDN, and everything falls back to this server when the CDN fails.
// A fake CDN on another port stands in for jsDelivr. Run: node scripts/test-cdn.js   (needs Playwright)
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { cdnBase, rewriteIndex } = require('../lib/cdn');

let failed = 0, passed = 0;
const ok = (name, cond, got) => { if (cond) { passed++; console.log('  ✓', name); } else { failed++; console.log('  ✗', name, got === undefined ? '' : '\n      got: ' + JSON.stringify(got)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PUBLIC = path.join(__dirname, '..', 'public');

console.log('base URL');
ok('pinned to the deployed commit', cdnBase({ RENDER_GIT_COMMIT: 'abc1234def' }) === 'https://cdn.jsdelivr.net/gh/Vihaancoding/chess-with-friends@abc1234def/public/');
ok('no commit: same-origin', cdnBase({}) === '');
ok('a branch name is never used (it would be cached stale)', cdnBase({ RENDER_GIT_COMMIT: 'main' }) === '');
ok('STATIC_CDN=off wins', cdnBase({ RENDER_GIT_COMMIT: 'abc1234', STATIC_CDN: 'off' }) === '');
ok('STATIC_CDN override', cdnBase({ STATIC_CDN: 'http://localhost:9/x/' }) === 'http://localhost:9/x/');
ok('a bad override is ignored', cdnBase({ STATIC_CDN: 'javascript:alert(1)//' }) === '');

console.log('index.html rewrite');
const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
const B = 'https://cdn.example/p/';
const out = rewriteIndex(html, B);
const local = [...html.matchAll(/<script src="([\w.-]+\.js)"><\/script>/g)].map((m) => m[1]);
ok('the page has its scripts as plain tags', local.length >= 10 && local.includes('main.js'), local);
ok('every script comes from the CDN with a same-origin fallback, in order', local.every((f) => out.includes(`<script src="${B}${f}" onerror="cdnFell('${f}')"></script><script>cdnBack('${f}')</script>`)));
ok('no plain same-origin script tag is left', !/<script src="[\w.-]+\.js"><\/script>/.test(out));
ok('stylesheet from the CDN, falls back', out.includes(`<link rel="stylesheet" href="${B}main.css" onerror="this.onerror=null;CDN='';this.href='main.css'">`));
ok('the page learns the base before anything uses it', out.indexOf('var CDN="' + B + '"') > 0 && out.indexOf('var CDN=') < out.indexOf(B + 'main.css'));
ok('pieces (preloads, logo) from the CDN', !/(href|src)="\/piece\//.test(out) && out.includes(`href="${B}piece/cburnett/wK.svg"`));
ok('no base: unchanged', rewriteIndex(html, '') === html);

// ---- in the browser: a fake CDN that can be switched off ----
const PORT = 4300 + Math.floor(Math.random() * 300), CPORT = PORT + 400;
const cdnHits = [], srvHits = [];
let cdnUp = true;
const fake = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/cdn\//, '/');
  cdnHits.push(p);
  const full = path.join(PUBLIC, path.normalize(p));
  if (!cdnUp || !full.startsWith(PUBLIC) || !fs.existsSync(full)) { res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); return res.end(); }
  const type = { '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' }[path.extname(full)] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' });
  res.end(fs.readFileSync(full));
}).listen(CPORT);

let srv = null;
process.on('exit', () => { if (srv) srv.kill(); });
(async () => {
  srv = spawn(process.execPath, ['-e', `
    const http = require('http'), orig = http.createServer;
    http.createServer = (fn) => orig((req, res) => { if (!req.url.startsWith('/api')) process.send(req.url); fn(req, res); });
    require(${JSON.stringify(path.join(__dirname, '..', 'server.js'))});`],
  { env: { ...process.env, PORT, SUPABASE_URL: '', NO_CYCLE_SWEEP: '1', STATIC_CDN: `http://localhost:${CPORT}/cdn/` }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  srv.on('message', (u) => srvHits.push(u.split('?')[0]));
  await sleep(800);
  const api = async (route, body, who) => (await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) })).json();
  const su = await api('signup', { email: 'ann@x.io', password: 'password1', username: 'ann' });
  const me = { name: su.name, token: su.token };
  const br = await chromium.launch();
  const open = async () => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 860 } });
    await ctx.addInitScript((x) => localStorage.setItem('chess:user', JSON.stringify(x)), me);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); });
    return page;
  };
  const engineRuns = (page) => page.evaluate(() => new Promise((done) => {
    const w = Stockfish.worker(); const t = setTimeout(() => done('timeout'), 20000);
    w.onmessage = (e) => { if (String(e.data) === 'uciok') { clearTimeout(t); w.terminate(); done('uciok'); } };
    w.postMessage('uci');
  }));
  const botRuns = (page) => page.evaluate(() => new Promise((done) => {
    const w = new Worker(botJs()); const t = setTimeout(() => done('timeout'), 20000);
    w.onmessage = () => { clearTimeout(t); w.terminate(); done('ok'); };
    w.onerror = (e) => { clearTimeout(t); done('error ' + e.message); };
    w.postMessage({ type: 'analyze', id: 1, states: [Chess.initial()], hist: [], ms: 50 });
  }));

  console.log('CDN up');
  let page = await open();
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForFunction(() => typeof view !== 'undefined' && view === 'lobby', null, { timeout: 15000 });
  ok('the page works from the CDN', await page.evaluate(() => self.CDN) === `http://localhost:${CPORT}/cdn/`);
  ok('main.js and main.css came from the CDN', cdnHits.includes('/main.js') && cdnHits.includes('/main.css'), cdnHits);
  ok('this server sent only the page and worker scripts', srvHits.every((u) => u === '/' || /^\/(bot\.js|stockfish\/stockfish-19-lite-single\.js)$/.test(u)), srvHits);
  ok('the stylesheet applies', await page.evaluate(() => getComputedStyle(document.querySelector('.app')).display !== 'inline'));
  await page.evaluate(() => loadScript('/records.js'));
  ok('lazy scripts come from the CDN', cdnHits.includes('/records.js') && !srvHits.includes('/records.js'));
  ok('Stockfish runs with the wasm from the CDN', (await engineRuns(page)) === 'uciok' && cdnHits.includes('/stockfish/stockfish-19-lite-single.wasm') && !srvHits.includes('/stockfish/stockfish-19-lite-single.wasm'), srvHits);
  ok('...and its script too (a blob worker imports it): no Stockfish file from this server', cdnHits.includes('/stockfish/stockfish-19-lite-single.js') && !srvHits.some((u) => u.startsWith('/stockfish/')), srvHits);
  ok('the bot worker imports from the CDN', (await botRuns(page)) === 'ok' && cdnHits.includes('/engine.js') && !srvHits.includes('/engine.js'));
  ok('pieces from the CDN', await page.evaluate(() => PIECE_CDN) === `http://localhost:${CPORT}/cdn/piece/cburnett/`);
  await page.context().close();

  console.log('CDN down');
  cdnUp = false; srvHits.length = 0;
  page = await open();
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForFunction(() => typeof view !== 'undefined' && view === 'lobby', null, { timeout: 15000 });
  ok('the page still works', true);
  ok('every script and the stylesheet came from this server instead', ['/main.js', '/main.css', '/chess.js', '/excite.js'].every((f) => srvHits.includes(f)), srvHits);
  ok('the page knows the CDN failed', await page.evaluate(() => self.CDN) === '');
  ok('the stylesheet applies', await page.evaluate(() => getComputedStyle(document.querySelector('.app')).display !== 'inline'));
  await page.evaluate(() => { self.CDN = `http://localhost:${location.port - 0 + 400}/cdn/`; });   // as if only a later file failed
  await page.evaluate(() => loadScript('/wc.js'));
  ok('a lazy script falls back', srvHits.includes('/wc.js') && await page.evaluate(() => !!window.WcPage));
  ok('Stockfish falls back to this server\'s wasm and still answers', (await engineRuns(page)) === 'uciok' && srvHits.includes('/stockfish/stockfish-19-lite-single.wasm'), srvHits);
  ok('the bot worker falls back too', (await botRuns(page)) === 'ok' && srvHits.includes('/engine.js'));
  await page.context().close();

  await br.close(); fake.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
