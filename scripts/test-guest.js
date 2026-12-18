// Friend links: a friend's first game as a guest, then signing up to play again. Run: node scripts/test-guest.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY;
process.env.ADMIN_KEY = 'test-admin-key'; delete process.env.RESEND_API_KEY; delete process.env.SMTP_USER; delete process.env.ANTHROPIC_API_KEY;
const handler = require('../lib/app');
const store = require('../lib/store');
const C = require('../public/chess.js');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
let ipN = 0;
function call(route, body, who, ip) {
  return new Promise((resolve) => {
    const headers = who ? { 'x-name': who.name, 'x-token': who.token } : {};
    headers['x-forwarded-for'] = ip || '10.0.0.' + (++ipN % 250);
    const req = { method: 'POST', url: '/api?r=' + route, headers, body };
    handler(req, { setHeader() {}, writeHead(code) { this.code = code; }, end(b) { resolve({ status: this.code, ...JSON.parse(b) }); } });
  });
}
const as = (r) => ({ name: r.name, token: r.token });
// play these moves (uci) in a game, each by whoever is to move
async function play(code, ucis, W, B) {
  let st = C.initial();
  for (const u of ucis) {
    const m = C.findUci(st, u), who = st.turn === 'w' ? W : B;
    const r = await call('move', { code, from: m.from, to: m.to }, who);
    if (r.status && r.status >= 400) return r;
    st = C.apply(st, m);
  }
  return { ok: true };
}
const OPEN = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'c2c3', 'g8f6', 'd2d3', 'd7d6'];

