// Local dev server: node server.js  (on Vercel, api/index.js + public/ are used instead)
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const handler = require('./lib/app');
const store = require('./lib/store');
const realtime = require('./lib/realtime');
const outage = require('./lib/outage');
const DEV_LATENCY = +process.env.DEV_LATENCY_MS || 0;
// One long-running process serves every game: a stray rejected promise in background work must be logged, not take the
// whole server (and every game in progress) down with it, which is Node's default.
process.on('unhandledRejection', (e) => console.error('unhandled rejection:', e && e.stack ? e.stack : e));

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

// Static files: gzip once per file version and answer repeat visits with 304 (ETag), so a page load
// costs ~250 KB the first time and almost nothing after. Hosts bill by bandwidth; index.html alone is ~900 KB raw.
const zlib = require('zlib');
const staticCache = new Map();   // full path (and page) -> { mtimeMs, size, type, raw, gz, etag }
// With a CDN (lib/cdn.js: jsDelivr pinned to the deployed commit), index.html points its scripts and styles there and
// this server only sends the page itself (plus any file the CDN failed to deliver).
const cdn = require('./lib/cdn');
const CDN_BASE = cdn.cdnBase();
const INDEX = path.join(PUBLIC, 'index.html');
const seo = require('./lib/seo'), ORIGIN = (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
function serveStatic(req, res, full, page = '/') {   // page: which of index.html's pages this is (lib/seo.js)
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    const key = full === INDEX ? full + page : full; let hit = staticCache.get(key);
    const send = () => {
      const h = { 'Content-Type': hit.type, ETag: hit.etag, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' };
      if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(hit.etag)) { res.writeHead(304, h); return res.end(); }
      const ae = req.headers['accept-encoding'] || '', br = hit.br && /\bbr\b/.test(ae), gz = !br && hit.gz && /\bgzip\b/.test(ae);
      if (br || gz) h['Content-Encoding'] = br ? 'br' : 'gzip';
      res.writeHead(200, h);
      res.end(req.method === 'HEAD' ? undefined : br ? hit.br : gz ? hit.gz : hit.raw);
    };
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return send();
    fs.readFile(full, (err2, raw) => {
      if (err2) { res.writeHead(404); return res.end('Not found'); }
      if (full === INDEX && CDN_BASE) raw = Buffer.from(cdn.rewriteIndex(raw.toString('utf8'), CDN_BASE));
      if (full === INDEX) raw = Buffer.from(seo.head(raw.toString('utf8').replace(/__ORIGIN__/g, ORIGIN), page, ORIGIN));   // link-preview tags need absolute addresses
      if (full === INDEX && page === '/puzzle') raw = Buffer.from(cdn.puzzleHead(raw.toString('utf8'), CDN_BASE));
      const type = MIME[path.extname(full)] || 'application/octet-stream';
      const gz = raw.length > 1024 && !/^image\/(png|jpe?g|gif|webp)/.test(type) ? zlib.gzipSync(raw, { level: 9 }) : null;
      const etag = '"' + require('crypto').createHash('sha1').update(raw).digest('base64url').slice(0, 20) + '"';
      hit = { mtimeMs: st.mtimeMs, size: st.size, type, raw, gz: gz && gz.length < raw.length ? gz : null, br: null, etag };
      staticCache.set(key, hit);
      // the home page: the one file the CDN never serves. Brotli is a sixth smaller than gzip but slow to make, so it is made on the side
      if (key === INDEX + '/') { const it = hit; zlib.brotliCompress(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }, (e, b) => { if (!e && b.length < raw.length) it.br = b; }); }
      send();
    });
  });
}

