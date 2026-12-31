// Comments vs the computer: finding moves in comments, the vote, Instagram (a fake one), the admin panel and the "Day N" reels.
// Run: node scripts/test-crowd.js (needs Playwright; OUT=dir saves the videos)
const fs = require('fs'), { chromium } = require('playwright');
process.env.PORT = String(4800 + Math.floor(Math.random() * 90)); process.env.SUPABASE_URL = ''; process.env.SUPABASE_SERVICE_KEY = ''; process.env.ADMIN_KEY = 'k'; delete process.env.INSTAGRAM_TOKEN;
const PORT = process.env.PORT, BASE = `http://localhost:${PORT}`, real = global.fetch; let failed = 0, passed = 0, IG = null; const asked = [];
global.fetch = async (u, o) => { u = String(u); if (!u.startsWith('https://graph.facebook.com/')) return real(u, o); asked.push(u); const j = IG(new URL(u)); return { ok: !j.error, json: async () => j }; };
const log = console.log; console.log = () => {}; require('../server.js'); console.log = log;
const Chess = require('../public/chess.js'), { moveIn, tally, letterIn } = require('../lib/crowd.js');
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const api = async (route, body, who) => { const r = await real(`${BASE}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const play = (...u) => { let st = Chess.initial(); for (const x of u) st = Chess.apply(st, Chess.findUci(st, x)); return st; };
(async () => {
  const S0 = Chess.initial(), read = (st, l) => l.map(([t, want]) => { const m = moveIn(t, st), got = m ? Chess.notate(st, m) : null; return got === want ? null : [t, got]; }).filter(Boolean);
  let bad = read(S0, [['e4', 'e4'], ['E4!!', 'e4'], ['nf3', 'Nf3'], ['knight to f3', 'Nf3'], ['horse c3 trust me', 'Nc3'], ['e2 to e4', 'e4'], ['dont play e4 play d4', 'd4'], ['i saw this b4 on another app', null], ['@e4 hello', null], ['e4_guy', null], ['first', null], ['Nf6', null], ['2d', null], ['5 likes', null], ['', null]]);
  ok('moves are found however people write them, and nothing is made up', !bad.length, bad);
  const C = play('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6');
  bad = read(C, [['castle', 'O-O'], ['0-0', 'O-O'], ['o-o-o', null], ['bxf7', 'Bxf7+'], ['bishop takes f7', 'Bxf7+'], ['Ng5', 'Ng5'], ['b3', 'b3'], ['bb5', 'Bb5']]);
  ok('castling, and b for bishop or b-pawn', !bad.length, bad);
  const t = tally([{ text: 'e4', who: 'a', likes: 1 }, { text: 'd4', who: 'b', likes: 9 }, { text: 'd4', who: 'a', likes: 0 }, { text: 'e4', who: 'c' }, { text: 'lol', who: 'd' }], S0);
  ok('one vote each (the last one counts), most requested first', t.total === 3 && t.votes[0].san === 'd4' && t.votes[0].n === 2 && t.unclear === 1, t);

  bad = [['B', 1], ['bbb 🔥', 1], ['option a', 0], ['c!!', 2], ['B for sure', 1], ['i say C', 2], ['its A', 0], ['a good move here', -1], ['WHAT A GAME', -1], ['pick a move', -1], ['B or C', -1], ['not B', -1], ['lol', -1], ['c’mon', -1], ['Reply', -1]].filter(([x, w]) => letterIn(x) !== w).map(([x]) => [x, letterIn(x)]);
  ok('letters are found, and the word a is not a vote', !bad.length, bad);
  { const L = Chess.legalMoves(S0), pick = ['e4', 'd4', 'g4'].map((x) => moveIn(x, S0, L)), v = tally(['A', 'a', 'e4', 'b', 'C?', 'Nf3'].map((text) => ({ text })), S0, pick); ok('a letter and its move are the same vote', v.total === 6 && v.votes[0].san === 'e4' && v.votes[0].n === 3 && v.votes.length === 4, v); ok('no letters on the reel: a letter is not a vote', tally([{ text: 'A' }], S0).total === 0); }

  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const ann = await su('annzz'), bob = await su('bobzz'); await api('admin_claim', { key: 'k' }, ann);
  ok('admins only', (await api('admin_crowd', {}, bob)).status === 403);
  ok('no token: the page is told to paste', (await api('admin_crowd', {}, ann)).ig === false);

  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1400, height: 1000 } }), p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); p.setDefaultTimeout(12000); p.on('dialog', (d) => d.accept());
  await p.route(/fonts\.g|jsdelivr/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, ann);
  await p.goto(BASE + '/?admin=1'); await p.waitForSelector('#onlinelist'); await p.evaluate(() => enterAdmin('videos')); await p.waitForSelector('#crNew');
  const made = async (day) => { await p.waitForFunction((d) => new RegExp(`The Day ${d} reel is in the list`).test((document.querySelector('#crMsg') || {}).textContent || ''), day, { timeout: 60000 });
    const o = await p.evaluate(async () => { const a = document.querySelector('#clipList a[data-clipdl]'), v = document.querySelector('#clipList video'); if (!v.videoWidth) await new Promise((ok) => { v.onloadedmetadata = ok; v.load(); }); const b = await (await fetch(a.href)).blob(); return { w: v.videoWidth, h: v.videoHeight, secs: v.duration, name: a.download, size: b.size, cap: document.querySelector('#clipList textarea').value, b64: await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(b); }) }; });
    if (process.env.OUT) fs.writeFileSync(`${process.env.OUT}/day${day}.mp4`, Buffer.from(o.b64, 'base64')); delete o.b64; return o; };
  await p.click('#crNew'); let o = await made(1);
  ok('Day 1: a 9:16 reel asking for the first move', o.w === 1080 && o.h === 1920 && o.secs < 12 && /game 1, day 1\)/.test(o.cap) && /comment the first move/.test(o.cap), o);
  let d1 = await api('admin_crowd', {}, ann); ok('Day 1 has three moves to pick from, also in the caption', d1.abc.length === 3 && new Set(d1.abc.map((m) => m.to)).size === 3 && d1.abc.every((m, i) => o.cap.includes(`${'ABC'[i]}: ${m.san}`)) && /comment A, B or C/.test(o.cap), [d1.abc, o.cap]);
  await p.click('#crReel'); await p.waitForFunction(() => document.querySelectorAll('#clipList video').length === 2, null, { timeout: 60000 }); ok('made again, the letters stay the same', JSON.stringify((await api('admin_crowd', {}, ann)).abc) === JSON.stringify(d1.abc));
  { const c = await api('admin_crowd', { op: 'count', text: 'B\nb!\nlol' }, ann); ok('B counts for the move marked B', c.total === 2 && c.votes[0].san === d1.abc[1].san && c.votes[0].l === 'B', c); }
  await p.fill('#crText', ['sam_99', 'e4', '2d', '3 likes', 'Reply', 'E4!!', 'pawn to e4', 'nf3', 'knight f3', 'd4', 'c4', 'g4 for the memes', 'lol'].join('\n')); await p.click('#crCount'); await p.waitForSelector('#crPlay');
  ok('pasted comments are counted', /Play e4 and make the Day 2 reel/.test(await p.textContent('#crPlay')) && /8 votes/.test(await p.textContent('#crowdBox')), await p.textContent('#crowdBox'));
  if (process.env.OUT) await (await p.$('#crowdBox')).screenshot({ path: process.env.OUT + '/panel.png' });
  await p.click('#crPlay'); o = await made(2);
  let d = await api('admin_crowd', {}, ann);
  ok('the winner is played and the computer answers', d.hist.length === 2 && d.day === 2 && d.days[0].day === 2 && d.days[0].votes[0].san === 'e4' && d.days[0].votes.length === 4 && d.days[0].others === 1, d.days);
  ok('nobody\'s name or comment is kept', !/sam_99|memes/.test(JSON.stringify(d)));
  ok('Day 2: the vote reel', o.w === 1080 && o.h === 1920 && o.secs < 13 && /game 1, day 2\)/.test(o.cap), o);

  await p.click('#crNone'); o = await made(3); d = await api('admin_crowd', {}, ann);
  ok('Nobody commented: the computer picks for them and the reel says so', d.day === 3 && d.hist.length === 4 && !d.days[1].votes.length && /nobody picked a move/.test(o.cap) && /game 1, day 3\)/.test(o.cap), [d.days, o.cap]);
  await api('admin_crowd', { op: 'undo' }, ann);

  // Instagram
  process.env.INSTAGRAM_TOKEN = 'secret-token'; const pages = { '': [[['Nf3', 'u1'], ['nf3', 'u2'], ['d4', 'u3']], 'P2'], P2: [[['Nf3!', 'u4'], ['d4', 'u1'], ['nice', 'u5']], ''] };
  IG = (u) => /me\/assigned_instagram_accounts$/.test(u.pathname) ? { data: [{ id: '55' }] } : /\/55\/media$/.test(u.pathname) ? { data: [{ id: '9', caption: 'x (comments vs the computer: game 1, day 20)' }, { id: '7', caption: 'day 2 (comments vs the computer: game 1, day 2)', comments_count: 6 }] }
    : { data: pages[u.searchParams.get('after') || ''][0].map(([text, username], i) => ({ text, username, timestamp: new Date(1e12 + (u.searchParams.get('after') ? 1e6 : 0) + i).toISOString() })), paging: pages[u.searchParams.get('after') || ''][1] ? { next: 'x', cursors: { after: 'P2' } } : {} };
  let c = await api('admin_crowd', { op: 'count', ig: true }, ann);
  ok('Instagram: the right reel, every page, one vote a person', c.read === 6 && c.total === 4 && c.votes[0].n === 2 && asked.some((x) => /\/7\/comments/.test(x)) && asked.every((x) => /access_token=secret-token/.test(x)), c);
  ok('the token and the usernames never reach the page', !/token|u1|u2/.test(JSON.stringify(c)));
  IG = () => ({ data: [] }); c = await api('admin_crowd', { op: 'count', ig: true }, ann); ok('a token without an account is explained', c.status === 502 && /no Instagram account/.test(c.error), c);
  IG = () => ({ error: { message: 'Session has expired' } }); c = await api('admin_crowd', { op: 'count', ig: true }, ann);
  ok('an expired token is explained', c.status === 502 && /Session has expired\. Paste/.test(c.error), c);
  ok('an old tab can\'t play twice', (await api('admin_crowd', { op: 'play', at: 0, votes: [{ from: 52, to: 36, n: 3 }] }, ann)).status === 409);
  ok('a day can be taken back', (await api('admin_crowd', { op: 'undo' }, ann)).day === 1); ok('and its A, B and C come back', JSON.stringify((await api('admin_crowd', {}, ann)).abc) === JSON.stringify(d1.abc));

  // to the end: the comments give checkmate, so there is no answer
  const uci = (s) => ({ from: (8 - +s[1]) * 8 + 'abcdefgh'.indexOf(s[0]), to: (8 - +s[3]) * 8 + 'abcdefgh'.indexOf(s[2]) });
  let at = 0; for (const [w, b] of [['e2e4', 'e7e5'], ['d1h5', 'b8c6'], ['f1c4', 'g8f6'], ['h5f7']]) { d = await api('admin_crowd', { op: 'play', at, votes: [{ ...uci(w), n: 5 }, { ...uci('a2a3'), n: 1 }], reply: b ? uci(b) : null }, ann); at += 2; }
  ok('checkmate ends the game', d.over && d.over.result === 'w' && d.hist.length === 7, d.error || d.over);
  await p.evaluate(() => Crowd.load()); await p.waitForFunction(() => /the comments won/.test(document.querySelector('#crowdBox').textContent));
  await p.click('#crReel'); o = await made(5); ok('and the last reel says so', /it’s over/.test(o.cap), o);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('  ✗', e.stack); process.exit(1); });
