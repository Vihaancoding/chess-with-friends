// Guest-first play: two guests, three games, the running score, the keep vote, the club preview, creating the club,
// the friend joining, games moving across, the limits and the admin switch. Drives the real API in-process with
// in-memory storage. Run: node scripts/test-guest.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY;
process.env.CLOSED_SERVER1 = '1'; process.env.ADMIN_KEY = 'test-admin-key';
process.env.GUEST_GAMES_PER_HOUR = '5'; process.env.CLUBS_PER_DAY = '1'; process.env.NAMES_PER_HOUR = '2'; process.env.GUEST_JOINS_PER_HOUR = '30';
const handler = require('../lib/app');
const Chess = require('../public/chess.js');

let failed = 0, passed = 0;
const ok = (name, cond, got) => { if (cond) { passed++; console.log('  ✓', name); } else { failed++; console.log('  ✗', name, '\n      got:', JSON.stringify(got)); } };
function call(route, body, who, ip) {
  return new Promise((resolve) => {
    const headers = who ? { 'x-name': who.name, 'x-token': who.token } : {};
    if (ip) headers['x-real-ip'] = ip;
    const req = { method: 'POST', url: '/api?r=' + route, headers, body };
    const res = { writeHead(code) { this.code = code; }, end(b) { resolve({ status: this.code, ...JSON.parse(b) }); } };
    handler(req, res);
  });
}
const P = (r) => ({ name: r.name, token: r.token });
// play a line of UCI moves for whoever's turn it is (white first)
async function play(code, W, B, line) {
  for (let i = 0; i < line.length; i++) {
    const who = i % 2 === 0 ? W : B, s = (await call('room', { code }, who)).state, m = Chess.findUci(s, line[i]);
    const r = await call('move', { code, from: m.from, to: m.to, promo: m.promo }, who);
    if (!r.ok && r.status !== 200) return r;
  }
}
const OPEN = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8c5', 'c1g5', 'd7d6'];   // ten plies, then somebody resigns
const settle = () => new Promise((r) => setTimeout(r, 60));

