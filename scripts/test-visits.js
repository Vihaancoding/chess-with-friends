// The visitor log and the admin page's Visitors panel: who opened the site, when, and whether they have an account.
// Run: node scripts/test-visits.js (~15 s, needs Playwright)
process.env.PORT = String(4960 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const V = require('../lib/visits'), store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const api = async (route, body, who, ua = UA) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': ua, ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { ...(await r.json()), http: r.status }; };
const vid = (c) => c.repeat(16), MIN = 60e3;

(async () => {
  { // the rules
    const t = 1e12, a = V.apply([], { v: vid('a'), d: 'x' }, t), b = V.apply(a, { v: vid('a'), d: 'x' }, t + 2 * MIN);
    ok('checking in again extends the visit', b.length === 1 && b[0].z - b[0].a === 2 * MIN, b);
    const c = V.apply(b, { v: vid('a'), n: 'ann', s: '1', d: 'x' }, t + 3 * MIN);
    ok('signing in names the same visit', c.length === 1 && c[0].n === 'ann', c);
    ok('signing out starts a new one', V.apply(c, { v: vid('a'), d: 'x' }, t + 4 * MIN).length === 2, null);
    ok('so does coming back after 30 minutes', V.apply(c, { v: vid('a'), n: 'ann', d: 'x' }, t + 40 * MIN).length === 2, null);
    const full = Array.from({ length: V.DAY_MAX }, (_, i) => ({ v: 'z' + i, a: t, z: t }));
    ok('a full day of people who stayed drops new signed-out visits but still logs players', ((f) => V.apply(f, { v: vid('b') }, t) === f)(full.map((e) => ({ ...e, z: t + 1 }))) && V.apply(full, { v: vid('b'), n: 'bob' }, t).length === V.DAY_MAX + 1, null);
    const busy = full.map((e) => ({ ...e, z: t + MIN })); busy[5] = full[5];
    const room = V.apply(busy, { v: vid('b') }, t + MIN);
    ok('on a full day a one-off visit makes room, not someone who stayed', room.length === V.DAY_MAX && room[0].v === vid('b') && !room.some((e) => e.v === 'z5'), room.length);
    let many = []; for (let i = 0; i < 50; i++) many = V.apply(many, { v: 'q' + i, n: 'bob' }, t + i);
    ok('one name cannot fill the log with new browser ids', many.length === V.NAME_MAX && many[0].z === t + 49, many.length);
    const sh = V.people([{ v: vid('s'), a: t, z: t }, { v: vid('s'), n: 'bob', a: t + 60 * MIN, z: t + 60 * MIN }, { v: vid('s'), a: t + 120 * MIN, z: t + 120 * MIN }], new Map([['bob', { created: 1 }]]), t + 200 * MIN, MIN);
    ok('a signed-out visit is only linked to an account used before it', sh.length === 3 && sh[0].was === 'bob' && sh[2].kind === 'none' && !sh[2].was, sh);
    const W = (o) => (V.why({ a: t, z: t, ...o }) || {}).k;
    const cases = { waiting: { l: 'waiting', p: { waiting: 90 } }, code: { l: 'signup', p: { signup: 40 }, u: { typed: 1, f_code: 2 } }, form: { l: 'signup', p: { signup: 9 } }, bounce: { l: 'welcome', p: { welcome: 4 } }, front: { l: 'welcome', p: { welcome: 40 } },
      lost: { l: 'lost', u: { move: 20 } }, mid: { l: 'game', g: 1, n: 'gus', u: { move: 3 } }, pzl: { l: 'puzzles', p: { puzzles: 60 }, u: { puzzle: 3 } }, net: { l: 'welcome', p: { welcome: 3 }, u: { f_net: 3 } }, gate: { l: 'gate', p: { learn: 50, gate: 5 } } };
    const got = Object.fromEntries(Object.entries(cases).map(([k, o]) => [k, W(o)]));
    ok('each way of leaving gets its own reason', Object.entries(got).every(([k, v]) => k === v), got);
    ok('a visit from before details were kept gets none', V.why({ a: t, z: t }) === null, null);
    const two = V.apply(V.apply([], { v: vid('a'), p: { welcome: 5 }, l: 'welcome' }, t), { v: vid('a'), p: { welcome: 5, learn: 9 }, u: { bot: 1 }, l: 'learn' }, t + MIN);
    ok('details add up over a visit', two[0].p.welcome === 10 && two[0].p.learn === 9 && two[0].u.bot === 1 && two[0].l === 'learn', two);
    const day = 86400e3, mid = V.people([{ v: vid('a'), n: 'ann', a: day - 5 * MIN, z: day - MIN }, { v: vid('a'), n: 'ann', a: day + MIN, z: day + 5 * MIN }], new Map([['ann', { created: 1 }]]), day * 2, MIN);
    ok('a visit over midnight counts once', mid.length === 1 && mid[0].n === 1 && mid[0].ms === 10 * MIN, mid);
    const st = V.people([{ v: vid('a'), a: t, z: t + 20 * MIN, p: { welcome: 40, learn: 35 } }, { v: vid('b'), a: t, z: t + 3 * MIN }], new Map(), t + day, MIN);
    ok('time on the site is the time on screen, not first to last check-in', st.find((x) => x.id === 'v:' + vid('a')).ms === 75e3 && st.find((x) => x.id === 'v:' + vid('b')).ms === 3 * MIN, st);
    ok('devices are named', V.device(UA) === 'Chrome on Windows' && V.device('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18.0 Mobile/15E148 Safari/604.1') === 'Safari on iPhone', V.device(UA));
  }
  { // messages: the rules
    const t = 1e12, a = V.sendMsg([], { t: 'one', b: '', to: [vid('a'), vid('b')] }, t), b = V.sendMsg(V.markMsg(a, vid('b'), a[0].i, 1), { t: 'two', b: '', to: [vid('a'), vid('b')] }, t);
    ok('a new message replaces one not seen yet, and keeps the seen one', b.length === 2 && !b[1].to[vid('a')] && Object.keys(b[1].to).length === 1 && b[0].i !== b[1].i && V.waiting(b, vid('a'), t).t === 'two', b);
    ok('a message is not handed over after 14 days', !V.waiting(a, vid('a'), t + 15 * 86400e3), null);
  }
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob');
  await api('admin_claim', { key: 'k' }, A);
  await api('visit', { v: vid('a') }, A);
  await api('visit', { v: vid('b') }, B);
  await api('visit', { v: vid('b') });                                      // bob's browser, signed out
  await api('visit', { v: vid('c'), from: 'www.google.com' });              // nobody we know
  await api('visit', { v: vid('d') }, null, 'Googlebot/2.1');               // a crawler
  await api('visit', { v: '<b>' });                                         // not an id
  await api('visit', { v: vid('e') }, { name: 'ann', token: 'wrong' });     // a wrong sign-in is not ann
  const gs = await api('guest_start', { name: 'gus', color: 'w' });
  await api('visit', { v: vid('f') }, gs);
  const r = await api('admin_visits', { days: 1 }, A), get = (id) => (r.rows || []).find((x) => x.id === id) || {};
  ok('account holders are not shown', !r.rows.some((x) => x.kind === 'account' || x.name === 'bob' || x.name === 'ann') && r.stats.account === undefined, r);
  ok('their browser signed out is linked to them', get('v:' + vid('b') + ':bob').kind === 'signedout' && get('v:' + vid('b') + ':bob').was === 'bob', get('v:' + vid('b') + ':bob'));
  ok('a stranger has no account, and where they came from shows', get('v:' + vid('c')).kind === 'none' && get('v:' + vid('c')).from === 'google.com', get('v:' + vid('c')));
  ok('a guest is a guest', get('n:gus').kind === 'guest', [gs, get('n:gus')]);
  ok('a wrong token is not that player', get('v:' + vid('e')).kind === 'none', get('v:' + vid('e')));
  ok('crawlers and bad ids are left out', r.total === 4, r.total);
  ok('search and tabs run on the server, over everyone', ((a) => a.rows.length === 1 && a.tabs.all === 4)(await api('admin_visits', { q: 'BOB' }, A)) && (await api('admin_visits', { kind: 'guest' }, A)).total === 1, null);
  ok('no network addresses are stored', !/127\.0\.0\.1|::1/.test(JSON.stringify(await store.get(V.dayKey(Date.now())))), null);
  ok('only admins can read it', (await api('admin_visits', {}, B)).http === 403 && (await api('admin_visits', {})).http === 401, null);

  const { chromium } = require('playwright'), br = await chromium.launch(), errs = [];
  const open = async (who) => { const cx = await br.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: process.env.SHOT ? 2 : 1 }), p = await cx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript((u) => { Object.defineProperty(navigator, 'webdriver', { get: () => false }); if (u) localStorage.setItem('chess:user', JSON.stringify(u)); }, who || null); await p.goto(`http://localhost:${PORT}/`); return p; };
  await api('visit', { v: vid('g'), pg: { welcome: 5, evil: 9, learn: 'x', __proto__: 3 }, did: { hack: 1, bot: 1e9 }, st: '<b>', land: 'nope' });
  const g1 = (await api('admin_visits', { days: 1 }, A)).rows.find((x) => x.id === 'v:' + vid('g'));
  ok('only known words and sane numbers are kept', g1.pages.length === 1 && g1.did[0][1] === 1000 && !g1.land && !g1.visits[0].end, g1);
  await api('visit', { v: vid('g'), did: { f_js: 1 }, err: 'x is null\n (main.js:12)' + 'y'.repeat(300) }); await api('visit', { v: vid('g'), err: { a: 1 } });
  { const j = (await api('admin_visits', { days: 1 }, A)).rows.find((x) => x.id === 'v:' + vid('g')); ok('what a page error said is kept, short, and only text', /^x is null \(main\.js:12\)y+$/.test(j.visits[0].err) && j.visits[0].err.length === 160, j.visits[0]); }
  { const w = await open(null); await sleep(1500); await w.click('#ctaUp'); await w.fill('#nameIn', 'zed'); await w.fill('#emailIn', 'zed@x.io'); await w.fill('#passIn', 'password1'); await w.fill('#srvIn', 'WRONG1'); await sleep(1300); await w.click('#go'); await sleep(1200);
    const seen = w.waitForResponse(/r=visit/), had = await w.evaluate(() => { VISIT.at = 1; Object.defineProperty(document, 'hidden', { get: () => true }); document.dispatchEvent(new Event('visibilitychange')); return visitId(); }); await seen;
    const e = (await store.get(V.dayKey(Date.now())) && (await api('admin_visits', { days: 1 }, A)).rows.find((x) => x.id === 'v:' + had)) || {}, t = JSON.stringify(e);
    ok('a real page reports its pages, the refused code and where it ended', /Front page/.test(t) && /Sign-up form/.test(t) && /Server code refused/.test(t) && e.visits[0].end === 'Sign-up form', e);
    ok('nothing they typed is stored', !/zed|WRONG1|password1/.test(t), t);
  }
  { // a short visit: 5 seconds looked at, then hidden for 4, then closed
    const w = await open(null), hide = (h) => w.evaluate((x) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); return visitId(); }, h);
    await sleep(5000); const id = await hide(true); await sleep(4000); await hide(false); await w.close({ runBeforeUnload: true }).catch(() => {}); await sleep(300);
    const e = (await api('admin_visits', { days: 1 }, A)).rows.find((x) => x.id === 'v:' + id) || {};
    ok('a 5 second visit shows about 5 seconds, not the time it was hidden', e.ms >= 3000 && e.ms <= 6500, e.ms);
  }
  { // phones and in-app browsers often close a page without telling it: the time must still be right, and differ between visits
    const lens = [4, 9, 17, 34], got = await Promise.all(lens.map(async (s) => {
      const cx = await br.newContext(), w = await cx.newPage();
      await w.addInitScript(() => { Object.defineProperty(navigator, 'webdriver', { get: () => false }); for (const ev of ['visibilitychange', 'pagehide', 'beforeunload', 'unload']) addEventListener(ev, (e) => e.stopImmediatePropagation(), true); });
      await w.goto(`http://localhost:${PORT}/`); const id = await w.evaluate(() => visitId()); await sleep(s * 1000); await cx.close(); return id; }));
    const rows = (await api('admin_visits', { days: 1 }, A)).rows, ms = got.map((id) => (rows.find((x) => x.id === 'v:' + id) || {}).ms / 1000);
    ok('pages closed without warning after 4, 9, 17 and 34 s show different, close times', ms.every((m, i) => m <= lens[i] + 1.5 && m >= lens[i] - (lens[i] < 30 ? 4.5 : 16)) && new Set(ms).size === 4, ms);
  }
  await open(null); await sleep(2200);
  const r2 = await api('admin_visits', { days: 7 }, A);
  ok('opening the page signed out is logged by itself', r2.total === 12 && r2.stats.none === 10, r2.stats);
  const p = await open(A); await p.waitForFunction(() => user && !document.querySelector('#navAdmin').classList.contains('hidden'));
  await p.evaluate(() => enterAdmin('visitors')); await p.waitForSelector('#adVisList tbody tr');
  const txt = () => p.textContent('#adVisList');
  ok('the panel lists them', /bob/.test(await txt()) && /Same browser as bob/.test(await txt()) && /No account/.test(await txt()), await txt());
  await p.click('[data-vkind="guest"]'); await sleep(400);
  ok('the Guests filter shows only guests', (await p.$$('#adVisList tbody tr')).length === 1 && /gus/.test(await txt()), await txt());
  await p.click('[data-vopen="n:gus"]'); ok('Details opens the visit times', (await p.$$('#adVisList .vtimes')).length === 1, null);
  { // visits that ended a while ago, to see the reasons
    const k = V.dayKey(Date.now()), d = await store.get(k), at = Date.now() - 10 * MIN; let i = 0;
    const old = [['waiting', { waiting: 95, welcome: 8 }, { guest: 1, share: 1 }], ['welcome', { welcome: 4 }], ['welcome', { welcome: 6 }], ['signup', { welcome: 12, signup: 48 }, { typed: 1, f_code: 2 }], ['puzzles', { puzzles: 70 }, { puzzle: 4 }, 'puzzle'], ['lost', { bot: 400, welcome: 9 }, { bot: 1 }]]
      .map(([l, p, u, k2]) => ({ v: 'old' + 'mnpqrs'[i] + 'xyz' + i++ + '00000', a: at - 5 * MIN, z: at - i * MIN, d: 'Safari on iPhone', l, p, ...(u ? { u } : {}), ...(k2 ? { k: k2, r: 'instagram.com' } : {}) }));
    await store.set(k, { v: d.v, list: [...d.list, ...old] });
    await p.click('[data-vkind="all"]'); await p.evaluate(() => Visits.load(true)); await sleep(400);
    ok('the panel shows why people left and what was used', /Nobody joined their game/.test(await p.textContent('#adVisSum')) && /No working server code/.test(await txt()) && /Front page/.test(await p.textContent('#adVisSum')), await p.textContent('#adVisSum'));
    await p.click('[data-vopen^="v:oldp"]'); ok('details list what they did', /Puzzle moves|Server code refused|Front page/.test(await p.textContent('#adVisList [data-vopen^="v:oldp"] >> xpath=ancestor::tr/following-sibling::tr[1]')), null);
  }
  { // messages, end to end
    const X = vid('m'), msg = (b, who = A) => api('admin_visit_msg', b, who);
    await api('visit', { v: X }); await api('visit', { v: vid('b') }, B);
    ok('only admins can send one, and not an empty one', (await msg({ to: [X], text: 'hi' }, B)).http === 403 && (await msg({ to: [X], text: ' ' })).http === 400 && (await msg({ to: ['<b>'], text: 'x' })).http === 400, null);
    await msg({ to: [X, vid('b')], text: 'first' });
    ok('someone signed in to an account gets none, the visitor does', !(await api('visit', { v: vid('b') }, B)).msg && (await api('visit', { v: X })).msg.t === 'first', null);
    await msg({ to: [X], cancel: true }); ok('an unseen one can be taken back', !(await api('visit', { v: X })).msg, null);
    const w = await open(null); await sleep(1500); const id = await w.evaluate(() => visitId());
    await p.evaluate(() => Visits.load(true)); await p.waitForSelector(`[data-vmsg="v:${id}"]`); await p.click(`[data-vmsg="v:${id}"]`);
    await p.click('[data-vpre="2"]'); const pre = await p.inputValue('#vmText'); await p.fill('#vmText', pre + ' <img src=x onerror=window.bad=1>');
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT.replace('.png', '-compose.png') });
    await p.click('#vmGo'); await p.waitForSelector('#adVisMsg', { state: 'hidden' });
    await w.waitForSelector('#vnote', { timeout: 20000 }); await sleep(700);
    ok('a preset reaches the visitor on the page, as plain text', (await w.textContent('#vnote p')).startsWith(pre) && !(await w.$('#vnote img')) && !(await w.evaluate(() => window.bad)), await w.textContent('#vnote'));
    if (process.env.SHOT) await w.screenshot({ path: process.env.SHOT.replace('.png', '-note.png') });
    const st = async () => ((await api('admin_visits', { days: 1 }, A)).rows.find((x) => x.id === 'v:' + id).msg || {}).s;
    ok('the panel knows it was seen', (await st()) === 1, await st());
    await w.click('#vnGo'); await sleep(700);
    ok('its button opens the right page and counts as clicked', (await w.isVisible('#reqBox')) && /access/i.test(await w.textContent('#reqTitle')) && (await st()) === 3, await st());
    await w.reload(); await sleep(3000); ok('it shows once', !(await w.$('#vnote')), null);
    await w.evaluate(() => enterPuzzles({ reel: 0 })); await sleep(500);
    await msg({ to: [id], text: 'want one?', btn: 'server' }); await w.evaluate(() => { VISIT.at = 0; visitPing(); }); await w.waitForSelector('#vnGo'); await w.click('#vnGo'); await w.waitForURL((u) => u.pathname === '/'); await w.waitForSelector('#reqBox:not(.hidden)');
    ok('the button works from another page too', /server/i.test(await w.textContent('#reqTitle')), await w.textContent('#reqTitle'));
    // in a live game it waits
    const gp = await open(null); await sleep(1300); await gp.fill('#gName', 'gil'); await gp.click('#gStart'); await gp.waitForFunction(() => user && user.guest && visitPage() === 'waiting');
    const gid = await gp.evaluate(() => visitId()); await msg({ to: [gid], text: 'hello guest', btn: 'signup' });
    await gp.evaluate(() => { VISIT.at = 0; visitPing(); }); await sleep(1800); const early = await gp.$('#vnote');
    await gp.evaluate(() => { window.visitPage = () => 'puzzles'; }); await gp.waitForSelector('#vnote');
    ok('it never covers a game, and a guest gets no button that leaves it', !early && !(await gp.$('#vnGo')), null);
    await gp.click('#vnX'); ok('it can be closed', !(await gp.$('#vnote')), null);
    await msg({ to: [vid('b')], text: 'for bob' });
    await p.evaluate(() => Visits.load(true)); await sleep(400); await p.click('[data-vall]');
    ok('everyone in the list can be messaged at once', (await p.evaluate(() => Visits.to.length)) > 5 && /visitors/.test(await p.textContent('#adVisMsg h3')), null); await p.click('#vmNo');
  }
  if (process.env.SHOT) { await p.click('[data-vkind="all"]'); await p.evaluate(() => document.querySelector('#adVis').scrollIntoView()); await sleep(400); await p.screenshot({ path: process.env.SHOT }); }
  await p.fill('#adVisQ', 'zzz'); await sleep(700); ok('search with no match says so', /Nobody matches/.test(await txt()), await txt());
  await p.fill('#adVisQ', ''); await p.selectOption('#adVisDays', '30'); await sleep(500); ok('the period can change', (await p.evaluate(() => Visits.data.days)) === 30, null);
  { // the log can't be cleaned: the account stays, so the admin can try again
    const g = store.getMany; store.getMany = async (k, f) => { if (String(k[0]).startsWith('visits:')) throw new Error('down'); return g(k, f); };
    const err = console.error; console.error = () => {}; const d = await api('admin_delete', { name: 'bob' }, A); console.error = err; store.getMany = g;
    ok('a failed clean-up fails the deletion', d.http === 500 && !!(await store.get('user:bob')), d);
  }
  await api('admin_delete', { name: 'bob' }, A);
  await api('visit', { v: vid('k') }, B);                                   // bob's old sign-in, straight after
  const r3 = await api('admin_visits', { days: 1 }, A);
  ok('deleting an account removes its visits, signed-out ones in its browser too, and they stay gone', !r3.rows.some((x) => x.name === 'bob' || x.id.includes(vid('b'))), r3.rows);
  ok('...and its messages', !JSON.stringify(await store.get('visitmsgs')).includes(vid('b')), null);
  ok('no page errors', !errs.length, errs);
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
