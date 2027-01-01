// Guest-first play: two people with no account play each other, build a rivalry, and turn it into a private club (a server).
//
//  - A guest is a temporary account (u.guest, 7 days). Guests who start a game live in a hidden guest area (server "g", which is
//    not in the servers list, so it is never a real server). A guest invited by a signed-in member lives in the member's server.
//  - The rivalry is the guest room itself: room.match is a marathon (lib: public/match.js) that scores every game the moment it
//    ends, and room.guest holds the invite, the "keep" votes and, once someone made one, the club. Everything the pages show is
//    read from the room, so the score can never be a stale 0-0.
//  - "Keep this rivalry" -> club preview -> the club is created: a server entry (its invite code is the server code), the
//    creator's guest account becomes a real one, the guest games are archived into the club as Match #1.., and a waiting game
//    starts there. The friend's card then offers "Join": the same conversion for them, seated in that waiting game.
//  - Guests are limited per network (an hourly cap on games, a daily cap on clubs), and an admin switch ("guest" in the
//    features list) turns guest play off.
const { clientId } = require('./google');
// lib/app.js hands over its internals (so this file stays free of a second copy of them) and mounts the routes.
module.exports = function guestplay(x) {
  const { store, fail, crypto, auth, getUser, ukey, ekey, EMAIL_RE, NAME_RE, scrypt, newRecovery, makeRoom, mutateRoom, seatInfo, seatOf, R, outcome, featOff, getServers, saveServers, newServerCode,
    bumpLeaderboard, storeArchive, pub, authCache, snapshot, RT, gameId, Match, Dmg, Opening, openingsTsv, GUEST_DAYS, GUEST_MAX_GAMES, srvOf } = x;
  const DAY = 86400e3, AREA = 'g', TC = { base: 600, inc: 0 };
  const rkey = (c) => 'room:' + c;
  const LIM = () => ({ games: +process.env.GUEST_GAMES_PER_HOUR || 12, joins: +process.env.GUEST_JOINS_PER_HOUR || 30, clubs: +process.env.CLUBS_PER_DAY || 3, names: +process.env.NAMES_PER_HOUR || 60 });   // names: many phones share one network address
  const WORDS = { games: 'guest games', joins: 'guest sign-ins', clubs: 'clubs', names: 'sign-ups' };

  // ---------- limits per network ----------
  const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex').slice(0, 16);
  // behind a proxy the address is the last one it added (the first can be written by the client)
  const netOf = (req) => String(req.headers['x-real-ip'] || '').trim() || String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean).pop() || (req.socket && req.socket.remoteAddress) || 'local';
  async function rate(req, kind) {
    const per = kind === 'clubs' ? DAY : 3600e3, max = LIM()[kind], slot = Math.floor(Date.now() / per), k = `glim:${kind}:${sha(netOf(req))}:${slot}`, ttl = Math.ceil(per / 1000) + 60;
    for (let i = 0; i < 8; i++) {
      const raw = await store.get(k);
      if (raw && raw.n >= max) fail(429, kind === 'clubs' ? 'Too many clubs were made from this network today. Try again tomorrow.' : `Too many ${WORDS[kind]} from this network this hour. Try again a little later.`);
      const next = { n: (raw ? raw.n : 0) + 1, v: (raw ? raw.v || 0 : 0) + 1 };
      if (raw ? await store.cas(k, next, raw.v == null ? null : raw.v, ttl) : await store.create(k, next, ttl)) return;
    }
    fail(503, 'Busy, try again.');
  }
  const needOn = async () => { if ((await featOff()).includes('guest')) fail(403, 'Guest play is switched off. Log in or sign up to play.'); };

  // ---------- accounts ----------
  // the area of someone who signed up with only a name, made into a server they own (once: later calls return it)
  async function ownServer(u) {
    for (let i = 0; i < 8; i++) {
      const servers = await getServers(), had = servers.list.find((s) => s.id === srvOf(u)); if (had) return had;
      const s = { id: srvOf(u), name: `${u.name}'s Server`, code: newServerCode(), owner: u.name, made: Date.now() };
      if (await saveServers(servers, { ...servers, v: (servers.v || 0) + 1, list: [...servers.list, s] })) return s;
    }
    fail(409, 'Busy. Try again.');
  }
  const cleanName = (n) => String(n || '').trim().replace(/\s+/g, '-');
  // a guest account: the name they asked for, or the name with two digits when somebody already has it (names are unique everywhere)
  async function newGuest(name, srv, expAt, grv) {
    const base = cleanName(name);
    if (!NAME_RE.test(base)) fail(400, 'Pick a name: 2-16 letters, numbers, _ or -.');
    const now = Date.now(), ttl = Math.max(120, Math.ceil((expAt - now) / 1000));
    for (let i = 0; i < 10; i++) {
      const nm = i === 0 ? base : base.slice(0, 14) + String(crypto.randomInt(10, 100));
      const u = { name: nm, token: crypto.randomUUID(), guest: true, srv, elo: 1200, w: 0, l: 0, d: 0, created: now, exp: expAt, ...(grv ? { grv } : {}) };
      if (await store.create(ukey(nm), u, ttl)) return u;
    }
    fail(409, 'That name is taken. Pick another one.');
  }
  const saveGuest = (u) => store.set(ukey(u.name), u, Math.max(120, Math.ceil((u.exp - Date.now()) / 1000)));
  const cleanInv = (v) => String(v || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
  const newInv = () => crypto.randomBytes(9).toString('base64url');
  // which of the guest's games a call is about: their rivalry, or one of the challenge games they started
  const pick = (u, body) => { const c = String((body && body.code) || '').toUpperCase(); return c && (c === u.grv || (u.chals || []).includes(c)) ? c : u.grv; };
  const roomOf = async (code) => { const r = await store.get(rkey(code)); if (!r) fail(404, 'This rivalry is gone: guest games are deleted after a week.'); return r; };

  // ---------- the rivalry, as the pages see it ----------
  const dayWord = (ms) => Math.max(0, Math.ceil(ms / DAY));
  const gameRows = (M) => (M ? M.games : []).map((g, i) => ({ no: i + 1, id: g.id, white: g.w, black: g.b, result: g.r, winner: g.win && g.r !== 'draw' ? g.win : null, reason: g.why, moves: Math.ceil((g.n | 0) / 2) }));
  const scoreOf = (M, a, b) => { const s = Match.score(M || { p: [a, b], games: [] }).pts; return { [a]: s[a] || 0, [b]: s[b] || 0 }; };
  const half = (v) => { const w = Math.floor(v); return v - w ? (w ? w + '½' : '½') : String(w); };
  function viewOf(room, u, now) {
    const g = room.guest, M = room.match, names = [room.players.w && room.players.w.name, room.players.b && room.players.b.name].filter(Boolean);
    const opp = names.find((n) => n !== u.name) || null, over = outcome(room).over;
    const score = scoreOf(M, u.name, opp || '?');
    const kept = Object.keys(g.keep || {});
    return {
      me: u.name, opp, games: gameRows(M), score: opp ? { me: score[u.name], opp: score[opp] } : { me: 0, opp: 0 },
      scoreText: opp ? `${u.name} ${half(score[u.name])}–${half(score[opp])} ${opp}` : null,
      left: dayWord(g.exp - now), played: M ? M.games.length : 0, max: GUEST_MAX_GAMES, over, playing: !!(room.players.w && room.players.b && !over),
      canRematch: !!(M && over && M.games.length < GUEST_MAX_GAMES && !g.club),
      kept: !!(g.keep && g.keep[u.name]), oppKept: !!(opp && g.keep && g.keep[opp]), keepers: kept,
      club: g.club ? { name: g.club.name, by: g.club.by, mine: g.club.by === u.name || g.club.was === u.name } : null,
      member: g.member ? { club: g.member.club || null } : null,
    };
  }
  const MIN_KEEP = 1;                                                 // at least one finished game before anyone can keep a rivalry
  const cardOf = (g) => {                                             // the Damage Report card for a finished game, from the game itself (the engine's numbers join it when its job is done)
    try {
      const why = Dmg.eligible(g);
      const rep = !why && Dmg.replay(g.hist);
      if (!rep) return { skipped: why || 'unreadable' };
      const f = Dmg.buildFacts(g, rep, null);
      return { card: Dmg.cardOf(g, f, Dmg.score(f)) };
    } catch (e) { return { skipped: 'unreadable' }; }
  };

  // the finished game saved, once (the guest area keeps it a week). Guest games never reach ratings, records, streaks or the fair-play check.
  async function archive(room) {
    const id = gameId(room);
    if (!id || !outcome(room).over || !room.hist || !room.hist.length) return null;
    const o = outcome(room);
    let op = null;
    try { op = Opening.ofGame(room.hist || [], openingsTsv()); } catch {}
    const g = { id, code: room.code, players: { w: room.players.w, b: room.players.b }, tc: room.tc, cat: room.cat || R.category(room.tc), result: o.result, reason: o.reason, rated: false, ratings: null,
      startedAt: room.startedAt, endedAt: room.endedAt, dur: Math.max(0, room.endedAt - room.startedAt - (room.pausedMs || 0)), hist: room.hist || [], moves: room.moves, eco: op ? op.eco : null, opening: op ? op.name : null, saved: Date.now(), guest: true };
    if (!(await store.create('game:' + id, g, GUEST_DAYS * 86400))) return null;
    if (x.damageAfter) await x.damageAfter(g).catch((e) => console.error('guest damage report failed:', e && e.message));   // the engine's look at the game, kept with it
    try { await mutateRoom(room.code, (r) => { if (gameId(r) !== id || r.archived) return { noWrite: true }; r.archived = id; }, { live: false }); } catch {}
    return g;
  }
  async function ensureSaved(room) {
    const id = gameId(room);
    if (id && outcome(room).over && !(await store.get('game:' + id))) await archive(room);
  }

  // ---------- routes ----------
  const routes = {
    // signed out: is guest play on? (the landing page hides its button when an admin has switched it off)
    async guest_status() { return { on: !(await featOff()).includes('guest'), google: clientId() }; },

    // "Play a friend now": a temporary guest account and a game waiting for the friend; the link has no game code in it
    async guest_start(req, body) {
      await needOn();
      await rate(req, 'games');
      const now = Date.now(), exp = now + GUEST_DAYS * DAY, u = await newGuest(body.name, AREA, exp);
      const inv = newInv();
      const room = await store.inServer(AREA, () => makeRoom({ w: seatInfo(u, R.category(TC)), b: null }, TC, now, { fmt: 'mar', n: 0 }, null, { guest: { inv, created: now, exp, owner: u.name, keep: {}, club: null } }));
      u.grv = room.code; await saveGuest(u);
      await store.set('ginv:' + inv, { code: room.code, srv: AREA, host: u.name, exp }, GUEST_DAYS * 86400);
      return { ...pub(u), token: u.token, code: room.code, invite: inv, snap: snapshot(room, u.name, now, { w: now, b: 0, spec: {} }) };
    },

    // the page a friend lands on: who invited them (nothing else is shown before they pick a name)
    async guest_invite(req, body) {
      const inv = await store.get('ginv:' + cleanInv(body.inv));
      if (!inv || inv.exp < Date.now()) fail(404, 'This invite link has expired. Ask your friend for a new one.');
      const room = await store.inServer(inv.srv, () => store.get(rkey(inv.code)));
      if (!room) fail(404, 'This invite link has expired. Ask your friend for a new one.');
      return { host: inv.host, full: !!(room.players.w && room.players.b), on: !(await featOff()).includes('guest') };
    },

    // the friend picks a name and plays at once
    async guest_join(req, body) {
      await needOn();
      const inv = await store.get('ginv:' + cleanInv(body.inv));
      if (!inv || inv.exp < Date.now()) fail(404, 'This invite link has expired. Ask your friend for a new one.');
      const room0 = await store.inServer(inv.srv, () => store.get(rkey(inv.code)));
      if (!room0 || room0.aborted) fail(404, 'This invite link has expired. Ask your friend for a new one.');
      if (room0.players.w && room0.players.b) fail(409, `${inv.host} already has someone to play. Ask for a new link.`);
      await rate(req, 'joins');
      const now = Date.now(), u = await newGuest(body.name, inv.srv, inv.exp, inv.code);
      try {
        const { room, result } = await store.inServer(inv.srv, () => mutateRoom(inv.code, (r) => {
          if (r.aborted) fail(404, 'That game was cancelled.');
          const c = !r.players.w ? 'w' : !r.players.b ? 'b' : null;
          if (!c) fail(409, `${inv.host} already has someone to play. Ask for a new link.`);
          r.players[c] = seatInfo(u, r.cat || R.category(r.tc));
          if (r.clock) r.clock.ts = now;
          if (!r.guest) r.guest = { inv: body.inv, created: now, exp: inv.exp, owner: inv.host, keep: {}, club: null, member: { club: inv.club || null } };   // a signed-in member's game: unrated from now on
          return { joined: true };
        }));
        await store.inServer(inv.srv, () => RT.publish('room:' + room.code, 's', { v: room.v }));
        return { ...pub(u), token: u.token, code: room.code, snap: snapshot(room, u.name, now, { w: now, b: now, spec: {} }) };
      } catch (e) { await store.del(ukey(u.name)); throw e; }
    },

    // a signed-in member waiting in a game copies a guest link: the guest plays them, then signs up into their server to rematch
    async guest_link(req, body) {
      const u = await auth(req);
      if (u.guest) fail(403, 'Sign up first.');
      await needOn();
      const code = String(body.code || '').toUpperCase(), room = await store.get(rkey(code));
      if (!room || seatOf(room, u.name) === 's') fail(404, 'No game of yours with that code.');
      if (room.players.w && room.players.b) fail(400, 'Your game already has two players.');
      const servers = await getServers(), sv = servers.list.find((s) => s.id === srvOf(u));
      let inv = room.guestInv && (await store.get('ginv:' + room.guestInv));
      if (!inv || inv.exp < Date.now()) {
        const id = newInv(), exp = Date.now() + GUEST_DAYS * DAY;
        await store.set('ginv:' + id, { code, srv: srvOf(u), host: u.name, exp, club: sv ? sv.name : null }, GUEST_DAYS * 86400);
        await mutateRoom(code, (r) => { r.guestInv = id; }, { live: false });
        return { invite: id };
      }
      return { invite: room.guestInv };
    },

    // "Challenge another friend": a second link, to a new game of the guest's own (the same link is handed out until somebody uses it)
    async guest_challenge(req) {
      const u = await auth(req), now = Date.now();
      if (!u.guest || u.srv !== AREA || !u.grv) fail(403, 'Not a guest.');
      await needOn();
      if (u.chal) {
        const inv = await store.get('ginv:' + u.chal), r = inv && (await store.get(rkey(inv.code)));
        if (r && !(r.players.w && r.players.b)) return { ok: true, invite: u.chal };
      }
      await rate(req, 'games');
      const inv = newInv(), room = await makeRoom({ w: seatInfo(u, R.category(TC)), b: null }, TC, now, { fmt: 'mar', n: 0 }, null, { guest: { inv, created: now, exp: u.exp, owner: u.name, keep: {}, club: null, challenge: true } });
      await store.set('ginv:' + inv, { code: room.code, srv: AREA, host: u.name, exp: u.exp }, Math.max(120, Math.ceil((u.exp - now) / 1000)));
      u.chal = inv; u.chals = [...(u.chals || []), room.code].slice(-5); await saveGuest(u);
      return { ok: true, invite: inv };
    },

    // a club member copies the club's invite message: its code, which puts a friend on the club's leaderboard
    async club_invite(req) {
      const u = await auth(req);
      const sv = (await getServers()).list.find((s) => s.id === srvOf(u));
      if (u.guest || !sv || !sv.club || !sv.code) fail(404, 'No club code here.');
      return { ok: true, name: sv.name, code: sv.code };
    },

    async guest_rivalry(req, body) {
      const u = await auth(req), now = Date.now();
      if (!u.guest || !u.grv) fail(403, 'Not a guest.');
      const room = await roomOf(pick(u, body));
      if (!room.guest) fail(404, 'No rivalry here.');
      const others = (u.chals || []).filter((c) => c !== room.code), rooms = others.length ? await store.getMany(others.map(rkey)) : [];
      const challenges = rooms.map((r, i) => (r && r.players.w && r.players.b ? { code: others[i], opp: [r.players.w.name, r.players.b.name].find((n) => n !== u.name), over: outcome(r).over } : null)).filter(Boolean);
      return { ok: true, code: room.code, main: room.code === u.grv, challenges, invite: room.guest.owner === u.name ? room.guest.inv : null, ...viewOf(room, u, now) };
    },

    // "Keep this rivalry": the other player sees "<name> wants to keep this rivalry" until they tap it too
    async guest_keep(req, body) {
      const u = await auth(req), now = Date.now();
      if (!u.guest || !u.grv) fail(403, 'Not a guest.');
      const { room } = await mutateRoom(pick(u, body), (r) => {
        if (!r.guest || r.guest.member) fail(400, 'This game has no rivalry to keep.');
        if (!r.match || r.match.games.length < MIN_KEEP) fail(400, 'Finish a game first.');
        if (r.guest.keep[u.name]) return { noWrite: true };
        r.guest.keep[u.name] = now;
      });
      await RT.publish('room:' + room.code, 's', { v: room.v });
      return { ok: true, ...viewOf(room, u, now) };
    },

    // the club before it exists, built from their real games
    async guest_preview(req, body) {
      const u = await auth(req), now = Date.now();
      if (!u.guest || !u.grv) fail(403, 'Not a guest.');
      let room = await roomOf(pick(u, body));
      if (!room.guest || !room.guest.keep[u.name]) fail(400, 'Tap Keep this rivalry first.');
      await ensureSaved(room);
      const v = viewOf(room, u, now), M = room.match, names = [u.name, v.opp];
      const rows = names.map((n) => { let w = 0, l = 0, d = 0; for (const g of M.games) { if (g.r === 'draw') { if (g.w === n || g.b === n) d++; } else if (g.win === n) w++; else if (g.w === n || g.b === n) l++; } return { name: n, w, l, d }; }).sort((a, b) => b.w - a.w || a.l - b.l);
      const last = M.games[M.games.length - 1], lg = last && last.id ? await store.get('game:' + last.id) : null;
      const dm = lg && (await store.get('dmg:' + lg.id)), rep = dm && dm.st === 'd' ? { card: dm } : lg ? cardOf(lg) : { skipped: 'no game' };
      return { ok: true, ...v, clubName: `${u.name} & ${v.opp}'s Club`, board: rows, matches: v.games.map((g) => ({ ...g, match: g.no })), last: lg ? { id: lg.id, ...rep } : null,
        reasons: ['Keep the record of every game between you', 'Rematch in one tap', 'Bring friends in with one code'] };
    },

    // an account with only a name, for someone who solved a few reel puzzles (public/solo.js). They are alone in an area of their own, not in the
    // servers list; it becomes their server when they ask for the link or add an email, so nothing they did has to move
    async signup_name(req, body) {
      await needOn();
      const name = cleanName(body.username);
      if (!NAME_RE.test(name)) fail(400, 'Pick a name with 2-16 letters, numbers, _ or -.');
      if (await getUser(name)) fail(409, 'That name is taken. Pick another one.');
      await rate(req, 'names');
      const u = { name, token: crypto.randomUUID(), elo: 1200, w: 0, l: 0, d: 0, created: Date.now(), srv: 'p' + crypto.randomBytes(6).toString('hex') };
      if (!(await store.create(ukey(name), u))) fail(409, 'That name is taken. Pick another one.');
      await store.inServer(u.srv, () => bumpLeaderboard(u));
      return { ok: true, ...pub(u), token: u.token };
    },
    async signup_email(req, body) {
      const u = await auth(req), email = String(body.email || '').trim().toLowerCase(), pw = String(body.password || '');
      if (u.guest || u.email) fail(400, 'This account already has an email.');
      if (!EMAIL_RE.test(email) || email.length > 254) fail(400, 'Enter a valid email address.');
      if (pw.length < 8 || pw.length > 128) fail(400, 'Password must be 8-128 characters.');
      const salt = crypto.randomBytes(16).toString('hex'), hash = (await scrypt(pw, salt)).toString('hex');
      if (!(await store.create(ekey(email), { name: u.name }))) fail(409, 'That email already has an account. Log in instead.');
      Object.assign(u, { email, salt, hash }); const recovery = newRecovery(u);
      await store.set(ukey(u.name), u);
      await ownServer(u).catch((e) => console.error('server not made:', e && e.message));   // the email is saved: they can still make it with the button
      return { ok: true, recovery };
    },
    // "Get my server link": no email needed
    async signup_server(req) {
      const u = await auth(req); if (u.guest || !/^p/.test(srvOf(u))) fail(400, 'You already have a server.');
      const s = await ownServer(u); if (s.owner !== u.name) fail(403, 'Only the owner can share this server.');
      return { ok: true, name: s.name, code: s.code };
    },

    // the club: a server, the creator's real account, the guest games as Match #1.., and a new game waiting in it
    async guest_club_create(req, body) {
      const u = await auth(req), now = Date.now();
      if (!u.guest || u.srv !== AREA || !u.grv) fail(403, 'Not a guest.');
      let room = await roomOf(pick(u, body)), g = room.guest;
      if (!g || !g.keep[u.name]) fail(400, 'Tap Keep this rivalry first.');
      if (g.club) fail(409, `${g.club.by} already made ${g.club.name}. Join it instead.`);
      const M = room.match, other = [room.players.w, room.players.b].map((p) => p && p.name).find((n) => n && n !== u.name);
      const email = String(body.email || '').trim().toLowerCase(), pw = String(body.password || ''), username = cleanName(body.username || u.name);
      const clubName = String(body.clubName || `${u.name} & ${other}'s Club`).replace(/\s+/g, ' ').trim().slice(0, 40);
      if (!clubName) fail(400, 'Give the club a name.');
      if (!NAME_RE.test(username)) fail(400, 'Username must be 2-16 letters, numbers, _ or -.');
      if (!EMAIL_RE.test(email) || email.length > 254) fail(400, 'Enter a valid email address.');
      if (pw.length < 8 || pw.length > 128) fail(400, 'Password must be 8-128 characters.');
      const renamed = username.toLowerCase() !== u.name.toLowerCase();
      if (renamed && (await getUser(username))) fail(409, 'That username is taken. Pick another one.');
      if (username.toLowerCase() === (other || '').toLowerCase()) fail(409, 'That is your friend\'s name. Pick another one.');
      if (await store.get(ekey(email))) fail(409, 'That email already has an account. Log in instead.');
      if (viewOf(room, u, now).playing) fail(400, 'Finish your game first.');
      await ensureSaved(room);
      await rate(req, 'clubs');
      // the club's entry in the servers list; its invite code is the server code
      let sv = null;
      for (let i = 0; i < 8 && !sv; i++) {
        const servers = await getServers(), id = String(servers.next || servers.list.length + 1), entry = { id, name: clubName, code: newServerCode(), club: true, owner: username, made: now };
        if (await saveServers(servers, { v: (servers.v || 0) + 1, next: +id + 1, list: [...servers.list, entry] })) sv = entry;
      }
      if (!sv) fail(409, 'Busy. Try again.');
      const salt = crypto.randomBytes(16).toString('hex'), hash = (await scrypt(pw, salt)).toString('hex');
      const nu = { name: username, email, salt, hash, token: crypto.randomUUID(), elo: 1200, w: 0, l: 0, d: 0, created: u.created, srv: sv.id, clubOwner: sv.id };
      const recovery = newRecovery(nu);
      if (!(await store.create(ekey(email), { name: username }))) fail(409, 'That email already has an account. Log in instead.');
      if (renamed) { if (!(await store.create(ukey(username), nu))) { await store.del(ekey(email)); fail(409, 'That username is taken. Pick another one.'); } await store.del(ukey(u.name)); }
      else await store.set(ukey(username), nu);                                                    // the same account, now permanent
      authCache.delete(u.name.toLowerCase()); authCache.delete(username.toLowerCase());
      const rn = (n) => (n && n.toLowerCase() === u.name.toLowerCase() ? username : n);
      // the guest games move into the club as Match #1, #2, #3, and the score carries over
      const carried = JSON.parse(JSON.stringify(M));
      carried.p = (carried.p || []).map(rn);
      carried.games = carried.games.map((x, i) => ({ ...x, w: rn(x.w), b: rn(x.b), win: x.win ? rn(x.win) : null, no: i + 1 }));
      const matches = [];
      for (let i = 0; i < M.games.length; i++) {
        const gm = M.games[i], rec = gm.id && (await store.get('game:' + gm.id));
        if (!rec) continue;
        const moved = { ...rec, guest: undefined, players: { w: { ...rec.players.w, name: rn(rec.players.w.name) }, b: { ...rec.players.b, name: rn(rec.players.b.name) } }, matchNo: i + 1, fromGuest: true };
        delete moved.guest;
        await store.inServer(sv.id, () => storeArchive(moved));
        matches.push({ no: i + 1, id: rec.id, w: moved.players.w.name, b: moved.players.b.name, result: rec.result, reason: rec.reason, moves: Math.ceil(rec.hist.length / 2) });
      }
      await store.inServer(sv.id, () => store.set('club', { name: clubName, owner: username, made: now, from: room.code, matches }));
      await store.inServer(sv.id, () => bumpLeaderboard(nu));
      const last = carried.games[carried.games.length - 1], white = last && last.b === username ? 'w' : last && last.b ? 'b' : 'w';
      const mk = await store.inServer(sv.id, () => makeRoom({ w: white === 'w' ? seatInfo(nu, R.category(TC)) : null, b: white === 'b' ? seatInfo(nu, R.category(TC)) : null }, TC, now, null, null, { match: carried }));
      await mutateRoom(room.code, (r) => { r.guest.club = { id: sv.id, name: clubName, by: username, was: u.name, room: mk.code, at: now, rename: { [u.name]: username } }; }, { live: false });
      await RT.publish('room:' + room.code, 's', { v: room.v + 1 });
      return { ok: true, ...pub(nu), token: nu.token, recovery, inviteCode: sv.code, clubName, code: mk.code, snap: snapshot(mk, username, now, { w: now, b: 0, spec: {} }) };
    },

    // the friend (or a guest invited by a member) signs up into the club: their games move too and they're seated in the waiting game
    async guest_club_join(req, body) {
      const u = await auth(req), now = Date.now();
      if (!u.guest || !u.grv) fail(403, 'Not a guest.');
      let sv, code, name = u.name, g = null;
      if (u.srv === AREA) {
        const room = await roomOf(pick(u, body)); g = room.guest;
        if (!g || !g.club) fail(400, 'Nobody has made a club yet.');
        sv = (await getServers()).list.find((s) => s.id === g.club.id); code = g.club.room;
        if (!sv) fail(404, 'That club is gone.');
      } else {
        sv = (await getServers()).list.find((s) => s.id === u.srv); code = u.grv;
        if (!sv) fail(404, 'That server is gone.');
      }
      const email = String(body.email || '').trim().toLowerCase(), pw = String(body.password || '');
      if (!EMAIL_RE.test(email) || email.length > 254) fail(400, 'Enter a valid email address.');
      if (pw.length < 8 || pw.length > 128) fail(400, 'Password must be 8-128 characters.');
      if (await store.get(ekey(email))) fail(409, 'That email already has an account. Log in instead.');
      const salt = crypto.randomBytes(16).toString('hex'), hash = (await scrypt(pw, salt)).toString('hex');
      const nu = { name, email, salt, hash, token: crypto.randomUUID(), elo: 1200, w: 0, l: 0, d: 0, created: u.created, srv: sv.id };
      const recovery = newRecovery(nu);
      if (!(await store.create(ekey(email), { name }))) fail(409, 'That email already has an account. Log in instead.');
      await store.set(ukey(name), nu);
      authCache.delete(name.toLowerCase());
      await store.inServer(sv.id, () => bumpLeaderboard(nu));
      // the games they played are in the club's archive under their name already (they moved with the club); seat them in the waiting game
      const seated = await store.inServer(sv.id, async () => {
        try {
          const { room } = await mutateRoom(code, (r) => {
            if (seatOf(r, name) !== 's') return { noWrite: true };
            const c = !r.players.w ? 'w' : !r.players.b ? 'b' : null;
            if (!c) return { noWrite: true };
            r.players[c] = seatInfo(nu, r.cat || R.category(r.tc));
            if (r.clock) r.clock.ts = now;
            if (r.guest) { r.guest = null; delete r.guest; }
            return { joined: true };
          });
          if (seatOf(room, name) !== 's' && outcome(room).over) {      // their game with the member is over: a new one waits for the rematch
            return await makeRoom({ w: seatInfo(nu, R.category(room.tc)), b: null }, room.tc, now);
          }
          if (seatOf(room, name) !== 's') { await RT.publish('room:' + room.code, 's', { v: room.v }); return room; }
        } catch (e) { /* the game is gone */ }
        return null;
      });
      return { ok: true, ...pub(nu), token: nu.token, recovery, clubName: sv.name, inviteCode: sv.code, code: seated ? seated.code : null, snap: seated ? snapshot(seated, name, now, { w: now, b: now, spec: {} }) : null };
    },
  };
  return { routes, archive, rate };
};
