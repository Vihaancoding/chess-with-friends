// Automatic Instagram posting, against a fake Instagram: what is due when, what the posting key can and can't do, and the timer's real
// job (scripts/autopost.js) making and posting reels. ONLY=cliff,tip,crowd,rate,mix,auto picks the reels; OUT=dir keeps them.
// Run: node scripts/test-autopost.js (needs Playwright and ffmpeg)
const { execFile, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const K = 'k'.repeat(24), ONLY = (process.env.ONLY || 'cliff,tip,crowd,rate,mix,pause,crown,auto,now').split(',');
process.env.PORT = process.env.TEST_PORT || String(4900 + Math.floor(Math.random() * 90)); process.env.SUPABASE_URL = ''; process.env.SUPABASE_SERVICE_KEY = ''; process.env.ADMIN_KEY = 'k'; delete process.env.INSTAGRAM_TOKEN; delete process.env.AUTOPOST_KEY; delete process.env.ANTHROPIC_API_KEY;
process.env.DAMAGE_MOVE_MS = '2000'; process.env.DAMAGE_BUDGET_MS = '60000'; process.env.AUTOPOST_WAIT_MS = '50';
const PORT = process.env.PORT, BASE = `http://localhost:${PORT}`, real = global.fetch, posts = []; let box = null, polls = 0, breakAt = '', comments = [], account = '55';
global.fetch = async (u, o) => {
  u = String(u); if (!/^https:\/\/(graph|rupload)\.facebook\.com\//.test(u)) return real(u, o);
  const p = new URL(u).pathname.replace(/^\/v[\d.]+/, ''), yes = (j) => ({ ok: true, json: async () => j }), no = (m) => ({ ok: false, status: 400, json: async () => ({ error: { message: m } }) }), f = o && o.body instanceof URLSearchParams ? Object.fromEntries(o.body) : {};
  if (breakAt && p.includes(breakAt)) return no('fake trouble');
  if (p === '/me/assigned_instagram_accounts') return yes({ data: account ? [{ id: account }] : [] });
  if (p === '/55/media' && !(o && o.method)) return yes({ data: posts.map((x, i) => ({ id: 'm' + i, caption: x.caption, permalink: 'https://www.instagram.com/reel/' + i })).reverse() });
  if (/\/comments$/.test(p)) return yes({ data: comments.map((text, i) => ({ text, username: 'u' + i, timestamp: new Date(1e12 + i).toISOString() })) });
  if (p === '/55/media') { box = { ...f }; polls = 0; return yes({ id: 'c1', uri: 'https://rupload.facebook.com/ig-api-upload/c1' }); }
  if (/ig-api-upload\/c1/.test(p)) { box.video = o.body; box.h = o.headers; return yes({ success: true }); }
  if (p === '/c1') return yes({ status_code: polls++ ? 'FINISHED' : 'IN_PROGRESS' });
  if (p === '/55/media_publish') { posts.push(box); return yes({ id: 'm' + (posts.length - 1) }); }
  return yes({ permalink: 'https://www.instagram.com/reel/x' });
};
const log = console.log; console.log = () => {}; require('../server.js'); console.log = log;
const app = require('../lib/app'), store = require('../lib/store'), { due, pickTimes, START } = require('../lib/autopost.js'), fx = require('./fixtures/damage-games.json');
let failed = 0, passed = 0; const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const post = async (route, body, h) => { const r = await real(`${BASE}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const api = (route, body, who) => post(route, body, who ? { 'x-name': who.name, 'x-token': who.token } : {}), sq = (q) => 'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8;
const FILE = path.join(os.tmpdir(), `autopost-test-${PORT}.json`);
const run = (step, env = {}) => new Promise((done) => execFile('node', [path.join(__dirname, 'autopost.js'), step], { env: { ...process.env, SITE: BASE, AUTOPOST_KEY: K, JOB_FILE: FILE, POLL_MS: '200', CHROME_CHANNEL: '', QUIET: '1', ...env }, timeout: 100e3 }, (e, out, err) => done(out + err)));
(async () => {
  // what is due
  const T = (s) => Date.parse(s + 'Z'), D = (o) => ({ ...START, on: true, plan: { pause: { every: 0, at: '01:00' }, crown: { every: 0, at: '01:00' }, cliff: { every: 1, at: '17:00' }, tip: { every: 0, at: '01:00' }, crowd: { every: 0, at: '01:00' }, mix: { every: 2, at: '15:00' }, rate: { every: 3, at: '13:00' } }, ...o }), kind = (d, t) => { const j = due(d, T(t)); return j ? j.kind + (j.part || '') : null; };
  const g = [kind(D(), '2026-12-22T12:59'), kind(D(), '2026-12-22T13:01'), kind(D({ done: { rate: '2026-12-22' } }), '2026-12-22T15:10'), kind(D({ done: { rate: '2026-12-22', mix: '2026-12-21' } }), '2026-12-22T17:10'), kind(D({ done: { rate: '2026-12-22', mix: '2026-12-22', cliff: '2026-12-22' } }), '2026-12-22T18:00'),
    kind(D({ on: false }), '2026-12-22T17:10'), kind(D({ claim: { kind: 'cliff', at: T('2026-12-22T17:00') } }), '2026-12-22T17:10'), kind(D({ part2: { day: '2026-12-21', id: 'x' }, done: { rate: '2026-12-21' } }), '2026-12-22T13:05'), kind(D({ tz: 'Asia/Kolkata' }), '2026-12-22T07:35'), kind(D({ tries: { rate: { d: '2026-12-22', n: 3 } } }), '2026-12-22T13:05')];
  ok('each reel at its time and rest days, in local time; part 2 the next day; three failures and it rests', JSON.stringify(g) === JSON.stringify([null, 'rate1', 'mix', 'cliff', null, null, null, 'rate2', 'rate1', null]), g);

  // auto: which reel, and which times
  const AD = (o) => ({ ...D({ plan: Object.fromEntries(Object.entries(D().plan).map(([k, p]) => [k, { ...p, every: ['tip', 'pause', 'crown'].includes(k) ? 0 : 1 }])) }), auto: 2, pick: { day: '2026-12-22', at: ['13:00', '19:00'] }, ...o }), old = { cliff: '2026-12-20', crowd: '2026-12-19', mix: '2026-12-21', rate: '2026-12-21' }, one = { done: { ...old, crowd: '2026-12-22' }, last: T('2026-12-22T13:12') };
  const h = [kind(AD(), '2026-12-22T12:59'), kind(AD({ done: old }), '2026-12-22T13:01'), kind(AD({ done: old, part2: { day: '2026-12-21', id: 'x' } }), '2026-12-22T13:01'), kind(AD(one), '2026-12-22T18:59'), kind(AD(one), '2026-12-22T19:01'), kind(AD({ done: { ...old, crowd: '2026-12-22' }, last: T('2026-12-22T19:12') }), '2026-12-22T19:41'), kind(AD({ pick: { day: '2026-12-21', at: ['13:00'] } }), '2026-12-22T13:01'), kind(AD({ pick: { day: '2026-12-22', at: [] } }), '2026-12-22T13:01'), kind(AD({ done: old, tries: { crowd: { d: '2026-12-22', n: 3 } } }), '2026-12-22T13:01')];
  ok('auto: one reel at each picked time, a missed one is not made up for; part 2 first, then the one that waited longest', JSON.stringify(h) === JSON.stringify([null, 'crowd', 'rate2', null, 'cliff', null, null, null, 'cliff']), h);
  const R = (d, t, l, c = 0) => ({ timestamp: `2026-12-${d}T${t}:00+0000`, like_count: l, comments_count: c }), all = ['08:10', '13:10', '17:10', '19:10', '21:10'].flatMap((t, i) => [R(10 + i, t, 5), R(15 + i, t, 5)]), best = (r, t, n = 1, tz = 'UTC') => { const x = pickTimes(r, tz, T('2026-12-22T' + t), n); return x.at.join() + (x.learning ? '?' : ''); };
  const q = [best([], '00:10'), best([], '00:10', 3), best([R(20, '19:40', 9)], '00:10'), best([...all, R(20, '18:50', 9)], '00:10'), best([...all, R(20, '18:50', 9), R(20, '13:30', 0, 9)], '00:10', 2), best([...all, R(20, '13:30', 0, 9)], '20:00', 3), best([...all, R(21, '08:30', 999)], '00:10') === best(all, '00:10'), best([], '22:00', 3), best([], '00:10', 5), best(['02:40', '07:40', '11:40', '13:40', '15:40'].flatMap((x, i) => [R(10 + i, x, i ? 5 : 50), R(15 + i, x, 5)]), '00:10', 1, 'Asia/Kolkata')];
  ok('auto: tries every time, then keeps the best ones; late posts, new reels, comments and time zones count right', JSON.stringify(q) === JSON.stringify(['19:00?', '17:00,19:00,21:00?', '17:00?', '17:00', '13:00,17:00', '21:00', true, '', '08:00,13:00,17:00,19:00,21:00?', '08:00']), q);

  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const ann = await su('annzz'), bob = await su('bobzz'); await api('admin_claim', { key: 'k' }, ann);
  const MATE = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'];
  for (const u of [fx[0].ucis, fx[1].ucis, MATE]) { const c = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, ann); await api('join', { code: c.code }, bob); for (const [i, x] of u.entries()) await api('move', { code: c.code, from: sq(x.slice(0, 2)), to: sq(x.slice(2, 4)), promo: x[4] ? x[4].toUpperCase() : undefined }, i % 2 ? bob : ann); }
  await new Promise((r) => setTimeout(r, 50)); await app.damageIdle();

  const tz = 'UTC', now = new Date(), m = Math.max(0, now.getUTCHours() * 60 + now.getUTCMinutes() - 5), at = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, plan = (k) => Object.fromEntries(['pause', 'crown', 'cliff', 'tip', 'crowd', 'mix', 'rate'].map((x) => [x, { every: x === k ? 1 : 0, at }]));
  ok('it can\'t be switched on before the setup', (await api('admin_autopost', { plan: plan('cliff'), tz, on: true }, ann)).status === 400);
  ok('no key set: any key is refused', (await post('auto_next', {}, { 'x-reel-key': '' + K })).status === 403);
  process.env.INSTAGRAM_TOKEN = 'secret-ig'; process.env.AUTOPOST_KEY = K;
  const s = [await post('auto_next', {}, { 'x-reel-key': 'wrong'.repeat(6) }), await post('admin_overview', {}, { 'x-reel-key': K }), await post('admin_autopost', {}, { 'x-reel-key': K }), await api('auto_next', {}, ann), await api('admin_autopost', {}, bob), await api('auto_publish', {}, ann)].map((x) => x.status);
  ok('the key opens only the posting routes, and only the key does', s.every((x) => x === 403), s);
  ok('nothing is posted while it is off', /Nothing is due/.test(await run('check')));
  const set = async (k) => { await store.set('clipdone', []); return api('admin_autopost', { plan: plan(k), tz, on: true }, ann); }, go = async (env) => { const c = await run('check', env); return c + (!/^Due/m.test(c) ? '' : await run('make', { OUT: process.env.OUT || '', ...env })); };
  const probe = (v) => { const f = path.join(os.tmpdir(), `ap-${PORT}.mp4`); fs.writeFileSync(f, v); return execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height', '-of', 'csv=p=0', f]).toString().replace(/\s+/g, ' ').trim(); };
  const last = () => posts[posts.length - 1] || {}, logs = async () => (await api('admin_autopost', {}, ann)).log;

  if (ONLY.includes('cliff')) {
    await set('cliff'); account = ''; let out = await go(); ok('a token without an account is explained, and nothing is posted', /no Instagram account/.test(out) && !posts.length, out); account = '55';
    out = await go({ TEST: 'cliff' }); ok('a test run makes the reel and posts nothing', /Test only: not posted/.test(out) && !posts.length, out);
    out = await go(); const x = last();
    ok('the puzzle cliffhanger is made and posted, with its link', /Posted\./.test(out) && posts.length === 1 && /puzzle #\d+/.test(x.caption) && /\/p\d+/.test(x.caption) && x.media_type === 'REELS', { out, cap: x.caption && x.caption.slice(0, 90) });
    ok('as a 9:16 H.264 + AAC file, uploaded whole', x.video && /h264,1080,1920 aac/.test(probe(x.video)) && +x.h.file_size === x.video.length, x.video && probe(x.video));
    ok('no real names, token or key in the post or the public log', !/annzz|bobzz|secret-ig|kkkk/i.test(x.caption + out), out);
    ok('once a day', /Nothing is due/.test(await run('check')));
  }
  if (ONLY.includes('crowd')) {
    await set('crowd'); let out = await go(); ok('comments vs the computer starts with Day 1', /Posted/.test(out) && /game 1, day 1\)/.test(last().caption), out);
    const yesterday = async () => { const d = await store.get('autopost'); await store.set('autopost', { ...d, done: {}, tries: {}, claim: null }); }; await yesterday();
    out = await go(); ok('no votes: nothing is posted, and the plan says why', /No votes in the comments yet/.test(out) && posts.filter((x) => /day 2\)/.test(x.caption)).length === 0 && /No votes/.test((await logs())[0].why), out);
    comments = ['e4', 'E4!', 'd4', 'nice']; await yesterday(); breakAt = 'ig-api-upload'; out = await go(); ok('Instagram fails: it says so, and it is not marked as posted', /fake trouble/.test(out) && /fake trouble/.test((await logs())[0].why), out);
    breakAt = ''; out = await go(); const d = await api('admin_crowd', {}, ann); ok('the next try posts Day 2 without playing the vote twice', /Posted/.test(out) && /game 1, day 2\)/.test(last().caption) && d.hist.length === 2 && d.days[0].votes[0].san === 'e4', { out, n: d.hist.length });
  }
  if (ONLY.includes('tip')) {
    await set('tip'); const out = await go(); ok('a chess tip is made and posted, with its lesson', /Posted\./.test(out) && /learn more on the chess website/.test(last().caption) && /\/learn-fork/.test(last().caption), out);
    await store.set('autopost', { on: true, tz: 'UTC', plan: { cliff: { every: 1, at } } }); const a = await api('admin_autopost', {}, ann); ok('a plan from before a kind of reel existed has it off', a.plan.tip.every === 0 && a.plan.pause.every === 0 && a.plan.crown.every === 0 && a.plan.cliff.every === 1, a.plan);
  }
  for (const k of ['pause', 'crown']) if (ONLY.includes(k)) {
    await set(k); const out = await go(); ok(`${k}: made from a game and posted, no real names`, /Posted\./.test(out) && (k === 'crown' ? /wins in a row/ : /school|class/).test(last().caption) && !/annzz|bobzz/i.test(last().caption + out), { out, cap: last().caption });
  }
  if (ONLY.includes('rate')) {
    await set('rate'); let out = await go(); let d = await store.get('autopost'); ok('guess the rating posts part 1 and keeps part 2 for tomorrow', /Posted/.test(out) && /answer in part 2|comment your guess/.test(last().caption) && d.part2 && !/annzz|bobzz/.test(JSON.stringify(d.part2)), { out, p2: d.part2 });
    await store.set('autopost', { ...d, done: { rate: '2020-01-01' }, part2: { ...d.part2, day: '2020-01-01' } }); out = await go(); d = await store.get('autopost');
    ok('part 2 the next day', /Due: rate part 2/.test(out) && /Posted/.test(out) && /part 2/.test(last().caption) && !d.part2, out);
  }
  if (ONLY.includes('mix')) {
    await set('mix'); breakAt = 'media_publish'; let out = await go(); ok('a lost answer while publishing is never tried again that day', /Failed/.test(out) && /Nothing is due/.test(await run('check')), out); breakAt = '';
    const d = await store.get('autopost'); await store.set('autopost', { ...d, done: {} }); const n = posts.length; out = await go(); ok('the mixed reel', posts.length === n + 1 && !/part 1|puzzle #/.test(last().caption), out);
  }
  if (ONLY.includes('auto')) {
    const r = await api('admin_autopost', { plan: plan('tip'), tz, on: true, auto: 3 }, ann); ok('auto is saved', r.auto === 3 && r.pick === null, r);
    await run('check'); let d = await store.get('autopost'); const today = new Date().toISOString().slice(0, 10); ok('the timer picks today\'s times', d.pick && d.pick.day === today && Array.isArray(d.pick.at) && d.pick.at.length <= 3 && (!d.pick.at.length || d.pick.learning), d.pick);
    await store.set('autopost', { ...d, claim: null, done: {}, tries: {}, last: 0, pick: { day: today, at: [at] } }); const n = posts.length, out = await go(); ok('and posts one reel then', /Posted\./.test(out) && posts.length === n + 1 && /Nothing is due/.test(await run('check')), out);
  }
  if (ONLY.includes('now')) {
    await api('admin_autopost', { plan: plan('cliff'), tz, on: false }, ann); const N = (b, who = ann) => api('admin_post_now', b, who), n = posts.length;
    ok('Post now is for admins, not players or the posting key', [await N({ op: 'start' }, bob), await post('admin_post_now', { op: 'start' }, { 'x-reel-key': K })].every((x) => x.status === 403));
    await store.set('autopost', { ...(await store.get('autopost')), claim: { kind: 'mix', at: Date.now() } }); ok('it waits while the timer is posting', (await N({ op: 'start' })).status === 409);
    await store.set('autopost', { ...(await store.get('autopost')), claim: null }); const s = await N({ op: 'start' }); await N({ op: 'part', id: s.id, i: 0, data: 'AAAA' });
    ok('it takes the reel that waited longest, and half a video is not posted', s.job.kind === 'cliff' && (await N({ op: 'go', id: s.id, size: 9e6 })).status === 400 && (await N({ op: 'fail', id: s.id, why: 'x' })).status === 200 && !(await store.get('autopost')).claim && posts.length === n, s);
    let pw; try { pw = require('playwright'); } catch { pw = require('playwright-core'); } const br = await pw.chromium.launch({}), c = await br.newContext({ viewport: { width: 1400, height: 1000 } }), p = await c.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (x) => x.accept());
    await c.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, ann);
    await p.goto(BASE + '/?admin=1'); await p.waitForSelector('#onlinelist', { state: 'attached' }); await p.evaluate(() => enterAdmin()); await p.waitForSelector('#apNow');
    if (process.env.SHOT) await (await p.$('#autoBox')).screenshot({ path: process.env.SHOT });
    const press = async (k) => { await p.selectOption('#apKind', k); await p.click('#apNow'); await p.waitForFunction(() => /^(Posted|Not posted|Something)/.test($('#apMsg').textContent), null, { timeout: 90e3 }); return p.textContent('#apMsg'); };
    let msg = await press('cliff'); const d = await store.get('autopost'); ok('Post now makes a reel in the browser and posts it, also when the timer is off', /^Posted/.test(msg) && posts.length === n + 1 && /puzzle #/.test(last().caption) && /h264,1080,1920 aac/.test(probe(last().video)) && +last().h.file_size === last().video.length && !d.claim && !!d.done.cliff && d.log[0].ok, { msg, v: last().video && probe(last().video) });
    msg = await press('crowd'); const again = await press('crowd'); ok('comments vs the computer: once a day', /^Posted/.test(msg) && /already up today/.test(again) && posts.length === n + 2, { msg, again });
    breakAt = 'ig-api-upload'; msg = await press('tip'); breakAt = ''; ok('when Instagram says no, it says so and lets go', /^Something.*fake trouble.*Check Instagram/.test(msg) && !(await store.get('autopost')).claim && posts.length === n + 2 && !errs.length, { msg, errs }); await br.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('  ✗', e.stack); process.exit(1); });
