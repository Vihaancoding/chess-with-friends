// Game heartbeats without live updates: a browser with no push can ask the server to hold an up-to-date heartbeat
// (sync with w) until something changes in the game, at most 5 s, instead of asking every 0.5-1 s. Anything new answers
// at once, a move wakes a waiting heartbeat, and the page still sees moves quickly with far fewer requests.
// Run: node scripts/test-longpoll.js   (needs Playwright)
process.env.PORT = 5130 + Math.floor(Math.random() * 40); process.env.NO_CYCLE_SWEEP = '1'; process.env.SUPABASE_URL = ''; process.env.REALTIME = 'none'; process.env.STATIC_CDN = 'off';
const http = require('http'), syncs = [];
const oc = http.createServer; http.createServer = (fn) => oc((req, res) => { if (/r=sync/.test(req.url) && /Chrome/.test(req.headers['user-agent'] || '')) syncs.push(req.headers['x-name']); fn(req, res); });
require('../server.js');
const Chess = require('../public/chess.js');
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const ok = (c, m, got) => { c ? pass++ : fail++; console.log((c ? '✓ ' : '✗ ') + m + (c || got === undefined ? '' : '  got: ' + JSON.stringify(got))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const B = `http://localhost:${process.env.PORT}`;
const api = async (r, b, w) => (await fetch(`${B}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(w ? { 'x-name': w.name, 'x-token': w.token } : {}) }, body: JSON.stringify(b || {}) })).json();
(async () => {
  await sleep(400);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const a = await su('ann'), b = await su('bob');
  const { code } = await api('create', { tc: { base: 600, inc: 0 }, color: 'w' }, a); await api('join', { code }, b);
  await api('move', { code, from: 52, to: 36, ply: 0 }, a);
  const v = (await api('sync', { code, v: null }, b)).full.v;

  console.log('server');
  let t = Date.now(), r = await api('sync', { code, v }, b);
  ok(!r.full && !r.lp && Date.now() - t < 1000, 'no w: answers at once, as before');
  t = Date.now(); r = await api('sync', { code, v, w: 1 }, b);
  const held = Date.now() - t;
  ok(!r.full && r.lp === 1 && held >= 4500 && held < 7000, 'w, nothing new: held about 5 s, then the tiny heartbeat', [held, r]);
  t = Date.now(); r = await api('sync', { code, v: v - 1, w: 1 }, b);
  ok(r.full && Date.now() - t < 1000, 'w but something is new: answers at once with it');
  t = Date.now();
  const waiting = api('sync', { code, v, w: 1 }, a);
  await sleep(700); await api('move', { code, from: 12, to: 28, ply: 1 }, b);
  r = await waiting;
  ok(r.full && r.full.moves.length === 2 && r.lp === 1 && Date.now() - t < 2000, 'a move wakes a waiting heartbeat: the new state right away', Date.now() - t);

  console.log('page');
  const br = await chromium.launch();
  const open = async (u) => { const p = await br.newPage({ viewport: { width: 1280, height: 860 } }); await p.addInitScript((x) => localStorage.setItem('chess:user', JSON.stringify(x)), u); await p.goto(`${B}/?game=${code}`); await p.waitForFunction(() => typeof snap !== 'undefined' && snap && snap.moves.length === 2); return p; };
  const A = await open(a), Bp = await open(b);
  await sleep(1500);
  ok(await A.evaluate(() => RTC.mode === 'none' && !rtRoomLive), 'no live updates on this server');
  syncs.length = 0;
  await sleep(10000);
  const n = syncs.filter((x) => x === 'ann').length;
  ok(n <= 5, `waiting for the opponent for 10 s: ${n} heartbeats (was ~20 at one every 0.5 s)`, n);
  ok(await A.evaluate(() => LP.ok === true), 'the page learnt that this server waits');
  ok(await Bp.evaluate(() => snap.present.w && snap.present.b) && await A.evaluate(() => snap.present.w && snap.present.b), 'both players still show as present');
  t = Date.now();
  await A.evaluate(() => { const m = Chess.legalMoves(snap.state).find((x) => x.from === 51 && x.to === 35); send(m.from, m.to); });
  await Bp.waitForFunction(() => snap.moves.length === 3, null, { timeout: 4000 });
  ok(Date.now() - t < 2500, `the opponent sees the move quickly (${Date.now() - t} ms)`);
  ok(await Bp.evaluate(() => snap.state.board[35] === 'wP' && snap.state.turn === 'b'), 'with the right position');
  await br.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
