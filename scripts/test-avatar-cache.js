// Profile pictures are downloaded once: an ETag that is the picture's version, 304 for a browser that has it, a URL that
// names the version is cached for good, and the game screen's 2-minute refresh is a conditional request that only
// downloads a picture again when it changed.
// Run: node scripts/test-avatar-cache.js
process.env.PORT = 5080 + Math.floor(Math.random() * 40); process.env.NO_CYCLE_SWEEP = '1'; process.env.SUPABASE_URL = ''; process.env.STATIC_CDN = 'off';
const http = require('http'), served = [];   // what the server really answered for bob's picture (the browser reports a 304 as 200)
const oc = http.createServer; http.createServer = (fn) => oc((req, res) => { if (/r=avatar&n=bob/.test(req.url) && req.headers['user-agent'] && /Chrome/.test(req.headers['user-agent'])) res.on('finish', () => served.push(res.statusCode)); fn(req, res); });
require('../server.js');
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const ok = (c, m, got) => { c ? pass++ : fail++; console.log((c ? '✓ ' : '✗ ') + m + (c || got === undefined ? '' : '  got: ' + JSON.stringify(got))); };
const B = `http://localhost:${process.env.PORT}`;
const api = async (r, b, w) => (await fetch(`${B}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(w ? { 'x-name': w.name, 'x-token': w.token } : {}) }, body: JSON.stringify(b || {}) })).json();
// a real 1x1 png
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PNG2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
(async () => {
  await new Promise((r) => setTimeout(r, 400));
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const a = await su('ann'), b = await su('bob');
  const s1 = await api('avatar_set', { img: PNG }, b);
  const r1 = await fetch(`${B}/api?r=avatar&n=bob`), tag = r1.headers.get('etag');
  ok(r1.status === 200 && tag === `"a${s1.at}"` && /max-age=120/.test(r1.headers.get('cache-control')), 'a picture: its version as the ETag, short cache', [r1.status, tag]);
  ok((await fetch(`${B}/api?r=avatar&n=bob`, { headers: { 'if-none-match': tag } })).status === 304, 'the browser has it: 304, no body');
  ok(/immutable/.test((await fetch(`${B}/api?r=avatar&n=bob&v=${s1.at}`)).headers.get('cache-control')), 'a URL naming the version: cached for good');
  ok(/immutable/.test((await fetch(`${B}/api?r=avatar&n=bob&e=${encodeURIComponent(tag)}`)).headers.get('cache-control')), '...also by its ETag');
  ok(!/immutable/.test((await fetch(`${B}/api?r=avatar&n=bob&v=123`)).headers.get('cache-control')), 'an old version in the URL: not cached for good');
  const none = await fetch(`${B}/api?r=avatar&n=ann`);
  ok(none.status === 404 && /max-age=300/.test(none.headers.get('cache-control')), 'no picture: 404');

  // the game screen
  const { code } = await api('create', { tc: { base: 600, inc: 0 }, color: 'w' }, a); await api('join', { code }, b);
  const br = await chromium.launch(), page = await br.newPage({ viewport: { width: 1280, height: 860 } });
  const hits = served;
  await page.addInitScript((u) => localStorage.setItem('chess:user', JSON.stringify(u)), a);
  await page.goto(`${B}/?game=${code}`);
  await page.waitForFunction(() => typeof snap !== 'undefined' && snap && snap.players.b);
  await page.waitForTimeout(800);
  const first = hits.length;
  ok(first >= 1 && hits.includes(200), "the opponent's picture is loaded", hits);
  await page.evaluate(() => avRefresh()); await page.waitForTimeout(600);
  await page.evaluate(() => avRefresh()); await page.waitForTimeout(600);
  ok(hits.slice(first).every((s) => s === 304) && hits.length - first === 2, 'refreshing an unchanged picture: only 304s', hits);
  ok(await page.evaluate(() => !!document.querySelector('.avatar[data-avn="bob"] img.avi')), 'the picture is still shown');
  await new Promise((r) => setTimeout(r, 1100));   // a later version (the change throttle)
  const s2 = await api('avatar_set', { img: PNG2 }, b);
  ok(!!s2.ok, 'bob changes his picture', s2);
  const n0 = hits.length;
  await page.evaluate(() => avRefresh()); await page.waitForTimeout(900);
  const src = await page.evaluate(() => (document.querySelector('.avatar[data-avn="bob"] img.avi') || {}).src || '');
  ok(src.includes('&e=') && src.includes(encodeURIComponent(`"a${s2.at}"`)), 'a changed picture: shown again under its new version', src);
  ok(hits.slice(n0).filter((s) => s === 200).length >= 1, 'and downloaded again', hits.slice(n0));
  await br.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
