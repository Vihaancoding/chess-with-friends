// Compressed saving (STORE_PACK, lib/store.js) can be switched on and off again without losing anything: real servers take turns on one
// fake Supabase while a game is being played, and after each turn the game, its chat, the lobby chat and the game history must be whole.
// Run: node scripts/test-store-rollback.js     (OLD=<checkout of an older version>: it runs first, and again after "off, never switched on")
const http = require('http'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), PORT = 4380 + Math.floor(Math.random() * 40), DBP = PORT + 100;
const db = new Map(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
let srv = null, failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  \u2713', n); } else { failed++; console.log('  \u2717', n, '\n      got:', JSON.stringify(g)); } };
const api = async (r, b, w) => { const x = await fetch(`http://localhost:${PORT}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(w ? { 'x-name': w.name, 'x-token': w.token } : {}) }, body: JSON.stringify(b || {}) }), j = await x.json(); if (!x.ok) throw new Error(r + ': ' + (j.error || x.status)); return j; };
const down = () => new Promise((r) => { srv.once('exit', r); srv.kill('SIGKILL'); });
const up = async (pack, root = ROOT) => {
  if (srv) await down();
  srv = spawn(process.execPath, [root + '/server.js'], { env: { ...process.env, PORT, SUPABASE_URL: `http://localhost:${DBP}`, SUPABASE_SERVICE_KEY: 'k', LITE: '1', NO_BW_METER: '1', NO_CYCLE_SWEEP: '1', STORE_PACK: pack, STORE_PACK_WAIT_MS: '1' }, stdio: process.env.LOGS ? 'inherit' : 'ignore' });
  for (let i = 0; i < 100; i++) { try { await fetch(`http://localhost:${PORT}/`); return; } catch { await sleep(100); } } throw new Error('server did not start');
};
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8, isPacked = (k) => !!(db.get(k).value || {}).z;
const LINE = 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6a5 b3c2 c7c5 d2d4 d8c7 b1d2 c5d4 c3d4 a5c6'.split(' ');
(async () => {
  await new Promise((r) => dbs.listen(DBP, r)); const OLD = process.env.OLD;
  try {
    await up('0', OLD || ROOT);
    const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
    const A = await su('ann'), B = { name: 'bob', token: 'tok-bob' }; db.set('user:bob', { value: { ...db.get('user:ann').value, name: 'bob', email: 'b@x.io', token: B.token }, expires_at: null });
    const t = Date.now(), hist = Array.from({ length: 300 }, (_, i) => ({ id: 'OLDGM-' + (1000 + i).toString(36), code: 'OLDGM', at: t - (i + 1) * 36e5, cat: 'blitz', tc: { base: 300, inc: 3 }, color: 'w', opp: 'bob', oppRating: 1200, result: 'win', reason: 'checkmate', rated: false, moves: 40, dur: 300, eco: 'C50', op: 'Italian Game' }));
    db.set('games:ann', { value: { v: 1, list: hist }, expires_at: null }); db.set('games:bob', { value: { v: 1, list: hist.map((x) => ({ ...x, opp: 'ann', color: 'b', result: 'loss' })) }, expires_at: null });
    db.set('chat:lobby', { value: { v: 1, list: Array.from({ length: 30 }, (_, i) => ({ id: 'c' + i, name: 'ann', text: 'hello number ' + i, ts: t - 36e5 + i, admin: false })) }, expires_at: null });
    const code = (await api('create', { color: 'w', tc: { base: 1800, inc: 0 } }, A)).code; await api('join', { code }, B);
    let ply = 0, said = 0, done = 0;
    // one turn of a server: 4 moves in the long game, a line in each chat, and a short game from start to end
    const turn = async (name, packed) => {
      console.log(name);
      const at = async () => { const [r, gc, me, g] = await Promise.all([api('room', { code }, A), api('game_chat', { code }, A), api('me', {}, A), api('games', { name: 'ann' }, A)]); return { r, gc: gc.msgs.length, lobby: me.chat.length, total: g.games.length }; };
      const same = (x) => x.r.moves.length === ply && !x.r.status.over && x.gc === said && x.lobby === 30 + said && x.total === 300 + done, show = (x) => ({ moves: x.r.moves && x.r.moves.length, gc: x.gc, lobby: x.lobby, total: x.total, want: [ply, said, 30 + said, 300 + done] });
      let x = await at(); ok('it finds the game, both chats and the history whole', same(x), show(x));
      for (let i = 0; i < 4; i++, ply++) { const u = LINE[ply]; await api('move', { code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, ply % 2 ? B : A); }
      await api('game_chat_send', { code, text: 'move ' + ply }, A); await api('chat_send', { text: 'after move ' + ply }, B); said++;
      const c2 = (await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, A)).code; await api('join', { code: c2 }, B);
      for (const [u, w] of [['f2f3', A], ['e7e5', B], ['g2g4', A], ['d8h4', B]]) await api('move', { code: c2, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, w);
      done++; for (let i = 0; i < 40 && (await api('games', { name: 'ann' }, A)).games.length !== 300 + done; i++) await sleep(150);
      x = await at(); ok('and adds to them', same(x), show(x));
      const p = ['room:' + code, 'chat:lobby', 'games:ann', 'games:bob'].map(isPacked); ok(packed ? 'saved compressed' : 'saved plain', p.every((y) => y === packed), p);
    };
    await turn(OLD ? 'the older version' : 'switched off', false);
    await up('0'); await turn('this version, switched off', false);
    if (OLD) { await up('0', OLD); await turn('back to the older version: safe, as nothing was compressed', false); await up('0'); }
    await up('1'); await turn('switched on', true);
    await up('0'); await turn('switched off again', false);
    await up('1'); await turn('and on again', true);
  } catch (e) { failed++; console.error(e); } finally { srv.kill('SIGKILL'); dbs.close(); dbs.closeAllConnections(); }
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
