// Puzzle races (lib/race.js): the rules, then whole races through the server's routes with the clock moved by hand. Run: node scripts/test-race.js
process.env.SUPABASE_URL = ''; process.env.NO_CYCLE_SWEEP = '1';
const handler = require('../lib/app'), store = require('../lib/store'), PZ = require('../lib/puzzles'), Race = require('../lib/race'), RT = require('../lib/realtime');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body: body || {} }, { setHeader() {}, on() {}, writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b || '{}'); } catch {} resolve({ ...j, http: this.code }); } }));
const real = Date.now; let skew = 0; Date.now = () => real() + skew;
(async () => {
  console.log('the rules');
  const P = (name, ok, bad) => ({ ...Race.player(name, 0), ok, bad }), R0 = { ids: Array(9), mins: 3, startAt: 0, players: [P('a', 3, 1), P('b', 5, 4), P('c', 3, 1), P('d', 3, 0)] };
  ok('most solved first, fewer mistakes breaks a tie, the rest share a place', Race.standings(R0).map((p) => p.name + p.place).join() === 'b1,d2,a3,c3', Race.standings(R0));
  ok('waiting, countdown, running, over', [Race.stage(R0, 5), Race.stage({ ...R0, startAt: 100 }, 5), Race.stage({ ...R0, startAt: 100 }, 101), Race.stage({ ...R0, startAt: 100 }, 100 + 180e3 + Race.GRACE)].join() === 'wait,count,run,over');
  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const [A, B, C] = [await su('ann'), await su('bob'), await su('cat')], raw = (code) => store.get('prace:' + code);
  const row = async (code, n) => PZ.load().byId.get((await raw(code)).ids[n]);
  // plays the puzzle someone is on: right through, or with a wrong first move
  const solve = async (code, w, wrong) => { let v = await call('race_get', { code }, w), r, q = v.puzzle; const x = await row(code, q.n);
    if (wrong) { const Chess = require('../public/chess.js'); let st = Chess.fromFEN(x.fen); st = Chess.apply(st, Chess.findUci(st, x.mv[0])); const m = Chess.legalMoves(st).map((k) => Chess.sqName(k.from) + Chess.sqName(k.to) + (k.promo ? k.promo.toLowerCase() : '')).find((u) => !PZ.checkMove(x, 1, u).ok); return call('race_move', { code, n: q.n, step: 1, move: m }, w); }
    for (let s = 1; s < x.mv.length; s += 2) r = await call('race_move', { code, n: q.n, step: s, move: x.mv[s] }, w); return r; };

  console.log('a race');
  let r = await call('race_create', { level: 'easy', mins: 1, open: true }, A); const code = r.code;
  ok('made, with its host in it', r.st === 'wait' && r.host === 'ann' && r.players.length === 1 && r.label === 'Easy' && r.mins === 1, r);
  { const ids = (await raw(code)).ids, rt = ids.map((id) => PZ.load().byId.get(id).rating); ok('100 different puzzles, getting harder', new Set(ids).size === 100 && rt[0] < 700 && rt[99] > 2000 && rt.every((x, i) => !i || x > rt[i - 1] - 120), rt); }
  ok('it is in the list of open races', (await call('race_list', {}, B)).races.some((x) => x.code === code && x.host === 'ann' && x.n === 1));
  const quiet = await call('race_create', { open: false }, C); ok('one for friends only is not', !(await call('race_list', {}, B)).races.some((x) => x.code === quiet.code));
  r = await call('race_join', { code: code.toLowerCase() }, B); ok('joining', r.players.length === 2 && r.me === 'bob', r);
  await call('race_join', { code }, B); ok('twice is once', (await raw(code)).players.length === 2);
  ok('no puzzle before the start', !JSON.stringify(await call('race_get', { code }, B)).includes('fen'));
  ok('only the host starts it', (await call('race_start', { code }, B)).http === 403);
  ok('a wrong code says so', (await call('race_join', { code: 'zzzzz' }, B)).http === 404 && (await call('race_get', { code: '../x' }, B)).http === 404);
  r = await call('race_start', { code }, A); ok('a countdown first, still without the puzzle', r.st === 'count' && r.startsIn > 3000 && r.left === 60e3 && !r.puzzle, r);
  ok('no moves during it', (await call('race_move', { code, n: 0, step: 1, move: 'e2e4' }, A)).http === 409);
  ok('nobody joins a race that has started', (await call('race_join', { code }, C)).http === 409);
  skew += Race.COUNT_MS + 10; r = await call('race_get', { code }, A); const rb = await call('race_get', { code }, B);
  ok('both get the same puzzle', r.st === 'run' && r.puzzle.fen === rb.puzzle.fen && r.puzzle.n === 0, r);
  ok('without its id, rating or solution', !('id' in r.puzzle) && !JSON.stringify(r).includes((await raw(code)).ids[0]) && r.puzzle.line.length === 0, r.puzzle);
  r = await solve(code, A); ok('solving one brings the next', r.correct && r.done && r.solved === 1 && r.puzzle.n === 1, r);
  r = await solve(code, B, true); ok('a wrong move loses the puzzle and brings the next', r.correct === false && r.done && r.solved === 0 && r.bad === 1 && r.puzzle.n === 1, r);
  r = await call('race_move', { code, n: 0, step: 1, move: 'e2e4' }, A); ok('a move for an earlier puzzle changes nothing', r.stale && r.puzzle.n === 1 && r.solved === 1, r);
  ok('someone outside cannot move', (await call('race_move', { code, n: 0, step: 1, move: 'e2e4' }, C)).http === 403);
  { let v; for (let i = 0; i < 30; i++) { v = await call('race_get', { code }, A); const x = await row(code, v.puzzle.n); if (x.mv.length > 2) { const m = await call('race_move', { code, n: v.puzzle.n, step: 1, move: x.mv[1] }, A), g = await call('race_get', { code }, A); ok('a reload in the middle of a puzzle carries on there', m.reply === x.mv[2] && g.puzzle.step === 3 && g.puzzle.line.join() === x.mv.slice(1, 3).join(), g.puzzle); await call('race_move', { code, n: v.puzzle.n, step: 3, move: x.mv[3] }, A); break; } await solve(code, A); } }
  { const p = await Promise.all([1, 2, 3].map(async () => { const v = await call('race_get', { code }, B), x = await row(code, v.puzzle.n); return call('race_move', { code, n: v.puzzle.n, step: 1, move: x.mv[1] }, B); })); ok('the same move sent three times counts once', p.filter((x) => 'correct' in x).length === 1, p.map((x) => [x.correct, x.stale])); }
  const before = (await store.get('pz:ann')) || null; skew += 61e3;
  ok('no moves after the end', (await call('race_move', { code, n: 1, step: 1, move: 'e2e4' }, B)).over === true);
  r = await call('race_get', { code }, B); ok('the result, with what you missed', r.st === 'over' && r.players[0].name === 'ann' && r.players[0].place === 1 && r.miss.length === 1 && r.miss[0].theme, r);
  await call('race_get', { code }, A); const pa = await store.get('pz:ann'), pb = await store.get('pz:bob');
  ok('written down once: a race each, a win for the winner', pa.race.n === 1 && pa.race.w === 1 && pa.race.best >= 2 && pb.race.n === 1 && pb.race.w === 0, [pa.race, pb.race]);
  ok('the puzzle rating is not touched', pa.rating === ((before && before.rating) || 1000) && pa.n === 0, pa.rating);
  ok('a missed one can be tried again in the trainer, others not', (await call('puzzle_load', { id: r.miss[0].id }, B)).puzzle && (await call('puzzle_load', { id: (await raw(code)).ids[50] }, B)).http === 403);
  ok('and the tab shows your record', (await call('race_list', {}, A)).mine.w === 1);

  console.log('again, and leaving');
  const [x, y] = await Promise.all([call('race_again', { code }, A), call('race_again', { code }, B)]);
  ok('both press Race again at once: one new race with both', x.code === y.code && (await raw(x.code)).players.length === 2 && x.code !== code, [x, y]);
  ok('with the same settings and other puzzles', x.level === 'easy' && x.mins === 1 && (await raw(x.code)).ids.filter((id) => pb.miss.includes(id)).length === 0);
  await call('race_leave', { code: x.code }, { ann: A, bob: B }[x.host] || A); { const v = await raw(x.code); ok('the host leaves: the other one is host', v.players.length === 1 && v.host === v.players[0].name && v.host !== x.host, v.host); }
  await call('race_join', { code: quiet.code }, A); await call('race_start', { code: quiet.code }, C); skew += Race.COUNT_MS + 10;
  await call('race_leave', { code: quiet.code }, C); await call('race_leave', { code: quiet.code }, A); ok('everybody left: it is over', (await raw(quiet.code)).settled);
  { const z = await call('race_create', { open: true }, A); await call('race_join', { code: z.code }, B); skew += Race.AWAY_MS + 5; const v = await call('race_get', { code: z.code }, B); ok('a host who closed the page is replaced', v.host === 'bob' && v.players.length === 1, v); skew += 5000;
    let got = null; const pub = RT.publish; RT.publish = (t, e, d) => { if (d && d.why === 'race') got = d; return pub(t, e, d); };
    const i1 = await call('race_invite', { code: z.code, name: 'cat' }, B), i2 = await call('race_invite', { code: z.code, name: 'cat' }, B); RT.publish = pub;
    ok('an invitation reaches the other player, once', i1.ok !== false && got && got.code === z.code && got.from === 'bob' && i2.http === 429, [i1, got, i2]);
    for (let i = 0; i < Race.MAX - 1; i++) { const w = i ? await su('p' + i) : C; await call('race_join', { code: z.code }, w); } ok('everyone has a tile in another colour', new Set((await raw(z.code)).players.map((p) => p.c)).size === 8); ok('eight at most', (await raw(z.code)).players.length === 8 && (await call('race_join', { code: z.code }, A)).http === 409); }
  { await store.set('featoff', ['race']); skew += 21e3; ok('an admin can switch races off', (await call('race_list', {}, A)).off && (await call('race_create', {}, A)).http === 403); }
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
