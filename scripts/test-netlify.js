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
  const sw = await sweep.handler();
  ok(sw.statusCode === 200 && sweep.config && /\*/.test(sweep.config.schedule), 'the scheduled cycle sweep runs', sw);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