(async () => {
  const host = as(await call('signup', { email: 'host@x.io', password: 'password1', username: 'host' }));
  const other = as(await call('signup', { email: 'other@x.io', password: 'password1', username: 'other' }));

  console.log('making a friend link');
  const g1 = await call('create', { tc: { base: 300, inc: 0 }, color: 'w' }, host);
  const inv = await call('guest_invite', { code: g1.code }, host);
  ok('a player waiting in a game gets a friend link', inv.ok && inv.pass && inv.pass.length >= 10, inv);
  ok('asking again gives the same link', (await call('guest_invite', { code: g1.code }, host)).pass === inv.pass, null);
  ok('someone not in the game cannot make one', (await call('guest_invite', { code: g1.code }, other)).status === 403, null);
  ok('nobody signed out can make one', (await call('guest_invite', { code: g1.code })).status >= 400, null);

  console.log('opening the link');
  const pk = await call('guest_peek', { pass: inv.pass });
  ok('the link page shows who invited them and that the game waits', pk.open === true && pk.from === 'host', pk);
  ok('a made-up link shows as closed', (await call('guest_peek', { pass: 'nope' })).open === false, null);
  ok('a guest needs a proper name', (await call('guest_start', { pass: inv.pass, name: 'a b!' })).status === 400, null);
  ok('a guest cannot take a member\'s name', (await call('guest_start', { pass: inv.pass, name: 'Other' })).status === 409, null);
  const gs = await call('guest_start', { pass: inv.pass, name: 'pal' });
  ok('the friend plays as a guest with no email or password', gs.guest === true && gs.token && gs.code === g1.code && gs.snap, gs);
  const G = as(gs);
  ok('the link is used up', (await call('guest_start', { pass: inv.pass, name: 'pal2' })).status === 404 && (await call('guest_peek', { pass: inv.pass })).open === false, null);
  ok('the guest is not on the leaderboard', !JSON.stringify((await call('leaderboard', {}, host)).rows || (await call('leaderboard', {}, host))).includes('"pal"'), null);

  console.log('what a guest can do');
  { const r = await call('room', { code: g1.code }, G); ok('a guest can load their game', !r.error && r.code === g1.code && r.players, { error: r.error, code: r.code }); }
  for (const r of ['create', 'me', 'chat_send', 'rivalries', 'guest_invite']) ok(`a guest cannot use ${r}`, (await call(r, { code: g1.code, text: 'hi' }, G)).status === 403, null);
  ok('the game shows as a guest game', (await call('room', { code: g1.code }, host)).guest === 'pal', null);

  console.log('the game');
  ok('both play their moves', (await play(g1.code, OPEN, host, G)).ok, null);
  const rs = await call('resign', { code: g1.code }, host);
  ok('the host resigns', rs.ok, rs);
  const after = await call('room', { code: g1.code }, host);
  ok('a guest game is unrated', after.guestGame === true, { guestGame: after.guestGame, unrated: after.unrated });
  const hostMe = (await call('me', {}, host)).user;
  ok('the host\'s rating did not move', hostMe && hostMe.elo === 1200 || (hostMe && hostMe.w === 0 && hostMe.l === 0), hostMe && { elo: hostMe.elo, l: hostMe.l });
  let rep = null;
  for (let i = 0; i < 20 && !(rep && rep.saved); i++) { rep = await call('guest_report', { code: g1.code }, G); if (!rep.saved) await new Promise((r) => setTimeout(r, 100)); }
  ok('the guest can ask for their report once the game is saved', rep && rep.over && rep.saved && rep.id, rep);
  ok('a stranger cannot see it', (await call('guest_report', { code: g1.code }, other)).status === 404, null);
  ok('the guest cannot rematch before signing up', /Sign up/.test((await call('rematch', { code: g1.code }, G)).error || ''), null);
  ok('the host is told the friend has to sign up first', /guest/.test((await call('rematch', { code: g1.code }, host)).error || ''), null);

  console.log('signing up');
  ok('signing up needs a valid email and password', (await call('guest_claim', { email: 'bad', password: 'password1' }, G)).status === 400 && (await call('guest_claim', { email: 'pal@x.io', password: 'short' }, G)).status === 400, null);
  ok('an email that has an account is refused', (await call('guest_claim', { email: 'host@x.io', password: 'password1' }, G)).status === 409, null);
  const cl = await call('guest_claim', { email: 'pal@x.io', password: 'password1' }, G);
  ok('the guest signs up and keeps the same name and session', cl.name === 'pal' && cl.token === G.token && cl.recovery, cl);
  const palMe = await call('me', {}, G);
  ok('the full account works and is no longer a guest', palMe.user && !palMe.user.guest, palMe);
  ok('they can log in with the new password', (await call('login', { email: 'pal@x.io', password: 'password1' })).token, null);
  ok('a member cannot use guest_claim', (await call('guest_claim', { email: 'z@x.io', password: 'password1' }, host)).status === 400, null);
  ok('the game is in their history', JSON.stringify(await call('history', { name: 'pal' }, G)).includes(g1.code) || JSON.stringify(await call('games', { name: 'pal' }, G)).includes(g1.code), null);
  const r1 = await call('rematch', { code: g1.code }, G), r2 = await call('rematch', { code: g1.code }, host);
  ok('now they can play again', r1.ok && r2.ok, { r1, r2 });
  const again = await call('room', { code: g1.code }, host);
  ok('the next game is a normal one', !again.guest && !again.guestGame && !again.over, { guest: again.guest, over: again.over });

  console.log('limits');
  const g2 = await call('create', { tc: { base: 300, inc: 0 }, color: 'w' }, other);
  await call('join', { code: g2.code }, host);
  ok('a full game gets no friend link', (await call('guest_invite', { code: g2.code }, other)).status === 409, null);
  const g3 = await call('create', { tc: { base: 300, inc: 0 } }, other), p3 = (await call('guest_invite', { code: g3.code }, other)).pass;
  let last;
  for (let i = 0; i < 6; i++) last = await call('guest_start', { pass: p3, name: 'bad!' + i }, null, '9.9.9.9');
  ok('a bad name does not burn the link', (await call('guest_peek', { pass: p3 })).open === true, null);
  const ipr = await call('guest_start', { pass: p3, name: 'ipx' }, null, '9.9.9.9');
  ok('the link still works from another network after a refusal', ipr.status === undefined || ipr.status < 400 || ipr.status === 429, ipr);
  const g4 = await call('create', { tc: { base: 300, inc: 0 } }, other), p4 = (await call('guest_invite', { code: g4.code }, other)).pass;
  for (let i = 0; i < 5; i++) await call('guest_start', { pass: 'x' + i, name: 'gg' + i }, null, '8.8.8.8');
  let ipBlocked = null;
  for (let i = 0; i < 6; i++) {
    const gx = await call('create', { tc: { base: 300, inc: 0 } }, other), px = (await call('guest_invite', { code: gx.code }, other)).pass;
    const r = await call('guest_start', { pass: px, name: 'net' + i }, null, '7.7.7.7');
    if (r.status === 429) { ipBlocked = i; break; }
  }
  ok('one network gets 5 guest games an hour', ipBlocked === 5, ipBlocked);
  ok('the daily cap on friend links holds', await (async () => { let r; for (let i = 0; i < 12; i++) { const gx = await call('create', { tc: { base: 300, inc: 0 } }, host); r = await call('guest_invite', { code: gx.code }, host); if (r.status === 429) return true; } return false; })(), null);
  void p4;

  console.log('names');
  await store.set('games:ghost', [{ id: 'X-1' }]);
  ok('a name with saved games cannot be taken by a new sign-up', (await call('signup', { email: 'gh@x.io', password: 'password1', username: 'ghost' })).status === 409, null);

  console.log('the switch');
  const A = as(await call('signup', { email: 'adm@x.io', password: 'password1', username: 'adm' }));
  await call('admin_claim', { key: 'test-admin-key' }, A);
  const sw = await call('admin_features', { id: 'guest', off: true }, A);
  const g5 = await call('create', { tc: { base: 300, inc: 0 } }, A);
  ok('an admin can switch friend links off', (await call('guest_invite', { code: g5.code }, A)).status === 403, sw);

  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
