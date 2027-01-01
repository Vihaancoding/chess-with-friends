// Tiny JSON key-value store. Uses Supabase (PostgREST) when SUPABASE_URL + SUPABASE_SERVICE_KEY are set,
// otherwise process memory (fine for local dev; resets on restart).
const BASE = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const KEY = process.env.SUPABASE_SERVICE_KEY || '';
// Servers: players are split into separate servers, each with its own games, chat, leaderboard and live list.
// The server is set per request (inServer); Server 1 keeps the original keys, others get an "srv<id>:" prefix.
// Accounts and sign-in data are shared, so names and emails are unique across servers.
const { AsyncLocalStorage } = require('async_hooks');
const ctx = new AsyncLocalStorage();
const GLOBAL = /^(user|email|gsub|fail|rfail|afail|fmail|reset|signin|diag|areq|avatar|glim|ginv|visits|mailoff|promo):|^mailkey$|^visitmsgs$|^servers$|^mboost$|^featoff$|^cliplines$|^clipdone$|^reelpz$|^crowd(ig)?$|^auto(post|reply)$|^backup$/;
const prefix = (id) => (!id || id === '1' ? '' : 'srv' + id + ':');
const ns = (k) => (GLOBAL.test(k) ? k : prefix(ctx.getStore()) + k);
exports.prefix = prefix;
exports.server = () => ctx.getStore() || '1';
exports.inServer = (id, fn) => ctx.run(String(id || '1'), fn);
const BW = require('./bw'), REST_HEAD = 330 + KEY.length * (KEY.startsWith('eyJ') ? 2 : 1);   // about what a request's headers come to
const mem = new Map(); // key -> { v: json string, exp }
const DBL = +process.env.DEV_DB_LATENCY_MS || 0;                       // dev only: simulate database round trips
const dbWait = () => (DBL ? new Promise((r) => setTimeout(r, DBL)) : null);

exports.persistent = !!(BASE && KEY);

