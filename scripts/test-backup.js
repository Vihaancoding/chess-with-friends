// Backups (lib/backup.js), the admin panel for them and scripts/restore-backup.js, against a fake Supabase.
// Run: node scripts/test-backup.js (needs Playwright)
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), { execFile } = require('child_process');
const { chromium } = require('playwright');
let failed = 0, passed = 0; const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const db = new Map(), files = new Map(); let bucket = null, down = 0, upBad = 0, ups = 0, kvBad = false, noKey = 0;
const fake = http.createServer((q, s) => {
  const b = []; q.on('data', (c) => b.push(c)); q.on('end', () => {
    const raw = Buffer.concat(b), u = new URL(q.url, 'http://x'), P = u.searchParams, m = q.method, p = u.pathname, say = (c, j, h) => { s.writeHead(c, h || { 'Content-Type': 'application/json' }); s.end(Buffer.isBuffer(j) ? j : j === undefined ? '' : JSON.stringify(j)); };
    if (P.get('token') === 't') return say(200, files.get(p.split('/').pop()), { 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="${P.get('download')}"` });
    if (q.headers.apikey !== 'k') { noKey++; return say(401, { message: 'no key' }); }
    const body = /json/.test(q.headers['content-type'] || '') && raw.length ? JSON.parse(raw) : null;
    if (p === '/storage/v1/bucket') { if (bucket) return say(400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' }); bucket = body; return say(200, { name: body.id }); }
    if (p === '/storage/v1/bucket/backups') return say(200, bucket);
    if (p === '/storage/v1/object/list/backups') return say(200, [...files].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(body.offset || 0, (body.offset || 0) + body.limit).map(([name, f]) => ({ name, metadata: { size: f.length } })));
    if (p.startsWith('/storage/v1/object/sign/')) return say(200, { signedURL: '/object/sign/backups/' + p.split('/').pop() + '?token=t' });
    if (p === '/storage/v1/object/backups' && m === 'DELETE') { body.prefixes.forEach((n) => files.delete(n)); return say(200, []); }
    if (p.startsWith('/storage/v1/object/backups/')) { if (upBad && ++ups >= upBad) return say(500, { message: 'storage is full' }); if (files.has(p.split('/').pop())) return say(400, { message: 'Duplicate' }); files.set(p.split('/').pop(), raw); return say(200, {}); }
    if (p !== '/rest/v1/kv') return say(404, { message: p }); if (kvBad && P.get('key') === 'eq.backup') return say(500, { message: 'status unreadable' });
    const key = P.get('key') || '', live = (k) => ({ key: k, ...db.get(k) });
    if (m === 'GET' && P.get('order')) { if (down > 0) { down--; return say(500, { message: 'busy' }); } const after = key.slice(3); return say(200, [...db.keys()].sort().filter((k) => !key || k > after).slice(0, Math.min(+P.get('limit'), 150)).map(live)); }   // the database's own cap can be below what was asked
    if (m === 'GET') return say(200, (key.startsWith('eq.') ? [key.slice(3)] : (key.slice(4, -1).match(/"(?:[^"\\]|\\.)*"/g) || []).map((k) => JSON.parse(k))).filter((k) => db.has(k)).map(live));
    if (m === 'POST') { for (const r of [].concat(body)) { if (db.has(r.key) && !/merge/.test(q.headers.prefer || '')) return say(409, {}); db.set(r.key, { value: r.value, expires_at: r.expires_at }); } return say(201); }
    const k = key.slice(3), c = db.get(k);
    if (m === 'PATCH') { const vf = P.get('value->>v'); if (!c || P.get('expires_at') || (vf === 'is.null' ? c.value.v != null : vf && String(c.value.v) !== vf.slice(3))) return say(200, []); db.set(k, { value: body.value, expires_at: body.expires_at }); return say(200, [{ key: k }]); }
    if (m === 'DELETE') { db.delete(k); return say(204); }
  });
});
const read = (n) => zlib.gunzipSync(files.get(n)).toString().trim().split('\n').map((l) => JSON.parse(l));
(async () => {
  await new Promise((r) => fake.listen(0, r)); const SB = `http://localhost:${fake.address().port}`, PORT = 5200 + Math.floor(Math.random() * 90);
  Object.assign(process.env, { SUPABASE_URL: SB, SUPABASE_SERVICE_KEY: 'k', PORT: String(PORT), ADMIN_KEY: 'k', NO_CYCLE_SWEEP: '1', STORE_CACHE: '0' });
  const log = console.log, err = console.error; console.log = () => {}; require('../server.js'); console.log = log;
  const app = require('../lib/app'), { keep } = require('../lib/backup'), today = new Date().toISOString().slice(0, 10), gzs = () => [...files.keys()].filter((f) => /\.gz$/.test(f)).sort().reverse(); let N = '';
  const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const ann = await su('ann'); await api('admin_claim', { key: 'k' }, ann); db.set('areq:ok:bob@x.io', { value: { srv: '1' }, expires_at: null }); const bob = await su('bob');   // with a database, joining takes a code or an approval

  const days = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 11, 23) - i * 86400e3).toISOString().slice(0, 10)), k = [...keep(days)];
  ok('keeps 7 days, then one a week for 4 weeks', k.length === 11 && k.slice(0, 7).join() === days.slice(0, 7).join() && k.slice(7).every((d, i) => d === days[7 + i * 7]), k);
  ok('weekly copies: five weeks of them, and after a long gap the newest 3', keep(days.filter((_, i) => i % 7 === 0)).size === 5 && keep([days[0], ...days.slice(50)]).size === 3);
  ok('two on one day: the newest once there are enough', keep([days[0] + '-2', days[0] + '-1', ...days.slice(1, 9)]).has(days[0] + '-1') && !keep([days[0], days[1], days[2], days[3] + '-2', days[3] + '-1']).has(days[3] + '-1'));

  for (let i = 0; i < 700; i++) db.set(`game:${i} "ü",(x)&=%`, { value: { i, t: 'ab'.repeat(20) }, expires_at: i % 7 ? null : '2020-01-01T00:00:00Z' });
  down = 2; console.error = () => {};
  ok('the timer makes a copy when there is none', await app.backupTick() === true && gzs().length === 1 && gzs()[0].startsWith(today) && files.size === 2, [...files.keys()]); N = gzs()[0];
  const rows = read(N), have = new Set(rows.map((r) => r.key));
  ok('every row is in it once, also after the database stumbled', rows.length === have.size && [...db].every(([q, r]) => q === 'backup' || have.has(q) === !(r.expires_at && new Date(r.expires_at) < new Date())), rows.length);
  ok('the bucket is private', bucket.public === false);
  ok('not again the same day', await app.backupTick() === false);

  for (const d of days.slice(1, 40).map((_, i) => new Date(Date.now() - (i + 1) * 86400e3).toISOString().slice(0, 10))) { files.set(d + '-120000.1.gz', Buffer.from('x')); files.set(d + '-120000.done.json', Buffer.from('{}')); }
  files.set(today + '-000001.1.gz', Buffer.from('half'));                      // cut short: no done file
  const next = () => new Promise((x) => setTimeout(x, 1100));                  // names go by the second
  const wait = async () => { for (let i = 0; i < 100; i++) { const r = await api('admin_backup', {}, ann); if (r.busy == null) return r; await new Promise((x) => setTimeout(x, 100)); } };
  const gone = [...db].filter(([q]) => q.startsWith('game:')); gone.forEach(([q]) => db.delete(q)); ok('a copy that was cut short is not offered', !(await wait()).list.some((f) => /000001/.test(f.name))); await next(); await api('admin_backup', { now: 1 }, ann); let r = await wait();
  ok('a copy that is much smaller warns, and no old one is removed', r.shrunk && gzs().length === 41 && files.has(N) && !files.has(today + '-000001.1.gz'), { s: r.shrunk, n: gzs().length });
  gone.forEach(([q, v]) => db.set(q, v)); await next(); await api('admin_backup', { now: 1 }, ann); r = await wait();
  ok('after a normal one, old copies go', !r.shrunk && r.list.length >= 11 && r.list.length <= 13 && gzs().length === r.list.length && files.size === 2 * r.list.length, [r.list.length, files.size]); N = gzs()[0]; const L = r.list.length;
  const good = files.get(N); await next(); upBad = 2; await api('admin_backup', { now: 1 }, ann); r = await wait(); upBad = 0;   // the data goes up, the done file does not
  ok('a failed copy says why, and the last good one is still known', /storage is full/.test(r.err) && r.last && files.get(N) === good && r.list.length === L && r.list[0].name === N, r);
  kvBad = true; await api('admin_backup', { now: 1 }, ann); await new Promise((x) => setTimeout(x, 300)); r = await wait(); kvBad = false; ok('the status cannot be read: it says so, and what it said is not lost', /status unreadable/.test(r.err) && !!db.get('backup').value.last, r.err);
  bucket.public = true; await api('admin_backup', { now: 1 }, ann); r = await wait(); bucket.public = false;
  ok('nothing is saved to a public bucket', /not private/.test(r.err) && files.get(N) === good, r.err);
  console.error = err;
  ok('only admins', (await api('admin_backup', {}, bob)).status === 403 && (await api('admin_backup', { link: N }, bob)).status === 403 && [401, 403].includes((await api('admin_backup', {})).status), await api('admin_backup', {}));
  ok('a link is only for a copy', (await api('admin_backup', { link: '../avatars/x' }, ann)).status === 400);

  console.log('admin page');
  const br = await chromium.launch(), p = await br.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: +process.env.DPR || 1 }); p.on('pageerror', (e) => ok('no page error', false, e.message)); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await p.addInitScript((x) => localStorage.setItem('chess:user', JSON.stringify(x)), ann); await p.goto(`http://localhost:${PORT}/?admin`); await p.waitForSelector('#navPlay'); await p.evaluate(() => enterAdmin('site')); await p.waitForSelector('#bakNow');
  ok('the panel shows the failure and the last copy', /Last copy/.test(await p.textContent('#bakBox')) && /last try failed/.test(await p.textContent('#bakBox')) && await p.locator('[data-bak]').count() === L);
  await p.click('#bakNow'); await p.waitForFunction(() => /^Last copy/.test(document.querySelector('#bakBox').textContent.trim()), null, { timeout: 10000 }); ok('Make a copy now', true); N = gzs()[0];
  if (process.env.SHOT) await (await p.$('#adBak')).screenshot({ path: process.env.SHOT });
  const [d] = await Promise.all([p.waitForEvent('download'), p.click(`[data-bak="${N}"]`)]), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bak-')), file = path.join(dir, 'c.gz'); await d.saveAs(file);
  ok('Download gives the file', fs.readFileSync(file).equals(files.get(N)) && d.suggestedFilename() === 'chess-' + N, d.suggestedFilename()); await br.close();

  console.log('putting it back');
  const back = (...a) => new Promise((done) => execFile(process.execPath, [path.join(__dirname, 'restore-backup.js'), file, ...a], (e, o, x) => done({ code: e ? e.code : 0, o: o + x })));
  const u = JSON.stringify(db.get('user:ann')), n0 = db.size; db.delete('user:ann'); db.set('user:bob', { value: { name: 'broken' }, expires_at: null }); db.set('later', { value: 1, expires_at: null });
  let o = await back(); ok('without --write it only looks', o.code === 0 && /Nothing was changed/.test(o.o) && / 1 are missing/.test(o.o) && !db.has('user:ann'), o);
  o = await back('--key', 'user:ann', '--write'); ok('one account comes back exactly, and nothing else is touched', JSON.stringify(db.get('user:ann')) === u && db.get('user:bob').value.name === 'broken', o);
  { const a = db.get('user:ann'); db.set('user:ann', { ...a, expires_at: '2020-01-01T00:00:00Z' }); o = await back('--key', 'user:ann', '--write'); ok('an expired row counts as missing and comes back alive', / 1 are missing/.test(o.o) && db.get('user:ann').expires_at === null, o); }
  for (const q of [...db.keys()]) if (q !== 'later') db.delete(q);
  o = await back('--write'); ok('everything comes back; what was made later stays', gone.every(([q, v]) => (v.expires_at ? !db.has(q) : JSON.stringify(db.get(q).value) === JSON.stringify(v.value))) && db.get('user:bob').value.name === 'bob' && db.has('later') && db.size <= n0 + 1, o);
  o = await back('--key'); ok('a missing word stops it', o.code === 2, o);
  ok('every request had the key', noKey === 0); fs.rmSync(dir, { recursive: true });
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log(e); process.exit(1); });
