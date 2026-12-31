// The puzzle behind a cliffhanger reel: a real Lichess puzzle numbered by an admin, solved at /p<n> on the site's own puzzle page
// by a visitor, a member and someone with a guest game. Links from the first reels (puzzles from games) still work.
// Run: node scripts/test-reel-puzzle.js (needs Playwright; SHOTS=dir saves screenshots)
const { chromium } = require('playwright');
process.env.PORT = String(4700 + Math.floor(Math.random() * 90)); process.env.SUPABASE_URL = ''; process.env.SUPABASE_SERVICE_KEY = ''; process.env.ADMIN_KEY = 'k';
const PORT = process.env.PORT, log = console.log; console.log = () => {}; require('../server.js'); console.log = log;
const BASE = `http://localhost:${PORT}`; let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`${BASE}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const sq = (q) => 'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8;
const shot = (p, n) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null);
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const ann = await su('annzz'), bob = await su('bobzz'); await api('admin_claim', { key: 'k' }, ann);
  const store = require('../lib/store'), PZ = require('../lib/puzzles'), Chess = require('../public/chess.js');
  { const a = await api('reel_puzzle', { n: 2 }), b = await api('reel_puzzle', { n: 5000 }), c = await api('reel_puzzle'), k = await api('reel_puzzle_show', { n: 5000 });
    ok('links work before any reel is made', a.n === 2 && a.puzzle.fen && b.n === 5000 && b.puzzle.fen && c.n === 1 && c.others.length > 5 && k.facts && !/"mv"|"line"/.test(JSON.stringify(b)), { a, b, c }); var early = a.puzzle.id;
    const ids = await Promise.all(Array.from({ length: 300 }, (_, i) => api('reel_puzzle', { n: i + 1 }))); ok('300 numbers are 300 different puzzles', new Set(ids.map((x) => x.puzzle.id)).size === 300 && ids.every((x) => x.puzzle.steps <= 3)); }
  ok('only an admin can publish', (await api('admin_reel_puzzle', { make: true }, bob)).status === 403);
  // number 1 is an old one, from a game: Scholar's mate
  let st0 = Chess.initial(); for (const u of ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6']) st0 = Chess.apply(st0, Chess.findUci(st0, u));
  await store.set('reelpz', { v: 1, pin: 0, list: [{ n: 1, g: 'x', ply: 7, kind: 'mate', piece: null, st: st0, last: { from: sq('g8'), to: sq('f6') }, key: { from: sq('h5'), to: sq('f7'), promo: null }, at: 1, o: 0, t: 0, r: 0, s: 0, p: 0 }] });
  const made = []; for (let i = 0; i < 12; i++) made.push(await api('admin_reel_puzzle', { make: true }, ann));
  ok('a reel made later has the puzzle its link already had', made[0].n === 2 && made[0].puzzle.id === early, [made[0], early]);
  const list = (await store.get('reelpz')).list, row = (n) => PZ.load().byId.get ? PZ.load().byId.get(list.find((x) => x.n === n).id) : PZ.load().byId[list.find((x) => x.n === n).id];
  ok('each is a different real Lichess puzzle with the next number', made.every((x, i) => x.n === i + 2) && new Set(list.map((x) => x.id)).size === 13 && made.every((x) => row(x.n) && row(x.n).fen === x.puzzle.fen && x.puzzle.steps <= 3 && x.puzzle.rating >= 900 && x.puzzle.rating <= 1800), made[0]);
  ok('some are checkmates, some are best moves', made.some((x) => x.puzzle.mateIn) && made.some((x) => !x.puzzle.mateIn), made.map((x) => x.puzzle.mateIn));
  { // the hooks, worked out again here from the puzzle itself
    const Z = require('../lib/reelpuz')({ store, fail: () => {}, Chess, PZ, explain: () => '', featOff: async () => [] }), V = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 }, bad = [], kinds = new Set(); let long = 0, spoil = 0;
    for (let n = 2; n < 600; n++) {
      const r = PZ.load().byId.get((await api('reel_puzzle', { n })).puzzle.id), h = Z.hook(n), st = PZ.stateAfter(r, 1), L = Chess.legalMoves(st), best = Chess.findUci(st, r.mv[1]), foe = st.turn === 'w' ? 'b' : 'w', sum = (s) => s.board.reduce((a, x) => a + (x ? (x[0] === st.turn ? V[x[1]] : -V[x[1]]) : 0), 0), mate = (s) => Chess.legalMoves(s).some((m) => Chess.status(Chess.apply(s, m)).reason === 'checkmate');
      let end = st; for (const u of r.mv.slice(1)) end = Chess.apply(end, Chess.findUci(end, u)); const num = +(h.match(/\d+/) || [0])[0]; kinds.add(h.replace(/\d+/g, 'N')); if (h.length > 48) long++; if (h.includes(Chess.notate(st, best))) spoil++;
      const good = /in check/.test(h) ? Chess.inCheck(st, st.turn) && num === L.length : /get checkmated|mate you/.test(h) ? mate({ ...st, turn: foe, ep: null }) : /take the queen/.test(h) ? L.some((m) => st.board[m.to] === foe + 'Q') && st.board[best.to] !== foe + 'Q' : /take a rook/.test(h) ? L.some((m) => st.board[m.to] === foe + 'R') && st.board[best.to] !== foe + 'R'
        : /right now|ends this game/.test(h) ? mate(st) && r.mv.length === 2 : /checkmate in|they’re checkmated/.test(h) ? num === r.mv.length / 2 && Chess.status(end).reason === 'checkmate' : /you’re down/.test(h) ? sum(st) <= -3 : /quiet|looks like nothing/.test(h) ? !st.board[best.to] && !Chess.inCheck(Chess.apply(st, best), foe) : /gives away your queen/.test(h) ? st.board[best.from][1] === 'Q' && r.mv[2].slice(2, 4) === r.mv[1].slice(2, 4)
        : /only one works/.test(h) ? num === L.length : /are wrong/.test(h) ? num === L.length - 1 : /give something up/.test(h) ? r.mv.length > 2 : /one move saves/.test(h) ? r.themes.includes('equality') : false;
      const c = Z.close(n), after = Chess.apply(st, best), won = r.themes.some((t) => /mate|crushing|advantage/.test(t)) || Chess.status(end).reason === 'checkmate', closed = c.startsWith(Chess.notate(st, best).replace('#', '')) && c.length <= 48 && /checkmate$/.test(c) === (r.mv.length === 2 && Chess.status(after).reason === 'checkmate') && (!/no more mate/.test(c) || !mate(after)) && (!/you (still )?win/.test(c) || won) && (!/there goes the|bye queen/.test(c) || r.mv[2].slice(2, 4) === r.mv[1].slice(2, 4));
      if (!good || !closed) bad.push([n, h, c]);
    }
    ok('every hook is true on its board and answered by the ending, short, and never names the move', !bad.length && !long && !spoil, [bad.slice(0, 5), long, spoil]); ok('there are many different hooks', kinds.size >= 16, [...kinds]); ok('the usual reels have no hook or answer, nor does the puzzle page', made.every((x) => !x.puzzle.hook && !x.puzzle.win && !x.puzzle.no) && !('hook' in (await api('reel_puzzle', { n: 5 })).puzzle));
  }
  { const keep = await store.get('reelpz'), story = []; for (let i = 0; i < 12; i++) story.push(await api('admin_reel_puzzle', { make: true, level: 'story' }, ann)); const rs = new Map((await store.get('reelpz')).list.map((x) => [x.n, PZ.load().byId.get(x.id)]));
    const wrong = story.filter((x) => { const r = rs.get(x.n), st = PZ.stateAfter(r, 1), no = x.puzzle.no.map((u) => Chess.findUci(st, u)); return !x.puzzle.hook || x.puzzle.win.u !== r.mv[1] || no.some((m, i) => !m || x.puzzle.no[i] === r.mv[1] || Chess.status(Chess.apply(st, m)).reason === 'checkmate') || (no.length && Chess.legalMoves(st).length - no.length < 3) || (/take the queen/.test(x.puzzle.hook) && st.board[no[0].to][1] !== 'Q'); });
    ok('a hook and payoff reel ends on the right move, after crossing out only wrong ones', !wrong.length && story.some((x) => x.puzzle.no.length === 2), wrong.map((x) => x.puzzle));
    const lv = []; for (let i = 0; i < 15; i++) lv.push(await api('admin_reel_puzzle', { levels: true }, ann)); const ids = new Map((await store.get('reelpz')).list.map((x) => [x.n, x.id])); const bad3 = lv.filter((x) => { const [a, b, c] = x.levels, right = (q) => { const s0 = Chess.fromFEN(q.fen), s = Chess.apply(s0, Chess.findUci(s0, q.setup)), m = Chess.findUci(s, q.win.u); return m && Chess.notate(s, m).startsWith(q.win.san) && !!q.mateIn === (Chess.status(Chess.apply(s, m)).reason === 'checkmate') && PZ.load().byId.get(q.id).mv[1] === q.win.u && q.steps === 1; }; return !(a.rating < b.rating && b.rating < c.rating && a.mateIn === 1 && right(a) && right(b) && !c.win && !c.no && !c.hook && c.id === ids.get(x.num)); });
    ok('3 levels: each harder, the first two with their true answer, the third a new numbered one without', !bad3.length && new Set(lv.map((x) => x.levels[0].id)).size > 12 && !(await api('admin_reel_puzzle', { levels: true }, bob)).ok, bad3[0]);
    const abc = (await api('admin_reel_puzzle', { make: true, level: 'abc' }, ann)); ok('an A, B or C reel never comes with its answer', abc.puzzle.abc.length === 3 && !abc.puzzle.win && !abc.puzzle.no && !JSON.stringify(abc.puzzle).includes('close'), abc.puzzle); await store.set('reelpz', { ...keep, v: (await store.get('reelpz')).v + 1 }); await sleep(20); await api('admin_reel_puzzle', {}, ann); }
  const pub = await api('reel_puzzle');
  ok('the link opens the newest, without the answer', pub.n === 13 && !/"mv"|"key"|"line"/.test(JSON.stringify(pub)) && !JSON.stringify(pub).includes(row(13).mv[1]), pub);
  await api('admin_reel_puzzle', { pin: 1 }, ann);
  const pinned = await api('reel_puzzle');
  ok('or the one the admin chose, without giving away the later ones', pinned.n === 1 && !pinned.others.length && (await api('reel_puzzle', { n: 2 })).n === 2, pinned);
  await api('admin_reel_puzzle', { pin: 0 }, ann);
  const N = made.find((x) => x.puzzle.steps > 1).n, mv = row(N).mv, M = made.find((x) => x.n !== N && x.n !== 13).n;

  const br = await chromium.launch(), open = async (who) => { const c = await br.newContext({ viewport: { width: 1280, height: 860 } }), q = await c.newPage(); q.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await q.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort()); await c.addInitScript((w) => { localStorage.setItem('chess:help', '0'); localStorage.setItem('chess:whatsnew', 'x'); if (w) localStorage.setItem('chess:user', JSON.stringify(w)); }, who || null); return q; };
  const p = await open(), asks = []; p.on('request', (r) => { if (/reel_puzzle$|\/(daily|boardkit|puzzles|reelpuzzle|gate|main)\.js$/.test(r.url())) asks.push(r.url().split(/[/=]/).pop()); });
  const ready = (q) => q.waitForFunction(() => window.Puzzles && Puzzles.P && !Puzzles.P.busy, null, { timeout: 15000 });
  const tap = async (q, u) => { await q.click(`#pzBoard [data-sq="${sq(u)}"]`); await q.click(`#pzBoard [data-sq="${sq(u.slice(2))}"]`); if (u[4]) await q.click(`[data-promo="${u[4].toUpperCase()}"]`).catch(() => {}); };
  const side = (q) => q.textContent('#pzPlay').then((t) => t.replace(/\s+/g, ' '));
  const solve = async (q, m) => { for (let i = 1; i < m.length; i += 2) { await ready(q); await tap(q, m[i]); if (i + 2 < m.length) await q.waitForFunction((s) => Puzzles.P.step > s || Puzzles.P.done, i, { timeout: 8000 }); } };
  await p.goto(`${BASE}/p${N}`, { waitUntil: 'domcontentloaded' }); await ready(p);
  ok('a visitor with no account gets the site\'s own puzzle page, menu and all', await p.isVisible('.side .nav') && await p.isVisible('#pzBoard') && await p.isVisible('#vbox') && !(await p.isVisible('.side .userbox')) && new RegExp(`Puzzle #${N}(?!\\d)`).test(await side(p)), await side(p));
  await shot(p, 'rp1');
  ok('the puzzle and its scripts are asked for with the page, once each', asks.indexOf('reel_puzzle') >= 0 && asks.length === 7 && new Set(asks).size === 7, asks);
  { const x = await open(); let go; const held = new Promise((r) => { go = r; }); await x.route(/\/main\.(js|css)$/, async (r) => { await held; r.continue(); }); x.goto(`${BASE}/p${N}`).catch(() => {});
    await x.waitForFunction(() => { const b = document.querySelector('#boot svg'); return b && getComputedStyle(b).opacity === '1'; }, null, { timeout: 8000 }); const early = await x.evaluate(() => typeof show === 'undefined' && ![...document.styleSheets].some((c) => /main\.css/.test(c.href)));   // its fade-in only runs once the page is being drawn
    await shot(x, 'boot'); go(); await ready(x);
    ok('the mascots are drawn while the styles and code are still on their way, then gone', early && !(await x.$('#boot')), early); await x.close(); }
  { const x = await open(); let k = 0; await x.route(/r=reel_puzzle$/, (r) => (k++ ? r.continue() : r.abort())); await x.goto(`${BASE}/p${N}`, { waitUntil: 'domcontentloaded' }); await ready(x); ok('if the early request fails it is asked for again', k === 2, k); await x.close(); }
