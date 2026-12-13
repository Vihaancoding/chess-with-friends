// Gold names for a month after the move: accounts from before the move join the list on their first check-in; 'me' sends it until it ends.
const realNow = Date.now; let off = 0; Date.now = () => realNow() + off;
const handler = require('../lib/app');
let pass = 0, fail = 0;
const ok = (n, c, g) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (c ? '' : '  got: ' + JSON.stringify(g).slice(0, 200))); };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body: body || {} }, { setHeader() {}, writeHead(c) { this.code = c; }, end(b) { resolve({ status: this.code, ...(b ? JSON.parse(b) : {}) }); } }));
const mk = async (n) => { const r = await call('signup', { email: n + '@example.com', password: 'password123', username: n }); return { name: n, token: r.token || (r.user && r.user.token) }; };
const at = (y, m, d) => { off = Date.UTC(y, m, d) - realNow(); };
(async () => {
  at(2026, 11, 10);
  const a = await mk('oldie'), b = await mk('oldtwo');
  at(2026, 11, 20); const c = await mk('newbie');
  let r = await call('me', {}, a);
  ok('an account from before the move gets a gold name on check-in', r.status === 200 && r.gold.includes('oldie'), r.gold);
  r = await call('me', {}, a); ok('only once', r.gold.filter((n) => n === 'oldie').length === 1, r.gold);
  r = await call('me', {}, c);
  ok('a new account does not, but sees the others', !r.gold.includes('newbie') && r.gold.includes('oldie'), r.gold);
  ok('someone who has not checked in yet is not on it', !r.gold.includes('oldtwo'), r.gold);
  await call('me', {}, b); r = await call('me', {}, c); ok('and joins when they do', r.gold.includes('oldtwo'), r.gold);
  at(2027, 0, 16);
  r = await call('me', {}, a); ok('after 15 January the gold is gone', r.status === 200 && Array.isArray(r.gold) && r.gold.length === 0, r.gold);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
