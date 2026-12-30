// Automatic Instagram posting, against a fake Instagram: what is due when, what the posting key can and can't do, and the timer's real
// job (scripts/autopost.js) making and posting reels. ONLY=reply,cliff,tip,crowd,rate,mix,auto,swipe picks the reels; OUT=dir keeps them.
// Run: node scripts/test-autopost.js (needs Playwright and ffmpeg)
const { execFile, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const CHROME = process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {};   // plain Chromium may not be able to make AAC sound
const K = 'k'.repeat(24), ONLY = (process.env.ONLY || 'reply,cliff,tip,vs,crowd,rate,mix,pause,crown,auto,now,tick,swipe,yt').split(',');
process.env.PORT = process.env.TEST_PORT || String(4900 + Math.floor(Math.random() * 90)); process.env.SUPABASE_URL = ''; process.env.SUPABASE_SERVICE_KEY = ''; process.env.ADMIN_KEY = 'k'; delete process.env.INSTAGRAM_TOKEN; delete process.env.AUTOPOST_KEY; delete process.env.AUTOPOST_GITHUB_TOKEN; delete process.env.ANTHROPIC_API_KEY;
process.env.DAMAGE_MOVE_MS = '2000'; process.env.DAMAGE_BUDGET_MS = '60000'; process.env.AUTOPOST_WAIT_MS = '50'; process.env.REPLY_GAP_MS = '5';
const PORT = process.env.PORT, BASE = `http://localhost:${PORT}`, real = global.fetch, posts = []; let box = null, polls = 0, breakAt = '', comments = [], fake = null, hours = 1, account = '55', ghSays = 204, kids = []; const asks = [], yts = []; let ytBad = '';
global.fetch = async (u, o) => {
  u = String(u); if (u.startsWith('https://api.github.com/')) { asks.push({ u, ...o }); return { ok: ghSays === 204, status: ghSays }; }
  if (/^https:\/\/[a-z0-9.]+\.googleapis\.com\//.test(u)) {
    yts.push({ u, ...o }); const bad = ytBad && u.includes(ytBad), j = bad ? { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' } : u.includes('/token') ? { access_token: 'secret-at' } : o.method === 'PUT' ? { id: 'abcDEF12345', status: { privacyStatus: 'public' } } : {};
    return { ok: !bad, status: bad ? 400 : 200, headers: new Headers({ location: 'https://www.googleapis.com/upload/x' }), json: async () => j };
  }
  if (!/^https:\/\/(graph|rupload)\.facebook\.com\//.test(u)) return real(u, o);
  const p = new URL(u).pathname.replace(/^\/v[\d.]+/, ''), yes = (j) => ({ ok: true, json: async () => j }), no = (m) => ({ ok: false, status: 400, json: async () => ({ error: { message: m } }) }), f = o && o.body instanceof URLSearchParams ? Object.fromEntries(o.body) : {};
  if (breakAt && p.includes(breakAt)) return no('fake trouble');
  if (p === '/me/assigned_instagram_accounts') return yes({ data: account ? [{ id: account }] : [] });
  if (fake) { const r = fake(p, new URL(u), o, f); if (r) return r.error ? { ok: false, status: 400, json: async () => r } : yes(r); }
  if (p === '/55/media' && !(o && o.method)) return yes({ data: posts.map((x, i) => ({ id: 'm' + i, caption: x.caption, timestamp: new Date(Date.now() - (hours * 3600e3)).toISOString(), permalink: 'https://www.instagram.com/reel/' + i })).reverse() });
  if (/\/comments$/.test(p)) return yes({ data: comments.map((text, i) => ({ text, username: 'u' + i, timestamp: new Date(1e12 + i).toISOString() })) });
  if (p === '/55/media' && f.image_url) { const r = await real(f.image_url.replace('https://chess.test', BASE)), b = Buffer.from(await r.arrayBuffer()); kids.push({ url: f.image_url, type: r.headers.get('content-type'), b, item: f.is_carousel_item }); return yes({ id: 'k' + kids.length }); }
  if (/^\/k\d+$/.test(p)) return yes({ status_code: 'FINISHED' });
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
const NOSW = { vs: { every: 0, at: '01:00' }, swpuz: { every: 0, at: '01:00' }, swfeat: { every: 0, at: '01:00' }, swtip: { every: 0, at: '01:00' } };
const local = (d) => d.toISOString().slice(0, 10);
(async () => {
  // what is due
  const T = (s) => Date.parse(s + 'Z'), D = (o) => ({ ...START, on: true, plan: { pause: { every: 0, at: '01:00' }, crown: { every: 0, at: '01:00' }, cliff: { every: 1, at: '17:00' }, tip: { every: 0, at: '01:00' }, crowd: { every: 0, at: '01:00' }, mix: { every: 2, at: '15:00' }, rate: { every: 3, at: '13:00' }, ...NOSW }, ...o }), kind = (d, t) => { const j = due(d, T(t)); return j ? j.kind + (j.part || '') : null; };
  const g = [kind(D(), '2026-12-22T12:59'), kind(D(), '2026-12-22T13:01'), kind(D({ done: { rate: '2026-12-22' } }), '2026-12-22T15:10'), kind(D({ done: { rate: '2026-12-22', mix: '2026-12-21' } }), '2026-12-22T17:10'), kind(D({ done: { rate: '2026-12-22', mix: '2026-12-22', cliff: '2026-12-22' } }), '2026-12-22T18:00'),
    kind(D({ on: false }), '2026-12-22T17:10'), kind(D({ claim: { kind: 'cliff', at: T('2026-12-22T17:00') } }), '2026-12-22T17:10'), kind(D({ part2: { day: '2026-12-21', id: 'x' }, done: { rate: '2026-12-21' } }), '2026-12-22T13:05'), kind(D({ tz: 'Asia/Kolkata' }), '2026-12-22T07:35'), kind(D({ tries: { rate: { d: '2026-12-22', n: 3 } } }), '2026-12-22T13:05')];
  ok('each reel at its time and rest days, in local time; part 2 the next day; three failures and it rests', JSON.stringify(g) === JSON.stringify([null, 'rate1', 'mix', 'cliff', null, null, null, 'rate2', 'rate1', null]), g);

  // auto: which reel, and which times
  const AD = (o) => ({ ...D({ plan: Object.fromEntries(Object.entries(D().plan).map(([k, p]) => [k, { ...p, every: ['tip', 'vs', 'pause', 'crown', 'swpuz', 'swfeat', 'swtip'].includes(k) ? 0 : 1 }])) }), auto: 2, pick: { day: '2026-12-22', at: ['13:00', '19:00'] }, ...o }), old = { cliff: '2026-12-20', crowd: '2026-12-19', mix: '2026-12-21', rate: '2026-12-21' }, one = { done: { ...old, crowd: '2026-12-22' }, last: T('2026-12-22T13:12') };
  const h = [kind(AD(), '2026-12-22T12:59'), kind(AD({ done: old }), '2026-12-22T13:01'), kind(AD({ done: old, part2: { day: '2026-12-21', id: 'x' } }), '2026-12-22T13:01'), kind(AD(one), '2026-12-22T18:59'), kind(AD(one), '2026-12-22T19:01'), kind(AD({ done: { ...old, crowd: '2026-12-22' }, last: T('2026-12-22T19:12') }), '2026-12-22T19:41'), kind(AD({ pick: { day: '2026-12-21', at: ['13:00'] } }), '2026-12-22T13:01'), kind(AD({ pick: { day: '2026-12-22', at: [] } }), '2026-12-22T13:01'), kind(AD({ done: old, tries: { crowd: { d: '2026-12-22', n: 3 } } }), '2026-12-22T13:01')];
  ok('auto: one reel at each picked time, a missed one is not made up for; part 2 first, then the one that waited longest', JSON.stringify(h) === JSON.stringify([null, 'crowd', 'rate2', null, 'cliff', null, null, null, 'cliff']), h);
  const full = { cliff: '2026-12-22', crowd: '2026-12-22', mix: '2026-12-22', rate: '2026-12-22' }, big = (o) => kind(AD({ auto: 10, done: full, last: T('2026-12-22T13:12'), ats: { cliff: 2, mix: 1 }, ...o }), '2026-12-22T19:01'), rest = AD().plan;
  const e = [big(), big({ ats: { cliff: 1, mix: 2 } }), big({ plan: { ...rest, mix: { every: 2, at: '15:00' }, cliff: { every: 0, at: '17:00' } } }), big({ tries: { mix: { d: '2026-12-22', n: 3 } } })];
  ok('auto: when every kind is up, the every-day ones go again, but not the ones that need comments', JSON.stringify(e) === JSON.stringify(['mix', 'cliff', null, 'cliff']), e);
  const R = (d, t, l, c = 0) => ({ timestamp: `2026-12-${d}T${t}:00+0000`, like_count: l, comments_count: c }), all = ['08:10', '13:10', '17:10', '19:10', '21:10'].flatMap((t, i) => [R(10 + i, t, 5), R(15 + i, t, 5)]), best = (r, t, n = 1, tz = 'UTC') => { const x = pickTimes(r, tz, T('2026-12-22T' + t), n); return x.at.join() + (x.learning ? '?' : ''); };
  const q = [best([], '00:10'), best([], '00:10', 3), best([R(20, '19:40', 9)], '00:10'), best([...all, R(20, '18:50', 9)], '00:10'), best([...all, R(20, '18:50', 9), R(20, '13:30', 0, 9)], '00:10', 2), best([...all, R(20, '13:30', 0, 9)], '20:00', 3), best([...all, R(21, '08:30', 999)], '00:10') === best(all, '00:10'), best([], '22:00', 3), best([], '00:10', 5), best([], '00:10', 7), best([], '00:10', 10).split(',').length, best(['02:40', '07:40', '11:40', '13:40', '15:40'].flatMap((x, i) => [R(10 + i, x, i ? 5 : 50), R(15 + i, x, 5)]), '00:10', 1, 'Asia/Kolkata')];
  ok('auto: tries every time, then keeps the best ones; late posts, new reels, comments and time zones count right', JSON.stringify(q) === JSON.stringify(['19:00?', '17:00,19:00,21:00?', '17:00?', '17:00', '13:00,17:00', '21:00', true, '', '08:00,13:00,17:00,19:00,21:00?', '08:00,11:00,13:00,15:00,17:00,19:00,21:00?', 10, '08:00']), q);

  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const ann = await su('annzz'), bob = await su('bobzz'); await api('admin_claim', { key: 'k' }, ann);
  const MATE = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'];
  for (const u of [fx[0].ucis, fx[1].ucis, MATE]) { const c = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, ann); await api('join', { code: c.code }, bob); for (const [i, x] of u.entries()) await api('move', { code: c.code, from: sq(x.slice(0, 2)), to: sq(x.slice(2, 4)), promo: x[4] ? x[4].toUpperCase() : undefined }, i % 2 ? bob : ann); }
  await new Promise((r) => setTimeout(r, 50)); await app.damageIdle();

  const tz = 'UTC', now = new Date(), m = Math.max(0, now.getUTCHours() * 60 + now.getUTCMinutes() - 5), at = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, plan = (k) => Object.fromEntries(['pause', 'crown', 'cliff', 'tip', 'vs', 'crowd', 'mix', 'rate', 'swpuz', 'swfeat', 'swtip'].map((x) => [x, { every: x === k ? 1 : 0, at }]));
  ok('it can\'t be switched on before the setup', (await api('admin_autopost', { plan: plan('cliff'), tz, on: true }, ann)).status === 400);
  ok('no key set: any key is refused', (await post('auto_next', {}, { 'x-reel-key': '' + K })).status === 403);
  process.env.INSTAGRAM_TOKEN = 'secret-ig'; process.env.AUTOPOST_KEY = K;
  const s = [await post('auto_next', {}, { 'x-reel-key': 'wrong'.repeat(6) }), await post('admin_overview', {}, { 'x-reel-key': K }), await post('admin_autopost', {}, { 'x-reel-key': K }), await api('auto_next', {}, ann), await api('admin_autopost', {}, bob), await api('auto_publish', {}, ann)].map((x) => x.status);
  ok('the key opens only the posting routes, and only the key does', s.every((x) => x === 403), s);
  { const was = await store.get('autopost'); await store.set('autopost', { v: 5, on: true, auto: 8, tz: 'UTC', noIg: true, plan: Object.fromEntries(Object.keys(START.plan).map((k) => [k, { every: 1, at: '09:30' }])) }); const a = await api('admin_autopost', {}, ann), only = Object.entries(a.plan).filter(([, x]) => x.every).map(([k]) => k).join();
    ok('an older plan becomes one puzzle a day, switched off, and keeps the rest', only === 'cliff' && a.plan.cliff.at === '09:30' && !a.on && a.auto === 1 && a.noIg, a);
    const b = await api('admin_autopost', { plan: { ...a.plan, tip: { every: 2, at: '10:00' } }, tz: 'UTC', on: false, noIg: true }, ann), c = await api('admin_autopost', {}, ann); ok('and what the admin picks after that stays', b.plan.tip.every === 2 && c.plan.tip.every === 2, c.plan);
    if (was) await store.set('autopost', was); else await store.del('autopost'); }
  ok('nothing is posted while it is off', /Nothing is due/.test(await run('check')));
  const set = async (k) => { await store.set('clipdone', []); return api('admin_autopost', { plan: plan(k), tz, on: true }, ann); }, go = async (env) => { const c = await run('check', env); return c + (!/^Due/m.test(c) ? '' : await run('make', { OUT: process.env.OUT || '', ...env })); };
  const probe = (v) => { const f = path.join(os.tmpdir(), `ap-${PORT}.mp4`); fs.writeFileSync(f, v); return execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height', '-of', 'csv=p=0', f]).toString().replace(/\s+/g, ' ').trim(); };
  const last = () => posts[posts.length - 1] || {}, logs = async () => (await api('admin_autopost', {}, ann)).log;

  if (ONLY.includes('reply')) {
    const R = require('../lib/replies.js'), G = ['B', 'b!', 'it’s C', 'i think a', '1200', 'maybe 900?', 'a rook move', 'lol', '2024 was 1500', 'be nice', '99999', 'A or B'].map(R.guessIn);
    ok('a guess is only repeated back when it is clear', JSON.stringify(G) === JSON.stringify(['B', 'B', 'C', 'A', '1200', '900', '', '', '', '', '', '']), G);
    ok('every line sends them to part 2 and none has a number in it', [...R.LINES.SOON, ...R.LINES.UP].every((l) => /part 2/.test(l) && !/\d/.test(l.replace(/part 2/g, ''))));
    const H = 3600e3, iso = (h) => new Date(Date.now() - h * H).toISOString(), P1 = 'A, B or C? comment your guess, i’ll post the answer in part 2', P2 = 'part 2, here’s the answer. were you close?', sent = []; let why = null;
    const reels = [{ id: 'new', caption: P1, timestamp: iso(2) }, { id: 'two', caption: P2, timestamp: iso(24) }, { id: 'one', caption: P1, timestamp: iso(48) }, { id: 'mix', caption: 'move 5. that’s all i’ll say', timestamp: iso(3) }, { id: 'old', caption: P1, timestamp: iso(24 * 9) }];
    const c = (id, text, username, h, by) => ({ id, text, username, timestamp: iso(h), ...(by ? { replies: { data: [{ username: by }] } } : {}) });
    const said = { new: [c('n1', 'B', 'viewer1', 1), c('n2', 'my own', 'owner', 1), c('n3', 'c', 'viewer2', 1, 'owner'), c('n4', 'A', 'viewer3', 0.5, 'viewer1')], one: [c('o1', '1200?', 'viewer4', 30)], two: [c('t1', 'yes!', 'viewer5', 5)], mix: [c('m1', 'nice', 'viewer6', 2)], old: [c('x1', 'A', 'viewer7', 200)] };
    fake = (p, u, o, f) => { const m = p.match(/^\/(\w+)\/(comments|replies)$/); if (p === '/55') return { username: 'owner' }; if (p === '/55/media' && !(o && o.method)) return { data: reels };
      if (m && m[2] === 'comments') return { data: said[m[1]] }; if (m) { if (why && why(m[1])) return { error: why(m[1]) }; sent.push({ id: m[1], text: f.message }); return { id: 'r' + sent.length }; } return null; };
    const now = () => api('admin_autopost', { reply: 'now' }, ann), who = () => sent.map((x) => x.id).join();
    let r = await now(); ok('each new comment on part 1 gets one reply; not my own, not answered ones, not other or old reels', r.reply.now.sent === 3 && who() === 'o1,n1,n4', { r: r.reply, sent });
    ok('it says part 2 is up only for the reel whose part 2 is up', R.LINES.UP.some((l) => sent[0].text.endsWith(l)) && sent.slice(1).every((x) => R.LINES.SOON.some((l) => x.text.endsWith(l))), sent);
    r = await now(); ok('never twice', r.reply.now.sent === 0 && sent.length === 3, r.reply);
    ok('replies are counted per reel, to leave them out of the best times', JSON.stringify((await store.get('autoreply')).by) === JSON.stringify({ one: 1, new: 2 }), (await store.get('autoreply')).by);
    ok('no names or comments are stored', !/viewer|1200/.test(JSON.stringify(await store.get('autoreply'))), await store.get('autoreply'));
    said.new.push(c('n5', 'a', 'v', 0.4), c('n6', 'b', 'v', 0.3), c('n7', 'c', 'v', 0.2)); why = (id) => (id === 'n5' ? { code: 100, message: 'gone' } : id === 'n7' ? { code: 4, message: 'too many' } : null);
    r = await now(); ok('a deleted comment is skipped; at a limit it stops and says so', r.reply.now.sent === 1 && /too many/.test(r.reply.now.why) && who().endsWith('n6'), { r: r.reply, sent });
    why = null; r = await now(); ok('what a limit held back goes out next time', r.reply.now.sent === 1 && who().endsWith('n6,n7'), { r: r.reply, sent });
    for (let i = 0; i < 20; i++) said.new.push(c('b' + i, 'B', 'v' + i, 0.1)); const two = await Promise.all([now(), now()]), n = two.map((x) => x.reply.now.sent).sort((a, b) => a - b);
    ok('a busy reel: 12 at a time, and two runs at once never overlap', n.join() === '0,12' && new Set(sent.map((x) => x.id)).size === sent.length, two.map((x) => x.reply.now));
    const at0 = sent.length; await api('admin_autopost', { reply: false }, ann); await set('cliff'); const d = await store.get('autopost'); await store.set('autopost', { ...d, done: { cliff: local(new Date()) } }); await run('check'); await new Promise((q) => setTimeout(q, 300)); const off = sent.length;
    await api('admin_autopost', { reply: true }, ann); const out = await run('check'); await new Promise((q) => setTimeout(q, 400)); ok('the timer replies on its own when it is ticked, and only then', off === at0 && sent.length === at0 + 8 && !/viewer|part 2/.test(out), { at0, off, n: sent.length, out });
    ok('the answered list is shared by all servers', !!(await store.inServer('2', () => store.get('autoreply'))));
    ok('only an admin can do it', (await api('admin_autopost', { reply: 'now' }, bob)).status === 403);
    // the best times: two older reels at each time; the 13:00 ones have many comments, but they are the site's own replies
    const h = new Date().getUTCHours(), zone = h <= 12 ? `Etc/GMT+${h}` : `Etc/GMT-${24 - h}`, zero = Math.floor(Date.now() / H) * H;   // a time zone where the day has just begun
    fake = (p, u, o) => (p === '/55/media' && !(o && o.method) ? { data: ['19', '17', '21', '13', '08'].flatMap((t) => [2, 3].map((d) => ({ id: t + d, timestamp: new Date(zero - d * 864e5 + (+t + 0.2) * H).toISOString(), like_count: t === '17' ? 50 : 5, comments_count: t === '13' ? 100 : 0 }))) } : null);
    const best = async (by) => { await store.set('autoreply', { v: 1, off: true, by }); await store.set('autopost', { pz: 1, on: true, auto: 1, tz: zone, plan: plan('tip') }); await run('check'); return (await store.get('autopost')).pick; };
    const b1 = await best({}), b2 = await best({ 132: 100, 133: 100 }); ok('our own replies do not make a time look good', b1.at.join() === '13:00' && b2.at.join() === '17:00', { b1, b2 });
    fake = null; await store.set('autopost', { on: false }); await store.set('autoreply', { v: 1, off: true });
  }
  if (ONLY.includes('cliff')) {
    await set('cliff'); account = ''; let out = await go(); ok('a token without an account is explained, and nothing is posted', /no Instagram account/.test(out) && !posts.length, out); account = '55';
    out = await go({ TEST: 'cliff' }); ok('a test run makes the reel and posts nothing', /Test only: not posted/.test(out) && !posts.length, out);
    out = await go(); const x = last();
    ok('the puzzle cliffhanger is made and posted, with its link', /Posted\./.test(out) && posts.length === 1 && /puzzle #\d+\. (white|black) to move/.test(x.caption) && /follow for a new puzzle/.test(x.caption) && /free private server/.test(x.caption) && /\/p\d+/.test(x.caption) && x.media_type === 'REELS', { out, cap: x.caption && x.caption.slice(0, 90) });
    ok('as a 9:16 H.264 + AAC file, uploaded whole', x.video && /h264,1080,1920 aac/.test(probe(x.video)) && +x.h.file_size === x.video.length, x.video && probe(x.video));
    ok('no real names, token or key in the post or the public log', !/annzz|bobzz|secret-ig|kkkk/i.test(x.caption + out), out);
    ok('once a day', /Nothing is due/.test(await run('check')));
  }
  if (ONLY.includes('crowd')) {
    await set('crowd'); let out = await go(); ok('comments vs the computer starts with Day 1', /Posted/.test(out) && /game 1, day 1\)/.test(last().caption), out);
    const yesterday = async () => { const d = await store.get('autopost'); await store.set('autopost', { ...d, done: {}, tries: {}, claim: null }); }; await yesterday();
    out = await go(); ok('no votes and the reel is new: it waits, and the plan says why', /No votes in the comments yet/.test(out) && posts.filter((x) => /day 2\)/.test(x.caption)).length === 0 && /No votes/.test((await logs())[0].why), out);
    comments = ['nice']; hours = 24; await yesterday(); out = await go(); let q = await api('admin_crowd', {}, ann);
    ok('nobody picked a move all day: the computer picks, the reel says so, and the game goes on', /Posted/.test(out) && /^day 2\. nobody picked a move/.test(last().caption) && q.hist.length === 2 && q.days[0].votes.length === 0 && q.days[0].total === 0, { out, cap: last().caption, q: q.days });
    if (process.env.OUT) fs.writeFileSync(path.join(process.env.OUT, 'quiet.mp4'), last().video);
    await api('admin_crowd', { op: 'undo' }, ann); posts.pop();
    comments = ['e4', 'E4!', 'd4', 'nice']; await yesterday(); breakAt = 'ig-api-upload'; out = await go(); ok('Instagram fails: it says so, and it is not marked as posted', /fake trouble/.test(out) && /fake trouble/.test((await logs())[0].why), out);
    breakAt = ''; out = await go(); const d = await api('admin_crowd', {}, ann); ok('the next try posts Day 2 without playing the vote twice', /Posted/.test(out) && /game 1, day 2\)/.test(last().caption) && d.hist.length === 2 && d.days[0].votes[0].san === 'e4', { out, n: d.hist.length });
    // the comments win: that reel goes up, and the next day starts game 2, all by itself
    const m = (f, t) => ({ from: sq(f), to: sq(t) }), cd = await store.get('crowd'), hist = [m('e2', 'e4'), m('e7', 'e5'), m('d1', 'h5'), m('b8', 'c6'), m('f1', 'c4'), m('g8', 'f6')];
    await store.set('crowd', { ...cd, hist, days: [2, 3, 4].map((day) => ({ ...cd.days[0], day, k: (day - 2) * 2 })) }); posts.push({ caption: 'x (comments vs the computer: game 1, day 4)' }); comments = ['Qxf7'];
    await yesterday(); out = await go(); ok('the comments give checkmate: the last reel says it is over', /Posted/.test(out) && /^day 5\. it’s over/.test(last().caption), { out, cap: last().caption });
    comments = []; await yesterday(); out = await go(); ok('and the next day a new game starts', /Posted/.test(out) && /game 2, day 1\)/.test(last().caption), { out, cap: last().caption });
  }
  if (ONLY.includes('tip')) {
    await set('tip'); const out = await go(); ok('a chess tip is made and posted, with its lesson', /Posted\./.test(out) && /learn more on the chess website/.test(last().caption) && /\/learn-greek/.test(last().caption), out);
    await store.set('autopost', { pz: 1, on: true, tz: 'UTC', plan: { cliff: { every: 1, at } } }); const a = await api('admin_autopost', {}, ann); ok('a plan from before a kind of reel existed has it off', a.plan.tip.every === 0 && a.plan.pause.every === 0 && a.plan.crown.every === 0 && a.plan.cliff.every === 1, a.plan);
  }
  if (ONLY.includes('vs')) {
    await set('vs'); const out = await go(); ok('us vs the big chess app is made and posted, without naming them', /Posted\./.test(out) && /the big chess app gives you one free game review/.test(last().caption) && !/chess\.?com/i.test(last().caption), out);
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
    const r = await api('admin_autopost', { plan: plan('tip'), tz, on: true, auto: 99 }, ann); await api('admin_autopost', { plan: plan('tip'), tz, on: true, auto: 3 }, ann); ok('auto is saved, 10 a day at most', r.auto === 10, r); const day = new Date().toISOString().slice(0, 10), left = 22 * 60 - now.getUTCHours() * 60 - now.getUTCMinutes(); ok('today\'s times are there straight after saving', r.pick && r.pick.day === day && (left < 2 || r.pick.at.length > 0), r.pick);
    await run('check'); let d = await store.get('autopost'); const today = new Date().toISOString().slice(0, 10); ok('the timer picks today\'s times', d.pick && d.pick.day === today && Array.isArray(d.pick.at) && d.pick.at.length <= 3 && (!d.pick.at.length || d.pick.learning), d.pick);
    await store.set('autopost', { ...d, claim: null, done: {}, tries: {}, last: 0, pick: { day: today, at: [at] } }); const n = posts.length, out = await go(); ok('and posts one reel then', /Posted\./.test(out) && posts.length === n + 1 && /Nothing is due/.test(await run('check')), out);
  }
  if (ONLY.includes('yt')) {
    const { words } = require('../lib/youtube'), w = words('a <b> ' + '♟'.repeat(120) + '\nline two'); ok('the title fits and has no < or >', Array.from(w.title).length <= 100 && w.title.endsWith('… #shorts') && !/[<>]/.test(w.title + w.description) && /line two/.test(w.description), w.title);
    const on = async (k, yt) => { await set(k); await store.set('autopost', { ...(await store.get('autopost')), yt, done: {}, tries: {}, claim: null }); };
    await on('tip', true); await go(); ok('no YouTube keys: only Instagram', posts.length === 1 && !yts.length);
    Object.assign(process.env, { YOUTUBE_CLIENT_ID: 'id', YOUTUBE_CLIENT_SECRET: 'secret-cs', YOUTUBE_REFRESH_TOKEN: 'secret-rt' });
    await on('tip', false); await go(); ok('switched off: only Instagram', posts.length === 2 && !yts.length);
    await on('tip', true); let out = await go(); const b = JSON.parse((yts[1] || {}).body || '{}'), l = await logs();
    ok('then the same video goes up as a public Short', /Posted\./.test(out) && posts.length === 3 && yts.length === 3 && b.status.privacyStatus === 'public' && b.status.selfDeclaredMadeForKids === false && /^chess tip: .* #shorts$/.test(b.snippet.title) && yts[2].body.equals(last().video) && l[0].yt && l[0].ok && l[0].link === 'https://www.youtube.com/shorts/abcDEF12345' && l[1].ok && !l[1].yt, { out, b, l: l.slice(0, 2) });
    ytBad = '/token'; await on('tip', true); out = await go(); const f = await logs(), d = await store.get('autopost'); ok('YouTube fails: Instagram still counts, the reason is shown, no secrets', /Posted\./.test(out) && f[0].yt && !f[0].ok && /new YOUTUBE_REFRESH_TOKEN/.test(f[0].why) && f[1].ok && !!d.done.tip && !d.claim && !/secret-/.test(JSON.stringify(f) + out), f.slice(0, 2)); ytBad = '';
    const n = yts.length; await on('crowd', true); await go(); ok('the comments game stays on Instagram', posts.length === 5 && yts.length === n);
    process.env.APP_URL = 'https://chess.test'; await on('swtip', true); const m = posts.length; out = await go(); delete process.env.APP_URL; ok('swipe posts are pictures: Instagram only', posts.length === m + 1 && yts.length === n, out);
    const a = await api('admin_autopost', { plan: plan('tip'), tz, on: false, yt: true }, ann); ok('the switch is saved', a.yt === true && a.ytReady === true, a.yt);
    // YouTube only, with an Instagram that must not be asked anything
    const token = process.env.INSTAGRAM_TOKEN; delete process.env.INSTAGRAM_TOKEN; const save = (o) => api('admin_autopost', { plan: plan('tip'), tz, on: true, ...o }, ann);
    const none = await save({ noIg: true, yt: false }), only = async (k) => { const x = await store.get('autopost'); await store.set('autopost', { ...x, on: true, noIg: true, yt: true, auto: 0, plan: plan(k), done: {}, tries: {}, claim: null }); };
    ok('neither place ticked: it does not start', !none.ok && /Instagram or YouTube/.test(none.error), none); ok('YouTube alone can start without an Instagram token', (await save({ noIg: true, yt: true })).noIg === true);
    const p0 = posts.length, y0 = yts.length; await only('tip'); out = await go(); let e = await store.get('autopost'); ok('YouTube only: a Short, nothing on Instagram, the day is done', /Posted\./.test(out) && posts.length === p0 && yts.length === y0 + 3 && e.log[0].yt && e.log[0].ok && e.done.tip && !e.claim && /Nothing is due/.test(await run('check')), { out, l: e.log[0] });
    ytBad = '/token'; await only('tip'); await go(); e = await store.get('autopost'); ok('refused before the video went: tried again later', !e.done.tip && e.tries.tip.n === 1 && !e.claim && e.log[0].yt && !e.log[0].ok, e.log[0]);
    ytBad = '/upload/x'; await only('tip'); await go(); e = await store.get('autopost'); ok('lost while uploading: not posted twice', e.done.tip && !e.claim && /Check YouTube/.test(e.log[0].why) && /Nothing is due/.test(await run('check')), e.log[0]); ytBad = '';
    await only('crowd'); ok('the comments game is not due', /Nothing is due/.test(await run('check'))); await only('swtip'); ok('nor are swipe posts', /Nothing is due/.test(await run('check')) && !(await api('admin_post_now', { op: 'start', kind: 'swtip' }, ann)).ok);
    ok('Post now says it goes to YouTube only', (await api('admin_post_now', { op: 'start', kind: 'tip' }, ann)).only === true); process.env.INSTAGRAM_TOKEN = token;
  }
  if (ONLY.includes('tick')) {
    const put = async (o) => store.set('autopost', { ...(await store.get('autopost')), claim: null, ...o }), day = new Date().toISOString().slice(0, 10); await set('tip');
    ok('no GitHub token: the second timer does nothing', !(await app.reelTick()) && !asks.length); process.env.AUTOPOST_GITHUB_TOKEN = 'secret-gh';
    const a = [await app.reelTick(), await app.reelTick()], x = asks[0] || {}, b = JSON.parse(x.body || '{}'); ok('a due reel starts the GitHub job once, for real and not as a test', a.join() === 'true,false' && asks.length === 1 && /autopost\.yml\/dispatches$/.test(x.u) && b.ref === 'main' && b.inputs.test === 'false', { a, asks: asks.length, b });
    await put({ asked: 0, done: { tip: day } }); const n = [await app.reelTick()]; await put({ asked: 0, done: {}, on: false }); n.push(await app.reelTick()); await put({ on: true, claim: { kind: 'tip', at: Date.now() } }); n.push(await app.reelTick()); ok('not when it is posted, switched off or being made', !n.includes(true) && asks.length === 1, n);
    await put({ auto: 1, pick: { day, at: [at] }, last: 0 }); ok('also with the best times', await app.reelTick() === true && asks.length === 2);
    ghSays = 401; await put({ asked: 0, auto: 0 }); await app.reelTick(); await put({ asked: 0 }); await app.reelTick(); const l = (await logs()).filter((e) => /AUTOPOST_GITHUB_TOKEN/.test(e.why || '')); ok('a dead token is reported once, without showing it', l.length === 1 && !JSON.stringify(l).includes('secret-gh'), l);
    const pg = await real(BASE + '/ping.txt'); ok('the page that keeps the site awake', pg.status === 200 && (await pg.text()) === 'ok\n');
  }
  if (ONLY.includes('swipe')) {
    const size = (b) => { for (let i = 2; i < b.length;) { const m = b[i + 1], n = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc2) return `${b.readUInt16BE(i + 7)}x${b.readUInt16BE(i + 5)}`; i += 2 + n; } }, fine = (shape = '1080x1440') => kids.length >= 3 && kids.length <= 10 && kids.every((k) => k.type === 'image/jpeg' && k.item === 'true' && size(k.b) === shape && k.b.length < 1e6), all = () => kids.map((_, i) => 'k' + (i + 1)).join();
    process.env.APP_URL = ''; await set('swpuz'); let out = await go(); ok('without the site\'s address it says what is missing', /APP_URL/.test(out) && !posts.length, out);
    process.env.APP_URL = 'https://chess.test'; await set('swpuz'); out = await go(); ok('a swipe puzzle: Instagram gets every picture, in order, in one post', /free private server/.test(last().caption) && /Posted\./.test(out) && fine() && last().media_type === 'CAROUSEL' && last().children === all() && !last().video && /puzzle #\d+\./.test(last().caption) && last().caption.length < 2200, { out, n: kids.length, b: last() });
    ok('afterwards the pictures are gone from the site', (await real(kids[0].url.replace('https://chess.test', BASE))).status === 404 && /Nothing is due/.test(await run('check')));
    let no34 = 0; fake = (p, u, o, f) => { if (p === '/55/media' && f.image_url && !no34++) return { error: { message: 'Invalid parameter', code: 36003, error_subcode: 2207009, error_user_msg: 'The image does not fit.' } }; return null; };
    const again = async () => { await set('swpuz'); await store.set('autopost', { ...(await store.get('autopost')), done: {}, claim: null, tries: {} }); };
    kids = []; await again(); out = await go(); fake = null; ok('if Instagram refuses 3:4, the same pictures go up as 4:5', /Posted\./.test(out) && no34 > 1 && fine('1080x1350') && last().children === all(), { out, no34 });
    kids = []; fake = (p, u, o, f) => (p === '/55/media' && f.image_url ? { error: { message: 'Something else', code: 1 } } : null); const n0 = posts.length; await again(); out = await go(); fake = null; await store.set('autopost', { ...(await store.get('autopost')), done: {}, claim: null, tries: {} }); ok('any other trouble is not tried again', /Something else/.test(out) && posts.length === n0, out);
    kids = []; await set('swfeat'); out = await go(); const one = last().caption; ok('a feature of the site', /Posted\./.test(out) && fine() && last().children === all() && !/annzz|bobzz/i.test(last().caption), { out, c: one });
    kids = []; await store.set('autopost', { ...(await store.get('autopost')), done: {} }); out = await go(); ok('the next one shows another feature', /Posted\./.test(out) && last().caption !== one, out);
    const f0 = await api('admin_reel_puzzle', { feat: true }, ann); await api('admin_features', { id: 'dmg', off: true }, ann); const f1 = await api('admin_reel_puzzle', { feat: true }, ann); await api('admin_features', { id: 'dmg', off: false }, ann); ok('it knows which features are switched off, to skip them', !f0.off.includes('dmg') && f1.off.includes('dmg') && f1.feat === f0.feat + 1, { f0, f1 });
    kids = []; await set('swtip'); out = await go(); ok('a chess tip, with its lesson', /Posted\./.test(out) && fine() && /\/learn-/.test(last().caption), out);
    const rep = (o) => { const j = due({ ...START, on: true, auto: 3, plan: { ...Object.fromEntries(Object.keys(START.plan).map((k) => [k, { every: 0, at: '01:00' }])), ...o }, done: Object.fromEntries(Object.keys(START.plan).map((k) => [k, '2026-12-22'])), pick: { day: '2026-12-22', at: ['13:00'] } }, T('2026-12-22T13:01')); return j && j.kind; }, day1 = { every: 1, at: '01:00' };
    ok('more posts a day: puzzles go again, features do not', rep({ swpuz: day1 }) === 'swpuz' && rep({ swfeat: day1 }) === null);
    await api('admin_autopost', { plan: plan('swpuz'), tz, on: true }, ann); await store.set('autopost', { ...(await store.get('autopost')), claim: { kind: 'swpuz', at: Date.now() } }); const jpg = kids[0].b.toString('base64'), bad = [await post('auto_publish', { kind: 'swpuz', pics: [jpg] }, { 'x-reel-key': K }), await post('auto_publish', { kind: 'swpuz', pics: [jpg, 'AAAA'] }, { 'x-reel-key': K }), await post('auto_publish', { kind: 'swpuz', video: jpg }, { 'x-reel-key': K })].map((x) => x.status); ok('anything but 2 to 10 JPEG pictures is refused', bad.join() === '400,400,400', bad);
    await store.set('autopost', { ...(await store.get('autopost')), claim: null, done: {}, on: false }); const { chromium } = require('playwright'), br = await chromium.launch(CHROME), p = await br.newPage({ viewport: { width: 1400, height: 1000 } }), errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (x) => x.accept());
    await p.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, ann); await p.goto(BASE + '/?admin=1'); await p.waitForSelector('#onlinelist', { state: 'attached' }); await p.evaluate(() => enterAdmin('videos')); await p.waitForSelector('#swMake'); await p.waitForSelector('#apNow');
    const sets = await p.evaluate(async () => { const out = Slides.SETS.map((s) => [s.id, s.pics.length + 1, s.between.length, !!s.sw]); const next = async (skip) => { const real = window.api; let n = 0; window.api = async () => ({ ok: true, feat: ++n, off: skip }); try { return (await Slides.make('swfeat', {})).name; } finally { window.api = real; } }; const w = Slides.SETS.findIndex((s) => s.sw); Slides.SETS.unshift(...Slides.SETS.splice(w, 1)); const a = await next([]), b = await next([Slides.SETS[0].sw]); return { out, a, b, first: Slides.SETS[0].id, gone: Slides.SETS.filter((s) => /rooms?\b|sandbox|coach/i.test(s.name + s.post + s.pics.map((p) => p[0] + p[1] + p[2]).join())).map((s) => s.id) }; }); ok('every feature post has 3 to 10 pictures, and one that is switched off is skipped', sets.out.length >= 17 && new Set(sets.out.map((x) => x[0])).size === sets.out.length && sets.out.every((x) => x[1] >= 3 && x[1] <= 10 && x[2] === x[1] - 1) && sets.a === 'chess-swipe-' + sets.first && sets.b !== sets.a, sets); ok('nothing archived is shown', !sets.gone.length, sets.gone);
    await p.selectOption('#swKind', 'pause'); await p.click('#swMake'); await p.waitForSelector('#swOut img'); ok('the admin can make one to look at, with its caption', await p.locator('#swOut a[download$=".jpg"]').count() === 5 && /class/.test(await p.inputValue('#swCap')), await p.textContent('#swMsg'));
    const seen = await p.evaluate(() => Promise.all([...document.querySelectorAll('#swOut img')].map(async (i) => (await (await fetch(i.src)).blob()).size))), n1 = posts.length, shut = process.env.INSTAGRAM_TOKEN;
    process.env.INSTAGRAM_TOKEN = ''; await p.click('#swPost'); await p.waitForFunction(() => /^Not posted/.test($('#swSaid').textContent)); ok('without a token nothing is posted, and it says what to add', posts.length === n1 && /INSTAGRAM_TOKEN/.test(await p.textContent('#swSaid')) && await p.isEnabled('#swPost')); process.env.INSTAGRAM_TOKEN = shut;
    kids = []; await p.fill('#swCap', 'my own words'); await p.click('#swPost'); await p.waitForFunction(() => /^(Posted|Something|Not)/.test($('#swSaid').textContent) && $('#swPost').textContent === 'Posted', null, { timeout: 40e3 }); ok('Post to Instagram sends exactly the post on the page, with the changed caption, once', posts.length === n1 + 1 && last().caption === 'my own words' && fine() && kids.map((k) => k.b.length).join() === seen.join() && await p.isDisabled('#swPost'), { said: await p.textContent('#swSaid'), seen, sent: kids.map((k) => k.b.length), cap: last().caption });
    if (process.env.SHOT) await (await p.$('#swipeBox')).screenshot({ path: process.env.SHOT });
    const n = posts.length; kids = []; await p.selectOption('#apKind', 'swfeat'); await p.click('#apNow'); await p.waitForFunction(() => /^(Posted|Not posted|Something)/.test($('#apMsg').textContent), null, { timeout: 40e3 }); const m = await p.textContent('#apMsg'); ok('Post now sends a swipe post from the admin\'s browser', /^Posted/.test(m) && posts.length === n + 1 && fine() && last().children === all() && !errs.length, { m, errs }); await br.close();
  }
  if (ONLY.includes('now')) {
    await api('admin_autopost', { plan: plan('cliff'), tz, on: false }, ann); const N = (b, who = ann) => api('admin_post_now', b, who), n = posts.length;
    ok('Post now is for admins, not players or the posting key', [await N({ op: 'start' }, bob), await post('admin_post_now', { op: 'start' }, { 'x-reel-key': K })].every((x) => x.status === 403));
    await store.set('autopost', { ...(await store.get('autopost')), claim: { kind: 'mix', at: Date.now() } }); ok('it waits while the timer is posting', (await N({ op: 'start' })).status === 409);
    await store.set('autopost', { ...(await store.get('autopost')), claim: null }); const s = await N({ op: 'start' }); await N({ op: 'part', id: s.id, i: 0, data: 'AAAA' });
    ok('it takes the reel that waited longest, and half a video is not posted', s.job.kind === 'cliff' && (await N({ op: 'go', id: s.id, size: 9e6 })).status === 400 && (await N({ op: 'fail', id: s.id, why: 'x' })).status === 200 && !(await store.get('autopost')).claim && posts.length === n, s);
    let pw; try { pw = require('playwright'); } catch { pw = require('playwright-core'); } const br = await pw.chromium.launch(CHROME), c = await br.newContext({ viewport: { width: 1400, height: 1000 } }), p = await c.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (x) => x.accept());
    await c.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, ann);
    await p.goto(BASE + '/?admin=1'); await p.waitForSelector('#onlinelist', { state: 'attached' }); await p.evaluate(() => enterAdmin('videos')); await p.waitForSelector('#apNow');
    if (process.env.SHOT) await (await p.$('#autoBox')).screenshot({ path: process.env.SHOT });
    const press = async (k) => { await p.selectOption('#apKind', k); await p.click('#apNow'); await p.waitForFunction(() => /^(Posted|Not posted|Something)/.test($('#apMsg').textContent), null, { timeout: 90e3 }); return p.textContent('#apMsg'); };
    // Chrome on Linux cannot make AAC sound: there it must refuse, and the rest is tried with the sound it can make, passed off as AAC
    const aac = await p.evaluate(async () => !!(window.AudioEncoder && (await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 }).catch(() => ({}))).supported));
    if (!aac) { const no = await press('cliff'); ok('a browser that cannot make the sound says so and posts nothing', /^Not posted: .*without sound Instagram can use/.test(no) && posts.length === n && !(await store.get('autopost')).claim, no); await p.evaluate(() => { const make = Clips.make; Clips.make = async (...a) => { const o = await make(...a); if (o.sound === 'opus') o.sound = 'aac'; return o; }; }); }
    let msg = await press('cliff'); const d = await store.get('autopost'); ok('Post now makes a reel in the browser and posts it, also when the timer is off', /^Posted/.test(msg) && posts.length === n + 1 && /puzzle #/.test(last().caption) && (aac ? /h264,1080,1920 aac/ : /h264,1080,1920 opus/).test(probe(last().video)) && +last().h.file_size === last().video.length && !d.claim && !!d.done.cliff && d.log[0].ok, { msg, v: last().video && probe(last().video) });
    msg = await press('crowd'); const again = await press('crowd'); ok('comments vs the computer: once a day', /^Posted/.test(msg) && /already up today/.test(again) && posts.length === n + 2, { msg, again });
    breakAt = 'ig-api-upload'; msg = await press('tip'); breakAt = ''; ok('when Instagram says no, it says so and lets go', /^Something.*fake trouble.*Check Instagram/.test(msg) && !(await store.get('autopost')).claim && posts.length === n + 2 && !errs.length, { msg, errs });
    const token = process.env.INSTAGRAM_TOKEN; process.env.INSTAGRAM_TOKEN = ''; Object.assign(process.env, { YOUTUBE_CLIENT_ID: 'id', YOUTUBE_CLIENT_SECRET: 'cs', YOUTUBE_REFRESH_TOKEN: 'rt' }); await p.evaluate(() => Auto.panel());
    await p.uncheck('#apIg'); await p.check('#apYt'); await p.click('#apSave'); await p.waitForFunction(() => $('#apMsg').textContent === 'Saved.'); const kept = !(await p.isChecked('#apIg')) && await p.isChecked('#apYt') && await p.isEnabled('#apOn'); if (process.env.SHOT) await (await p.$('#autoBox')).screenshot({ path: process.env.SHOT });
    msg = await press('tip'); ok('Instagram unticked: Post now goes to YouTube only', kept && msg === 'Posted to YouTube.' && yts.length === 3 && posts.length === n + 2 && !errs.length, { kept, msg, errs }); process.env.INSTAGRAM_TOKEN = token; await br.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('  ✗', e.stack); process.exit(1); });