const tabs = await p.$$eval('.side .nav button', (b) => b.filter((x) => x.offsetParent && !/^nav(Puzzles|Learn)$/.test(x.id)).map((x) => x.id)), said = [];
  for (const t of tabs) { await p.click('#' + t); await p.waitForFunction((id) => window.Gate && Gate.id === id, t); said.push(await p.textContent('#gateH')); await shot(p, 'gate-' + t); }
  ok('every other tab opens to its outline, saying it needs a server', tabs.length >= 10 && said.every((x) => /needs? a server$/.test(x)) && new Set(said).size === tabs.length && await p.isVisible('.gsk') && !(await p.isVisible('#puzzles')), said);
  await p.click('[data-gate="back"]'); ok('and back to the puzzle as it was', await p.isVisible('#pzBoard') && !(await p.$('.gon')));
  const wrong = await p.evaluate((good) => { const m = Chess.legalMoves(Puzzles.P.st).find((x) => Chess.sqName(x.from) + Chess.sqName(x.to) !== good.slice(0, 4) && !x.promo && Chess.status(Chess.apply(Puzzles.P.st, x)).reason !== 'checkmate'); return Chess.sqName(m.from) + Chess.sqName(m.to); }, mv[1]);
  await tap(p, wrong); await p.waitForSelector('#pzPrompt .bad'); await ready(p); ok('a wrong move goes back, try again', !(await p.evaluate(() => Puzzles.P.done)), await side(p));
  await p.click('[data-pzhint]'); await p.waitForSelector('#pzBoard .pzhintsq'); ok('the hint shows the piece', await p.getAttribute('#pzBoard .pzhintsq', 'data-sq') === String(sq(mv[1])));
  await solve(p, mv); await p.waitForSelector('#rpPlay');
  ok('solved: the count and the site\'s own review, and nothing is asked', /1 solved/.test(await side(p)) && !(await p.$('#rpJoin')) && !(await p.isVisible('#rpForm')) && (await p.textContent('#pzReview')).length > 40 && !(await p.$('#pzEngine')), await side(p));
  await sleep(1200); await shot(p, 'rp2'); await p.screenshot({ path: (process.env.SHOTS || '/tmp') + '/rp2-full.png', fullPage: true });
  await p.click('[data-pznext]'); await p.waitForFunction((n) => Puzzles.P && Puzzles.P.meta.reel.n !== n, N); await ready(p);
  ok('"Next puzzle" opens another reel\'s puzzle', /\/p\d+$/.test(p.url()) && !p.url().endsWith('/p' + N), p.url());
  await p.goto(BASE + '/p1', { waitUntil: 'domcontentloaded' }); await ready(p); await tap(p, 'h5f7'); await p.waitForSelector('#rpPlay');
  ok('a link from the first reels still works', /Qxf7#/.test(await side(p)), await side(p));
  await p.click('#rpPlay'); await p.click('#rpForm button'); await sleep(500); ok('a name is needed', /Pick a name/.test(await p.textContent('#rpErr')));
  await p.fill('#rpName', 'Zed'); await p.click('#rpForm button'); await p.waitForSelector('#gLinkTxt', { timeout: 8000 });
  ok('one name later they have a board and a link to send', await p.isVisible('#board') && /\?play=/.test(await p.textContent('#gLinkTxt')));
  await shot(p, 'rp3'); await sleep(300);
  const L = (await api('admin_reel_puzzle', {}, ann)).list, a = L.find((x) => x.n === N), b = L.find((x) => x.n === 1);
  ok('the admin sees opened, tried, solved and games started', a.t === 1 && a.s === 1 && a.r === 0 && b.t === 1 && b.r === 1 && b.p === 1, { a, b });
  await p.goto(`${BASE}/p${M}`, { waitUntil: 'domcontentloaded' }); await solve(p, row(M).mv); await p.waitForSelector('.rpgo'); ok('a guest with a game open is sent back to it', /Back to your game/.test(await side(p)));
  await p.goto(`${BASE}/p999`, { waitUntil: 'domcontentloaded' }); await ready(p); ok('a number with no reel opens its own puzzle', /Puzzle #999(?!\d)/.test(await side(p)) && !/not here any more/.test(await side(p)) && p.url().endsWith('/p999'), await side(p));
  await p.click('#navTour'); await p.fill('#gateCode', 'abc123'); await p.click('#gateForm button'); ok('a server code goes into the sign-up form', await p.isVisible('#srvIn') && await p.inputValue('#srvIn') === 'ABC123');
  await p.goto(`${BASE}/p${N}`, { waitUntil: 'domcontentloaded' }); await ready(p); await p.click('#navRivals'); await p.click('[data-gate="server"]'); ok('asking for a server opens that form', await p.isVisible('#reqSrv') && /Request a server/.test(await p.textContent('#reqTitle')));
  await p.goto(`${BASE}/p${N}`, { waitUntil: 'domcontentloaded' }); await ready(p);
  await p.click('#vbox [data-vjoin="up"]'); ok('someone with a guest game gets the full sign-up form', await p.isVisible('#nameIn') && !(await p.isVisible('.side')));
  { const x = await open(); await x.goto(`${BASE}/p${N}`, { waitUntil: 'domcontentloaded' }); await ready(x); await x.click('#vbox [data-vjoin="up"]'); await shot(x, 'so6');
    ok('"Sign up" beside a puzzle asks for a name only', await x.isVisible('#rjName') && !(await x.isVisible('#nameIn'))); await x.click('#rpCode'); ok('a server code still has its form', await x.isVisible('#srvIn')); await x.close(); }

  // a tip reel's lesson, with no account
  const l = await open(); await l.goto(BASE + '/learn-fork', { waitUntil: 'domcontentloaded' }); await l.waitForSelector('#lboard .sq');
  ok('a tip reel opens its lesson for a visitor, menu and all', /The knight fork/.test(await l.textContent('#ltitle')) && await l.isVisible('.side .nav') && await l.isVisible('#vbox')); await shot(l, 'ln1');
  for (const u of ['d5c7', 'c7a8']) { await l.waitForFunction(() => LS && !LS.busy); await l.click(`#lboard [data-sq="${sq(u)}"]`); await l.click(`#lboard [data-sq="${sq(u.slice(2))}"]`); }
  await l.waitForSelector('.lmgo'); ok('they can finish it, then a friend or a puzzle', /Lesson complete/.test(await l.textContent('#lmsgs'))); await shot(l, 'ln2');
  await l.click('#navLearn'); ok('the lesson list is open to them', await l.isVisible('#lessonList .lrow')); await l.click('#navTour'); await l.waitForSelector('#gateH'); await l.click('[data-gate="back"]'); ok('and back from a tab that needs a server', await l.isVisible('#lessonList .lrow'));
  await l.click('#navPuzzles'); await ready(l); ok('puzzles open from there', await l.isVisible('#pzBoard') && /\/p\d+$/.test(l.url()));

  // someone with an account: the same page inside their own site
  const q = await open(bob); await q.goto(`${BASE}/p${N}`, { waitUntil: 'domcontentloaded' }); await ready(q);
  ok('a member gets it with their own menu', await q.isVisible('.side .userbox') && !(await q.$('#vbox')) && new RegExp(`Puzzle #${N}(?!\\d)`).test(await side(q)));
  await q.click('[data-pzsol]'); await q.waitForSelector('#rpShare', { timeout: 20000 });
  ok('giving up shows the solution, then today\'s puzzle for the streak', /Solve today's puzzle/.test(await side(q)) && !(await q.$('#rpForm')), await side(q)); await shot(q, 'rp4');
  await q.click("[data-pznext]"); await q.waitForFunction(() => Puzzles.P && !Puzzles.P.meta.reel, null, { timeout: 15000 });
  ok('"Next puzzle" goes on with the site\'s puzzles', !/\/p\d/.test(q.url()), q.url());
  await ready(q); await q.click('[data-pzback]').catch(() => {}); await q.waitForSelector('#pzHome:not(.hidden) *', { timeout: 10000 }); ok('and back to the puzzles page', await q.waitForSelector('#pzDaily:not(.hidden)', { timeout: 8000 }).then(() => true, () => false));
  await q.goto(BASE + '/learn-pin', { waitUntil: 'domcontentloaded' }); await q.waitForSelector('#lboard .sq'); ok('a member gets the lesson in their own site', /The pin/.test(await q.textContent('#ltitle')) && await q.isVisible('.side .userbox'));
  // easy, hard and A, B or C puzzles
  const lvl = async (level) => (await api('admin_reel_puzzle', { make: true, level }, ann)), mix = []; for (let i = 0; i < 12; i++) mix.push(await lvl('mix'));
  ok('the mix takes turns between easy, A, B or C, and hard', mix.map((x) => x.puzzle.lv).join() === 'easy,abc,hard,easy,abc,hard,easy,abc,hard,easy,abc,hard', mix.map((x) => x.puzzle.lv));
  ok('easy is a mate in 1, hard is rated 1500 or more', mix.every((x) => (x.puzzle.lv !== 'easy' || x.puzzle.mateIn === 1) && (x.puzzle.lv !== 'hard' || x.puzzle.rating >= 1500)) && (await lvl('hard')).puzzle.rating >= 1500);
  const abc = [...mix.filter((x) => x.puzzle.abc), await lvl('abc'), await lvl('abc'), await lvl('abc'), await lvl('abc')], bad = [];
  for (const x of abc) {
    const r = PZ.load().byId.get((await store.get('reelpz')).list.find((y) => y.n === x.n).id), st = PZ.stateAfter(r, 1), a = await api('reel_puzzle_show', { n: x.n }), o = x.puzzle.abc, wrong = o.filter((_, i) => 'ABC'[i] !== a.pick);
    if (o.length !== 3 || new Set(o.map((m) => m.u.slice(2, 4))).size !== 3 || o['ABC'.indexOf(a.pick)].u !== r.mv[1] || o.some((m) => /[+#]/.test(m.san) || !Chess.findUci(st, m.u)) || wrong.some((m) => PZ.checkMove(r, 1, m.u).ok)) bad.push({ o, a: a.pick, mv: r.mv });
  }
  ok('A, B or C: three legal moves, one right, nothing that gives it away, and the answer has its letter', abc.length === 8 && !bad.length, bad);
  ok('a visitor does not get the letters with the puzzle', !/abc|pick/.test(JSON.stringify(await api('reel_puzzle', { n: abc[0].n }))));
  // the admin copies a puzzle's answer, to post as a comment
  const ad = await open(ann); await ad.goto(BASE + '/?admin=1', { waitUntil: 'domcontentloaded' }); await ad.waitForSelector('#onlinelist'); await ad.evaluate(() => { navigator.clipboard.writeText = async (t) => { window.copied = t; }; enterAdmin('videos'); });
  await api('admin_reel_puzzle', { pin: 0 }, ann); const top = abc[7].n; await ad.waitForSelector(`[data-rpzans="${top}"]`, { state: 'attached', timeout: 15000 }); await ad.evaluate(() => document.querySelector('[data-rpzans]').click()); await ad.waitForFunction(() => window.copied);
  const f = (await api('reel_puzzle_show', { n: top })), said1 = await ad.evaluate(() => window.copied);
  ok('the admin can copy the answer, without the opponent\'s first move', said1 === `answer to puzzle #${top}: ${f.pick}, ${f.facts.line.slice(1).map((m) => m.san).join(' ')}`, said1);
  { // on a phone the name box has to be on the screen, not below it
    const c = await br.newContext({ viewport: { width: 412, height: 700 }, isMobile: true, hasTouch: true }), h = await c.newPage(), at = () => h.evaluate(() => { const r = document.querySelector('#rpJoin').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, screen: innerHeight }; });
    await h.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort()); await h.goto(`${BASE}/p${N}`); await h.evaluate(() => localStorage.setItem('chess:reelwon', '[900,901]')); await solve(h, mv); await h.waitForSelector('#rpJoin'); await sleep(1500); const b = await at(); await shot(h, 'phone');
    ok('on a phone the name box is on the screen after the third puzzle', b.top >= 0 && b.bottom <= b.screen, b);
    ok('and that is what the Visitors page counts', await h.evaluate(() => VISIT.did.pzask === 1 || !!VISIT.at)); await h.click('#rpUp [data-pznext]'); await h.waitForFunction((n) => Puzzles.P && Puzzles.P.meta.reel.n !== n, N); ok('it can be skipped', true); await c.close(); }
  // a visitor solves three, gives only a name, and is asked for an email the next day
  const v = await open(), three = made.filter((x) => x.n !== N).slice(0, 3).map((x) => x.n), asked = [];
  for (const n of three) { await v.goto(`${BASE}/p${n}`, { waitUntil: 'domcontentloaded' }); await solve(v, row(n).mv); await v.waitForSelector('#rpShare'); asked.push(!!(await v.$('#rpJoin'))); }
  ok('a name is asked for after the third puzzle, not before', asked.join() === 'false,false,true' && /You've solved 3 puzzles/.test(await side(v)), asked); await sleep(500); await shot(v, 'so1');
  await v.fill('#rjName', 'bobzz'); await v.click('#rpJoin button'); await v.waitForFunction(() => document.querySelector('#rjErr').textContent); ok('a taken name is refused', /taken/.test(await v.textContent('#rjErr')));
  await v.fill('#rjName', 'Newbie'); await v.click('#rpJoin button'); await v.waitForSelector('#rpNew'); await sleep(500); await shot(v, 'so2');
  ok('they are in, and told they can lose their progress', /You're in, Newbie.*You can lose your progress/.test(await side(v)) && !(await v.$('[data-pznext]')) && await v.isVisible('.side .userbox'), await side(v));
  await v.click('[data-solink]'); await v.waitForSelector('[data-socl]'); await sleep(400); await shot(v, 'so5');
  const jc = ((await v.textContent('#rnSrv')).match(/join=([A-Z0-9]{6})/) || [])[1], pal = await api('signup', { email: 'pal@x.io', password: 'password1', username: 'Pal', server: jc });
  ok('one tap gives them a server link with no email, and a friend lands there', !!jc && pal.srv === await v.evaluate(() => user.srv), [jc, pal]);
  await v.click('#rpNew [data-dly]'); await v.waitForFunction(() => Puzzles.P && !Puzzles.P.meta.reel && !Puzzles.P.busy, null, { timeout: 15000 }); ok('today\'s puzzle opens', true);
  await v.goto(BASE, { waitUntil: 'domcontentloaded' }); await v.waitForSelector('#dailycard:not(.hidden)'); await sleep(600); ok('no email question on the first day', !(await v.$('#soloBox form')));
  let said2 = ''; v.once('dialog', (d) => { said2 = d.message(); d.dismiss(); }); await v.evaluate(() => document.querySelector('#signout').click()); ok('signing out warns first, and can be stopped', /never get back in/.test(said2) && !!(await v.evaluate(() => localStorage.getItem('chess:user'))), said2);
  const later = (d) => v.evaluate((x) => { const s = JSON.parse(localStorage.getItem('chess:solo')); s.ask -= x * 864e5; localStorage.setItem('chess:solo', JSON.stringify(s)); }, d);
  await later(1); await v.reload({ waitUntil: 'domcontentloaded' }); await v.waitForSelector('#soloBox form'); ok('the next day the home page asks for an email and says why', /You can lose your progress/.test(await v.textContent('#soloBox'))); await sleep(600); await shot(v, 'so3');
  await v.click('[data-soskip]'); await later(1); await v.reload({ waitUntil: 'domcontentloaded' }); await v.waitForSelector('#dailycard:not(.hidden)'); await sleep(600); ok('"Not now" keeps it away the day after', !(await v.$('#soloBox form')));
  await later(1); await v.goto(`${BASE}/p${N}`, { waitUntil: 'domcontentloaded' }); await solve(v, mv); await v.waitForSelector('#soloPz form'); ok('two days on it asks again, on a reel puzzle too', true);
  await v.fill('#soEm', 'newbie@x.io'); await v.fill('#soPw', 'password1'); await v.click('#soloPz form button'); await v.waitForSelector('[data-sook]'); await sleep(500); await shot(v, 'so4');
  const li = await api('login', { email: 'newbie@x.io', password: 'password1' }); ok('with an email they get a recovery code and can log in anywhere', /recovery code: \S{8,}/.test(await v.textContent('#soloPz')) && li.name === 'Newbie' && !(await v.evaluate(() => localStorage.getItem('chess:solo'))), li);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('  ✗', e.stack); process.exit(1); });
