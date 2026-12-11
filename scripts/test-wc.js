// World Championship: the two-week cycle (Candidates, title match), the vacant title, a defence on a 4-4 tie, an idle match decided, the staged clock.
// Run: node scripts/test-wc.js (~40 s)
process.env.PORT = String(4890 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const realNow = Date.now; let off = 0; Date.now = () => realNow() + off;      // the server runs in this process: move its clock forward
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { ...(await r.json()), http: r.status }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8, DAY = 86400e3;
const tick = () => { off += 31e3; };                                        // past the 30 s throttle

(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), C = await su('cat'), ADM = await su('root');
  const U = { ann: A, bob: B, cat: C };
  await api('admin_claim', { key: 'k' }, ADM);
  const room = (code, who = A) => api('room', { code }, who);
  // one game of a match room: two moves, then `loser` resigns (or a draw when loser is null)
  const game = async (code, loser) => {
    let s = await room(code); const w = U[s.players.w.name], b = U[s.players.b.name];
    await api('move', { code, from: sq('e2'), to: sq('e4') }, w); await api('move', { code, from: sq('e7'), to: sq('e5') }, b);
    if (loser) await api('resign', { code }, U[loser]); else { await api('draw_offer', { code }, w); await api('draw_accept', { code }, b); }
    await sleep(150); s = await room(code);
    if (!s.match.done) { await api('rematch', { code }, w); await api('rematch', { code }, b); }
    return s.match;
  };
  const playFixture = async (tid, winner, loser) => {             // a best-of-3 Candidates fixture: winner takes 2 games
    const t = (await api('tour_get', { id: tid }, A)).tour, f = t.ko.rounds[t.ko.rounds.length - 1][0];
    const { code } = await api('tour_play', { id: tid, fx: f.id }, U[winner]); await api('tour_play', { id: tid, fx: f.id }, U[loser]);
    let m; do { m = await game(code, loser); } while (!m.done);
  };

  // ----- cycle 1: no champion yet -----
  let w = await api('wc_get', {}, A);
  ok('the first cycle opens by itself: the Candidates take sign-ups', w.cycle && w.cycle.no === 1 && w.cycle.phase === 'qualify' && w.tour && w.tour.phase === 'signup', w.cycle);
  ok('there is no champion yet', !w.champ, w.champ);
  const t1 = w.cycle.tour;
  ok('the Candidates are a knockout with best-of-3 fixtures and a 10+5 clock', (await api('tour_get', { id: t1 }, A)).tour.cfg.kn === 3, null);
  await api('tour_join', { id: t1 }, A); await api('tour_join', { id: t1 }, B);
  off += 3 * DAY + 60e3; tick();
  w = await api('wc_get', {}, A);
  ok('after 3 days the Candidates start by themselves', w.tour.phase !== 'signup', w.tour);
  await playFixture(t1, 'ann', 'bob'); tick();
  w = await api('wc_get', {}, A);
  ok('the Candidates are over: their finalists play for the vacant title', w.cycle.phase === 'match' && w.cycle.match.challenger === 'ann' && w.cycle.match.champ === 'bob' && w.cycle.match.vacant, w.cycle);
  const code1 = w.cycle.match.code;
  let s = await room(code1);
  ok('the title match: best of 8, world-championship clock (30 min, +15 at move 40, +10 s)', s.match.n === 8 && s.match.wc && s.tc.base === 1800 && s.tc.stage && s.tc.stage.at === 40 && s.tc.stage.add === 900 && s.tc.stage.inc === 10, [s.match, s.tc]);
  ok('it can\'t be ended early', !(await api('match_end', { code: code1 }, A)).ok, null);
  for (let i = 0; i < 5; i++) await game(code1, 'bob');
  await sleep(300);
  w = await api('wc_get', {}, A);
  ok('ann wins 5-0 and is the first World Champion', w.champ && w.champ.name === 'ann' && w.cycle.phase === 'done' && w.cycle.result.winner === 'ann' && !w.cycle.result.retained, [w.champ, w.cycle.result]);
  ok('her reign begins; bob is not a former champion', w.reigns.length === 1 && w.reigns[0].name === 'ann' && !w.formers.length, [w.reigns, w.formers]);
  ok('the next cycle is two weeks after this one started', Math.abs(w.next - (w.cycle.start + 14 * DAY)) < 5000, [w.next, w.cycle.start]);
  ok('the main page knows the champion', (await api('me', {}, B)).wc.champ === 'ann', null);
  ok('the title match can\'t be rematched once decided', !(await api('rematch', { code: code1 }, A)).ok, null);
  tick(); ok('no new cycle before the two weeks are up', (await api('wc_get', {}, A)).cycle.no === 1, null);

  // ----- cycle 2: ann defends; a 4-4 tie keeps the title -----
  off += 14 * DAY; tick();
  w = await api('wc_get', {}, A);
  ok('two weeks on, cycle 2 opens', w.cycle.no === 2 && w.cycle.phase === 'qualify' && w.cycle.champ === 'ann', w.cycle);
  const t2 = w.cycle.tour;
  const j = await api('tour_join', { id: t2 }, A);
  ok('the Champion can\'t enter the Candidates', !j.ok && /World Champion/.test(j.error), j);
  await api('tour_join', { id: t2 }, B); await api('tour_join', { id: t2 }, C);
  off += 3 * DAY + 60e3; tick(); await api('wc_get', {}, A);
  { // 3 players: a short qualifying group first. Play every fixture: cat wins all.
    for (let k = 0; k < 8; k++) {
      const t = (await api('tour_get', { id: t2 }, A)).tour; if (t.phase === 'done') break;
      const fx = [...(t.groups || []).flatMap((g) => g.fixtures || []), ...((t.ko && t.ko.rounds) || []).flat()].find((f) => f.a && f.b && !f.res);
      if (!fx) break;
      const win = [fx.a, fx.b].includes('cat') ? 'cat' : fx.a, lose = win === fx.a ? fx.b : fx.a;
      const { code } = await api('tour_play', { id: t2, fx: fx.id }, U[win]); await api('tour_play', { id: t2, fx: fx.id }, U[lose]);
      let m; do { m = await game(code, lose); } while (!m.done);
      await sleep(200);
    }
  }
  tick(); w = await api('wc_get', {}, A);
  ok('cat wins the Candidates and challenges ann', w.cycle.phase === 'match' && w.cycle.match.challenger === 'cat' && w.cycle.match.champ === 'ann' && !w.cycle.match.vacant, w.cycle);
  const code2 = w.cycle.match.code;
  for (let i = 0; i < 8; i++) await game(code2, null);
  await sleep(300); w = await api('wc_get', {}, A);
  ok('8 draws: 4-4, and the Champion keeps the title', w.champ.name === 'ann' && w.cycle.result.retained && w.cycle.result.why === 'retains', [w.champ, w.cycle.result]);
  ok('a successful defence is counted', w.champ.defences === 1 && w.reigns[0].defences === 1, w.reigns[0]);

  // ----- cycle 3: the match runs out of time; the leader takes it -----
  off += 14 * DAY; tick(); w = await api('wc_get', {}, A);
  const t3 = w.cycle.tour; await api('tour_join', { id: t3 }, B); await api('tour_join', { id: t3 }, C);
  off += 3 * DAY + 60e3; tick(); await api('wc_get', {}, A);
  await playFixture(t3, 'bob', 'cat'); tick(); w = await api('wc_get', {}, A);
  const code3 = w.cycle.match.code;
  await game(code3, 'ann');                                               // bob leads 1-0
  for (let i = 0; i < 6; i++) { off += 2.5 * DAY; tick(); await api('wc_get', {}, A); await game(code3, null); }   // a game every 2.5 days, for 15 days
  tick(); w = await api('wc_get', {}, A);
  ok('a match still being played after 15 days keeps going', w.cycle.phase === 'match' && !w.match.done, [w.cycle.phase, w.match && w.match.games.length]);
  off += 30 * DAY; tick(); w = await api('wc_get', {}, A);
  ok('30 idle days: the leader does not take the title, the match waits', w.cycle.phase === 'match' && !w.match.done && w.champ.name === 'ann', [w.cycle.phase, w.champ]);
  await game(code3, 'ann'); tick(); w = await api('wc_get', {}, A);       // 8th game: bob wins 5-3
  ok('the match played out: bob is champion', w.champ.name === 'bob' && w.cycle.result.why === 'score', [w.champ, w.cycle.result]);
  ok('ann is now a former champion, her reign closed', w.formers.includes('ann') && w.reigns.find((r) => r.name === 'ann').to && w.reigns.find((r) => r.name === 'ann').lostTo === 'bob', [w.formers, w.reigns]);

  // ----- the staged clock in an ordinary room -----
  {
    const g = await api('create', { color: 'w', tc: { base: 300, inc: 0, stage: { at: 10, add: 60, inc: 5 } } }, A); await api('join', { code: g.code }, B);
    const Chess = require('../public/chess.js'); let st = Chess.initial(); const before = [];
    for (let i = 0; i < 22; i++) {
      const ms = Chess.legalMoves(st).filter((m) => !Chess.status(Chess.apply(st, m)).over && !m.promo), m = ms[(i * 5 + 1) % ms.length];
      const who = i % 2 ? B : A; if (i % 2 === 0) before.push((await room(g.code)).clock.w);
      await api('move', { code: g.code, from: m.from, to: m.to }, who); st = Chess.apply(st, m);
    }
    const sx = await room(g.code), wc = sx.clock.w;
    // white made 11 moves: after the 10th, +60 s; the 11th, +5 s. Time spent is tiny (in-process).
    ok('after the 10th move: +60 s, then +5 s a move', wc > 300e3 + 60e3 + 4e3 && wc < 300e3 + 60e3 + 6e3, wc);
  }
  ok('a player can\'t make an ordinary best-of-8 title-style match', !(((await api('create', { color: 'w', tc: { base: 300, inc: 0 }, match: { fmt: 'bo', n: 8, wc: true, keep: 'ann' } }, A)) || {}).match || {}).wc, null);

  // ----- the browser: banner, sidebar, page, badges, Hall of Fame wall -----
  off += 14 * DAY; tick(); await api('wc_get', {}, A); off += 1;           // cycle 4 opens
  {
    const { chromium } = require('playwright'), SHOT = process.env.SHOT;
    const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await ctx.addInitScript(([x, o]) => { const n = Date.now; Date.now = () => n() + o; localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, [C, off]);
    await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)'); await p.waitForSelector('#wcBanner:not(.hidden)', { timeout: 8000 }).catch(() => {});
    ok('the lobby banner invites players to the Candidates, naming the Champion', /Title Race #4/.test(await p.textContent('#wcBanner')) && /challenge bob/.test(await p.textContent('#wcBanner')), await p.textContent('#wcBanner'));
    const badge = await p.evaluate(() => [...document.querySelectorAll('style')].map((s) => s.textContent).join('').match(/data-name="(bob|ann)" i\]::after/g));
    ok('the Champion and a former Champion get their badges', badge && badge.some((x) => /bob/.test(x)) && badge.some((x) => /ann/.test(x)), badge);
    if (SHOT) await p.screenshot({ path: SHOT + '-banner.png' });
    await p.click('#navWc'); await p.waitForSelector('#wcpage .wc-champ', { timeout: 8000 });
    ok('the page shows the Champion, the open Candidates and the wall', /bob/.test(await p.textContent('.wc-champ')) && /Candidates/.test(await p.textContent('#wcpage')) && (await p.$$('.wc-wall tbody tr')).length === 2, await p.textContent('#wcpage'));
    ok('the address is /?wc', /\?wc/.test(p.url()), p.url());
    ok('it is called Title Race #4, not a cycle', /Title Race #4/.test(await p.textContent('.wc-cycle')) && !/Cycle #/.test(await p.textContent('#wcpage')), await p.textContent('.wc-cycle h2'));
    await api('tour_join', { id: (await api('wc_get', {}, C)).cycle.tour }, C); await p.evaluate(() => WcPage.load()); await p.waitForSelector('.wc-in', { timeout: 5000 }).catch(() => {});
    ok('signed up: no sign-up button, it says you are in', /You're in the Candidates/.test(await p.textContent('.wc-cycle')) && !/Sign up for the Candidates/.test(await p.textContent('.wc-cycle')), await p.textContent('.wc-cycle'));
    if (SHOT) await p.locator('.wc-cycle').screenshot({ path: SHOT + '-joined.png' });
    if (SHOT) await p.screenshot({ path: SHOT + '-page.png', fullPage: true });
    await p.click('#navRecords'); await p.waitForSelector('.rcwall', { timeout: 8000 });
    ok('the Hall of Fame has the Champions wall', (await p.$$('.rcwr:not(.rctr)')).length === 2 && /bob/.test(await p.textContent('.rcwr.now')), await p.textContent('.rcwall'));
    if (SHOT) await p.locator('.rcwall').first().screenshot({ path: SHOT + '-wall.png' });
    await br.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
