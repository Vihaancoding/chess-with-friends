// Property-based stability test for guest play. No dependencies: a seeded PRNG drives random action sequences
// (play to a random end, rematch, keep, preview, club create/join, challenge, forbidden calls, junk input) against
// the real API in-process, and invariants are checked after EVERY step. A failure prints the seed and the shortest
// failing action prefix (shrunk), so it can be replayed: SEED=123 node scripts/test-guest-prop.js
// Run: node scripts/test-guest-prop.js   (RUNS=60 STEPS=25 to change size)
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY;
process.env.CLOSED_SERVER1 = '1'; process.env.ADMIN_KEY = 'k';
process.env.GUEST_GAMES_PER_HOUR = '1000'; process.env.CLUBS_PER_DAY = '1000'; process.env.GUEST_JOINS_PER_HOUR = '1000';
const handler = require('../lib/app');
const Chess = require('../public/chess.js');

function call(route, body, who, ip) {
  return new Promise((resolve) => {
    const headers = who ? { 'x-name': who.name, 'x-token': who.token } : {};
    if (ip) headers['x-real-ip'] = ip;
    const req = { method: 'POST', url: '/api?r=' + route, headers, body };
    const res = { writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b); } catch (e) { j = { bad: b }; } resolve({ status: this.code, ...j }); } };
    Promise.resolve(handler(req, res)).catch((e) => resolve({ status: 599, error: String(e && e.stack || e) }));
  });
}
const P = (r) => ({ name: r.name, token: r.token });
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

const ACTIONS = ['finish', 'finish', 'finish', 'rematch', 'rematch1', 'keep', 'keepAgain', 'preview', 'poll', 'clubCreate', 'clubJoin',
  'challenge', 'forbidden', 'junk', 'badToken', 'wrongMove', 'inviteFull'];