const bw = require('./lib/bw');
const server = http.createServer((req, res) => {
  let url; try { url = new URL(req.url, 'http://x'); decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end('Bad request'); }   // "GET //" or a broken %: uncaught, it would stop the server
  if (url.pathname === '/api/events') return realtime.sseHandler(req, res).catch((e) => { console.error('live updates:', e && e.message); if (!res.headersSent) res.writeHead(500); res.end(); });
  if (url.pathname.startsWith('/post/')) { const b = handler.postPicture(url.pathname.slice(6)); res.writeHead(b ? 200 : 404, b ? { 'Content-Type': 'image/jpeg', 'Content-Length': b.length } : {}); return res.end(b || 'Not found'); }   // a swipe post's pictures, while Instagram fetches them
  if (url.pathname.startsWith('/d/')) return handler(req, res);                  // The Damage Report share page
  if (url.pathname === '/api') {
    if (DEV_LATENCY) return setTimeout(() => handler(req, res), DEV_LATENCY);   // simulate a slow network while developing
    const wait = outage.ready();                                                 // only until the first request after a start has been through
    return wait ? wait.then(() => handler(req, res)) : handler(req, res);
  }
  const bot = seo.file(url.pathname, ORIGIN); if (bot) { res.writeHead(200, { 'Content-Type': bot.type }); return res.end(req.method === 'HEAD' ? undefined : bot.body); }
  const file = url.pathname === '/' || /^\/(puzzle|p\d{1,6}|learn-[a-z]{1,20}|7days)$/.test(url.pathname) ? '/index.html' : url.pathname;
  const full = path.join(PUBLIC, path.normalize(file));
  if (!full.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  serveStatic(req, res, full, seo.pageOf(url));
});
// the monthly data meter (lib/bw.js): every byte sent on every connection, counted as it goes
const conns = new Set();
const meter = (sock) => { const n = sock.bytesWritten || 0; bw.add(n - (sock.bwSeen || 0)); sock.bwSeen = n; };
server.on('connection', (sock) => { conns.add(sock); sock.on('close', () => { meter(sock); conns.delete(sock); }); });
setInterval(() => { for (const s of conns) meter(s); }, 15e3).unref();
if (!process.env.NO_BW_METER) bw.start(store);
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  ♞ Chess is running! (${store.persistent ? 'Supabase storage' : 'in-memory storage — resets on restart'}, live updates: ${realtime.mode}${DEV_LATENCY ? `, +${DEV_LATENCY}ms simulated latency` : ''})\n`);
  console.log(`  You:      http://localhost:${PORT}`);
  if (CDN_BASE) console.log(`  Static files from: ${CDN_BASE}`);
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) console.log(`  Friends on your Wi-Fi: http://${i.address}:${PORT}`);
  console.log('');
});
// competitive cycles: deadlines, reminders and new cycles on time even when nobody is browsing
// (one sweep at a time: with a slow database a sweep can outlast the minute, and overlapping ones would pile up)
let sweeping = false;
outage.start();
if (handler.cycleSweep && !process.env.NO_CYCLE_SWEEP) setInterval(() => { if (sweeping) return; sweeping = true; Promise.resolve(outage.ready()).then(() => handler.cycleSweep()).catch(() => {}).finally(() => { sweeping = false; }); }, 60e3).unref();
// a due reel is started from here too (lib/autopost.js tick), as GitHub's schedule skips runs: soon after waking up, then every 5 minutes
const reelTick = () => handler.reelTick().catch((e) => console.error('reel timer failed:', e.message));
if (handler.reelTick && process.env.AUTOPOST_GITHUB_TOKEN) { setTimeout(reelTick, 20e3).unref(); setInterval(reelTick, 5 * 60e3).unref(); }
// a copy of the database about once a day (lib/backup.js), whenever the site is awake; not right at the start, when people are waiting for it
if (handler.backupTick && store.persistent) { const t = () => handler.backupTick().catch((e) => console.error('backup timer failed:', e.message)); setTimeout(t, +process.env.BACKUP_FIRST_MS || 3 * 60e3).unref(); setInterval(t, 30 * 60e3).unref(); }