// Read cache (long-running server only): every value read from or written to the database is kept here, as JSON text,
// so repeat reads (a game's heartbeat reads its room every few seconds, the lobby reads the same lists for everyone)
// don't go to Supabase again. Supabase's free plan counts the bytes it sends out (egress) and logs every request, and
// those reads were most of both. This process makes every write (one Render instance), so the copy stays right; as a
// safety net against any other writer, an entry is only trusted for CACHE_MS. A failed compare-and-swap drops the
// entry, so the retry reads the database. Off on serverless (many instances) or with STORE_CACHE=0.
const CACHE_ON = exports.persistent && process.env.STORE_CACHE !== '0' && !process.env.VERCEL && !process.env.SERVERLESS && !process.env.NETLIFY;
const CACHE_MS = +process.env.STORE_CACHE_MS || 60e3, CACHE_MAX = (+process.env.STORE_CACHE_MB || 48) * 1048576;
const cache = new Map();                                                // ns key -> { s: JSON text or null (missing), exp: row expiry ms or 0, at }
let cacheBytes = 0;
const cstats = { hit: 0, miss: 0 };
function cPut(k, val, expMs) {
  if (!CACHE_ON) return;
  cDrop(k);
  const s = val == null ? null : JSON.stringify(val), size = (s ? s.length : 0) + k.length + 64;
  if (size > CACHE_MAX / 8) return;                                     // one huge value is not worth holding
  cache.set(k, { s, exp: expMs || 0, at: Date.now(), size }); cacheBytes += size;
  while (cacheBytes > CACHE_MAX && cache.size) cDrop(cache.keys().next().value);   // oldest first
}
function cDrop(k) { const e = cache.get(k); if (e) { cacheBytes -= e.size; cache.delete(k); } }
// a read that was on its way while a write started or finished must not put back the older value: writes move the key's
// generation on (at their start and end), and a read only fills the cache if the generation is still the one it began with
const wgen = new Map();
const gen = (k) => wgen.get(k) || 0;
function bump(k) { if (!CACHE_ON) return; wgen.set(k, gen(k) + 1); if (wgen.size > 100000) wgen.clear(); cDrop(k); }
function cFill(k, g0, val, expMs) { if (gen(k) === g0) cPut(k, val, expMs); }
// undefined: not cached (ask the database); null: known missing or expired; else a fresh copy the caller may change
function cGet(k) {
  if (!CACHE_ON) return undefined;
  const e = cache.get(k);
  if (!e || Date.now() - e.at > CACHE_MS) { if (e) cDrop(k); cstats.miss++; return undefined; }
  cache.delete(k); cache.set(k, e);                                      // recently used: keep it longest
  cstats.hit++;
  if (e.s == null || (e.exp && e.exp < Date.now())) return null;
  return JSON.parse(e.s);
}
// A game's room is written whole after every move: that was over 90 % of all the data this server sent out. Rooms go to the
// database packed, { v, z: brotli of the JSON as base64 }, about a fifth of the size; v stays readable for compare-and-swap.
// Chats are the same: each message saves the last 60 to 100 again. Every read unpacks, and what was saved plain before this is still read. Writing packed is off until STORE_PACK=1 is set, and
// taking that away writes plain again: this version reads both, so switching loses nothing (scripts/test-store-rollback.js). A version older
// than this one can't read packed data: switch off, never go back past it.
const zlib = require('zlib'), PACK = /^(srv\w+:)?(room|chat|gchat|lchat|tchat):/, PACK_ON = process.env.STORE_PACK === '1';
// Long lists that are kept for good and written whole after every game or visit (a player's game history has up to 1000 rows):
// packed too, but only by the long-running server and only once it has been up for 10 minutes. While a deploy swaps servers the
// old version may still run, and one that doesn't know this format would take a history for empty and write over it.
const KEPT = /^(srv\w+:)?((games|rivseason|pairlog|visits):|(rpairs|sitestats|lb|records)$)/, KEPT_FROM = Date.now() + (+(process.env.STORE_PACK_WAIT_MS || 10 * 60e3));
const packed = (k) => PACK.test(k) || KEPT.test(k), packNow = (k) => PACK.test(k) || (CACHE_ON && Date.now() >= KEPT_FROM && KEPT.test(k));
const pack = (k, val) => {
  if (!PACK_ON || !val || !packNow(k)) return val;
  const s = JSON.stringify(val); if (s.length < 1200) return val;
  return { ...(val.v == null ? {} : { v: val.v }), z: zlib.brotliCompressSync(s, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT } }).toString('base64') };
};
const unpack = (k, val) => (val && typeof val.z === 'string' && packed(k) ? JSON.parse(zlib.brotliDecompressSync(Buffer.from(val.z, 'base64'))) : val);
const expMsOf = (iso) => (iso ? new Date(iso).getTime() : 0);
// Keys that only matter for seconds (a game's "who is here" pings, written every few seconds by every player) live in
// this process's memory alone on a long-running server: they were most of the remaining database writes and log lines.
const LOCAL = /(^|:)(pres|prace):/;   // prace: puzzle races (lib/race.js), a write per move and over in minutes
const useMem = (k) => !exports.persistent || (CACHE_ON && LOCAL.test(k));
exports.cacheStats = () => ({ on: CACHE_ON, entries: cache.size, mb: +(cacheBytes / 1048576).toFixed(1), ...cstats });