async function scenario(seed, steps, trace) {
  const R = rng(seed), pick = (a) => a[Math.floor(R() * a.length)], int = (n) => Math.floor(R() * n);
  const ipA = `10.${seed % 250}.${int(250)}.1`, ipB = `10.${seed % 250}.${int(250)}.2`;
  const a0 = await call('guest_start', { name: 'Ann' + (seed % 90) }, null, ipA);
  if (a0.status !== 200) throw new Error('start failed ' + JSON.stringify(a0));
  const b0 = await call('guest_join', { inv: a0.invite, name: 'Bo' + (seed % 90) }, null, ipB);
  if (b0.status !== 200) throw new Error('join failed ' + JSON.stringify(b0));
  const S = { code: a0.code, users: { a: P(a0), b: P(b0) }, names: { a: a0.name, b: b0.name }, model: [], over: false, game: 1,
    club: null, joined: false, firstColourA: a0.snap && a0.snap.you, kept: {}, arch: [], invite: a0.invite, guestsAlive: { a: true, b: true } };
  const who = (k) => S.users[k];
  const errs = [];
  const chk = (c, msg, got) => { if (!c) errs.push(msg + (got === undefined ? '' : ' :: ' + JSON.stringify(got).slice(0, 300))); };
  const no500 = (r, what) => chk(r.status < 500, `${what} answered ${r.status}`, r.error);

  async function finish() {
    if (S.club) return;                                                           // game over / moved: nothing to play
    const room = await call('room', { code: S.code }, who('a'));
    if (!room.state || room.status === 401) return;
    if (!(room.players && room.players.w && room.players.b)) return;
    const over0 = room.endedAt;
    if (over0) return;
    const colourOf = { [room.players.w.name]: 'w', [room.players.b.name]: 'b' };
    const keyOf = (c) => (c === 'w' ? (room.players.w.name === S.names.a ? 'a' : 'b') : (room.players.w.name === S.names.a ? 'b' : 'a'));
    let plies = int(14), s = room.state, r, made = 0;
    for (let i = 0; i < plies; i++) {
      const st = Chess.status(s);
      if (st.over) break;
      const ms = Chess.legalMoves(s), m = ms[int(ms.length)];
      const k = keyOf(s.turn);
      r = await call('move', { code: S.code, from: m.from, to: m.to, promo: m.promo }, who(k));
      no500(r, 'move');
      if (!r.ok) { errs.push('legal random move rejected ' + JSON.stringify(r).slice(0, 200)); return; }
      s = (await call('room', { code: S.code }, who(k))).state; made++;
    }
    const st = Chess.status(s);
    let result;                                                                    // 'a' | 'b' | 'draw'
    if (st.over) result = st.result === 'draw' ? 'draw' : keyOf(st.result);
    else {
      const how = int(3);
      if (how === 0) { const k = pick(['a', 'b']); r = await call('resign', { code: S.code }, who(k)); no500(r, 'resign'); result = k === 'a' ? 'b' : 'a'; }
      else if (how === 1) { r = await call('draw_offer', { code: S.code }, who('a')); no500(r, 'draw_offer');
        const r2 = await call('draw_accept', { code: S.code }, who('b')); no500(r2, 'draw_accept'); result = r2.ok ? 'draw' : null;
        if (!result) { r = await call('resign', { code: S.code }, who('b')); result = 'a'; } }
      else { r = await call('resign', { code: S.code }, who('a')); no500(r, 'resign'); result = 'b'; }
    }
    S.model.push(result); S.arch.push(made > 0); S.over = true;
  }
  const alive = (k) => !(S.club && S.club.by === k) && !(S.joined && k === S.club.other) && S.guestsAlive[k];

  async function act(name) {
    trace.push(name);
    let r;
    switch (name) {
      case 'finish': if (!S.over && S.model.length < 3) await finish(); break;
      case 'rematch1': case 'rematch': {
        if (S.club) break;
        const wasOver = S.over, k = pick(['a', 'b']);
        S.taps = S.taps || {};
        r = await call('rematch', { code: S.code }, who(k)); no500(r, 'rematch');
        if (wasOver && S.model.length < 3) S.taps[k] = true;
        if (name === 'rematch') { r = await call('rematch', { code: S.code }, who(k === 'a' ? 'b' : 'a')); no500(r, 'rematch2'); if (wasOver && S.model.length < 3) S.taps[k === 'a' ? 'b' : 'a'] = true; }
        if (wasOver && S.model.length >= 3) chk(!r.ok && r.status === 400, 'a 4th guest game must be refused', r);
        const room = await call('room', { code: S.code }, who('a'));
        const fresh = room.moves && room.moves.length === 0 && !room.endedAt && room.players && room.players.b;
        if (wasOver && S.model.length < 3 && S.taps.a && S.taps.b) { chk(fresh, 'both taps start the next game', [r, room.endedAt]); }
        if (wasOver && fresh) { S.over = false; S.game++; S.taps = {}; chk(S.model.length < 3, 'a new game only below the cap', S.model.length); }
        if (!wasOver) chk(!fresh || room.moves.length === 0, 'a tap mid-game must not reset it', r);
        break; }
      case 'keep': case 'keepAgain': {
        if (S.club) break;
        const k = pick(['a', 'b']); r = await call('guest_keep', {}, who(k)); no500(r, 'keep');
        if (!S.model.length) chk(r.status === 400, 'cannot keep before a game is played', r);
        else { if (S.over) chk(r.ok && r.kept, 'keep works after a game', r); if (r.ok) S.kept[k] = true; }
        break; }
      case 'preview': {
        if (S.club) break;
        r = await call('guest_preview', {}, who(pick(['a', 'b']))); no500(r, 'preview');
        if (!Object.keys(S.kept).length) chk(r.status === 400, 'preview closed until kept', r.status);
        else if (r.ok !== undefined || r.board) { chk(r.board && r.board.length === 2 && r.matches.length === S.model.length && r.reasons.length === 3, 'preview shape', r.matches && r.matches.length); }
        break; }
      case 'poll': break;                                                          // the invariant sweep below is the poll
      case 'wrongMove': { r = await call('move', { code: S.code, from: 0, to: 63 }, who(pick(['a', 'b']))); no500(r, 'illegal move'); break; }
      case 'clubCreate': {
        if (S.club || !S.model.length || !S.over) break;
        const k = pick(['a', 'b']), kept = Object.keys(S.kept).length > 0;
        const body = { clubName: pick(["Cats' Club", 'x', 'A & B', 'Ünïcode ♟ Club']), username: S.names[k] + pick(['', 'Z']), email: `p${seed}${k}${int(1e6)}@x.io`, password: pick(['password1', 'short']) };
        r = await call('guest_club_create', body, who(k), pick([ipA, ipB])); no500(r, 'club create');
        if (!kept) chk(r.status === 400, 'club needs a keep first', r.status);
        else if (body.password === 'short') chk(r.status === 400, 'short password refused', r.status);
        else if (r.ok) {
          S.club = { by: k, other: k === 'a' ? 'b' : 'a', name: r.clubName, inv: r.inviteCode, code: r.code, srv: r.srv }; S.users[k] = P(r); S.names[k] = r.name;
          chk(/^[A-Z0-9]{6}$/.test(r.inviteCode) && r.recovery && r.snap, 'club result has invite, recovery, a game', r);
          const g = await call('games', { name: r.name }, S.users[k]);
          const want = S.arch.map((m, i) => (m ? i + 1 : 0)).filter(Boolean);   // a game with no moves is scored but never archived
          chk((g.games || []).length === want.length, 'every played guest game moved into the club', [(g.games || []).length, want]);
          const matchNos = (await Promise.all((g.games || []).map((x) => call('game_get', { id: x.id }, S.users[k])))).map((x) => x.game && x.game.matchNo).sort().join();
          chk(matchNos === want.join(), 'moved games keep their Match numbers', [matchNos, want]);
          const w = await call('room', { code: r.code }, S.users[k]);
          chk(w.match && w.match.games.length === S.model.length, 'carried score reaches the waiting game', w.match && w.match.games.length);
          S.code = r.code; S.over = false; S.model = S.model.slice();           // score now lives in the club room
        } else chk([400, 409, 429].includes(r.status), 'club create refusal is a clean 4xx', r);
        break; }
      case 'clubJoin': {
        if (!S.club || S.joined) break;
        const k = S.club.other;
        r = await call('guest_club_join', { email: `j${seed}${int(1e6)}@x.io`, password: 'password1' }, who(k)); no500(r, 'club join');
        if (r.ok) { S.joined = true; S.users[k] = P(r); S.names[k] = r.name;
          chk(r.snap && r.snap.players.w && r.snap.players.b, 'the joiner is seated in the waiting game', r.snap && r.snap.players);
          const g = await call('games', { name: r.name }, S.users[k]);
          chk((g.games || []).length === S.arch.filter(Boolean).length, 'joiner games moved too', (g.games || []).length);
        } else chk([400, 409, 429].includes(r.status), 'join refusal is a clean 4xx', r);
        break; }
      case 'challenge': {
        if (S.club) break;
        const k = pick(['a', 'b']); r = await call('guest_challenge', {}, who(k)); no500(r, 'challenge');
        chk(r.ok && r.invite && r.invite !== S.invite || r.status === 429 || r.status === 400, 'challenge gives a fresh link', r);
        if (r.ok) { const r2 = await call('guest_challenge', {}, who(k)); chk(r2.invite === r.invite, 'same challenge link until used', [r.invite, r2.invite]); }
        break; }
      case 'forbidden': {
        if (S.club) break;
        const route = pick(['me', 'create', 'chat_send', 'profile', 'leaderboard', 'servers', 'games', 'signup_x']);
        r = await call(route, { name: 'x' }, who(pick(['a', 'b']))); no500(r, 'forbidden ' + route);
        chk(r.status !== 200, `a guest must not use ${route}`, r.status); break; }
      case 'junk': {
        const routes = ['guest_start', 'guest_join', 'guest_invite', 'guest_club_create', 'guest_club_join', 'guest_rivalry', 'guest_challenge', 'guest_preview'];
        const junk = [null, {}, { name: 42 }, { name: '<b>x</b>'.repeat(50) }, { inv: {} }, { email: [], password: {} }, { code: 'zzzz' }, { name: '\u0000\uD800' }];
        r = await call(pick(routes), pick(junk), pick([null, who('a'), who('b')]), '10.200.0.' + int(250)); no500(r, 'junk'); break; }
      case 'badToken': { r = await call('guest_rivalry', {}, { name: S.names.a, token: 'nope' }); chk(r.status === 401, 'a bad token is refused', r.status); break; }
      case 'inviteFull': { r = await call('guest_join', { inv: S.invite, name: 'Eve' }, null, '10.201.0.1'); no500(r, 'full invite'); chk(r.status !== 200, 'a full game cannot be joined by a third', r.status); break; }
    }
  }

  async function sweep() {
    if (S.club) return;
    const ra = await call('guest_rivalry', { code: S.code }, who('a')), rb = await call('guest_rivalry', { code: S.code }, who('b'));
    no500(ra, 'rivalry a'); no500(rb, 'rivalry b');
    if (!ra.ok || !rb.ok) { chk(false, 'both guests can always see their rivalry', [ra.status, rb.status]); return; }
    const tot = (r) => r.score.me + r.score.opp;
    const wins = (k) => S.model.reduce((n, x) => n + (x === k ? 1 : x === 'draw' ? 0.5 : 0), 0);
    chk(ra.score.me === wins('a') && ra.score.opp === wins('b'), `score a ${ra.score.me}-${ra.score.opp} ≠ model ${wins('a')}-${wins('b')}`, S.model);
    chk(ra.score.me === rb.score.opp && ra.score.opp === rb.score.me, 'both players see mirrored scores', [ra.score, rb.score]);
    chk(ra.games.length === S.model.length && ra.played === S.model.length, 'game list length = games played', [ra.games.length, S.model.length]);
    chk(ra.games.length <= 3, 'never more than 3 games', ra.games.length);
    chk(tot(ra) === S.model.length, 'every game is worth exactly 1 point', [tot(ra), S.model.length]);
    chk(ra.games.map((g) => g.no).join() === S.model.map((_, i) => i + 1).join(), 'games numbered 1..n', ra.games.map((g) => g.no));
    chk(ra.left >= 6 && ra.left <= 7, 'deleted-in days sane', ra.left);
    chk(ra.canRematch === (S.over && S.model.length < 3), 'canRematch tracks over & <3', [ra.canRematch, S.over, S.model.length]);
    const room = await call('room', { code: S.code }, who('a'));
    if (S.over) chk(room.unrated === true && !room.ratings, 'guest games stay unrated', room.unrated);
    chk(S.names.a !== S.names.b, 'names differ', S.names);
  }

  for (let i = 0; i < steps; i++) {
    await act(pick(ACTIONS));
    await sweep();
    if (errs.length) break;
  }
  // global: no guest may appear on the leaderboards
  const ann = await call('signup', { email: `lb${seed}@x.io`, password: 'password1', username: 'lb' + seed });
  if (ann.token) { const lb = JSON.stringify((await call('me', {}, ann)).leaderboards || {}); chk(!lb.includes(S.names.a) || S.club || S.joined, 'a guest is on a leaderboard', lb.slice(0, 120)); }
  return errs;
}

