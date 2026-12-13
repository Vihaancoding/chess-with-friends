// "We moved" thank-you: accounts made before the move claim a Pioneer flag once; 'me' lists the flags.
const realNow = Date.now; let off = 0; Date.now = () => realNow() + off;
const handler = require('../lib/app');
let pass = 0, fail = 0;
const ok = (n, c, g) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (c ? '' : '  got: ' + JSON.stringify(g).slice(0, 200))); };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body: body || {} }, { setHeader() {}, writeHead(c) { this.code = c; }, end(b) { resolve({ status: this.code, ...(b ? JSON.parse(b) : {}) }); } }));
const mk = async (n) => { const r = await call('signup', { email: n + '@example.com', password: 'password123', username: n }); return { name: n, token: r.token || (r.user && r.user.token) }; };
(async () => {
  off = Date.UTC(2026, 11, 10) - realNow();                    // before the move
  const a = await mk('oldie'), b = await mk('oldtwo');
  let r = await call('pioneer_claim', {}, a);
  ok('an account from before the move can claim', r.status === 200 && r.pio.includes('oldie'), r);
  r = await call('pioneer_claim', {}, a);
  ok('claiming twice keeps one entry', r.status === 200 && r.pio.filter((n) => n === 'oldie').length === 1, r);
  r = await call('me', {}, b);
  ok("'me' lists the flags for everyone", r.status === 200 && Array.isArray(r.pio) && r.pio.includes('oldie') && !r.pio.includes('oldtwo'), r.pio);
  off = Date.UTC(2026, 11, 20) - realNow();                    // after the move
  const c = await mk('newbie');
  r = await call('pioneer_claim', {}, c);
  ok('an account made after the move cannot claim', r.status === 403, r);
  r = await call('pioneer_claim', {}, { name: 'oldie', token: 'bad' });
  ok('needs a real login', r.status === 401, r.status);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
