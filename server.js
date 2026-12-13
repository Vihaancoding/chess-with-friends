// Local dev server: node server.js  (on Vercel, api/index.js + public/ are used instead)
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const handler = require('./lib/app');
const store = require('./lib/store');
const realtime = require('./lib/realtime');
const DEV_LATENCY = +process.env.DEV_LATENCY_MS || 0;

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };

// Static files: gzip once per file version and answer repeat visits with 304 (ETag), so a page load
// costs ~250 KB the first time and almost nothing after. Hosts bill by bandwidth; index.html alone is ~900 KB raw.
const zlib = require('zlib');
const staticCache = new Map();   // full path -> { mtimeMs, size, type, raw, gz, etag }
function serveStatic(req, res, full) {
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    let hit = staticCache.get(full);
    const send = () => {
      const h = { 'Content-Type': hit.type, ETag: hit.etag, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' };
      if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(hit.etag)) { res.writeHead(304, h); return res.end(); }
      const gz = hit.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      if (gz) h['Content-Encoding'] = 'gzip';
      res.writeHead(200, h);
      res.end(req.method === 'HEAD' ? undefined : gz ? hit.gz : hit.raw);
    };
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return send();
    fs.readFile(full, (err2, raw) => {
      if (err2) { res.writeHead(404); return res.end('Not found'); }
      const type = MIME[path.extname(full)] || 'application/octet-stream';
      const gz = raw.length > 1024 && !/^image\/(png|jpe?g|gif|webp)/.test(type) ? zlib.gzipSync(raw, { level: 9 }) : null;
      const etag = '"' + require('crypto').createHash('sha1').update(raw).digest('base64url').slice(0, 20) + '"';
      hit = { mtimeMs: st.mtimeMs, size: st.size, type, raw, gz: gz && gz.length < raw.length ? gz : null, etag };
      staticCache.set(full, hit);
      send();
    });
  });
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/events') return realtime.sseHandler(req, res);
  if (url.pathname.startsWith('/d/')) return handler(req, res);                  // The Damage Report share page
  if (url.pathname === '/api') {
    if (DEV_LATENCY) return setTimeout(() => handler(req, res), DEV_LATENCY);   // simulate a slow network while developing
    return handler(req, res);
  }
  const file = url.pathname === '/' ? '/index.html' : url.pathname;
  const full = path.join(PUBLIC, path.normalize(file));
  if (!full.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  serveStatic(req, res, full);
}).listen(PORT, '0.0.0.0', () => {
  console.log(`\n  ♞ Chess is running! (${store.persistent ? 'Supabase storage' : 'in-memory storage — resets on restart'}, live updates: ${realtime.mode}${DEV_LATENCY ? `, +${DEV_LATENCY}ms simulated latency` : ''})\n`);
  console.log(`  You:      http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) console.log(`  Friends on your Wi-Fi: http://${i.address}:${PORT}`);
  console.log('');
});
// competitive cycles: deadlines, reminders and new cycles on time even when nobody is browsing
if (handler.cycleSweep && !process.env.NO_CYCLE_SWEEP) setInterval(() => handler.cycleSweep().catch(() => {}), 60e3).unref();
