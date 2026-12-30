// Database meter: how many bytes this server sends to Supabase for a few whole games (a stand-in counts them, by kind of key).
// Hosts bill that as outbound data too. scripts/measure-bandwidth.js measures what goes to the players.
// Run: node scripts/measure-database.js   (GAMES=3, STORE_PACK=0 for plain)
const http = require('http'), path = require('path'), root = path.join(__dirname, '..'), DP = 5710;
const db = new Map(), T = {}; let on = false;
const kind = (k) => String(k).replace(/^srv\d+:/, '').replace(/:.*/, ':*');
const srv = http.createServer((q, r) => { const s = q.socket, st = s.seen || 0; let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => {
  const u = new URL(q.url, 'http://x'), P = u.searchParams; let keys = [], out = null, code = 200, body = b ? JSON.parse(b) : null, ks = P.get('key');
  if (ks && ks.startsWith('eq.')) keys = [ks.slice(3)]; else if (ks && ks.startsWith('in.(')) keys = ks.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, '')); else if (body) keys = [body.key];
  if (on) { const n = s.bytesRead - st, id = q.method + ' ' + kind(keys[0]) + (keys.length > 1 ? '+' : ''), e = T[id] = T[id] || { n: 0, b: 0, body: 0 }; e.n++; e.b += n; e.body += b.length; } s.seen = s.bytesRead;
  const row = (k) => db.get(k), m = (k) => { const x = row(k); if (!x) return false; const vf = P.get('value->>v'); if (vf != null) { const v = x.value && x.value.v; if (vf === 'is.null' ? v != null : String(v) !== vf.slice(3)) return false; } const ef = P.get('expires_at'); if (ef && !(x.expires_at && new Date(x.expires_at) < new Date(ef.slice(3)))) return false; return true; };
  if (q.method === 'GET') { const f = /value:value->(\w+)/.exec(P.get('select') || ''); out = keys.filter(row).map((k) => ({ ...row(k), key: k, value: f ? row(k).value[f[1]] : row(k).value })); }
  else if (q.method === 'POST') { if (row(body.key) && !/merge/.test(q.headers.prefer || '')) { code = 409; out = {}; } else { db.set(body.key, { value: body.value, expires_at: body.expires_at }); code = 201; } }
  else if (q.method === 'PATCH') { const h = keys.filter(m); h.forEach((k) => db.set(k, { value: body.value, expires_at: body.expires_at })); out = h.map((key) => ({ key })); }
  else { keys.forEach((k) => db.delete(k)); code = 204; }
  r.writeHead(code, { 'Content-Type': 'application/json' }); r.end(out ? JSON.stringify(out) : ''); }); });
process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); });
srv.listen(DP, async () => {
  Object.assign(process.env, { SUPABASE_URL: 'http://localhost:' + DP, SUPABASE_SERVICE_KEY: 'eyJ' + 'x'.repeat(216), ADMIN_KEY: 'k', PORT: String(DP + 1), LITE: '1', STORE_PACK: process.env.STORE_PACK || '1', NO_CYCLE_SWEEP: '1', NO_BW_METER: '1' });
  const log = console.log; console.log = () => {}; require(path.join(root, 'server.js')); const C = require(path.join(root, 'public/chess.js')); console.log = log;
  const api = async (r, b, w) => (await fetch(`http://localhost:${DP + 1}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(w ? { 'x-name': w.name, 'x-token': w.token } : {}) }, body: JSON.stringify(b || {}) })).json();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); await sleep(500);
  const U = [], r0 = await api('signup', { email: 'p0@x.io', password: 'password1', username: 'player0' }); U.push({ name: r0.name, token: r0.token });
  for (let i = 1; i < 20; i++) { const u = { ...db.get('user:player0').value, name: 'player' + i, email: 'p' + i + '@x.io', token: 'tok' + i }; db.set('user:player' + i, { value: u, expires_at: null }); U.push({ name: u.name, token: u.token }); }
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, [A, B] = U; await api('room', { code: 'NONE' }, A);
  const N = +process.env.GAMES || 3, tot = () => Object.values(T).reduce((s, e) => s + e.b, 0); on = true; const per = [];
  for (let g = 0; g < N; g++) { const t0 = tot(), c = (await api('create', { color: 'w', tc: { base: 300, inc: 3 } }, A)).code; await api('join', { code: c }, B); let done = 0;
    for (let i = 0; i < 80; i++) { const w = i % 2 ? B : A, s = await api('room', { code: c }, w); if (!s.status) { console.log('bad', i, JSON.stringify(s).slice(0,300)); process.exit(1); } if (s.status.over) break; const all = C.legalMoves(s.state), keep = all.filter((x) => !s.state.board[x.to]), m = (keep.length ? keep : all)[Math.floor(rnd() * (keep.length || all.length))];
      await api('move', { code: c, from: m.from, to: m.to, promo: m.promo }, w); done++; }
    const t1 = tot(); await api('resign', { code: c }, A); await sleep(1500); per.push([done + ' moves', Math.round(t1 - t0), 'end ' + Math.round(tot() - t1)]); }
  const L = Object.entries(T).sort((a, b) => b[1].b - a[1].b), sum = tot(); console.log(JSON.stringify(per)); console.log(`${N} games: ${(sum / 1024).toFixed(0)} KB sent to the database = ${(sum / 1024 / N).toFixed(0)} KB a game`);
  for (const [k, e] of L.slice(0, 22)) console.log(k.padEnd(28), String(e.n).padStart(5), (e.b / 1024).toFixed(1).padStart(8) + ' KB', 'body', (e.body / 1024).toFixed(1)); process.exit(0); });
