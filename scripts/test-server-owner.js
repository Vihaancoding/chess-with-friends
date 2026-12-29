// Server owners: an admin makes a player the owner of a server; the owner renames it, manages its code, mutes its
// players, suspends them, ends games, deletes chat messages, runs its tournaments, and can do none of that on another server or on the admin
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

  console.log('suspensions, games and the server itself');
  const g = await call('create', { tc, color: 'w' }, pl); await call('join', { code: g.code }, pl2);
  r = await call('owner_server', {}, own);
  ok('she sees the live game', r.live.length === 1 && r.live[0].code === g.code && !r.live[0].mine, r.live);
  ok('a player cannot suspend', (await call('owner_suspend', { name: 'quinn', hours: 1 }, pl)).status === 403, null);
  ok('a made-up length is refused', (await call('owner_suspend', { name: 'pete', hours: 9999 }, own)).status === 400, null);
  ok('she suspends pete for a day', (await call('owner_suspend', { name: 'pete', hours: 24 }, own)).until > Date.now() + 23 * 3600e3, null);
  r = await call('create', { tc }, pl); ok('he cannot start a game', r.status === 403 && /suspended you on this server until/.test(r.error), r);
  ok('or write in the chat', (await call('chat_send', { text: 'hey' }, pl)).status === 403, null);
  const g2 = await call('create', { tc }, pl2); ok('or join one', (await call('join', { code: g2.code }, pl)).status === 403, null); await call('game_cancel', { code: g2.code }, pl2);
  { const st = await call('result_send', { opp: 'quinn', color: 'w' }, pl); ok('or send in a pass and play result', st.status === 403 && /suspended/.test(st.error), st); }
  ok('but he finishes the game he is in', (await call('move', { code: g.code, from: 52, to: 36, n: 0 }, pl)).status === 200, null);
  ok('and still sees the page, with the suspension on it', (await call('me', {}, pl)).user.outUntil > Date.now(), null);
  await call('admin_move', { name: 'pete', to: '1' }, adm);
  ok('it does not follow him to another server', !(await call('me', {}, pl)).user.outUntil && (await call('chat_send', { text: 'hello' }, pl)).status === 200, null);
  await call('admin_move', { name: 'pete', to: mk.id }, adm); ok('and waits for him here', (await call('chat_send', { text: 'hello' }, pl)).status === 403, null);
  { const a = await call('owner_suspend', { name: 'pete', hours: 0 }, own), b = await call('create', { tc }, pl); ok('she lifts it', a.ok && a.until === 0 && b.code, [a, b.error]); if (b.code) await call('game_cancel', { code: b.code }, pl); }
  r = await call('owner_suspend', { name: 'pete', hours: -1 }, own); ok('or suspends him until she lifts it', r.until > 8e15 && /until they lift it/.test((await call('create', { tc }, pl)).error), r); await call('owner_suspend', { name: 'pete', hours: 0 }, own);
  { // what he had open before it
    const op = await call('create', { tc }, pl), ch = await call('challenge', { to: 'quinn', tc }, pl); await call('mm_join', { tc: { base: 300, inc: 0 } }, pl);
    await call('owner_suspend', { name: 'pete', hours: 1 }, own);
    ok('his open challenge is taken back', ch.ok && (await call('accept', { id: ch.id }, pl2)).status === 404, ch);
    ok('nobody can join the game he had open', (r = await call('join', { code: op.code }, pl2)).status === 409, r);
    ok('and he is out of the search for an opponent', (await call('mm_poll', {}, pl)).state === 'idle', await call('mm_poll', {}, pl));
    await call('owner_suspend', { name: 'pete', hours: 0 }, own); ok('lifted: the game he had open works again', (await call('join', { code: op.code }, pl2)).status === 200); await call('resign', { code: op.code }, pl);
    const S = require('../lib/store'); for (const [k, v] of [['tour', { id: 't', name: 'Cup' }], ['wc', true], ['place', { who: 'pete' }], ['cycle', 'c1']]) {
      const c = await call('create', { tc }, pl); await call('join', { code: c.code }, pl2); await S.inServer(mk.id, async () => { const x = await S.get('room:' + c.code); await S.set('room:' + c.code, { ...x, v: x.v + 1, [k]: v }); });
      r = await call('owner_abort', { code: c.code }, own); ok(`she can't end a game that something waits for (${k})`, r.status === 403, r);
      await S.inServer(mk.id, async () => { const x = await S.get('room:' + c.code); delete x[k]; x.v++; await S.set('room:' + c.code, x); }); await call('owner_abort', { code: c.code }, own);
    }
  }
  for (const n of ['olivia', 'oneplayer']) ok(`no suspending ${n}`, (await call('owner_suspend', { name: n, hours: 1 }, own)).status >= 400, null);
  ok('she ends a stuck game', (await call('owner_abort', { code: g.code }, own)).ok && !(await call('owner_server', {}, own)).live.length, null);
  const g3 = await call('create', { tc }, own); await call('join', { code: g3.code }, pl);
  ok('but never one she plays in', (await call('owner_abort', { code: g3.code }, own)).status === 403, null); await call('resign', { code: g3.code }, own);
  ok('her announcement shows on her server only', (await call('owner_announce', { text: 'Final on Friday' }, own)).ok && (await call('me', {}, pl)).announce === 'Final on Friday' && !(await call('me', {}, p1)).announce, null);
  ok('she clears the lobby chat', (await call('owner_clear_chat', {}, own)).ok && !((await call('me', {}, own)).chat || []).length, null);
  ok('she pauses and resumes the competitions', (await call('owner_server_edit', { pause: true }, own)).ok && (await call('me', {}, pl)).user.srvPaused && (await call('owner_server_edit', { pause: false }, own)).ok && !(await call('me', {}, pl)).user.srvPaused, null);
  await call('admin_server_edit', { id: mk.id, pause: true }, adm);
  ok("an admin's pause is not hers to end", (await call('owner_server_edit', { pause: false }, own)).status === 403, null); await call('admin_server_edit', { id: mk.id, pause: false }, adm);
  ok('she turns the Damage Report off, there only', (await call('owner_damage', { off: true }, own)).ok && (await call('admin_servers', {}, adm)).servers.map((x) => x.dmgOff).join() === 'false,true', null); await call('owner_damage', { off: false }, own);
  r = await call('owner_server', {}, own);
  ok('it is all written down', ['suspended pete (1 day)', 'ended the game pete vs quinn', 'posted the announcement "Final on Friday"', 'cleared the lobby chat', 'paused the competitions'].every((t) => r.log.some((x) => x.by === 'olivia' && x.text === t)), r.log);
  for (const rt of ['owner_suspend', 'owner_abort', 'owner_announce', 'owner_clear_chat', 'owner_avatar_clear', 'owner_damage']) ok(`a player cannot use ${rt}`, (await call(rt, { name: 'quinn', hours: 1, code: g.code, text: 'x' }, pl)).status === 403, null);

  console.log('what an owner cannot do');
  for (const rt of ['admin_servers', 'admin_overview', 'admin_mute', 'admin_unban', 'admin_delete', 'admin_server_edit', 'admin_move', 'admin_clear_chat'])
    ok(`no admin route: ${rt}`, (await call(rt, { id: '1', name: 'pete', muted: true }, own)).status === 403, null);
  await call('admin_move', { name: 'olivia', to: '1' }, adm);                 // moved to Server 1: owner powers stay with her server
  ok('on another server she is not an owner', (await call('owner_server', {}, own)).status === 403 && !(await call('me', {}, own)).user.owner, null);
  ok('and cannot mute players there', (await call('owner_mute', { name: 'oneplayer', muted: true }, own)).status === 403, null);
  ok('an admin removes the owner', (await call('admin_server_edit', { id: mk.id, owner: '' }, adm)).ok && !(await call('admin_servers', {}, adm)).servers.find((x) => x.id === mk.id).owner, null);

  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
