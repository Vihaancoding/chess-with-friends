// A move is never lost: the server goes down in the middle of a timed game and comes back. The move stays on the board
// and is sent by itself (also after a reload), the host's error pages are not taken for an answer, and the time the
// server was down is not charged to anyone. Uses a small stand-in for the database that outlives the server.
// Run: node scripts/test-never-lose-move.js (needs Playwright)
const http = require('http'), path = require('path'), { spawn } = require('child_process'), { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), PORT = 4310 + Math.floor(Math.random() * 40), DBP = PORT + 100, B = `http://localhost:${PORT}`;
const db = new Map(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const saved = (k) => { const v = db.get(k).value; return v.z ? JSON.parse(require('zlib').brotliDecompressSync(Buffer.from(v.z, 'base64'))) : v; };   // games are saved compressed (lib/store.js)
const dbs = http.createServer((req, res) => {
  let s = ''; req.on('data', (d) => { s += d; }); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), q = u.searchParams, m = req.method, b = s ? JSON.parse(s) : null;
    const out = (c, v) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(c === 204 ? undefined : JSON.stringify(v)); };
    if (!u.pathname.endsWith('/kv')) return out(200, {});
    const key = q.get('key') || '', eq = key.startsWith('eq.') ? key.slice(3) : null, row = (k) => ({ key: k, ...db.get(k) });
    if (m === 'GET') {
      if (eq != null) return out(200, db.has(eq) ? [row(eq)] : []);
      const f = /value:value->(\w+)/.exec(q.get('select') || ''), ks = key.startsWith('in.') ? key.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, '')) : [];
      return out(200, ks.filter((k) => db.has(k)).map((k) => (f ? { ...row(k), value: row(k).value[f[1]] } : row(k))));
    }
    if (m === 'POST') { if (db.has(b.key) && !/merge-duplicates/.test(req.headers.prefer || '')) return out(409, {}); db.set(b.key, { value: b.value, expires_at: b.expires_at }); return out(201, null); }
    if (m === 'PATCH') {
      const c = db.get(eq), vf = q.get('value->>v'), lt = q.get('expires_at'); if (!c) return out(200, []);
      if (lt && !(c.expires_at && new Date(c.expires_at) < new Date(lt.slice(3)))) return out(200, []);
      if (vf === 'is.null' ? c.value.v != null : vf && String(c.value.v) !== vf.slice(3)) return out(200, []);
      db.set(eq, { value: b.value, expires_at: b.expires_at }); return out(200, [{ key: eq }]);
    }
    db.delete(eq); out(204);
  });
});
let srv = null;
const up = async () => { srv = spawn(process.execPath, [ROOT + '/server.js'], { env: { ...process.env, PORT, SUPABASE_URL: `http://localhost:${DBP}`, SUPABASE_SERVICE_KEY: 'k', OUTAGE_BEAT_MS: '1000', NO_BW_METER: '1', STORE_PACK: '1', NO_CYCLE_SWEEP: '1' }, stdio: process.env.LOGS ? 'inherit' : 'ignore' }); for (let i = 0; i < 100; i++) { try { await fetch(B + '/main.css', { method: 'HEAD' }); return; } catch { await sleep(50); } } };
const down = () => new Promise((r) => { srv.once('exit', r); srv.kill('SIGKILL'); });
const call = async (u, r, b) => (await fetch(`${B}/api?r=${r}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(u ? { 'x-name': u.name, 'x-token': u.token } : {}) }, body: JSON.stringify(b || {}) })).json();
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
(async () => {
  await new Promise((r) => dbs.listen(DBP, r)); await up();
  const br = await chromium.launch();
  try {
    for (const n of ['alice', 'bobby']) db.set('areq:ok:' + n + '@x.io', { value: { srv: '1' }, expires_at: null });   // sign-up needs an approved email
    const mk = (n) => call(null, 'signup', { email: n + '@x.io', password: 'password1', username: n }), a = await mk('alice'), b = await mk('bobby');
    const g = await call(a, 'create', { color: 'w', tc: { base: 600, inc: 0 } }); await call(b, 'join', { code: g.code });
    if (!a.token || !b.token || !g.code) throw new Error('setup: ' + JSON.stringify([a, b, g]));
    const mv = (u, f, t) => call(u, 'move', { code: g.code, from: sq(f), to: sq(t) }), room = () => call(a, 'room', { code: g.code });
    const until = async (n, ms = 9000) => { let r, t = Date.now(); do { r = await room().catch(() => ({})); if (r.moves && r.moves.length >= n) break; await sleep(150); } while (Date.now() - t < ms); return r; };
    await mv(a, 'e2', 'e4'); await mv(b, 'e7', 'e5'); await mv(a, 'g1', 'f3');
    const ctx = await br.newContext(), p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.route(/cdn\.jsdelivr\.net/, (r) => r.abort());
    await p.addInitScript(([n, t]) => localStorage.setItem('chess:user', JSON.stringify({ name: n, token: t })), [b.name, b.token]);
    const open = async (n) => { await p.goto(`${B}/?game=${g.code}`); await p.waitForFunction((n) => typeof snap !== 'undefined' && snap && snap.moves.length >= n, n, { timeout: 8000 }).catch(async (e) => { console.log('page:', errs, await p.evaluate(() => [view, gameCode, snap && snap.moves.length, document.querySelector('#sub').textContent])); throw e; }); };
    const send = (f, t) => p.evaluate(([f, t]) => { send(f, t); }, [sq(f), sq(t)]), len = () => p.evaluate(() => snap && snap.moves.length), kept = () => p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('chess:move:')).length);
    await open(3); await sleep(2500);

    console.log('the server is down for 15 seconds');
    const before = (await room()).clock.b;
    await down(); const t0 = Date.now(); await send('b8', 'c6');
    let min = 9; while (Date.now() - t0 < 15000) { min = Math.min(min, await len()); await sleep(250); }
    ok('the move stays on the board the whole time', min === 4, min);
    ok('a line says it is saved and will be sent', await p.isVisible('#moveWait'));
    await up(); let r = await until(4);
    ok('it is sent by itself when the server is back', r.moves && r.moves[3] === 'Nc6', r.moves);
    const lost = before - r.clock.b;
    ok(`the 15 seconds are not charged to the player (${(lost / 1000).toFixed(1)}s used)`, lost < 5000, lost);
    ok('nor to the opponent', r.clock.w > 580000, r.clock);
    await sleep(800); ok('the line goes away and nothing is left waiting', !(await p.isVisible('#moveWait')) && (await kept()) === 0);

    console.log('the host answers with its own error page');
    await mv(a, 'f1', 'b5'); await p.waitForFunction(() => snap.moves.length >= 5);
    let bad = 3; await p.route(/\/api\?r=move/, (r) => (bad-- > 0 ? r.fulfill({ status: [502, 404, 503][bad], contentType: 'text/html', body: '<h1>Bad gateway</h1>' }) : r.continue()));
    await send('a7', 'a6'); r = await until(6);
    ok('502, 503 and a host\'s 404 page are not taken for a refusal', r.moves[5] === 'a6' && (await len()) >= 6, r.moves);
    await p.unroute(/\/api\?r=move/);

    console.log('reload before it could be sent');
    await mv(a, 'b5', 'a4'); await p.waitForFunction(() => snap.moves.length >= 7);
    let block = true; await p.route(/\/api\?r=move/, (r) => (block ? r.abort() : r.continue()));
    await send('g8', 'f6'); await sleep(600); ok('the move is kept in the browser', (await kept()) === 1);
    ok('and has not reached the server', (await room()).moves.length === 7);
    block = false; await open(7); r = await until(8);
    ok('after the reload it is sent', r.moves[7] === 'Nf6', r.moves);
    await sleep(500); ok('and forgotten', (await kept()) === 0);

    console.log('a kept move that no longer fits');
    await mv(a, 'e1', 'g1'); await p.waitForFunction(() => snap.moves.length >= 9);
    await p.evaluate((c) => localStorage.setItem('chess:move:' + c, JSON.stringify({ n: 'bobby', at: Date.now(), k: 'other', body: { code: c, from: 12, to: 20, ply: 9 } })), g.code);
    await open(9); await sleep(1500);
    ok('is dropped, not played', (await room()).moves.length === 9 && (await kept()) === 0);
    block = false; await p.unroute(/\/api\?r=move/);
    await p.evaluate(([f, t]) => { send(f, t); }, [sq('f8'), sq('e7')]); await until(10);

    console.log('both players are on another page, and nobody moves');
    const p2 = await ctx.newPage(); await p2.route(/cdn\.jsdelivr\.net/, (r) => r.abort());
    await p2.addInitScript(([n, t]) => localStorage.setItem('chess:user', JSON.stringify({ name: n, token: t })), [a.name, a.token]);
    await p2.goto(`${B}/?game=${g.code}`); await p2.waitForFunction(() => typeof snap !== 'undefined' && snap && snap.moves.length >= 10);
    const shown = () => p2.evaluate(() => snap.clock.w - (Date.now() - snapAt)), s0 = await shown();
    await down(); await sleep(6000); await up(); await sleep(4000);
    const s1 = await shown(), real = (await room()).clock.w;
    ok(`an open page shows the corrected clock without a move (${((s0 - s1) / 1000).toFixed(1)}s used)`, s0 - s1 < 7000 && Math.abs(s1 - real) < 1000, [s0, s1, real]);
    await p2.close(); await p.goto(B + '/?learn'); await sleep(33000);
    ok('a running clock still counts when its players have left the game page', db.get('alive').value.idle === false, db.get('alive').value);

    console.log('nobody was playing when the server stopped');
    db.set('alive', { value: { ts: Date.now() - 60000, idle: true, out: [] }, expires_at: null }); await p.close();
    await down(); db.set('alive', { value: { ts: Date.now() - 60000, idle: true, out: [] }, expires_at: null });
    const w0 = saved('room:' + g.code).clock; await sleep(1500); await up(); r = await room();
    ok('no time is given back', w0.w - r.clock.w > 1400, w0.w - r.clock.w);
    ok('no errors on the page', !errs.length, errs);
  } finally { await br.close(); srv.kill('SIGKILL'); dbs.close(); dbs.closeAllConnections(); }
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); if (srv) srv.kill('SIGKILL'); process.exit(1); });
