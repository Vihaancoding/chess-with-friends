// Engine work in players' browsers on a host without an engine (LITE=1): fair-play analysis and Damage Report evaluations are
// leased to browsers (engine_job / engine_submit), never to a game's players, checked value by value, re-checked on a sample by a
// second account, and only ever flag games for admins. Part 1 drives the API with made-up engine results; part 2 runs the real
// page code (Stockfish and our engine in Chromium) end to end. Run: node scripts/test-fair-browser.js (needs Playwright, ~1-2 min)
process.env.LITE = '1'; process.env.SUPABASE_URL = ''; delete process.env.SUPABASE_SERVICE_KEY; process.env.ADMIN_KEY = 'k'; delete process.env.ANTHROPIC_API_KEY; delete process.env.STATS_SERVER;
process.env.PORT = String(4460 + Math.floor(Math.random() * 30));
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const handler = require('../lib/app'), store = require('../lib/store'), BJ = require('../lib/browserjobs'), Sf = require('../lib/sfserver');
const fx = require('./fixtures/damage-games.json');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b || '{}'); } catch {} resolve({ status: this.code, ...j }); } }));
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const LONG = fx[9].ucis;                                                     // 50 plies

// made-up engine results for a job: White plays the engine's first choice every time, Black like a person.
// shift: added to every score (a browser that disagrees). broken: a malformed entry.
let seed = 1; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
function fake(job, need, shift = 0) {
  const plan = BJ.needOf(job.kind, job.hist);
  return need.map((i) => {
    const P = plan.W[i], ucis = P.legal.map(Sf.uciOf);
    if (job.kind === 'dmg') return { i, s: 15 + (i % 7) * 3 + shift, b: ucis[0] };
    const played = Sf.uciOf(P.m), others = ucis.filter((u) => u !== played), n = Math.min(3, ucis.length), gap = [10, 60, 130, 300][i % 4];
    if (P.st.turn === 'w') return { i, l: [played, ...others].slice(0, n).map((u, k) => [u, 20 - k * gap + shift]) };
    seed = i * 7 + 3; const x = rnd(), loss = x < 0.3 ? 0 : x < 0.7 ? 40 : x < 0.92 ? 110 : 280;
    if (!loss) return { i, l: [played, ...others].slice(0, n).map((u, k) => [u, 20 - k * gap + shift]) };
    return { i, l: others.slice(0, n).map((u, k) => [u, 20 - k * 5 + shift]).concat(others.length < n ? [[played, 20 - loss + shift]] : []).slice(0, n), ...(others.length >= n ? { p: 20 - loss + shift } : {}) };
  });
}
// claim a job and send it all, in batches of `step` (shift: disagree)
async function work(who, { shift = 0, step = 1000, expectKind = null } = {}) {
  const r = await call('engine_job', { tab: 't' }, who);
  if (!r.job || (expectKind && r.job.kind !== expectKind)) return { job: r.job, none: true };
  let last = null;
  for (let k = 0; k < r.job.need.length; k += step) last = await call('engine_submit', { kind: r.job.kind, id: r.job.id, tab: 't', res: fake(r.job, r.job.need.slice(k, k + step), shift) }, who);
  return { job: r.job, last };
}

