// lib/outage.js: which gaps are given back on a game's clock. Run: node scripts/test-outage.js
const path = require('path'), store = require('../lib/store'), F = path.join(__dirname, '../lib/outage.js');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const start = () => { delete require.cache[F]; return require(F); };           // a fresh start of the server
const room = (ago, o = {}) => ({ code: 'AAAAA', tc: { base: 600, inc: 0 }, clock: { w: 600e3, b: 600e3, ts: Date.now() - ago }, moves: ['e4', 'e5'], state: { turn: 'w' }, ...o });
const mark = (ago, o = {}) => store.set('alive', { ts: Date.now() - ago, idle: false, until: Date.now() + 3e5, out: [], ...o });
const back = async (ago, o) => { const r = room(ago, o), ts = r.clock.ts; await store.set('room:AAAAA', r); return Math.round(((await store.get('room:AAAAA')).clock.ts - ts) / 1000); };
(async () => {
  const log = console.log, err = console.error; console.error = () => {};
  await mark(60e3); await start().ready();
  ok('a minute down is given back', (await back(90e3)) === 60, await back(90e3));
  ok('only the part the clock ran through', (await back(20e3)) === 20, await back(20e3));
  ok('not to a paused, finished or untimed game', (await back(90e3, { paused: true })) + (await back(90e3, { endedAt: 5 })) + (await back(90e3, { tc: null })) === 0);
  await store.set('room:AAAAA', room(90e3)); const once = await store.get('room:AAAAA'); await store.set('room:AAAAA', once);
  ok('once, also after it is saved', (await store.get('room:AAAAA')).clock.ts === once.clock.ts);
  await store.set('room:BBBBB', { ...room(90e3), code: 'BBBBB' }); const many = await store.getMany(['room:BBBBB']);
  ok('also when several are read together', Date.now() - many[0].clock.ts < 35e3, many[0].clock);
  await start().ready(); ok('a second restart still knows about it', (await back(90e3)) === 60);

  await store.del('alive'); await mark(5e3); await start().ready();
  ok('a quick restart gives nothing back', (await back(90e3)) === 0);
  const m = await store.get('alive'); ok('and its old mark is replaced, so it is never counted later', Date.now() - m.ts < 2000 && m.until > Date.now(), m);
  await mark(60e3, { idle: true }); await start().ready(); ok('nothing after an idle mark', (await back(90e3)) === 0);
  await mark(45 * 60e3); await start().ready(); ok('nothing for a gap of 45 minutes', (await back(90e3)) === 0);

  await mark(60e3); const O = start(), get = store.get; let n = 0;
  store.get = async (k) => { if (k === 'alive' && n++ < 7) throw new Error('database down'); return get(k); };
  const now = Date.now; let skip = 0; Date.now = () => now() + skip;
  for (let i = 0; i < 9; i++) { await O.ready(); skip += 11e3; }
  store.get = get; skip = 0; Date.now = now;
  ok('a database that is down for many tries does not switch it off', (await back(200e3)) > 60 , n);

  await store.del('alive'); const P = start(); await P.ready(); P.seen(room(1000)); await P.tick();
  ok('a running clock is marked as alive', (await store.get('alive')).idle === false);
  P.seen(room(1000, { endedAt: 5 })); await P.tick(); ok('and idle once the game is over', (await store.get('alive')).idle === true);
  console.error = err; log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
