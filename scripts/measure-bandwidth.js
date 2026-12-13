// Bandwidth meter: how many bytes the server sends (as sent on the wire: headers + compressed bodies) for a
// first page load, a repeat load, an idle lobby, both players of a live game and a spectator.
// Run: node scripts/measure-bandwidth.js            (MINUTES=10 by default; RT=none to measure with live updates off;
//      FAKE_CDN=1 to serve static files from a local stand-in for jsDelivr)
// Counts only what THIS server sends (what the host bills); jsDelivr and Supabase traffic is not counted.
// No request routing here: Playwright turns the browser cache off for a context that routes, and repeat loads need it.
const http = require('http');
const MIN = +process.env.MINUTES || 10;
process.env.PORT = process.env.PORT || String(4600 + Math.floor(Math.random() * 300));
process.env.NO_CYCLE_SWEEP = '1'; process.env.SUPABASE_URL = '';
if (process.env.RT === 'none') process.env.VERCEL = '1';   // realtime.js: no push at all, the client polls
const PORT = +process.env.PORT;

// ---- the meter: bytes written to each socket, per request, tagged by the x-meter header each browser sends ----
const tally = new Map();   // tag -> Map(key -> { n, bytes })
const open = new Set();    // responses still streaming (SSE)
const add = (tag, key, bytes) => { if (!tally.has(tag)) tally.set(tag, new Map()); const m = tally.get(tag), e = m.get(key) || { n: 0, bytes: 0 }; e.n++; e.bytes += bytes; m.set(key, e); };
const origCreate = http.createServer;
http.createServer = (fn) => origCreate((req, res) => {
  const u = new URL(req.url, 'http://x'), tag = req.headers['x-meter'] || 'other';
  const key = u.pathname === '/api' ? 'api:' + (u.searchParams.get('r') || '?') : u.pathname === '/api/events' ? 'sse' + (req.method === 'POST' ? '-topics' : '') : 'static:' + u.pathname;
  const s = req.socket, start = s.bytesWritten, rec = { tag, key, s, start, done: false };
  open.add(rec);
  const fin = () => { if (rec.done) return; rec.done = true; open.delete(rec); const n = s.bytesWritten - start; add(tag, key === 'api:sync' && n > 600 ? 'api:sync (full state)' : key, n); };
  res.on('finish', fin); res.on('close', fin);
  fn(req, res);
});
function snapshot() {   // totals so far, counting the open streams up to now
  const out = {};
  for (const [tag, m] of tally) { out[tag] = {}; for (const [k, e] of m) out[tag][k] = { ...e }; }
  for (const r of open) { const t = out[r.tag] = out[r.tag] || {}; const e = t[r.key] = t[r.key] || { n: 0, bytes: 0 }; e.n++; e.bytes += r.s.bytesWritten - r.start; }
  return out;
}
const diff = (a, b) => { const o = {}; for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) { const x = (b || {})[k] || { n: 0, bytes: 0 }, y = (a || {})[k] || { n: 0, bytes: 0 }; if (x.bytes - y.bytes || x.n - y.n) o[k] = { n: x.n - y.n, bytes: x.bytes - y.bytes }; } return o; };
const sum = (o) => Object.values(o).reduce((s, e) => s + e.bytes, 0);
// FAKE_CDN=1: a local stand-in for jsDelivr (lib/cdn.js), not counted, so the numbers show what this server still sends
if (process.env.FAKE_CDN) {
  const fs = require('fs'), path = require('path'), PUB = path.join(__dirname, '..', 'public'), CP = PORT + 1;
  origCreate((req, res) => {
    const f = path.join(PUB, path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, HEAD' }); return res.end(); }   // the x-meter header makes browsers ask first
    if (!f.startsWith(PUB) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); return res.end(); }
    const type = { '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' }[path.extname(f)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=31536000, immutable' });
    res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(f));
  }).listen(CP);
  process.env.STATIC_CDN = `http://localhost:${CP}/`;
}
require('../server.js');

const { chromium } = require('playwright');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => {
  const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-meter': 'setup', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) });
  return { status: r.status, ...(await r.json()) };
};
const kb = (b) => (b / 1024).toFixed(1) + ' KB';

