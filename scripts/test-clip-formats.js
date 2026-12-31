// Clip formats (public/clips.js): highlight, cold open, puzzle, game chat and SHUT UP. Each is made as a real video of
// 30 seconds or less. FMT=chat makes only that one; FMT_OUT=dir saves the videos.
// Run: node scripts/test-clip-formats.js          (needs Playwright)
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
process.env.PORT = process.env.TEST_PORT || String(4150 + Math.floor(Math.random() * 9));
process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
process.env.DAMAGE_MOVE_MS = '2000'; process.env.DAMAGE_BUDGET_MS = '60000'; delete process.env.ANTHROPIC_API_KEY;
const PORT = process.env.PORT, OUT = process.env.FMT_OUT || '', ONLY = process.env.FMT ? process.env.FMT.split(',') : null;
// a fake AI (set before the server starts: loading the chess engine puts back the fetch it found)
const real = global.fetch; let asked = '';
global.fetch = async (u, o) => (/api\.anthropic\.com/.test(String(u)) ? (asked = JSON.parse(o.body).messages[0].content, { ok: true, json: async () => ({ content: [{ text: JSON.stringify({ chat: [['them', 'easy win today'], ['me', 'look again'], ['them', 'oh.'], ['me', 'yep']], hook: 'he spoke too soon', cta: 'annoy your friends here', post: 'should have stayed quiet' }) }] }) }) : real(u, o));
const origLog = console.log; console.log = () => {};
require('../server.js');
console.log = origLog;
const app = require('../lib/app');
const fx = require('./fixtures/damage-games.json');
let failed = 0, passed = 0;
const ok = (name, cond, got) => { if (cond) { passed++; console.log('  ✓', name); } else { failed++; console.log('  ✗', name, '\n      got:', JSON.stringify(got)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const sq = (q) => 'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8;
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const P = {}; for (const n of ['ann', 'bob']) P[n] = await su(n);
  await api('admin_claim', { key: 'k' }, P.ann);
  const g = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, P.ann); await api('join', { code: g.code }, P.bob);
  for (const [i, u] of fx[0].ucis.entries()) await api('move', { code: g.code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, i % 2 ? P.bob : P.ann);
  const g2 = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, P.ann); await api('join', { code: g2.code }, P.bob);
  for (const [i, u] of fx[1].ucis.entries()) await api('move', { code: g2.code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, i % 2 ? P.bob : P.ann);
  await sleep(50); await app.damageIdle();
  const feed = await api('damage_feed', {}, P.ann);
  ok('the game has a Damage Report card', !!feed.headline, feed);

  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true }), p = await ctx.newPage();
  await p.route(/fonts\.g|jsdelivr/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, P.ann);
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://localhost:${PORT}/?admin=1`); await p.waitForSelector('#onlinelist');
  await p.evaluate(() => (typeof enterAdmin === 'function' ? enterAdmin('videos') : null));
  await p.waitForFunction(() => document.querySelector('#clipPick option[value="0"]'), null, { timeout: 15000 });
  await p.evaluate(() => loadScript('clips.js'));
  const can = await p.evaluate(async (rows) => { self.T = []; for (const r of rows) { const game = (await api('game_get', { id: r.id })).game, card = Clips.alias(r); T.push({ card, game, can: Clips.formats(card, game) }); } return T.map((x) => ({ can: x.can, plies: x.game.hist.length, low: x.card.low && x.card.low.ply })); }, [feed.headline, ...(feed.strip || [])].filter(Boolean));
  ok('the games can be made as chat and SHUT UP clips, and at least one as a cold open', can.every((x) => x.can.includes('chat') && x.can.includes('shutup')) && can.some((x) => x.can.includes('cold')), can);
  const pz = await p.evaluate(() => {
    const game = (ms, reason) => { let st = Chess.initial(); const hist = ms.map((u) => { const from = 'abcdefgh'.indexOf(u[0]) + (8 - +u[1]) * 8, to = 'abcdefgh'.indexOf(u[2]) + (8 - +u[3]) * 8, m = Chess.legalMoves(st).find((x) => x.from === from && x.to === to); st = Chess.apply(st, m); return { from, to }; }); return { hist, reason, result: 'w', players: { w: { name: 'x' }, b: { name: 'y' } } }; };
    self.MATE = game(['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'], 'checkmate');
    const hang = game(['e2e4', 'd7d5', 'e4d5', 'd8d5', 'b1c3', 'd5e5', 'g1e2', 'e5c3', 'b2c3', 'b8c6'], 'resignation'), guarded = game(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5c6', 'd7c6'], 'resignation');
    const card = (low) => ({ id: 'x', w: 'James', b: 'Emma', result: 'w', low });
    return { mate: Clips.formats(card(null), MATE), hang: Clips.formats(card({ ply: 8, label: 'blunder' }), hang), guarded: Clips.formats(card({ ply: 6, label: 'blunder' }), guarded) };
  });
  ok('a puzzle only where the answer holds up: a mate or a free piece, not one that can be taken back', pz.mate.includes('puzzle') && pz.hang.includes('puzzle') && !pz.guarded.includes('puzzle'), pz);
  await p.selectOption('#clipFmt', 'shutup');
  ok('the chat box shows for the social formats', await p.isVisible('#clipChat'));
  await p.selectOption('#clipFmt', 'mix');
  ok('mixed hides it, and never picks a social format', !(await p.isVisible('#clipChat')) && await p.evaluate(() => { for (let i = 0; i < 200; i++) if (/chat|shutup/.test(clipFormat(T[0].card, T[0].game))) return false; return true; }));

  // the chat written by the AI (a fake one here), through the clip maker itself; with no key it says the chat is ready-made
  ok('no AI key: the clip maker gets a reason', (await api('admin_clip_social', { fmt: 'chat', card: feed.headline }, P.ann)).why === 'nokey');
  if (!ONLY || ONLY.includes('ai')) {
    process.env.ANTHROPIC_API_KEY = 'test';
    await p.selectOption('#clipFmt', 'chat'); await p.click('#clipMake'); await p.waitForFunction(() => /^Done/.test(document.querySelector('#clipMsg').textContent), null, { timeout: 90000 });
    const m = await p.textContent('#clipMsg'), cap = await p.inputValue('#clipCap');
    ok('the clip maker uses the AI chat and says so', /Game chat, chat by the AI/.test(m) && /should have stayed quiet/.test(cap) && /(me|them): \S+/.test(asked) && !/\b(ann|bob)\b/i.test(asked), { m, cap: cap.slice(0, 80), asked: asked.slice(0, 200) });
    if (OUT) fs.writeFileSync(path.join(OUT, 'ai.mp4'), Buffer.from(await p.evaluate(async () => { const b = await (await fetch(document.querySelector('#clipDl').href)).blob(); return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(b); }); }), 'base64'));
    delete process.env.ANTHROPIC_API_KEY;
  }

  // the real record from the site, and the clip maker saying so when a game can't be the chosen format
  const live = await p.evaluate(async () => { const out = []; for (const x of T) { const rv = await api('rivalry_public', { a: x.game.players.w.name, b: x.game.players.b.name }); out.push(Clips.recordOf(rv, x.game.id, x.game.result)); } return out; });
  ok('the site\'s own rivalry data gives each game its place in the story', live.every((r) => r && r.after.me === r.before.me + 1) && live.map((r) => r.n).sort().join() === '1,2', live);
  if (!ONLY || ONLY.includes('parts')) {
    await p.selectOption('#clipFmt', 'rate'); await p.click('#clipMake'); await p.waitForFunction(() => /^Done|not/.test(document.querySelector('#clipMsg').textContent), null, { timeout: 100000 });
    const two = await p.evaluate(async () => ({ m: $('#clipMsg').textContent, cap1: $('#clipCap').value.split('\n')[0], n1: $('#clipDl').download, list: [...document.querySelectorAll('#clipList .clipItem')].map((x) => ({ n: x.querySelector('a').download, cap: x.querySelector('textarea').value.split('\n')[0] })) }));
    ok('guess the rating makes two videos: part 1 asks, part 2 has the answer', /Guess the rating part 1/.test(two.m) && /answer in part 2/.test(two.cap1) && /part-1/.test(two.n1) && two.list.length === 1 && /part-2/.test(two.list[0].n) && /^part 2/.test(two.list[0].cap), two);
    if (OUT) for (const [n, sel] of [['part1', '#clipDl'], ['part2', '#clipList a']]) fs.writeFileSync(path.join(OUT, n + '.mp4'), Buffer.from(await p.evaluate(async (q) => { const b = await (await fetch(document.querySelector(q).href)).blob(); return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(b); }); }, sel), 'base64'));
  }
  if (!ONLY || ONLY.includes('pack')) {                                        // the video itself is stood in for unless REAL=1: ten real ones are slow
    if (!process.env.REAL) await p.evaluate(() => { window.realMake = Clips.make; Clips.make = async (o) => ({ blob: new Blob(['x']), ext: 'mp4', sound: 'aac', heard: 'yes', seconds: 10, format: o.format, num: o.num, offer: o.card.offer }); });
    await p.evaluate(() => { window.realWrite = navigator.clipboard.writeText; navigator.clipboard.writeText = async (t) => { window.copied = t; }; });
    await p.click('#clipPz'); await p.waitForFunction(() => /^Made/.test(document.querySelector('#clipMsg').textContent), null, { timeout: 280000 });
    const pk = await p.evaluate(async () => { const all = [...document.querySelectorAll('#clipList .clipItem')], rows = all.map((x) => ({ n: +x.querySelector('[data-clipans]').dataset.clipans, dl: x.querySelector('a').download, cap: x.querySelector('textarea').value })), b = all[0].querySelector('[data-clipans]'); b.click(); for (let i = 0; i < 100 && !window.copied; i++) await new Promise((ok) => setTimeout(ok, 50)); return { m: $('#clipMsg').textContent, rows, copied: window.copied }; });
    ok('one press makes 10 different puzzle reels, each with its own caption', /^Made 10 of 10/.test(pk.m) && new Set(pk.rows.map((x) => x.n)).size === 10 && pk.rows.every((x) => x.dl === `chess-puzzle-${x.n}.mp4` && x.cap.startsWith(`puzzle #${x.n}. `) && /follow for a new puzzle/.test(x.cap) && x.cap.includes(`/p${x.n}\n`)), pk);
    const offers = (c) => /\n\nwant a free private server to play your friends\? .*\n\n#chess /.test(c), again = async (on) => { await p.evaluate((v) => { const c = $('#capOffer'); if (c.checked !== v) c.click(); }, on); await p.waitForFunction((v) => (v ? /posts offer a free server/ : /no longer offer/).test($('#clipMsg').textContent), on); return p.evaluate(async () => { const o = await clipOne(null, () => {}); return { cap: o.cap, offer: o.offer }; }); };
    ok('every caption offers a free server', pk.rows.every((x) => offers(x.cap)), pk.rows[0].cap);
    const off = await again(false), saved = await p.evaluate(async () => (await api('admin_reel_puzzle')).offer), on = await again(true); ok('the switch takes the offer out of the caption and the video, and puts it back', !offers(off.cap) && saved === false && offers(on.cap) && (process.env.REAL || (off.offer === false && on.offer === true)), { off, saved, on });
    ok('easy, hard and A, B or C take turns, and the caption fits', ['mate in 1. comment your move', ' comment A, B or C ', 'can you solve it?'].every((w, i) => pk.rows.filter((x) => x.cap.includes(w)).length >= 3), pk.rows.map((x) => x.cap.split('\n')[0]));
    { const s = await p.evaluate(async () => { const k = $('#clipPzKind'), was = k.value; k.value = 'story'; const out = []; for (let i = 0; i < 4; i++) { const o = await clipOne(null, () => {}); out.push({ cap: o.cap, hook: o.card.puzzle.hook, win: !!o.card.puzzle.win }); } k.value = was; return out; }); ok('hook and payoff is its own choice, and its caption starts with the hook', s.every((x) => x.win && x.hook && /^puzzle #\d+\. (white|black) to move\. /.test(x.cap) && x.cap.includes(x.hook) && / (did you see it in time\?|comment the next one) 👇\n/.test(x.cap)), s); }
    const line = await p.evaluate(async (n) => (await api('reel_puzzle_show', { n })).facts.line.slice(1).map((m) => m.san).join(' '), pk.rows[0].n);
    ok('and its answer to copy, which is not in the caption', pk.copied === `answer to puzzle #${pk.rows[0].n}: ${line}` && pk.rows.every((x) => !/answer/.test(x.cap)), { c: pk.copied, line });
    if (OUT) await (await p.$('#clipPanel')).screenshot({ path: path.join(OUT, 'pack.png') });
    await p.evaluate(() => { if (window.realMake) Clips.make = window.realMake; navigator.clipboard.writeText = window.realWrite; document.querySelector('#clipList').innerHTML = ''; });
  }
  if (!ONLY || ONLY.includes('ui')) {
    await p.selectOption('#clipFmt', 'rival'); await p.click('#clipMake'); await p.waitForFunction(() => /^Done/.test(document.querySelector('#clipMsg').textContent), null, { timeout: 90000 });
    const m = await p.textContent('#clipMsg');
    ok('too few games for a rivalry story: another format, and it says why', /can't be a Rivalry story clip \(needs two players with 3 or more games\)/.test(m) && !/^Done: Rivalry/.test(m), m);
    await p.fill('#clipN', '1'); await p.click('#clipBatch'); await p.waitForFunction(() => /^Made|^No new/.test(document.querySelector('#clipMsg').textContent), null, { timeout: 60000 });
    ok('a batch of one format skips the games that do not fit', /Made 0 of 1 clip \(no more new games fit this format/.test(await p.textContent('#clipMsg')), await p.textContent('#clipMsg'));
  }

  // the pair's record, as it stood at one game: rows newest first, White's side
  const rec = await p.evaluate(() => {
    const rv = { rival: { w: 4, l: 3, d: 1 }, encounters: ['win', 'loss', 'win', 'loss', 'loss', 'loss', 'draw', 'win'].map((result, i) => ({ id: 'g' + i, result })) };
    rv.rival.w = 3; rv.rival.l = 4;
    T.forEach((x) => { x.card.record = Clips.recordOf(rv, 'g2', 'w'); x.can = Clips.formats(x.card, x.game); });
    return { r: Clips.recordOf(rv, 'g2', 'w'), none: Clips.recordOf(rv, 'nope', 'w'), can: T.map((x) => x.can), rated: T.map((x) => !!x.game.ratings) };
  });
  ok('the rivalry score is the one from that game, not today\'s', rec.r && rec.r.n === 6 && rec.r.before.me === 1 && rec.r.before.them === 3 && rec.r.after.me === 2 && rec.r.run.who === 'them' && rec.r.run.n === 3 && !rec.none, rec.r);
  ok('guess the rating, rivalry and clone can be made', ['rate', 'rival', 'clone'].every((f) => rec.can.some((c) => c.includes(f))), rec);
  await p.selectOption('#clipFmt', 'mix');
  const mix = await p.evaluate(() => { const x = T.find((y) => y.can.includes('cold')), n = {}; for (let i = 0; i < 1000; i++) { const f = clipFormat(x.card, x.game); n[f] = (n[f] || 0) + 1; } return n; });
  ok('mixed makes mostly cold opens and teacher clips, and crowns', mix.cold > 170 && mix.pause > 120 && mix.crown > 60 && mix.rate > 30 && mix.rival > 40 && mix.watch > 40 && mix.clone > 5, mix);

  await p.evaluate((n) => { self.TIPN = n; }, +process.env.TIP || 1);
  for (const f of ONLY ? ONLY.filter((x) => !/^(ai|ui|parts|pack)$/.test(x)) : ['full', 'cold', 'puzzle', 'chat', 'shutup', 'watch', 'pause', 'rate', 'rival', 'clone', 'crown', 'cliff', 'tip', 'vs:1', 'vs:2', 'vs:3', 'levels', 'feat', 'elo', 'send', 'blink', 'ask', 'pause:mate', 'pause:again', 'pause:plays']) {
    const o = await p.evaluate(async (f0) => {
      const [f, scene] = f0.split(':');
      try {
        if (f === 'vs') {                                               // us against the big chess app: the three stories
          await loadScript('versus.js'); const p = scene === '3' ? await api('admin_reel_puzzle', { make: true }) : {}, o = await Versus.make({ n: +scene, num: p.n, puzzle: p.puzzle, url: location.origin, pieces: PIECE_HOME }), cap = Versus.caption(o, location.origin);
          const b64 = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(o.blob); });
          return { story: /chess\.?com|lichess/i.test(cap) ? 'names another site' : String(Versus.KINDS.indexOf(o.story) + 1), fmt: o.format, secs: o.seconds, size: o.blob.size, cap: cap.split('\n')[0], b64 };
        }
        if (/^(levels|feat|elo|send|blink|ask)$/.test(f)) {              // through the clip maker itself
          $('#clipFmt').value = f; const o = await clipOne(null, () => {}), b64 = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(o.blob); });
          return { fmt: o.format, secs: o.seconds, size: o.blob.size, sound: o.heard, cap: (o.num ? o.cap.includes('/p' + o.num) : /free/.test(o.cap)) && o.cap.split('\n')[0], b64 };
        }
        if (f === 'tip') { await loadScript('lessons.js'); await loadScript('tips.js'); }
        const x = f === 'tip' ? { card: { id: 'tip', w: 'White', b: 'Black', result: null, reason: '', tip: ChessTips.tip(COURSES, self.TIPN) }, game: { hist: [], players: {} } } : f === 'cliff' ? { card: { id: 'pz', w: 'White', b: 'Black', result: null, reason: '', puzzle: (await api('admin_reel_puzzle', { make: true })).puzzle }, game: { hist: [], players: {} } } : f === 'puzzle' ? { card: { id: 'pz', w: 'James', b: 'Emma', result: 'w', reason: 'checkmate', headline: 'James mated Emma', line: 'Emma lost in four moves.' }, game: MATE } : T.find((y) => y.can.includes(f) && (y.card.low || f === 'rival')) || T.find((y) => y.can.includes(f));
        const o = await Clips.make({ card: x.card, game: x.game, url: location.origin, pieces: PIECE_HOME, format: f, story: scene, num: 12, feature: 'Tournaments', chat: f === 'chat' ? 'them: ez game\nme: check the board\nthem: oh no' : '' });
        const b64 = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(o.blob); });
        return { story: o.story, fmt: o.format, secs: o.seconds, size: o.blob.size, cap: Clips.caption(x.card, location.origin, null, o).split('\n')[0], b64 };
      } catch (e) { return { err: e.message + ' ' + String(e.stack).slice(0, 300) }; }
    }, f);
    if (OUT && o.b64) fs.writeFileSync(path.join(OUT, f.replace(':', '-') + '.mp4'), Buffer.from(o.b64, 'base64'));
    delete o.b64;
    ok(`${f}: a real clip, 30 seconds or less${f === 'full' ? '' : ', with its own post text'}`, o.fmt === f.split(':')[0] && (!f.includes(':') || o.story === f.split(':')[1]) && o.size > 50e3 && o.secs >= (f === 'blink' ? 3 : 7) && o.secs <= 30 && o.cap, o);
    if (OUT) console.log('     ', JSON.stringify(o));
  }
  ok('no page errors', !errs.length, errs);
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('  ✗', e.stack); process.exit(1); });