(async () => {
  const runs = +process.env.RUNS || 40, steps = +process.env.STEPS || 20, only = process.env.SEED ? +process.env.SEED : null;
  const seeds = only ? [only] : Array.from({ length: runs }, (_, i) => 1000 + i * 7919);
  let bad = 0, n = 0;
  for (const seed of seeds) {
    n++;
    let trace = [], errs;
    try { errs = await scenario(seed, steps, trace); } catch (e) { errs = ['threw: ' + (e.stack || e)]; }
    if (errs.length) {
      bad++;
      // shrink: the shortest step budget that still fails with this seed
      let lo = 1, hi = trace.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; const t = []; let e; try { e = await scenario(seed, mid, t); } catch (x) { e = ['threw']; } if (e.length) hi = mid; else lo = mid + 1; }
      const t = []; let e2; try { e2 = await scenario(seed, lo, t); } catch (x) { e2 = [String(x.stack || x)]; }
      console.log(`✗ seed ${seed} fails in ${lo} steps: ${t.join(' → ')}\n   ${(e2.length ? e2 : errs).join('\n   ')}`);
    }
  }
  console.log(bad ? `\n${bad}/${n} scenarios failed` : `\n✓ ${n} random scenarios × ${steps} steps, all invariants held`);
  process.exit(bad ? 1 : 0);
})();
