// Server owners: an admin makes a player the owner of a server; the owner renames it, manages its code, mutes its
// players, deletes chat messages and runs its tournaments, and can do none of that on another server or on the admin
// routes. Drives the real API in-process with in-memory storage. Run: node scripts/test-server-owner.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY;
process.env.ADMIN_KEY = 'k';
const handler = require('../lib/app');
let failed = 0, passed = 0;
const ok = (name, cond, got) => { if (cond) { passed++; console.log('  ✓', name); } else { failed++; console.log('  ✗', name, '\n      got:', JSON.stringify(got)); } };
function call(route, body, who) {
  return new Promise((resolve) => {
    const req = { method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body };
    const res = { setHeader() {}, writeHead(code) { this.code = code; }, end(b) { let j = {}; try { j = JSON.parse(b); } catch {} resolve({ status: this.code, ...j }); } };
    handler(req, res);
  });
}
const su = async (n, server) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n, server }); return { name: r.name, token: r.token }; };
const tc = { base: 300, inc: 0 };
(async () => {
  const adm = await su('boss'); await call('admin_claim', { key: 'k' }, adm);
  const p1 = await su('oneplayer');                                    // on Server 1
  const mk = await call('admin_server_new', { name: 'Club' }, adm);
  const code = (await call('admin_servers', {}, adm)).servers.find((x) => x.id === mk.id).code;
  const own = await su('olivia', code), pl = await su('pete', code), pl2 = await su('quinn', code);

  console.log('making an owner');
  ok('a player cannot make an owner', (await call('admin_server_edit', { id: mk.id, owner: 'pete' }, pl)).status === 403, null);
  ok('a player on another server cannot be its owner', /not on this server/.test((await call('admin_server_edit', { id: mk.id, owner: 'oneplayer' }, adm)).error || ''), null);
  ok('an admin makes olivia the owner', (await call('admin_server_edit', { id: mk.id, owner: 'olivia' }, adm)).ok === true, null);
  ok('the admin list shows the owner', (await call('admin_servers', {}, adm)).servers.find((x) => x.id === mk.id).owner === 'olivia', null);
  ok('olivia is told she owns it', (await call('me', {}, own)).user.owner === true, null);
  ok('a player is not', !(await call('me', {}, pl)).user.owner, null);

  console.log('what an owner can do');
  let r = await call('owner_server', {}, own);
  ok('she sees her server and its players', r.server && r.server.id === mk.id && r.players.map((x) => x.name).sort().join() === 'pete,quinn', r);
  ok('a player cannot open the owner page', (await call('owner_server', {}, pl)).status === 403, null);
  r = await call('owner_server_edit', { name: 'Olivia Club' }, own);
  ok('she renames it', r.ok && (await call('admin_servers', {}, adm)).servers.find((x) => x.id === mk.id).name === 'Olivia Club', r);
  r = await call('owner_server_edit', { code: 'new' }, own);
  ok('she makes a new join code', r.ok && r.server.code && r.server.code !== code, r);
  ok('a player cannot change it', (await call('owner_server_edit', { name: 'Hacked' }, pl)).status === 403, null);
  ok('she mutes a player on her server', (await call('owner_mute', { name: 'pete', muted: true }, own)).ok === true, null);
  ok('muted, pete cannot chat', (await call('chat_send', { text: 'hi' }, pl)).status >= 400, null);
  ok('she unmutes him', (await call('owner_mute', { name: 'pete', muted: false }, own)).ok === true, null);
  ok('she cannot mute a player on another server', (await call('owner_mute', { name: 'oneplayer', muted: true }, own)).status === 404, null);
  ok('she cannot mute an admin', (await call('owner_mute', { name: 'boss', muted: true }, own)).status === 404, null);
  await call('chat_send', { text: 'rude message' }, pl2);
  const msg = ((await call('me', {}, own)).chat || []).find((m) => m.text === 'rude message');
  ok('she deletes a player\'s lobby message', msg && (await call('chat_delete', { id: msg.id }, own)).ok && !((await call('me', {}, own)).chat || []).some((m) => m.text === 'rude message'), msg);

  console.log('tournaments on her server');
  const t = (await call('tour_create', { name: 'Pete cup', tc, cfg: { kind: 'ko' }, join: true }, pl)).tour;
  await call('tour_join', { id: t.id }, pl2);
  ok('tour_get tells her she can run it', (await call('tour_get', { id: t.id }, own)).admin === true, null);
  ok('she adds a player', (await call('tour_add', { id: t.id, name: 'olivia' }, own)).status !== 403, null);
  r = await call('tour_start', { id: t.id }, own);
  ok('she starts a tournament someone else organized', r.tour && r.tour.started && r.tour.phase !== 'signup', r);
  const fx = [...(r.tour.groups || []).flatMap((g) => g.fixtures), ...((r.tour.ko && r.tour.ko.rounds) || []).flat()].find((f) => f.a && f.b && !f.res);
  ok('she sets a result', (await call('tour_award', { id: t.id, fx: fx.id, res: 'a' }, own)).tour, null);
  ok('a player who is not the organizer cannot', (await call('tour_award', { id: t.id, fx: fx.id, res: 'b' }, pl2)).status === 403, null);
  ok('she can delete a running tournament', (await call('tour_delete', { id: t.id }, own)).ok, null);

  console.log('what an owner cannot do');
  for (const rt of ['admin_servers', 'admin_overview', 'admin_mute', 'admin_unban', 'admin_delete', 'admin_server_edit', 'admin_move', 'admin_clear_chat'])
    ok(`no admin route: ${rt}`, (await call(rt, { id: '1', name: 'pete', muted: true }, own)).status === 403, null);
  await call('admin_move', { name: 'olivia', to: '1' }, adm);                 // moved to Server 1: owner powers stay with her server
  ok('on another server she is not an owner', (await call('owner_server', {}, own)).status === 403 && !(await call('me', {}, own)).user.owner, null);
  ok('and cannot mute players there', (await call('owner_mute', { name: 'oneplayer', muted: true }, own)).status === 403, null);
  ok('an admin removes the owner', (await call('admin_server_edit', { id: mk.id, owner: '' }, adm)).ok && !(await call('admin_servers', {}, adm)).servers.find((x) => x.id === mk.id).owner, null);

  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
