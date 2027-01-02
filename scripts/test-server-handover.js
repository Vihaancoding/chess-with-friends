// Server handover: an admin makes a server for someone else, the first person to sign up with its code owns it, and the
// admin is on none of its lists, even while looking inside. In-process, in-memory storage. Run: node scripts/test-server-handover.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY;
process.env.ADMIN_KEY = 'k';
const handler = require('../lib/app');
let failed = 0, passed = 0;
const ok = (name, cond, got) => { if (cond) { passed++; console.log('  ✓', name); } else { failed++; console.log('  ✗', name, '\n      got:', JSON.stringify(got)); } };
const call = (route, body, who) => new Promise((resolve) => {
  const req = { method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body };
  const res = { setHeader() {}, writeHead(code) { this.code = code; }, end(b) { let j = {}; try { j = JSON.parse(b); } catch {} resolve({ status: this.code, ...j }); } };
  handler(req, res);
});
const su = async (n, server) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n, server }); return { name: r.name, token: r.token }; };
(async () => {
  const adm = await su('boss'); await call('admin_claim', { key: 'k' }, adm);
  const srv = async (id) => (await call('admin_servers', {}, adm)).servers.find((x) => x.id === id);
  const sees = async (who) => { const me = await call('me', {}, who), pr = await call('presence', {}, who); return JSON.stringify([me.leaderboards, me.leaderboard, me.online, pr.on]); };
  const go = (id) => call('admin_move', { to: id }, adm);

  console.log('a server made for someone else');
  const a = await call('admin_server_new', { name: 'Gift', hand: true }, adm);
  ok('nobody owns it yet and nobody is on it', !(await srv(a.id)).owner && (await srv(a.id)).players === 0, await srv(a.id));
  const win = await su('winner', (await srv(a.id)).code), pal = await su('friend', (await srv(a.id)).code);
  ok('the first to sign up owns it', (await srv(a.id)).owner === 'winner' && (await call('me', {}, win)).user.owner === true, await srv(a.id));
  ok('the second does not', !(await call('me', {}, pal)).user.owner, null);
  ok('the lists work: the owner sees the friend', (await sees(win)).includes('friend'), null);
  await go(a.id); await call('me', {}, adm); await call('presence', {}, adm);
  ok('the admin can look inside', (await call('me', {}, adm)).user.srv === a.id, null);
  ok('and is on none of its lists', !(await sees(win)).includes('boss') && (await srv(a.id)).players === 2, await sees(win));
  await go('1'); await call('me', {}, adm);
  ok('back home the admin is listed again', (await sees(adm)).includes('boss') && (await srv('1')).players === 1, null);
  ok('and left nothing behind', !(await sees(win)).includes('boss'), await sees(win));

  console.log('a server the admin already walked into');
  const b = await call('admin_server_new', { name: 'Late' }, adm);
  await go(b.id); await call('me', {}, adm);
  const late = await su('latecomer', (await srv(b.id)).code);
  ok('an ordinary server has no automatic owner, and lists the admin', !(await srv(b.id)).owner && (await sees(late)).includes('boss'), null);
  ok('a player cannot hand it over', (await call('admin_server_edit', { id: b.id, hand: true }, late)).status === 403, null);
  const h = await call('admin_server_edit', { id: b.id, hand: true }, adm); await call('me', {}, adm);
  ok('handed over, the one player there owns it', h.ok && (await srv(b.id)).owner === 'latecomer', h);
  ok('and the admin is gone from its lists', !(await sees(late)).includes('boss'), await sees(late));
  await go('1');
  const c = await call('admin_server_new', { name: 'Busy' }, adm), code = (await srv(c.id)).code; await su('one1', code); await su('two2', code);
  ok('with several players the admin must pick the owner', /Several people/.test((await call('admin_server_edit', { id: c.id, hand: true }, adm)).error || ''), null);
  ok('Server 1 cannot be handed over', (await call('admin_server_edit', { id: '1', hand: true }, adm)).status === 400, null);
  const d = await call('admin_server_new', { name: 'Race', hand: true }, adm), dc = (await srv(d.id)).code;
  await Promise.all(['ra', 'rb', 'rc'].map((n) => su(n, dc)));
  ok('three at once: exactly one owner', ['ra', 'rb', 'rc'].includes((await srv(d.id)).owner), await srv(d.id));
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