(async () => {
  await sleep(300);
  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const P = {}; for (const n of ['ann', 'bob', 'cat', 'dan', 'eve', 'fay', 'gus', 'hal']) P[n] = await su(n);
  await call('admin_claim', { key: 'k' }, P.eve);
  const g1 = await call('create', { color: 'w', tc: { base: 300, inc: 0 } }, P.ann); await call('join', { code: g1.code }, P.bob);
  for (let i = 0; i < LONG.length; i++) await call('move', { code: g1.code, from: sq(LONG[i].slice(0, 2)), to: sq(LONG[i].slice(2, 4)), promo: LONG[i][4] ? LONG[i][4].toUpperCase() : undefined }, i % 2 ? P.bob : P.ann);
  await call('resign', { code: g1.code }, P.bob); await sleep(600);
  await store.del('mq');                                                        // the move stats are another feature: out of the way
  const gid = (await store.get('fbq')).list[0].id, before = { ann: JSON.stringify((await store.get('user:ann')).ratings), game: JSON.stringify(await store.get('game:' + gid)) };

  console.log('LITE: nothing runs on the server; the finished game is queued for browsers');
  ok('the fair-play analysis is queued (no engine ran, nothing analysed yet)', (await store.get('fbq')).list.length === 1 && !(await store.get('fan:' + gid)) && !(await store.get('fairlast:ann')), null);
  ok('the Damage Report card waits in its queue', (await store.get('dmg:' + gid)).st === 'q' && (await store.get('dmgq')).list.some((x) => x.id === gid), null);
  ok('no live forfeit or case was opened', !(await call('room', { code: g1.code }, P.cat)).fp, null);

  console.log('leasing: never to a game\'s own players');
  ok('ann and bob are never handed their own game', (await call('engine_job', { tab: 't' }, P.ann)).job === null && (await call('engine_job', { tab: 't' }, P.bob)).job === null, null);
  ok('signed-out browsers get nothing', (await call('engine_job', {}, null)).status === 401, null);

  console.log('bad submissions are refused, and a repeat offender gets no more jobs');
  const hj = await call('engine_job', { tab: 'h' }, P.hal);
  ok('hal gets the Damage Report first (players are waiting for it), with the server engine\'s depth and no player names', hj.job && hj.job.kind === 'dmg' && hj.job.phase === 'scan' && hj.job.depth === BJ.DMG_DEPTH && hj.job.need.length === LONG.length + 1 && !JSON.stringify(hj.job).includes('ann'), hj.job && { ...hj.job, hist: hj.job.hist.length });
  ok('one job per account: another tab of hal\'s gets nothing meanwhile', (await call('engine_job', { tab: 'h2' }, P.hal)).job === null, null);
  ok('someone else cannot take a leased job, or submit to it', (await call('engine_job', { tab: 't' }, P.cat)).job.kind === 'fair' && (await call('engine_submit', { kind: 'dmg', id: gid, tab: 't', res: fake(hj.job, [0]) }, P.cat)).status === 409, null);
  await store.del('bjl:fair:' + gid);                                         // cat let it go
  const bad = [
    ['a position that was not asked for', [{ i: 999, s: 10, b: 'e2e4' }]],
    ['an illegal best move', [{ i: 0, s: 10, b: 'e2e5' }]],
    ['an impossible score', [{ i: 0, s: 50000, b: 'e2e4' }]],
  ];
  for (const [what, res] of bad) {
    const j = await call('engine_job', { tab: 'h' }, P.hal), r = j.job ? await call('engine_submit', { kind: j.job.kind, id: j.job.id, tab: 'h', res }, P.hal) : { status: 0 };
    ok(`refused: ${what}`, r.status === 400, r);
  }
  ok('after three refusals hal gets no jobs for a while', (await call('engine_job', { tab: 'h' }, P.hal)).job === null && (await store.get('bjstrike:hal')).until > Date.now() + 86400e3, await store.get('bjstrike:hal'));
  ok('nothing hal sent was kept', !(await store.get('bj:dmg:' + gid)) && !(await store.get('bj:fair:' + gid)), null);
  const plan = BJ.fairNeed((await store.get('game:' + gid)).hist), i0 = plan.need[0], P0 = plan.W[i0], u = P0.legal.map(Sf.uciOf);
  const v = (res) => { try { BJ.validate('fair', plan, res, plan.need); return 'ok'; } catch (e) { return e.bad ? 'bad' : 'error'; } };
  ok('fair-play results: wrong line count, repeated move, repeated position, non-number scores, missing played score and oversized lists are all refused',
    v([{ i: i0, l: [[u[0], 10]] }]) === 'bad' && v([{ i: i0, l: [[u[0], 10], [u[0], 5], [u[1], 1]] }]) === 'bad' && v([{ i: i0, l: [[u[0], 10], [u[1], 5], [u[2], 1]] }, { i: i0, l: [[u[0], 10], [u[1], 5], [u[2], 1]] }]) === 'bad' &&
    v([{ i: i0, l: [[u[0], '10'], [u[1], 5], [u[2], 1]] }]) === 'bad' && v([{ i: i0, l: [[u[0], 10.5], [u[1], 5], [u[2], 1]] }]) === 'bad' &&
    v([{ i: i0, l: u.filter((x) => x !== Sf.uciOf(P0.m)).slice(0, 3).map((x) => [x, 1]) }]) === 'bad' && v(Array.from({ length: 500 }, (_, k) => ({ i: k }))) === 'bad' && v('x') === 'bad' &&
    v([{ i: i0, l: [[u[0], 10], [u[1], 5], [u[2], 1]], p: 0 }]) === 'ok', null);

  console.log('a second account re-checks a sample; disagreement throws the results out');
  const c1 = await work(P.cat, { step: 10 });
  ok('cat analyses the Damage Report game in batches, then it goes to a re-check', c1.job.kind === 'dmg' && c1.last.verify === true, c1.last);
  const c2 = await work(P.cat);
  ok('cat is never handed its own re-check: it gets the fair-play job instead, sent whole', c2.job.kind === 'fair' && c2.job.depth === BJ.FAIR_DEPTH && c2.job.multipv === BJ.FAIR_MULTIPV && c2.last.verify === true, c2.job && c2.job.kind);
  const sample = (await store.get('bj:dmg:' + gid)).sample;
  const d1 = await work(P.dan);
  ok('dan re-checks only the sampled positions, agrees, and the Damage Report card is finished', d1.job.kind === 'dmg' && d1.job.phase === 'verify' && JSON.stringify(d1.job.need) === JSON.stringify(sample) && sample.length >= 4 && sample.length < d1.job.hist.length && d1.last.done === true && (await store.get('dmg:' + gid)).st === 'd', d1.last);
  ok('the card was built from the browser evaluations', (await store.get('dmgjob:' + gid)).ev.length === LONG.length + 1, null);
  const d2 = await work(P.dan, { shift: 400 });
  ok('dan\'s fair-play re-check disagrees: the results are thrown out and the game is queued again', d2.job.kind === 'fair' && d2.job.phase === 'verify' && d2.last.discarded === true, d2.last);
  const st = await store.get('bj:fair:' + gid);
  ok('nothing was scored, both accounts got a strike and are kept off this game', st.phase === 'scan' && !st.part && st.excl.includes('cat') && st.excl.includes('dan') && !(await store.get('fairlast:ann')) && (await store.get('bjstrike:cat')).at.length === 1 && (await store.get('bjstrike:dan')).at.length === 1, st);
  ok('neither of them is handed it again', (await call('engine_job', { tab: 't' }, P.cat)).job === null && (await call('engine_job', { tab: 't' }, P.dan)).job === null, null);

  console.log('an agreed analysis is scored as before: it can flag a game for admins, nothing more');
  const f1 = await work(P.fay), g2 = await work(P.gus);
  ok('fay analyses it, gus re-checks it and agrees', f1.last.verify === true && g2.job.phase === 'verify' && g2.last.done === true, [f1.last, g2.last]);
  const inv = await call('admin_fair_inv', {}, P.eve), it = inv.items.find((x) => x.name === 'ann');
  ok('the engine-like side is flagged for admins, marked as browser analysis, with the usual evidence', !!it && it.level >= 3 && it.src === 'browser' && it.gid === gid && it.evidence.length >= 4, inv.items);
  ok('the other side is not flagged', !inv.items.some((x) => x.name === 'bob'), null);
  ok('players cannot see investigations', (await call('admin_fair_inv', {}, P.cat)).status >= 400, null);
  ok('the history entry is marked as browser analysis (the live forfeit never uses those)', ((await store.get('fhist:ann')) || []).every((e) => e.src === 'browser'), await store.get('fhist:ann'));
  ok('no case, no forfeit, no ban, no rating or result change', !(await store.get('fcases')) && !(await store.get('user:ann')).banUntil && JSON.stringify((await store.get('user:ann')).ratings) === before.ann && JSON.stringify(await store.get('game:' + gid)) === before.game, null);
  const fan = await store.get('fan:' + gid);
  ok('the rows are kept like the server engine\'s (depth, one per position) and the queue is empty', fan && fan.d === Sf.ANALYSIS_DEPTH && Object.keys(fan.rows).length === plan.need.length && (await store.get('fbq')).list.length === 0, fan && fan.d);
  ok('an admin can still open the community vote from it', (await call('admin_fair_inv_act', { id: it.id, act: 'vote' }, P.eve)).caseId, null);
  ok('submitting to a finished job is refused', (await call('engine_submit', { kind: 'fair', id: gid, tab: 't', res: fake(g2.job, g2.job.need) }, P.gus)).status === 409, null);

  console.log('repeated disagreement drops the job');
  await store.set('fbq', { v: 9, list: [{ id: gid, at: Date.now() }] }); await store.del('fhist:ann');
  let drops = 0;
  for (const [a, b] of [['ann2', 'bob2'], ['cat2', 'dan2'], ['eve2', 'fay2'], ['gus2', 'hal2']]) {
    const A = await su(a), B = await su(b); await work(A); const r = await work(B, { shift: 900 }); if (r.last && r.last.dropped) drops++;
  }
  ok('after four thrown-out attempts the game leaves the queue unscored', drops === 1 && (await store.get('fbq')).list.length === 0 && !(await store.get('bj:fair:' + gid)) && !(await store.get('fhist:ann')), drops);

  console.log('end to end in real browsers (Stockfish and our engine in Chromium)');
  const { chromium } = require('playwright');
  const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
  const MV = fx[9].ucis.slice(0, 36);                                         // 36 plies: 26 positions to analyse
  const g3 = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, P.ann); await api('join', { code: g3.code }, P.bob);
  for (let i = 0; i < MV.length; i++) await api('move', { code: g3.code, from: sq(MV[i].slice(0, 2)), to: sq(MV[i].slice(2, 4)) }, i % 2 ? P.bob : P.ann);
  await api('resign', { code: g3.code }, P.bob); await sleep(600); await store.del('mq');
  const gid3 = (await store.get('fbq')).list[0].id;
  const br = await chromium.launch(), pages = [];
  for (const who of [P.fay, P.gus]) {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); }, who);
    await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)', { timeout: 15000 }); pages.push(p);
  }
  const t0 = Date.now(); let fin = false;
  while (Date.now() - t0 < 150000 && !fin) {
    for (const p of pages) await p.evaluate(() => { BJ.idleUntil = 0; return bjTick(); });          // as the timer would, without the wait
    fin = (await store.get('dmg:' + gid3)).st === 'd' && !!(await store.get('fan:' + gid3));
    if (!fin) await sleep(300);
  }
  ok('two browsers analysed and re-checked both jobs; the card is done and the fair-play rows are stored', fin, [await store.get('bj:dmg:' + gid3), await store.get('bj:fair:' + gid3)]);
  const nDone = await Promise.all(pages.map((p) => p.evaluate(() => BJ.done)));
  ok('both browsers took part, one job at a time', nDone.every((n) => n >= 1) && !(await store.get('bjstrike:fay')) && !(await store.get('bjstrike:gus')), nDone);
  if (fin) {
    // the server's own search of each position, the way the browsers do it (a fresh hash for each search: the server's detector
    // carries its hash from one position to the next, which alone moves scores by tens of centipawns, so that is not compared)
    const rows = Object.values((await store.get('fan:' + gid3)).rows), g = await store.get('game:' + gid3), pl = BJ.fairNeed(g.hist), uci = g.hist.map(Sf.uciOf);
    let same = 0;
    for (const i of pl.need) {
      const a = await Sf.analysePosition(uci.slice(0, i), uci[i], { fresh: true }), r = Sf.rowOf(pl.W[i].st, pl.W[i].legal, pl.W[i].m, i, a, Sf.ANALYSIS_DEPTH), b = rows.find((x) => x.i === i);
      if (b && Math.abs(b.ev - r.ev) <= 10 && Math.abs(b.loss - r.loss) <= 10 && b.rank === r.rank && b.gap === r.gap && b.tact === r.tact && b.nl === r.nl) same++;
    }
    ok(`the browser rows match the server's own Stockfish search of the same positions (${same}/${pl.need.length})`, rows.length === pl.need.length && same >= pl.need.length * 0.9, { same, n: pl.need.length });
    const E = require('../public/engine.js'), Dmg = require('../lib/damage'), dj = await store.get('dmgjob:' + gid3), rep = Dmg.replay(g.hist);
    const dsame = rep.states.filter((st, i) => { E.clear(); const r = E.analyze(st, 3000, BJ.DMG_DEPTH); return !r.terminal && r.score * (st.turn === 'w' ? 1 : -1) === dj.ev[i] && Sf.uciOf(r.best) === dj.best[i]; }).length;
    ok(`the browser's Damage Report evaluations are the server engine's (${dsame}/${rep.states.length} positions identical)`, dj.ev.length === MV.length + 1 && dsame >= rep.states.length * 0.9, dsame);
  }
  ok('the players\' own pages were never involved (only helpers hold strikes or leases)', !(await store.get('bjstrike:ann')) && !(await store.get('bjstrike:bob')), null);
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