(async () => {
  console.log('the switch and the landing page');
  ok('guest play is on by default', (await call('guest_status', {})).on === true);
  ok('a name is needed', (await call('guest_start', { name: '' })).status === 400);

  console.log('two guests, no accounts');
  let r = await call('guest_start', { name: 'Alex' }, null, '10.0.0.1');
  ok('"Play a friend now" makes a guest and a game', r.status === 200 && r.name === 'Alex' && r.guest === true && r.token && r.invite && r.code, r);
  const alex = P(r), codeA = r.code;
  ok('the invite link is not the game code', r.invite !== codeA && !r.invite.includes(codeA), r.invite);
  ok('the guest lives in the hidden guest area, not on a real server', r.srv === 'g' && r.ns === 'srvg:', r);
  r = await call('guest_invite', { inv: 'nope' });
  ok('a wrong link says it expired', r.status === 404, r);
  const inv = (await call('resume', alex)).ok ? null : null;
  const start = await call('guest_rivalry', {}, alex);
  ok('the host sees an empty rivalry while waiting', start.ok && start.opp === null && start.games.length === 0, start);
  const link = (await call('guest_start', { name: 'Zed' }, alex)).status;
  ok('a signed-in guest cannot start another game', link === 403, link);
  const a2 = await call('guest_start', { name: 'Alex' }, null, '10.0.0.9');
  ok('a name somebody has gets two digits', a2.status === 200 && /^Alex\d\d$/.test(a2.name), a2.name);
  const invId = a2.invite;                                                                   // (that was a second rivalry: used further down)
  const first = await call('guest_start', { name: 'Maya' }, null, '10.0.0.2');
  const link1 = first.invite;
  r = await call('guest_invite', { inv: link1 });
  ok('the friend sees who invited them', r.host === 'Maya' && !r.full, r);
  // use the first rivalry (Alex & Sam): re-create so the invite is Alex's
  const sam = await call('guest_join', { inv: first.invite, name: 'Sam' }, null, '10.0.0.3');
  ok('the friend picks a name and plays at once', sam.status === 200 && sam.name === 'Sam' && sam.guest && sam.snap.players.w && sam.snap.players.b, sam);
  ok('a third person cannot take a full game', (await call('guest_join', { inv: first.invite, name: 'Eve' })).status === 409);
  ok('…and the link now says it is full', (await call('guest_invite', { inv: first.invite })).full === true);

  // Maya & Sam are the rivalry from here on (Alex was the first, lonely game)
  const maya = P(first), samU = P(sam), code = first.code;
  console.log('guests only see their game');
  ok('no lobby for a guest', (await call('me', {}, maya)).status === 403);
  ok('no creating a game', (await call('create', {}, maya)).status === 403);
  ok('no leaderboard, chat or profile', (await call('chat_send', { text: 'hi' }, maya)).status === 403 && (await call('profile', { name: 'Sam' }, maya)).status === 403);
  ok('the game itself works', (await call('room', { code }, maya)).you === 'w');
  ok('they cannot keep a rivalry before a game is played', (await call('guest_keep', {}, maya)).status === 400);

  console.log('game 1: Maya wins by resignation');
  await play(code, maya, samU, OPEN);
  r = await call('resign', { code }, samU);
  ok('a game can be resigned', r.ok, r);
  r = await call('guest_rivalry', {}, maya);
  ok('the score is there the moment the game ends (not 0–0)', r.score.me === 1 && r.score.opp === 0 && r.scoreText === 'Maya 1–0 Sam', r);
  ok('the list says who won, how, and in how many moves', r.games.length === 1 && r.games[0].winner === 'Maya' && r.games[0].reason === 'resignation' && r.games[0].moves === 5, r.games);
  ok('the rivalry says when it is deleted', r.left === 7, r.left);
  ok('both see the same score', (await call('guest_rivalry', {}, samU)).scoreText === 'Sam 0–1 Maya');
  await settle();
  const snap = (await call('room', { code }, maya));
  ok('guest games are unrated', snap.unrated === true && !snap.ratings, snap.ratings);

  console.log('games 2 and 3: rematches as guests');
  r = await call('rematch', { code }, maya);
  ok('one tap waits for the other', r.ok && (await call('guest_rivalry', {}, maya)).playing === false);
  await call('rematch', { code }, samU);
  let s2 = await call('room', { code }, samU);
  ok('colours swapped for game 2', s2.you === 'w' && s2.moves.length === 0, s2.you);
  await play(code, samU, maya, OPEN);
  await call('resign', { code }, maya);
  r = await call('guest_rivalry', {}, samU);
  ok('game 2: Sam wins, 1–1', r.scoreText === 'Sam 1–1 Maya' && r.games.length === 2, r);
  await call('rematch', { code }, samU); await call('rematch', { code }, maya);
  await play(code, maya, samU, OPEN);
  await call('resign', { code }, samU);
  r = await call('guest_rivalry', {}, maya);
  ok('game 3: Maya wins, 2–1, and three games are listed', r.scoreText === 'Maya 2–1 Sam' && r.games.length === 3 && r.games.map((g) => g.no).join() === '1,2,3', r);
  ok('after three games there are no more guest rematches', r.canRematch === false);
  ok('…the server refuses a fourth', (await call('rematch', { code }, maya)).status === 400);

  console.log('leaderboards');
  const ann = await call('signup', { email: 'ann@x.io', password: 'password1', username: 'ann' });
  const lb = JSON.stringify((await call('me', {}, ann)).leaderboards || {});
  ok('guests are on no leaderboard', !/Maya|Sam|Alex/.test(lb), lb.slice(0, 200));

  console.log('the keep vote');
  ok('the club preview is closed until someone keeps it', (await call('guest_preview', {}, maya)).status === 400);
  r = await call('guest_keep', {}, maya);
  ok('Maya keeps the rivalry', r.ok && r.kept && !r.oppKept, r);
  r = await call('guest_rivalry', {}, samU);
  ok('Sam sees that Maya wants to keep it', r.oppKept === true && r.kept === false && r.opp === 'Maya', r);
  ok('the club is not made by a vote alone', (await call('guest_club_create', { email: 'x@x.io', password: 'password1' }, samU)).status === 400);

  console.log('the club preview');
  r = await call('guest_preview', {}, maya);
  ok('the club is named from both players', r.clubName === "Maya & Sam's Club", r.clubName);
  ok('a 2-row leaderboard with wins and losses', r.board.length === 2 && r.board[0].name === 'Maya' && r.board[0].w === 2 && r.board[0].l === 1 && r.board[1].w === 1, r.board);
  ok('the match history is the three real games', r.matches.length === 3 && r.matches[2].winner === 'Maya', r.matches);
  ok('the last game has its Damage Report card', r.last && r.last.card && r.last.card.w && r.last.card.moves === 5, r.last);
  ok('three reasons, nothing else', r.reasons.length === 3);

  console.log('creating the club');
  const mk = (o) => call('guest_club_create', { clubName: "Maya & Sam's Club", username: 'Maya', email: 'maya@x.io', password: 'password1', ...o }, maya, '10.0.0.2');
  ok('an email is needed', (await mk({ email: 'nope' })).status === 400);
  ok('a password of 8+ is needed', (await mk({ password: 'short' })).status === 400);
  ok('a taken username is refused', (await mk({ username: 'ann' })).status === 409);
  ok('their friend\'s name is refused too', (await mk({ username: 'Sam' })).status === 409);
  const club = await mk({ username: 'MayaM', clubName: 'Chess Cats' });
  ok('the club is made, with a changed name and username', club.ok && club.name === 'MayaM' && club.clubName === 'Chess Cats', club);
  ok('it shows the invite code and a one-time recovery code', /^[A-Z0-9]{6}$/.test(club.inviteCode) && /^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/.test(club.recovery), [club.inviteCode, club.recovery]);
  ok('they land in a new game waiting in the club', club.code && club.snap.players.w && !club.snap.players.b && club.snap.you === 'w' || club.snap.you === 'b', club.snap && club.snap.players);
  ok('the account is real: email and password log in', (await call('login', { email: 'maya@x.io', password: 'password1' })).name === 'MayaM');
  const mayaM = P(club);
  const me = await call('me', {}, mayaM);
  ok('the club is a real server now', me.status === 200 && me.user.srv === club.srv, me.user);
  ok('the old guest account is gone', (await call('resume', maya)).status === 401);
  ok('the invite code signs new members up into the club', (await call('signup', { email: 'zoe@x.io', password: 'password1', username: 'zoe', server: club.inviteCode })).srv === club.srv);
  const sv = await call('admin_claim', { key: 'test-admin-key' }, ann);
  const servers = await call('admin_servers', {}, ann);
  ok('the club is listed as a server, the guest area is not', servers.servers.some((x) => x.name === 'Chess Cats') && !servers.servers.some((x) => x.id === 'g'), servers.servers.map((x) => x.id));

  console.log('games moved into the club as Match #1, #2, #3');
  const g = await call('games', { name: 'MayaM' }, mayaM);
  const rows = g.games || [];
  ok('three games in the club\'s archive for MayaM', rows.length === 3, g);
  const full = await Promise.all(rows.map((x) => call('game_get', { id: x.id }, mayaM)));
  ok('numbered Match #1 to #3 and renamed', full.map((x) => x.game.matchNo).sort().join() === '1,2,3' && full.every((x) => [x.game.players.w.name, x.game.players.b.name].includes('MayaM')), full.map((x) => [x.game.matchNo, x.game.players.w.name]));
  const rv = await call('rivalry', { name: 'Sam' }, mayaM);
  ok('the rivalry carries over: Rivalries has all three games against Sam', rv.status === 200 && rv.rival.games === 3 && rv.rival.w === 2 && rv.rival.l === 1, rv.status);
  const waiting = await call('room', { code: club.code }, mayaM);
  ok('the waiting game carries the score into the club', waiting.match && waiting.match.games.length === 3 && waiting.match.p.includes('MayaM'), waiting.match && waiting.match.p);

  console.log('the friend joins, later');
  r = await call('guest_rivalry', {}, samU);
  ok('Sam\'s card says who made the club and the score is saved', r.club && r.club.name === 'Chess Cats' && r.club.by === 'MayaM' && r.club.mine === false && r.score.me === 1 && r.score.opp === 2, r);
  ok('their game cannot be rematched as a guest any more', r.canRematch === false);
  ok('Sam must give a valid email', (await call('guest_club_join', { email: 'x', password: 'password1' }, samU)).status === 400);
  const joined = await call('guest_club_join', { email: 'sam@x.io', password: 'password1' }, samU);
  ok('Sam joins with an email and password', joined.ok && joined.name === 'Sam' && joined.clubName === 'Chess Cats' && joined.recovery, joined);
  ok('…and is seated in the waiting game', joined.snap && joined.snap.players.w && joined.snap.players.b && joined.snap.code === club.code, joined.snap && joined.snap.players);
  const samM = P(joined);
  ok('Sam\'s games moved too', ((await call('games', { name: 'Sam' }, samM)).games || []).length === 3);
  ok('Sam is a member of the club, not a guest', (await call('me', {}, samM)).user.srv === club.srv && (await call('me', {}, samM)).user.guest !== true);

  console.log('the limits');
  // rivalry 1 used 1 start + 2 rematches = 3 of 5 guest games from different networks? Each network is counted on its own.
  let x1 = null;
  for (let i = 0; i < 6 && !x1; i++) { const q = await call('guest_start', { name: 'Burst' + i }, null, '10.9.9.9'); if (q.status === 429) x1 = q; }
  ok('too many guest games from one network in an hour are refused', x1 && /network/.test(x1.error), x1);
  ok('another network is not affected', (await call('guest_start', { name: 'Other' }, null, '10.8.8.8')).status === 200);
  const c2 = await call('guest_start', { name: 'Tess' }, null, '10.7.7.1'), t2 = await call('guest_join', { inv: c2.invite, name: 'Uri' }, null, '10.7.7.2');
  await play(c2.code, P(c2), P(t2), OPEN); await call('resign', { code: c2.code }, P(t2));
  await call('guest_keep', {}, P(c2));
  ok('a second club from the same network the same day is refused', (await call('guest_club_create', { clubName: 'Two', username: 'Tess', email: 't@x.io', password: 'password1' }, P(c2), '10.0.0.2')).status === 429);
  ok('…but a different network can make one', (await call('guest_club_create', { clubName: 'Two', username: 'Tess', email: 't@x.io', password: 'password1' }, P(c2), '10.6.6.6')).ok);

  console.log('an account with only a name, then an email');
  const nm = (n, ip) => call('signup_name', { username: n }, null, ip || '10.5.5.1'), srvs = async () => (await require('../lib/store').get('servers')).list, n0 = (await srvs()).length;
  ok('a bad name and a taken one are refused', (await nm('x')).status === 400 && (await nm('Tess')).status === 409);
  const n1 = await nm('Solo1'), n2 = await nm('Solo2');
  ok('a name is enough, each alone in an area of their own, and no server is made', n1.status === 200 && n1.token && n1.srv !== n2.srv && n1.srv !== '1' && (await srvs()).length === n0, n1);
  ok('too many from one network in an hour are refused, another network is not', (await nm('Solo3')).status === 429 && (await nm('Solo3', '10.5.5.2')).status === 200);
  const m1 = await call('me', {}, P(n1)); ok('they see nobody else', m1.status === 200 && !m1.online.some((x) => (x.name || x) !== 'Solo1'), m1.online);
  ok('the server link needs an account made this way', (await call('signup_server', {})).status === 401 && (await call('signup_server', {}, P(await call('login', { email: 't@x.io', password: 'password1' })))).status === 400);
  const k1 = await call('signup_server', {}, P(n1)), k2 = await call('signup_server', {}, P(n1)), pal0 = await call('signup', { username: 'Pal0', email: 'pal0@x.io', password: 'password1', server: k1.code });
  ok('they get a server with no email, the same one every time, and a friend joins it', k1.ok && k1.code === k2.code && (await srvs()).length === n0 + 1 && pal0.srv === n1.srv, [k1, k2, pal0]);
  ok('the friend cannot hand out the link', (await call('signup_server', {}, P(pal0))).status === 403);
  { const g = await call('create', { side: 'w', tc: { base: 300, inc: 0 } }, P(n1)), j = await call('join', { code: g.code }, P(pal0)); const n1White = (await require('../lib/store').inServer(n1.srv, () => require('../lib/store').get('room:' + g.code))).players.w.name === 'Solo1'; await play(g.code, ...(n1White ? [P(n1), P(pal0)] : [P(pal0), P(n1)]), ['e2e4', 'e7e5']); const st = await call('room', { code: g.code }, P(pal0)); ok('and the two can play', j.status === 200 && st.state.board[28] && st.state.board[36], [j.status, st.status, st.error]); }
  const se = (o, who) => call('signup_email', { email: 'solo1@x.io', password: 'password1', ...o }, who || P(n1));
  ok('an email needs the account, a real address, a password and one nobody uses', (await call('signup_email', { email: 'solo1@x.io', password: 'password1' })).status === 401 && (await se({ email: 'x' })).status === 400 && (await se({ password: 'x' })).status === 400 && (await se({ email: 't@x.io' })).status === 409);
  const e1 = await se(), sv1 = (await srvs()).find((x) => x.id === n1.srv), lg = await call('login', { email: 'solo1@x.io', password: 'password1' });
  ok('the email makes them the owner of the same area, now a server, and lets them log in', e1.ok && e1.recovery && sv1 && sv1.owner === 'Solo1' && lg.srv === n1.srv && lg.token === n1.token, [e1, sv1, lg]);
  ok('a friend can join it with its code', (await call('signup', { username: 'Pal1', email: 'pal1@x.io', password: 'password1', server: sv1.code })).srv === n1.srv);
  ok('the email cannot be replaced this way', (await se({ email: 'other@x.io' })).status === 400);

  console.log('challenge links and the club invite');
  ok('a signed-out visitor cannot make a challenge link', (await call('guest_challenge', {})).status === 401);
  const d1 = await call('guest_start', { name: 'Dee' }, null, '10.3.3.1'), d2 = await call('guest_join', { inv: d1.invite, name: 'Eli' }, null, '10.3.3.2');
  const chl = await call('guest_challenge', {}, P(d1));
  ok('a guest copies a second link for a third friend', chl.ok && chl.invite && chl.invite !== d1.invite, chl);
  ok('the same link is handed out until somebody uses it', (await call('guest_challenge', {}, P(d1))).invite === chl.invite);
  const d3 = await call('guest_join', { inv: chl.invite, name: 'Fay' }, null, '10.3.3.4');
  ok('the third friend plays them in a new game', d3.status === 200 && d3.snap.players.w.name === 'Dee' && d3.snap.players.b.name === 'Fay', d3.snap && d3.snap.players);
  r = await call('guest_rivalry', {}, P(d1));
  ok('the host is told and can still see the first rivalry', r.main && r.challenges.length === 1 && r.challenges[0].opp === 'Fay' && r.opp === 'Eli', r);
  r = await call('guest_rivalry', { code: d3.code }, P(d1));
  ok('…and the new game as its own rivalry', !r.main && r.opp === 'Fay' && r.score.me === 0, r);
  ok('a new link after that is a new game', (await call('guest_challenge', {}, P(d1))).invite !== chl.invite);
  const ci = await call('club_invite', {}, mayaM);
  ok('a club member gets the club code and name for an invite message', ci.ok && ci.code === club.inviteCode && ci.name === 'Chess Cats', ci);
  ok('someone on an ordinary server does not', (await call('club_invite', {}, ann)).status === 404);

  console.log('the admin switch');
  r = await call('admin_features', {}, ann);
  ok('"Guest play" is in the admin Features list', r.feats.some((f) => f.id === 'guest' && !f.off), r.feats);
  await call('admin_features', { id: 'guest', off: true }, ann);
  ok('off: the landing page is told', (await call('guest_status', {})).on === false);
  ok('off: no new guest games', (await call('guest_start', { name: 'Late' }, null, '10.5.5.5')).status === 403);
  ok('off: invite links stop working', (await call('guest_join', { inv: a2.invite, name: 'Late2' }, null, '10.5.5.6')).status === 403);
  await call('admin_features', { id: 'guest', off: false }, ann);
  ok('back on', (await call('guest_status', {})).on === true);

  console.log('a member invites a guest');
  const mem = await call('create', { tc: { base: 300, inc: 0 } }, mayaM);
  r = await call('guest_link', { code: mem.code }, mayaM);
  ok('a member waiting in a game copies a guest link', r.invite, r);
  ok('a guest cannot make one', (await call('guest_link', { code: mem.code }, maya)).status === 401);
  const gg = await call('guest_join', { inv: r.invite, name: 'Cleo' }, null, '10.4.4.4');
  ok('the guest plays the member at once, inside the member\'s server', gg.status === 200 && gg.srv === club.srv && gg.guest, gg);
  const cleo = P(gg);
  ok('they only see the game', (await call('me', {}, cleo)).status === 403);
  await play(mem.code, mayaM, cleo, OPEN); await call('resign', { code: mem.code }, cleo);
  await settle();
  const after = await call('room', { code: mem.code }, mayaM);
  ok('the member\'s rating did not move', after.unrated === true && !after.ratings, after.ratings);
  ok('the guest cannot rematch: they sign up to', (await call('rematch', { code: mem.code }, cleo)).status === 400);
  const up = await call('guest_club_join', { email: 'cleo@x.io', password: 'password1' }, cleo);
  ok('the guest signs up into the member\'s server, with a new game waiting for the rematch', up.ok && up.name === 'Cleo' && up.clubName === 'Chess Cats' && !up.snap.status.over && [up.snap.players.w, up.snap.players.b].some((p) => p && p.name === 'Cleo'), up.snap && up.snap.players);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