async function rest(path, opts = {}) {
  BW.add(Buffer.byteLength(opts.body || '') + path.length + REST_HEAD);            // this leaves the host too, so it counts towards its data cap
  const r = await fetch(`${BASE}/rest/v1/kv${path}`, {
    signal: AbortSignal.timeout(8000),   // a stalled database must not hold the request (fetch's own wait is 300s)
    ...opts,
    // New-style sb_secret_… keys go in `apikey` only; legacy JWT service_role keys also go in Authorization.
    headers: { apikey: KEY, ...(KEY.startsWith('eyJ') ? { Authorization: 'Bearer ' + KEY } : {}), 'Content-Type': 'application/json', ...opts.headers },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  return r.status === 204 ? null : r.json().catch(() => null);
}

exports.get = async (key) => {
  key = ns(key);
  await dbWait();
  if (!useMem(key)) {
    const c = cGet(key); if (c !== undefined) return c;
    const g0 = gen(key);
    const rows = await rest(`?key=eq.${encodeURIComponent(key)}&select=value,expires_at`);
    const row = rows && rows[0]; if (row) row.value = unpack(key, row.value);
    cFill(key, g0, row ? row.value : null, row ? expMsOf(row.expires_at) : 0);
    if (!row) return null;
    if (row.expires_at && new Date(row.expires_at) < new Date()) return null;
    return row.value;
  }
  const e = mem.get(key);
  if (!e) return null;
  if (e.exp && e.exp < Date.now()) { mem.delete(key); return null; }
  return JSON.parse(e.v);
};

// Several keys in one round trip; returns their values in the same order (null when missing/expired).
// With `field`, returns only that top-level field of each value (fetched alone, so big values stay on the server).
exports.getMany = async (keys, field) => {
  if (field && !/^\w+$/.test(field)) throw new Error('bad field');
  const one = async (k) => { const v = await exports.get(k); return v && field ? v[field] : v; };
  if (!exports.persistent || keys.every((k) => useMem(ns(k)))) return Promise.all(keys.map(one));
  await dbWait();
  const nk = keys.map(ns), out = new Array(nk.length), need = [];
  nk.forEach((k, i) => { if (useMem(k)) { need.push(-1 - i); return; } const c = cGet(k); if (c === undefined) need.push(i); else out[i] = c && field ? c[field] : c; });   // cached ones need no trip
  const mine = need.filter((i) => i < 0).map((i) => -1 - i);              // memory-only keys: answered here
  if (mine.length) { const v = await Promise.all(mine.map((i) => one(keys[i]))); mine.forEach((i, j) => { out[i] = v[j]; }); need.splice(0, need.length, ...need.filter((i) => i >= 0)); }
  if (!need.length) return out;
  const g0 = need.map((i) => gen(nk[i]));
  const list = need.map((i) => '"' + String(nk[i]).replace(/["\\]/g, '') + '"').join(',');
  let rows;
  // only whole values are cached: a field-only read fetches just that field and caches nothing (packed rooms can only be read whole)
  const part = field && !need.some((i) => packed(nk[i]));
  try { rows = (await rest(`?key=in.(${encodeURIComponent(list)})&select=key,value${part ? ':value->' + field : ''},expires_at`)) || []; if (!part) for (const r of rows) r.value = unpack(r.key, r.value); }
  catch (e) { console.error('getMany failed, reading keys one by one:', e.message); const v = await Promise.all(need.map((i) => one(keys[i]))); need.forEach((i, j) => { out[i] = v[j]; }); return out; }
  const now = new Date(), by = new Map(rows.map((r) => [r.key, r]));
  need.forEach((i, j) => {
    const r = by.get(nk[i]);
    if (!part) cFill(nk[i], g0[j], r ? r.value : null, r ? expMsOf(r.expires_at) : 0);
    out[i] = !r || (r.expires_at && new Date(r.expires_at) < now) ? null : field && !part ? (r.value || {})[field] : r.value;
  });
  return out;
};

exports.set = async (key, val, ttlSec) => {
  key = ns(key);
  await dbWait();
  if (!useMem(key)) {
    bump(key);                                                          // a failed write must not leave the old copy
    const exp = ttlSec ? Date.now() + ttlSec * 1000 : 0;
    const r = await rest('', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ key, value: pack(key, val), expires_at: ttlSec ? new Date(exp).toISOString() : null }),
    });
    bump(key); cPut(key, val, exp);
    return r;
  }
  mem.set(key, { v: JSON.stringify(val), exp: ttlSec ? Date.now() + ttlSec * 1000 : 0 });
};

// Compare-and-swap: write only if the stored value's "v" still equals prevV (undefined = no version yet).
// Returns false when someone else wrote first; the caller re-reads and retries.
exports.cas = async (key, val, prevV, ttlSec) => {
  if (exports.casBroken) return exports.set(key, val, ttlSec).then(() => true);
  const plain = key;
  key = ns(key);
  await dbWait();
  const expires_at = ttlSec ? new Date(Date.now() + ttlSec * 1000).toISOString() : null;
  if (!useMem(key)) {
    bump(key);
    const vf = encodeURIComponent('value->>v') + (prevV == null ? '=is.null' : `=eq.${prevV}`);
    let rows;
    try {
      rows = await rest(`?key=eq.${encodeURIComponent(key)}&${vf}&select=key`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ value: pack(key, val), expires_at }),
      });
    } catch (e) {
      // never let the safety check itself break games: fall back to a plain write
      console.error('cas failed, falling back to plain write:', e.message);
      await exports.set(plain, val, ttlSec);
      return true;
    }
    const won = Array.isArray(rows) && rows.length === 1;
    bump(key); if (won) cPut(key, val, expires_at ? expMsOf(expires_at) : 0);   // lost: someone else wrote, read it again
    return won;
  }
  const e = mem.get(key);
  if (!e || (e.exp && e.exp < Date.now())) return false;
  const cur = JSON.parse(e.v);
  if ((cur.v == null ? null : cur.v) !== (prevV == null ? null : prevV)) return false;
  mem.set(key, { v: JSON.stringify(val), exp: ttlSec ? Date.now() + ttlSec * 1000 : 0 });
  return true;
};