(async () => {
  await sleep(500);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const [ann, bob, cat, dan, eve] = await Promise.all(['ann', 'bob', 'cat', 'dan', 'eve'].map(su));
  const br = await chromium.launch();
  const ctxFor = async (u, tag) => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 860 }, extraHTTPHeaders: { 'x-meter': tag } });
    await ctx.addInitScript((x) => { try { if (!localStorage.getItem('chess:user')) localStorage.setItem('chess:user', JSON.stringify(x)); } catch {} }, u);
    return ctx;
  };
  const report = {};
  // 1) first load and repeat load (a signed-in player landing on the lobby; 15 s each, so lazy loads are counted)
  const F = await (await ctxFor(eve, 'first')).newPage();
  await F.goto(`http://localhost:${PORT}/`); await sleep(15000);
  report.first = snapshot().first || {};
  const F2 = await F.context().newPage(); await F.close();
  const before = snapshot().first;
  await F2.goto(`http://localhost:${PORT}/`); await sleep(15000);
  report.repeat = diff(before, snapshot().first);
  await F2.close();

  // 2) everyone else, at the same time, for MIN minutes
  const created = await api('create', { tc: { base: 900, inc: 10 }, color: 'w' }, ann);
  const code = created.code;
  const A = await (await ctxFor(ann, 'playerW')).newPage(), B = await (await ctxFor(bob, 'playerB')).newPage();
  const S = await (await ctxFor(dan, 'spectator')).newPage(), L = await (await ctxFor(cat, 'lobby')).newPage();
  await Promise.all([A.goto(`http://localhost:${PORT}/?game=${code}`), L.goto(`http://localhost:${PORT}/`)]);
  await A.waitForFunction(() => typeof snap !== 'undefined' && snap && snap.code);
  await B.goto(`http://localhost:${PORT}/?game=${code}`);
  await B.waitForFunction(() => snap && snap.players.w && snap.players.b);
  await S.goto(`http://localhost:${PORT}/?game=${code}`);
  await sleep(10000);
  const t0 = snapshot(), end = Date.now() + MIN * 60e3;
  let moves = 0;
  const mover = async (P) => {   // a move every 4-8 seconds of its own turn: random, but no captures or endings (a long game)
    while (Date.now() < end) {
      await sleep(4000 + Math.random() * 4000);
      const r = await P.evaluate(() => { if (!snap || snap.status.over || snap.state.turn !== snap.you) return 0; const all = Chess.legalMoves(snap.state); if (!all.length) return 0; const keep = all.filter((x) => !snap.state.board[x.to] && !Chess.status(Chess.apply(snap.state, x)).over); const ms = keep.length ? keep : all; const m = ms[Math.floor(Math.random() * ms.length)]; send(m.from, m.to, m.promo); return 1; }).catch(() => 0);
      moves += r;
    }
  };
  await Promise.all([mover(A), mover(B), sleep(MIN * 60e3)]);
  const over = await A.evaluate(() => snap.status.over);
  const t1 = snapshot();
  for (const tag of ['lobby', 'playerW', 'playerB', 'spectator']) report[tag] = diff(t0[tag], t1[tag]);
  await br.close();

  const rows = [];
  console.log(`\nrealtime: ${require('../lib/realtime').mode}, ${MIN} min, ${moves} moves played${over ? ' (game ended early!)' : ''}\n`);
  for (const [tag, o] of Object.entries(report)) {
    const tot = sum(o), st = sum(Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith('static:')))), sse = sum(Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith('sse'))));
    console.log(`${tag.padEnd(10)} total ${kb(tot).padStart(10)}   static ${kb(st).padStart(10)}   api ${kb(tot - st - sse).padStart(10)}   sse ${kb(sse).padStart(9)}`);
    rows.push({ tag, tot, st, sse });
    for (const [k, e] of Object.entries(o).sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 14)) console.log(`     ${k.padEnd(34)} ${String(e.n).padStart(5)} req ${kb(e.bytes).padStart(10)}`);
  }
  if (process.env.JSON_OUT) require('fs').writeFileSync(process.env.JSON_OUT, JSON.stringify({ min: MIN, rt: require('../lib/realtime').mode, report }, null, 1));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
