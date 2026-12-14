// Sync deltas: a client that names the moves it already has gets only the newer ones; anything that doesn't match
// (another game in the same room, a different last move, too many moves) gets the full state as before.
// Run: node scripts/test-sync-delta.js
process.env.PORT = 4950 + Math.floor(Math.random() * 40); process.env.NO_CYCLE_SWEEP = '1'; process.env.SUPABASE_URL = '';
require('../server.js');
const Chess = require('../public/chess.js');
let pass = 0, fail = 0;
const ok = (c, m, got) => { c ? pass++ : fail++; console.log((c ? '✓ ' : '✗ ') + m + (c || got === undefined ? '' : '  got: ' + JSON.stringify(got))); };
const api = async (r, b, w) => (await fetch(`http://localhost:${process.env.PORT}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(w ? { 'x-name': w.name, 'x-token': w.token } : {}) }, body: JSON.stringify(b || {}) })).json();
(async () => {
  await new Promise((r) => setTimeout(r, 400));
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const a = await su('ann'), b = await su('bob'), c = await su('cat');
  const { code } = await api('create', { tc: { base: 900, inc: 10 }, color: 'w' }, a);
  await api('join', { code }, b);
  let st = Chess.initial();
  for (let i = 0; i < 12; i++) { const m = Chess.legalMoves(st)[(i * 5) % Chess.legalMoves(st).length]; await api('move', { code, from: m.from, to: m.to, promo: m.promo, ply: i }, i % 2 ? b : a); st = Chess.apply(st, m); }
  const full = (await api('sync', { code, v: null }, a)).full;
  ok(full.moves.length === 12 && !full.from, 'no n: the whole state');
  const lm = (k) => { const h = full.hist[k - 1]; return `${h.from},${h.to},${h.promo || ''}`; };
  const d = (await api('sync', { code, v: 0, n: 8, lm: lm(8), sa: full.startedAt }, a)).full;
  ok(d.from === 8 && d.moves.length === 4 && d.hist.length === 4, 'only the 4 newer moves', d && [d.from, d.moves.length]);
  ok(JSON.stringify(d.moves) === JSON.stringify(full.moves.slice(8)) && JSON.stringify(d.hist) === JSON.stringify(full.hist.slice(8)), 'the same moves as the full state');
  ok(JSON.stringify({ ...d, from: undefined, moves: full.moves, hist: full.hist, clock: 0 }) === JSON.stringify({ ...full, from: undefined, clock: 0 }), 'everything else is the full state');
  const ld = (await api('sync', { code, v: 0, n: 8, lm: lm(8), sa: full.startedAt, ld: 1 }, a)).full;
  const mainSrc = require('fs').readFileSync(require('path').join(__dirname, '../public/main.js'), 'utf8');
  const LEAN = JSON.parse(/const LEAN = '([^']+)'/.exec(mainSrc)[1]);
  const back = { ...LEAN, you: full.you, tc: full.tc, cat: full.cat, startedAt: full.startedAt, ...ld, moves: full.moves, hist: full.hist, clock: 0 }; delete back.from; delete back.ld;
  const want = { ...full, clock: 0 };
  const sortK = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
  ok(sortK(back) === sortK(want), 'ld: the lean update, filled in the way the page does, is the full state', [Object.keys(back).filter((k) => JSON.stringify(back[k]) !== JSON.stringify(want[k])), Object.keys(want).filter((k) => !(k in back))]);
  ok(JSON.stringify(ld).length < JSON.stringify(d).length * 0.7, 'ld: and much smaller', [JSON.stringify(ld).length, JSON.stringify(d).length]);
  ok(!(await api('sync', { code, v: 0, n: 8, lm: lm(7), sa: full.startedAt }, a)).full.from, 'a different last move: full state');
  ok(!(await api('sync', { code, v: 0, n: 13, lm: lm(12), sa: full.startedAt }, a)).full.from, 'more moves than the game has: full state');
  ok(!(await api('sync', { code, v: 0, n: 8, lm: lm(8), sa: 123 }, a)).full.from, 'another game in the room (start time): full state');
  ok(!(await api('sync', { code, v: 0, n: 'x', lm: lm(8) }, a)).full.from, 'nonsense n: full state');
  const sp = (await api('sync', { code, v: 0, n: 12, lm: lm(12), sa: full.startedAt }, c)).full;
  ok(sp.you === 's' && sp.from === 12 && sp.moves.length === 0, 'spectators too (nothing new)');
  const same = await api('sync', { code, v: full.v, n: 12, lm: lm(12), sa: full.startedAt }, a);
  ok(!same.full && same.v === full.v, 'up to date: still the tiny heartbeat');
  // ns: no position in the delta, a fingerprint instead; the client plays the moves on its own position and checks it
  const dn = (await api('sync', { code, v: 0, n: 8, lm: lm(8), sa: full.startedAt, ns: 1 }, a)).full;
  ok(dn.from === 8 && !dn.state && typeof dn.sk === 'string' && dn.hist.length === 4, 'ns: no position, a fingerprint', dn && Object.keys(dn));
  ok(JSON.stringify(d.state) === JSON.stringify(full.state), 'without ns the position is still sent');
  const { chromium } = require('playwright'), br = await chromium.launch(), pg = await br.newPage();
  await pg.goto(`http://localhost:${process.env.PORT}/`);
  await pg.waitForFunction(() => typeof playOn === 'function');
  const s8 = (() => { let x = Chess.initial(); for (const h of full.hist.slice(0, 8)) x = Chess.apply(x, Chess.legalMoves(x).find((m) => m.from === h.from && m.to === h.to)); return x; })();
  const got = await pg.evaluate(([st, hist, sk]) => playOn(st, hist, sk), [s8, dn.hist, dn.sk]);
  ok(JSON.stringify(got) === JSON.stringify(full.state), 'the browser rebuilds exactly the server position');
  ok(await pg.evaluate(([st, hist]) => playOn(st, hist, 'nope') === null, [s8, dn.hist]), 'a fingerprint that does not match: null (it asks for everything)');
  ok(await pg.evaluate(([st, hist, sk]) => playOn(st, hist.slice(1), sk) === null, [s8, dn.hist, dn.sk]), 'a move it cannot play: null');
  await br.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
