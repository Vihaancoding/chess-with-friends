// Static files are gzipped and repeat loads get 304 (keeps hosting bandwidth down).
process.env.PORT = 3917; process.env.NO_CYCLE_SWEEP = '1';
require('../server.js');
const http = require('http');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '✓ ' : '✗ ') + m); };
const get = (p, h = {}) => new Promise(r => http.get({ port: 3917, path: p, headers: h }, res => { const b = []; res.on('data', d => b.push(d)); res.on('end', () => r({ s: res.statusCode, h: res.headers, n: Buffer.concat(b).length })); }));
(async () => {
  await new Promise(r => setTimeout(r, 300));
  const raw = await get('/');
  ok(raw.s === 200 && !raw.h['content-encoding'] && raw.n > 30e3, 'plain request gets the raw page');
  const gz = await get('/', { 'accept-encoding': 'gzip, br' });
  ok(gz.s === 200 && gz.h['content-encoding'] === 'gzip' && gz.n < raw.n / 2, `gzip page is smaller (${gz.n} vs ${raw.n})`);
  ok(!!gz.h.etag && gz.h['cache-control'] === 'no-cache', 'has ETag and revalidates');
  const again = await get('/', { 'accept-encoding': 'gzip', 'if-none-match': gz.h.etag });
  ok(again.s === 304 && again.n === 0, 'repeat visit is a 304 with no body');
  const main = await get('/main.js', { 'accept-encoding': 'gzip' });
  ok(main.s === 200 && main.h['content-encoding'] === 'gzip' && main.n < 300e3, `the page's main script is gzipped (${main.n})`);
  const js = await get('/openings.js', { 'accept-encoding': 'gzip' });
  ok(js.s === 200 && js.h['content-encoding'] === 'gzip' && /javascript/.test(js.h['content-type']), 'scripts are gzipped too');
  ok((await get('/nope.js')).s === 404, 'missing file is 404');
  ok((await get('/../package.json')).s !== 200, 'no path escape');
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
