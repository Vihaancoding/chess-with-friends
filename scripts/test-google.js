// Continue with Google on the server (lib/google.js): which tokens count, signing up, and accounts that already exist. Run: node scripts/test-google.js
process.env.SUPABASE_URL = ''; process.env.NO_CYCLE_SWEEP = '1';
const G = require('./fake-google'), handler = require('../lib/app'), store = require('../lib/store'), crypto = require('crypto');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body: body || {} }, { setHeader() {}, on() {}, writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b || '{}'); } catch {} resolve({ ...j, http: this.code }); } }));
(async () => {
  console.log('someone new');
  ok('the page is told Google is on', (await call('guest_status')).google === G.ID);
  const a = G.as('101', 'Ann.Lee@gmail.com', { given_name: 'Ann' }); let r = await call('google_in', a);
  ok('asked for a username, with an idea', r.need === 'name' && r.idea === 'Ann' && r.email === 'ann.lee@gmail.com' && r.code === false && !r.token, r);
  ok('the same username rules', (await call('google_up', { ...a, username: 'x' })).http === 400);
  r = await call('google_up', { ...a, username: 'ann', email: 'other@x.io' }); const ann = r; ok('the account is made, with Google\'s email and no recovery code', r.token && r.name === 'ann' && !r.recovery && (await store.get('user:ann')).email === 'ann.lee@gmail.com', r);
  ok('and it works', (await call('resume', { name: 'ann', token: r.token })).name === 'ann');
  r = await call('google_in', G.as('101', 'ann.lee@gmail.com')); ok('next time: straight in, the same account', r.name === 'ann' && r.token === ann.token, r);
  r = await call('google_in', G.as('101', 'new.address@gmail.com')); ok('also after the address at Google changed', r.name === 'ann', r);
  r = await call('google_up', { ...a, username: 'ann2' }); ok('pressing twice makes no second account', r.name === 'ann' && !(await store.get('user:ann2')), r);
  ok('a taken username says so', (await call('google_up', { ...G.as('102', 'two@gmail.com'), username: 'ANN' })).http === 409);
  ok('the idea is a free name', /^Ann\d+$/.test((await call('google_in', G.as('103', 'x@gmail.com', { given_name: 'Ann' }))).idea));
  ok('a name in other letters still gives one', /^player/.test((await call('google_in', G.as('104', 'y@gmail.com', { given_name: '安娜' }))).idea));
  ok('no password opens an account made with Google', (await call('login', { email: 'ann.lee@gmail.com', password: '' })).http === 401 && (await call('login', { email: 'ann.lee@gmail.com', password: 'password1' })).http === 401);
  ok('the token and the number stay private', !/gsub|"101"/.test(JSON.stringify([ann, await call('me', {}, ann), await call('profile', { name: 'ann' }, ann)])));

  console.log('tokens that do not count');
  const no = async (n, t) => { const x = await call('google_in', t); ok(n, x.http === 401 && !x.token && !x.need, x); }, S = '101', E = 'ann.lee@gmail.com', now = Math.floor(Date.now() / 1000);
  await no('made for another site', G.as(S, E, { aud: 'evil.apps.googleusercontent.com' })); await no('from someone else', G.as(S, E, { iss: 'https://evil.example' }));
  await no('too old', G.as(S, E, { exp: now - 1 })); await no('from the future', G.as(S, E, { iat: now + 4000, exp: now + 9000 })); await no('an address Google has not checked', G.as(S, E, { email_verified: false }));
  await no('signed with another key', G.as(S, E, {}, { key: G.other })); await no('an unknown key', G.as(S, E, {}, { head: { kid: 'nope' } }));
  await no('"no signature needed"', G.as(S, E, {}, { head: { alg: 'none' } })); await no('another kind of signature', G.as(S, E, {}, { head: { alg: 'HS256' } }));
  await no('a stolen token without its nonce', { token: a.token, nonce: crypto.randomBytes(24).toString('base64url') }); await no('without any nonce', { token: a.token });
  { const t = a.token.split('.'), p = JSON.parse(Buffer.from(t[1], 'base64url')); p.sub = '1'; await no('changed on the way', { nonce: a.nonce, token: [t[0], Buffer.from(JSON.stringify(p)).toString('base64url'), t[2]].join('.') }); }
  for (const t of ['', 'x', 'a.b.c', {}, null, 'x'.repeat(9000)]) { const x = await call('google_in', { token: t, nonce: a.nonce }); if (x.http !== 401) ok('rubbish', false, [t, x]); } ok('rubbish is refused quietly', true);
  ok('the other two routes check as well', (await call('google_up', { ...G.as('9', 'n@gmail.com', { aud: 'x' }), username: 'nine' })).http === 401 && (await call('google_link', { ...G.as('9', E, { aud: 'x' }), reset: true, password: 'password9' })).http === 401);
  ok("Google's keys are fetched once, not per sign-in", G.asked === 1, G.asked);

  console.log('an account with that email is there already');
  const bob = await call('signup', { email: 'bob@gmail.com', password: 'password1', username: 'bob' }), gb = G.as('201', 'bob@gmail.com');
  r = await call('google_in', gb); ok('not opened straight away', r.need === 'link' && r.canReset && !r.token, r);
  ok('a wrong password does not connect it', (await call('google_link', { ...gb, password: 'nope1234' })).http === 401 && (await call('google_in', gb)).need === 'link');
  r = await call('google_link', { ...gb, password: 'password1' }); ok('the right one does', r.name === 'bob' && r.token === bob.token, r);
  ok('from then on Google is enough, and the password still works', (await call('google_in', gb)).name === 'bob' && (await call('login', { email: 'bob@gmail.com', password: 'password1' })).name === 'bob');
  const bad = await call('signup', { email: 'vic@gmail.com', password: 'stranger1', username: 'vic' }), gv = G.as('301', 'vic@gmail.com');   // made by a stranger with somebody's address
  r = await call('google_link', { ...gv, reset: true, password: 'mine12345' }); ok('a new password: in, with a new recovery code', r.name === 'vic' && r.recovery && r.token !== bad.token, r);
  ok('and the stranger is out: session, password and recovery code', (await call('resume', { name: 'vic', token: bad.token })).http === 401 && (await call('login', { email: 'vic@gmail.com', password: 'stranger1' })).http === 401 && (await call('recover', { email: 'vic@gmail.com', code: bad.recovery, password: 'stranger2' })).http === 401);
  await call('signup', { email: 'joe@yahoo.com', password: 'password1', username: 'joe' }); const gj = G.as('401', 'joe@yahoo.com');
  r = await call('google_in', gj); ok('an address Google does not run: only the password counts', r.need === 'link' && !r.canReset && (await call('google_link', { ...gj, reset: true, password: 'mine12345' })).http === 403, r);
  for (let i = 0; i < 9; i++) r = await call('google_link', { ...gj, password: 'guess' + i + 'xxx' }); ok('guessing is cut off', r.http === 429, r);

  console.log('the rest');
  const u = await store.get('user:ann'); await store.del('user:ann'); await store.del('email:' + u.email); await call('signup', { email: 'z@x.io', password: 'password1', username: 'ann' });
  r = await call('google_in', G.as('101', 'ann.lee@gmail.com')); ok('someone who took over a deleted name is not opened with the old Google account', r.need === 'name', r);
  process.env.CLOSED_SERVER1 = '1'; r = await call('google_in', G.as('501', 'new@gmail.com')); ok('a closed site asks for the server code here too', r.code === true && (await call('google_up', { ...G.as('501', 'new@gmail.com'), username: 'newone' })).http === 400, r);
  process.env.GOOGLE_CLIENT_ID = ''; ok('not set up: no button, no routes', !(await call('guest_status')).google && (await call('google_in', gb)).http === 404);
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
