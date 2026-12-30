// lib/store.js read cache, against a fake Supabase (PostgREST) that counts requests: repeat reads don't go out, writes
// keep the copy right, a lost compare-and-swap reads again, a read in flight during a write can't put back the old
// value, copies are private to the caller, and entries are re-read after STORE_CACHE_MS. Run: node scripts/test-store-cache.js
process.env.SUPABASE_URL = 'http://fake.supabase'; process.env.SUPABASE_SERVICE_KEY = 'k'; process.env.STORE_CACHE_MS = '400'; process.env.STORE_PACK = '1';
delete process.env.VERCEL; delete process.env.SERVERLESS; delete process.env.NETLIFY; delete process.env.STORE_CACHE;
const db = new Map(); let reqs = 0, slow = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
global.fetch = async (url, o = {}) => {
  reqs++;
  const u = new URL(url), q = u.searchParams, m = o.method || 'GET';
  if (slow) await sleep(slow);
  const eq = (q.get('key') || '').startsWith('eq.') ? q.get('key').slice(3) : null;
  const row = (k) => { const r = db.get(k); return r && { key: k, value: JSON.parse(r.value), expires_at: r.expires_at }; };
  if (m === 'GET') {
    if (eq != null) return json(200, db.has(eq) ? [row(eq)] : []);
    const keys = q.get('key').slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, ''));
    const sel = q.get('select'), fld = /value:value->(\w+)/.exec(sel);
    return json(200, keys.filter((k) => db.has(k)).map((k) => { const r = row(k); return fld ? { ...r, value: r.value[fld[1]] } : r; }));
  }
  const b = o.body ? JSON.parse(o.body) : null;
  if (m === 'POST') {
    const merge = /merge-duplicates/.test((o.headers || {}).Prefer || '');
    if (db.has(b.key) && !merge) return json(409, { message: 'dup' });
    db.set(b.key, { value: JSON.stringify(b.value), expires_at: b.expires_at }); return json(201, null);
  }
  if (m === 'PATCH') {
    const cur = db.get(eq); if (!cur) return json(200, []);
    const lt = q.get('expires_at'); if (lt && !(cur.expires_at && new Date(cur.expires_at) < new Date(lt.slice(3)))) return json(200, []);   // only an expired row
    const vf = q.get('value->>v'), v = JSON.parse(cur.value).v;
    if (vf === 'is.null' ? v != null : vf && String(v) !== vf.slice(3)) return json(200, []);
    db.set(eq, { value: JSON.stringify(b.value), expires_at: b.expires_at }); return json(200, [{ key: eq }]);
  }
  if (m === 'DELETE') { db.delete(eq); return json(204, null); }
};
const store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const count = async (fn) => { const r0 = reqs; const v = await fn(); return { n: reqs - r0, v }; };
(async () => {
  ok('the cache is on for a long-running server with Supabase', store.cacheStats().on, store.cacheStats());
  await store.set('a', { v: 1, x: 'one' });
  let c = await count(() => store.get('a'));
  ok('a value just written is read without asking Supabase', c.n === 0 && c.v.x === 'one', c);
  db.set('b', { value: JSON.stringify({ v: 3, y: 2 }), expires_at: null });
  c = await count(() => store.get('b')); const c2 = await count(() => store.get('b'));
  ok('first read goes out, the second does not', c.n === 1 && c2.n === 0 && c2.v.y === 2, [c, c2]);
  c2.v.y = 99;
  ok("changing what you got doesn't change the copy", (await store.get('b')).y === 2, null);
  c = await count(() => store.get('nothing')); const c3 = await count(() => store.get('nothing'));
  ok('a missing key is remembered as missing too', c.n === 1 && c3.n === 0 && c3.v === null, [c, c3]);
  await store.set('nothing', { v: 1 });
  ok('…until it is written', (await store.get('nothing')).v === 1, null);

  console.log('getMany');
  db.set('c', { value: JSON.stringify({ v: 1, z: 'zz' }), expires_at: null });
  c = await count(() => store.getMany(['a', 'b', 'c', 'gone']));
  ok('only the keys not held are fetched, in one request', c.n === 1 && c.v[0].x === 'one' && c.v[1].y === 2 && c.v[2].z === 'zz' && c.v[3] === null, c);
  c = await count(() => store.getMany(['a', 'b', 'c', 'gone']));
  ok('then none at all', c.n === 0 && c.v[2].z === 'zz', c);
  c = await count(() => store.getMany(['a', 'c'], 'v'));
  ok('a field-only read is answered from the copy', c.n === 0 && c.v.join() === '1,1', c);

  console.log('compare-and-swap');
  let r = await count(() => store.cas('a', { v: 2, x: 'two' }, 1));
  ok('a won swap updates the copy', r.v === true && (await store.get('a')).x === 'two', r);
  db.set('a', { value: JSON.stringify({ v: 5, x: 'someone else' }), expires_at: null });   // another writer
  r = await count(() => store.cas('a', { v: 3, x: 'mine' }, 2));
  ok('a lost swap drops the copy…', r.v === false, r);
  c = await count(() => store.get('a'));
  ok('…so the retry reads the database', c.n === 1 && c.v.x === 'someone else', c);

  console.log('create and delete');
  ok('create caches', (await store.create('n', { v: 1, k: 1 })) === true && (await count(() => store.get('n'))).n === 0, null);
  ok('a clash is refused', (await store.create('n', { v: 1, k: 2 })) === false && (await store.get('n')).k === 1, null);
  await store.del('n');
  c = await count(() => store.get('n'));
  ok('deleted: gone, with no trip', c.n === 0 && c.v === null, c);

  console.log('a read in flight while a write lands');
  db.set('r', { value: JSON.stringify({ v: 1, s: 'old' }), expires_at: null });
  slow = 60; const reading = store.get('r'); await sleep(10); slow = 0;
  await store.set('r', { v: 2, s: 'new' });
  await reading;
  ok('the older read does not replace the new value', (await store.get('r')).s === 'new', null);

  console.log('expiry');
  await store.set('t', { v: 1 }, 1);
  ok('a value with a time-to-live is served while alive', (await store.get('t')).v === 1, null);
  await sleep(1100);
  ok('and treated as gone once its time is up', (await store.get('t')) === null, null);
  db.set('b', { value: JSON.stringify({ v: 4, y: 7 }), expires_at: null });
  await sleep(450);
  c = await count(() => store.get('b'));
  ok('entries are re-read after STORE_CACHE_MS (a change by anyone else shows up)', c.n === 1 && c.v.y === 7, c);
  console.log('"who is here" pings stay in memory');
  c = await count(async () => { await store.create('pres:ABCD', { v: 1, w: 5 }, 60); await store.cas('pres:ABCD', { v: 2, w: 9 }, 1, 60); return store.get('pres:ABCD'); });
  ok('written, swapped and read with no trip to Supabase', c.n === 0 && c.v.w === 9 && !db.has('pres:ABCD'), c);
  c = await count(() => store.getMany(['pres:ABCD', 'a']));
  ok('mixed with normal keys in one read', c.v[0].w === 9 && c.v[1] && c.n <= 1, c);
  c = await count(() => store.inServer('2', () => store.set('pres:X1', { v: 1 })));
  ok('on other servers too', c.n === 0, c);
  ok('stats count hits and misses', store.cacheStats().hit > 5 && store.cacheStats().miss > 3, store.cacheStats());
  console.log('games are packed');
  { const hist = Array.from({ length: 80 }, (_, i) => ({ from: i % 64, to: (i * 7) % 64 })), room = { code: 'ABCDE', v: 4, state: { turn: 'w' }, hist, moves: hist.map((h) => 'N' + h.to) }, raw = () => JSON.parse(db.get('room:ABCDE').value), size = JSON.stringify(room).length;
    const BW = require('../lib/bw'), b0 = BW.view().used;
    await store.set('room:ABCDE', room);
    ok('a game is saved much smaller, with its version readable', raw().v === 4 && !raw().hist && JSON.stringify(raw()).length < size / 2, [size, JSON.stringify(raw()).length]);
    ok('what goes to the database counts towards the data meter', BW.view().used - b0 > 300 && BW.view().used - b0 < size, BW.view().used - b0);
    await sleep(450); c = await count(() => store.get('room:ABCDE')); ok('and read back whole from the database', c.n === 1 && JSON.stringify(c.v) === JSON.stringify(room), c.n);
    await sleep(450); c = await count(() => store.getMany(['room:ABCDE', 'a'], 'state')); ok('one part of it can be asked for', c.v[0] && c.v[0].turn === 'w', c.v);
    await store.set('a', { x: 'one' }); await sleep(450); c = await count(() => store.getMany(['room:ABCDE', 'a'])); ok('and several at once', c.v[0].hist.length === 80 && c.v[1].x === 'one', null);
    ok('a write on the right version wins, on an old one loses', (await store.cas('room:ABCDE', { ...room, v: 5 }, 4)) === true && raw().v === 5 && (await store.cas('room:ABCDE', { ...room, v: 5 }, 4)) === false, raw().v);
    db.set('room:OLDER', { value: JSON.stringify(room), expires_at: null }); ok('a game saved before this is still read, and can be written', (await store.get('room:OLDER')).hist.length === 80 && (await store.cas('room:OLDER', { ...room, v: 5 }, 4)) === true, null);
    await store.inServer('2', () => store.create('room:ABCDE', room)); await sleep(450); ok('on other servers too', !JSON.parse(db.get('srv2:room:ABCDE').value).hist && (await store.inServer('2', () => store.get('room:ABCDE'))).moves.length === 80, null);
    const list = Array.from({ length: 60 }, (_, i) => ({ id: 'm' + i, name: 'ann', text: 'good game number ' + i, ts: 1e12 + i }));
    for (const k of ['chat:lobby', 'gchat:ABCDE', 'lchat:x', 'tchat:x']) { await store.set(k, { v: 7, list }); const got = JSON.parse(db.get(k).value); await sleep(420); ok(`chats too (${k})`, got.v === 7 && !got.list && (await store.get(k)).list[59].text === 'good game number 59' && (await store.cas(k, { v: 8, list }, 7)) === true, got.v); }
    for (const k of ['games:ann', 'visits:2026-12-30', 'rpairs', 'lb', 'sitestats', 'records']) await store.set(k, { v: 1, list: hist });
    ok('histories and other kept lists stay plain right after a start (an old server may still be running)', ['games:ann', 'rpairs', 'lb'].every((k) => JSON.parse(db.get(k).value).list.length === 80), null);
    const now = Date.now; Date.now = () => now() + 11 * 60e3;
    for (const k of ['games:ann', 'visits:2026-12-30', 'rpairs', 'lb', 'sitestats', 'records']) { const won = await store.cas(k, { v: 2, list: hist }, 1), g = JSON.parse(db.get(k).value); ok(`ten minutes later they are packed (${k})`, won && g.v === 2 && !g.list, [won, g.v]); }
    Date.now = () => now() + 30 * 60e3; ok('and read back whole', (await store.get('games:ann')).list.length === 80 && (await store.getMany(['lb', 'games:ann'])).every((x) => x.list.length === 80), null);
    await store.set('user:ann', { v: 1, list: hist }); await store.set('game:X', { v: 1, list: hist }); ok('accounts and archived games are never packed', ['user:ann', 'game:X'].every((k) => JSON.parse(db.get(k).value).list.length === 80), null); Date.now = now; }
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
