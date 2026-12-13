// The Netlify Function adapter (netlify/functions/api.js) runs lib/app.js correctly: JSON routes, auth headers,
// gzip as base64, the /d/ share page through the redirect, and the scheduled cycle sweep.
const fn = require('../netlify/functions/api.js');
const sweep = require('../netlify/functions/cycle-sweep.js');
const zlib = require('zlib');
let pass = 0, fail = 0;
const ok = (c, m, g) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m + (c ? '' : '  got: ' + JSON.stringify(g).slice(0, 300))); };
const body = (r) => { const b = r.isBase64Encoded ? Buffer.from(r.body, 'base64') : Buffer.from(r.body); return JSON.parse((r.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(b) : b).toString()); };
const call = (route, b, who, extra = {}) => fn.handler({ httpMethod: 'POST', path: '/api', rawQuery: 'r=' + route, headers: { 'Content-Type': 'application/json', ...(who ? { 'X-Name': who.name, 'X-Token': who.token } : {}), ...extra }, body: JSON.stringify(b || {}), isBase64Encoded: false });
(async () => {
  ok(process.env.SERVERLESS === '1', 'marks the process as serverless');
  const s = await call('signup', { email: 'nf@example.com', password: 'password123', username: 'netfly' });
  const u = body(s);
  ok(s.statusCode === 200 && u.token, 'signup works through the adapter', { code: s.statusCode, u });
  const me = await call('me', {}, { name: 'netfly', token: u.token });
  ok(me.statusCode === 200 && body(me).user.name === 'netfly', 'auth headers reach the app (me)', body(me));
  const bad = await call('me', {}, { name: 'netfly', token: 'nope' });
  ok(bad.statusCode === 401, 'a bad token is refused', bad.statusCode);
  const big = await call('me', {}, { name: 'netfly', token: u.token }, { 'Accept-Encoding': 'gzip' });
  ok(big.statusCode === 200 && (big.headers['content-encoding'] !== 'gzip' || big.isBase64Encoded), 'gzip bodies are sent as base64', big.headers);
  const b64 = await fn.handler({ httpMethod: 'POST', path: '/api', rawQuery: 'r=me', headers: { 'x-name': 'netfly', 'x-token': u.token }, body: Buffer.from('{}').toString('base64'), isBase64Encoded: true });
  ok(b64.statusCode === 200, 'base64 request bodies are decoded', b64.statusCode);
  const viaFn = await fn.handler({ httpMethod: 'POST', path: '/.netlify/functions/api', queryStringParameters: { r: 'me' }, headers: { 'x-name': 'netfly', 'x-token': u.token }, body: '{}' });
  ok(viaFn.statusCode === 200, 'works when Netlify passes the function path and parsed query', viaFn.statusCode);
  const dmg = await fn.handler({ httpMethod: 'GET', path: '/d/ABCDE-zz', queryStringParameters: { r: 'damage_page', p: 'ABCDE-zz' }, headers: {}, body: null });
  ok(dmg.statusCode === 404 && /Not found/.test(dmg.body), 'the share page path reaches the app (unknown id is 404)', dmg);
  // unchanged answers (lib/app.js x-have / x-v): an empty 204 that keeps its headers through the adapter
  const who = { name: 'netfly', token: u.token };
  const t1 = await call('wc_get', {}, who, { 'x-have': '' }), tag = t1.headers['x-v'];
  const t2 = await call('wc_get', {}, who, { 'x-have': tag });
  ok(t1.statusCode === 200 && tag && t2.statusCode === 204 && t2.headers['x-v'] === tag && /^\d+$/.test(t2.headers['x-now'] || '') && !t2.body, 'a same answer is an empty 204 with x-v and x-now', { t2, tag });
  ok(t1.statusCode === 200 && !('content-length' in t1.headers) && body(t1).cfg, 'Content-Length is left to Netlify; the body is intact', t1.headers);
  ok((await call('wc_get', {}, who, { 'x-have': 'xxxxxxxxxxxx' })).statusCode === 200, 'a stale tag gets the full answer');
  // profile pictures: ETag, 304
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAAABJRU5ErkJggg==';
  const set = body(await call('avatar_set', { img: PNG }, who));
  const get = (h) => fn.handler({ httpMethod: 'GET', path: '/api', rawQuery: 'r=avatar&n=netfly', headers: h || {}, body: null });
  const a1 = await get();
  ok(a1.statusCode === 200 && a1.isBase64Encoded && Buffer.from(a1.body, 'base64').equals(Buffer.from(PNG.split(',')[1], 'base64')) && a1.headers.etag === `"a${set.at}"`, 'a picture: binary body and its version as ETag', a1.headers);
  const a2 = await get({ 'If-None-Match': a1.headers.etag });
  ok(a2.statusCode === 304 && !a2.body && a2.headers.etag === a1.headers.etag, 'the browser has it: 304, no body', a2);
  {   // no held heartbeats on a serverless host: sync with w answers at once, without lp
    const g = body(await call('create', { tc: { base: 300, inc: 0 }, color: 'w' }, who)), t0 = Date.now();
    const r = body(await call('sync', { code: g.code, v: g.snap.v || 0, w: 1 }, who));
    ok(!require('../lib/realtime').canWait && !r.lp && !r.full && Date.now() - t0 < 2000, 'long-poll heartbeats are off (SERVERLESS)', { r, ms: Date.now() - t0 });
  }
  const sw = await sweep.handler();
  ok(sw.statusCode === 200 && sweep.config && /\*/.test(sweep.config.schedule), 'the scheduled cycle sweep runs', sw);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