// Insert only if the key does not exist yet (no read-before-write needed). Returns false on a clash.
exports.create = async (key, val, ttlSec) => {
  key = ns(key);
  await dbWait();
  const expires_at = ttlSec ? new Date(Date.now() + ttlSec * 1000).toISOString() : null;
  if (!useMem(key)) {
    bump(key);
    try { await rest('', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ key, value: pack(key, val), expires_at }) }); bump(key); cPut(key, val, expMsOf(expires_at)); return true; }
    catch (e) { if (!/ 409:/.test(e.message)) throw e; }
    // the key exists, but an expired row counts as free (get() already treats it as missing): take it over
    const rows = await rest(`?key=eq.${encodeURIComponent(key)}&expires_at=lt.${encodeURIComponent(new Date().toISOString())}&select=key`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ value: pack(key, val), expires_at }),
    });
    bump(key); if (rows && rows.length) cPut(key, val, expMsOf(expires_at));
    return !!(rows && rows.length);
  }
  const e = mem.get(key);
  if (e && !(e.exp && e.exp < Date.now())) return false;
  mem.set(key, { v: JSON.stringify(val), exp: ttlSec ? Date.now() + ttlSec * 1000 : 0 });
  return true;
};

exports.del = async (key) => {
  key = ns(key);
  await dbWait();
  if (!useMem(key)) { bump(key); const r = await rest(`?key=eq.${encodeURIComponent(key)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); bump(key); cPut(key, null, 0); return r; }
  mem.delete(key);
};

// lib/outage.js corrects a game's clock as it is read (onRead), whichever way it is read
exports.onRead = null;
{
  const get = exports.get, getMany = exports.getMany, fix = (k, v) => (v && exports.onRead ? exports.onRead(k, v) : v);
  exports.get = async (key) => fix(key, await get(key));
  exports.getMany = async (keys, field) => { const out = await getMany(keys, field); return field ? out : out.map((v, i) => fix(keys[i], v)); };
}
