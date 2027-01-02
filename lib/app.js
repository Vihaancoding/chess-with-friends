// API handler shared by local server.js and the Vercel function (api/index.js).
// Every call is POST /api?r=<route> with JSON body and x-name / x-token headers.
const crypto = require('crypto');
const zlib = require('zlib');
const Chess = require('../public/chess.js');
const store = require('./store');
const R = require('./rating');
const WC = require('./wc');
const Cyc = require('./cycles');
const RT = require('./realtime');
const Opening = require('../public/opening.js');
const Match = require('../public/match.js');
const Tour = require('../public/tournament.js');
const Riv = require('./rivalry');
const Dmg = require('./damage'), DmgEng = require('./damageeng'), DmgText = require('./damagetext'), DmgCard = require('./damagecard');
const Fair = require('./fairplay');
const PZ = require('./puzzles'), PZAI = require('./puzzleai'), CLIPAI = require('./clipai'), STUDY = require('./studyai');
const MStats = require('./movestats');
const Streaks = require('./streaks');
const SH = require('./streakhunt');
const DP = require('./dailypuz');
const SD = require('./showdown');
const Rec = require('./records');
const MM = require('./matchmaking');
const Place = require('./placement');
const BW = require('./bw');
const Reels = require('./reels');
const Story = require('./reelstory');
const Excite = require('../public/excite.js');
const King = require('./king');
const Trib = require('./tribunal');
const Sf = require('./sfserver');
const FairAn = require('./fairan'), FairModel = require('./fairmodel'), M_LEVELS = FairModel.LEVELS;
const BJ = require('./browserjobs');
const openingsTsv = () => require('../public/openings.js').OPENINGS_TSV;   // ~400 KB: loaded the first time a game is archived

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const NAME_RE = /^[A-Za-z0-9_-]{2,16}$/;
const START_ELO = 1200, ROOM_TTL = 3 * 3600, CHALLENGE_TTL = 10 * 60e3;
const TOUR_ROOM_TTL = 14 * 86400;                                     // a tournament match can sit between games for days
const WC_ROOM_TTL = 365 * 86400;                                       // a title match has no time limit, so its room must not vanish
const GUEST_DAYS = 7;                                                  // a guest account and its rivalry live for a week
const roomTtl = (r) => (r && r.guest ? GUEST_DAYS * 86400 : r && r.wc ? WC_ROOM_TTL : r && r.tour ? TOUR_ROOM_TTL
  : r && r.players && r.players.w && r.players.b && !r.expired && !outcome(r).over ? 25 * 3600   // an unfinished game is kept until it expires (a day)
  : ROOM_TTL);
const other = (c) => (c === 'w' ? 'b' : 'w');

// ---------- request stage timing (sent as a Server-Timing header; also logged when PERF=1) ----------
const TM = Symbol('timing');
function tmark(req, name) {
  const t = req && req[TM]; if (!t) return;
  const n = performance.now(); t.marks.push([name, n - t.last]); t.last = n;
}
const perfLog = [];
const PERF_HDR = !!process.env.PERF;
const LP_MS = 5000;                                                   // a waiting game heartbeat (sync with w): presence counts a player as there for 7 s
// Run non-critical work after the response is on its way. On Vercel this uses waitUntil so the work is not cut off.
function later(p) {
  let cap;
  p = Promise.race([Promise.resolve(p), new Promise((_, rej) => { cap = setTimeout(() => rej(new Error('took over 25s, dropped')), 25000); })])
    .catch((e) => console.error('background task failed:', e && e.message)).finally(() => clearTimeout(cap));
  const ctx = globalThis[Symbol.for('@vercel/request-context')];
  const c = ctx && ctx.get && ctx.get();
  if (c && c.waitUntil) { c.waitUntil(p); return null; }
  return process.env.VERCEL || process.env.SERVERLESS ? p : null;   // serverless with no waitUntil (Netlify): caller awaits it before responding
}

const GUEST_MAX_GAMES = 3;                                             // games two guests can play before they keep the rivalry or let it go
const GUEST_OK = new Set(['visit', 'reel_puzzle', 'reel_puzzle_try', 'reel_puzzle_show', 'reel_puzzle_play', 'resume', 'room', 'sync', 'move', 'resign', 'rematch', 'draw_offer', 'draw_accept', 'draw_decline', 'game_chat', 'game_chat_send', 'game_get', 'pause_request', 'pause_respond', 'presence', 'rtc_signal', 'guest_rivalry', 'guest_challenge', 'guest_keep', 'guest_preview', 'guest_club_create', 'guest_club_join']);
class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const fail = (code, msg) => { throw new HttpError(code, msg); };

// ---------- users ----------
const ukey = (n) => 'user:' + n.toLowerCase();
const getUser = (n) => store.get(ukey(n));
const saveUser = (u) => store.set(ukey(u.name), u);
const isBanned = (u) => !!(u && u.banUntil && u.banUntil > Date.now());
// lowercase names of the banned players among `names`: their streaks are disqualified from the boards and the crown
async function bannedOf(names) { const us = await store.getMany(names.map(ukey)); return new Set(names.filter((n, i) => isBanned(us[i])).map((n) => n.toLowerCase())); }
// the banned players on the whole board, from the flag in the leaderboard index (kept in step at every ban and unban by banChanged).
// The first call on a server flags the bans made before the index carried them.
const lbBan = (lb, n) => !!(lb[n] && lb[n].ban > Date.now());
async function lbBanned() {
  let lb = (await lbGet()) || {};
  if (!(await store.get('lbbansync'))) {
    const us = await store.getMany(Object.keys(lb).map(ukey)), hit = us.filter((u) => isBanned(u) && !lbBan(lb, u.name));
    if (hit.length) { await bumpLeaderboard(...hit); lb = (await lbGet()) || {}; }
    await store.set('lbbansync', { at: Date.now(), n: hit.length });
  }
  return { lb, banned: new Set(Object.keys(lb).filter((n) => lbBan(lb, n)).map((n) => n.toLowerCase())) };
}
// banned players last, everything else in the board's own order
const banLast = (banned, nameOf = (x) => x.name) => (a, b) => banned.has(nameOf(a).toLowerCase()) - banned.has(nameOf(b).toLowerCase());
async function banChanged(t) { if (isBanned(t)) RT.revoke(t.name); await store.inServer(srvOf(t), () => cycleGone(t.name, isBanned(t) ? 'ban' : null)).catch((e) => console.error('cycle forfeit failed:', e && e.message)); await bumpLeaderboard(t).catch((e) => console.error('leaderboard ban flag failed:', e && e.message)); await kingRecheck(t.name).catch((e) => console.error('king recheck failed:', e && e.message)); }
const pub = (u) => {
  const ratings = R.summary(u);
  return { name: u.name, elo: ratings.blitz.r, ratings, w: u.w || 0, l: u.l || 0, d: u.d || 0, topic: RT.userTopic(u), srv: srvOf(u), ns: store.prefix(srvOf(u)), ...(u.guest ? { guest: true } : {}) };
};
const lbEntry = (u) => ({ ...(u.place && !u.place.done ? { placing: 1 } : {}), ratings: Object.fromEntries(Object.entries(R.summary(u)).map(([c, x]) => { const rec = u.ratings && u.ratings[c]; return [c, rec && rec.last ? { ...x, last: rec.last } : x]; })),   // last: the latest rated game (the leaderboard's activity rule)
   w: u.w || 0, l: u.l || 0, d: u.d || 0, ...(isBanned(u) ? { ban: u.banUntil } : {}) });   // ban: banned players rank last everywhere
const LB_IDLE = 14 * 864e5, lbGroup = (x) => (x.prov ? 2 : x.idle ? 1 : 0);
const seatInfo = (u, cat) => { const x = R.show(R.ratingOf(u, cat)); return { name: u.name, elo: x.r, prov: x.prov }; };

// The leaderboard index { name: entry } is shared by every game end and signup on the server, so it is changed with
// compare-and-swap (a plain read-then-write lost players when two games ended or two people signed up at once).
// Its version lives in the map as "v" (never a player: names are 2+ characters); lbGet() hides it from readers.
async function lbGet() { const lb = await store.get('lb'); if (lb && 'v' in lb) { const { v, ...rest } = lb; return rest; } return lb; }
async function lbEdit(fn) {
  for (let i = 0; i < 12; i++) {
    const raw = await store.get('lb'), prevV = raw ? raw.v : null, lb = { ...(raw || {}) };
    delete lb.v;
    fn(lb);
    const next = { ...lb, v: (prevV || 0) + 1 };
    if (raw ? await store.cas('lb', next, prevV) : await store.create('lb', next)) return;
  }
  fail(503, 'Busy, try again.');
}
// hid: an admin looking inside a server that was made for someone else. They are on none of its lists (moveUser sets it)
async function bumpLeaderboard(...users) {
  users = users.filter((u) => !u.hid);
  if (!users.length) return;
  await lbEdit((lb) => { for (const u of users) lb[u.name] = lbEntry(u); });
}

// ---------- servers ----------
// Every player belongs to one server (u.srv; accounts from before servers existed are on Server 1). New players
// join with the server's code; Server 1 never has one, so nobody new gets in there. Admins create servers,
// change codes, move players and switch themselves between servers.
const srvOf = (u) => (u && u.srv) || '1';
// admins decide which servers a player may switch to (u.srvAccess = extra server ids; admins may use all)
const srvAllowed = (u, servers) => servers.list.filter((x) => x.id === srvOf(u) || u.admin || (u.srvAccess || []).includes(x.id));
const SERVER1 = { id: '1', name: 'Server 1', code: null };
const SRV_ID = /^(\d{1,3}|p[0-9a-f]{12})$/;                              // p…: the area of someone who signed up with only a name (signup_name in lib/guestplay.js)
async function getServers() {
  const s = await store.get('servers');
  return s && Array.isArray(s.list) ? s : { list: [SERVER1], next: 2 };
}
// SERVER OWNERS: an admin can make one player the owner of a server (servers.list[i].owner). An owner sits between
// players and admins, and only on their own server (every request already runs on the player's own server): they
// rename it and manage its join code, mute and unmute its players, delete chat messages, and run every tournament on
// it (start, add players, set and reverse results, delete), suspend a player there, end a stuck game, post the
// server's announcement, clear its lobby chat, remove a picture, pause its competitions and switch its Damage Report.
// Nothing else: no admin page, no emails or passwords, no bans, no other servers. What they do is written down
// ('ownlog'), for them and the admins to read.
// HELPERS: up to 3 players the owner picks (servers.list[i].helpers). They mute and unmute, delete chat messages and end stuck games there; the rest stays the owner's.
const lcName = (n) => String(n || '').toLowerCase();
const ownsSrv = (u, servers) => { const x = u && servers.list.find((y) => y.id === srvOf(u)); return !!(x && x.owner && lcName(x.owner) === lcName(u.name)); };
const HELPERS = 3, helpsSrv = (u, servers) => { const x = u && servers.list.find((y) => y.id === srvOf(u)); return !!(x && (x.helpers || []).some((n) => lcName(n) === lcName(u.name))); };
async function isOwner(u) { return !!u && !u.admin && ownsSrv(u, await getServers()); }
async function isStaff(u) { if (!u) return false; const servers = await getServers(); return !!u.admin || ownsSrv(u, servers) || helpsSrv(u, servers); }
// an admin, or the owner of the server this request runs on: returns { u, servers, s } (s = this server's entry)
async function needOwner(req, helperToo) {
  const u = await auth(req), servers = await getServers(), s = servers.list.find((y) => y.id === srvOf(u));
  if (!s || !(u.admin || ownsSrv(u, servers) || (helperToo && helpsSrv(u, servers)))) fail(403, 'Only the server owner can do this.');
  return { u, servers, s };
}
// a player the owner may act on: on this server, not an admin, not themselves
async function ownPlayer(u, s, name, verb) {
  const t = await getUser(String(name || ''));
  if (!t || srvOf(t) !== s.id) fail(404, 'No such player on your server.');
  if (t.admin) fail(400, `You can't ${verb} an admin.`);
  if (lcName(t.name) === lcName(u.name)) fail(400, `You can't ${verb} yourself.`);
  if (!u.admin && lcName(s.owner) !== lcName(u.name) && [s.owner, ...(s.helpers || [])].some((n) => lcName(n) === lcName(t.name))) fail(403, `A helper can't ${verb} the owner or another helper.`);
  return t;
}
const ownLog = (u, text) => editList('ownlog', (l) => [{ by: u.name, at: Date.now(), text }, ...l].slice(0, 60)).catch((e) => console.error('owner log failed:', e && e.message));
// An admin (or the owner, their own server) can pause a server: nothing in its competitions is decided or moved on by itself (tournament deadlines and
// strikes, inactive forfeits, scheduled tournament starts, the World Championship). Games can still be played and
// organizers can still act by hand. On resume every running tournament's clock moves on by the time it was paused.
async function srvPaused() { const s = await getServers(), x = s.list.find((y) => y.id === store.server()); return !!(x && x.paused); }
async function srvShiftClocks(ms) {
  const ids = chatList(await store.get('tours')).filter((x) => x.phase === 'signup' || x.phase === 'groups' || x.phase === 'ko').map((x) => x.id);
  for (const id of ids) await mutateTour(id, (t) => {
    if (t.startAt) t.startAt += ms;
    if (t.started && (t.phase === 'groups' || t.phase === 'ko')) t.started += ms;
    for (const f of Tour.allFixtures(t)) if (!f.res && f.due) f.due += ms;
  }).catch((e) => console.error('pause shift failed:', e.message));
  await wcMutate((d) => { if (d.next) d.next += ms; else return false; }).catch(() => {});
}
const newServerCode = () => Array.from(crypto.randomBytes(6), (x) => ALPHABET[x % ALPHABET.length]).join('');
const serverName = (servers, id) => (servers.list.find((x) => x.id === id) || { name: 'Server ' + id }).name;
// Server 1 takes players without a code only on a brand-new site (so the first person can sign up and claim
// admin) and in local development with in-memory storage.
async function server1Open() {
  if (!store.persistent && !process.env.CLOSED_SERVER1) return true;
  const lb = await store.inServer('1', () => lbGet());
  return !lb || !Object.keys(lb).length;
}
// A player looked up by name from another player's request: only visible when they share a server.
async function peerUser(name) {
  const t = await getUser(name);
  return t && srvOf(t) === store.server() ? t : null;
}
// ---------- @mentions ----------
// "@name" in the lobby, game or tournament chat notifies that player (same server only): pushed to them at once,
// and kept in "mentions:<name>" for a week so a player whose live updates are down, or who was away, still gets it.
const MENTION_RE = /(^|[^A-Za-z0-9_-])@([A-Za-z0-9_-]{2,16})(?![A-Za-z0-9_-])/g;
const MENTION_TTL = 7 * 86400, MENTION_MAX = 5;
const mentionsKey = (n) => 'mentions:' + n.toLowerCase();
function mentionNames(text) {
  const out = new Map();
  for (const m of String(text).matchAll(MENTION_RE)) if (!out.has(m[2].toLowerCase())) out.set(m[2].toLowerCase(), m[2]);
  return [...out.values()].slice(0, MENTION_MAX);
}
// where: { kind: 'lobby' | 'game' | 'tour', code (game), tid + title (tournament) }
async function notifyMentions(u, text, where) {
  const names = mentionNames(text).filter((n) => n.toLowerCase() !== u.name.toLowerCase());
  await Promise.all(names.map(async (n) => {
    const t = await peerUser(n);
    if (!t) return;
    const m = { id: crypto.randomUUID().slice(0, 10), from: u.name, text, ts: Date.now(), ...where };
    await editList(mentionsKey(t.name), (list) => [...list.filter((x) => Date.now() - x.ts < MENTION_TTL * 1000), m].slice(-20), MENTION_TTL)
      .catch((e) => console.error('mention save failed:', e.message));
    await RT.publish(RT.userTopic(t), 'ping', { why: 'mention', m });
  }));
}
const mentionLater = async (u, text, where) => { if (!mentionNames(text).length) return; const bg = later(notifyMentions(u, text, where)); if (bg) await bg; };

// takes a name off a server's player list and its online list (which keeps "last seen" for a week)
async function offLists(id, name) {
  await store.inServer(id, async () => {
    await lbEdit((lb) => { delete lb[name]; });
    for (let i = 0; i < 6; i++) {
      const raw = await store.get('online');
      if (!raw || !raw.list || !raw.list[name]) return;
      const { [name]: gone, ...list } = raw.list;
      if (await store.cas('online', { ...raw, v: (raw.v || 0) + 1, list }, raw.v)) return;
    }
  });
}
// HANDOVER (servers.list[i].hand): a server an admin made for someone else. The first person to sign up with its code owns it.
async function claimServer(id, name) {
  for (let i = 0; i < 6; i++) {
    const cur = await getServers(), s = cur.list.find((x) => x.id === id);
    if (!s || !s.hand || s.owner) return;
    if (await saveServers(cur, { ...cur, v: (cur.v || 0) + 1, list: cur.list.map((x) => (x.id === id ? { ...x, owner: name } : x)) })) return;
  }
}
async function moveUser(t, to) {
  const from = srvOf(t);
  if (from === to) return;
  if (t.admin) await offLists(from, t.name);
  else await store.inServer(from, () => lbEdit((lb) => { delete lb[t.name]; }));
  t.srv = to;
  if (t.admin && ((await getServers()).list.find((x) => x.id === to) || {}).hand) t.hid = 1; else delete t.hid;
  await saveUser(t);
  authCache.delete(t.name.toLowerCase());
  await store.inServer(to, () => bumpLeaderboard(t));
  await store.inServer(from, () => RT.publish(RT.userTopic(t), 'ping', { why: 'moved' })); RT.revoke(t.name);   // their open tabs reload into the new server
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const ekey = (e) => 'email:' + e;
const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 32, (e, k) => (e ? rej(e) : res(k))));

// g: who Google says it is (lib/google.js); then there is no password, and the email is Google's
async function signup(body, g = null) {
  const email = g ? g.email : String(body.email || '').trim().toLowerCase(), pw = String(body.password || ''), name = String(body.username || '').trim();
  if (!EMAIL_RE.test(email) || email.length > 254) fail(400, 'Enter a valid email address.');
  if (!g && (pw.length < 8 || pw.length > 128)) fail(400, 'Password must be 8-128 characters.');
  if (!NAME_RE.test(name)) fail(400, 'Username must be 2-16 letters, numbers, _ or -.');
  const scode = normCode(body.server);
  let srv = scode ? (await getServers()).list.find((x) => x.code && x.code === scode) : null;
  const approved = !scode ? await store.get('areq:ok:' + email) : null;                // an admin approved this email and chose its server
  if (approved) srv = (await getServers()).list.find((x) => x.id === approved.srv) || null;
  if (!scode && !approved && (await server1Open())) srv = SERVER1;
  if (!srv) fail(400, scode ? "That server code doesn't work. Check it with whoever gave it to you." : 'Enter the server code you were given, or request access below.');
  if (await store.get(ekey(email))) fail(409, 'That email already has an account. Log in instead.');
  if (await getUser(name)) fail(409, 'That username is taken. Pick another one.');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = g ? '' : (await scrypt(pw, salt)).toString('hex');
  const u = { name, email, salt, hash, ...(g ? { gsub: g.sub } : {}), token: crypto.randomUUID(), elo: START_ELO, w: 0, l: 0, d: 0, created: Date.now(), srv: srv.id };
  const recovery = g ? undefined : newRecovery(u);
  // insert-only: two sign-ups racing for the same name or email must not overwrite each other's account
  if (!(await store.create(ukey(name), u))) fail(409, 'That username is taken. Pick another one.');
  if (!(await store.create(ekey(email), { name }))) { await store.del(ukey(name)); fail(409, 'That email already has an account. Log in instead.'); }
  if (g) await store.set('gsub:' + g.sub, { name });
  await store.inServer(srv.id, () => bumpLeaderboard(u));
  if (srv.hand && !srv.owner) await claimServer(srv.id, name).catch((e) => console.error('server handover failed:', e && e.message));   // the account is made either way; an admin can still set the owner
  if (approved) await store.del('areq:ok:' + email);
  return { ...pub(u), token: u.token, recovery };
}

async function login(body) {
  const email = String(body.email || '').trim().toLowerCase(), pw = String(body.password || '');
  const fk = 'fail:' + email;
  const fails = (await store.get(fk)) || 0;
  if (fails >= 8) fail(429, 'Too many attempts. Try again in 15 minutes.');
  const m = await store.get(ekey(email));
  const u = m && (await getUser(m.name));
  const got = await scrypt(pw, u ? u.salt : 'x'.repeat(32)); // same work whether or not the account exists
  if (!u || !u.hash || !crypto.timingSafeEqual(got, Buffer.from(u.hash, 'hex'))) {
    await store.set(fk, fails + 1, 900);
    fail(401, 'Wrong email or password.');
  }
  if (fails) await store.del(fk);
  return { ...pub(u), token: u.token };
}

// ---------- account recovery ----------
// Two ways back in after a forgotten password, both ending in a new password and a new session token
// (which signs out every other device):
//  1. a recovery code, shown once at sign-up (and whenever it is regenerated); only its hash is stored
//  2. a one-time reset link, emailed when an email service is configured (SMTP_USER + SMTP_PASS, e.g. a Gmail
//     address and app password, or RESEND_API_KEY + MAIL_FROM),
//     or created by an admin from the admin panel and passed on by hand
const sha = (x) => crypto.createHash('sha256').update(String(x)).digest('hex');
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const RESET_TTL = 30 * 60, ADMIN_RESET_TTL = 24 * 3600;
const smtpOn = () => !!(process.env.SMTP_USER && process.env.SMTP_PASS);
const brevoOn = () => !!(process.env.BREVO_API_KEY && process.env.MAIL_FROM);
const gmailOn = () => !!(process.env.GMAIL_SCRIPT_URL && process.env.ADMIN_KEY);   // your own Gmail through a Google Apps Script (docs/gmail-script.js)
const mailOn = () => gmailOn() || brevoOn() || smtpOn() || !!(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
const appUrl = () => (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : process.env.SERVERLESS && process.env.URL ? process.env.URL : 'http://localhost:' + (process.env.PORT || 3000))).replace(/\/$/, '');

// Make a fresh recovery code (XXXX-XXXX-XXXX-XXXX) for u, store its hash and return the plain code once.
function newRecovery(u) {
  const b = crypto.randomBytes(16);
  const code = Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join('').match(/.{4}/g).join('-');
  u.recovery = sha(normCode(code));
  return code;
}

async function setPassword(u, pw) {
  if (pw.length < 8 || pw.length > 128) fail(400, 'Password must be 8-128 characters.');
  u.salt = crypto.randomBytes(16).toString('hex');
  u.hash = (await scrypt(pw, u.salt)).toString('hex');
  u.token = crypto.randomUUID();                       // sign out everywhere else
  authCache.delete(u.name.toLowerCase()); RT.revoke(u.name);
  if (u.email) await store.del('fail:' + u.email);     // lift any login lockout
}

// A personal sign-in link for an email to everyone ({link}): opens the site signed in, once, within SIGNIN_TTL. Only its hash
// is stored, like reset links, so the store never holds a working link.
const SIGNIN_TTL = 14 * 86400;
// every player on the admin's server, or on every server (scope 'all'): the ones on a leaderboard (anyone who played)
async function adminPlayers(me, scope) {
  const servers = scope === 'all' ? (await getServers()).list.map((x) => x.id) : [srvOf(me)];
  const names = new Set();
  for (const id of servers) for (const n of Object.keys((await store.inServer(id, () => lbGet())) || {})) names.add(n);
  return (await Promise.all([...names].map((n) => getUser(n)))).filter(Boolean);
}
async function newSigninLink(u) {
  const code = crypto.randomBytes(24).toString('base64url');
  await store.set('signin:' + sha(code), { name: u.name, ts: Date.now() }, SIGNIN_TTL);
  return `${appUrl()}/?signin=${code}`;
}
async function useSigninLink(body) {
  const code = String(body.code || ''), k = 'signin:' + sha(code);
  const t = code && (await store.get(k));
  const u = t && (await getUser(t.name));
  if (!u) fail(400, 'This sign-in link has expired or was already used. Log in with your email and password.');
  await store.del(k);                                    // one use
  return { ...pub(u), token: u.token };
}
async function newResetToken(u, ttl) {
  const token = crypto.randomBytes(24).toString('base64url');
  await store.set('reset:' + sha(token), { name: u.name, ts: Date.now() }, ttl);
  return token;
}

let smtp = null;
async function sendMail(to, subject, text, { html, headers } = {}) {   // html: the designed version beside the text (lib/promo.js)
  if (gmailOn()) {
    // a Google Apps Script web app in the admin's own Gmail (docs/gmail-script.js): plain HTTPS, so it works on hosts that
    // block email (Render free), with no email service, card or domain. It checks ADMIN_KEY (learnt from the first email), so nobody else can use it.
    const r = await fetch(process.env.GMAIL_SCRIPT_URL, {
      method: 'POST', redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ key: String(process.env.ADMIN_KEY).trim(), to, subject, text, html, name: (/^(.*?)\s*</.exec(process.env.MAIL_FROM || '') || [])[1] || 'Chess With Friends' }),
    });
    const j = await r.json().catch(() => null);
    if (!j || !j.ok) throw new Error(`Gmail script ${r.status}: ${(j && j.error) || 'no answer (is the script deployed for "Anyone"?)'}`);
    return;
  }
  if (brevoOn()) {
    // Brevo's HTTP API: works on hosts that block outgoing SMTP (Render's free plan). MAIL_FROM = a sender verified in Brevo,
    // either "you@gmail.com" or "Chess <you@gmail.com>"
    const m = /^(.*?)\s*<([^>]+)>$/.exec(process.env.MAIL_FROM.trim()), email = m ? m[2] : process.env.MAIL_FROM.trim(), name = (m && m[1]) || 'Chess';
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { email, name }, to: [{ email: to }], subject, textContent: text, htmlContent: html, headers }),
    });
    if (!r.ok) throw new Error(`Brevo ${r.status}: ${await r.text()}`);
    return;
  }
  if (smtpOn()) {
    // SMTP (Gmail by default: SMTP_USER = the address, SMTP_PASS = an app password)
    if (!smtp) {
      const port = +process.env.SMTP_PORT || 465;
      smtp = require('nodemailer').createTransport({
        host: process.env.SMTP_HOST || 'smtp.gmail.com', port, secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS.replace(/\s+/g, '') },   // Gmail shows app passwords with spaces
      });
    }
    await smtp.sendMail({ from: process.env.MAIL_FROM || `Chess <${process.env.SMTP_USER}>`, to, subject, text, html, headers });
    return;
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject, text, html, headers }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
}

// Recovery code + new password. The used code is replaced by a new one, returned so the player can save it.
async function recover(body) {
  const email = String(body.email || '').trim().toLowerCase(), code = normCode(body.code), pw = String(body.password || '');
  const fk = 'rfail:' + email;
  const fails = (await store.get(fk)) || 0;
  if (fails >= 5) fail(429, 'Too many attempts. Try again in 15 minutes.');
  const m = EMAIL_RE.test(email) ? await store.get(ekey(email)) : null;
  const u = m && (await getUser(m.name));
  const ok = u && u.recovery && code.length === 16 && crypto.timingSafeEqual(Buffer.from(sha(code), 'hex'), Buffer.from(u.recovery, 'hex'));
  if (!ok) {
    await store.set(fk, fails + 1, 900);
    fail(401, 'That email and recovery code do not match.');
  }
  await setPassword(u, pw);
  const recovery = newRecovery(u);
  await saveUser(u);
  await store.del(fk);
  return { ...pub(u), token: u.token, recovery };
}

// Email a reset link. Always answers the same way so it can't be used to find out who has an account.
async function forgot(body) {
  const email = String(body.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) fail(400, 'Enter a valid email address.');
  const dev = !mailOn() && !store.persistent;
  if (!mailOn() && !dev) fail(501, "Email resets aren't set up on this server. Use your recovery code, or ask an admin for a reset link.");
  const sent = { ok: true, msg: 'If that email has an account, a reset link is on its way. It works for 30 minutes.' };
  if (await store.get('fmail:' + email)) return sent;    // one email a minute per address
  await store.set('fmail:' + email, 1, 60);
  const m = await store.get(ekey(email));
  const u = m && (await getUser(m.name));
  if (!u) return sent;
  const link = `${appUrl()}/?reset=${await newResetToken(u, RESET_TTL)}`;
  if (dev) { console.log(`\n  Password reset link for ${u.name} (no email service configured): ${link}\n`); return sent; }
  await sendMail(email, 'Reset your Chess password',
    `Hi ${u.name},\n\nSomeone (hopefully you) asked to reset the password for your Chess account.\n` +
    `Open this link within 30 minutes to choose a new one:\n\n${link}\n\nIf you didn't ask for this, ignore this email; your password stays the same.`);
  return sent;
}

// Use a reset link: one-time token + new password.
async function resetWithToken(body) {
  const token = String(body.token || ''), pw = String(body.password || '');
  if (pw.length < 8 || pw.length > 128) fail(400, 'Password must be 8-128 characters.');
  const k = 'reset:' + sha(token);
  const t = token && (await store.get(k));
  const u = t && (await getUser(t.name));
  if (!u) fail(400, 'This reset link has expired or was already used. Ask for a new one.');
  await store.del(k);
  await setPassword(u, pw);
  await saveUser(u);
  return { ...pub(u), token: u.token };
}

// Resume a saved session on this device (name + token kept in localStorage).
async function resume(body) {
  const u = await getUser(String(body.name || ''));
  if (u && body.token && body.token === u.token) return { ...pub(u), token: u.token };
  fail(401, 'Please sign in again.');
}

async function needAdmin(req) {
  const u = await auth(req);
  if (!u.admin) fail(403, 'Admins only.');
  return u;
}

// Hot game routes only need "is this token valid for this name": cache that per warm instance.
const authCache = new Map();
async function authFast(req) {
  if (req.autopost) return req.autopost;                          // the posting timer (lib/autopost.js), only on its own routes
  const n = String(req.headers['x-name'] || '').toLowerCase(), tok = req.headers['x-token'];
  const c = authCache.get(n);
  if (c && c.token === tok && c.exp > Date.now()) return c.u;
  const u = await auth(req);
  if (isBanned(u) && !u.admin) return u;                          // let through on a page that explains the ban only: remembered, it would open every other route
  authCache.set(n, { token: u.token, exp: Date.now() + 60e3, u: { name: u.name, token: u.token, srv: u.srv, guest: !!u.guest, hid: u.hid } });
  if (authCache.size > 2000) authCache.delete(authCache.keys().next().value);
  return u;
}

const BAN_OK = new Set(['visit', 'me', 'ping', 'fair_cases', 'fair_comment', 'fair_appeal', 'resume']);   // a banned player can still see the case and appeal
// A server owner's suspension (u.srvOut = { server id: until }) counts on that server only. The player can still watch, do
// puzzles and finish the game they are in, but starts no game and writes nowhere.
const OUT_NO = new Set(['create', 'accept', 'challenge', 'rematch', 'mm_join', 'mm_pick', 'place_ask', 'cycle_play', 'cycle_propose', 'tour_play', 'tour_create', 'tour_join', 'showdown_answer',
  'chat_send', 'game_chat_send', 'tour_chat_send', 'feat_add', 'poll_idea', 'fair_comment', 'lounge_create', 'lounge_chat', 'lounge_reply', 'lounge_sit', 'lounge_table', 'lounge_study_note', 'lounge_board', 'result_send']);
const srvOutOf = (u) => { const t = u && !u.admin && u.srvOut && u.srvOut[srvOf(u)]; return t > Date.now() ? t : 0; };
const outFail = (t) => fail(403, `The server owner suspended you on this server ${t >= Trib.PERM_UNTIL ? 'until they lift it' : 'until ' + new Date(t).toUTCString()}. You can still watch and do puzzles.`);
// the other player of a game about to start: suspended meanwhile, so it doesn't start
async function outPeer(name) { const t = await getUser(name); if (t && srvOutOf(t)) fail(409, `${t.name} can't play on this server right now.`); }
// what a player just suspended still had open: the search for an opponent, a challenge sent, a placement request
async function outWithdraw(t) {
  const lname = lcName(t.name), ok = 'outbox:' + lname, [out, pr] = await Promise.all([store.get(ok), store.get(placeReqKey(t.name))]);
  await mutateMM((q, now) => { MM.prune(q, now); if (!MM.cancel(q, t.name)) return { noWrite: true }; });
  if (pr && !pr.taken) { await placeWithdraw(pr); await store.del(placeReqKey(t.name)); }
  if (out && out.status === 'pending') { if (!out.place) { await editList('inbox:' + lcName(out.to), (l) => (l.some((c) => c.id === out.id) ? l.filter((c) => c.id !== out.id) : l), 3600); await notifyName(out.to, 'ping'); } await store.del(ok); }
}
async function auth(req) {
  if (req.autopost) return req.autopost;
  const name = req.headers['x-name'], token = req.headers['x-token'];
  const u = name && token ? await getUser(String(name)) : null;
  if (!u || u.token !== token) fail(401, 'Please sign in again.');
  if (u.banUntil && u.banUntil > Date.now() && !u.admin && !BAN_OK.has(new URL(req.url || '/', 'http://x').searchParams.get('r'))) fail(403, u.banUntil >= Trib.PERM_UNTIL ? 'This account is banned.' : `This account is banned until ${new Date(u.banUntil).toUTCString()}.`);
  { const t = srvOutOf(u); if (t && OUT_NO.has(new URL(req.url || '/', 'http://x').searchParams.get('r'))) outFail(t); }
  const c = authCache.get(u.name.toLowerCase());
  if (c && c.u.srv !== u.srv) authCache.delete(u.name.toLowerCase());   // moved to another server on another instance
  return u;
}

// ---------- fair play ----------
const FAIR_EXT_MAX = 30, FAIR_GAMES = 20, FAIR_BUDGET_MS = 6000;   // Vercel stops a request at 10 s
const fairExtKey = (n) => 'fairext:' + n.toLowerCase();
const fairScanKey = (n) => 'fairscan:' + n.toLowerCase();
// A player's recent finished games long enough to judge: past the opening with some middlegame to look at.
async function fairGames(lname) {
  return chatList(await store.get('games:' + lname)).filter((x) => x.id && x.moves >= Fair.SKIP_PLIES + 16).slice(0, FAIR_GAMES);
}
// the detector's standing for a player: the worst of their last ten analysed games (5 when a tribunal confirmed a violation)
function detSummary(hist, conf) {
  const last = hist.slice(-10), worst = last.reduce((m, e) => (e.p < m.p ? e : m), { p: 1, level: 1 });
  return { level: conf.length ? 5 : worst.level || 1, label: conf.length ? M_LEVELS[5] : M_LEVELS[worst.level || 1], p: worst.p, games: hist.length, confirmed: conf.length, shift: FairModel.historyShift(hist.map((e) => ({ Z: e.Z }))) };
}
// Per player for the admin list: extension reports, the last verdict, and how many recent games await a check.
async function fairSummaries(names) {
  const keys = names.flatMap((n) => [fairExtKey(n), fairScanKey(n), 'games:' + n.toLowerCase(), FairAn.histKey(n), 'fconf:' + n.toLowerCase()]);
  const vals = keys.length ? await store.getMany(keys) : [];
  const out = {};
  names.forEach((n, i) => {
    const ext = chatList(vals[i * 5]), scan = vals[i * 5 + 1], seen = (scan && scan.games) || {}, hist = Array.isArray(vals[i * 5 + 3]) ? vals[i * 5 + 3] : [], conf = chatList(vals[i * 5 + 4]);
    const rows = chatList(vals[i * 5 + 2]).filter((x) => x.id && x.moves >= Fair.SKIP_PLIES + 16).slice(0, FAIR_GAMES);
    out[n.toLowerCase()] = { ext: ext.length, lastExt: ext[0] ? ext[0].ts : 0, verdict: scan ? scan.verdict : null, pending: rows.filter((x) => !(x.id in seen)).length, det: detSummary(hist, conf) };
  });
  return out;
}

// ---------- rooms ----------
const OUTAGE = require('./outage');
const rkey = (c) => 'room:' + c;
const PREP = 'pausereports';                                        // emergency pauses an opponent reported
// a clip's card as the browser sent it, cut down to what the AI may see
function clipCardOf(c) {
  c = c || {};
  return { w: String(c.w || '').slice(0, 40), b: String(c.b || '').slice(0, 40), result: c.result, reason: String(c.reason || '').slice(0, 60), plies: +c.plies || 0,
    label: String(c.label || '').slice(0, 40), score: +c.score || 0, headline: String(c.headline || '').slice(0, 200), line: String(c.line || '').slice(0, 300),
    low: c.low && +c.low.ply ? { ply: +c.low.ply, label: String(c.low.label || '').slice(0, 40) } : null,
    ...(c.moment && typeof c.moment === 'object' ? { moment: Object.fromEntries(['k', 'cat', 'head', 'victim', 'breaker', 'tourName', 'stage'].map((k) => [k, String(c.moment[k] ?? '').slice(0, 80)]).concat([['len', +c.moment.len || null], ['gap', +c.moment.gap || null], ['secs', +c.moment.secs || null], ['ply', +c.moment.ply || null]])) } : {}) };
}
async function prepList() {                                                 // with done: the game is over and saved, so the admin can open it
  const list = chatList(await store.get(PREP)), games = list.length ? await store.getMany(list.map((r) => 'game:' + (r.game || '-'))) : [];
  return list.map((r, i) => ({ ...r, done: !!games[i] }));
}
const LIVE_TTL = 30 * 60e3;
const saveRoom = async (r, live = true) => {
  await Promise.all([store.set(rkey(r.code), r, roomTtl(r)), live ? touchLive(r, Date.now()) : null]);
};

// Read-modify-write a room safely. fn(room) changes it (or throws); the write only lands if nobody else
// wrote in between (compare-and-swap on room.v), otherwise we re-read and run fn again.
// Warm instances keep the last room they saw, so a move usually skips the database read entirely; the CAS
// still guarantees correctness, and anything decided on a stale copy is retried on fresh data.
const roomCache = new Map();
const chatRate = new Map();
function chatThrottle(key) {
  const now = Date.now(), last = chatRate.get(key) || 0;
  if (now - last < 700) fail(429, 'Slow down a little.');
  chatRate.delete(key); chatRate.set(key, now);
  if (chatRate.size > 2000) chatRate.delete(chatRate.keys().next().value);
}

// Chat logs are stored as { v, list }. Older data is a bare array; both read the same.
const chatList = (raw) => (Array.isArray(raw) ? raw : raw && Array.isArray(raw.list) ? raw.list : []);
// Change a stored list (chat log, game index) without losing entries when two writers land at the same moment
// (compare-and-swap on v). fn(list, v) returns the new list, or the same list to skip the write.
// Gold names: a thank-you for the move to the new address. Every account made before the move gets a gold name until GOLD_UNTIL.
// A name joins the list ('goldnames', one per server) the first time that player checks in after the move; 'me' sends the list.
const GOLD_KEY = 'goldnames', GOLD_BEFORE = Date.UTC(2026, 11, 15), GOLD_UNTIL = Date.UTC(2027, 0, 15);
const goldAdded = new Set();                                  // per-instance: names already on the list (saves a write per check-in)
const goldOk = (u) => Date.now() < GOLD_UNTIL && !(u.created && u.created >= GOLD_BEFORE);
// the list as it will be once this player is on it (their own write runs in the background)
function goldList(u, raw) {
  if (Date.now() >= GOLD_UNTIL) return [];
  const list = chatList(raw), lc = u.name.toLowerCase();
  return goldOk(u) && !list.some((n) => String(n).toLowerCase() === lc) ? [...list, u.name] : list;
}
async function goldJoin(u, raw) {
  const lc = u.name.toLowerCase();
  if (!goldOk(u) || goldAdded.has(lc)) return;
  if (!chatList(raw).some((n) => String(n).toLowerCase() === lc))
    await editList(GOLD_KEY, (cur) => (cur.some((n) => String(n).toLowerCase() === lc) ? cur : [...cur, u.name]), Math.ceil((GOLD_UNTIL - Date.now()) / 1000) + 86400);
  goldAdded.add(lc); if (goldAdded.size > 5000) goldAdded.clear();
}
async function editList(key, fn, ttl, busy = 'Busy, try again.') {
  for (let i = 0; i < 6; i++) {
    const raw = await store.get(key);
    const prevV = raw && !Array.isArray(raw) ? raw.v : null;
    const cur = chatList(raw), v = (prevV || 0) + 1, list = fn(cur, v);   // v doubles as the chat message number
    if (list === cur) return cur;
    const next = { v, list };
    // an expired row still blocks create(); after one clash, overwrite it
    const ok = raw == null ? (await store.create(key, next, ttl)) || (i > 0 && (await store.set(key, next, ttl), true))
      : await store.cas(key, next, prevV, ttl);
    if (ok) return next.list;
  }
  fail(503, busy);
}
const editChat = (key, fn, ttl) => editList(key, fn, ttl, 'Chat is busy, try again.');
// ---------- who is online: one shared map { name: { ts, st } }, refreshed by lobby polls and game heartbeats ----------
const ONLINE_MS = 60e3, ONLINE_REFRESH = 25e3, SEEN_MS = 7 * 86400e3, OFFLINE_SHOWN = 50;
const onlineSeen = new Map();                                   // per-instance throttle: name -> { ts, st } last written
// online players (by name), then offline ones: most recently seen first, then everyone else on the leaderboard
// A player in a live game with a move in the last 2 minutes is playing, even if their own presence write was missed.
function onlineList(raw, lb, live, me, now) {
  const map = { ...((raw && raw.list) || {}) };
  for (const g of live || []) {
    if (now - g.ts > 120e3) continue;
    for (const p of [g.w, g.b]) if (p && (!map[p.name] || now - map[p.name].ts >= ONLINE_MS)) map[p.name] = { ts: now, st: 'playing' };
  }
  if (!map[me] || now - map[me].ts >= ONLINE_MS) map[me] = { ts: now, st: 'lobby' };
  const on = [], off = [];
  for (const [name, x] of Object.entries(map)) (now - x.ts < ONLINE_MS ? on : off).push({ name, st: x.st, seen: x.ts });
  for (const name of Object.keys(lb || {})) if (!map[name]) off.push({ name, seen: 0 });
  on.sort((a, b) => a.name.localeCompare(b.name));
  off.sort((a, b) => (b.seen - a.seen) || a.name.localeCompare(b.name));
  return on.map(({ name, st }) => ({ name, st })).concat(off.slice(0, OFFLINE_SHOWN).map(({ name, seen }) => ({ name, st: 'offline', seen })));
}
async function markOnline(u, st, raw0) {
  if (u.hid) return;
  const name = u.name, now = Date.now(), last = onlineSeen.get(name);
  if (last && last.st === st && now - last.ts < ONLINE_REFRESH) return;
  onlineSeen.set(name, { ts: now, st });
  if (onlineSeen.size > 2000) onlineSeen.delete(onlineSeen.keys().next().value);
  for (let i = 0; i < 4; i++) {
    const raw = i === 0 && raw0 !== undefined ? raw0 : await store.get('online');
    const cur = raw && raw.list && raw.list[name];
    if (cur && cur.st === st && now - cur.ts < ONLINE_REFRESH) return;
    const list = {};
    const kept = Object.entries((raw && raw.list) || {}).filter(([, x]) => now - x.ts < SEEN_MS).sort((a, b) => b[1].ts - a[1].ts).slice(0, 500);
    for (const [n, x] of kept) list[n] = x;                      // keep a week of "last seen" times
    list[name] = { ts: now, st };
    const next = { v: ((raw && raw.v) || 0) + 1, list };
    const ok = raw == null ? (await store.create('online', next)) || (i > 0 && (await store.set('online', next), true))
      : await store.cas('online', next, raw.v);
    if (ok) return;
  }
}
// a room for read-only checks (who is seated): the warm cache is fine, otherwise read it
async function roomFor(code) { const c = roomCache.get(code); return c ? JSON.parse(c) : loadRoom(code); }
function cachePut(room) {
  OUTAGE.seen(room);
  roomCache.delete(room.code); roomCache.set(room.code, JSON.stringify(room));
  if (roomCache.size > 500) roomCache.delete(roomCache.keys().next().value);
}
async function mutateRoom(code, fn, { live = true, req = null } = {}) {
  code = String(code || '').toUpperCase();
  let useCache = roomCache.has(code);
  for (let attempt = 0; attempt < 6; attempt++) {
    const room = useCache ? JSON.parse(roomCache.get(code)) : await loadRoom(code);
    tmark(req, useCache ? 'cache' : 'read');
    const prevV = room.v;
    let result;
    try { result = await fn(room); }
    catch (e) { if (useCache && e instanceof HttpError) { useCache = false; continue; } throw e; }
    tmark(req, 'validate');
    if (result && result.noWrite) {
      if (useCache) { useCache = false; continue; }   // only trust "nothing to do" on fresh data
      return { room, result };
    }
    room.v = (prevV || 0) + 1;
    const pend = room._settle; delete room._settle;
    const ok = await store.cas(rkey(room.code), room, prevV, roomTtl(room));
    tmark(req, 'write');
    if (ok) {
      cachePut(room);
      const doLive = typeof live === 'function' ? live(room) : live;
      if (pend) await applySettle(room, pend);
      if (doLive) { const bg = later(touchLive(room, Date.now())); if (bg) await bg; }
      return { room, result };
    }
    useCache = false; roomCache.delete(code);
    // If nobody else changed the room, the conditional write itself is not working on this database:
    // never let that break a game; write normally and stop using the conditional write in this instance.
    const fresh = await store.get(rkey(code));
    if (fresh && fresh.v === prevV) {
      console.error('conditional write did not match an unchanged row; falling back to plain writes');
      store.casBroken = true;
      await store.set(rkey(room.code), room, roomTtl(room));
      cachePut(room);
      if (pend) await applySettle(room, pend);
      return { room, result };
    }
  }
  fail(409, 'The game is busy. Please try again.');
}
const hname = (req) => String(req.headers['x-name'] || '').toLowerCase();

// Public list of games in progress (for the lobby "Live games" / spectating).
async function touchLive(room, now) {
  const list = ((await store.get('live')) || []).filter((g) => g.code !== room.code && now - g.ts < LIVE_TTL);
  if (room.players.w && room.players.b && !outcome(room).over && !room.lounge && !room.anon && !room.guest)   // private-room, anonymous and guest games are not listed
    list.push({
      code: room.code, tc: room.tc, moves: room.moves.length, ts: now,
      w: { name: room.players.w.name, elo: room.players.w.elo }, b: { name: room.players.b.name, elo: room.players.b.elo },
      ...(room.match ? { mx: matchTag(room) } : {}),
    });
  await store.set('live', list, 3600);
  if (room.players.w && room.players.b && !outcome(room).over) await curAdd(room).catch(() => {});
}

// Each player's unfinished online games ("cur:<name>"), so the lobby can offer Rejoin after they leave a game.
const CUR_MAX = 5;
async function curAdd(room) {
  for (const c of ['w', 'b']) {
    const k = 'cur:' + room.players[c].name.toLowerCase(), list = (await store.get(k)) || [];
    if (!list.includes(room.code)) await store.set(k, [room.code, ...list].slice(0, CUR_MAX), 7 * 86400);
  }
}
async function curGames(name, now, live) {
  const k = 'cur:' + name.toLowerCase(), saved = (await store.get(k)) || [];
  // also my games from the public live list (games that began before this list existed, or whose write was missed)
  const list = [...new Set([...saved, ...(live || []).filter((g) => g.w.name === name || g.b.name === name).map((g) => g.code)])].slice(0, CUR_MAX * 2);
  if (!list.length) return [];
  const rooms = await store.getMany(list.map(rkey)).catch(() => []);
  const out = [], keep = [];
  list.forEach((code, i) => {
    const r = rooms[i], me = r && (r.players.w && r.players.w.name === name ? 'w' : r.players.b && r.players.b.name === name ? 'b' : null);
    if (!r || !me || !r.players.w || !r.players.b || outcome(r).over || tick({ ...r, clock: r.clock && { ...r.clock } }, now, LAG_MAX)) return;
    keep.push(code);
    const opp = r.players[me === 'w' ? 'b' : 'w'];
    out.push({ code, color: me, opp: r.anon ? 'Anonymous opponent' : opp.name, elo: r.anon ? null : opp.elo, ...(r.anon ? { anon: true } : {}), tc: r.tc, moves: r.moves.length, myTurn: r.state.turn === me, exp: gameExpiry(r), ...(r.match ? { mx: matchTag(r) } : {}) });
  });
  if (keep.join() !== saved.join()) await store.set(k, keep.slice(0, CUR_MAX), 7 * 86400).catch(() => {});
  return out;
}

// a match in the live list: format, game number and each colour's score, e.g. { t: 'Bo5', g: 3, w: 1.5, b: 0.5 }
function matchTag(room) {
  const m = room.match, pts = Match.score(m).pts;
  return { t: Match.short(m), g: m.games.length + 1, w: pts[room.players.w.name] || 0, b: pts[room.players.b.name] || 0, a: !!room.arma };
}

// The "live" list is only rewritten every few moves, so read each game's current position for whose turn it is.
async function withTurns(list) {
  if (!list.length) return list;
  const states = await store.getMany(list.map((g) => rkey(g.code)), 'state').catch(() => []);
  return list.map((g, i) => (states[i] && states[i].turn ? { ...g, turn: states[i].turn, full: states[i].full } : g));
}

async function loadRoom(code) {
  const room = await store.get(rkey(String(code || '').toUpperCase()));
  if (!room) fail(404, 'No game with that code.');
  cachePut(room);
  return room;
}

function cleanTc(tc) {
  if (!tc || !(tc.base >= 30)) return null;
  const out = { base: Math.min(tc.base | 0, 10800), inc: Math.max(0, Math.min(tc.inc | 0, 180)) };
  // a second stage, like a world championship: after your move `at`, `add` more seconds and `inc` a move from then on
  const st = tc.stage;
  if (st && st.at >= 10 && st.at <= 80) out.stage = { at: st.at | 0, add: Math.max(0, Math.min(st.add | 0, 7200)), inc: Math.max(0, Math.min(st.inc | 0, 180)) };
  return out;
}

function freshGame(room, now) {
  room.shut = null;                                   // SHUT UP restrictions never carry over into another game
  room.state = Chess.initial();
  room.moves = [];
  room.last = null;
  room.resigned = null;
  room.timeout = null;
  room.settled = false;
  room.delta = null;
  room.ratings = null;
  room.unrated = false;
  room.startedAt = null;
  room.since = now;                                   // unfinished games expire a day after this (gameExpiry)
  room.expired = false;
  room.endedAt = null;
  room.aborted = false;
  room.archived = null;
  room.rematch = [];
  room.rematchSeries = null;
  room.arma = false;
  room.hist = [];
  room.mt = []; room.ck = []; room.lastAt = null;
  room.positions = { [Chess.key(room.state)]: 1 };
  room.rep = false;
  room.drawn = false;
  room.drawOffer = null;
  room.offerLog = { w: -1, b: -1 };
  room.paused = false; room.pausedMs = 0; room.pauseReq = null; room.resumeReady = []; room.resumeAt = {}; room.pauseCount = { w: 0, b: 0 }; room.emerg = {}; room.emergAsk = null; room.pauseKind = null; room.pauseBy = null;
  room.clock = room.tc ? { w: room.tc.base * 1000, b: room.tc.base * 1000, ts: now } : null;
}

const newRoomCode = () => Array.from({ length: 5 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
// fixed: create the room under this code or return null if it exists (tournament rooms, reserved in the tournament first)
async function makeRoom(players, tc, now, match = null, fixed = null, extra = null) {
  const ctc = cleanTc(tc), fmt = Match.clean(match && match.wc && !(extra && extra.wc) ? null : match);   // a title-match format only for the real title match
  for (let i = 0; i < 8; i++) {
    const code = fixed || newRoomCode();
    const room = { code, tc: ctc, cat: R.category(ctc), players, seen: {}, v: 1, ...(fmt ? { match: Match.start(fmt) } : {}), ...(extra || {}) };
    freshGame(room, now);
    if (await store.create(rkey(code), room, roomTtl(room))) {     // one insert, no read-before-write
      cachePut(room);
      const bg = later(touchLive(room, now)); if (bg) await bg;
      return room;
    }
    if (fixed) return null;
  }
  fail(503, 'Could not create a game. Try again.');
}

const seatOf = (room, name) =>
  room.players.w && room.players.w.name === name ? 'w' : room.players.b && room.players.b.name === name ? 'b' : 's';

// An online game left unfinished ends a day after it began: a draw, no rating change. Tournament games never expire.
const GAME_EXPIRE = 86400e3;
const gameExpiry = (room) => (room.tour || room.wc || !(room.since || room.startedAt) ? null : (room.since || room.startedAt) + GAME_EXPIRE);

function outcome(room) {
  if (room.expired) return { over: true, result: 'draw', reason: 'expired after a day', check: false };
  if (room.aborted) return { over: true, result: 'draw', reason: 'ended by an admin', check: false };
  if (room.resigned) return { over: true, result: other(room.resigned), reason: 'resignation', check: false };
  if (room.forfeit) return { over: true, result: other(room.forfeit), reason: 'fair play forfeit', check: false };
  if (room.timeout) return { over: true, ...Chess.flagged(room.state, room.timeout), check: false };
  if (room.drawn) return { over: true, result: 'draw', reason: 'agreement', check: false };
  const st = Chess.status(room.state);
  if (!st.over && room.rep) return { over: true, result: 'draw', reason: 'threefold repetition', check: false };
  return st;
}

// Lag compensation (like lichess): a move is charged from when its request arrived, and the time the network took is
// given back, up to LAG_MAX per move, from a small per-player bank (LAG_BANK, refilled by LAG_REFILL a move), so a
// tampered client can win at most about half a second a move. The browser says how much it showed on the clock (body.cl).
const LAG_MAX = 1000, LAG_BANK = 3000, LAG_REFILL = 500;
function lagComp(room, seat, now, cl) {
  if (!room.tc || cl == null || !Number.isFinite(+cl)) return 0;
  const left = room.clock[seat] - (now - room.clock.ts);                    // what the server says is left
  const bank = room.lagb && room.lagb[seat] != null ? room.lagb[seat] : LAG_BANK;
  return Math.round(Math.max(0, Math.min(+cl - left, LAG_MAX, bank)));
}
// Flag the side to move if their clock has run out. Returns true if state changed.
// grace: how far past zero the clock must be. Others' requests use LAG_MAX, so a move still on its way is not beaten by a flag.
function tick(room, now, grace = 0) {
  if (room.expired || room.resigned || room.forfeit || room.timeout || room.drawn || room.rep || room.aborted) return false;
  const ex = gameExpiry(room);
  if (ex && now >= ex && room.players.w && room.players.b && !Chess.status(room.state).over) { room.expired = true; return true; }
  if (!room.tc || room.paused) return false;
  if (!room.players.w || !room.players.b || room.moves.length < 2) return false;
  if (Chess.status(room.state).over) return false;
  const t = room.state.turn;
  if (room.clock[t] - (now - room.clock.ts) <= -grace) { room.clock[t] = 0; room.timeout = t; return true; }
  return false;
}

// When a game ends inside a move/resign/etc, we only *mark* it (no database reads, no rating math).
// Ratings are computed afterwards by settleGame(), off the critical path, exactly once (CAS-protected).
function markEnded(room) {
  if (!outcome(room).over || room.settled || room.endedAt) return false;
  room.endedAt = Date.now();
  if (room.paused && room.pausedAt) room.pausedMs = (room.pausedMs || 0) + Math.max(0, room.endedAt - room.pausedAt);
  else if (room.clock && room.moves.length >= 2 && (room.resigned || room.drawn || room.forfeit || room.aborted || room.expired)) {   // the running clock is charged up to the end, so the final times are true
    room.clock[room.state.turn] = Math.max(0, room.clock[room.state.turn] - Math.max(0, room.endedAt - room.clock.ts)); room.clock.ts = room.endedAt;
  }
  const both = !!(room.players.w && room.players.b);
  if (room.match && both && !room.aborted && !room.expired) {                     // head-to-head match: score this game, maybe decide the match
    const o = outcome(room);
    Match.record(room.match, { id: gameId(room), w: room.players.w.name, b: room.players.b.name, result: o.result, reason: o.reason, moves: room.moves.length, arma: room.arma });
  }
  if (room.aborted || room.expired || !both || room.moves.length < 2) {   // like chess.com: no rating change before both sides moved
    room.settled = true;
    room.unrated = both && !room.aborted && (room.expired || room.moves.length < 2);
    return true;
  }
  room.settlePending = true;
  return true;
}
async function settleGame(code) {
  const { room, result } = await mutateRoom(code, async (r) => {
    if (r.settled || !outcome(r).over) return { noWrite: true };
    r.settled = true; r.settlePending = false;
    if (!r.endedAt) r.endedAt = Date.now();
    if (r.guest) { r.unrated = true; return; }                   // guest games are unrated and stay off every leaderboard
    const [uw, ub] = await Promise.all([getUser(r.players.w.name), getUser(r.players.b.name)]);
    if (!uw || !ub) return;
    const cat = r.cat || R.category(r.tc), o = outcome(r);
    const sw = o.result === 'w' ? 1 : o.result === 'b' ? 0 : 0.5;
    const ow = R.ratingOf(uw, cat), ob = R.ratingOf(ub, cat);
    // a player still placing (lib/placement.js): only their placement game is rated, and in its own way
    const [plW, plB] = await Promise.all([placingNow(uw), placingNow(ub)]);
    if (plW || plB) {
      const nc = plW ? 'w' : 'b', N = plW ? uw : ub, H = plW ? ub : uw, oN = plW ? ow : ob, oH = plW ? ob : ow, sN = plW ? sw : 1 - sw;
      if (!(r.place && r.place.who === N.name && !(plW && plB))) { r.unrated = true; r.placeBlock = N.name; return; }   // not their placement game: unrated for both
      let [nH] = R.rateGame(oH, oN, 1 - sN, r.endedAt);
      if (sN === 1) nH = { ...nH, r: oH.r, rd: oH.rd, vol: oH.vol, peak: oH.peak || 0, hist: [...(oH.hist || []), [r.endedAt, Math.round(oH.r), 'placement game: no loss']].slice(-150) };   // the helper's perk
      const g = { id: gameId(r), opp: H.name, slot: r.place.slot, r: oH.r, rd: oH.rd, s: sN, cat };
      const sim = Place.record(JSON.parse(JSON.stringify(N)), g, r.endedAt);
      const lineN = { before: Math.round(oN.r), after: Math.round(oN.r), delta: null, prov: !sim.done, place: { k: sim.k, of: Place.GAMES, done: sim.done, r: sim.r || null } };
      r.ratings = { [nc]: lineN, [other(nc)]: ratingLine(oH, nH) };
      r.delta = { w: r.ratings.w.delta, b: r.ratings.b.delta };
      r._settle = { cat, sw, place: { nc, g, nH } };
      return;
    }
    let [nw, nb] = R.rateGame(ow, ob, sw, r.endedAt);
    const farm = await farmScale(uw.name, ub.name, ow, ob, nw, nb, sw);
    if (farm) { [nw, nb] = farm.n; r.farm = farm.f; }
    if (r.anon) {                                                    // anonymous games count ANON_BOOST times, both ways
      const met = chatList(await store.get(pairLogKey(uw.name, ub.name)).catch(() => null)).filter((t) => Date.now() - t < WEEK_MS).length;
      r.boostOff = r.moves.length < ANON_MIN_PLIES ? 'short' : met >= ANON_PAIR_MAX ? 'again' : null;
      if (!r.boostOff) {
        const up = (o, n) => { const x = Math.max(100, o.r + (n.r - o.r) * ANON_BOOST), h = (n.hist || []).slice(); if (h.length) h[h.length - 1] = [h[h.length - 1][0], Math.round(x), `anonymous ×${ANON_BOOST}`]; return { ...n, r: x, peak: Math.max(o.peak || 0, Math.round(x)), hist: h }; };
        nw = up(ow, nw); nb = up(ob, nb); r.boost = ANON_BOOST;
      }
    }
    r.ratings = { w: ratingLine(ow, nw), b: ratingLine(ob, nb) };
    r.delta = { w: r.ratings.w.delta, b: r.ratings.b.delta };
    r._settle = { cat, sw, nw, nb, pair: true, ...(r.anon && r.boostOff !== 'short' ? { anon: true } : {}) };
  }, { live: false });
  if (!(result && result.noWrite)) await RT.publish('room:' + room.code, 's', { v: room.v });
  if (needsArchive(room)) await archiveGame(room);                // after the ratings, so the archive has them
  if (room.cycle) await cycleReport(room).catch((e) => console.error('cycle result failed:', e.message));
}
const ratingLine = (o, n) => ({ before: Math.round(o.r), after: Math.round(n.r), delta: Math.round(n.r) - Math.round(o.r), prov: R.provisional(n) });
// call after a mutation that may have ended the game
// ---------- lounges: private rooms where a group of friends chat and play each other, back and forth ----------
// A lounge ("lounge:<id>") has an owner, members and pending invites (same server only). Members chat in it, post open
// tables anyone in the lounge can sit at, challenge each other, and every game played from it counts on the lounge table.
const LOUNGE_MAX = 12, LCHAT_MAX = 80, LTABLE_TTL = 1800;
const lkey = (id) => 'lounge:' + String(id || '').replace(/[^a-z0-9]/gi, '').slice(0, 12);
const lmineKey = (n) => 'lmine:' + n.toLowerCase();
const ltopic = (id) => 'lobby:l-' + id;
async function loadLounge(id) { const l = await store.get(lkey(id)); if (!l) fail(404, 'No such room.'); return l; }
async function mutateLounge(id, fn) {
  for (let i = 0; i < 6; i++) {
    const l = await loadLounge(id), prevV = l.v;
    const r = await fn(l);
    if (r && r.noWrite) return { l, r };
    l.v = (prevV || 0) + 1;
    if (await store.cas(lkey(l.id), l, prevV)) return { l, r };
  }
  fail(409, 'That room is busy. Try again.');
}
// my list of rooms: [{ id, name, st: 'in' | 'invited' }]
const setMine = (name, id, roomName, st, kind, by) => editList(lmineKey(name), (list) => {
  const rest = list.filter((x) => x.id !== id);
  return st ? [...rest, { id, name: roomName, st, ...(kind === 'study' || kind === 'board' ? { kind } : {}), ...(by ? { by } : {}) }] : rest.length === list.length ? list : rest;
}).catch((e) => console.error('lounge list failed:', e.message));
const dropLounge = (l) => Promise.all([...l.invited.map((n) => setMine(n, l.id, l.name, null)), store.del(lkey(l.id)), store.del('lchat:' + l.id), store.del('lres:' + l.id), store.del('ltab:' + l.id), store.del('lstudy:' + l.id), store.del('lboard:' + l.id)]);
const inLounge = (l, name) => l.members.includes(name);
// board rooms: one shared blank board. board/turn is the setup; in play mode hist holds the moves played from it (no castling, only "no legal move" ends play)
const boardNew = () => ({ v: 1, board: new Array(64).fill(null), turn: 'w', mode: 'setup', hist: [], notes: [] });
const boardSt = (d) => { let st = { board: d.board.slice(), turn: d.turn, castle: { wK: false, wQ: false, bK: false, bQ: false }, ep: null, half: 0, full: 1 }; for (const m of d.hist) st = Chess.apply(st, m); return st; };
const lpush = (l, ev, d) => RT.publish(ltopic(l.id), ev, d || {}).catch(() => {});
// the table: wins/draws/losses per member from the games played in this lounge
function loungeTable(l, games, banned = new Set()) {
  const row = Object.fromEntries(l.members.map((n) => [n, { name: n, w: 0, d: 0, l: 0, pts: 0 }]));
  for (const g of games) {
    const W = row[g.w], B = row[g.b];
    for (const [x, o] of [[W, g.res === 'w'], [B, g.res === 'b']]) if (x) { if (g.res === 'draw') { x.d++; x.pts += 0.5; } else if (o) { x.w++; x.pts += 1; } else x.l++; }
  }
  return Object.values(row).map((x) => (banned.has(x.name.toLowerCase()) ? { ...x, banned: true } : x)).sort((a, b) => banLast(banned)(a, b) || b.pts - a.pts || b.w - a.w || a.name.localeCompare(b.name));   // banned members last
}
// a finished game played from a lounge is added to its record once (keyed by the game code)
async function recordLounge(room) {
  const o = outcome(room);
  if (!room.lounge || !o.over || room.aborted || !room.players.w || !room.players.b || room.moves.length < 2) return;
  await editList('lres:' + room.lounge, (list) => (list.some((x) => x.code === room.code) ? list : [...list, { code: room.code, w: room.players.w.name, b: room.players.b.name, res: o.result, at: Date.now() }].slice(-300)))
    .catch((e) => console.error('lounge result failed:', e.message));
  await RT.publish(ltopic(room.lounge), 'tbl', {}).catch(() => {});
}

async function afterEnd(room) {
  if (room.lounge) await recordLounge(room);
  if (room.wc) { const bg = later(wcTick(true).catch((e) => console.error('world championship update failed:', e && e.message))); if (bg) await bg; }
  if (room.cycle && room.settled && !room.settlePending && !room.ratings) { const bg = later(cycleReport(room).catch((e) => console.error('cycle result failed:', e.message))); if (bg) await bg; }   // unrated end: the fixture is free again
  const job = room.settlePending && !room.settled ? settleGame(room.code) : needsArchive(room) ? archiveGame(room) : null;
  if (job) { const bg = later(job); if (bg) await bg; }
  if (needsTourReport(room)) { const bg = later(reportTour(room)); if (bg) await bg; }
  else if (room.tour && room.match && room.match.games.length && !room.match.done) { const bg = later(tourProgress(room)); if (bg) await bg; }
}
// A tournament match's games so far are kept with the tournament too, so the score survives the room (a new room for the
// same match starts from it instead of 0-0).
async function tourProgress(room) {
  const T = room.tour, m = room.match;
  try {
    await mutateTour(T.id, (t) => {
      const f = Tour.find(t, T.fx);
      if (!f || f.res || f.room !== room.code || (f.mp && f.mp.games.length >= m.games.length)) return { noWrite: true };
      f.mp = JSON.parse(JSON.stringify(m));
    });
  } catch (e) { if (!(e instanceof HttpError && e.code === 404)) console.error('tournament progress failed:', e.message); }
}

// ---------- placement requests ----------
// "placereq:<newcomer>" = { id, from, tc, to: [names], ts, taken: { by, code } | null }: one open request at a time, sent as
// a challenge (with .place) to every candidate; the first to accept takes it and the others' copies are withdrawn.
const PLACE_TTL = CHALLENGE_TTL;
const placeReqKey = (n) => 'placereq:' + n.toLowerCase();
// the established players on this server: rating settled in their main time control, not banned, not placing
async function placePool() {
  const lb = (await lbGet()) || {}, out = [];
  for (const [name, st] of Object.entries(lb)) {
    if (lbBan(lb, name) || st.placing) continue;
    const rs = st.ratings || {}; let best = null;
    for (const c of R.CATS) { const x = rs[c]; if (x && x.n > 0 && !x.prov && (!best || x.n > best.n)) best = x; }
    if (best) out.push({ name, r: best.r });
  }
  return out;
}
// placement applies once the server has at least GAMES established players (a new server's first players play normally);
// a player who has started placing finishes it either way
async function placingNow(u) { if (!Place.active(u)) return false; if (u.place) return true; return (await placePool()).length >= Place.GAMES; }
const placeCands = async (u) => Place.candidates(u, await placePool());
const placeWithdraw = (req) => Promise.all(req.to.map((n) => editList('inbox:' + n.toLowerCase(), (list) => (list.some((c) => c.id === req.id) ? list.filter((c) => c.id !== req.id) : list), 3600).then(() => notifyName(n, 'ping')).catch(() => {})));
// a candidate accepts: first one wins (an insert-once marker), the game is made, the newcomer is taken into it
async function placeAccept(u, ch, now) {
  const key = placeReqKey(ch.from), req = await store.get(key);
  if (!req || req.id !== ch.id || req.taken || now - req.ts > PLACE_TTL) fail(410, 'Someone else already took this placement game.');
  const N = await getUser(ch.from);
  if (!N || !Place.active(N)) fail(410, `${ch.from} has finished their placement.`);
  if (!(await store.create('placetake:' + ch.id, { by: u.name }, 3600).catch(() => false))) fail(410, 'Someone else already took this placement game.');   // insert-once: the first accept wins
  await store.set(key, { ...req, taken: { by: u.name, at: now } }, PLACE_TTL / 1000);
  await placeWithdraw({ ...req, to: req.to.filter((n) => n !== u.name) });
  const cat = R.category(ch.tc), meFirst = Math.random() < 0.5, me = seatInfo(u, cat), them = seatInfo(N, cat);
  const room = await makeRoom({ w: meFirst ? me : them, b: meFirst ? them : me }, ch.tc, now, null, null, { place: { who: N.name, helper: u.name, slot: ch.place.slot } });
  const ok = 'outbox:' + N.name.toLowerCase(), out = await store.get(ok);
  if (out && out.id === ch.id) await store.set(ok, { ...out, to: u.name, status: 'accepted', code: room.code }, 600);
  await RT.publish(RT.userTopic(N), 'ping', { why: 'accepted', code: room.code, g: { players: room.players, tc: room.tc, cat: room.cat, v: room.v, match: null } }).catch(() => {});
  return { code: room.code, snap: snapshot(room, u.name, now, { w: now, b: now, spec: {} }) };
}

// Farming: beating the same much weaker player again and again. When the winner was rated FARM_GAP or more above the
// loser and the two have already played FARM_FREE rated games in the last 7 days, the rating change of this game (the winner's
// gain and the loser's loss alike) is scaled down: half for the next two games, a quarter for the two after, then nothing.
// Evenly matched rematches and upsets are never scaled. The pair's games are logged when a game is applied ("pairlog:").
const FARM_GAP = 150, FARM_FREE = 3, FARM_WIN = 7 * 864e5;
const pairLogKey = (a, b) => 'pairlog:' + [a.toLowerCase(), b.toLowerCase()].sort().join('|');
const farmFactor = (prior) => (prior < FARM_FREE ? 1 : prior < FARM_FREE + 2 ? 0.5 : prior < FARM_FREE + 4 ? 0.25 : 0);
async function farmScale(wn, bn, ow, ob, nw, nb, sw) {
  if (sw === 0.5) return null;
  const [hi, lo] = sw === 1 ? [ow, ob] : [ob, ow];
  if (hi.r - lo.r < FARM_GAP) return null;
  const log = chatList(await store.get(pairLogKey(wn, bn)).catch(() => null)).filter((t) => Date.now() - t < FARM_WIN);
  const f = farmFactor(log.length);
  if (f === 1) return null;
  const scale = (o, n) => { const r = o.r + (n.r - o.r) * f, h = (n.hist || []).slice(); if (h.length) h[h.length - 1] = [h[h.length - 1][0], Math.round(r), `same opponent again: ${Math.round(f * 100)}%`]; return { ...n, r, peak: Math.max(o.peak || 0, Math.round(r)), hist: h }; };
  return { f, n: [scale(ow, nw), scale(ob, nb)] };
}
// Farming reports: any placed player can report another for farming lower rated players, once each (within FARM_REP_MS).
// FARM_VOTES different reporters send the player through placement again (lib/placement.js again()); their rating is then
// set again from those 3 games. Each re-placement is logged ("farmlog") so an admin can see it and undo it.
const FARM_VOTES = 3, FARM_REP_MS = 30 * 864e5;
const farmRepKey = (n) => 'farmrep:' + n.toLowerCase();
const farmReports = async (n) => chatList(await store.get(farmRepKey(n)).catch(() => null)).filter((x) => Date.now() - x.at < FARM_REP_MS);
async function farmReplace(name, votes) {
  const t = await getUser(name); if (!t) return false;
  if (!Place.again(t, votes, Date.now())) return false;
  await saveUser(t); await bumpLeaderboard(t).catch(() => {});
  await store.del(farmRepKey(name)).catch(() => {});
  await editList('farmlog', (list) => [{ name: t.name, votes, at: Date.now() }, ...list].slice(0, 50), 0).catch(() => {});
  await RT.publish(RT.userTopic(t), 'ping', { why: 'note', text: 'You play your placement games again', more: `${votes.length} players reported you for farming lower rated players. Your next ${Place.GAMES} rated games are placement games, and they set your rating again.` }).catch(() => {});
  return true;
}
const farmLog = (a, b) => editList(pairLogKey(a, b), (list) => [...list.filter((t) => Date.now() - t < FARM_WIN), Date.now()].slice(-50), FARM_WIN / 1000);
async function applySettle(room, p) {
  const [uw, ub] = await Promise.all([getUser(room.players.w.name), getUser(room.players.b.name)]);
  if (!uw || !ub) return;
  if (p.place) {                                                    // a placement game: the newcomer's record, the helper's rating and perk
    const N = p.place.nc === 'w' ? uw : ub, H = p.place.nc === 'w' ? ub : uw, sH = 1 - p.place.g.s;
    const res = Place.record(N, p.place.g, Date.now());
    if (!res.dup) {
      H.ratings = { ...(H.ratings || {}), [p.cat]: p.place.nH };
      if (sH === 1) H.w = (H.w || 0) + 1; else if (sH === 0) H.l = (H.l || 0) + 1; else H.d = (H.d || 0) + 1;
      H.placeGiven = (H.placeGiven || 0) + 1; H.elo = R.show(R.ratingOf(H, 'blitz')).r;
      await Promise.all([saveUser(N), saveUser(H)]);
      await bumpLeaderboard(N, H);
    }
    return;
  }
  if (p.pair) await farmLog(uw.name, ub.name).catch((e) => console.error('pair log failed:', e.message));
  if (p.anon) { const t = Date.now(); uw.anonLast = t; ub.anonLast = t; }   // an anonymous game played: duty done, skips start again
  await saveRatings(uw, ub, { ...p, tour: !!room.tour });
  if (p.sw === 1 || p.sw === 0) { const bg = later(wcBounty(room, p.sw === 1 ? uw.name : ub.name, p.sw === 1 ? ub.name : uw.name).catch((e) => console.error('champion bounty failed:', e && e.message))); if (bg) await bg; }
}
async function saveRatings(uw, ub, p) {
  for (const [u, rec, s] of [[uw, p.nw, p.sw], [ub, p.nb, 1 - p.sw]]) {
    u.ratings = { ...(u.ratings || {}), [p.cat]: rec };
    if (s === 1) u.w = (u.w || 0) + 1; else if (s === 0) u.l = (u.l || 0) + 1; else u.d = (u.d || 0) + 1;
    u.elo = R.show(R.ratingOf(u, 'blitz')).r;
  }
  await Promise.all([saveUser(uw), saveUser(ub)]);
  await bumpLeaderboard(uw, ub);
}

// ---------- game archive ----------
// Every finished game (both players seated, at least one move) is saved for good as "game:<id>", built from the
// room's own authoritative record: the move list the server validated, the result, and the rating change.
// Each player also gets a summary row in "games:<name>" (newest first) so the archive lists without opening games.
// Saving is idempotent (fixed id, insert-only record, rows de-duplicated by id) and retried from the game's
// heartbeat until the room is marked archived, so a lost background task cannot lose a game.
const ARCHIVE_MAX = 1000;                                          // index rows kept per player; the games themselves are never dropped
const CAM_TYPES = ['who', 'here', 'poke', 'offer', 'answer', 'ice'], CAM_SPEC_TYPES = ['watch', 'unwatch', 'answer', 'ice'];
const camRate = new Map();                                                   // per instance: signals per player per minute
function camThrottle(name) {
  const now = Date.now(), k = name.toLowerCase(), r = camRate.get(k);
  if (!r || now > r.at) camRate.set(k, { at: now + 60e3, n: 1 }); else if (++r.n > 300) fail(429, 'Too many video signals.');
  if (camRate.size > 5000) camRate.clear();
}
// Spectators can chat during games (as they always could). Set GAME_CHAT_PLAYERS_ONLY=1 to keep a live game's chat to the two players.
// (Games played from a private room are already closed to everyone outside the room by privateGate.)
function gameChatGate(room, u) {
  if (process.env.GAME_CHAT_PLAYERS_ONLY !== '1' || !room || !room.players || !room.players.w || !room.players.b) return;
  if (seatOf(room, u.name) === 's' && !outcome(room).over) fail(403, 'Chat is for the two players while the game is in progress.');
}
const GAME_ID_RE = /^[A-Z0-9]{5}-[a-z0-9]{1,12}$/;
const gameId = (r) => (r.startedAt ? `${r.code}-${r.startedAt.toString(36)}` : null);
const needsArchive = (r) => !!(r.settled && !r.archived && !r.settlePending && r.endedAt && r.players.w && r.players.b && r.moves.length && gameId(r) && outcome(r).over);
const STYLE_MAX = 40;                                             // games a playstyle profile is built from
const archiveTried = new Map();                                    // per instance: game id -> last attempt (keeps heartbeats from piling up retries)

function archiveRow(g, c) {
  const opp = other(c), mine = g.ratings ? g.ratings[c] : null;
  return {
    id: g.id, code: g.code, at: g.endedAt, cat: g.cat, tc: g.tc, color: c, opp: g.players[opp].name,
    oppRating: g.ratings ? g.ratings[opp].before : g.players[opp].elo, result: g.result === 'draw' ? 'draw' : g.result === c ? 'win' : 'loss',
    reason: g.reason, rated: !!mine, ...(mine || {}), moves: g.hist.length, dur: g.dur, eco: g.eco, op: g.opening, ...(g.lounge ? { priv: 1 } : {}),
  };
}

// Saves a finished game and its two index rows. Safe to repeat: returns the copy saved first.
async function storeArchive(g0) {
  const fresh = await store.create('game:' + g0.id, g0), g = fresh ? g0 : (await store.get('game:' + g0.id)) || g0;
  if (fresh) await siteAdd(g).catch((e) => console.error('server stats update failed:', e.message));
  // a game that ended just before the archive existed already has a summary row (no id): replace it, don't duplicate it
  const legacy = (x) => !x.id && x.code === g.code && (x.at === g0.endedAt || x.at === g.endedAt);
  await Promise.all(['w', 'b'].map((c) => editList('games:' + g.players[c].name.toLowerCase(),
    (list) => (list.some((x) => x.id === g.id) ? list : [archiveRow(g, c), ...list.filter((x) => !legacy(x))].slice(0, ARCHIVE_MAX)))));
  await pairsAdd({ id: g.id, t: g.endedAt, w: g.players.w.name, b: g.players.b.name, result: g.result, plies: (g.hist || []).length, reason: g.reason })
    .catch((e) => console.error('rivalry index update failed:', e.message));   // the archive is what matters; the index can be rebuilt from it
  return g;
}

// ---------- the community rivalry index: one small record per pair of players on this server ----------
// Kept up to date as games are saved; built once from the existing archive (and again if it is ever lost).
const PAIRS = 'rpairs', PAIRS_MAX = 3000;
const pairsBuilding = new Map();                                            // per server: a rebuild in progress
function prunePairs(map) {
  const keys = Object.keys(map);
  if (keys.length <= PAIRS_MAX) return map;
  const keep = keys.sort((x, y) => map[y].last - map[x].last).slice(0, PAIRS_MAX), out = {};
  for (const k of keep) out[k] = map[k];
  return out;
}
async function pairsAdd(g) {
  for (let i = 0; i < 6; i++) {
    const rec = await store.get(PAIRS);
    if (!rec || !rec.built) return;                                        // not built yet: the rebuild will read this game from the archive
    const map = { ...rec.map };
    if (!Riv.pairAdd(map, g)) return;
    if (await store.cas(PAIRS, { ...rec, v: rec.v + 1, built: true, ver: rec.ver, map: prunePairs(map) }, rec.v)) return;
  }
}
async function pairsBuild() {
  const lb = (await lbGet()) || {}, names = Object.keys(lb).slice(0, 2000);
  for (let attempt = 0; attempt < 4; attempt++) {
    const rec = await store.get(PAIRS);
    const raws = [];
    for (let i = 0; i < names.length; i += 100) raws.push(...(await store.getMany(names.slice(i, i + 100).map((n) => 'games:' + n.toLowerCase()))));
    const map = {}, seen = new Set();
    raws.forEach((raw, i) => {
      for (const x of chatList(raw)) {
        const gid = x.id || (x.code && x.at ? `${x.code}:${x.at}` : null);  // older rows have no id: the same key the head-to-head page uses
        if (!gid || !x.opp || seen.has(gid)) continue;                     // each game once, from whichever player's archive has it
        seen.add(gid);
        const white = x.color === 'w', res = x.result === 'draw' ? 'draw' : (x.result === 'win') === white ? 'w' : 'b';
        Riv.pairAdd(map, { id: gid, t: x.at, w: white ? names[i] : x.opp, b: white ? x.opp : names[i], result: res, plies: x.moves == null ? 2 : x.moves, reason: x.reason });
      }
    });
    const next = { v: ((rec && rec.v) || 0) + 1, built: true, ver: 3, at: Date.now(), map: prunePairs(map) };
    if (rec ? await store.cas(PAIRS, next, rec.v) : await store.create(PAIRS, next)) return next;
  }
  return store.get(PAIRS);
}
async function pairsGet() {
  const rec = await store.get(PAIRS);
  const srv = store.server();
  // the index is rebuilt from the archive every half hour, so a game it missed can never leave the totals wrong for long
  if (rec && rec.built && (rec.ver !== 3 || Date.now() - (rec.at || 0) > 30 * 60e3) && !pairsBuilding.has(srv)) {
    pairsBuilding.set(srv, pairsBuild().finally(() => pairsBuilding.delete(srv)));
    const bg = later(pairsBuilding.get(srv)); if (bg) return bg;
  }
  if (rec && rec.built) return rec;
  if (!pairsBuilding.has(srv)) pairsBuilding.set(srv, pairsBuild().finally(() => pairsBuilding.delete(srv)));
  return pairsBuilding.get(srv);
}
// ---------- server stats for the home page: totals over every archived game on this server ----------
// Counted from the players' archive rows (each game once), saved in "sitestats" and recounted at most every 10 minutes.
const SITE = 'sitestats', SITE_EVERY = 10 * 60e3;
const siteBuilding = new Map(), siteMem = new Map();                       // per server: a recount in progress / the last copy for a minute
function siteCount(lists, now) {
  const t = { games: 0, moves: 0, checkmates: 0, draws: 0, resignations: 0, timeouts: 0, stalemates: 0, decisive: 0, today: 0, longest: 0, players: 0 };
  const seen = new Set(), who = new Set(), day = now - 86400e3;
  for (const { name, list } of lists) {
    let played = false;
    for (const x of list) {
      if (!x || !x.opp) continue;
      played = true;
      const gid = x.id || (x.code && x.at ? `${x.code}:${x.at}` : null);
      if (!gid || seen.has(gid)) continue;
      seen.add(gid);
      const plies = Number(x.moves) || 0, r = x.reason || '';
      t.games++; t.moves += plies; if (plies > t.longest) t.longest = plies;
      if (x.at > day) t.today++;
      if (x.result === 'draw') t.draws++; else t.decisive++;
      if (r === 'checkmate') t.checkmates++;
      else if (r === 'resignation') t.resignations++;
      else if (r === 'timeout') t.timeouts++;
      else if (r === 'stalemate') t.stalemates++;
    }
    if (played) who.add(name.toLowerCase());
  }
  t.players = who.size;
  return t;
}
async function siteBuild() {
  const lb = (await lbGet()) || {}, names = Object.keys(lb).slice(0, 5000), lists = [];
  for (let i = 0; i < names.length; i += 100) {
    const raws = await store.getMany(names.slice(i, i + 100).map((n) => 'games:' + n.toLowerCase()));
    raws.forEach((raw, j) => lists.push({ name: names[i + j], list: chatList(raw) }));
  }
  const now = Date.now(), prev = await store.get(SITE), rec = { v: ((prev && prev.v) || 0) + 1, at: now, totals: siteCount(lists, now) };
  await store.set(SITE, rec);
  return rec;
}
// a finished game is added to the totals straight away (the recount every 10 minutes corrects anything missed)
async function siteAdd(g) {
  const plies = (g.hist || []).length, r = g.reason || '';
  for (let i = 0; i < 5; i++) {
    const rec = await store.get(SITE);
    if (!rec || !rec.totals) return;                                        // not counted yet: the first count will include it
    const t = { ...rec.totals };
    t.games++; t.moves += plies; t.today++; if (plies > t.longest) t.longest = plies;
    if (g.result === 'draw') t.draws++; else t.decisive++;
    if (r === 'checkmate') t.checkmates++; else if (r === 'resignation') t.resignations++; else if (r === 'timeout') t.timeouts++; else if (r === 'stalemate') t.stalemates++;
    if (await store.cas(SITE, { ...rec, v: (rec.v || 0) + 1, totals: t }, rec.v == null ? null : rec.v)) { siteMem.delete(store.server()); return; }
  }
}
// the server's level: the average rating of everyone who has played rated games (each at their most-played time control),
// and the average in each time control. Read from the leaderboard index, kept for 30 s per instance.
const siteEloMem = new Map();
const SITE_LEVELS = [[0, 'Beginner'], [800, 'Casual'], [1100, 'Intermediate'], [1400, 'Club'], [1700, 'Advanced'], [2000, 'Expert'], [2200, 'Master']];
function siteElo(lb) {
  const per = Object.fromEntries(R.CATS.map((c) => [c, []])), main = [];
  for (const e of Object.values(lb || {})) {
    if (!e || e.ban || !e.ratings) continue;
    let best = null;
    for (const c of R.CATS) { const x = e.ratings[c]; if (x && x.n > 0) { per[c].push(x.r); if (!best || x.n > best.n) best = x; } }
    if (best) main.push(best.r);
  }
  const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
  const elo = avg(main), level = elo == null ? null : SITE_LEVELS.filter(([min]) => elo >= min).pop()[1];
  return { elo, level, rated: main.length, cats: Object.fromEntries(R.CATS.map((c) => [c, avg(per[c])])) };
}
async function siteEloGet() {
  const srv = store.server(), m = siteEloMem.get(srv);
  if (m && Date.now() - m.at < 30e3) return m.v;
  const v = siteElo(await lbGet());
  siteEloMem.set(srv, { at: Date.now(), v });
  return v;
}
async function siteGet() {
  const srv = store.server(), m = siteMem.get(srv);
  if (m && Date.now() - m.got < 8e3) return m.rec;
  const rec = await store.get(SITE);
  const kick = () => { if (!siteBuilding.has(srv)) siteBuilding.set(srv, siteBuild().finally(() => siteBuilding.delete(srv))); return siteBuilding.get(srv); };
  if (!rec) { const r = await kick(); siteMem.set(srv, { got: Date.now(), rec: r }); return r; }
  if (Date.now() - (rec.at || 0) > SITE_EVERY) { const bg = later(kick()); if (bg) await bg; }   // stale: recount in the background, show the last count now
  siteMem.set(srv, { got: Date.now(), rec });
  return rec;
}
const communityCache = new Map();                                           // per server: { v, at, data } for a minute

async function archiveGame(room) {
  if (room.guest) return guestArchive(room);
  const id = gameId(room), now = Date.now();
  if (!id || now - (archiveTried.get(id) || 0) < 20e3) return;
  archiveTried.set(id, now);
  if (archiveTried.size > 2000) archiveTried.delete(archiveTried.keys().next().value);
  const o = outcome(room);
  let op = null;
  try { op = Opening.ofGame(room.hist || [], openingsTsv()); } catch (e) { console.error('opening lookup failed:', e.message); }
  const g = {
    id, code: room.code, players: { w: room.players.w, b: room.players.b }, tc: room.tc, cat: room.cat || R.category(room.tc),
    result: o.result, reason: o.reason, rated: !!room.ratings, ratings: room.ratings || null,
    startedAt: room.startedAt, endedAt: room.endedAt, dur: Math.max(0, room.endedAt - room.startedAt - (room.pausedMs || 0)),
    hist: room.hist || [], moves: room.moves, eco: op ? op.eco : null, opening: op ? op.name : null, saved: now, ...(room.lounge ? { lounge: room.lounge } : {}), ...(room.tour ? { tour: { id: room.tour.id, name: room.tour.name, stage: room.tour.stage } } : {}),
    ...(room.mt && room.mt.length === (room.hist || []).length ? { mt: room.mt, ...(room.tc && room.ck && room.ck.length === room.mt.length ? { ck: room.ck, ...(room.clock ? { ek: [room.clock.w, room.clock.b].map((x) => Math.max(0, Math.round(x))) } : {}) } : {}) } : {}),
  };
  await storeArchive(g);
  if (g.tour && !g.lounge && g.result !== 'aborted') await editList('cliptours', (list) => [{ id: g.id, name: g.tour.name, stage: g.tour.stage, at: now }, ...list.filter((x) => x.id !== g.id)].slice(0, 200)).catch(() => {});   // tournament games, for highlight clips
  const strk = await streakAfterGame(g);                           // the win streaks, rebuilt from the archive (the game is in it now)
  await recordsAfterGame(g, strk).catch((e) => console.error('records failed:', e && e.message));   // server records from the game itself
  await reelsFromRecord(g).catch((e) => console.error('reels failed:', e && e.message));   // upsets, time scrambles, streak breakers
  try {
    await mutateRoom(room.code, (r) => { if (gameId(r) !== id || r.archived) return { noWrite: true }; r.archived = id; }, { live: false });
  } catch (e) { if (!(e instanceof HttpError)) throw e; }          // room already gone or rematched: the game is saved either way
  // the Damage Report: a card for this game (once), then the engine and the commentary in the background
  if (!g.lounge) await damageLater((async () => { const r = await damageEnqueue(g); if (r && (r.card || r.dup)) await damageRun(g.id); })());   // no Damage Report card for a private game
  const bg = later(fairPost(g)); if (bg) await bg;                                // the fair-play analysis of the finished game, in the background
  await statsEnqueue([g.id]).catch((e) => console.error('move stats queue failed:', e.message));   // and the move stats (every game counts)
  { const bg = later(statsKick(null, true)); if (bg) await bg; }
}

// ---------- pass & play results: a game two people played on one device, rated only once the other player agrees ----------
// The player whose device it was sends the moves; the server replays them (so the position and any checkmate,
// stalemate or repetition are real) and parks the result in the opponent's "results:" list. Nothing touches either
// rating until the opponent accepts it, the next time they open the lobby. Declining throws the result away.
// The sender keeps a matching row in "resultsout:" that shows them the answer.
const RESULT_TTL = 14 * 86400, RESULT_MAX = 20, RESULT_PER_SENDER = 3;
const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const resultsKey = (n) => 'results:' + n.toLowerCase();
const resultsOutKey = (n) => 'resultsout:' + n.toLowerCase();

// Replays the moves and returns the finished game, or fails with the reason it can't be rated.
function replayLocal(uci, end) {
  if (!Array.isArray(uci) || uci.length < 2 || uci.length > 600) fail(400, 'Only games where both players moved can be rated.');
  let state = Chess.initial();
  const positions = { [Chess.key(state)]: 1 }, hist = [], moves = [];
  let rep = false;
  for (const u of uci) {
    const m = UCI_RE.test(u) && !rep && !Chess.status(state).over ? Chess.findUci(state, u) : null;
    if (!m) fail(400, 'That game has an illegal move in it.');
    moves.push(Chess.notate(state, m));
    hist.push(m.promo ? { from: m.from, to: m.to, promo: m.promo } : { from: m.from, to: m.to });
    state = Chess.apply(state, m);
    const k = Chess.key(state);
    if ((positions[k] = (positions[k] || 0) + 1) >= 3) rep = true;
  }
  const st = Chess.status(state);
  if (st.over) return { hist, moves, result: st.result, reason: st.reason };
  if (rep) return { hist, moves, result: 'draw', reason: 'threefold repetition' };
  // a resignation, a flag fall or an agreed draw can't be seen on the board: the sender says which, the opponent confirms it
  if (end && end.reason === Chess.LONE && end.result === 'draw' && ['w', 'b'].some((c) => Chess.flagged(state, c).result === 'draw')) return { hist, moves, result: 'draw', reason: Chess.LONE };
  if (end && end.reason === 'timeout' && (end.result === 'w' || end.result === 'b')) return { hist, moves, ...Chess.flagged(state, other(end.result)) };
  if (end && end.reason === 'resignation' && (end.result === 'w' || end.result === 'b')) return { hist, moves, result: end.result, reason: end.reason };
  if (end && end.reason === 'agreement' && end.result === 'draw') return { hist, moves, result: 'draw', reason: 'agreement' };
  fail(400, 'That game is not finished.');
}

// a client-made game id (letters and digits)
const cleanGid = (x) => String(x || '').replace(/[^a-z0-9]/gi, '').slice(0, 16) || fail(400, 'Bad game.');
const okTime = (t) => Number.isSafeInteger(t) && t > 0;
async function sendResult(req, body) {
  const u = await auth(req), now = Date.now();
  const color = body.color === 'w' || body.color === 'b' ? body.color : fail(400, 'Pick which side you played.');
  const opp = await peerUser(String(body.opp || '').trim());
  if (!opp) fail(404, 'No player with that name.');
  if (opp.name === u.name) fail(400, "You can't send a result to yourself.");
  const [plU, plO] = await Promise.all([placingNow(u), placingNow(opp)]);
  if (plU || plO) fail(400, `${plU ? 'You have' : opp.name + ' has'} to finish the ${Place.GAMES} placement games before rated results count.`);
  const gid = cleanGid(body.gid);
  const tc = cleanTc(body.tc), g = replayLocal(body.moves, body.end);
  if ((g.reason === 'timeout' || g.reason === Chess.LONE) && !tc) fail(400, 'That game had no clock.');
  // a game is sent once for good, even after it was answered and left the opponent's list
  const mark = `resultgid:${u.name.toLowerCase()}:${gid}`, seen = await store.get(mark);
  if (seen) return { ok: true, id: seen.id };
  const startedAt = okTime(+body.startedAt) ? Math.min(now, +body.startedAt) : now;
  const endedAt = okTime(+body.endedAt) ? Math.max(startedAt, Math.min(now, +body.endedAt)) : now;
  const item = { id: crypto.randomUUID().slice(0, 8), gid, from: u.name, to: opp.name, color, tc, cat: R.category(tc), hist: g.hist, moves: g.moves,
    result: g.result, reason: g.reason, startedAt, endedAt, ts: now };
  // the sender's row goes first, so an answer can never arrive before it (a retry replaces it: same game id)
  const row = { id: item.id, gid, to: opp.name, color, result: item.result, reason: item.reason, cat: item.cat, tc, moves: g.hist.length, status: 'pending', ts: now };
  await editList(resultsOutKey(u.name), (list) => [row, ...list.filter((x) => x.gid !== gid)].slice(0, RESULT_MAX), RESULT_TTL);
  let dup = null;
  await editList(resultsKey(opp.name), (list) => {
    const live = list.filter((x) => now - x.ts < RESULT_TTL * 1000);
    dup = live.find((x) => x.from === u.name && x.gid === gid) || null;
    if (dup) return list;                                            // sent twice (retry): keep the first
    if (live.filter((x) => x.from === u.name).length >= RESULT_PER_SENDER) fail(429, `${opp.name} already has ${RESULT_PER_SENDER} of your results to answer. Wait until they do.`);
    return [...live, item].slice(-RESULT_MAX);
  }, RESULT_TTL);
  const id = dup ? dup.id : item.id;
  await store.set(mark, { id }, RESULT_TTL);
  if (!dup) await RT.publish(RT.userTopic(opp), 'ping', { why: 'result' });
  return { ok: true, id };
}

// Rates an accepted result and archives it. Safe to repeat after a failure: the archived game has a fixed id,
// and the ratings are applied at most once (the "resultrated:" row is the gate).
async function rateResult(item, sender, u) {
  const users = { [item.color]: sender, [other(item.color)]: u }, uw = users.w, ub = users.b;
  const cat = item.cat, sw = item.result === 'w' ? 1 : item.result === 'b' ? 0 : 0.5, now = Date.now();
  const ow = R.ratingOf(uw, cat), ob = R.ratingOf(ub, cat);
  const [nw, nb] = R.rateGame(ow, ob, sw, now);
  const seat = (x, o) => ({ name: x.name, elo: Math.round(o.r), prov: R.provisional(o) });
  const code = [...crypto.createHash('sha256').update('result:' + item.id).digest().subarray(0, 5)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
  let op = null;
  try { op = Opening.ofGame(item.hist, openingsTsv()); } catch (e) { console.error('opening lookup failed:', e.message); }
  const g = await storeArchive({
    id: `${code}-${item.startedAt.toString(36)}`, code, players: { w: seat(uw, ow), b: seat(ub, ob) }, tc: item.tc, cat, local: true,
    result: item.result, reason: item.reason, rated: true, ratings: { w: ratingLine(ow, nw), b: ratingLine(ob, nb) },
    startedAt: item.startedAt, endedAt: item.endedAt, dur: item.endedAt - item.startedAt,
    hist: item.hist, moves: item.moves, eco: op ? op.eco : null, opening: op ? op.name : null, saved: now,
  });
  const gate = 'resultrated:' + item.id;
  if (await store.create(gate, { ts: now }, RESULT_TTL)) {
    try { await saveRatings(uw, ub, { cat, sw, nw, nb }); } catch (e) { await store.del(gate); throw e; }
  }
  return g.ratings;
}

// ---------- clone alerts: tell a player when someone finished a game against their clone ----------
// The moves are replayed (like a pass & play result), so the result in the alert is real. One alert per sender:
// repeat games from the same player update it ("played your clone 3 times") instead of piling up.
const CLONE_TTL = 30 * 86400, CLONE_MAX = 20;
const CLONE_PER_DAY = 30, CLONE_PING_MS = 120e3;              // games one sender can report per day; at most one push per sender per 2 minutes
const clonesKey = (n) => 'cloneplays:' + n.toLowerCase();
const CLONE_DIFFS = ['easy', 'true', 'sharp', 'best'];
async function clonePlayed(req, body) {
  const u = await auth(req), now = Date.now();
  const t = await peerUser(String(body.name || '').trim());
  if (!t) fail(404, 'No player with that name.');
  if (t.name === u.name) return { ok: true, skipped: true };              // your own clone: nobody to tell
  const color = body.color === 'w' || body.color === 'b' ? body.color : fail(400, 'Pick which side you played.');
  const gid = cleanGid(body.gid);
  const g = replayLocal(body.moves, body.end);
  const diff = CLONE_DIFFS.includes(body.diff) ? body.diff : 'true';
  let item = null, ping = false;
  await editList(clonesKey(t.name), (list) => {
    item = null; ping = false;                                             // set again on each retry
    const live = list.filter((x) => now - x.ts < CLONE_TTL * 1000), prev = live.find((x) => x.from === u.name);
    if (prev && prev.gids.includes(gid)) return list;                     // sent twice (retry), even after it was dismissed
    const today = prev ? (prev.day || []).filter((ts) => now - ts < 86400e3) : [];
    if (today.length >= CLONE_PER_DAY) fail(429, 'Too many clone games reported today.');
    // a dismissed alert comes back with a fresh count; the game ids are kept so a late retry can't revive it
    const fresh = !prev || prev.seen;
    item = { id: prev ? prev.id : crypto.randomUUID().slice(0, 8), from: u.name, color, diff, result: g.result, reason: g.reason, moves: g.hist.length,
      games: fresh ? 1 : prev.games + 1, gids: [...(prev ? prev.gids : []), gid].slice(-40), day: [...today, now], ts: now, seen: false };
    ping = fresh || now - (prev.pinged || 0) > CLONE_PING_MS;
    if (ping) item.pinged = now; else item.pinged = prev.pinged;
    return [item, ...live.filter((x) => x !== prev)].slice(0, CLONE_MAX);
  }, CLONE_TTL);
  if (item && ping) { const { gids, day, pinged, seen, ...ev } = item; await RT.publish(RT.userTopic(t), 'ping', { why: 'clone', c: ev }); }
  return { ok: true };
}

const TAKE_MS = 60e3;
async function answerResult(req, body) {
  const u = await auth(req), accept = !!body.accept, now = Date.now();
  if (accept && srvOutOf(u)) outFail(srvOutOf(u));
  let item = null;
  // claimed, not removed, while it is being answered: a double click gets "busy", and a failure puts it back
  await editList(resultsKey(u.name), (list) => {
    item = list.find((x) => x.id === body.id) || null;
    if (!item) return list;
    if (item.taking && now - item.taking < TAKE_MS) fail(409, 'That result is already being answered.');
    return list.map((x) => (x.id === item.id ? { ...x, taking: now } : x));
  }, RESULT_TTL);
  if (!item) fail(404, 'That result is no longer waiting for you.');
  let sender = null, ratings = null;
  try {
    sender = await getUser(item.from);
    if (accept && sender) ratings = await rateResult(item, sender, u);
  } catch (e) {
    await editList(resultsKey(u.name), (list) => list.map((x) => (x.id === item.id ? { ...x, taking: 0 } : x)), RESULT_TTL).catch(() => {});
    throw e;
  }
  await editList(resultsKey(u.name), (list) => list.filter((x) => x.id !== item.id), RESULT_TTL);
  if (sender) {
    const status = accept ? 'accepted' : 'declined', rating = ratings ? ratings[item.color] : null;
    const mine = (x) => x.id === item.id || x.gid === item.gid;
    await editList(resultsOutKey(sender.name), (list) => (list.some(mine) ? list.map((x) => (mine(x) ? { ...x, status, rating, ts: Date.now() } : x)) : list), RESULT_TTL);
    await RT.publish(RT.userTopic(sender), 'ping', { why: 'result' });
  }
  return { ok: true, accepted: !!ratings, rating: ratings ? ratings[other(item.color)] : null };
}

// Features an admin can switch off for the whole site (admin page > Features), mostly to save data on a capped host.
// The list rides on "me" (off), so pages skip those panels and their calls; the Damage Report also stops being made.
const FEATS = { dmg: 'The Damage Report', fair: 'Fair play tribunal panel', stats: 'Server stats', streaks: 'Streak boards', daily: 'Daily puzzle and its streak', race: 'Puzzle races', poll: 'Site poll', pics: 'Profile pictures', guest: 'Guest play (play a friend with no account)', wrapped: 'Your 2026, wrapped (opens once in January 2027)' };
const OFFC = { at: 0, v: [] };
async function featOff() {
  if (Date.now() - OFFC.at > 20e3) { const v = await store.get('featoff').catch(() => null); OFFC.v = Array.isArray(v) ? v.filter((x) => FEATS[x]) : []; OFFC.at = Date.now(); }
  return OFFC.v;
}
const SPEC_DELAY = Math.max(0, Math.floor(+process.env.SPEC_DELAY_PLIES || 0));     // plies a spectator's view of a live game lags behind (off by default; set SPEC_DELAY_PLIES=4 to turn it on)
function delayedView(room) {
  const hist = (room.hist || []).slice(0, -SPEC_DELAY);
  let st = Chess.initial();
  for (const h of hist) { const m = Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || null) === (h.promo || null)); if (!m) return null; st = Chess.apply(st, m); }
  return { state: st, hist, moves: room.moves.slice(0, hist.length), last: hist.length ? { from: hist[hist.length - 1].from, to: hist[hist.length - 1].to } : null };
}
function snapshot(room, name, now, pres) {
  const full = snapshotFull(room, name, now, pres);
  if (!anonLive(room)) return room.anon ? { ...full, anon: 'revealed' } : full;
  // while it is being played: no names, ratings, rating changes, spectators or fair-play names; both players see the same
  const seatName = (n) => (room.players.w && room.players.w.name === n ? ANON_SEAT.w.name : ANON_SEAT.b.name);
  return { ...full, anon: true, fw: full.fw ? { ...full.fw, by: full.fw.by === name ? name : seatName(full.fw.by) } : null, emergAsk: full.emergAsk ? { ...full.emergAsk, name: 'Your opponent' } : null, players: { w: room.players.w ? ANON_SEAT.w : null, b: room.players.b ? ANON_SEAT.b : null }, ratings: null, delta: null, spec: [], watching: 0, fp: null, shut: null, rematch: [], rematchSeries: null, match: null, tour: null };
}
function snapshotFull(room, name, now, pres) {
  const o = outcome(room);
  const dv = SPEC_DELAY > 0 && !o.over && seatOf(room, name) === 's' && room.players.w && room.players.b && (room.hist || []).length > SPEC_DELAY ? delayedView(room) : null;
  const live = room.tc && room.players.w && room.players.b && room.moves.length >= 2 && !o.over && !room.paused;
  const run = live ? room.state.turn : null;
  const left = (c) => (room.clock ? Math.max(0, room.clock[c] - (run === c ? now - room.clock.ts : 0)) : null);
  return {
    code: room.code,
    you: seatOf(room, name),
    state: dv ? dv.state : room.state,
    moves: dv ? dv.moves : room.moves,
    last: dv ? dv.last : room.last,
    delayed: dv ? SPEC_DELAY : 0,
    fw: room.fw || null,
    fp: room.fpCase ? { name: room.fpCase.name, conf: room.fpCase.conf, id: room.fpCase.id } : null,
    status: o,
    players: room.players,
    present: { w: now - (pres.w || 0) < 7000, b: now - (pres.b || 0) < 7000 },
    tc: room.tc,
    clock: room.clock ? { w: left('w'), b: left('b'), running: run } : null,
    delta: room.delta,
    rematch: room.rematch, rematchSeries: room.rematchSeries || null,
    hist: dv ? dv.hist : room.hist || [],
    drawOffer: room.drawOffer || null,
    watching: Object.values(pres.spec || {}).filter((t) => now - t < 7000).length,
    shut: suView(room, now),
    spec: seatOf(room, name) !== 's' ? Object.keys(pres.spec || {}).filter((k) => now - pres.spec[k] < 10000).slice(0, 12) : [],
    cat: room.cat || R.category(room.tc), ratings: room.ratings || null, unrated: !!room.unrated, ...(room.placeBlock ? { placeBlock: room.placeBlock } : {}), ...(room.place ? { place: { who: room.place.who } } : {}), ...(room.farm != null ? { farm: room.farm } : {}), ...(room.boost ? { boost: room.boost } : {}), ...(room.boostOff ? { boostOff: room.boostOff } : {}),
    startedAt: room.startedAt || null, endedAt: room.endedAt || null, ...(o.over && room.pausedMs ? { pms: room.pausedMs } : {}), v: room.v || 0,
    paused: !!room.paused && !o.over, pauseReq: room.pauseReq || null, resumeReady: room.paused ? resumeLive(room, now) : [], resumeAge: room.paused ? Object.fromEntries(resumeLive(room, now).map((c) => [c, now - room.resumeAt[c]])) : {},
    pauseKind: room.paused ? room.pauseKind || 'mutual' : null, pauseBy: room.paused ? room.pauseBy || null : null, pausedFor: room.paused && room.pausedAt ? Math.max(0, now - room.pausedAt) : 0, emerg: room.emerg || {},   // an emergency pause ends by itself: EMERG_MAX
    emergAsk: room.emergAsk && seatOf(room, name) === room.emergAsk.to ? room.emergAsk : null,
    match: room.match || null, arma: !!room.arma, tour: room.tour || null,
    ck: o.over && room.tc && room.ck && room.ck.length === (room.hist || []).length ? room.ck : null,   // each mover's clock after every move, for the replay
  };
}

// Games played from a private room (Rooms) are for its members and the two players only; admins can still see them
// to moderate. Everyone else gets the same answer as for a game that does not exist.
async function canSeePrivate(lounge, g, u) {
  if (!lounge) return true;
  if (g && g.players && [g.players.w, g.players.b].some((x) => x && x.name === u.name)) return true;
  const l = await store.get(lkey(lounge));
  if (l && l.members.includes(u.name)) return true;
  const full = await getUser(u.name);
  return !!(full && full.admin);
}
// who may listen to which live updates: your own private channel, your server's lobby, rooms you are in, games you may open
RT.setAllow(async (req, topics) => {
  const u = await authFast(req), sv = srvOf(u), pre = store.prefix(sv);
  return store.inServer(sv, async () => {
    const may = async (t) => {
      if (!t.startsWith(pre)) return false;
      const k = t.slice(pre.length), room = /^lobby:l-([a-z0-9]{1,12})$/i.exec(k), game = /^room:([\w-]{1,24})$/.exec(k);
      if (k === RT.userTopic(u)) return true;
      if (game) { const r = await roomFor(game[1]); await privateGate(r, u); return !u.guest || seatOf(r, u.name) !== 's'; }
      if (u.guest) return false;
      if (k.startsWith('room:race:')) return RACE.member(k.slice(10), u.name);
      if (room) { const l = await store.get(lkey(room[1])); return !!(l && inLounge(l, u.name)); }
      return k === 'lobby';
    };
    const yes = await Promise.all(topics.slice(0, 50).map((t) => may(t).catch((e) => { if (e instanceof HttpError && e.code < 500) return false; throw e; })));
    return { name: u.name, ok: topics.filter((t, i) => yes[i]) };
  });
});
async function privateGate(room, u) {
  if (room && room.lounge && !(await canSeePrivate(room.lounge, room, u))) fail(404, 'No game with that code.');
  if (anonLive(room) && seatOf(room, u.name) === 's') fail(404, 'No game with that code.');   // an anonymous game: only its two players, until it ends
}
// ---------- anonymous games (matchmaking): nobody learns who is playing until the game is over ----------
const anonLive = (room) => !!(room && room.anon && !outcome(room).over);
const ANON_SEAT = { w: { name: 'White', anon: true }, b: { name: 'Black', anon: true } };
function anonOff(room, what) { if (anonLive(room)) fail(403, `${what} is off in anonymous games until the game ends.`); }
// ---------- SHUT UP: a player silences a spectator in this game's chat ----------
// Only the two players of a game in progress can do it, only to someone watching (never to the opponent), once per player and spectator,
// with a cooldown. room.shut = { t: { <spectator, lowercase>: { name, w, b } }, cd: { w, b }, lastAt, last }: w / b are the times the white /
// black player told them to SHUT UP (0 = not or revoked). The restriction lives in the game's room record, so it follows the game, is read from
// the database by every check, and is gone when the game ends (and never reaches a rematch). Chat history is never changed: a silenced
// spectator cannot post, and the two players' chat views leave out their messages while it lasts.
const SU_COOLDOWN = 20e3, SU_GLOBAL = 6e3, SU_MAX = 10;
const suOf = (room) => (room && room.shut && room.players && room.players.w && room.players.b && !outcome(room).over ? room.shut : null);
const suSilenced = (room, name) => { const s = suOf(room), e = s && s.t[String(name).toLowerCase()]; return !!(e && (e.w || e.b)); };
function suView(room, now) {
  const s = suOf(room); if (!s) return null;
  const list = Object.values(s.t).filter((e) => e.w || e.b).map((e) => ({ n: e.name, by: [e.w ? room.players.w.name : null, e.b ? room.players.b.name : null].filter(Boolean) }));
  return { list, last: s.last ? { id: s.last.id, k: s.last.k, by: s.last.by, target: s.last.target, ago: now - s.last.at } : null };
}
// the public announcement: an ordinary chat entry (so history and reconnects have it) marked as a system line
async function suAnnounce(room, text) {
  const msg = { id: crypto.randomUUID().slice(0, 8), n: '', s: 'x', sys: 1, t: text, ts: Date.now() };
  await editChat('gchat:' + room.code, (list, k) => { msg.k = k; return [...list, msg].slice(-100); }, ROOM_TTL);
  await Promise.all([store.set('gchatn:' + room.code, { k: msg.k }, ROOM_TTL), gchatPush(room, msg)]);
}
// a game chat message: the shared room channel, except for a game from a private room, whose chat goes only to the room's
// members' private channels (the room channel is open to anyone who knows the code)
async function gchatPush(room, msg, ev = 'c') {
  if (!room.lounge) return RT.publish('room:' + room.code, ev, msg);
  const l = await store.get(lkey(room.lounge));
  const names = [...new Set([...(l ? l.members : []), room.players.w && room.players.w.name, room.players.b && room.players.b.name].filter(Boolean))];
  const users = await Promise.all(names.map((n) => getUser(n)));
  await Promise.all(users.filter(Boolean).map((t) => RT.publish(RT.userTopic(t), 'ping', { why: ev, code: room.code, ev: msg }).catch(() => {})));
}
// Both players and every spectator write the same "pres:<code>" record every few seconds: change only my own stamp, with
// compare-and-swap, so one player's write never wipes the other's (which made them look offline, and could block Resume).
async function presMark(pk, seat, name, now, raw0) {
  for (let i = 0; i < 4; i++) {
    const raw = i === 0 && raw0 !== undefined ? raw0 : await store.get(pk);
    const p = { w: 0, b: 0, ...(raw || {}), spec: { ...((raw && raw.spec) || {}) } };
    if (seat !== 's') p[seat] = Math.max(p[seat] || 0, now);
    else { p.spec[name] = now; for (const k of Object.keys(p.spec)) if (now - p.spec[k] > 30000) delete p.spec[k]; }
    p.v = ((raw && raw.v) || 0) + 1;
    if (raw == null ? (await store.create(pk, p, ROOM_TTL)) || (i > 0 && (await store.set(pk, p, ROOM_TTL), true)) : await store.cas(pk, p, raw.v == null ? null : raw.v, ROOM_TTL)) return;
  }
}
async function roomState(req, code0, v, have) {
  const now = Date.now(), code = String(code0 || '').toUpperCase(), pk = 'pres:' + code;
  const [u, [room, pres0, chatN]] = await Promise.all([authFast(req), store.getMany([rkey(code), pk, 'gchatn:' + code])]);   // one database read
  if (!room) fail(404, 'No game with that code.');
  await privateGate(room, u);
  cachePut(room);
  const c = chatN ? chatN.k : 0;                                                    // number of the newest chat message
  tmark(req, 'read');
  let cur = room;
  if (emergDue({ ...room, clock: room.clock && { ...room.clock } }, now)) {          // an emergency pause ran out: the clocks have started again
    cur = (await mutateRoom(code, (r) => (emergDue(r, now) ? undefined : { noWrite: true }))).room;
    RT.publish('room:' + code, 's', { v: cur.v });
  }
  if (tick({ ...cur, clock: cur.clock && { ...cur.clock } }, now, LAG_MAX)) {    // someone's flag fell (a second past zero: their move may be on its way)
    const res = await mutateRoom(code, (r) => { if (!tick(r, now, LAG_MAX)) return { noWrite: true }; markEnded(r); });
    cur = res.room;
    RT.publish('room:' + code, 's', { v: cur.v });
    await afterEnd(cur);
  } else if (cur.settlePending && !cur.settled && now - (cur.endedAt || 0) > 3000) {
    const bg = later(settleGame(code)); if (bg) await bg;                           // recovery if a background settle was lost
  } else if (needsArchive(cur) && now - (cur.endedAt || 0) > 3000) {
    const bg = later(archiveGame(cur)); if (bg) await bg;                           // recovery if a background archive was lost
  } else if (needsTourReport(cur) && now - (cur.endedAt || 0) > 3000) {
    const bg = later(reportTour(cur)); if (bg) await bg;                            // recovery if a tournament report was lost
  }
  const pres = pres0 || { w: 0, b: 0, spec: {} };
  pres.spec = pres.spec || {};
  const seat = seatOf(cur, u.name);
  let pdirty = false;
  if (seat !== 's') { if (now - (pres[seat] || 0) > 3000) { pres[seat] = now; pdirty = true; } }
  else if (now - (pres.spec[u.name] || 0) > 3000) {
    pres.spec[u.name] = now; pdirty = true;
    for (const k of Object.keys(pres.spec)) if (now - pres.spec[k] > 30000) delete pres.spec[k];
  }
  if (pdirty) { const bg = later(presMark(pk, seat, u.name, now, pres0)); if (bg) await bg; }   // presence is not critical: write in the background
  const ost = seat === 's' ? 'watching' : outcome(cur).over ? 'lobby' : 'playing';
  { const bg = later(markOnline(u, ost)); if (bg) await bg; }                 // throttled: writes at most every 25s per player
  if (v != null && v === (cur.v || 0)) {
    return { v, c, p: [now - (pres.w || 0) < 7000 ? 1 : 0, now - (pres.b || 0) < 7000 ? 1 : 0], n: Object.values(pres.spec).filter((t) => now - t < 7000).length, ...(seat !== 's' ? { spec: Object.keys(pres.spec).filter((k) => now - pres.spec[k] < 10000).slice(0, 12) } : {}) };
  }
  const full = snapshot(cur, u.name, now, pres);
  return { c, full: have ? tailOf(full, have) : full };
}
// Sync deltas: a client that already has the first n moves of this game (it names the last of them and when the game
// started) gets only the moves after them. Moves are only ever appended within one game, so the rest is what it has.
function tailOf(full, have) {
  const n = have.n, h = full.hist, last = h[n - 1];
  if (!Number.isInteger(n) || n < 1 || n > h.length || full.moves.length !== h.length || (full.startedAt || 0) !== have.sa) return full;
  if (have.lm !== `${last.from},${last.to},${last.promo || ''}`) return full;
  const out = { ...full, from: n, moves: full.moves.slice(n), hist: h.slice(n) };
  // ns: the client plays the new moves on the position it has (as it does for a pushed move) and checks the result
  // against sk, so the position itself (~450 bytes) is left out; a mismatch makes it ask for everything
  if (have.ns && full.state && full.state.board) { delete out.state; out.sk = stateKey(full.state); }
  // ld: fields at their usual empty value, and the ones fixed for the whole game (same start time, so same game), are
  // left out; the page fills them back in (LEAN in public/main.js, kept the same as here), so it ends up identical
  if (have.ld) { for (const [k, d] of Object.entries(LEAN)) if (JSON.stringify(out[k]) === d) delete out[k]; for (const k of LEAN_FIXED) delete out[k]; out.ld = 1; }
  return out;
}
const LEAN = Object.fromEntries(Object.entries({ delayed: 0, fw: null, fp: null, delta: null, rematch: [], rematchSeries: null, drawOffer: null, watching: 0, shut: null, spec: [], ratings: null, unrated: false, endedAt: null, paused: false, pauseReq: null, resumeReady: [], resumeAge: {}, pauseKind: null, pauseBy: null, pausedFor: 0, emerg: {}, emergAsk: null, match: null, arma: false, tour: null, ck: null }).map(([k, v]) => [k, JSON.stringify(v)]));
const LEAN_FIXED = ['you', 'tc', 'cat', 'startedAt'];
// A short fingerprint of a position (board, side to move, castling, en passant, move counters). public/main.js has the same.
function stateKey(st) {
  const c = st.castle || {}, t = st.board.map((p) => p || '-').join(',') + '|' + st.turn + '|' + ['wK', 'wQ', 'bK', 'bQ'].map((k) => (c[k] ? 1 : 0)).join('') + '|' + (st.ep == null ? '' : st.ep) + '|' + (st.half || 0) + '|' + (st.full || 1);
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

// Freeze the game: charge the running clock up to now, then stop it.
// A player's "Resume" lasts RESUME_TTL. Otherwise one could press it, wait for the other to go offline (their earlier
// press still standing) and resume onto a clock nobody is watching. The game also only restarts when the player who
// pressed first is still on the game page.
const RESUME_TTL = 60e3;
const resumeLive = (room, now) => Object.keys(room.resumeAt || {}).filter((c) => now - room.resumeAt[c] < RESUME_TTL);
const EMERG_MAX = +process.env.EMERG_MAX_MS || 10 * 60e3;                    // then the clocks start again by themselves: a lost game can't be parked until it expires
function emergEnd(room, at) {
  const by = room.pauseBy, dur = Math.max(0, at - (room.pausedAt || at));
  room.pausedMs = (room.pausedMs || 0) + dur;
  room.paused = false; room.resumeReady = []; room.pauseKind = null; room.pauseBy = null;
  if (room.clock) room.clock.ts = at;
  room.lastAt = at;
  room.emergAsk = { by, to: other(by), name: room.players[by].name, dur, ply: room.moves.length, turn: room.state.turn, at };
}
// time's up: the game has been running again since the 10 minutes were over. Returns true if that changed the game
function emergDue(room, now) {
  if (!room.paused || room.pauseKind !== 'emerg' || now - room.pausedAt < EMERG_MAX || outcome(room).over) return false;
  emergEnd(room, room.pausedAt + EMERG_MAX); return true;
}
function pauseNow(room) {
  const now = Date.now();
  if (room.clock && room.moves.length >= 2) { room.clock[room.state.turn] -= now - room.clock.ts; }
  if (room.clock) room.clock.ts = now;
  room.paused = true; room.pausedAt = now; room.pauseReq = null; room.resumeReady = []; room.resumeAt = {}; room.pauseKind = 'mutual'; room.pauseBy = null;
}

// ---------- tournaments ----------
// One record per tournament ("tour:<id>", versioned like rooms) plus a small index ("tours") for the list.
// Fixtures are played in normal rooms carrying room.tour; when a room's match is decided the result is
// reported back here (from the game's end, retried from its heartbeat) and the tournament moves on by itself.
const TOUR_ID_RE = /^[a-f0-9]{10}$/;
const tkey = (id) => 'tour:' + id;
const tourRow = (t) => ({ id: t.id, name: t.name, by: t.by, phase: t.phase, kind: t.cfg.kind, n: t.players.length, max: t.cfg.max, tc: t.tc, poll: !!(t.poll && t.poll.chosen == null), startAt: t.startAt || null,
  champion: t.champion, created: t.created, started: t.started, ended: t.ended, players: t.players.map((p) => p.name) });
const tourRun = (t, u, own) => t.by === u.name || !!u.admin || !!own;   // own: the server owner
const tx = (f) => { try { return f(); } catch (e) { if (e instanceof HttpError) throw e; fail(400, e.message); } };   // engine errors are user errors
async function loadTour(id) {
  id = String(id || '');
  const t = TOUR_ID_RE.test(id) ? await store.get(tkey(id)) : null;
  if (!t) fail(404, 'No such tournament.');
  return t;
}
async function tourIndex(fn) { await editList('tours', (list) => fn(list).slice(0, 100)); }
// ----- tournament chat: player messages plus news lines the server writes when something happens -----
const TCHAT_MAX = 100;
const tcText = (tc) => (tc ? `${tc.base / 60} + ${tc.inc}` : 'no clock');
async function tourSay(id, lines) {
  if (!lines.length) return;
  const now = Date.now();
  await editList('tchat:' + id, (list, k) => [...list, ...lines.map((t) => ({ id: crypto.randomUUID().slice(0, 8), sys: true, t, ts: now, k }))].slice(-TCHAT_MAX));
}
// what changed between two versions of a tournament, as news lines for its chat
function tourNews(a, b) {
  const out = [], had = new Set(a.players.map((p) => p.name)), has = new Set(b.players.map((p) => p.name));
  if (b.phase === 'signup') {
    for (const p of b.players) if (!had.has(p.name)) out.push(`${p.name} joined.`);
    for (const p of a.players) if (!has.has(p.name)) out.push(`${p.name} left.`);
  }
  if (b.phase !== 'signup' && a.phase !== 'signup') for (const p of b.players) if (!had.has(p.name)) out.push(`➕ ${p.name} was added by the organizer${b.groups && !b.ko ? ` to group ${b.groups.find((g) => g.players.includes(p.name)).name}` : ''}.`);
  if (b.poll && a.poll && a.poll.chosen == null && b.poll.chosen != null) out.push(`🗳 ${tcText(b.tc)} won the time-control vote.`);
  if (a.phase === 'signup' && b.phase !== 'signup') out.push(`▶ The tournament has started: ${b.players.length} players, ${tcText(b.tc)}.${b.groups && b.cfg.kind === 'gko' ? ` ${b.groups.length} groups.` : ''} Good luck!`);
  const was = new Map(Tour.allFixtures(a).map((f) => [f.id, f]));
  for (const f of Tour.allFixtures(b)) { const o = was.get(f.id); if (o && o.res && f.by !== 'bye' && (!f.res || f.res !== o.res)) out.push(`↩ ${f.a} vs ${f.b}: the result was reversed by the organizer${f.res ? ` (now ${f.res === 'draw' ? 'a draw' : Tour.winnerOf(f) + ' wins'})` : ' (to be played again)'} · ${Tour.stageOf(b, f)}.`); }
  for (const f of Tour.allFixtures(b)) {
    const o = was.get(f.id);
    if (!f.res || (o && o.res) || f.by === 'bye') continue;
    const h = (x) => (x % 1 ? (Math.floor(x) || '') + '½' : String(x)), sc = f.score ? `${h(f.score[f.res === 'b' ? 1 : 0])}–${h(f.score[f.res === 'b' ? 0 : 1])}` : '';
    const how = f.by === 'awarded' ? ' (set by the organizer)' : f.by === 'inactive' ? ` (${f.res === 'a' ? f.b : f.a} is inactive)` : '';
    out.push(f.res === 'draw' ? `${f.a} and ${f.b} drew · ${Tour.stageOf(b, f)}${how}` : `${Tour.winnerOf(f)} beat ${f.res === 'a' ? f.b : f.a} ${sc} · ${Tour.stageOf(b, f)}${how}`);
  }
  if (a.cfg.gn !== b.cfg.gn || a.cfg.kn !== b.cfg.kn) {
    const part = b.cfg.kind === 'ko' ? Tour.lengthText(b.cfg.kn, true) : b.cfg.kind === 'rr' || b.cfg.gn === b.cfg.kn ? Tour.lengthText(b.cfg.gn) : `${Tour.lengthText(b.cfg.gn)} in the groups, ${Tour.lengthText(b.cfg.kn, true)} in the knockout`;
    out.push(`⚙ Match length is now ${part}${b.phase === 'signup' ? '' : ' for games that haven\'t started'}.`);
  }
  if (a.phase === 'groups' && b.phase === 'ko') out.push(`${b.cfg.kind === 'ko' ? 'Qualifying' : 'The group stage'} is over: the knockout bracket is drawn (${b.ko.rounds[0].length * 2} players, no byes).`);
  if (a.phase !== 'done' && b.phase === 'done' && b.champion) out.push(`🏆 ${b.champion} wins ${b.name}!`);
  return out;
}

async function mutateTour(id, fn) {
  for (let i = 0; i < 6; i++) {
    const t = await loadTour(id), prevV = t.v, before = JSON.parse(JSON.stringify(t));
    const r = await fn(t);
    if (r && r.noWrite) return { t, r };
    t.v = (prevV || 0) + 1;
    if (await store.cas(tkey(t.id), t, prevV)) {
      // the index only lists tournaments: a failed update must not fail a change that is already saved (the next change fixes it)
      await tourIndex((list) => (list.some((x) => x.id === t.id) ? list.map((x) => (x.id === t.id ? tourRow(t) : x)) : [tourRow(t), ...list]))
        .catch((e) => console.error('tournament index update failed:', e.message));
      await tourSay(t.id, tourNews(before, t)).catch((e) => console.error('tournament news failed:', e.message));
      return { t, r };
    }
  }
  fail(409, 'The tournament is busy. Try again.');
}
const needsTourReport = (r) => !!(r.tour && r.match && r.match.done && !r.tourDone);
// ---------- competitive cycles (pure rules in lib/cycles.js) ----------
// One state document per server ("cycles"). Cycles open and close lazily: whoever asks first once one is due does it.
const CYC_KEY = 'cycles';
const cycDoc = async () => { const d = await store.get(CYC_KEY); return d ? Cyc.norm(JSON.parse(JSON.stringify(d))) : Cyc.empty(); };
const cycCat = (tc) => R.category(tc || Cyc.TC);
const cycTcName = (tc) => `${tc.base / 60}+${tc.inc}`;
async function mutateCycles(fn) {
  for (let i = 0; i < 8; i++) {
    const cur = await store.get(CYC_KEY), doc = cur ? Cyc.norm(JSON.parse(JSON.stringify(cur))) : Cyc.empty();
    const r = await fn(doc);
    if (r && r.noWrite) return { doc: cur ? Cyc.norm(JSON.parse(JSON.stringify(cur))) : doc, r };
    doc.v = (cur ? cur.v : 0) + 1;
    if (cur ? await store.cas(CYC_KEY, doc, cur.v) : await store.create(CYC_KEY, doc)) return { doc, r };
  }
  fail(409, 'Competitive cycles are busy. Try again.');
}
const cycTicked = new Map();                                       // per instance and server: last check (keeps lobby polls cheap)
// the times of a player's rated games, from the rating histories (labelled entries are adjustments, not games)
const ratedTimes = (u) => Object.values((u && u.ratings) || {}).flatMap((r) => ((r && r.hist) || []).filter((h) => h.length === 2).map((h) => h[0]));
// Cycles are compulsory: everyone on this server who has played a rated game (and is not banned, deleted or inactive) is in.
// There is no opting out and no Away. Recomputed between cycles; inactive players are marked and brought back here (lib/cycles.js sync).
async function cycleSync(doc) {
  const lb = (await lbGet()) || {}, names = Object.keys(lb);
  const us = names.length ? await store.getMany(names.map(ukey)) : [];
  const players = us.filter((u) => u && !isBanned(u) && Object.values(u.ratings || {}).some((r) => r && r.n > 0)).map((u) => ({ name: u.name, games: ratedTimes(u), last: Math.max(0, ...Object.values(u.ratings || {}).map((r) => (r && r.last) || 0)) }));
  let out = null;
  ({ doc } = await mutateCycles((d) => {
    if (d.cur) return { noWrite: true };
    const before = JSON.stringify([d.entered, d.inact, d.eat]);
    out = Cyc.sync(d, players, Date.now());
    if (JSON.stringify([d.entered, d.inact, d.eat]) === before) return { noWrite: true };
  }));
  if (out) {
    for (const n of out.idle) await cycleNote(n, 'You are marked inactive in competitive cycles', `No rated game for ${Cyc.IDLE / 86400e3} days. Play ${Cyc.BACK} rated games to get back in. Your tournament matches go to your opponents until then.`);
    await tourSweepPlayers(out.idle);
    for (const n of out.back) await cycleNote(n, "You're back in competitive cycles", 'Your games come with the next draw.');
  }
  return doc;
}
// a player's cycle games being played right now (they finish normally; the rest can be decided at once)
async function cycleLiveOf(name) {
  const doc = await cycDoc(), live = new Set();
  for (const c of [doc.cur, ...doc.hist]) for (const f of (c ? c.fx : [])) {
    if (f.res || !f.room || (f.a !== name && f.b !== name)) continue;
    const room = await loadRoom(f.room).catch(() => null);
    if (room && room.cycle && room.cycle.fx === f.id && room.moves.length >= 2 && !outcome(room).over && !room.aborted) live.add(f.id);
  }
  return live;
}
// a banned or deleted account: its unplayed cycle games go to the opponents at once, and it is not drawn again.
// Call inside the player's server. An unban (why = null) lets them be drawn again.
async function cycleGone(name, why) {
  if (!why) { await mutateCycles((d) => { if (!Cyc.unforfeit(d, name)) return { noWrite: true }; }); return; }
  const live = await cycleLiveOf(name);
  let won = [];
  await mutateCycles((d) => { if (d.gone[name] && d.gone[name].why === why) return { noWrite: true }; won = Cyc.forfeit(d, name, why, Date.now(), (f) => live.has(f.id)); });
  for (const x of won) await cycleNote(x.opp, `Your cycle game vs ${name} counts as a win`, why === 'deleted' ? 'Their account was deleted' : 'Their account was banned');
}
// a note to one player: a toast in the browser (and the lobby card refreshes)
async function cycleNote(name, text, more, code) {
  const u = await getUser(name).catch(() => null);
  if (u) await RT.publish(RT.userTopic(u), 'ping', { why: 'cycle', text, more: more || '', code: code || null }).catch(() => {});
}
// Competitive cycles are switched off (replaced by placement games for new players): nothing opens, closes or is sent.
// The stored document and lib/cycles.js are kept, so CYCLES=1 brings them back (the cycle tests run with it).
const CYCLES_ON = () => process.env.CYCLES === '1';
async function cycleTick(force) {
  if (!CYCLES_ON()) return cycDoc();
  const sk = store.server(), now = Date.now();
  if (!force && now - (cycTicked.get(sk) || 0) < 10e3) return cycDoc();
  cycTicked.set(sk, now);
  let doc = await cycDoc();
  if (!doc.cur) doc = await cycleSync(doc);
  for (let step = 0; step < 3; step++) {
    const what = Cyc.due(doc, Date.now());
    if (!what) break;
    if (what === 'skip') { ({ doc } = await mutateCycles((d) => { if (Cyc.due(d, Date.now()) !== 'skip') return { noWrite: true }; d.next = null; })); continue; }
    if (what === 'close') {
      // games still being played at the deadline are recorded when they end
      const live = new Set();
      for (const f of doc.cur.fx) {
        if (f.res || !f.room) continue;
        const room = await loadRoom(f.room).catch(() => null);
        if (room && room.cycle && room.cycle.fx === f.id && room.moves.length >= 2 && !outcome(room).over) live.add(f.id);
      }
      let out = null;
      ({ doc } = await mutateCycles((d) => { if (Cyc.due(d, Date.now()) !== 'close') return { noWrite: true }; out = Cyc.close(d, Date.now(), (f) => live.has(f.id)); }));
      if (out) { await cycleClosed(out, doc); doc = await cycleSync(doc); }   // who is in the next draw: new, inactive and returning players
    } else {
      const us = await Promise.all(Cyc.eligible(doc, Date.now()).map((n) => getUser(n)));
      const ents = us.filter((u) => u && !(u.banUntil && u.banUntil > Date.now())).map((u) => { const s = R.show(R.ratingOf(u, cycCat(doc.set.tc))); return { name: u.name, r: s.r, prov: s.prov }; });
      let opened = null;
      ({ doc } = await mutateCycles((d) => {
        if (Cyc.due(d, Date.now()) !== 'open') return { noWrite: true };
        const ok = new Set(Cyc.eligible(d, Date.now())), e = ents.filter((x) => ok.has(x.name));
        if (e.length < Cyc.MIN) { if (d.next != null) { d.next = null; return; } return { noWrite: true }; }
        opened = Cyc.open(d, e, Date.now());
      }));
      if (opened) for (const n of opened.players) {
        const k = opened.fx.filter((f) => f.a === n || f.b === n).length;
        await cycleNote(n, `Competitive cycle ${opened.n} has started`, k ? `${k} rated ${cycTcName(opened.tc)} game${k === 1 ? '' : 's'} to play in the next 48 hours` : 'No opponent close to your rating this time: nothing to play');
      }
    }
  }
  // reminders: 24 h and 6 h before the deadline, to players who still have a game to play
  if (doc.cur && !doc.paused && doc.cur.endAt - Date.now() <= 24 * 3600e3) {
    let hs = [];
    ({ doc } = await mutateCycles((d) => { hs = Cyc.reminders(d, Date.now()); if (!hs.length) return { noWrite: true }; }));
    if (hs.length) { const h = Math.min(...hs); for (const n of Cyc.owing(doc.cur)) await cycleNote(n, `Cycle ${doc.cur.n}: ${h === 1 ? 'last hour' : h + ' hours left'}`, h === 1 ? 'Press Play on your games now, or they count as no-shows' : 'Play your remaining cycle games before the deadline'); }
  }
  // agreed times: both players are reminded 10 minutes before, and when the time comes
  if (doc.cur && !doc.paused && doc.cur.fx.some((f) => f.prop && f.prop.ok && !f.res && !(f.prem || []).includes('now'))) {
    let due = [];
    ({ doc } = await mutateCycles((d) => { due = Cyc.timeReminders(d, Date.now()).map((x) => ({ a: x.f.a, b: x.f.b, kind: x.kind })); if (!due.length) return { noWrite: true }; }));
    for (const x of due) for (const [me, opp] of [[x.a, x.b], [x.b, x.a]]) await cycleNote(me, x.kind === 'soon' ? `Your cycle game vs ${opp} starts in 10 minutes` : `Time for your cycle game vs ${opp}`, x.kind === 'soon' ? 'The time you agreed is coming up' : 'Press Play on the Competitive cycle card');
  }
  await cycleApplyPens(doc).catch((e) => console.error('cycle penalty failed:', e.message));
  return doc;
}
// a cycle closed: a summary to every player, strike / sit-out notices, and rating deductions
async function cycleClosed(out, doc) {
  const c = out.cycle, WORD = { win: 'won', loss: 'lost', draw: 'drew', noshow: 'no-show', fwin: 'opponent no-show', forfeit: 'forfeited', sched: 'not scheduled', unplayed: 'not played' };
  for (const n of c.players) {
    const mine = c.fx.filter((f) => f.a === n || f.b === n);
    if (!mine.length) continue;
    const parts = mine.map((f) => `${WORD[Cyc.resultFor(f, n)] || 'still playing'} vs ${f.a === n ? f.b : f.a}`);
    const pen = out.pens.find((p) => p.name === n), next = Cyc.record30(doc, n, Date.now()).nextDrop;
    const extra = [pen ? `−${pen.pts} rating for missed games` : '',
      out.warns.includes(n) && !pen ? 'warning: you missed a game' : '',
      out.sit.includes(n) ? `two strikes: you sit out the next ${Cyc.SIT} cycles` : out.strikes.includes(n) ? 'one strike for a no-show' : '',
      out.inactive.includes(n) ? `you missed every game, so you are marked inactive: play ${Cyc.BACK} rated games to get back into cycles` : '',
      (pen || out.warns.includes(n)) && next ? `the next missed game costs −${next} (each one costs more; play every game in a cycle to reset)` : ''].filter(Boolean);
    await cycleNote(n, `Cycle ${c.n} is over`, [parts.join(', '), ...extra].join(' · '));
  }
  await tourSweepPlayers(out.inactive || []);                          // newly inactive: their tournament matches go to their opponents
}
// a labelled adjustment of Normal rating for each no-show penalty not yet applied (idempotent per user)
async function cycleApplyPens(doc) {
  for (const a of doc.adj.filter((x) => !x.applied)) {
    const u = await getUser(a.name), cat = cycCat(a.tc);
    let delta = 0;
    if (u && !(u.cycAdj || []).includes(a.id)) {
      const rec = R.ratingOf(u, cat), r = Math.max(100, rec.r - a.pts);
      delta = Math.round(r - rec.r);
      u.ratings = { ...(u.ratings || {}), [cat]: { ...rec, r, hist: [...(rec.hist || []), [Date.now(), Math.round(r), `cycle no-show ${delta}`]].slice(-150) } };
      u.cycAdj = [...(u.cycAdj || []), a.id].slice(-50);
      u.elo = R.show(R.ratingOf(u, 'blitz')).r;
      await saveUser(u); await bumpLeaderboard(u).catch(() => {});
    }
    await mutateCycles((d) => { const x = d.adj.find((y) => y.id === a.id); if (!x || x.applied) return { noWrite: true }; x.applied = true; x.delta = delta; x.cat = cat; });
  }
}
// a cycle game ended: a rated result goes to the fixture; an unrated end frees the fixture to be played again
async function cycleReport(room) {
  const C = room.cycle; if (!C) return;
  const o = outcome(room), res = room.ratings ? o.result : null;
  const extra = room.ratings ? { game: gameId(room), dw: room.ratings.w.delta, db: room.ratings.b.delta } : {};
  // an abort: resigning before both sides have moved (an admin's void blames nobody)
  const ab = !res && room.resigned && room.moves.length < 2 && room.players[room.resigned] ? room.players[room.resigned].name : null;
  let rec = null;
  await mutateCycles((d) => { if (!Cyc.record(d, C.fx, room.code, res, extra, Date.now(), ab)) return { noWrite: true }; rec = Cyc.findFx(d, C.fx).f; });
  if (rec && rec.why === 'abort') for (const n of [rec.a, rec.b]) await cycleNote(n, 'Cycle game: second abort', n === ab ? 'Aborting the same game twice counts as a no-show for you' : `${ab} aborted twice: your game counts as completed`);
}
// the room of a fixture: the reserved code is used by both players, so whoever arrives first creates it and the other finds it
async function cycleRoom(c, f) {
  const room = await loadRoom(f.room).catch(() => null);
  if (room) return room.cycle && room.cycle.fx === f.id ? room : null;
  const cat = cycCat(c.tc), [ua, ub] = await Promise.all([getUser(f.a), getUser(f.b)]), pa = seatInfo(ua || { name: f.a }, cat), pb = seatInfo(ub || { name: f.b }, cat);
  const made = await makeRoom(f.w === f.a ? { w: pa, b: pb } : { w: pb, b: pa }, c.tc, Date.now(), null, f.room, { cycle: { n: c.n, fx: f.id } });
  return made || (await loadRoom(f.room).catch(() => null));
}
async function reportTour(room) {
  const T = room.tour, m = room.match, pts = Match.score(m).pts;
  const res = m.winner === T.a ? 'a' : m.winner === T.b ? 'b' : 'draw';
  try {
    await mutateTour(T.id, (t) => {
      const f = Tour.find(t, T.fx);
      if (!f || f.res || f.room !== room.code) return { noWrite: true };
      Tour.record(t, f.id, res, [pts[T.a] || 0, pts[T.b] || 0], 'played', Date.now());
    });
    await tourSweepInactive(T.id).catch((e) => console.error('tournament inactive sweep failed:', e.message));   // the next match may be against an inactive player
  } catch (e) { if (!(e instanceof HttpError && e.code === 404)) throw e; }    // tournament deleted: nothing to report to
  try { await mutateRoom(room.code, (r) => { if (r.tourDone) return { noWrite: true }; r.tourDone = true; }, { live: false }); }
  catch (e) { if (!(e instanceof HttpError)) throw e; }
}
// Inactive players (competitive cycles: no rated game for 14 days, missed a whole cycle, or marked by an admin) lose
// their tournament matches too, once the opponent has turned up (pressed I'll play or opened the room): the match goes to
// the opponent (by 'inactive'). Nobody wins a match they never showed up for. A game being
// played right now is left to finish. Two inactive players: the organizer decides. Runs when someone is marked inactive,
// when a tournament starts and when a result moves the bracket on (a new match may involve an inactive player).
async function tourSweepInactive(id, inact) {
  if (await srvPaused()) return [];                                    // paused by an admin: no forfeits
  const set = inact || new Set(Object.entries((await cycDoc()).inact || {}).filter(([, i]) => CYCLES_ON() || (i && i.why === 'admin')).map(([n]) => n.toLowerCase()));   // with cycles off, only an admin's inactive mark counts
  if (!set.size) return [];
  const t0 = await loadTour(id).catch(() => null);
  if (!t0 || (t0.phase !== 'groups' && t0.phase !== 'ko')) return [];
  const isIn = (n) => !!n && set.has(n.toLowerCase());
  if (!t0.players.some((p) => isIn(p.name))) return [];
  const rooms = {};                                                    // matches with a game on the board right now are left alone
  for (const f of Tour.allFixtures(t0)) if (f.room && Tour.ready(f) && (isIn(f.a) || isIn(f.b))) {
    const r = await loadRoom(f.room).catch(() => null); rooms[f.id] = r;
  }
  const turnedUp = (f, n) => !!((f.ok && f.ok[n]) || (f.wait && f.wait.n === n));   // no win for someone who never showed up to play
  const live = (f) => { const r = rooms[f.id]; return !!(r && r.tour && r.tour.fx === f.id && r.moves.length && !outcome(r).over); };
  const done = [];
  await mutateTour(id, (t) => {
    for (let pass = 0; pass < 12; pass++) {                             // a forfeit can make the next round's match ready: go again
      const f = Tour.allFixtures(t).find((x) => Tour.ready(x) && isIn(x.a) !== isIn(x.b) && !live(x) && turnedUp(x, isIn(x.a) ? x.b : x.a) && !done.some((d) => d.id === x.id));
      if (!f) break;
      const res = isIn(f.a) ? 'b' : 'a';
      Tour.record(t, f.id, res, null, 'inactive', Date.now());
      done.push({ id: f.id, room: f.room || null, lost: res === 'a' ? f.b : f.a, won: res === 'a' ? f.a : f.b });
    }
    if (!done.length) return { noWrite: true };
  }).catch((e) => { if (!(e instanceof HttpError)) throw e; });
  for (const d of done) if (d.room) {                                  // an unfinished best-of in that room no longer counts
    try {
      const { room } = await mutateRoom(d.room, (r) => {
        if (!r.tour || r.tour.fx !== d.id || r.tourDone) return { noWrite: true };
        if (r.match && !r.match.done) Match.stop(r.match, null);
        r.tourDone = true; r.rematch = [];
      }, { live: false });
      await RT.publish('room:' + room.code, 's', { v: room.v });
    } catch (e) { if (!(e instanceof HttpError)) throw e; }
  }
  return done;
}
// every running tournament on this server with one of these players in it
async function tourSweepPlayers(names) {
  const want = new Set(names.map((n) => n.toLowerCase()));
  if (!want.size) return;
  const ids = chatList(await store.get('tours')).filter((x) => (x.phase === 'groups' || x.phase === 'ko') && (x.players || []).some((n) => want.has(String(n).toLowerCase()))).map((x) => x.id);
  for (const id of ids) await tourSweepInactive(id).catch((e) => console.error('tournament inactive sweep failed:', e.message));
}
// a player's next match in each running tournament they're in (the lobby banners, and the play reminders)
async function tourNextFor(name, toursRaw, now) {
  const myTours = chatList(toursRaw).filter((x) => (x.phase === 'groups' || x.phase === 'ko') && (x.players || []).includes(name)).slice(0, 10);
  const tourDocs = myTours.length ? await store.getMany(myTours.map((x) => tkey(x.id))) : [];
  return tourDocs.filter(Boolean).flatMap((t) => Tour.myFixtures(t, name).slice(0, 1).map((f) => ({ id: t.id, name: t.name, fx: f.id, opp: f.a === name ? f.b : f.a, stage: Tour.stageOf(t, f), room: f.room, on: !!f.on,
    ko: f.id[0] === 'k', wc: t.wc || null, wait: f.wait && f.wait.n !== name && now - f.wait.ts < WAIT_FRESH ? f.wait.ts : null,
    ...(f.held ? { held: true } : {}), ...(!t.wc && !f.held && fxDue(t, f) ? { due: fxDue(t, f), safe: !!((f.ok && f.ok[name]) || (f.wait && f.wait.n === name)) } : {}) })));
}
// start: the vote (if any) decides the time control, and seeding uses everyone's rating in it
async function startTour(t) {
  if (t.poll && t.poll.chosen == null && t.players.length >= Tour.MIN[t.cfg.kind]) {
    Tour.resolvePoll(t);
    const cat = R.category(cleanTc(t.tc)), us = await Promise.all(t.players.map((p) => getUser(p.name)));
    t.players.forEach((p, i) => { if (us[i]) p.elo = R.show(R.ratingOf(us[i], cat)).r; });
  }
  tx(() => Tour.start(t, Date.now()));
}
// a scheduled start: done by whoever looks at the tournament first once the time has come
const tourDue = (x) => x.phase === 'signup' && x.startAt && Date.now() >= x.startAt;
async function autoStart(id) {
  if (await srvPaused()) return;                                       // paused by an admin: no scheduled starts
  let short = null;
  await mutateTour(id, async (t) => {
    if (!tourDue(t)) return { noWrite: true };
    if (t.players.length < Tour.MIN[t.cfg.kind]) { short = t; t.startAt = null; return; }   // not enough players: the organizer decides
    t.startAt = null;
    await startTour(t);
  });
  if (!short) await tourSweepInactive(id).catch((e) => console.error('tournament inactive sweep failed:', e.message));
  if (short) await tourSay(id, [`⏰ Start time reached, but it needs at least ${Tour.MIN[short.cfg.kind]} players. Waiting for the organizer.`]);
}

// "I'm in the room, come and play": recorded on the fixture (shown on the tournament page and in the lobby) and
// pushed to the opponent, who gets a pop-up wherever they are. Repeat presses within a minute don't ping again
// unless it's an explicit reminder (rate-limited to one every 30 seconds).
const WAIT_FRESH = 20 * 60e3;
async function tourWaiting(t, f, name, code, remind) {
  const now = Date.now(), prev = f.wait, opp = f.a === name ? f.b : f.a;
  if (prev && prev.n === name && now - prev.ts < (remind ? 30e3 : 60e3)) { if (remind) fail(429, 'You reminded them just now. Give them a moment.'); return; }
  await mutateTour(t.id, (t2) => { const g = Tour.find(t2, f.id); if (!g || g.res) return { noWrite: true }; if (g.wait && g.wait.n !== name && g.wait.c === code && now - g.wait.ts < WAIT_FRESH) g.on = now; g.wait = { n: name, ts: now, c: code }; });   // on: the other one came into this same room a moment ago, so both are in
  const o = await getUser(opp);
  if (o) await RT.publish(RT.userTopic(o), 'ping', { why: 'tourwait', from: name, name: t.name, stage: Tour.stageOf(t, f), code, id: t.id, remind: !!remind });
}

// ---------- Tournament deadlines and strikes ----------
// Every match has a deadline: a knockout match a day after it is ready, a group match a day per two rounds from the
// start (rounds 1-2 by day 1, 3-4 by day 2, ...). Players are reminded when it opens, with 6 hours and with 1 hour left.
// A player is safe once they press "I'll play" (tour_ok) or open the match (tour_play). At the deadline, unless a game
// is on the board: one safe player wins and the other gets a strike; neither: both get a strike (a knockout goes to the
// higher seed, a group match is a draw); both safe but nobody played: whoever last waited in the room wins, else the
// same as neither, without strikes. STRIKES_MAX strikes in STRIKE_DAYS keep a player out of new tournaments for BAN_DAYS.
const DAY = 86400e3, STRIKES_MAX = 3, STRIKE_DAYS = 30, BAN_DAYS = 7;
const fxDue = (t, f) => (f.id[0] === 'g' ? (t.started || 0) + DAY * Math.max(1, Math.ceil((f.r || 1) / 2)) : f.due || 0);
const liveStrikes = (u, now) => ((u && u.strikes) || []).filter((x) => now - x.ts < STRIKE_DAYS * DAY);
function tourBan(u, now) {
  const s = liveStrikes(u, now);
  if (s.length < STRIKES_MAX) return 0;
  const until = s[s.length - 1].ts + BAN_DAYS * DAY;                  // a week from the strike that reached the limit
  return until > now ? until : 0;
}
function banCheck(u) {
  const until = tourBan(u, Date.now());
  if (until) fail(403, `You missed ${STRIKES_MAX} tournament matches, so you can't join tournaments until ${new Date(until).toUTCString().slice(0, 22)} (UTC). Strikes clear after ${STRIKE_DAYS} days.`);
}
async function addStrike(name, t, f, now) {
  const u = await getUser(name); if (!u) return;
  u.strikes = [...liveStrikes(u, now), { ts: now, tour: t.name, fx: f.id }].slice(-10);
  await saveUser(u);
  const left = STRIKES_MAX - liveStrikes(u, now).length, ban = tourBan(u, now);
  await RT.publish(RT.userTopic(u), 'ping', { why: 'tourstrike', name: t.name, id: t.id, left, ban }).catch(() => {});
}
const tourSweepAt = new Map();
async function tourDeadlines(force) {
  const now = Date.now(), srv = store.server();
  if (!force && now - (tourSweepAt.get(srv) || 0) < 60e3) return;
  tourSweepAt.set(srv, now);
  if (await srvPaused()) return;                                       // paused by an admin: no deadlines
  const ids = chatList(await store.get('tours')).filter((x) => (x.phase === 'groups' || x.phase === 'ko') && !x.wc).map((x) => x.id);
  for (const id of ids) await tourDeadlineOne(id, now).catch((e) => console.error('tournament deadline check failed:', e.message));
}
async function tourDeadlineOne(id, now) {
  const t0 = await loadTour(id).catch(() => null);
  if (!t0 || (t0.phase !== 'groups' && t0.phase !== 'ko')) return;
  const open = Tour.allFixtures(t0).filter((f) => Tour.ready(f) && f.by !== 'bye');
  const rooms = {};
  for (const f of open) if (f.room && now >= fxDue(t0, f) && fxDue(t0, f)) rooms[f.id] = await loadRoom(f.room).catch(() => null);
  const playing = (f) => { const r = rooms[f.id]; return !!(r && r.tour && r.tour.fx === f.id && r.moves.length >= 2 && !outcome(r).over); };
  const safe = (f, n) => !!((f.ok && f.ok[n]) || (f.wait && f.wait.n === n));
  const strikes = [], warns = [], done = [];
  await mutateTour(id, (t) => {
    strikes.length = 0; warns.length = 0; done.length = 0;
    let changed = false;
    for (let pass = 0; pass < 12; pass++) {                            // a decided match can open the next round's: go again
      let more = false;
      for (const f of Tour.allFixtures(t).filter((x) => Tour.ready(x) && x.by !== 'bye' && !x.held)) {
        if (f.id[0] !== 'g' && !f.due) { f.due = now + DAY; changed = more = true; }   // a knockout match's day starts when it is ready
        const due = fxDue(t, f), left = due - now;
        if (!f.warned) { f.warned = 99; changed = true; if (left > 0) { warns.push({ f: { ...f }, left, first: true }); continue; } }
        if (left > 0) {
          const step = left <= 3600e3 ? 1 : left <= 6 * 3600e3 ? 6 : 0;   // reminders: 6 hours and 1 hour before the deadline
          if (step && (!f.warned || f.warned > step)) { f.warned = step; changed = true; warns.push({ f: { ...f }, left }); }
          continue;
        }
        if (playing(f)) continue;                                        // a game on the board: let it finish
        const A = safe(f, f.a), B = safe(f, f.b);
        let res, strike = [];
        if (A && !B) { res = 'a'; strike = [f.b]; }
        else if (B && !A) { res = 'b'; strike = [f.a]; }
        else if (A && B && f.wait && (f.wait.n === f.a || f.wait.n === f.b)) res = f.wait.n === f.a ? 'a' : 'b';
        else {                                                           // nobody turned up to play: no automatic winner, the organizer decides
          f.held = now;
          done.push({ id: f.id, room: null, a: f.a, b: f.b, res: null, strike: !A && !B ? [f.a, f.b] : [] });
          if (!A && !B) for (const n of [f.a, f.b]) strikes.push({ n, f: { ...f } });
          changed = true;
          continue;
        }
        Tour.record(t, f.id, res, null, 'noshow', now);
        done.push({ id: f.id, room: f.room || null, a: f.a, b: f.b, res, strike });
        for (const n of strike) strikes.push({ n, f: { ...f } });
        changed = more = true;
      }
      if (!more) break;
    }
    if (!changed) return { noWrite: true };
  }).catch((e) => { if (!(e instanceof HttpError)) throw e; });
  const t = await loadTour(id).catch(() => t0);
  for (const s of strikes) await addStrike(s.n, t, s.f, now).catch(() => {});
  for (const w of warns) for (const n of [w.f.a, w.f.b]) {
    if (!w.first && safe(w.f, n)) continue;                            // already safe: no need to nag
    const u = await getUser(n);
    if (u) await RT.publish(RT.userTopic(u), 'ping', { why: 'tourdue', name: t.name, id: t.id, fx: w.f.id, opp: n === w.f.a ? w.f.b : w.f.a, stage: Tour.stageOf(t, w.f), due: fxDue(t, w.f) || now + w.left, first: !!w.first }).catch(() => {});
  }
  for (const d of done) if (d.room) {
    try {
      const { room } = await mutateRoom(d.room, (r) => {
        if (!r.tour || r.tour.fx !== d.id || r.tourDone) return { noWrite: true };
        if (r.match && !r.match.done) Match.stop(r.match, null);
        r.tourDone = true; r.rematch = [];
      }, { live: false });
      await RT.publish('room:' + room.code, 's', { v: room.v });
    } catch (e) { if (!(e instanceof HttpError)) throw e; }
  }
  if (done.length) await tourSay(id, done.map((d) => !d.res ? `⏰ ${d.a} vs ${d.b}: neither played by the deadline${d.strike.length ? ' and both get a strike' : ''}. Nobody wins it automatically: they can still play it, or the organizer decides.`
    : d.strike.length ? `⏰ ${d.strike[0]} didn't play by the deadline: ${d.res === 'a' ? d.a : d.b} wins and ${d.strike[0]} gets a strike.`
    : `⏰ ${d.a} vs ${d.b} wasn't played by the deadline: ${d.res === 'draw' ? 'it counts as a draw' : (d.res === 'a' ? d.a : d.b) + ' goes through'}.`)).catch(() => {});
  if (done.length) await tourSweepInactive(id).catch(() => {});
}

// ---------- WORLD CHAMPIONSHIP (lib/wc.js): one title per server, a qualifier and a title match every two weeks ----------
// The state is one document ("wc"), changed with compare-and-swap. wcTick moves the cycle on: it runs from the main page's
// check-in (at most every 30 s per instance) and straight after a title match game ends.
const WC_KEY = 'wc', wcTickAt = new Map(), wcMem = new Map();
async function wcMutate(fn) {
  for (let i = 0; i < 8; i++) {
    const raw = await store.get(WC_KEY), d = WC.norm(raw && JSON.parse(JSON.stringify(raw)));
    const out = await fn(d);
    if (out === false) return { d: WC.norm(raw), changed: false };
    d.v = ((raw && raw.v) || 0) + 1;
    if (raw ? await store.cas(WC_KEY, d, raw.v == null ? null : raw.v) : await store.create(WC_KEY, d)) { wcMem.delete(store.server()); return { d, changed: true }; }
  }
  fail(409, 'Busy. Try again.');
}
async function wcGet() {
  const srv = store.server(), m = wcMem.get(srv);
  if (m && Date.now() - m.at < 15e3) return m.d;
  const d = WC.norm(await store.get(WC_KEY));
  wcMem.set(srv, { at: Date.now(), d });
  return d;
}
async function wcAnnounce(text, d) { await RT.publish('lobby', 'wc', { text, champ: d.champ, now: Date.now() }).catch(() => {}); }
async function wcTick(force) {
  const srv = store.server(), now = Date.now();
  if (!force && now - (wcTickAt.get(srv) || 0) < 30e3) return;
  wcTickAt.set(srv, now);
  if (await srvPaused()) return;                                       // paused by an admin: the Championship waits
  let d = WC.norm(await store.get(WC_KEY));
  // 1. a new cycle: open the Candidates for sign-ups
  if (WC.due(d, now)) {
    const no = ((d.cycle && d.cycle.no) || 0) + 1;
    const t = Tour.create({ id: crypto.randomBytes(5).toString('hex'), name: `World Championship Candidates · Title Race #${no}`, by: 'World Championship', tc: WC.TC_QUAL, cfg: WC.QUAL_CFG, now });
    t.startAt = now + WC.SIGNUP; t.wc = no; t.v = 1;
    const r = await wcMutate((x) => { if (!WC.due(x, now)) return false; WC.startCycle(x, now, t.id); });
    if (!r.changed) return;
    await store.create(tkey(t.id), t);
    await tourIndex((list) => [tourRow(t), ...list]);
    await tourSay(t.id, [`The Candidates for Title Race #${no} are open. Sign up within ${WC.SIGNUP / WC.DAY} days; the winner plays ${r.d.champ ? `${r.d.champ.name} for the title` : 'the runner-up for the vacant title'}.`]).catch(() => {});
    await wcAnnounce(`Title Race #${no}: the Candidates are open for sign-ups.`, r.d);
    return;
  }
  const c = d.cycle;
  if (!c || c.phase === 'done') return;
  // 2. the qualifier: start it on time, cancel the cycle if it can't run, pick the finalists when it's over
  if (c.phase === 'qualify') {
    let t = null; try { t = await loadTour(c.tour); } catch (e) { if (!(e instanceof HttpError)) throw e; }
    if (t && tourDue(t)) { await autoStart(t.id).catch((e) => console.error('candidates start failed:', e.message)); try { t = await loadTour(c.tour); } catch { t = null; } }
    if (t && t.phase !== 'signup' && c.signupEnd > now) await wcSignupsClosed(c.no, now);   // started early (full, or by hand): sign-ups are over
    const stuck = !t || (t.phase === 'signup' && now > c.signupEnd + WC.START_GRACE);
    if (stuck) {
      const r = await wcMutate((x) => { if (!x.cycle || x.cycle.no !== c.no || x.cycle.phase !== 'qualify') return false; WC.cancel(x, now, t ? 'Not enough players signed up for the Candidates.' : 'The Candidates tournament was deleted.'); });
      if (r.changed) await wcAnnounce(`Title Race #${c.no} was called off: ${r.d.cycle.result.cancelled}`, r.d);
      return;
    }
    if (t.phase !== 'done') return;
    const f = WC.finalists(d, t);
    if (!f) { const r = await wcMutate((x) => { if (!x.cycle || x.cycle.no !== c.no || x.cycle.phase !== 'qualify') return false; WC.awardPoints(x, t); WC.cancel(x, now, 'The Candidates ended without a challenger.'); }); if (r.changed) await wcAnnounce(`Title Race #${c.no} was called off.`, r.d); return; }
    const code = newRoomCode(), cat = R.category(cleanTc(WC.TC_MATCH)), [ua, ub] = await Promise.all([getUser(f.champ), getUser(f.challenger)]);
    const pa = seatInfo(ua || { name: f.champ }, cat), pb = seatInfo(ub || { name: f.challenger }, cat), aw = crypto.randomInt(2) === 0;
    const r = await wcMutate((x) => { if (!x.cycle || x.cycle.no !== c.no || x.cycle.phase !== 'qualify') return false; WC.awardPoints(x, t); WC.startMatch(x, f, code, now); });
    if (!r.changed) return;
    await makeRoom(aw ? { w: pa, b: pb } : { w: pb, b: pa }, WC.TC_MATCH, now, WC.matchFmt(f), code, { wc: { no: c.no, champ: f.champ, challenger: f.challenger, vacant: f.vacant } });
    await Promise.all([ua, ub].filter(Boolean).map((u) => RT.publish(RT.userTopic(u), 'ping', { why: 'wcmatch', code, no: c.no }).catch(() => {})));
    await wcAnnounce(f.vacant ? `Title Race #${c.no}: ${f.challenger} and ${f.champ} play for the vacant title.` : `Title Race #${c.no}: ${f.challenger} challenges ${f.champ} for the title.`, r.d);
    return;
  }
  // 3. the title match: decided once it is played out (no time limit)
  if (c.phase === 'match' && c.match) {
    let room = null; try { room = await loadRoom(c.match.code); } catch (e) { if (!(e instanceof HttpError)) throw e; }
    const m = room && room.match, M = c.match;
    let winner = null, why = null, pts = {};
    if (m && m.done) { winner = m.winner; why = m.why; pts = Match.score(m).pts; }
    if (!winner) return;
    const last = m && m.games.length ? m.games[m.games.length - 1].id : null;
    const r = await wcMutate((x) => { if (!x.cycle || x.cycle.no !== c.no || x.cycle.phase !== 'match') return false; WC.finish(x, winner, pts, why, now, last); });
    if (r.changed) {
      const res = r.d.cycle.result, sc = `${pts[winner] || 0}-${pts[res.loser] || 0}`;
      await wcAnnounce(res.retained ? `${winner} keeps the World Championship title (${sc}).` : `${winner} is the new World Champion! (${sc} against ${res.loser})`, r.d);
    }
  }
}
// "Beat the Champion": a rated win over the reigning Champion counts once per game, and the whole server hears about it
async function wcBounty(room, winner, loser) {
  const d = await wcGet();
  if (!d.champ || d.champ.name.toLowerCase() !== String(loser).toLowerCase()) return;
  const gid = gameId(room) || `${room.code}-${room.moves.length}`;
  if (!(await store.create('wcbeat:' + gid, { at: Date.now() }, 30 * 86400))) return;
  const r = await wcMutate((x) => { if (!x.champ || x.champ.name.toLowerCase() !== String(loser).toLowerCase()) return false; WC.beat(x, winner, Date.now(), gid); });
  if (r.changed) { const n = r.d.beats[winner]; await wcAnnounce(`${winner} just beat the World Champion, ${loser}!${n > 1 ? ` (${n} times now)` : ''}`, r.d); }
}
const HEX = /^#[0-9a-f]{6}$/i;
// for the main page: who holds the title, who used to, and the cycle at a glance
// the Candidates started before their sign-up deadline (they filled up, or were started by hand): close sign-ups in the
// cycle too, so the banner and the page stop saying they are open
async function wcSignupsClosed(no, now) {
  const r = await wcMutate((x) => { if (!x.cycle || x.cycle.no !== no || x.cycle.phase !== 'qualify' || x.cycle.signupEnd <= now) return false; x.cycle.signupEnd = now; });
  return r.changed;
}
function wcBrief(d) {
  const c = d.cycle, now = Date.now(), cp = d.champ ? WC.perkOf(d, d.champ.name) : {};
  return { champ: d.champ ? d.champ.name : null, board: cp.board || null, king: d.champ ? WC.kingOf(d, d.champ.name) : null, coron: WC.coronNow(d, now),
    beats: d.beats || {}, points: d.points || {}, formers: WC.formers(d), cycle: c ? { no: c.no, phase: c.phase, tour: c.tour, signupEnd: c.signupEnd, match: c.match, result: c.result } : null };
}

// the room for a fixture: reserved in the tournament first, so both players always land in the same room
async function tourRoom(t, f) {
  let found = null;
  try { found = await loadRoom(f.room); } catch (e) { if (!(e instanceof HttpError && e.code === 404)) throw e; }
  if (found) return found.tour && found.tour.id === t.id && found.tour.fx === f.id ? found : null;   // a code taken by another game
  if (f.res) fail(404, 'That game has expired.');                    // decided, room gone: nothing to play there any more
  const tc = cleanTc(t.tc), cat = R.category(tc);
  const [ua, ub] = await Promise.all([getUser(f.a), getUser(f.b)]);
  const mp = f.mp && Array.isArray(f.mp.games) && f.mp.games.length && !f.mp.done ? f.mp : null, last = mp && mp.games[mp.games.length - 1];
  const pa = seatInfo(ua || { name: f.a }, cat), pb = seatInfo(ub || { name: f.b }, cat), aw = last ? last.w !== f.a : crypto.randomInt(2) === 0;   // colours alternate from the last game
  const extra = { tour: { id: t.id, name: t.name, fx: f.id, stage: Tour.stageOf(t, f), a: f.a, b: f.b } };
  const made = await makeRoom(aw ? { w: pa, b: pb } : { w: pb, b: pa }, tc, Date.now(), f.fmt, f.room, extra);
  if (made && mp) {                                                   // the match so far, not 0-0
    const { room } = await mutateRoom(made.code, (r) => { if (!r.match || r.match.games.length) return { noWrite: true }; r.match = JSON.parse(JSON.stringify(mp)); }, { live: false });
    return room;
  }
  if (made) return made;
  // the code is taken: the opponent opened it a moment ago, or it can't be used. Look once; otherwise the caller
  // reserves a new code (this used to call itself forever when the code stayed taken, and the request hung)
  try { const r = await loadRoom(f.room); return r.tour && r.tour.id === t.id && r.tour.fx === f.id ? r : null; } catch { return null; }
}

// ---------- Fair play: automatic forfeit, the public announcement, the community poll and the appeal ----------
// Every case is one record ("fcase:<game id>"): the evidence, the confidence, the votes with their history, the
// discussion, the appeal and an append-only log of everything that happened. The game id makes a case (and its forfeit
// and announcement) happen once, however often the check runs.
const fcaseKey = (id) => 'fcase:' + id, FCASES = 'fcases';
const fairDeps = () => module.exports.fairDeps || {};
const fairLog = (c, who, act, detail) => { c.log = [...(c.log || []), { ts: Date.now(), who, act, detail: detail || null }].slice(-200); };
async function fcaseMutate(id, fn) {
  for (let i = 0; i < 8; i++) {
    const c = await store.get(fcaseKey(id));
    if (!c) fail(404, 'No such case.');
    const next = JSON.parse(JSON.stringify(c)), out = await fn(next);
    if (out === false) return c;
    next.v = (c.v || 0) + 1;
    if (await store.cas(fcaseKey(id), next, c.v || 0)) return next;
  }
  fail(409, 'Busy. Try again.');
}
// From ply 24 of a rated game with a clock, every FAIR_EVERY plies: look at the last 25 moves of each player. Only a very sure result acts.
// Stockfish never runs in the function that serves moves and chat: on Vercel the check runs in api/fairplay.js (FAIR_WORKER), which
// api/index.js calls after a move without waiting; locally (node server.js) it runs in the same process as before.
const FAIR_EVERY = Math.max(1, +process.env.FAIR_EVERY || 6);
// LITE=1: a small host (one shared CPU) runs no Stockfish on the server: no fair-play analysis and no Damage Report engine
const LITE = process.env.LITE === '1';
// with no engine on the server, finished games are analysed in players' browsers instead (engine_job / engine_submit, below):
// for the fair-play check and the Damage Report. FAIR_BROWSER=1 turns that on for a host that is not LITE.
const browserEngine = () => LITE || process.env.FAIR_BROWSER === '1';
let fairWarned = false;
async function fairWatch(room) {
  if (browserEngine()) return;
  let gid = null;
  try {
    if (process.env.VERCEL && !process.env.FAIR_WORKER) return;                // the move/chat function never runs the engine
    const hist = room.hist || [], n = hist.length;
    if (!room.tc || room.unrated || n < 24 || n % FAIR_EVERY !== 0 || outcome(room).over || room.forfeit) return;
    gid = gameId(room);
    if (!gid || !(await store.create('fairlock:' + gid + ':' + n, { at: Date.now() }, 3600))) { gid = null; return; }
    if (!(await store.create('fairbusy:' + gid, { at: Date.now() }, 70))) { gid = null; return; }   // a check of this game is still running: the next move's check will catch up
    const exempt = (await store.get('fairexempt')) || [];
    let an = null;
    for (const color of ['w', 'b']) {
      const name = room.players[color].name;
      if (exempt.includes(name.toLowerCase())) continue;                      // exempt players are skipped silently: no scan, no case, no notice
      const ext = chatList(await store.get('fairext:' + name.toLowerCase())).filter((x) => x.game === room.code).length || 0;
      if (fairDeps().scan) {                                                     // test hook: the original single-number check
        const scan = await fairDeps().scan(hist, color, room.mt, name);
        const j = Trib.judge(scan, { ext, tc: room.tc });
        if (j.strong) return fairForfeit(room, color, j, scan);
        continue;
      }
      if (!an) an = await FairAn.analyse(gid, hist, room.mt, { deps: fairDeps() });
      // history from browser analysis can flag for review but never feeds the only path that acts on its own (the live forfeit)
      const a = FairAn.assessSide(an.rows, color, { rating: room.players[color].elo, tc: room.tc, ext, prior: (await FairAn.history(name)).filter((e) => e.src !== 'browser') });
      if (a.auto) return fairForfeit(room, color, { confidence: a.confidence, reasons: [...a.evidence, ...a.corroboration.map((x) => 'Supporting: ' + x)], strong: true, level: a.level, p: a.p }, { n: a.n, match: Math.round(a.features.match * 100), acpl: Math.round(a.features.acpl), engine: 'model' });
      if (a.investigate) await fairInvestigate(gid, name, color, a, room.code);
    }
  } catch (e) { console.error('fair-play check failed:', e && e.message); }
  finally { if (gid) await store.del('fairbusy:' + gid).catch(() => {}); }
}
// After a move: start the check without waiting for it.
//  - on Vercel: POST to this deployment's /api/fairplay (its own function, shared secret FAIR_SECRET), which answers at once and works in the background
//  - locally: run it here, as always
function fairPing(body, req) {
  const secret = process.env.FAIR_SECRET;
  if (!secret) { if (!fairWarned) { fairWarned = true; console.error('FAIR_SECRET is not set: the fair-play check is off (set it in Vercel to turn it on)'); } return null; }
  const h = (req && req.headers) || {}, host = h['x-forwarded-host'] || h.host;
  const base = host ? 'https://' + host : appUrl();
  const p = fetch(`${base}/api/fairplay`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fair-secret': secret }, body: JSON.stringify({ ...body, srv: store.server() }), signal: AbortSignal.timeout(4000) })
    .catch((e) => console.error('fair-play trigger failed:', e && e.message));
  return later(p);
}
function fairTrigger(room, req) {
  if (!room.tc || room.unrated || (room.hist || []).length < 24) return null;
  if (!process.env.VERCEL) return later(fairWatch(room));
  return fairPing({ code: room.code }, req);
}
// what the worker does for a request: a live game, the analysis of a finished game, or the sweep of unfinished analyses
async function fairWork(b) {
  return store.inServer(SRV_ID.test(String(b.srv)) ? String(b.srv) : '1', async () => {
    if (b.code) { const room = await store.get(rkey(String(b.code).toUpperCase())); if (room) await fairWatch(room); }
    else if (b.post) { const g = await store.get('game:' + String(b.post)); if (g) await fairPost(g); }
    else if (b.sweep) await fairSweep();
    else if (b.stats) await statsWork();
  });
}
// the work behind api/fairplay.js: check one game, in the server namespace it belongs to
const fairRun = fairWork;
// Suspicious (level 3): an investigation for the admins. Nobody else is told and nothing is enforced.
async function fairInvestigate(gid, name, color, a, code, src) {
  const id = gid + ':' + color, key = 'finv:' + id, now = Date.now();
  const rec = { id, gid, code: code || '', name, color, level: a.level, p: a.p, evidence: a.evidence, corroboration: a.corroboration, at: now, status: 'open', ...(src ? { src } : {}) };
  if (await store.create(key, rec, 400 * 86400)) { await editList('finvs', (list) => [{ id, at: now }, ...list.filter((x) => x.id !== id)].slice(0, 100), 400 * 86400); return; }
  const old = await store.get(key);                                          // already open: keep the stronger reading
  if (old && old.status === 'open' && a.p < old.p) await store.set(key, { ...old, level: a.level, p: a.p, evidence: a.evidence, corroboration: a.corroboration, updated: now }, 400 * 86400);
}
// a finished game: analyse it (cached, resumable), record each side's result in their history, open an investigation if it is suspicious
const fairPostOk = (g) => !!(g && g.rated && g.tc && (g.hist || []).length >= 24 && g.reason !== 'fair play forfeit');
async function fairPost(g) {
  if (browserEngine()) {                                                     // no engine here: a player's browser analyses it (engine_job)
    if (fairPostOk(g)) await editList(BJQ.fair, (list) => (list.some((x) => x.id === g.id) ? list : [...list, { id: g.id, at: Date.now() }].slice(-BJQ_MAX)), 14 * 86400).catch((e) => console.error('fair-play queue failed:', e && e.message));
    return;
  }
  try {
    if (process.env.VERCEL && !process.env.FAIR_WORKER) { const bg = fairPing({ post: g.id }); if (bg) await bg; return; }   // the engine only runs in api/fairplay.js
    if (!fairPostOk(g)) return;
    const an = await FairAn.analyse(g.id, g.hist, g.mt || null, { deps: fairDeps() });
    if (!an.done) { await editList('fq', (list) => [...list.filter((x) => x.id !== g.id), { id: g.id, at: Date.now() }].slice(-200), 7 * 86400); return; }
    await editList('fq', (list) => list.filter((x) => x.id !== g.id), 7 * 86400);
    await fairScore(g, an.rows);
  } catch (e) { console.error('fair-play analysis failed:', e && e.message); }
}
// the scoring of a finished game's analysis (no engine): each side's history, and an investigation when it is Suspicious.
// src 'browser': the rows came from players' browsers; they only ever flag for review (see fairWatch).
async function fairScore(g, rows, src) {
  const exempt = (await store.get('fairexempt')) || [];
  for (const color of ['w', 'b']) {
    const name = g.players[color].name;
    if (exempt.includes(name.toLowerCase())) continue;
    const prior = (await FairAn.history(name)).filter((e) => e.id !== g.id);
    const ext = chatList(await store.get('fairext:' + name.toLowerCase())).filter((x) => x.game === g.code).length || 0;
    const a = FairAn.assessSide(rows, color, { rating: g.ratings ? g.ratings[color].before : g.players[color].elo, tc: g.tc, ext, prior });
    if (a.Z === null) continue;
    await FairAn.addHistory(name, { id: g.id, at: g.endedAt || Date.now(), Z: a.Z, p: a.p, n: a.n, level: a.level, ...(src ? { src } : {}) });
    await store.set('fairlast:' + name.toLowerCase(), { id: g.id, at: g.endedAt || Date.now(), ...FairAn.summary(a), ...(src ? { src } : {}) }, 400 * 86400);
    if (a.level >= 3) await fairInvestigate(g.id, name, color, a, g.code, src);
  }
}
// finish the analysis of games that were cut short (called from the lobby's regular case refresh; one at a time)
async function fairSweep() {
  if (browserEngine()) return;
  if (process.env.VERCEL && !process.env.FAIR_WORKER) { const bg = fairPing({ sweep: true }); if (bg) await bg; return; }
  const q = chatList(await store.get('fq'));
  if (!q.length || !(await store.create('fairsweep', { at: Date.now() }, 25))) return;
  const g = await store.get('game:' + q[0].id);
  if (!g) { await editList('fq', (list) => list.filter((x) => x.id !== q[0].id), 7 * 86400); return; }
  await fairPost(g);
}
// Confirmed (level 5): a ban a tribunal or an admin applied and that was not overturned
async function fairConfirm(name, id, on) {
  const k = 'fconf:' + name.toLowerCase();
  await editList(k, (list) => (on ? [{ id, at: Date.now() }, ...list.filter((x) => x.id !== id)] : list.filter((x) => x.id !== id)).slice(0, 50), 800 * 86400);
}
async function fairOpenManual(adminName, t, game, note, reasons) {
  const now = Date.now(), id = 'FLAG0-' + now.toString(36);
  const c = { id, code: '', name: t.name, color: null, conf: null, manual: true, game, evidence: { scan: null, reasons: reasons || ['Flagged by an admin' + (note ? ': ' + note : '')], plies: 0, at: now },
    status: 'poll', createdAt: now, pollEnds: now + Trib.POLL_MS, votes: {}, comments: [], appeal: null, result: null, log: [], v: 0 };
  fairLog(c, adminName, 'flagged', note || 'no note');
  if (!(await store.create(fcaseKey(id), c, 400 * 86400))) fail(409, 'Try again.');
  await editList(FCASES, (list) => [{ id, name: t.name, at: now }, ...list].slice(0, 100), 400 * 86400);
  return id;
}
async function fairForfeit(room, color, j, scan) {
  const gid = gameId(room), name = room.players[color].name;
  const c = { id: gid, code: room.code, name, color, conf: j.confidence, level: j.level || null, p: j.p == null ? null : j.p, evidence: { scan, reasons: j.reasons, plies: (room.hist || []).length, tc: room.tc, at: Date.now() },
    status: 'poll', createdAt: Date.now(), pollEnds: Date.now() + Trib.POLL_MS, votes: {}, comments: [], appeal: null, result: null, log: [], v: 0 };
  fairLog(c, 'system', 'detected', `confidence ${j.confidence}: ${j.reasons.join('; ')}`);
  if (!(await store.create(fcaseKey(gid), c, 400 * 86400))) return;           // already handled
  const { room: cur } = await mutateRoom(room.code, (r) => {
    if (gameId(r) !== gid || outcome(r).over) return { noWrite: true };
    r.forfeit = color; r.fpCase = { id: gid, name, conf: j.confidence }; markEnded(r);
  });
  await fcaseMutate(gid, (x) => { fairLog(x, 'system', 'forfeit', `${name} forfeited the game`); });
  await editList(FCASES, (list) => [{ id: gid, name, at: c.createdAt }, ...list.filter((x) => x.id !== gid)].slice(0, 100), 400 * 86400);
  const phrases = (await store.get('fairphrases')) || [];
  const text = Trib.announceText(phrases.length ? phrases : null, name, c.createdAt);
  const msg = { id: crypto.randomUUID().slice(0, 8), name: 'Fair Play', text, ts: Date.now(), admin: true, sys: true, fp: gid };
  await editChat('chat:lobby', (list) => [...list, msg].slice(-60));
  await RT.publish('lobby', 'chat', msg);
  await fcaseMutate(gid, (x) => { fairLog(x, 'system', 'announced'); });
  RT.publish('room:' + room.code, 's', { v: cur.v });
  await afterEnd(cur);
}
// polls that ran out: apply the community's decision (or move on after an appeal vote)
async function fairClose(c, now) {
  if (c.status === 'poll' && now >= c.pollEnds) {
    const d = Trib.decide(c.votes), until = Trib.untilOf(d.key, now);
    return fcaseMutate(c.id, async (x) => {
      if (x.status !== 'poll') return false;
      x.status = 'decided'; x.result = { key: d.key, counts: d.counts, total: d.total, by: 'community', at: now, until, appealUntil: now + Trib.APPEAL_MS };
      fairLog(x, 'system', 'poll closed', `${d.key} (${d.total} votes)`);
      if (until) { const t = await getUser(x.name); if (t && !t.admin) { t.banUntil = until; await saveUser(t); authCache.delete(t.name.toLowerCase()); await banChanged(t); fairLog(x, 'system', 'applied', d.key); await fairConfirm(x.name, x.id, true); } }
    });
  }
  if (c.status === 'appeal' && now >= c.appeal.ends) {
    const t = Trib.tally(c.appeal.votes, ['uphold', 'overturn']), over = t.total >= Trib.QUORUM && t.counts.overturn > t.counts.uphold;
    return fcaseMutate(c.id, async (x) => {
      if (x.status !== 'appeal') return false;
      x.status = 'closed'; x.appeal.result = { counts: t.counts, total: t.total, overturned: over, at: now };
      fairLog(x, 'system', 'appeal closed', over ? 'overturned' : 'upheld');
      if (over) { const u = await getUser(x.name); if (u && u.banUntil) { delete u.banUntil; await saveUser(u); authCache.delete(u.name.toLowerCase()); await banChanged(u); fairLog(x, 'system', 'ban lifted'); } await fairConfirm(x.name, x.id, false); }
    });
  }
  if (c.status === 'decided' && now >= c.result.appealUntil) return fcaseMutate(c.id, (x) => { if (x.status !== 'decided') return false; x.status = 'closed'; fairLog(x, 'system', 'closed', 'no appeal'); });
  return c;
}
const fairPublic = (c, me) => ({
  id: c.id, code: c.code, name: c.name, conf: c.conf, manual: !!c.manual, game: c.manual ? c.game || null : c.id, status: c.status, createdAt: c.createdAt, pollEnds: c.pollEnds,
  evidence: { reasons: c.evidence.reasons, n: c.evidence.scan && c.evidence.scan.n, match: c.evidence.scan && c.evidence.scan.match, acpl: c.evidence.scan && c.evidence.scan.acpl },
  options: Trib.OPTIONS.map((o) => ({ key: o.key, label: o.label })), poll: Trib.tally(c.votes), mine: (c.votes[me.toLowerCase()] || {}).o || null,
  result: c.result, comments: (c.comments || []).slice(-40),
  appeal: c.appeal ? { text: c.appeal.text, at: c.appeal.at, ends: c.appeal.ends, poll: Trib.tally(c.appeal.votes, ['uphold', 'overturn']), mine: (c.appeal.votes[me.toLowerCase()] || {}).o || null, result: c.appeal.result || null } : null,
  canAppeal: c.name.toLowerCase() === me.toLowerCase() && c.status === 'decided' && !c.appeal,
});

// ---------- The Damage Report: how brutal was this one game? (lib/damage.js scores it, lib/damagetext.js writes the line) ----------
// A finished online game gets a card the moment it is archived: scored from the moves alone and given a template line,
// so something sensible exists straight away. Then the engine looks at every position in slices that fit a serverless
// time limit (progress is saved, so a slow or failed run only delays the final card), the card is re-scored with the
// real evaluation, the commentary is written (AI if it is configured and behaves, the template bank if not) and the
// card is final. Everything is stored per game ("dmg:<id>"), so nothing is analysed or written twice, and a page view
// never touches the engine or the AI. Draws, aborted, abandoned, pass & play and too-short games never get a card.
const DMG = { feed: 'dmgfeed', recent: 'dmgrecent', opt: 'dmgopt', queue: 'dmgq', backfill: 'dmgbackfill', MIN: 21, FEED_MAX: 80 };
const DMG_BUDGET = +process.env.DAMAGE_BUDGET_MS || (process.env.VERCEL || process.env.SERVERLESS ? 5000 : 30000);
const DMG_RETRY = [60e3, 5 * 60e3, 30 * 60e3, 3 * 3600e3];                 // waits after a failed analysis; then the card stays as it is
const dmgKey = (id) => 'dmg:' + id, dmgJobKey = (id) => 'dmgjob:' + id;
const dmgInflight = new Set();                                              // running jobs of this instance (tests wait for them)
const dmgDeps = () => module.exports.damageDeps || {};
const dmgRow = (r) => { const { tl, low2, ...x } = r; return x; };            // the light version for the feed (no graph)
const dmgQualifies = (r) => r.kind === 'comeback' || r.score >= DMG.MIN;
const dmgIdOk = (id) => GAME_ID_RE.test(String(id || ''));

async function dmgFeedPut(rec) {
  await editList(DMG.feed, (list) => {
    const rest = list.filter((x) => x.id !== rec.id);
    return dmgQualifies(rec) ? [dmgRow(rec), ...rest].sort((a, b) => b.at - a.at).slice(0, DMG.FEED_MAX) : (rest.length === list.length ? list : rest);
  }, 30 * 86400);
}
async function dmgQueuePut(id, rt, n) { await editList(DMG.queue, (list) => [...list.filter((x) => x.id !== id), { id, rt, n }].slice(-200), 7 * 86400); }
async function dmgQueueDone(id) { await editList(DMG.queue, (list) => (list.some((x) => x.id === id) ? list.filter((x) => x.id !== id) : list), 7 * 86400); }
async function dmgRecentPut(line) { await editList(DMG.recent, (list) => [{ line: line.line, tpl: line.tpl || null, type: line.type || null }, ...list].slice(0, 30), 30 * 86400); }

// a finished game that was just saved: make its card (once, however many times the game-end is processed)
async function damageEnqueue(g) {
  if ((await featOff()).includes('dmg') || await store.get('dmgoff')) return { skipped: 'off' };
  if (Dmg.eligible(g)) return { skipped: Dmg.eligible(g) };
  const rep = Dmg.replay(g.hist);
  if (!rep) return { skipped: 'unreadable' };
  const f = Dmg.buildFacts(g, rep, null), sc = Dmg.score(f), card = Dmg.cardOf(g, f, sc);
  const recent = chatList(await store.get(DMG.recent));
  const t = DmgText.fromBank(DmgText.ctxOf(card, f, { target: dmgTargetOf(await dmgTargets(), f) }), recent, g.id);
  const rec = { ...card, line: t ? t.line : `${f.winner} beat ${f.loser} in ${f.moves} moves.`, src: 'template', tpl: t ? t.tpl : 'plain', ltype: t ? t.type : 'gen', st: 'q', made: Date.now(), llm: 0 };
  if (!(await store.create(dmgKey(g.id), rec, 90 * 86400))) return { dup: true };   // the same game ended twice: one card
  await dmgQueuePut(g.id, Date.now(), 0);
  await dmgFeedPut(rec);
  return { card: rec };
}

// ---------- win streaks ("strk:<name>") ----------
// Rebuilt from the player's whole game archive, oldest game first (lib/streaks.js), so it counts from their very first completed game,
// never twice, and the same way for old games and new ones. The archive keeps the latest ARCHIVE_MAX games per player: for someone with
// more, the oldest are missing and the stats say so (partial).
const STRK_VER = 3;   // 3: rec, the streak as the Hall of Fame counts it
const strkKey = (name) => 'strk:' + String(name).toLowerCase();
async function streakRebuild(name) {
  const rows = chatList(await store.get('games:' + String(name).toLowerCase()));
  // rec: private-room games left out (the Hall of Fame's rule), with the best in the current records season too
  const rrows = rows.filter((r) => !r.priv), rs = Streaks.build(rrows), sea = await recSeasonStart(), ss = Streaks.build(rrows.filter((r) => (r.at || 0) >= sea));
  const rec = { cur: rs.cur, last: rs.last, best: rs.best, at: rs.bestTs, game: rs.bestAt, sea, sbest: ss.best, sat: ss.bestTs, sgame: ss.bestAt };
  const st = Streaks.build(rows), doc = { rec, ver: STRK_VER, name, cur: st.cur, best: st.best, bestAt: st.bestAt, bestTs: st.bestTs, w: st.w, l: st.l, d: st.d, n: st.n, rate: st.rate, ms: st.ms, last: st.last, lastTs: st.lastTs, partial: rows.length >= ARCHIVE_MAX, at: Date.now() };
  await store.set(strkKey(name), doc);
  return doc;
}
async function streakOf(name) { const d = await store.get(strkKey(name)); return d && d.ver === STRK_VER ? d : streakRebuild(name); }
async function streakAfterGame(g) {
  await huntAfterGame(g).catch((e) => console.error('streak hunt failed:', e && e.message));   // before the rebuild: it reads the streak as it stood
  const docs = await Promise.all(['w', 'b'].map((c) => streakRebuild(g.players[c].name))).catch((e) => console.error('streaks failed:', e && e.message));
  if (docs) await kingAfterGame(g, { w: docs[0], b: docs[1] }).catch((e) => console.error('king failed:', e && e.message));
  if (docs) await showdownAfterGame(g, { w: docs[0], b: docs[1] }).catch((e) => console.error('showdown failed:', e && e.message));
  return docs ? { w: docs[0], b: docs[1] } : null;
}
// ---------- ANONYMOUS MATCHMAKING (lib/matchmaking.js) ----------
// One queue document per server ("mmq"), changed with compare-and-swap, so a player is in it once and is never matched twice.
// The pairing runs on the server whenever someone joins or polls (the searching page polls every 2 seconds, which is also the
// heartbeat). A pairing reserves a room code inside the same write; the room is then created with that fixed code, so a lost
// request is repaired by the next poll (creating a room with a code that exists does nothing). Ratings stay in the queue.
const MMQ = 'mmq';
// Anonymous games are worth ANON_BOOST times the usual rating change, both ways (settleGame), except a game of under
// ANON_MIN_PLIES half-moves or a pair's third anonymous game or later in 7 days. Calls: MM_SKIPS Not nows a week and your
// next rated game has to be anonymous ("duty"; other rated challenges and open games are refused until you play one).
const ANON_BOOST = 1.5, ANON_MIN_PLIES = 20, ANON_PAIR_MAX = 2, MM_SKIPS = 3, WEEK_MS = 7 * 864e5, MM_CALL = 'mmcall';
const mmSkipKey = (n) => 'mmskip:' + n.toLowerCase();
async function mmDuty(u) {
  const since = u.anonLast || 0, skips = chatList(await store.get(mmSkipKey(u.name)).catch(() => null)).filter((x) => Date.now() - x.at < WEEK_MS && x.at > since).length;
  return { skips, of: MM_SKIPS, on: skips >= MM_SKIPS };
}
async function needNoDuty(u) { if ((await mmDuty(u)).on) fail(409, `You said Not now to ${MM_SKIPS} anonymous game calls this week: your next rated game has to be an anonymous one. Play it from Play anonymous.`); }
async function mutateMM(fn) {
  for (let i = 0; i < 10; i++) {
    const raw = await store.get(MMQ), now = Date.now(), q = MM.norm(raw);
    const r = fn(q, now);
    if (r && r.noWrite) return { q, r };
    q.v = (raw ? raw.v || 0 : 0) + 1;
    if (raw ? await store.cas(MMQ, q, raw.v || 0) : await store.create(MMQ, q)) return { q, r };
  }
  fail(503, 'Busy, try again.');
}
// pair whoever can be paired; returns the new pairings (room codes reserved)
function mmPair(q, now) {
  const made = [];
  for (const { a, b, opts } of MM.match(q, now)) {
    const flip = crypto.randomInt(2) === 1, w = flip ? b : a, bl = flip ? a : b, code = newRoomCode();
    // the time control is picked by both now (one possible time control: nothing to pick)
    const m = { code, at: now, w: w.name, b: bl.name, opts, until: now + MM.PICK_MS, pick: { [w.name.toLowerCase()]: null, [bl.name.toLowerCase()]: null }, ...(opts.length === 1 ? { tc: opts[0], how: 'only' } : {}) };
    q.made[a.name.toLowerCase()] = m; q.made[b.name.toLowerCase()] = m;
    made.push(m);
  }
  return made;
}
// the room of a pairing (idempotent: the fixed code makes a second attempt a no-op)
async function mmRoom(m) {
  if (!m || !m.tc) return;                                          // still picking the time control
  if (await store.get(rkey(m.code))) return;
  const [uw, ub] = await Promise.all([getUser(m.w), getUser(m.b)]);
  if (!uw || !ub) return;
  const cat = R.category(cleanTc(m.tc)), now = Date.now();
  const room = await makeRoom({ w: seatInfo(uw, cat), b: seatInfo(ub, cat) }, m.tc, now, null, m.code, { anon: true, mm: true });
  if (room) for (const u of [uw, ub]) await RT.publish(RT.userTopic(u), 'ping', { why: 'mm', code: m.code }).catch(() => {});   // no names: just "your game is ready"
}
async function mmStep(fn) {
  let made = [];
  const { q, r } = await mutateMM((q, now) => {
    const gone = MM.prune(q, now), r = fn(q, now);
    // pick phases that just ended: decided once per pairing (each player's entry is its own copy), then shared by both
    const seen = new Set(), decided = [];
    for (const m of Object.values(q.made)) { if (m.tc || seen.has(m.code)) continue; seen.add(m.code); if (MM.decide(m, now, () => crypto.randomInt(2))) decided.push(m); }
    made = mmPair(q, now).filter((m) => m.tc);
    for (const m of decided) { made.push(m); for (const k of Object.keys(q.made)) if (q.made[k].code === m.code) q.made[k] = m; }
    if (r && r.noWrite && !gone.length && !decided.length && !made.length) return r;
    return r && r.noWrite ? undefined : r;
  });
  for (const m of made) await mmRoom(m).catch((e) => console.error('matchmaking room failed:', e && e.message));
  return { q, r };
}

// ---------- SERVER RECORDS (lib/records.js) ----------
// One document ("records"), changed with compare-and-swap, so two records broken at the same moment cannot overwrite each
// other: each attempt re-reads, re-applies and only the better value stands. Each game is offered once per category (the
// "seen" list), and each announcement has a create-once key, so nothing is announced twice. Values come only from server
// data. Games from private rooms and pass-and-play results are left out.
const REC_KEY = 'records', REC_FEED = 12;
const recOk = (g) => g && g.id && !g.lounge && !g.local && g.players && g.players.w && g.players.b && g.players.w.name !== g.players.b.name;
async function mutateRecords(fn) {
  for (let i = 0; i < 10; i++) {
    const raw = await store.get(REC_KEY), now = Date.now(), d = Rec.norm(raw, now), rolled = Rec.roll(d, now);
    const r = fn(d, now);
    if (r === false && !rolled && raw) return { doc: d, changed: false };
    d.v = (raw ? raw.v || 0 : 0) + 1;
    if (raw ? await store.cas(REC_KEY, d, raw.v || 0) : await store.create(REC_KEY, d)) return { doc: d, changed: true };
  }
  fail(503, 'Busy, try again.');
}
async function recDoc() { const raw = await store.get(REC_KEY), now = Date.now(), d = Rec.norm(raw, now); if (!raw || now >= d.season.end) return (await mutateRecords(() => true)).doc; return d; }
async function recSeasonStart() { const raw = await store.get(REC_KEY), now = Date.now(), d = Rec.norm(raw, now); Rec.roll(d, now); return d.season.start; }
// the win-streak record checked against every player's rebuilt streak (at most every 15 minutes): a value that was missed,
// counted a private-room game, or came from old saved data is put right quietly. Streaks of old versions are rebuilt a few at a time.
async function recordsStreakFix(force) {
  if (!force && !(await store.create('recstrkfix', { at: Date.now() }, 900))) return false;
  const names = Object.keys((await lbGet()) || {}), banned = await bannedOf(names), sea = await recSeasonStart();
  let docs = await store.getMany(names.map(strkKey)), redo = 0;
  for (let i = 0; i < names.length; i++) {
    const x = docs[i];
    if (x && x.ver === STRK_VER && x.rec && x.rec.sea === sea) continue;
    if (redo++ >= 25) { docs[i] = null; continue; }                  // the rest on a later check
    docs[i] = await streakRebuild(names[i]).catch(() => null);
  }
  const top = (pick) => {
    let best = null;
    names.forEach((n, i) => {
      const x = docs[i]; if (!x || !x.rec || banned.has(n.toLowerCase())) return;
      const v = pick(x.rec); if (!v || !v.val) return;
      if (!best || v.val > best.val || (v.val === best.val && (v.at || 0) < (best.at || 0))) best = { name: x.name || n, ...v };   // a tie: whoever got there first
    });
    return best;
  };
  const all = top((r) => ({ val: r.best, at: r.at, game: r.game })), seaTop = top((r) => (r.sea === sea ? { val: r.sbest, at: r.sat, game: r.sgame } : null));
  const partial = redo > 25;
  let changed = false;
  await mutateRecords((d, now) => {
    changed = false;
    if (!partial || (all && (!d.all.streak || all.val > d.all.streak.val))) changed = Rec.fixTop(d, 'all', 'streak', all, now) || changed;
    if (!partial || (seaTop && (!d.sea.streak || seaTop.val > d.sea.streak.val))) changed = Rec.fixTop(d, 'sea', 'streak', seaTop, now) || changed;
    return changed;
  });
  return changed;
}
// the first time: today's best ratings and win streaks become the starting records, quietly (no announcement)
async function recordsSeed() {
  if (!(await store.create('recseed:1', { at: Date.now() }))) return;
  try {
    const names = Object.keys((await lbGet()) || {}).slice(0, 400), users = await Promise.all(names.map((n) => getUser(n))), strk = await store.getMany(names.map(strkKey));
    const cands = [];
    users.forEach((u, i) => {
      if (!u || u.banned) return;
      for (const [cat, rec] of Object.entries(u.ratings || {})) if (rec && !R.provisional(rec)) cands.push({ cat: 'rating', name: u.name, val: Math.max(Math.round(rec.peak || 0), R.show(rec).r), cat2: cat, key: 'seed-' + cat });
      const s = strk[i]; if (s && s.best >= 3) cands.push({ cat: 'streak', name: u.name, val: s.best, key: 'seed', at: s.bestTs || undefined });
    });
    await mutateRecords((d, now) => { let n = 0; for (const c of cands) { const ev = Rec.offer(d, { ...c, at: c.at || now }, now); n += ev.length; } d.sea = {}; d.hist.sea = {}; return n > 0; });
  } catch (e) { console.error('records seed failed:', e && e.message); await store.del('recseed:1').catch(() => {}); }
}
// the game records (longest, most competitive, marathon, closest call, checks) were added later: fill them in once from
// the saved games, newest first, quietly (no announcements), in the background. Season records only from this season's games.
async function recordsGameSeed() {
  if (!(await store.create('recseed:games1', { at: Date.now() }))) return;
  try {
    const names = Object.keys((await lbGet()) || {}).slice(0, 2000), ids = new Map();
    for (let i = 0; i < names.length; i += 100) {
      const raws = await store.getMany(names.slice(i, i + 100).map((n) => 'games:' + n.toLowerCase()));
      for (const raw of raws) for (const x of chatList(raw)) if (x.id && !x.priv && !ids.has(x.id)) ids.set(x.id, x.at || 0);
    }
    const list = [...ids.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2000).map((x) => x[0]), cands = [];   // newest 2000; offered oldest first below
    for (let i = 0; i < list.length; i += 100) {
      const games = await store.getMany(list.slice(i, i + 100).map((id) => 'game:' + id));
      for (const g of games) {
        if (!recOk(g) || !['w', 'b', 'draw'].includes(g.result) || (g.hist || []).length < 2) continue;
        for (const c of Rec.gameCands(g)) cands.push({ ...c, game: g.id, at: g.endedAt || g.saved });
      }
    }
    await mutateRecords((d, now) => {
      let n = 0;
      cands.sort((a, b) => a.at - b.at);                                    // in the order they were played, so each record's previous holder is right
      const old = cands.filter((c) => c.at < d.season.start), cur = cands.filter((c) => c.at >= d.season.start);
      const sea = d.sea, hsea = d.hist.sea;                                  // games from before this season: all-time records only
      d.sea = {}; d.hist.sea = {};
      for (const c of old) n += Rec.offer(d, c, now).length;
      d.sea = sea; d.hist.sea = hsea;
      for (const c of cur) n += Rec.offer(d, c, now).length;
      return n > 0;
    });
  } catch (e) { console.error('game records seed failed:', e && e.message); await store.del('recseed:games1').catch(() => {}); }
}
async function recordsOffer(cands) {
  if (!cands.length) return [];
  await recordsSeed();
  let events = [];
  await mutateRecords((d, now) => {
    events = [];
    for (const c of cands) for (const e of Rec.offer(d, c, now)) events.push({ cat: c.cat, ...e });
    if (!events.length) return false;
    const best = new Map(); for (const e of events) if (!best.has(e.cat) || e.scope === 'all') best.set(e.cat, e);
    d.feed = [...[...best.values()].map((e) => ({ cat: e.cat, scope: e.scope, ...e.entry })), ...(d.feed || [])].slice(0, REC_FEED);
    return true;
  });
  const best = new Map(); for (const e of events) if (!best.has(e.cat) || e.scope === 'all') best.set(e.cat, e);   // one announcement per category: all-time beats season
  const sent = [];
  for (const e of best.values()) {
    const x = e.entry, key = `recann:${e.cat}:${x.name.toLowerCase()}:${x.val}:${x.game || ''}`;
    if (!(await store.create(key, { at: Date.now() }, 30 * 86400))) continue;                    // already announced (a retry, or another server)
    const c = Rec.copy(e.cat, x, e.scope), ev = { cat: e.cat, scope: e.scope, fx: Rec.CATS[e.cat].fx, ...c, name: x.name, vs: x.vs || null, val: x.val, prev: x.prev, at: x.at, game: x.game, cat2: x.cat2 || null };
    await RT.publish('lobby', 'record', ev).catch(() => {});
    sent.push(ev);
  }
  return sent;
}
async function recordsAfterGame(g, strk) {
  if (!recOk(g) || !['w', 'b', 'draw'].includes(g.result) || (g.hist || []).length < 2) return [];
  return recordsOffer(Rec.fromGame(g, strk));
}
// brilliant moves, blunders and accuracy come from Stockfish in players' browsers: a reading that would set a record is
// only taken once a second browser (not one that did the first reading) has checked the whole game again; the lower of
// the two readings counts. A server with its own engine (STATS_SERVER=1) is trusted at once.
async function recordsFromStats(g, rep, ev, by, recheck) {
  if (!recOk(g)) return [];
  const cands = Rec.fromStats(g, Dmg.moveStats(rep, ev)), ck = 'rcheck:' + g.id;
  if (statsServerOn() && !recheck) return recordsOffer(cands);
  if (recheck) {
    if (recheck.done || (by.length && by.some((x) => (recheck.by || []).includes(x)))) return [];
    await store.set(ck, { ...recheck, done: true }, 30 * 86400);
    await store.del('mrecheck:' + g.id).catch(() => {});
    return recordsOffer(Rec.agree(recheck.cands, cands));
  }
  if (!cands.length || !Rec.wouldBreak(await recDoc(), cands)) return [];
  if (!(await store.create(ck, { cands, by, at: Date.now() }, 30 * 86400))) return [];
  await store.set('mrecheck:' + g.id, { exclude: by }, 30 * 86400);
  await statsEnqueue([g.id]);                                            // from the start, by someone else
  return [];
}

// ---------- STREAK SHOWDOWN (lib/showdown.js) ----------
// One small record per server ('shd'), changed with compare-and-swap so simultaneous games can't lose an update; each game is
// applied once (seen list). Starts and results go to everyone on the lobby channel; the two players also get a ping.
const SD_KEY = 'shd';
async function showdownAfterGame(g, docs) {
  if (!g || !g.id || !['w', 'b', 'draw'].includes(g.result) || docs.w.last !== g.id) return [];
  const game = { id: g.id, code: g.lounge ? null : g.code, w: g.players.w.name, b: g.players.b.name, result: g.result, private: !!g.lounge || !!g.local };
  let events = [];
  for (let i = 0; i < 8; i++) {
    const raw = await store.get(SD_KEY), cur = raw || { v: 0, hot: {}, list: [], seen: [] };
    if ((cur.seen || []).includes(g.id)) return [];
    const r = SD.apply(cur, game, docs, Date.now(), King.MIN);
    const next = { v: (cur.v || 0) + 1, hot: r.state.hot, list: r.state.list, seen: [g.id, ...(cur.seen || [])].slice(0, 200) };
    if (raw ? await store.cas(SD_KEY, next, cur.v || 0) : await store.create(SD_KEY, next)) { events = r.events; break; }
  }
  for (const ev of events) {
    const c = SD.copy(ev), payload = { type: ev.type, sd: ev.sd, head: c.head, text: c.text };
    if (ev.type === 'invite') {                                            // an invitation: the two players are asked, and everyone hears of it
      await sdPing([ev.sd.a, ev.sd.b], payload);
      const p = SD.copy({ ...ev, public: true });
      await RT.publish('lobby', 'showdown', { type: 'invite', sd: ev.sd, head: p.head, text: p.text }).catch(() => {});
    } else await RT.publish('lobby', 'showdown', payload).catch(() => {});
  }
  return events;
}
async function sdPing(names, payload) { for (const n of names) { const t = await getUser(n); if (t) await RT.publish(RT.userTopic(t), 'ping', { why: 'showdown', ...payload }).catch(() => {}); } }
async function sdEdit(fn) {
  for (let i = 0; i < 8; i++) {
    const raw = await store.get(SD_KEY), cur = raw || { v: 0, hot: {}, list: [], seen: [] }, r = fn(cur);
    if (!r || r.error) return r;
    const next = { ...cur, v: (cur.v || 0) + 1, hot: r.state.hot, list: r.state.list };
    if (raw ? await store.cas(SD_KEY, next, cur.v || 0) : await store.create(SD_KEY, next)) return r;
  }
  fail(409, 'Busy, try again.');
}
// Both said yes: the game is made at once (5 minutes, rated), both players are sent into it, and everyone can watch.
async function showdownGo(sd) {
  const [ua, ub] = await Promise.all([getUser(sd.a), getUser(sd.b)]);
  if (!ua || !ub) return null;
  const tc = { base: 300, inc: 0 }, cat = R.category(tc), aw = crypto.randomInt(2) === 0;
  const room = await makeRoom(aw ? { w: seatInfo(ua, cat), b: seatInfo(ub, cat) } : { w: seatInfo(ub, cat), b: seatInfo(ua, cat) }, tc, Date.now(), null, null, { showdown: sd.id });
  await sdEdit((cur) => ({ state: { hot: cur.hot, list: cur.list.map((x) => (x.id === sd.id ? { ...x, code: room.code } : x)) } }));
  const c = SD.copy({ type: 'start', sd }), payload = { type: 'start', sd: { ...sd, code: room.code }, head: c.head, text: c.text };
  await RT.publish('lobby', 'showdown', payload).catch(() => {});
  await sdPing([sd.a, sd.b], { ...payload, type: 'go', code: room.code });
  return room.code;
}
async function showdownState(me) {
  const now = Date.now(), d = SD.expire((await store.get(SD_KEY)) || { list: [] }, now), lme = String(me || '').toLowerCase();
  return {
    on: d.list.filter((x) => x.status === 'on').slice(0, 10).map((x) => ({ ...x, ...SD.copy({ type: 'start', sd: x }) })),
    mine: d.list.filter((x) => x.status === 'invite' && [x.a, x.b].some((n) => n.toLowerCase() === lme)).map((x) => ({ ...x, ...SD.copy({ type: 'invite', sd: x }), accepted: (x.acc || []).some((n) => n.toLowerCase() === lme) })),
    called: d.list.filter((x) => x.status === 'invite' && ![x.a, x.b].some((n) => n.toLowerCase() === lme)).slice(0, 10).map((x) => ({ ...x, ...SD.copy({ type: 'invite', sd: x, public: true }) })),   // everyone else's open challenges
    done: d.list.filter((x) => x.status === 'won' || x.status === 'draw').slice(0, 6).map((x) => ({ ...x, ...SD.copy({ type: 'end', sd: x }) })),
  };
}

// ---------- STREAK HUNT (lib/streakhunt.js) ----------
// A break is found from the loser's archive (the canonical result, already stored), recorded once per game ("sbrk:<game id>",
// created atomically, so a duplicate result event or a backfill can never announce it twice), added to the recent-breaks feed
// and the breaker's own list, and pushed to everyone on the site over the lobby channel.
const SBRK_FEED = 'sbrks', SBRK_MAX = 30, SBK_MAX = 500, SBRK_TTL = 400 * 86400;
const sbkKey = (n) => 'sbk:' + String(n).toLowerCase(), slineKey = (n) => 'sline:' + String(n).toLowerCase();
const byAtDesc = (a, b) => (b.at || 0) - (a.at || 0);
function huntEvent(b, victim, extra = {}) {
  const ev = { id: b.id, code: b.code || null, victim, breaker: b.breaker, len: b.len, since: b.since, at: b.at || Date.now(), line: !!extra.line, ...(extra.hist ? { hist: 1 } : {}) };
  return { ...ev, ...SH.announce(ev) };
}
async function huntRecord(ev, { push } = {}) {
  if (!(await store.create('sbrk:' + ev.id, ev, SBRK_TTL))) return false;            // this game's break is already on record
  const slim = { id: ev.id, victim: ev.victim, len: ev.len, at: ev.at };
  await Promise.all([
    editList(SBRK_FEED, (list) => (list.some((x) => x.id === ev.id) ? list : [ev, ...list].sort(byAtDesc).slice(0, SBRK_MAX))),
    editList(sbkKey(ev.breaker), (list) => (list.some((x) => x.id === ev.id) ? list : [slim, ...list].sort(byAtDesc).slice(0, SBK_MAX))),
  ]);
  if (push) await RT.publish('lobby', 'sbreak', ev).catch(() => {});
  return true;
}
async function huntAfterGame(g) {
  if (!g || (g.result !== 'w' && g.result !== 'b') || g.lounge) return null;            // draws end streaks too, but nobody broke them
  const loser = g.players[other(g.result)].name;
  const rows = chatList(await store.get('games:' + loser.toLowerCase()));
  const found = SH.breakOf(rows, g.id);
  if (!SH.qualifies(found, loser)) return null;
  const pre = Streaks.build(rows, g.id), line = await store.get(slineKey(loser));
  const ev = huntEvent({ ...found, id: g.id, code: g.code, at: g.endedAt || found.at }, loser, { line: !!(line && line.nw === pre.l + pre.d) });
  if (line) await store.del(slineKey(loser));                                           // the streak it was on is over
  return (await huntRecord(ev, { push: true })) ? ev : null;
}
// Historical breaks, once per server: read from every player's archive, recorded without announcing (they are history).
const huntBuilding = new Map();
async function huntBackfill() {
  if (await store.get('sbrkbuilt')) return;
  const lb = (await lbGet()) || {}, names = Object.keys(lb).slice(0, 2000), evs = [];
  for (let i = 0; i < names.length; i += 100) {
    const raws = await store.getMany(names.slice(i, i + 100).map((n) => 'games:' + n.toLowerCase()));
    raws.forEach((raw, k) => { for (const b of SH.breaksIn(chatList(raw))) if (SH.qualifies(b, names[i + k])) evs.push(huntEvent(b, names[i + k], { hist: true })); });
  }
  for (let i = 0; i < evs.length; i += 20) await Promise.all(evs.slice(i, i + 20).map((ev) => huntRecord(ev)));
  await store.set('sbrkbuilt', { at: Date.now(), n: evs.length });
}
// ---------- REELS + LIVE TUNE-IN (lib/reels.js, public/excite.js) ----------
// All engine work happens in players' browsers (public/sfengine.js in Web Workers). The server only hands out small jobs,
// checks what comes back (leases, bounds, plausibility, a second browser's agreement), recomputes every score itself with
// the shared code, stores verified moments and pushes events on the existing lobby channel. Private-room and local games
// never enter either feature.
const HL_IDX = 'hlidx', HL_IDX_MAX = 5000, HL_PEND = 'hlpend', RQ = 'rqueue';
const uciList = (s) => String(s || '').split(' ').filter(Boolean);
const compactHist = (hist) => hist.map((h) => ({ from: h.from, to: h.to, ...(h.promo ? { promo: h.promo } : {}) }));
const hlIdxRow = (h) => ({ id: h.id, g: h.g, k: h.k, sc: h.sc, at: h.at, t: h.t });
async function reelAdd(h, by) {
  const doc = { ...h, t: Date.now(), by: by || [] };
  if (!(await store.create('hl:' + h.id, doc))) return false;                      // this moment of this game is already stored
  if (h.ver === 'pending') await editList(HL_PEND, (list) => (list.some((x) => x.id === h.id) ? list : [...list, { id: h.id, g: h.g, at: doc.t }].slice(-2000)));
  else await editList(HL_IDX, (list) => (list.some((x) => x.id === h.id) ? list : [hlIdxRow(doc), ...list].slice(0, HL_IDX_MAX)));
  return true;
}
// a finished game's record-based moments (at archive time and in the backfill)
async function reelsFromRecord(g) {
  if (!Reels.publicGame(g)) return 0;
  const br = await store.get('sbrk:' + g.id);
  let n = 0; for (const h of Reels.fromRecord(g, { streak: br || null })) if (await reelAdd(h)) n++;
  return n;
}
// a finished game's engine moments, once its evaluations are complete; the evaluations are kept for replays and the bar
async function reelsFromEval(g, ev, by) {
  if (!g || g.lounge || g.local || !Array.isArray(ev) || ev.length !== (g.hist || []).length + 1) return 0;
  if ((by || []).includes('server')) ev = Reels.mateToPlies(ev);                 // the server's Stockfish path counts mates in moves
  await store.set('gev:' + g.id, { ev: ev.map((x) => Math.round(x)), by: [...new Set(by || [])].slice(0, 20), plies: 1 });
  let n = 0; for (const h of Reels.fromEngine(g, ev)) if (await reelAdd(h, by)) n++;
  return n;
}
// the historical backfill: every archived public game, once. Record moments at once; engine moments through browser jobs.
async function reelsBackfill() {
  if (!(await store.create('rqbuilt', { at: Date.now() }))) return;
  try {
    const lb = (await lbGet()) || {}, names = Object.keys(lb).slice(0, 2000), seen = new Set(), ids = [];
    for (let i = 0; i < names.length; i += 100) {
      const raws = await store.getMany(names.slice(i, i + 100).map((n) => 'games:' + n.toLowerCase()));
      for (const raw of raws) for (const x of chatList(raw)) if (x.id && !x.priv && (x.moves || 0) >= 10 && !seen.has(x.id)) { seen.add(x.id); ids.push({ id: x.id, at: x.at || 0 }); }
    }
    ids.sort((a, b) => b.at - a.at);
    const todo = [];
    for (let i = 0; i < ids.length; i += 50) {
      const part = ids.slice(i, i + 50), [games, evs] = await Promise.all([store.getMany(part.map((x) => 'game:' + x.id)), store.getMany(part.map((x) => 'gev:' + x.id))]);
      for (let k = 0; k < part.length; k++) {
        const g = games[k]; if (!Reels.publicGame(g)) continue;
        await reelsFromRecord(g).catch(() => {});
        if (!evs[k]) todo.push(g.id);
      }
    }
    await store.set(RQ, { ids: todo, total: todo.length, done: 0, failed: 0, at: Date.now() });
  } catch (e) { console.error('reels backfill failed:', e && e.message); await store.del('rqbuilt').catch(() => {}); }
}
async function rqEdit(fn) {
  for (let i = 0; i < 6; i++) { const q = await store.get(RQ); if (!q) return null; const next = fn({ ...q, ids: q.ids.slice() }); if (!next) return q; next.v = (q.v || 0) + 1; if (q.v == null ? (await store.set(RQ, next), true) : await store.cas(RQ, next, q.v)) return next; }
  return null;
}
const RJOB_PLIES = 16, RLEASE_MS = 90e3;
// One small job for an idle browser: confirm a pending highlight (never one from your own game or that you computed), or
// evaluate the next slice of an old game.
async function reelJobFor(me) {
  const lname = me.toLowerCase(), pend = chatList(await store.get(HL_PEND)).slice(0, 30);
  for (const p of pend) {
    const [h, lease] = await Promise.all([store.get('hl:' + p.id), store.get('hlvl:' + p.id)]);
    if (!h || h.ver !== 'pending') { await editList(HL_PEND, (l) => l.filter((x) => x.id !== p.id)); continue; }
    if ([h.w.name, h.b.name].some((n) => n.toLowerCase() === lname) || (h.by || []).some((n) => String(n).toLowerCase() === lname)) continue;
    if (lease && lease.by !== me && Date.now() - lease.at < 60e3) continue;
    const g = await store.get('game:' + h.g); if (!g) { await editList(HL_PEND, (l) => l.filter((x) => x.id !== p.id)); continue; }
    await store.set('hlvl:' + p.id, { by: me, at: Date.now() }, 120);
    return { kind: 'verify', id: h.id, hist: compactHist(g.hist), need: h.check, ms: 900 };
  }
  const q = await store.get(RQ);
  for (const id of ((q && q.ids) || []).slice(0, 20)) {
    const [g, done, lease] = await Promise.all([store.get('game:' + id), store.get('gev:' + id), store.get('rlease:' + id)]);
    if (!Reels.publicGame(g) || done) { await rqEdit((x) => { x.ids = x.ids.filter((y) => y !== id); x.done += done ? 1 : 0; return x; }); continue; }
    if (g.players.w.name === me || g.players.b.name === me) continue;
    if (lease && lease.by !== me && Date.now() - lease.at < RLEASE_MS) continue;
    const part = (await store.get('rev:' + id)) || { ev: [], by: [] }, need = [];
    for (let i = 0; i <= g.hist.length && need.length < RJOB_PLIES; i++) if (part.ev[i] == null) need.push(i);
    await store.set('rlease:' + id, { by: me, at: Date.now() }, 120);
    return { kind: 'eval', id, hist: compactHist(g.hist), need, ms: 220 };
  }
  return null;
}
// what the browser found: res = [{ i, s }] with s from the side to move's point of view (as sfengine.js answers)
async function reelSubmit(me, body) {
  const res = (Array.isArray(body.res) ? body.res : []).slice(0, 40).filter((x) => x && Number.isInteger(x.i) && Number.isFinite(+x.s) && Math.abs(+x.s) <= 100000);
  const white = (x) => Math.round((x.i % 2 ? -1 : 1) * +x.s);
  if (body.kind === 'verify') {
    const id = String(body.id || ''), [h, lease] = await Promise.all([store.get('hl:' + id), store.get('hlvl:' + id)]);
    if (!h || h.ver !== 'pending' || !lease || lease.by !== me) fail(409, 'That check is not yours any more.');
    const ev = Reels.evFrom(await store.get('gev:' + h.g)) || [], got = {};
    for (const x of res) if (h.check.includes(x.i)) got[x.i] = white(x);
    if (Object.keys(got).length < h.check.length) fail(400, 'Every position must be checked.');
    const ok = Reels.verifyCheck(h, ev, got);
    const next = { ...h, ver: ok ? 'verified' : 'rejected', verBy: me, verAt: Date.now() };
    await store.set('hl:' + id, next);
    await editList(HL_PEND, (l) => l.filter((x) => x.id !== id));
    if (ok) await editList(HL_IDX, (list) => (list.some((x) => x.id === id) ? list : [hlIdxRow(next), ...list].slice(0, HL_IDX_MAX)));
    await store.del('hlvl:' + id).catch(() => {});
    return { verified: ok };
  }
  const id = String(body.id || ''), [g, lease] = await Promise.all([store.get('game:' + id), store.get('rlease:' + id)]);
  if (!Reels.publicGame(g) || !lease || lease.by !== me) fail(409, 'That game is not yours to analyse any more.');
  const part = (await store.get('rev:' + id)) || { ev: [], by: [] }, ev = part.ev.slice();
  let n = 0;
  for (const x of res) if (x.i <= g.hist.length && ev[x.i] == null) { ev[x.i] = white(x); n++; }
  if (!n) fail(400, 'Nothing to record.');
  const by = [...new Set([...(part.by || []), me])];
  const complete = ev.length === g.hist.length + 1 && ev.every((x) => x != null);
  if (complete) {
    await reelsFromEval(g, ev, by);
    await store.del('rev:' + id).catch(() => {});
    await rqEdit((x) => { x.ids = x.ids.filter((y) => y !== id); x.done++; return x; });
  } else await store.set('rev:' + id, { ev, by }, 14 * 86400);
  await store.del('rlease:' + id).catch(() => {});
  return { done: complete };
}

// ----- LIVE TUNE-IN -----
const LIVE_STALE = 45e3, LOBS_MS = 30e3;
const livePublic = (room) => !!(room && room.players && room.players.w && room.players.b && !room.lounge && !room.local && !room.anon && !room.guest && !outcome(room).over);   // never announces who plays an anonymous game
function liveView(room) {                                                     // what a spectator may see (respects SPEC_DELAY)
  const dv = SPEC_DELAY > 0 && (room.hist || []).length > SPEC_DELAY ? delayedView(room) : null;
  return { hist: dv ? dv.hist : room.hist || [], board: dv ? dv.state.board : room.state.board };
}
const boardStr = (b) => b.map((p) => p || '--').join('');
function clocksOf(room, now) {
  if (!room.clock) return null;
  const run = room.hist && room.hist.length >= 2 && !outcome(room).over ? room.state.turn : null;
  const left = (c) => Math.max(0, room.clock[c] - (run === c ? now - room.clock.ts : 0));
  return { w: left('w'), b: left('b') };
}
async function levEdit(code, fn) {
  for (let i = 0; i < 6; i++) {
    const cur = (await store.get('lev:' + code)) || null, next = fn(cur ? JSON.parse(JSON.stringify(cur)) : { code, ev: {}, by: {}, vf: {}, conf: {}, pend: [], st: null, v: 0 });
    if (!next) return cur;
    next.v = (cur ? cur.v || 0 : 0) + 1;
    if (cur ? await store.cas('lev:' + code, next, cur.v || 0, 3 * 3600) : await store.create('lev:' + code, next, 3 * 3600)) return next;
  }
  fail(409, 'Busy, try again.');
}
// the task for an observing browser: its leased game (newest positions first), a position another browser asked to have
// confirmed, or a fresh lease on a public live game nobody is analysing
// have: the moves the browser already holds of the game it observed last ({ g: game id, n, lm: its last move}); then only
// the moves after them are sent (from = n), as with game sync deltas
async function liveTask(me, have) {
  if (await store.get('lban:' + me.toLowerCase())) return null;
  const now = Date.now(), live = ((await store.get('live')) || []).filter((g) => now - g.ts < LIVE_TTL && g.w.name !== me && g.b.name !== me);
  if (!live.length) return null;
  const leases = await store.getMany(live.map((g) => 'lobs:' + g.code)), levs = await store.getMany(live.map((g) => 'lev:' + g.code));
  const pick = async (g, role, lev) => {
    let room; try { room = await loadRoom(g.code); } catch (e) { return null; }
    if (!livePublic(room)) return null;
    const v = liveView(room), n = v.hist.length, ev = (lev && lev.ev) || {};
    const need = role === 'verify' ? lev.pend.filter((i) => i <= n && lev.by[i] !== me).slice(0, 3) : [n, n - 1, n - 2, n - 3].filter((i) => i >= 0 && ev[i] == null).slice(0, 3);
    if (!need.length) return role === 'obs' ? { code: g.code, role, need: [], ms: 0 } : null;   // keeps the lease; nothing to send (the client only reads hist when need has work)
    const gid = gameId(room), k = have && have.g === gid && Number.isInteger(have.n) && have.n >= 1 && have.n <= n ? have.n : 0, lh = k && v.hist[k - 1];
    const from = lh && have.lm === `${lh.from},${lh.to},${lh.promo || ''}` ? k : 0;
    return { code: g.code, g: gid, role, hist: compactHist(from ? v.hist.slice(from) : v.hist), ...(from ? { from } : {}), need, ms: role === 'verify' ? 700 : 350 };
  };
  const mine = live.findIndex((g, i) => leases[i] && leases[i].by === me && now - leases[i].at < LOBS_MS);
  if (mine >= 0) { await store.set('lobs:' + live[mine].code, { by: me, at: now }, 60); const t = await pick(live[mine], 'obs', levs[mine]); if (t) return t; }
  for (let i = 0; i < live.length; i++) if (levs[i] && levs[i].pend && levs[i].pend.some((p) => levs[i].by[p] !== me) && !(leases[i] && leases[i].by === me)) { const t = await pick(live[i], 'verify', levs[i]); if (t) return t; }
  const free = live.map((g, i) => ({ g, i })).filter(({ i }) => !(leases[i] && now - leases[i].at < LOBS_MS)).sort((a, b) => (b.g.moves || 0) - (a.g.moves || 0));
  for (const { g, i } of free) {
    if (leases[i]) await store.del('lobs:' + g.code).catch(() => {});                // a stale observer: take over
    if (!(await store.create('lobs:' + g.code, { by: me, at: now }, 60))) continue;
    const t = await pick(g, 'obs', levs[i]); if (t) return t;
  }
  return null;
}
const TUNE_COPY = {
  sac: (e, r) => ({ head: 'THINGS JUST GOT INTERESTING.', text: `${r.players[e.side].name} just sacrificed a ${String(e.name || 'piece').toLowerCase()}.`, cat: 'brilliant' }),
  comeback: (e, r) => ({ head: 'COMEBACK ALERT.', text: `${r.players[e.side].name} was lost. Now they're level or better.`, cat: 'comeback' }),
  blunder: (e, r) => ({ head: 'THE POSITION HAS COMPLETELY TURNED.', text: `A big mistake by ${r.players[e.side].name} just swung the game.`, cat: 'comeback' }),
  mate: (e, r) => ({ head: 'MATE IS ON THE BOARD.', text: `${r.players[e.side].name} has a forced mate on the board.`, cat: 'tactics' }),
  scramble: (e) => ({ head: 'TIME SCRAMBLE.', text: `Two players. ${e.secs} seconds. One winner.`, cat: 'scramble' }),
  streak: (e, r) => ({ head: `A ${e.len}-GAME WIN STREAK IS UNDER THREAT.`, text: `${r.players[e.side].name} is in trouble.`, cat: 'streak' }),
};
async function tuneFire(room, type, payload) {
  if (!(await store.create(`tune:${room.code}:${type}`, { at: Date.now() }, 180))) return false;        // once per game and kind in 3 minutes
  if (type !== 'motm' && type !== 'start' && !(await store.create('tunecd:' + room.code, { at: Date.now() }, 20))) return false;   // and never two alerts for one game within 20 s
  const ev = { code: room.code, type, at: Date.now(), w: { name: room.players.w.name, elo: room.players.w.elo }, b: { name: room.players.b.name, elo: room.players.b.elo }, ...payload };
  await RT.publish('lobby', 'tune', ev).catch(() => {});
  return true;
}
const CONFIRM = new Set(['sac', 'comeback', 'blunder', 'mate', 'streak']);   // engine-based: a second browser must agree first
async function liveScore(room, lev, now) {
  const v = liveView(room), n = v.hist.length, evArr = Array.from({ length: n + 1 }, (_, i) => (lev.ev[i] != null ? lev.ev[i] : null));
  const [pres, sw, sb] = await Promise.all([store.get('pres:' + room.code), store.get(strkKey(room.players.w.name)), store.get(strkKey(room.players.b.name))]);
  const viewers = Object.values((pres && pres.spec) || {}).filter((t) => now - t < 10000).length;
  const a = Excite.analyse(v.hist, evArr, { clocks: SPEC_DELAY ? null : clocksOf(room, now), tc: room.tc, ratings: { w: room.players.w.elo, b: room.players.b.elo }, viewers, streaks: { w: sw ? sw.cur : 0, b: sb ? sb.cur : 0 } });
  return { a, viewers, n, board: boardStr(v.board) };
}
async function liveEval(me, body) {
  if (!(await store.create('lrate:' + me.toLowerCase(), 1, 1))) fail(429, 'Slow down.');
  const code = String(body.code || '').toUpperCase(), role = body.role === 'verify' ? 'verify' : 'obs', now = Date.now();
  let room; try { room = await loadRoom(code); } catch (e) { fail(404, 'No such game.'); }
  if (!livePublic(room)) fail(409, 'That game is not live and public.');
  if (room.players.w.name === me || room.players.b.name === me) fail(403, 'Not your own game.');
  if (role === 'obs') { const lease = await store.get('lobs:' + code); if (!lease || lease.by !== me) fail(409, 'Someone else is analysing that game.'); }
  const v = liveView(room), rep = Excite.replay(v.hist); if (!rep) fail(409, 'Unreadable game.');
  const res = (Array.isArray(body.res) ? body.res : []).slice(0, 6).filter((x) => x && Number.isInteger(x.i) && x.i >= 0 && x.i <= v.hist.length && Number.isFinite(+x.s) && Math.abs(+x.s) <= 100000);
  let strikes = 0;
  const lev = await levEdit(code, (d) => {
    if (d.gid && d.gid !== gameId(room)) d = { code, ev: {}, by: {}, vf: {}, conf: {}, pend: [], st: null, v: d.v };   // a new game in the same room
    d.gid = gameId(room);
    for (const x of res) {
      const cp = Math.round((x.i % 2 ? -1 : 1) * +x.s), m = rep.mat[x.i];
      if (!Excite.isMate(cp) && Math.abs(cp - 100 * (m.w - m.b)) > 3000) { strikes++; continue; }      // not something an engine says about this position
      if (role === 'obs') { if (d.ev[x.i] == null) { d.ev[x.i] = cp; d.by[x.i] = me; } }
      else if (d.pend.includes(x.i) && d.by[x.i] !== me) {
        d.vf[x.i] = cp; d.pend = d.pend.filter((p) => p !== x.i);
        if (Reels.agree(d.ev[x.i], cp)) d.conf[x.i] = 1; else { d.bad = [...(d.bad || []), d.by[x.i]].slice(-20); d.ev[x.i] = cp; d.by[x.i] = me; d.conf[x.i] = 1; }  // the second opinion wins; the first observer gets a strike
      }
    }
    d.at = now; d.obs = role === 'obs' ? me : d.obs;
    return d;
  });
  if (strikes) await store.set('lstrike:' + me.toLowerCase(), ((await store.get('lstrike:' + me.toLowerCase())) || 0) + strikes, 3600);
  for (const n of new Set((lev.bad || []).filter(Boolean))) { const k = (lev.bad || []).filter((x) => x === n).length; if (k >= 3) await store.set('lban:' + String(n).toLowerCase(), { at: now }, 600); }
  if (((await store.get('lstrike:' + me.toLowerCase())) || 0) >= 3) await store.set('lban:' + me.toLowerCase(), { at: now }, 600);
  // the server's own score, from the evaluations it now holds
  const { a, viewers, n, board } = await liveScore(room, lev, now);
  const want = [];
  for (const e of a.events) if (e.ply >= n - 2) {
    if (!CONFIRM.has(e.type) || lev.conf[e.ply]) { const c = TUNE_COPY[e.type](e, room); await tuneFire(room, e.type, { head: c.head, text: c.text, cat: c.cat, score: Math.round(a.raw) }); }
    else want.push(e.ply);
  }
  await levEdit(code, (d) => {
    d.st = Excite.smooth(d.st, a.raw); d.raw = a.raw; d.top = a.top; d.reasons = a.reasons; d.n = n; d.board = board; d.viewers = viewers; d.engine = a.engine;
    d.lastEv = lev.ev[n] != null ? lev.ev[n] : lev.ev[n - 1] != null ? lev.ev[n - 1] : null;
    d.pend = [...new Set([...(d.pend || []), ...want.filter((p) => !d.conf[p])])].slice(-6);
    return d;
  });
  if (await store.create('motmcheck', 1, 10)) await motmUpdate(now).catch(() => {});
  return { ok: true };
}
// MATCH OF THE MOMENT: the best sustained public game. It changes only when it ends, goes stale, or is clearly beaten
// (by 12+ on the slow average) after holding the spot for 2 minutes.
const LIVE_VIEW = new Map(), LIVE_VIEW_MS = 4000;   // code -> { at, n, board }: many open Live pages share one read of a game
async function liveBoard(now) {
  const live = ((await store.get('live')) || []).filter((g) => now - g.ts < LIVE_TTL);
  const [levs, leases] = live.length ? await Promise.all([store.getMany(live.map((g) => 'lev:' + g.code)), store.getMany(live.map((g) => 'lobs:' + g.code))]) : [[], []];
  // the list is only refreshed every few moves, and a game no browser analyses has no board there: take both from the game itself
  const need = live.filter((g, i) => !levs[i] || !levs[i].board || (levs[i].n || 0) < (g.moves || 0));
  const read = need.filter((g) => { const c = LIVE_VIEW.get(g.code); return !c || now - c.at > LIVE_VIEW_MS; }), rooms = read.length ? await store.getMany(read.map((g) => rkey(g.code))) : [];
  read.forEach((g, i) => { const v = rooms[i] && rooms[i].state ? liveView(rooms[i]) : null; LIVE_VIEW.set(g.code, { at: now, n: v ? v.hist.length : 0, board: v ? boardStr(v.board) : null }); });
  for (const [k, c] of LIVE_VIEW) if (now - c.at > 60e3) LIVE_VIEW.delete(k);
  const own = new Map(need.map((g) => [g.code, LIVE_VIEW.get(g.code)]).filter(([, c]) => c && c.board));
  return live.map((g, i) => {
    // fresh: a browser is analysing it now (its lease is current) and has analysed the latest position, or did so moments ago
    const d = levs[i], watched = !!(leases[i] && now - leases[i].at < LOBS_MS), fresh = !!(d && d.st && d.engine && ((watched && d.n >= (g.moves || 0) - 1) || (d.at && now - d.at < LIVE_STALE)));
    return { code: g.code, tc: g.tc, moves: Math.max(g.moves || 0, d && d.n != null ? d.n : 0, own.get(g.code) ? own.get(g.code).n : 0), w: g.w, b: g.b, mx: g.mx || null, score: fresh ? Math.round(d.st.s) : null, sus: fresh ? d.st.sus : null, hot: fresh && d.st.hot,
      why: fresh && d.top ? d.top.text : null, viewers: d ? d.viewers || 0 : 0, board: own.get(g.code) ? own.get(g.code).board : (d && d.board) || null, ev: fresh ? d.lastEv : null, stale: !fresh };
  });
}
async function motmUpdate(now) {
  const rows = await liveBoard(now), cur = await store.get('motm');
  const curRow = cur && rows.find((r) => r.code === cur.code && !r.stale);
  const cand = rows.filter((r) => r.hot && r.sus != null).sort((a, b) => b.sus - a.sus)[0] || null;
  let next = cur;
  if (!curRow) next = cand ? { code: cand.code, since: now, why: cand.why } : null;
  else if (cand && cand.code !== cur.code && cand.sus >= curRow.sus + 12 && now - cur.since > 120e3) next = { code: cand.code, since: now, why: cand.why };
  else if (curRow.why) next = { ...cur, why: curRow.why };
  if (JSON.stringify(next) !== JSON.stringify(cur)) {
    if (next) await store.set('motm', next, 3600); else await store.del('motm');
    if (next && (!cur || cur.code !== next.code)) { try { const room = await loadRoom(next.code); await tuneFire(room, 'motm', { head: 'THIS GAME JUST BECAME THE MATCH OF THE MOMENT.', text: next.why || 'The most exciting game on the site right now.', cat: 'motm' }); } catch (e) { /* gone */ } }
  }
  return { rows, motm: next };
}
// A player's rating in this game's time control (bullet/blitz/rapid/classical) just before the game: the rated game's own
// before-rating when it has one, else the player's rating history in that category, else what was stored when they sat down
// (older games stored one overall rating there).
function reelElo(d, side, users) {
  if (d.rsrc === 'game') return d[side].elo;
  const u = users.get(String(d[side].name).toLowerCase()), cat = d.tc ? R.category(d.tc) : null, rec = u && cat && u.ratings && u.ratings[cat];
  const start = d.start || d.at || null;
  if (!rec || !start) return d[side].elo;
  const hist = rec.hist || [];
  let r = null; for (const [t, v] of hist) if (t < start) r = v;
  if (r != null) return r;
  if (hist.length && hist.length < 150 && hist[0][0] >= start) return R.START.r;   // no game in this time control before this one
  return d[side].elo;
}
// What happened in the moment: the stored AI commentary, else a plain explanation from the facts (always correct).
// AI commentary is written in the background (the Domination Report's provider), at most a few per request, once per reel.
function reelCopy(d, ev) {
  if (d.story && d.story.text) return d.story;
  const f = Story.facts(d, ev);
  return { head: Story.headline(d, f), text: Story.plain(d, f) };
}
function reelStoryLater(docs, evs) {
  const ask = module.exports.storyAsk || require('./damagetext').ask;
  const todo = docs.map((d, i) => ({ d, ev: evs[i] })).filter(({ d }) => d && !d.story && d.ver !== 'pending' && d.ver !== 'rejected').slice(0, 4);
  if (!todo.length) return null;
  const job = Promise.all(todo.map(async ({ d, ev }) => {
    if (!(await store.create('hlai:' + d.id, { at: Date.now() }, 86400))) return;           // once a day at most per reel
    const s = await Story.write(d, ev, ask);
    const cur = await store.get('hl:' + d.id);
    if (s.src === 'ai' && cur && !cur.story) await store.set('hl:' + d.id, { ...cur, story: { head: s.head, text: s.text, src: s.src, at: Date.now() } });   // a rejected line is tried again another day
  })).catch((e) => console.error('reel commentary failed:', e && e.message));
  return later(job);
}
async function reelUsers(docs) {
  // highlights stored before ratings were checked: read the game itself (its rated before-ratings and start time)
  const old = docs.filter((d) => d && !d.rsrc), gs = old.length ? await store.getMany(old.map((d) => 'game:' + d.g)) : [];
  old.forEach((d, i) => { const g = gs[i]; if (!g) return; d.start = g.startedAt || null; d.tc = d.tc || g.tc || null; if (g.ratings && g.ratings.w && g.ratings.b) { d.rsrc = 'game'; d.w = { ...d.w, elo: g.ratings.w.before }; d.b = { ...d.b, elo: g.ratings.b.before }; } });
  const names = [...new Set(docs.filter(Boolean).flatMap((d) => [d.w && d.w.name, d.b && d.b.name]).filter(Boolean).map((n) => n.toLowerCase()))];
  const us = await Promise.all(names.map((n) => getUser(n).catch(() => null)));
  return new Map(names.map((n, i) => [n, us[i]]));
}
// The site poll on the main page. Change id (and the text) to ask something new; votes are kept per id.
// Proposal poll only: Proving Week is NOT built. To reword it, edit the text freely; to change or reorder the answers
// after votes are in, give it a new id (votes are stored by answer number).
const SITE_POLL_PROVING = {
  id: 'proving-week-2026-12',
  q: 'Idea: "Proving Week". Should we try it?',
  sub: "Some players climb the leaderboard mostly by playing people much weaker than them, so their rating ends up higher than their real strength. "
    + "The idea: every so often, for one week, each player who plays rated games gets 3 games against opponents the site picks, close to their own rating (3 different people where possible). "
    + "They count like any rated game: no reset, no extra penalty for losing. Until you've played your 3, you can't send rated challenges to lower-rated players. After that, everything is back to normal. Nothing is decided yet.",
  opts: [
    'Yes, try Proving Week as described',
    'Only for players who mostly play much weaker opponents',
    'Fix it another way (e.g. smaller gains from beating the same players again and again)',
    'Keep things as they are',
    'No opinion / I rarely play rated games',
  ],
};
// Proposal poll only: the pause time limit is NOT built. `idea` adds a free-text box for players' own fixes (admins read them).
const SITE_POLL_PAUSE = {
  id: 'pause-limit-2026-12',
  q: 'Idea: a time limit on pauses. Should we do it?',
  sub: 'Some players pause a game and never come back, so their opponent is stuck. '
    + 'The idea: every pause gets a time limit. An emergency pause lasts up to 5 minutes; an agreed pause 2 minutes in bullet, 5 in blitz, 10 in rapid, 15 in classical (30 with no clock). '
    + 'Both players see a countdown, and the player who is away gets a reminder a minute before. When time is up the clocks start again: after an emergency pause, the clock of the player who took it runs first, so if they never return they lose on time. '
    + 'In games with no clock, the player who stayed can end the game instead. Nothing is decided yet.',
  opts: [
    'Yes, build it as described',
    'Yes, but give more time before the game restarts',
    'Yes, but with less time',
    'Fix it another way (write your idea below)',
    'Keep pauses as they are',
  ],
  idea: 'Your idea for fixing this (optional)',
};
let SITE_POLL = null;                                              // no poll now; the pause-limit poll ran before (votes kept under 'poll:pause-limit-2026-12'); Proving Week before it (votes kept under 'poll:proving-week-2026-12'); Rooms before that ('poll:rooms-2026-12')
const SITE_POLL_ROOMS = {
  id: 'rooms-2026-12',
  q: 'Rooms is going away.',
  sub: "We're planning to remove Rooms (the private rooms for groups of friends). Before it goes: do you use it?",
  opts: ['I use Rooms, please keep it', 'Fine by me, remove it', "I've never used it"],
};
const pollCounts = (v) => { const c = (SITE_POLL || SITE_POLL_ROOMS).opts.map(() => 0); for (const x of Object.values((v && v.votes) || {})) if (c[x] != null) c[x]++; return c; };
const reelPublic = (d, users) => ({ id: d.id, g: d.g, code: d.code, k: d.k, cat: d.cat, at: d.at, ply: d.k === 'mate' && d.seq ? d.seq[1] : d.ply, seq: d.seq, w: users ? { ...d.w, elo: reelElo(d, 'w', users) } : d.w, b: users ? { ...d.b, elo: reelElo(d, 'b', users) } : d.b, result: d.result, reason: d.reason, moves: d.moves, head: d.head, text: d.text, sc: d.sc, ver: d.ver, len: d.len || null });
const reelsBuilding = new Map();
function reelsBackfillLater() {
  const srv = store.server(); if (reelsBuilding.has(srv)) return;
  reelsBuilding.set(srv, reelsBackfill().catch(() => {}).finally(() => reelsBuilding.delete(srv)));
  later(reelsBuilding.get(srv));
}
// Tournament traffic: an unplayed, ready tournament match between two players (running tournaments only)
async function sharedTourMatch(a, b) {
  const tours = chatList(await store.get('tours')).filter((x) => (x.phase === 'groups' || x.phase === 'ko') && (x.players || []).includes(a) && (x.players || []).includes(b)).slice(0, 10);
  if (!tours.length) return null;
  const docs = await store.getMany(tours.map((x) => tkey(x.id)));
  for (const t of docs) {
    if (!t) continue;
    const f = Tour.myFixtures(t, a).find((x) => (x.a === b || x.b === b));
    if (f) return { id: t.id, name: t.name, fx: f.id, stage: Tour.stageOf(t, f), opp: b };
  }
  return null;
}
function huntBackfillLater() {
  const srv = store.server();
  if (huntBuilding.has(srv)) return;
  huntBuilding.set(srv, huntBackfill().catch((e) => console.error('streak hunt backfill failed:', e && e.message)).finally(() => huntBuilding.delete(srv)));
  later(huntBuilding.get(srv));
}

// ---------- KING OF THE SERVER (lib/king.js) ----------
// One record per server ("king"): the crown, the candidates (active streaks of King.MIN+), the reign history, the Kingslayers, the
// frenzy and the ids of the games already applied. Every change is a compare-and-swap on that one record, so two games ending at the
// same moment are applied one after the other, a duplicate result event changes nothing, and only the writer that applied a game
// announces it. The first build reads the stored streaks quietly: history never fires a live event.
const KING_KEY = 'king', KING_HIST = 50, KING_SEEN = 200;
const kingBlank = () => ({ v: 0, built: false, king: null, cands: {}, hist: [], slayers: {}, frenzy: null, last: null, seen: [] });
async function kingEdit(fn) {
  for (let i = 0; i < 8; i++) {
    const raw = await store.get(KING_KEY), prevV = raw ? raw.v : null, doc = raw ? { ...kingBlank(), ...raw } : kingBlank();
    const out = await fn(doc);
    if (!out) return { doc, changed: false };
    const next = { ...doc, v: (prevV || 0) + 1 };
    const ok = raw == null ? (await store.create(KING_KEY, next)) : await store.cas(KING_KEY, next, prevV);
    if (ok) return { doc: next, changed: true, out };
  }
  throw new Error('king record busy');
}
const kingCand = (d) => (d && d.cur >= King.MIN ? { name: d.name, cur: d.cur, ts: d.lastTs || d.at || 0 } : null);
function kingApply(doc, ev, now) {                       // the crown changed hands: close the old reign, crown a Kingslayer, start a frenzy
  if (ev.fallen) doc.hist = [{ name: ev.fallen, best: ev.streak, from: (doc.king && doc.king.since) || null, to: now, by: ev.by || null, game: ev.game || null, type: ev.type }, ...doc.hist].slice(0, KING_HIST);
  if (ev.type === 'kingslayer') { const k = ev.by.toLowerCase(), s = doc.slayers[k]; doc.slayers[k] = { name: ev.by, n: ((s && s.n) || 0) + 1, first: (s && s.first) || now, last: { victim: ev.fallen, streak: ev.streak, game: ev.game, at: now } }; }
  if (King.cinematic(ev)) { ev.id = 'kf-' + (ev.game || now); doc.frenzy = { until: now + King.FRENZY_MS, ev }; doc.last = ev; }
}
async function kingBuild() {
  const cur = await store.get(KING_KEY); if (cur && cur.built) return { doc: cur, changed: false };
  const { lb, banned } = await lbBanned(), names = Object.keys(lb), docs = await store.getMany(names.map(strkKey));
  const cands = {};
  // shortcut: players whose streak record predates STRK_VER are left out until their next game rebuilds it, upgrade if a stale crown shows up
  docs.forEach((d, i) => { const c = d && d.ver === STRK_VER && !banned.has(names[i].toLowerCase()) && kingCand({ ...d, name: names[i] }); if (c) cands[c.name.toLowerCase()] = c; });
  return kingEdit((doc) => {
    if (doc.built) return null;
    const top = King.pick(cands);
    Object.assign(doc, { built: true, cands, king: top ? { name: top.name, streak: top.cur, since: Date.now() } : null });
    return true;
  });
}
// after both players' streaks are rebuilt: docs = { w, b } fresh streak records
async function kingAfterGame(g, docs) {
  if (!g || !g.id || !['w', 'b', 'draw'].includes(g.result) || !docs || docs.w.last !== g.id) return null;   // only a game the streaks counted
  await kingBuild(); await kingPurge();
  const banned = await bannedOf([g.players.w.name, g.players.b.name]);
  const now = Date.now(), win = g.result === 'draw' ? null : g.result, lose = win && other(win);
  const game = { id: g.id, code: g.lounge ? null : g.code, winner: win && g.players[win].name, loser: lose && g.players[lose].name, draw: win ? null : [g.players.w.name, g.players.b.name], winnerPrevCur: win ? Math.max(0, docs[win].cur - 1) : 0 };
  const r = await kingEdit((doc) => {
    if (doc.seen.includes(g.id)) return null;                                     // this game is already applied
    for (const c of ['w', 'b']) { const k = g.players[c].name.toLowerCase(), cand = !banned.has(k) && kingCand({ ...docs[c], name: g.players[c].name }); if (cand) doc.cands[k] = cand; else delete doc.cands[k]; }
    const { king, ev } = King.decide(doc.king, doc.cands, game, now);
    if (ev) kingApply(doc, ev, now);
    doc.king = king; doc.seen = [g.id, ...doc.seen].slice(0, KING_SEEN);
    return { ev };
  });
  const ev = r.changed && r.out.ev;
  if (!ev) return null;
  if (King.cinematic(ev)) await RT.publish('lobby', 'kingfall', { ev, until: r.doc.frenzy.until, king: r.doc.king, now: Date.now() }).catch(() => {});
  else await RT.publish('lobby', 'king', { king: r.doc.king, now: Date.now() }).catch(() => {});
  return ev;
}
// a ban or an unban: drop the player's streak from the running (or put it back), and move the crown quietly if it changes hands
async function kingRecheck(name) {
  await kingBuild();
  const [u, st] = await Promise.all([getUser(name), streakOf(name)]), k = name.toLowerCase(), cand = !isBanned(u) && kingCand({ ...st, name });
  const now = Date.now();
  const r = await kingEdit((doc) => {
    if (cand) doc.cands[k] = cand; else if (doc.cands[k]) delete doc.cands[k]; else return null;
    const { king, ev } = King.decide(doc.king, doc.cands, null, now);
    if (ev && ev.fallen && ev.fallen.toLowerCase() === k && !cand) { ev.type = 'disqualified'; ev.by = null; }
    if (ev) kingApply(doc, ev, now);
    doc.king = king;
    return { ev };
  });
  if (r.changed && r.out.ev) await RT.publish('lobby', 'king', { king: r.doc.king, now: Date.now() }).catch(() => {});
  return r.changed ? r.out.ev : null;
}
// drop every banned player from the running, the King included (a ban made before this check existed never called kingRecheck).
// Reads only the candidates' accounts: a handful.
async function kingPurge() {
  const cur = await store.get(KING_KEY); if (!cur || !cur.built) return null;
  const names = Object.values(cur.cands || {}).map((c) => c.name);
  if (cur.king && !names.some((n) => n.toLowerCase() === cur.king.name.toLowerCase())) names.push(cur.king.name);
  const banned = names.length ? await bannedOf(names) : new Set();
  if (!banned.size) return null;
  const now = Date.now();
  const r = await kingEdit((doc) => {
    const gone = Object.keys(doc.cands).filter((k) => banned.has(k));
    const kingGone = doc.king && banned.has(doc.king.name.toLowerCase());
    if (!gone.length && !kingGone) return null;
    for (const k of gone) delete doc.cands[k];
    let { king, ev } = King.decide(doc.king, doc.cands, null, now);
    if (kingGone) ev = { ...(ev || {}), type: 'disqualified', fallen: doc.king.name, streak: doc.king.streak, by: null, heir: king ? king.name : null, at: now };
    if (ev) kingApply(doc, ev, now);
    doc.king = king;
    return { ev };
  });
  if (r.changed && r.out.ev) await RT.publish('lobby', 'king', { king: r.doc.king, now: Date.now() }).catch(() => {});
  return r.changed ? r.out.ev : null;
}
const kingSlayerList = (doc) => Object.values(doc.slayers || {}).map((s) => s.name);

// ---------- move stats (the stats leaderboard) ----------
// EVERY finished game (not just the ones that get a Damage Report card) is judged move by move by Stockfish (lib/movestats.js) and
// adds its counts to both players' totals ("mstat:<name>", once per game) and its notable moves to their move log ("mlog:<name>"),
// so that a number on the leaderboard can be opened to see the games and moves behind it. New games are queued when they are
// archived; older games are queued once per server (the backfill) and worked off a few at a time by the engine worker
// (api/fairplay.js on Vercel, the same process locally). Queue: "mq" { v, ids }, newest first.
const STATS_VER = 7;                 // bump to count every game again (7: a fresh hash per position, the rules shared with the game review)
const MS_DEPTH = 12, MS_VERIFY_DEPTH = 16, MS_LEASE = 150e3, MS_BACK_DAYS = 90, MS_BACK_MAX = 800;
const MS_HOLD = 20 * 60e3;   // games claimed ahead by Count faster stay theirs this long (a lease's own 'until')
const leaseLive = (l) => !!(l && Date.now() < (l.until || l.at + MS_LEASE));
const statsJobOf = (g, id, pl) => ({ id, hist: g.hist.map((h) => ({ from: h.from, to: h.to, ...(h.promo ? { promo: h.promo } : {}) })), need: pl.need, verify: pl.verify, depth: pl.verify ? MS_VERIFY_DEPTH : MS_DEPTH, w: g.lounge ? 'private' : g.players.w.name, b: g.lounge ? 'game' : g.players.b.name });   // a private room's game: the moves to count, not who played
// claim up to n queued games for this account + tab (hold: how long a claim lasts; default MS_LEASE)
// A browser's numbers are not simply believed. A score nowhere near the material on the board is refused, and before a game counts
// a second account may be given a few of its positions: always those around the costliest moves, for every game from a new account or
// one caught before, else for one in three (admins and helper accounts are trusted). If they disagree the numbers are thrown out, both
// accounts get a strike (three: no engine work for 3 days) and others count the game again. With nobody around to check, it counts after a day.
const AUDIT_WAIT = 86400e3, AUDIT_RATE = process.env.STATS_AUDIT != null ? +process.env.STATS_AUDIT : 1 / 3, AUDIT_TRIES = 3;
async function auditPick(me, g, rep, st) {
  if (!AUDIT_RATE) return null;
  const u = await getUser(me);
  if (!u || u.admin || u.boost) return null;
  const caught = await store.get(bjStrikeKey(me)), fresh = u.created && Date.now() - u.created < 7 * 86400e3;
  if (!caught && !fresh && crypto.randomInt(1000) >= AUDIT_RATE * 1000) return null;
  const over = new Set(MStats.plan(g.hist, {}).need), key = [], loss = Dmg.moveStats(rep, st.ev).list.slice().sort((a, b) => (b.kind === 'brilliant') - (a.kind === 'brilliant') || b.loss - a.loss);
  for (const x of loss) for (const i of [x.i, x.i - 1]) if (key.length < 5 && over.has(i) && !key.includes(i)) key.push(i);
  const rest = [...over].filter((i) => !key.includes(i)), more = rest.length ? BJ.sample(rest, bjRnd).slice(0, 3) : [];
  return key.length ? { at: Date.now(), need: [...key, ...more].sort((a, b) => a - b) } : null;
}
async function statsAudit(me, g, id, job, res) {
  const au = job.audit, a = {}, b = {};
  for (const x of res) { const i = x && x.i, s = x && +x.s; if (au.need.includes(i) && Number.isFinite(s) && Math.abs(s) <= 100000) { b[i] = { s: Math.round((i % 2 ? -1 : 1) * s) }; a[i] = { s: job.ev[i] }; } }
  if (Object.keys(b).length < au.need.length) fail(400, 'Every position of the check is needed.');
  // a position searched deeper this time may shift a little: one small difference is normal, a big one or two are not
  const off = BJ.disagree('dmg', a, b), big = off.some((i) => Math.abs(BJ.clamp(a[i].s) - BJ.clamp(b[i].s)) > 150);
  if (!big && off.length < 2 + Math.floor(au.need.length / 4)) { await statsFinish(g, Dmg.replay(g.hist), job.ev, id, [...new Set([...(job.by || []), me])]); return { done: true }; }
  for (const n of [...(job.by || []), me]) await bjStrike(n, 'move stats disagreed with a second look');
  const tries = (job.tries || 0) + 1;
  await store.del('mlease:' + id).catch(() => {});
  if (tries >= AUDIT_TRIES) { await statsDequeue(id); await store.del('mev:' + id).catch(() => {}); return { done: true, dropped: true }; }
  await store.set('mev:' + id, { ev: [], ref: [], rounds: 0, tries, excl: [...new Set([...(job.excl || []), ...(job.by || []), me])].slice(-20) }, 7 * 86400);
  return { done: true, again: true };
}
async function statsClaim(me, tab, n, hold = MS_LEASE, skip = new Set(), until = Infinity, depth = 40) {
  // the queue is read 40 games at a time, as deep as 'depth' (Count faster looks further: the first ones can all be this
  // account's own games or held by other engines). Light first: the small lease and second-check docs for each slice, then
  // the full games only for those still free. Games this account played are remembered (mown:<name>) and never read again.
  // why: what was passed over, so the page can say why no game came back.
  if (await bjBlocked(me)) return Object.assign([], { why: null });
  const q = await store.get(MQ), all = (q && q.ids) || [], out = [], why = { own: 0, held: 0, recheck: 0 };
  const ownKey = 'mown:' + me.toLowerCase(), own = new Set((await store.get(ownKey)) || []), ownNew = [];
  out.why = why; let from = 0;
  for (; from < Math.min(all.length, depth) && out.length < n && Date.now() < until; from += 40) {
    const slice = all.slice(from, from + 40).filter((id) => !skip.has(id));
    const known = slice.filter((id) => own.has(id)); why.own += known.length;
    const ids0 = slice.filter((id) => !own.has(id)), pre0 = (p) => store.getMany(ids0.map((id) => p + id));
    const [ls0, rx0] = await Promise.all([pre0('mlease:'), pre0('mrecheck:')]);
    // a claim this tab can take: its own, or this account's from another tab (a reloaded page) that's 2 minutes old
    const free = (l) => !leaseLive(l) || (l.by === me && ((l.tab || '') === tab || Date.now() - l.at > 120e3));
    const ids = [], lsAll = [];
    ids0.forEach((id, i) => {
      if (rx0[i] && (rx0[i].exclude || []).includes(me)) { why.recheck++; return; }   // a record's second look: someone else
      if (!free(ls0[i])) { why.held++; return; }                                        // another engine has it
      ids.push(id); lsAll.push(ls0[i]);
    });
    if (!ids.length) continue;
    const pre = (p) => store.getMany(ids.map((id) => p + id)), [gs, evs] = await Promise.all([pre('game:'), pre('mev:')]);
    for (let i = 0; i < ids.length && out.length < n && Date.now() < until; i++) {
      const id = ids[i], g = gs[i];
      if (!statsGameOk(g)) { await statsDequeue(id); continue; }
      if (g.players.w.name === me || g.players.b.name === me) { why.own++; ownNew.push(id); continue; }
      if (!Dmg.replay(g.hist)) { await statsDequeue(id); continue; }
      const au = evs[i] && evs[i].audit, late = au && Date.now() - au.at > AUDIT_WAIT;
      if (!au && ((evs[i] && evs[i].excl) || []).includes(me)) { why.recheck++; continue; }
      if (au && !late && (evs[i].by || []).includes(me)) { why.recheck++; continue; }   // somebody else checks what this account counted
      const pl = au && !late ? { need: au.need, verify: true, done: false } : MStats.plan(g.hist, evs[i] || {});
      if (pl.done) { await statsFinish(g, Dmg.replay(g.hist), pl.ev, id, (evs[i] || {}).by); continue; }
      const now = Date.now(), claim = { by: me, tab, at: now, ...(hold > MS_LEASE ? { until: now + hold } : {}) }, ttl = Math.ceil(Math.max(hold, MS_LEASE) / 1000) + 30;
      if (!lsAll[i]) { if (!(await store.create('mlease:' + id, claim, ttl))) { why.held++; continue; } }   // two tabs at once: only one gets it
      else {
        const lease = await store.get('mlease:' + id);                         // fresh read before taking over an old claim
        if (!free(lease)) { why.held++; continue; }
        await store.set('mlease:' + id, claim, ttl);
      }
      out.push(statsJobOf(g, id, pl));
    }
  }
  out.more = out.length >= n || from < Math.min(all.length, depth);         // stopped early (enough, or out of time): more may be free
  if (ownNew.length) {                                                       // remember them (only ids still queued, newest kept)
    const inQ = new Set(all); await store.set(ownKey, [...new Set([...ownNew, ...own])].filter((id) => inQ.has(id)).slice(0, 2000), 7 * 86400).catch(() => {});
  }
  if (out.length) { const g0 = out[0]; await store.set('mcur', { id: g0.id, at: Date.now(), done: 0, total: g0.hist.length + 1 }, 3600).catch(() => {}); }
  return out;
}
// record one game's engine results; keep: hold the game and hand back its next round (a brilliant move's double check) at once
async function statsSubmitOne(me, tab, id, resIn, keep) {
  const g = await store.get('game:' + id), lease = await store.get('mlease:' + id);
  if (!statsGameOk(g) || !lease || lease.by !== me || (lease.tab || '') !== tab) fail(409, 'That game is not yours to count any more.');
  const jk = 'mev:' + id, job = (await store.get(jk)) || {}, res = Array.isArray(resIn) ? resIn.slice(0, 400) : [];
  if (job.audit) { if ((job.by || []).includes(me)) fail(409, 'That game is not yours to count any more.'); return statsAudit(me, g, id, job, res); }
  const pl = MStats.plan(g.hist, job), mat = (Excite.replay(g.hist) || {}).mat || [];
  if (pl.done) { await statsFinish(g, Dmg.replay(g.hist), pl.ev, id); return { done: true }; }
  const ev = pl.ev.slice(), ref = pl.ref.slice(), by = [...new Set([...(job.by || []), me])]; let n = 0;
  for (const x of res) {
    const i = x && x.i, s = x && +x.s;
    if (!Number.isInteger(i) || !pl.need.includes(i) || !Number.isFinite(s) || Math.abs(s) > 100000) continue;
    { const cp = Math.round((i % 2 ? -1 : 1) * s), m = mat[i]; if (m && !Excite.isMate(cp) && Math.abs(cp - 100 * (m.w - m.b)) > 3000) { await bjStrike(me, 'an impossible score'); await store.del('mlease:' + id).catch(() => {}); fail(400, 'Refused: not a possible score.'); } }
    ev[i] = Math.round((i % 2 ? -1 : 1) * s); n++;                    // the engine's score is for the side to move; the stats use White's side
    if (pl.verify) ref.push(i);
  }
  if (!n) fail(400, 'Nothing to record.');
  const rounds = pl.rounds + (pl.verify ? 1 : 0), next = MStats.plan(g.hist, { ev, ref, rounds });
  const keepJ = { ...(job.tries ? { tries: job.tries } : {}), ...(job.excl ? { excl: job.excl } : {}) };
  if (next.done) {
    const audit = await auditPick(me, g, Dmg.replay(g.hist), next);
    if (!audit) { await statsFinish(g, Dmg.replay(g.hist), next.ev, id, by); return { done: true }; }
    await store.set(jk, { ev: next.ev, ref, rounds, by, audit, ...keepJ }, 7 * 86400); await store.del('mlease:' + id).catch(() => {});
    return { done: true };                                              // this browser's part is done: it counts once someone else agrees
  }
  await store.set(jk, { ev, ref, rounds, by, ...keepJ }, 7 * 86400);
  if (!keep) { await store.del('mlease:' + id).catch(() => {}); return { done: false }; }
  const now = Date.now(); await store.set('mlease:' + id, { by: me, tab, at: now, until: now + MS_HOLD }, Math.ceil(MS_HOLD / 1000) + 30);
  return { done: false, next: statsJobOf(g, id, next) };
}
const MQ = 'mq', MLOG_CAP = { brilliant: 150, blunder: 150, mistake: 150, inaccuracy: 100, best: 60, excellent: 60, good: 60 };
const MQ_MAX = 4000, STATS_BUDGET = +process.env.STATS_BUDGET_MS || (process.env.FAIR_WORKER ? 45000 : 20000);   // the worker function may run 60 s
// our own Stockfish counts games only where it is asked to (STATS_SERVER=1); otherwise players' browsers do it. The worker function
// no longer counts by default: its 45 s engine batches over the whole backlog used up the hosting plan's CPU.
const statsServerOn = () => process.env.STATS_SERVER === '1';
const statsDeps = () => module.exports.statsDeps || {};
async function mqEdit(fn) {
  for (let i = 0; i < 6; i++) {
    const raw = await store.get(MQ), cur = raw || { v: 0, ids: [], total: 0 }, ids = fn(cur.ids.slice());
    if (ids === null) return cur.ids;
    // total = how many games this round of counting started with (it grows when games are added, and resets once the queue is empty)
    const added = Math.max(0, ids.length - cur.ids.length), next = { v: cur.v + 1, ids: ids.slice(0, MQ_MAX), total: ids.length ? (cur.total || cur.ids.length) + added : 0 };
    if (raw ? await store.cas(MQ, next, cur.v) : (await store.create(MQ, next)) || (i > 1 && (await store.set(MQ, next), true))) return next.ids;
  }
  fail(503, 'Busy, try again.');
}
const statsEnqueue = (ids, front = true) => mqEdit((q) => { const add = ids.filter((id) => !q.includes(id)); return add.length ? (front ? [...add, ...q] : [...q, ...add]) : null; });
const statsDequeue = (id) => mqEdit((q) => (q.includes(id) ? q.filter((x) => x !== id) : null));
async function statsFinish(g, rep, ev, id, by) {
  const recheck = await store.get('rcheck:' + id), second = !!(recheck && !recheck.done);
  if (!second) {                                                         // the second look for a record changes nothing else
    await statsRecord(g, rep, ev);
    await reelsFromEval(g, ev, by || ['server']).catch((e) => console.error('reels failed:', e && e.message));
  }
  await statsDequeue(id); await store.del('mev:' + id).catch(() => {}); await store.del('mlease:' + id).catch(() => {});
  await store.del('mcur').catch(() => {});
  const last = (await store.get('mlast')) || { done: 0 };
  await store.set('mlast', { at: Date.now(), id, done: (last.done || 0) + 1, ver: STATS_VER }).catch(() => {});
  await recordsFromStats(g, rep, ev, by || [], recheck).catch((e) => console.error('records failed:', e && e.message));
}
const statsGameOk = (g) => g && !g.local && Array.isArray(g.hist) && g.hist.length >= 4 && g.players && g.players.w && g.players.b && g.players.w.name !== g.players.b.name;
// one game: the evaluations so far are kept between slices, so a game is never searched twice
async function statsOne(id, budget) {
  const g = await store.get('game:' + id);
  if (!g || g.local || !Array.isArray(g.hist) || g.hist.length < 4 || !g.players || !g.players.w || !g.players.b || g.players.w.name === g.players.b.name) { await statsDequeue(id); return 'skip'; }
  const rep = Dmg.replay(g.hist), jk = 'mev:' + id, job = (await store.get(jk)) || { ev: [], tries: 0 };
  if (!rep) { await statsDequeue(id); return 'skip'; }
  try {
    const part = await MStats.evalGame(g.hist, job, budget, statsDeps());
    if (!part.done) { await store.set(jk, { ev: part.ev, ref: part.ref, tries: job.tries || 0 }, 7 * 86400); await store.set('mcur', { id, at: Date.now(), done: part.ev.length, total: g.hist.length + 1 }, 3600).catch(() => {}); return 'partial'; }
    await statsFinish(g, rep, part.ev, id);
    return 'done';
  } catch (e) {
    console.error('move stats failed:', id, e && e.message);
    await store.set('merr', { at: Date.now(), id, msg: String((e && e.message) || e).slice(0, 160) }, 86400).catch(() => {});
    const tries = (job.tries || 0) + 1;
    if (tries >= 3) { await statsDequeue(id); await store.del(jk).catch(() => {}); } else await store.set(jk, { ev: job.ev, ref: job.ref, tries }, 7 * 86400).catch(() => {});
    return 'error';
  }
}
// the worker: games from the front of the queue until the time is used up (one worker at a time)
// what happened at each step, so a stuck count can be diagnosed from the status report: the request to the worker, and the worker's run
const mdiag = async (patch) => { try { const d = (await store.get('mdiag')) || {}; await store.set('mdiag', { ...d, ...patch }, 86400); } catch (e) { /* diagnostics must never get in the way */ } };
async function statsWork(budgetMs = STATS_BUDGET) {
  await mdiag({ run: { at: Date.now(), res: 'started' } });
  const lk = await store.get('mlock');
  if (lk && Date.now() - lk.at < 60000) { await mdiag({ run: { at: Date.now(), res: 'busy (another batch is running)' } }); return { busy: true }; }
  await store.set('mlock', { at: Date.now() }, 120);
  const t0 = Date.now(); let done = 0;
  try {
    for (;;) {
      const q = await store.get(MQ), left = budgetMs - (Date.now() - t0);
      if (!q || !q.ids.length || (done && left < 8000)) break;
      const r = await statsOne(q.ids[0], Math.max(4000, left - 3000));
      if (r === 'partial') break;
      if (r === 'done') done++;
    }
  } catch (e) { await mdiag({ run: { at: Date.now(), res: 'error: ' + String((e && e.message) || e).slice(0, 100) } }); throw e; } finally { await store.del('mlock').catch(() => {}); }
  await mdiag({ run: { at: Date.now(), res: `finished: ${done} game${done === 1 ? '' : 's'} counted` } });
  return { done };
}
// the first time on a server: queue every finished game of everyone on the leaderboard, newest first
async function statsBackfill() {
  if (!(await store.create('mbackfill:' + STATS_VER, { at: Date.now() }))) return;
  try {
    const lb = (await lbGet()) || {}, names = Object.keys(lb).slice(0, 400);
    const raws = names.length ? await store.getMany(names.map((n) => 'games:' + n.toLowerCase())) : [], seen = new Set(), rows = [];
    const since = Date.now() - MS_BACK_DAYS * 86400e3;
    for (const raw of raws) for (const x of chatList(raw)) { if (!x.id || seen.has(x.id) || (x.moves || 0) < 4 || (x.at && x.at < since)) continue; seen.add(x.id); rows.push(x); }
    rows.sort((a, b) => (b.at || 0) - (a.at || 0));
    await statsEnqueue(rows.slice(0, MS_BACK_MAX).map((x) => x.id), false);
  } catch (e) { console.error('move stats backfill failed:', e && e.message); await store.del('mbackfill:' + STATS_VER).catch(() => {}); }
}
const statsKickAt = new Map();
async function statsKick(req, force) {
  const now = Date.now(), sk = store.server();
  if (!force && now - (statsKickAt.get(sk) || 0) < 20e3) return;
  statsKickAt.set(sk, now);
  if (!(await store.get('mbackfill:' + STATS_VER))) await statsBackfill();
  const q = await store.get(MQ);
  if (!q || !q.ids.length) return;
  if (!statsServerOn()) return;                                       // the counting is done by players' browsers (stats_job / stats_submit)
  const bg = later(statsWork()); if (bg) await bg;
}
const mlogEdit = async (lname, fn) => {
  const k = 'mlog:' + lname;
  for (let i = 0; i < 6; i++) {
    const cur = await store.get(k), doc = cur ? { ...cur, k: { ...cur.k } } : { v: 0, k: {} };
    fn(doc);
    doc.v = (cur ? cur.v : 0) + 1;
    if (cur ? await store.cas(k, doc, cur.v) : await store.create(k, doc)) return;
  }
};
// a player's mistakes as puzzles: the list, and what became of each ({ 'game:ply': { r: 'ok' | 'miss' | 'skip', at } })
const mineKey = (u) => 'pzmine:' + u.name.toLowerCase();
async function mineList(u) {
  const l = u.name.toLowerCase(), [log, st, doc] = await store.getMany(['mlog:' + l, 'mstat:' + l, mineKey(u)]);
  const k = st && st.ver === STATS_VER && log && log.k ? log.k : {};
  return { list: [...(k.blunder || []), ...(k.mistake || [])].sort((a, b) => b.t - a.t || a.p - b.p), doc: doc || { v: 0, k: {} } };
}
async function mineMark(u, ids, r) {
  for (let i = 0; i < 6; i++) {
    const cur = await store.get(mineKey(u)), k = { ...((cur && cur.k) || {}) }, set = [].concat(ids).filter((id) => !(k[id] && k[id].r === 'ok'));
    if (!set.length) return;                                              // solved stays solved
    for (const id of set) k[id] = { r, at: Date.now() };
    const rows = Object.entries(k).sort((a, b) => b[1].at - a[1].at).slice(0, 600);
    const next = { v: ((cur && cur.v) || 0) + 1, k: Object.fromEntries(rows) };
    if (cur ? await store.cas(mineKey(u), next, cur.v) : await store.create(mineKey(u), next)) return;
  }
}
// add one analysed game to both players' totals and move logs (once per game, however often this is called)
async function statsRecord(g, rep, ev) {
  const ms = Dmg.moveStats(rep, ev), at = g.endedAt || g.saved || Date.now();
  for (const c of ['w', 'b']) {
    const name = g.players[c].name, lname = name.toLowerCase(), k = 'mstat:' + lname, opp = g.players[c === 'w' ? 'b' : 'w'].name;
    for (let i = 0; i < 6; i++) {
      const old = await store.get(k), stale = !!old && old.ver !== STATS_VER, cur = stale ? null : old, seen = (cur && cur.seen) || [];
      if (seen.includes(g.id)) break;
      if (!g.lounge) {                                                   // a private room's game is counted, but its moves are not listed
        const mine = ms.list.filter((x) => x.c === c).map((x) => ({ g: g.id, p: x.i, san: rep.plies[x.i - 1].san, k: x.kind, l: x.loss, o: opp, c, t: at }));
        await mlogEdit(lname, (doc) => {
          if (stale) doc.k = {};                                       // counted by an older version: the log starts again too
          for (const kind of Object.keys(MLOG_CAP)) {
            const add = mine.filter((x) => x.k === kind); if (!add.length) continue;
            const keep = (doc.k[kind] || []).filter((x) => x.g !== g.id);
            doc.k[kind] = [...keep, ...add].sort((a, b) => b.t - a.t || a.p - b.p).slice(0, MLOG_CAP[kind]);
          }
        });
      }
      const t = { ...((cur && cur.t) || {}) };
      for (const f of Dmg.STAT_KEYS) t[f] = (t[f] || 0) + ms[c][f];
      const next = { v: (old ? old.v : 0) + 1, ver: STATS_VER, name, games: ((cur && cur.games) || 0) + 1, seen: [...seen, g.id].slice(-3000), t };
      if (old ? await store.cas(k, next, old.v) : await store.create(k, next)) break;
    }
  }
}

// the usable in-game chat for a finished game (stored server-side, from its two players, filtered); empty is fine
async function dmgChatOf(g) {
  try {
    const users = await Promise.all(['w', 'b'].map((c) => getUser(g.players[c].name)));
    const muted = users.filter((u) => u && (u.muted || u.dmgOptOut)).map((u) => u.name);
    return DmgText.Chat.pick(g, chatList(await store.get('gchat:' + g.code)), muted);
  } catch (e) { return []; }
}

// one slice of work on a game: analyse, then (when every position is done) score and write the final card
async function damageRun(id, budget = DMG_BUDGET) {
  const key = dmgKey(id), jk = dmgJobKey(id), now = Date.now();
  const rec = await store.get(key);
  if (!rec || rec.st === 'd' || rec.st === 'f') { await dmgQueueDone(id); return { done: true }; }
  if (browserEngine()) return { browser: true };                              // no engine here: it stays queued for a player's browser (engine_job)
  const job = await store.get(jk);
  if (job && job.lease > now) return { busy: true };                          // someone else is on it
  const next = { v: ((job && job.v) || 0) + 1, ev: (job && job.ev) || [], best: (job && job.best) || [], tries: (job && job.tries) || 0, lease: now + Math.max(60e3, budget + 30e3) };
  if (!(job ? await store.cas(jk, next, job.v) : await store.create(jk, next, 86400))) return { busy: true };
  try {
    const g = await store.get('game:' + id);
    const rep = g && Dmg.replay(g.hist);
    if (!rep) throw new Error('game missing');
    const part = await DmgEng.analyseSlice(rep.states, { ev: next.ev, best: next.best }, budget, dmgDeps().engine);
    if (!part.done) { await store.set(jk, { v: next.v + 1, ev: part.ev, best: part.best, tries: next.tries, lease: 0 }, 86400); return { partial: part.ev.length / rep.states.length }; }
    const fin = await damageFinish(id, g, rep, rec, part, { v: next.v + 1, tries: next.tries });
    return { done: true, card: fin };
  } catch (e) {
    console.error('damage analysis failed:', id, e.message);
    const tries = next.tries + 1;
    await store.set(jk, { v: next.v + 1, ev: next.ev, best: next.best, tries, lease: 0 }, 86400).catch(() => {});
    if (tries > DMG_RETRY.length) {                                           // give up: the card stays as scored from the moves alone
      await store.set(key, { ...rec, st: 'f' }, 90 * 86400); await dmgQueueDone(id);
      await dmgFeedPut({ ...rec, st: 'f' });
    } else await dmgQueuePut(id, Date.now() + DMG_RETRY[tries - 1], tries);
    return { failed: true };
  }
}
// every position evaluated (by this server, or by players' browsers): score the game and write the final card
async function damageFinish(id, g, rep, rec, part, job) {
  const f = Dmg.buildFacts(g, rep, { ev: part.ev, best: part.best }), sc = Dmg.score(f), card = Dmg.cardOf(g, f, sc);
  const recent = chatList(await store.get(DMG.recent));
  const c = await DmgText.commentary(card, f, recent, dmgDeps().ai, { target: dmgTargetOf(await dmgTargets(), f), chat: await dmgChatOf(g) });
  const fin = { ...card, line: c.line, src: c.src, tpl: c.tpl || null, ltype: c.type || null, st: 'd', made: rec.made, llm: (rec.llm || 0) + (DmgText.aiEnabled(dmgDeps().ai) ? 1 : 0) };
  await store.set(dmgKey(id), fin, 90 * 86400);
  await store.set(dmgJobKey(id), { v: job.v, ev: part.ev, best: part.best, tries: job.tries, lease: 0, done: true }, 6 * 3600);   // kept a few hours: a template line can be redone by the AI
  await dmgRecentPut(c);
  await dmgFeedPut(fin);
  await dmgQueueDone(id);
  return fin;
}
// ---------- engine work in players' browsers (a host with no engine: LITE=1) ----------
// The fair-play analysis of finished games and the Damage Report's evaluations, done the way move stats are (stats_job):
//  1. engine_job leases one game to one signed-in browser for 90 s, never to one of that game's players, never to an
//     account whose results were thrown out repeatedly (strikes), and never to anyone excluded from that game.
//  2. The browser searches the positions it was given (the same depth as the server's engine) and sends them (engine_submit);
//     every index, move and score is checked (lib/browserjobs.js validate). Anything malformed is refused and counts as a strike.
//  3. A random sample of those positions goes to a second, different account (again not a player). If its scores disagree
//     beyond the tolerance, the first results are thrown out, both accounts get a strike and are kept off that game, and it
//     is queued again. If they agree, the server builds the same data its own engine would have, and runs the usual scoring.
// Browser results only feed the existing signals: a fair-play history entry (marked src 'browser', never used by the live
// forfeit) and, for a Suspicious game, an investigation for admins. They never ban, forfeit, or change a rating or a result.
const BJQ = { fair: 'fbq' }, BJQ_MAX = 300;
const BJ_LEASE = 90e3, BJ_TRIES = 4, BJ_STRIKES = 3, BJ_STRIKE_WINDOW = 3 * 86400e3, BJ_COOLDOWN = 3 * 86400e3;
const bjKey = (kind, id) => `bj:${kind}:${id}`, bjLeaseKey = (kind, id) => `bjl:${kind}:${id}`, bjStrikeKey = (n) => 'bjstrike:' + n.toLowerCase();
const bjDeps = () => module.exports.bjDeps || {};
const bjRnd = (n) => (bjDeps().rnd ? bjDeps().rnd(n) : crypto.randomInt(n));
async function bjStrike(name, why) {
  const k = bjStrikeKey(name), cur = (await store.get(k)) || {}, now = Date.now();
  const at = [...(cur.at || []).filter((t) => now - t < BJ_STRIKE_WINDOW), now].slice(-20);
  const until = at.length >= BJ_STRIKES ? Math.max(cur.until || 0, now + BJ_COOLDOWN) : cur.until || 0;
  await store.set(k, { at, until, why: String(why).slice(0, 80) }, Math.ceil((BJ_STRIKE_WINDOW + BJ_COOLDOWN) / 1000));
}
const bjBlocked = async (name) => { const s = await store.get(bjStrikeKey(name)); return !!(s && s.until > Date.now()); };
// a game no browser can work on: off the queue (a Damage Report card stays as scored from the moves alone)
async function bjDrop(kind, id, giveUp) {
  if (kind === 'fair') await editList(BJQ.fair, (list) => (list.some((x) => x.id === id) ? list.filter((x) => x.id !== id) : list), 14 * 86400);
  else {
    await dmgQueueDone(id);
    const rec = giveUp && (await store.get(dmgKey(id)));
    if (rec && rec.st !== 'd' && rec.st !== 'f') { await store.set(dmgKey(id), { ...rec, st: 'f' }, 90 * 86400); await dmgFeedPut({ ...rec, st: 'f' }); }
  }
  await store.del(bjKey(kind, id)).catch(() => {});
  await store.del(bjLeaseKey(kind, id)).catch(() => {});
}
const bjPlain = (hist) => hist.map((h) => ({ from: h.from, to: h.to, ...(h.promo ? { promo: h.promo } : {}) }));
const bjPlayer = (g, lme) => ['w', 'b'].some((c) => String(g.players[c].name).toLowerCase() === lme);
// the next job for this account + tab, or null
async function bjClaim(me, tab) {
  if (!browserEngine() || (await bjBlocked(me))) return null;
  const lme = me.toLowerCase(), now = Date.now(), hold = await store.get('bjhold:' + lme);
  if (hold && hold.until > now && hold.tab !== tab) return null;                  // one job per account at a time, whatever the tab
  const [dq, fq] = await Promise.all([store.get(DMG.queue), store.get(BJQ.fair)]);
  // the Damage Report first (players are waiting for their card), then the fair-play analysis, oldest first
  const list = [...chatList(dq).filter((x) => x.rt <= now).sort((a, b) => a.rt - b.rt).map((x) => ({ kind: 'dmg', id: x.id })), ...chatList(fq).map((x) => ({ kind: 'fair', id: x.id }))].slice(0, 40);
  if (!list.length) return null;
  const [sts, lss] = await Promise.all([store.getMany(list.map((c) => bjKey(c.kind, c.id))), store.getMany(list.map((c) => bjLeaseKey(c.kind, c.id)))]);
  for (let k = 0; k < list.length; k++) {
    const { kind, id } = list[k], st = sts[k] || { phase: 'scan' }, ls = lss[k];
    if (ls && ls.until > Date.now() && !(ls.by === me && ls.tab === tab)) continue;          // another browser has it
    if ((st.excl || []).includes(lme) || (st.phase === 'verify' && st.by === lme)) continue;  // the re-check is always someone else
    const g = await store.get('game:' + id);
    if (!g || !g.players || !g.players.w || !g.players.b || !Array.isArray(g.hist)) { await bjDrop(kind, id); continue; }
    if (bjPlayer(g, lme)) continue;                                                           // never a game of your own
    if (kind === 'dmg') { const rec = await store.get(dmgKey(id)); if (!rec || rec.st === 'd' || rec.st === 'f') { await bjDrop(kind, id); continue; } }
    const plan = BJ.needOf(kind, g.hist);
    if (!plan.need || !plan.need.length) { await bjDrop(kind, id, true); continue; }
    const claim = { v: ((ls && ls.v) || 0) + 1, by: me, tab, at: Date.now(), until: Date.now() + BJ_LEASE }, ttl = Math.ceil(BJ_LEASE / 1000) + 60;
    if (!(ls ? await store.cas(bjLeaseKey(kind, id), claim, ls.v, ttl) : await store.create(bjLeaseKey(kind, id), claim, ttl))) continue;   // two browsers at once: one gets it
    await store.set('bjhold:' + lme, { kind, id, tab, until: claim.until }, ttl);
    const verify = st.phase === 'verify', own = !verify && st.by === lme && st.part ? st.part : {};
    const need = verify ? st.sample : plan.need.filter((i) => !own[i]);
    return { kind, id, phase: verify ? 'verify' : 'scan', hist: bjPlain(g.hist), need, ...(kind === 'fair' ? { depth: BJ.FAIR_DEPTH, multipv: BJ.FAIR_MULTIPV } : { depth: BJ.DMG_DEPTH }), lease: BJ_LEASE };
  }
  return null;
}
async function bjSave(kind, id, prev, next) {
  next.v = ((prev && prev.v) || 0) + 1;
  if (!(prev ? await store.cas(bjKey(kind, id), next, prev.v, 14 * 86400) : await store.create(bjKey(kind, id), next, 14 * 86400))) fail(409, 'Busy, try again.');
}
// accepted (the re-check agreed): the same data the server's engine would have made, then the usual, engine-free scoring
async function bjAccept(kind, id, g, plan, part, by) {
  if (kind === 'fair') {
    const rows = BJ.fairRows(plan, part, g.mt || null), cache = {};
    for (const r of rows) { const { t, ...row } = r; cache[r.i] = row; }
    await store.set('fan:' + id, { d: BJ.FAIR_DEPTH, rows: cache, src: 'browser', by }, 30 * 86400);
    try { await fairScore(g, rows, 'browser'); } catch (e) { console.error('fair-play scoring failed:', e && e.message); }
  } else {
    const rec = await store.get(dmgKey(id)), rep = Dmg.replay(g.hist);
    if (rec && rep && rec.st !== 'd' && rec.st !== 'f') await damageFinish(id, g, rep, rec, BJ.dmgEval(plan, part), { v: 1, tries: 0 });
  }
  await bjDrop(kind, id);
}
async function bjSubmit(me, tab, kind, id, res) {
  if (kind !== 'fair' && kind !== 'dmg') fail(400, 'No such job.');
  if (!GAME_ID_RE.test(id)) fail(400, 'No such game.');
  const lk = bjLeaseKey(kind, id), ls = await store.get(lk), lme = me.toLowerCase();
  if (!ls || ls.by !== me || ls.tab !== tab || ls.until < Date.now()) fail(409, 'That job is not yours any more.');
  const g = await store.get('game:' + id);
  if (!g || !g.players || bjPlayer(g, lme)) { await store.del(lk).catch(() => {}); fail(409, 'That job is not yours any more.'); }
  const st = await store.get(bjKey(kind, id)), cur = st || { phase: 'scan', excl: [], tries: 0 }, plan = BJ.needOf(kind, g.hist || []);
  if (!plan.need) { await bjDrop(kind, id, true); fail(409, 'That job is not yours any more.'); }
  const verify = cur.phase === 'verify';
  if (verify && cur.by === lme) fail(409, 'That job is not yours any more.');
  const own = !verify && cur.by === lme && cur.part ? cur.part : {};
  const want = verify ? cur.sample : plan.need.filter((i) => !own[i]);
  let got;
  try { got = BJ.validate(kind, plan, res, want); }
  catch (e) {
    if (!e.bad) throw e;
    await bjStrike(me, 'refused: ' + e.message); await store.del(lk).catch(() => {});
    fail(400, 'Refused: ' + e.message);
  }
  if (!verify) {
    const part = { ...own, ...got }, left = plan.need.filter((i) => !part[i]);
    if (left.length) {                                                            // more to come from the same browser: keep its lease
      await bjSave(kind, id, st, { phase: 'scan', by: lme, part, excl: cur.excl || [], tries: cur.tries || 0, at: Date.now() });
      await store.set(lk, { ...ls, v: ls.v + 1, until: Date.now() + BJ_LEASE }, Math.ceil(BJ_LEASE / 1000) + 60);
      await store.set('bjhold:' + lme, { kind, id, tab, until: Date.now() + BJ_LEASE }, Math.ceil(BJ_LEASE / 1000) + 60);
      return { done: false, left: left.length };
    }
    await bjSave(kind, id, st, { phase: 'verify', by: lme, part, sample: BJ.sample(plan.need, bjRnd), excl: cur.excl || [], tries: cur.tries || 0, at: Date.now() });
    await store.del(lk).catch(() => {});
    return { done: false, verify: true };
  }
  if (Object.keys(got).length !== cur.sample.length) { await store.del(lk).catch(() => {}); fail(400, 'Refused: every position of the re-check is needed.'); }
  const off = BJ.disagree(kind, cur.part || {}, got);
  if (off.length) {                                                               // thrown out: queued again, without these two
    await bjStrike(cur.by, 'disagreed with a re-check'); await bjStrike(me, 'disagreed with a re-check');
    const tries = (cur.tries || 0) + 1;
    if (tries >= BJ_TRIES) { await bjDrop(kind, id, true); return { done: false, discarded: true, dropped: true }; }
    await bjSave(kind, id, st, { phase: 'scan', excl: [...new Set([...(cur.excl || []), cur.by, lme])].slice(-30), tries, at: Date.now(), last: { at: Date.now(), off: off.slice(0, 10) } });
    await store.del(lk).catch(() => {});
    return { done: false, discarded: true };
  }
  await bjAccept(kind, id, g, plan, cur.part, [cur.by, lme]);
  return { done: true };
}
function damageTrack(p) { const t = Promise.resolve(p).catch((e) => console.error('damage job failed:', e && e.message)).finally(() => dmgInflight.delete(t)); dmgInflight.add(t); return t; }
const damageLater = async (p) => { const t = damageTrack(p); const bg = later(t); if (bg) await bg; };

// the finished card for the AI to redo when its line was a template (the AI was down)
async function damageRelive(id) {
  const rec = await store.get(dmgKey(id)), job = await store.get(dmgJobKey(id));
  if (!rec || rec.st !== 'd' || rec.src === 'ai' || !job || !job.done) return;
  const g = await store.get('game:' + id), rep = g && Dmg.replay(g.hist);
  if (!rep) return;
  const f = Dmg.buildFacts(g, rep, { ev: job.ev, best: job.best }), sc = Dmg.score(f), card = Dmg.cardOf(g, f, sc);
  const recent = chatList(await store.get(DMG.recent)).filter((x) => x.line !== rec.line);
  const c = await DmgText.commentary(card, f, recent, dmgDeps().ai, { target: dmgTargetOf(await dmgTargets(), f), chat: await dmgChatOf(g) });
  const fresh = { ...rec, llm: (rec.llm || 0) + 1 };
  if (c.src === 'ai') { Object.assign(fresh, { line: c.line, src: 'ai', tpl: null, ltype: 'ai' }); await dmgRecentPut(c); }
  await store.set(dmgKey(id), fresh, 90 * 86400);
  if (c.src === 'ai') await dmgFeedPut(fresh);
}

// pick up unfinished work (at most a couple of games per call), and give the AI another go at template lines
const dmgSweepAt = new Map();                                              // per server: each has its own queue
async function damageSweep() {
  const now = Date.now();
  const sk = store.server();
  if (now - (dmgSweepAt.get(sk) || 0) < 15e3) return;
  dmgSweepAt.set(sk, now);
  const q = chatList(await store.get(DMG.queue)).filter((x) => x.rt <= now).sort((a, b) => a.rt - b.rt).slice(0, 2);
  for (const x of q) await damageRun(x.id);
  const aiOn = DmgText.aiEnabled(dmgDeps().ai);
  if (aiOn && !q.length) {
    const redo = chatList(await store.get(DMG.feed)).find((x) => x.st === 'd' && x.src !== 'ai' && (x.llm || 0) < 3 && now - x.at < 6 * 3600e3);
    if (redo) await damageRelive(redo.id);
  }
}

// the first time on a server: give the last couple of weeks of finished games a card (they are analysed a few at a time)
async function damageBackfill() {
  if (!(await store.create(DMG.backfill, { at: Date.now() }))) return;
  const lb = (await lbGet()) || {}, names = Object.keys(lb).slice(0, 300);
  const raws = names.length ? await store.getMany(names.map((n) => 'games:' + n.toLowerCase())) : [];
  const seen = new Set(), cand = [];
  for (const raw of raws) for (const x of chatList(raw)) {
    if (!x.id || x.color !== 'w' || x.result === 'draw' || seen.has(x.id) || Date.now() - x.at > 14 * 86400e3 || !['checkmate', 'resignation', 'timeout'].includes(x.reason) || (x.moves || 0) < 8) continue;
    seen.add(x.id); cand.push(x);
  }
  cand.sort((a, b) => b.at - a.at);
  for (const x of cand.slice(0, 40)) { const g = await store.get('game:' + x.id); if (g) await damageEnqueue(g); }
}

// players who asked not to be featured (either player in the game is enough)
// players the admin has marked for extra mean commentary (when they are the one who lost)
async function dmgTargets() { const o = await store.get('dmgtarget'); return (o && o.map) || {}; }
const dmgTargetOf = (tg, f) => !!tg[String(f.loser || '').toLowerCase()];
async function dmgOptOut() { const o = await store.get(DMG.opt); return (o && o.map) || {}; }
const dmgShown = (r, opt, lb) => !opt[r.w.toLowerCase()] && !opt[r.b.toLowerCase()] && (!lb || (lb[r.w] && lb[r.b]));

// what the home page shows: the most brutal game of the day (the week if the day is quiet) and a strip of recent one-sided games
function damagePick(rows, now) {
  const dayStart = Math.floor(now / 86400e3) * 86400e3, week = now - 7 * 86400e3;
  const best = (list) => {
    const dom = list.filter((r) => r.kind === 'domination');
    const pool = (dom.some((r) => !r.prov) ? dom.filter((r) => !r.prov) : dom.length ? dom : list.filter((r) => !r.prov).length ? list.filter((r) => !r.prov) : list);
    return pool.slice().sort((a, b) => b.rank - a.rank || b.at - a.at)[0] || null;
  };
  let scope = 'today', headline = best(rows.filter((r) => r.at >= dayStart));
  if (!headline) { scope = 'week'; headline = best(rows.filter((r) => r.at >= week)); }
  if (!headline) { scope = 'earlier'; headline = best(rows); }
  const rest = rows.filter((r) => r !== headline);
  let strip = rest.filter((r) => r.at >= week);
  if (!strip.length) strip = rest;
  strip = strip.sort((a, b) => b.rank - a.rank || b.at - a.at).slice(0, 10);
  return { headline, scope, strip };
}

// share cards and the link page are public (a link preview has no login), so they check everything themselves
const dmgImgCache = new Map();
async function damagePublic(req, res, url) {
  const q = url.searchParams;
  let raw = q.get('p') || (url.pathname.startsWith('/d/') ? decodeURIComponent(url.pathname.slice(3)) : q.get('id') || ''), srv = q.get('s') || '1';
  const m = /^(?:(\d{1,3}|p[0-9a-f]{12})\.)?([A-Z0-9]{5}-[a-z0-9]{1,12})$/.exec(raw);
  const text = (code, type, body, extra) => { if (res.headersSent) return; res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', ...(extra || {}) }); res.end(body); };
  if (!m) return text(404, 'text/plain', 'Not found');
  if (m[1]) srv = m[1];
  const id = m[2];
  return store.inServer(SRV_ID.test(srv) ? srv : '1', async () => {
    const [rec, opt, lb] = await Promise.all([store.get(dmgKey(id)), dmgOptOut(), lbGet()]);
    if (!rec || rec.st === 'q' && !rec.line || !dmgQualifies(rec) || !dmgShown(rec, opt, lb || {})) return text(404, 'text/plain', 'Not found');
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim(), proto = String(req.headers['x-forwarded-proto'] || (/^localhost|^127\./.test(host) ? 'http' : 'https')).split(',')[0];
    const origin = `${proto}://${host}`, sid = store.server(), idq = encodeURIComponent(id);
    if (q.get('r') === 'damage_img' || q.get('r') === 'damage_png') {
      const fmt = q.get('fmt') === 'wide' ? 'wide' : 'portrait', type = q.get('type') === 'svg' ? 'svg' : 'png';
      const k = [sid, id, fmt, type, host, rec.line].join('|');
      let hit = dmgImgCache.get(k);
      if (!hit) {
        const svg = DmgCard.svgOf(rec, fmt, host), png = type === 'png' ? DmgCard.pngOf(svg, DmgCard.FMT[fmt].w) : null;
        hit = png ? { type: 'image/png', body: png } : { type: 'image/svg+xml', body: svg };
        dmgImgCache.set(k, hit); if (dmgImgCache.size > 80) dmgImgCache.delete(dmgImgCache.keys().next().value);
      }
      const dl = q.get('dl') ? { 'Content-Disposition': `attachment; filename="damage-report-${id}-${fmt}.${hit.type === 'image/png' ? 'png' : 'svg'}"` } : {};
      return text(200, hit.type, hit.body, { 'Cache-Control': 'public, max-age=3600', ...dl });
    }
    // the link page: the preview text and picture, then straight on to the replay
    const e = DmgCard.esc, who = `${rec.w} ${rec.result === 'w' ? '1–0' : '0–1'} ${rec.b}`;
    const title = `The Damage Report: ${who}`, img = `${origin}/api?r=damage_img&fmt=wide&s=${sid}&id=${idq}`, target = `${origin}/?archive=${idq}`;
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)}</title>
<meta property="og:type" content="website"><meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(rec.line)}"><meta property="og:image" content="${e(img)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${e(title)}"><meta name="twitter:description" content="${e(rec.line)}"><meta name="twitter:image" content="${e(img)}">
<meta name="robots" content="noindex"><meta http-equiv="refresh" content="1;url=${e(target)}"><style>body{margin:0;background:#1b1a18;color:#f2f1ec;font:16px system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;text-align:center;padding:16px}img{max-width:min(100%,640px);border-radius:10px}a{color:#9fd0f0}</style></head>
<body><div><img src="${e(img)}" alt="${e(rec.line)}"><p>${e(rec.line)}</p><p><a href="${e(target)}">Watch the replay</a></p></div></body></html>`;
    return text(200, 'text/html; charset=utf-8', html, { 'Cache-Control': 'public, max-age=300' });
  });
}

// ---------- rivalries ----------
const rivSeasonKey = (a, b) => 'rivseason:' + [a.toLowerCase(), b.toLowerCase()].sort().join('|');
function rivCtx(u, lb, onlineRaw, live, now) {
  const people = new Map(Object.entries(lb || {}).map(([n, x]) => [n.toLowerCase(), { name: n, ratings: x.ratings || R.summary(x) }]));
  const on = new Set(onlineList(onlineRaw, null, (live || []).filter((g) => now - g.ts < LIVE_TTL), u.name, now).filter((p) => p.st !== 'offline').map((p) => p.name.toLowerCase()));
  const playing = new Set((live || []).filter((g) => now - g.ts < LIVE_TTL).flatMap((g) => [g.w.name.toLowerCase(), g.b.name.toLowerCase()]));
  return { people, on, playing, myRatings: R.summary(u) };
}
function rivCard(games, ctx, now) {
  const last = games[games.length - 1], k = last.opp.toLowerCase(), p = ctx.people.get(k);
  const s = Riv.summary(p ? p.name : last.opp, games, now), mine = ctx.myRatings[s.cat], theirs = p && p.ratings[s.cat];
  return {
    ...s,
    available: !!p,                                   // deleted, or moved to another server: the history stays, no rematch
    online: ctx.on.has(k), playing: ctx.playing.has(k),
    rating: theirs ? { r: theirs.r, prov: !!theirs.prov } : null, myRating: mine ? { r: mine.r, prov: !!mine.prov } : null,
  };
}

// a rival who is not on this server: moved to another one (the account exists) or really deleted
async function rivAway(card) {
  if (!card || card.available) return card;
  const t = await getUser(card.name).catch(() => null);
  if (t) card.away = true;
  return card;
}

// ---------- deleting your own chat messages ----------
// Removes message `id` from the chat list at `key` when it is yours (an admin may delete any). Returns false if it was not there.
async function dropOwnMessage(key, id, u, nameField, admin) {
  id = String(id || '').slice(0, 16);
  let found = false;
  await editList(key, (list) => {
    const m = list.find((x) => x.id === id);
    if (!m) return list;
    if (m[nameField] !== u.name && !admin) fail(403, 'You can only delete your own messages.');
    found = true;
    return list.filter((x) => x.id !== id);
  });
  return found;
}

// ---------- routes ----------
// ---------- puzzle trainer (Lichess puzzles from the local index; lib/puzzles.js, lib/puzzleai.js) ----------
// Progress lives in one document per player, 'pz:<name>' (rating, per-theme results, recent puzzles, mistakes). The solution of a
// puzzle never leaves the server until the player has solved it or asked to see it.
const pzKey = (u) => 'pz:' + u.name.toLowerCase();
async function pzEdit(u, fn) {
  const key = pzKey(u);
  for (let i = 0; i < 6; i++) {
    const raw = await store.get(key), p = raw ? { ...PZ.newProgress(), ...raw } : PZ.newProgress(), prevV = raw ? raw.v || 0 : null;
    const out = fn(p);
    if (out && out.noWrite) return { p, out };
    p.v = (prevV || 0) + 1;
    const ok = raw == null ? (await store.create(key, p)) || (i > 0 && (await store.set(key, p), true)) : await store.cas(key, p, prevV);
    if (ok) return { p, out };
  }
  fail(503, 'Busy, try again.');
}
const pzNeed = () => PZ.ready().catch(() => fail(503, 'The puzzle index is not installed on this server (data/puzzles.tsv.gz).'));
const pzRow = (id) => { const r = PZ.load().byId.get(String(id || '')); if (!r) fail(404, 'No such puzzle.'); return r; };
const pzFinished = (p, id) => !!(p.cur && p.cur.id === id && (p.cur.done || p.cur.gaveUp));
const pzAiHits = new Map();
const pzExplained = new Map();
function pzAiLimit(name, max = 20, span = 3600e3) {
  const now = Date.now(), hits = (pzAiHits.get(name) || []).filter((t) => now - t < span);
  if (hits.length >= max) return false;
  hits.push(now); pzAiHits.set(name, hits); return true;
}
// the board of daily streaks: { v, rows: { lowercase name: { n, cur, last, saves } } }, one small write per player per day
async function dailyBoardAdd(u, d) {
  for (let i = 0; i < 5; i++) {
    const raw = await store.get('pzday'), rows = { ...((raw && raw.rows) || {}), [u.name.toLowerCase()]: { n: u.name, cur: d.cur, last: d.last, saves: d.saves } };
    for (const k of Object.keys(rows)) if (DP.gap(rows[k].last, d.last) > DP.MAX_SAVES + 2) delete rows[k];      // over: no longer shown to anyone
    const next = { v: ((raw && raw.v) || 0) + 1, rows };
    if (raw ? await store.cas('pzday', next, raw.v) : await store.create('pzday', next)) return;
  }
}
let pzMetaCache = null;
const pzMeta = async () => {
  if (pzMetaCache) return pzMetaCache;
  let d; try { d = await PZ.meta(); } catch { fail(503, 'The puzzle index is not installed on this server (data/puzzles.tsv.gz).'); }
  return (pzMetaCache = {
    total: d.total, popular: PZ.POPULAR.filter((t) => d.counts[t]),
    themes: PZ.THEMES.filter((t) => d.counts[t.id]).map((t) => ({ id: t.id, label: t.label, group: t.group, meaning: t.meaning, n: d.counts[t.id] })),
    bands: Object.entries(PZ.BANDS).map(([id, b]) => ({ id, label: b.label, min: b.min, max: b.max, n: d.bands[id] })),
    credit: 'Puzzles from the Lichess puzzle database (CC0), https://database.lichess.org/#puzzles',
  });
};
const pzSummary = (p) => {
  const days = Object.keys(p.days).sort().slice(-14).map((d) => ({ d, n: p.days[d].n, ok: p.days[d].ok }));
  const themes = Object.entries(p.themes).map(([id, x]) => ({ id, label: PZ.labelOf(id), n: x.n, ok: x.ok, rate: x.n ? x.ok / x.n : 0 })).filter((x) => x.n >= 2).sort((a, b) => a.rate - b.rate || b.n - a.n);
  const last = p.hist.slice(-20), prev = p.hist.slice(-40, -20), rate = (a) => (a.length ? a.filter((x) => x.ok).length / a.length : null);
  const step = Math.max(1, Math.ceil(p.rhist.length / 60));
  return {
    rating: p.rating, n: p.n, solved: p.ok, accuracy: p.n ? p.ok / p.n : null, avgMs: p.msN ? Math.round(p.ms / p.msN) : null,
    rhist: p.rhist.filter((_, i) => i % step === 0 || i === p.rhist.length - 1), days, themes,
    weak: PZ.weakThemes(p, 3).map((x) => ({ id: x.id, label: PZ.labelOf(x.id), n: x.n, rate: x.rate })),
    misses: p.miss.slice(0, 8).map((m) => ({ id: m.id, t: m.t, rating: m.r, themes: m.th.map((t) => ({ id: t, label: PZ.labelOf(t) })) })),
    recent: { rate: rate(last), before: rate(prev), n: last.length },
  };
};

const routes = {
  async signup(req, body) { return signup(body); },
  // Someone without a code asks to join (kind 'join'), or asks for a server of their own (kind 'server'). An admin decides.
  async access_request(req, body) {
    if (body.website) return { ok: true };                                      // a hidden field only bots fill in
    const email = String(body.email || '').trim().toLowerCase(), kind = body.kind === 'server' ? 'server' : 'join';
    if (!EMAIL_RE.test(email) || email.length > 254) fail(400, 'Enter a valid email address.');
    const name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 40), note = String(body.note || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const sname = String(body.serverName || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!name) fail(400, 'Tell us who you are.');
    if (kind === 'server' && !sname) fail(400, 'Give the server a name.');
    if (await store.get(ekey(email))) fail(409, 'That email already has an account. Log in instead.');
    if (await store.get('areq:ok:' + email)) return { ok: true, approved: true };
    if (!(await store.create('areq:rl:' + email, 1, 600))) fail(429, 'You already asked a moment ago. Give it a few minutes.');
    const list = chatList(await store.get('areq:list'));
    if (list.filter((x) => x.status === 'open').length >= 200) fail(503, 'Too many requests right now. Try again later.');
    const id = crypto.randomUUID().slice(0, 8), rec = { id, email, name, note, kind, serverName: kind === 'server' ? sname : '', status: 'open', at: Date.now() };
    await store.set('areq:' + id, rec, 90 * 86400);
    await editList('areq:list', (l) => [{ id, status: 'open', at: rec.at }, ...l.filter((x) => x.id !== id)].slice(0, 300), 90 * 86400);
    return { ok: true };
  },
  async admin_access_list(req) {
    await needAdmin(req);
    const ids = chatList(await store.get('areq:list')).slice(0, 60), raws = ids.length ? await store.getMany(ids.map((x) => 'areq:' + x.id)) : [];
    return { ok: true, items: raws.filter(Boolean).sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || b.at - a.at).slice(0, 40) };
  },
  // approve (choose the server, or for a server request choose its name) or deny
  async admin_access_decide(req, body) {
    const a = await needAdmin(req), id = String(body.id || '');
    const r = await store.get('areq:' + id);
    if (!r) fail(404, 'No such request.');
    if (r.status !== 'open') return { ok: true, already: r.status };
    const servers = await getServers(), fin = (x) => store.set('areq:' + id, { ...r, ...x, by: a.name, decidedAt: Date.now() }, 90 * 86400);
    if (body.act === 'deny') { await fin({ status: 'denied' }); return { ok: true }; }
    if (body.act !== 'approve') fail(400, 'Unknown action.');
    let srv;
    if (r.kind === 'server') {
      const name = String(body.serverName || r.serverName || '').replace(/\s+/g, ' ').trim().slice(0, 30);
      if (!name) fail(400, 'Give the server a name.');
      for (let i = 0; i < 5 && !srv; i++) {
        const cur = await getServers(), nid = String(cur.next || cur.list.length + 1);
        const made = { id: nid, name, code: newServerCode() };
        if (await saveServers(cur, { v: (cur.v || 0) + 1, next: +nid + 1, list: [...cur.list, made] })) srv = made;
      }
      if (!srv) fail(409, 'Busy. Try again.');
    } else {
      srv = servers.list.find((x) => x.id === String(body.server));
      if (!srv) fail(400, 'Pick a server.');
    }
    await store.set('areq:ok:' + r.email, { srv: srv.id, at: Date.now() }, 60 * 86400);
    await fin({ status: 'approved', server: srv.id, serverName: srv.name });
    let mailed = false;
    if (mailOn()) {
      try { await sendMail(r.email, 'You can join Chess', `Hi ${r.name},\n\n` + (r.kind === 'server' ? `Your server "${srv.name}" is ready. Sign up here with this email address:\n${appUrl()}/?join=${srv.code}\n\nShare that link (or the code ${srv.code}) with the people you want to play with.` : `You've been added to ${srv.name}. Sign up here with this email address, no code needed:\n${appUrl()}/`)); mailed = true; } catch (e) { console.error('access mail failed:', e.message); }
    }
    return { ok: true, server: { id: srv.id, name: srv.name, code: srv.code || null }, mailed, link: srv.code ? `${appUrl()}/?join=${srv.code}` : appUrl() + '/' };
  },
  async login(req, body) { return login(body); },
  async resume(req, body) { return resume(body); },
  async recover(req, body) { return recover(body); },
  async forgot(req, body) { return forgot(body); },
  async reset_password(req, body) { return resetWithToken(body); },
  async signin_link(req, body) { return useSigninLink(body); },
  async recovery_new(req) {
    const u = await auth(req);
    const recovery = newRecovery(u);
    await saveUser(u);
    return { recovery };
  },

  async me(req) {
    const now = Date.now(), lname = hname(req);
    const [u, inboxRaw, outboxRaw, lb, chat, live, ann, onlineRaw, resIn, resOut, clonesRaw, servers, toursRaw, goldRaw] = await Promise.all([
      auth(req), store.get('inbox:' + lname), store.get('outbox:' + lname), lbGet(),
      store.get('chat:lobby'), store.get('live'), store.get('announce'), store.get('online'),
      store.get('results:' + lname), store.get('resultsout:' + lname), store.get(clonesKey(lname)), getServers(), store.get('tours'),
      Date.now() < GOLD_UNTIL ? store.get(GOLD_KEY) : null,
    ]);
    const offNow = await featOff();
    // tournament matches waiting for me (only tournaments I play in, still running)
    const tourNext = await tourNextFor(u.name, toursRaw, now);
    { const bg = later(wcTick().catch((e) => console.error('world championship tick failed:', e && e.message))); if (bg) await bg; }
    const wcd = await wcGet().catch(() => WC.fresh());
    const liveP = withTurns((live || []).filter((g) => now - g.ts < LIVE_TTL));   // runs alongside markOnline
    const bgo = later(markOnline(u, 'lobby', onlineRaw)); if (bgo) await bgo;
    { const bg = later(goldJoin(u, goldRaw).catch((e) => console.error('gold name failed:', e && e.message))); if (bg) await bg; }
    const [liveNow, mine] = await Promise.all([liveP, curGames(u.name, now, live).catch(() => [])]);
    const inbox = chatList(inboxRaw).filter((c) => now - c.ts < CHALLENGE_TTL);
    let outbox = outboxRaw;
    if (outbox && outbox.status === 'pending' && now - outbox.ts > CHALLENGE_TTL) outbox = null;
    const rows = Object.entries(lb || {}).map(([name, st]) => ({ name, placing: !!st.placing, ratings: st.ratings || R.summary(st), w: st.w || 0, l: st.l || 0, d: st.d || 0, ban: lbBan(lb, name) }));
    const leaderboards = {};
    for (const c of R.CATS)
      leaderboards[c] = rows.filter((x) => x.ratings[c].n > 0)          // only players with rated games in this time control
        .map((x) => { const rc = { ...x.ratings[c], prov: x.ratings[c].prov || !!x.placing }, idle = !rc.prov && rc.last && now - rc.last > LB_IDLE; return { name: x.name, r: rc.r, prov: rc.prov, n: rc.n, ...(idle ? { idle: true } : {}), ...(x.ban ? { banned: true } : {}) }; })
        .sort((x, y) => (!!x.banned - !!y.banned) || (lbGroup(x) - lbGroup(y)) || (y.r - x.r) || (y.n - x.n)).slice(0, 25);   // banned players last whatever their rating; then ranked, inactive (no rated game in this time control for LB_IDLE: you keep your rating, not your place, so you can't sit on a spot), provisional ones (rating not settled yet, ~10 games) below everyone ranked, so a new account can't top the board off one or two wins; then by rating; games played only breaks ties
    return {
      user: { ...pub(u), ...(srvOutOf(u) ? { outUntil: srvOutOf(u) } : {}), banUntil: u.banUntil && u.banUntil > Date.now() ? u.banUntil : 0, avAt: u.avAt || 0, dmgHide: !!u.hideDamage, dmgOut: !!u.dmgOptOut, admin: !!u.admin, muted: !!u.muted, boost: !!u.boost, srvName: u.admin && servers.list.length > 1 ? serverName(servers, srvOf(u)) : '', srvPaused: !!(servers.list.find((x) => x.id === srvOf(u)) || {}).paused, owner: !u.admin && ownsSrv(u, servers), crown: !u.admin && ownsSrv(u, servers) && (servers.list.find((x) => x.id === srvOf(u)) || {}).hand ? serverName(servers, srvOf(u)) : '', helper: !u.admin && helpsSrv(u, servers), chatLock: !!(servers.list.find((x) => x.id === srvOf(u)) || {}).chatLock && !u.admin && !ownsSrv(u, servers) && !helpsSrv(u, servers), srvOpts: srvAllowed(u, servers).length > 1 ? srvAllowed(u, servers).map((x) => ({ id: x.id, name: x.name })) : [] },   // admins only: players aren't told about servers
      inbox, outbox, leaderboards, wc: wcBrief(wcd), gold: goldList(u, goldRaw),
      chat: chatList(chat).slice(-50),
      live: liveNow,
      mine,                                 // my unfinished online games: the main page's "Your games" card
      announce: ann && ann.text ? ann.text : '',
      online: onlineList(onlineRaw, lb, live, u.name, now),
      ...(offNow.length ? { off: offNow } : {}), ...(liveStrikes(u, now).length ? { strikes: liveStrikes(u, now).length, banUntil: tourBan(u, now) || null } : {}), ...(BW.level() > 1 ? { slow: BW.level() } : {}), ...(u.admin && BW.view().warn ? { bw: BW.view() } : {}),   // near the host's monthly data cap (lib/bw.js): pages check in less often; admins are told
      // pass & play results waiting for my answer (without the move list), and answers to the ones I sent
      results: chatList(resIn).filter((x) => now - x.ts < RESULT_TTL * 1000).map(({ hist, moves, ...x }) => ({ ...x, n: hist.length })),
      resultsOut: chatList(resOut).filter((x) => x.status !== 'pending'),
      // people who played my clone
      clones: chatList(clonesRaw).filter((x) => !x.seen && now - x.ts < CLONE_TTL * 1000).map(({ gids, day, pinged, seen, ...x }) => x),
      tourNext,
      // tournaments open for sign-ups that I haven't joined: invitations on the main page
      tourOpen: chatList(toursRaw).filter((x) => x.phase === 'signup' && !(x.players || []).includes(u.name) && x.n < x.max)
        .slice(0, 5).map(({ id, name, by, n, max, kind, tc, poll, startAt }) => ({ id, name, by, n, max, kind, tc, poll, startAt })),
      // the main page's Tournaments card: what's open or running, and the ones that just finished
      tours: chatList(toursRaw).filter((x) => x.phase !== 'done' || now - (x.ended || 0) < 3 * 86400e3)
        .sort((a, b) => ({ signup: 1, groups: 0, ko: 0, done: 2 })[a.phase] - ({ signup: 1, groups: 0, ko: 0, done: 2 })[b.phase] || b.created - a.created).slice(0, 6)
        .map(({ players, ...x }) => ({ ...x, in: (players || []).includes(u.name) })),
    };
  },

  config() {
    // ICE servers for voice calls: a public STUN server, plus an optional TURN relay if configured
    const ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
    if (process.env.TURN_URL) ice.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USER || '', credential: process.env.TURN_PASS || '' });
    else ice.push({ urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' });  // public best-effort relay
    return { ...RT.config(), ice, mail: mailOn() || !store.persistent };
  },

  // ---------- in-game chat (players write, spectators read) ----------
  async game_chat(req, body) {
    const code = String(body.code || '').toUpperCase();
    const [u, raw, room] = await Promise.all([authFast(req), store.get('gchat:' + code), store.get(rkey(code))]);
    await privateGate(room, u);
    gameChatGate(room, u);
    if (anonLive(room)) return { msgs: [], off: 'anon' };
    return { msgs: chatList(raw).slice(-100) };
  },
  async game_chat_send(req, body) {
    const code = String(body.code || '').toUpperCase();
    const [u, room] = await Promise.all([auth(req), roomFor(code)]);
    const seat = seatOf(room, u.name);                        // 'w' / 'b' / 's' (spectator: shown as such)
    await privateGate(room, u);
    gameChatGate(room, u);
    anonOff(room, 'Chat');
    if (u.muted) fail(403, 'You are muted.');
    if (seat === 's') { const fresh = await store.get(rkey(room.code)); if (fresh && suSilenced(fresh, u.name)) fail(403, 'You were told to SHUT UP in this game. You can keep watching.'); }   // never from the instance's cache
    const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text) fail(400, 'Type a message first.');
    chatThrottle('g:' + u.name.toLowerCase());
    const now = Date.now();
    const msg = { id: crypto.randomUUID().slice(0, 8), n: u.name, s: seat, t: text, ts: now };
    await editChat('gchat:' + room.code, (list, k) => { msg.k = k; return [...list, msg].slice(-100); }, ROOM_TTL);
    // the push is best-effort; the game heartbeat also reports the newest message number so nobody misses one
    await Promise.all([store.set('gchatn:' + room.code, { k: msg.k }, ROOM_TTL), gchatPush(room, msg)]);
    await mentionLater(u, text, { kind: 'game', code: room.code, title: room.tour ? room.tour.name : '' });
    return { ok: true, msg };
  },

  // ---------- camera: video-only WebRTC between the two players. The server only relays the handshake, privately. ----------
  // Nothing is relayed to the room channel. Players talk to each other; a spectator can only ask a player to send video (watch), answer and send ICE.
  async cam_signal(req, body) {
    const code = String(body.code || '').toUpperCase();
    const [u, room] = await Promise.all([authFast(req), roomFor(code)]);
    await privateGate(room, u);
    anonOff(room, 'Video');
    const seat = seatOf(room, u.name), to = String(body.to || '').slice(0, 16).toLowerCase();
    if (!CAM_TYPES.includes(body.t) && !CAM_SPEC_TYPES.includes(body.t)) fail(400, 'Bad signal.');
    let oppSeat;
    if (seat === 'w' || seat === 'b') {
      if (to) {                                                              // a player answering a spectator who asked to watch
        if (!['offer', 'ice', 'poke'].includes(body.t)) fail(400, 'Bad signal.');
        if (!(await store.get('camwatch:' + room.code + ':' + to))) fail(403, 'They are not watching.');
        oppSeat = { name: to };
      } else {
        if (!CAM_TYPES.includes(body.t)) fail(400, 'Bad signal.');
        oppSeat = room.players[seat === 'w' ? 'b' : 'w'];
        if (!oppSeat) fail(409, 'Waiting for your opponent.');
      }
    } else {                                                                 // a spectator: only watch / unwatch / answer / ice, only to a player of this game
      if (!CAM_SPEC_TYPES.includes(body.t)) fail(403, 'Spectators can only watch.');
      oppSeat = ['w', 'b'].map((c) => room.players[c]).find((x) => x && x.name.toLowerCase() === to);
      if (!oppSeat) fail(403, 'Video comes only from the players of this game.');
      if (body.t === 'watch') await store.set('camwatch:' + room.code + ':' + u.name.toLowerCase(), 1, 90);
      if (body.t === 'unwatch') await store.del('camwatch:' + room.code + ':' + u.name.toLowerCase());
    }
    const d = body.d == null ? null : body.d;
    if (d && JSON.stringify(d).length > 12000) fail(413, 'Signal too large.');
    camThrottle(u.name);
    const opp = await getUser(oppSeat.name);
    if (!opp) fail(404, 'No such player.');
    const s = (x, n) => (x == null ? undefined : String(x).slice(0, n));
    const sig = { why: 'cam', id: crypto.randomUUID().slice(0, 10), code: room.code, f: u.name, t: body.t, d, fc: s(body.fc, 40), tc: s(body.tc, 40), n: +body.n || 0, q: +body.q || 0, on: !!body.on, ts: Date.now() };
    // also kept for a minute for the other side to fetch (cam_poll): if live push is down, the handshake still arrives
    await Promise.all([RT.publish(RT.userTopic(opp), 'ping', sig), editList('camq:' + opp.name.toLowerCase() + ':' + (body.t === 'watch' || body.t === 'unwatch' ? '_w' : u.name.toLowerCase()), (l) => [...l.filter((x) => sig.ts - x.ts < 60e3), sig].slice(-40), 90).catch(() => {})]);
    return { ok: true };
  },
  // video handshake messages waiting for me (only asked while live push is down)
  async cam_poll(req, body) {
    const u = await authFast(req), me = u.name.toLowerCase(), out = [];
    const from = [...new Set((Array.isArray(body.from) ? body.from : []).slice(0, 10).map((x) => String(x).slice(0, 16).toLowerCase()))];
    await Promise.all(from.map(async (f) => {                                  // one queue per sender, so two senders never clash
      const key = 'camq:' + me + ':' + f;
      if (!chatList(await store.get(key)).length) return;
      let got = [];
      await editList(key, (l) => { got = l; return []; }, 90).catch(() => {});
      out.push(...got);
    }));
    return { sigs: out.filter((x) => Date.now() - x.ts < 60e3).sort((a, b) => a.ts - b.ts) };
  },

  // ---------- voice call signalling: relays the WebRTC handshake between the two players ----------
  async rtc_signal(req, body) {
    const code = String(body.code || '').toUpperCase();
    const [u, room] = await Promise.all([authFast(req), roomFor(code)]);
    await privateGate(room, u);
    anonOff(room, 'Video');
    if (!['who', 'here', 'join', 'leave', 'offer', 'answer', 'ice'].includes(body.t)) fail(400, 'Bad signal.');
    const d = body.d == null ? null : body.d;
    if (d && JSON.stringify(d).length > 20000) fail(413, 'Signal too large.');
    const to = body.to ? String(body.to).slice(0, 16) : null;
    await RT.publish('room:' + room.code, 'r', { f: u.name, s: seatOf(room, u.name), to, t: body.t, d });
    return { ok: true };
  },

  // Production self-test. Touches only a temporary "diag:" key, which it deletes.
  async health() {
    const ms = (t) => Math.round((performance.now() - t) * 10) / 10;
    const ctx = globalThis[Symbol.for('@vercel/request-context')], c = ctx && ctx.get && ctx.get();
    const out = { storage: store.persistent ? 'supabase' : 'memory', push: RT.mode, region: process.env.VERCEL_REGION || null, waitUntil: !!(c && c.waitUntil), casBroken: !!store.casBroken };
    const k = 'diag:' + crypto.randomUUID().slice(0, 8);
    try {
      let t = performance.now(); out.insert = await store.create(k, { v: 1 }, 120); out.insertMs = ms(t);
      t = performance.now(); out.casWithRightVersion = await store.cas(k, { v: 2 }, 1, 120); out.casMs = ms(t);
      out.casWithWrongVersion = await store.cas(k, { v: 3 }, 1, 120);
      t = performance.now(); const back = await store.get(k); out.readMs = ms(t); out.readBack = back && back.v;
      out.casWorks = out.casWithRightVersion === true && out.casWithWrongVersion === false && out.readBack === 2;
      await store.del(k);
      const live = await store.get('live'); out.liveGamesListed = Array.isArray(live) ? live.length : 0;
      t = performance.now(); out.pushStatus = await RT.publish('diag', 'm', {}); out.pushMs = ms(t);
    } catch (e) { out.error = e.message; }
    return out;
  },
  perf() { if (!process.env.PERF) fail(404, 'Unknown route.'); return { log: perfLog.splice(0), rt: RT.stats() }; },

  async profile(req, body) {
    const name = String(body.name || '').trim();
    const [me, t] = await Promise.all([auth(req), peerUser(name)]);
    if (!t) fail(404, 'No player with that name.');
    const ratings = {};
    for (const c of R.CATS) {
      const rec = R.ratingOf(t, c);
      ratings[c] = { ...R.show(rec), rd: Math.round(rec.rd), peak: rec.peak || Math.round(rec.r), w: rec.w || 0, l: rec.l || 0, d: rec.d || 0, hist: rec.hist || [] };
    }
    const [st, sbk, kd] = await Promise.all([streakOf(t.name), store.get(sbkKey(t.name)), store.get(KING_KEY)]);
    const kn = t.name.toLowerCase(), crown = kd && kd.king && kd.king.name.toLowerCase() === kn ? kd.king : null;
    const king = kd ? { crown, slayer: (kd.slayers || {})[kn] || null, reigns: (kd.hist || []).filter((h) => h.name.toLowerCase() === kn).slice(0, 5) } : null;
    const cyc = Cyc.record30(await cycDoc(), t.name, Date.now());
    const freps = t.name === me.name ? [] : await farmReports(t.name);
    return { name: t.name, farmRep: t.name === me.name ? null : { mine: freps.some((x) => x.by === me.name), n: freps.length, need: FARM_VOTES }, placing: (await placingNow(t)) ? { n: Place.view(t).n, of: Place.GAMES, again: !!(t.place && t.place.again) } : null, placeGiven: t.placeGiven || 0, cycle: cyc.owed ? cyc : null, hunt: SH.breakerStats(chatList(sbk)), king, joined: t.created || null, w: t.w || 0, l: t.l || 0, d: t.d || 0, ratings,
      streak: { cur: st.cur, best: st.best, bestTs: st.bestTs || null, w: st.w, l: st.l, d: st.d, n: st.n, rate: st.rate, ms: st.ms, tier: Streaks.tierOf(st.cur), bestTier: Streaks.tierOf(st.best), next: Streaks.nextMilestone(st.cur), partial: !!st.partial },
      ...(me.name === t.name ? { recovery: !!t.recovery } : {}) };
  },

  // A player's game archive: one summary row per finished game, newest first (filtering and sorting happen in the browser).
  async games(req, body) {
    const name = String(body.name || '').trim();
    if (!NAME_RE.test(name)) fail(400, 'No player with that name.');
    const [u, raw] = await Promise.all([authFast(req), store.get('games:' + name.toLowerCase())]);
    return { name, games: chatList(raw).filter((x) => !x.priv || name.toLowerCase() === u.name.toLowerCase()) };   // private-room games only show on your own list
  },
  // Your 2026, wrapped (lib/wrapped.js): opens by itself the first time a player is on the home page in 2027, and never again.
  // seen: it has just opened. preview: an admin looking at their own, any day, as often as they like (it marks nothing).
  async wrapped(req, body) {
    const u = await auth(req), pre = !!body.preview, k = `wrap:${Wrap.YEAR}:${u.name.toLowerCase()}`, one = (fn) => store.inServer('1', fn);   // one mark per account, whichever server they are on
    if (pre && !u.admin) fail(403, 'Admins only.');
    if (body.seen) { if (!pre && Wrap.due(body.tz)) await one(() => store.create(k, { at: Date.now() })); return {}; }
    if (!pre && ((await featOff()).includes('wrapped') || !Wrap.due(body.tz))) return { wait: true };
    if (!pre && await one(() => store.get(k))) return { done: true };
    const rows = chatList(await store.get('games:' + u.name.toLowerCase())), ids = Wrap.pick(rows, body.tz).map((x) => x.id).filter(Boolean), recs = {};
    if (ids.length >= Wrap.MIN_GAMES) for (let i = 0; i < ids.length; i += 60) {                        // only the parts it needs, a few games at a time
      const part = ids.slice(i, i + 60), keys = part.map((x) => 'game:' + x), [h, mt, ck] = await Promise.all(['hist', 'mt', 'ck'].map((f) => store.getMany(keys, f)));
      part.forEach((id, j) => { if (h[j]) recs[id] = { hist: h[j], mt: mt[j], ck: ck[j] }; });
      await new Promise((r) => setImmediate(r));
    }
    const w = Wrap.build(rows, recs, { tz: body.tz, name: u.name, cap: ARCHIVE_MAX });
    return w ? { wrap: w } : { done: true, few: true };
  },
  // One archived game, for replay and analysis. Read-only: never touches rooms, ratings or accounts.
  async game_get(req, body) {
    const id = String(body.id || '');
    if (!GAME_ID_RE.test(id)) fail(400, 'That is not a game link.');
    const [u, g] = await Promise.all([authFast(req), store.get('game:' + id)]);
    if (!g) fail(404, 'That game is not in the archive.');
    if (g.lounge && !(await canSeePrivate(g.lounge, g, u))) fail(404, 'That game is not in the archive.');
    return { game: g };
  },

  // A player's recent archived games with their moves, in one call: the input for "Play against a style"
  // (the profile is built in the browser). Moves go as one UCI string per game to keep the response small.
  async style_games(req, body) {
    const [me, t] = await Promise.all([authFast(req), peerUser(String(body.name || '').trim())]);
    if (!t) fail(404, 'No player with that name.');
    const n = Math.max(1, Math.min(STYLE_MAX, +body.n || STYLE_MAX));
    const all = chatList(await store.get('games:' + t.name.toLowerCase())).filter((x) => x.id && (!x.priv || t.name === me.name));   // private-room games: only your own
    const rows = all.filter((x) => x.moves >= 2).slice(0, n);
    const recs = rows.length ? await store.getMany(rows.map((x) => 'game:' + x.id)) : [];
    const games = [];
    rows.forEach((x, i) => {
      const g = recs[i];
      if (!g || !Array.isArray(g.hist) || !g.players || !g.players[x.color]) return;
      const opp = other(x.color);
      games.push({ id: g.id, color: x.color, result: g.result, reason: g.reason, tc: g.tc || null, cat: g.cat, at: g.endedAt,
        moves: g.hist.map((h) => Chess.sqName(h.from) + Chess.sqName(h.to) + (h.promo ? h.promo.toLowerCase() : '')).join(' '),
        mt: g.mt || null, ck: g.ck || null, eco: g.eco || null, opening: g.opening || null,
        elo: g.ratings ? g.ratings[x.color].before : g.players[x.color].elo, opp: g.players[opp] ? g.players[opp].name : '?',
        oppElo: g.ratings ? g.ratings[opp].before : g.players[opp] && g.players[opp].elo });
    });
    return { name: t.name, games, total: all.length };
  },

  // Cheap poll (3 parallel reads) for challenge state; the lobby calls it about once a second.
  async ping(req) {
    const now = Date.now(), lname = hname(req);
    const [u, inboxRaw, outboxRaw] = await Promise.all([auth(req), store.get('inbox:' + lname), store.get('outbox:' + lname)]);
    const inbox = chatList(inboxRaw).filter((c) => now - c.ts < CHALLENGE_TTL);
    let outbox = outboxRaw;
    if (outbox && outbox.status === 'pending' && now - outbox.ts > CHALLENGE_TTL) outbox = null;
    return { inbox, outbox, muted: !!u.muted };
  },

  async create(req, body) {
    const u = await auth(req), now = Date.now();
    await needNoDuty(u);
    const color = body.color === 'w' || body.color === 'b' ? body.color : Math.random() < 0.5 ? 'w' : 'b';
    const players = { w: null, b: null };
    players[color] = seatInfo(u, R.category(cleanTc(body.tc)));
    const room = await makeRoom(players, body.tc, now, body.match);
    return { code: room.code, snap: snapshot(room, u.name, now, { w: now, b: 0, spec: {} }) };
  },

  async join(req, body) {
    const now = Date.now();
    const u = await auth(req);
    { const r0 = await roomFor(String(body.code || '').toUpperCase()).catch(() => null); if (r0 && !r0.anon && !r0.place && !r0.tour && seatOf(r0, u.name) === 's' && !(r0.players.w && r0.players.b)) await needNoDuty(u); }   // taking an open seat is a rated game
    { const r0 = await roomFor(String(body.code || '').toUpperCase()).catch(() => null); await privateGate(r0, u);
      if (r0 && !r0.guest && !r0.tour && seatOf(r0, u.name) === 's' && !(r0.players.w && r0.players.b) && (r0.players.w || r0.players.b)) await outPeer((r0.players.w || r0.players.b).name); }   // whoever made the game
    const { room, result } = await mutateRoom(body.code, (room) => {
      if (seatOf(room, u.name) !== 's') return { noWrite: true };
      if (room.aborted && !(room.players.w && room.players.b)) fail(404, 'That game was cancelled.');
      const c = !room.players.w ? 'w' : !room.players.b ? 'b' : null;
      if (!c) return { noWrite: true };                                   // full: you'll spectate
      { const t = srvOutOf(u); if (t) outFail(t); }
      room.players[c] = seatInfo(u, room.cat || R.category(room.tc));
      if (room.clock) room.clock.ts = now;
      return { joined: true };
    });
    if (result && result.joined) await RT.publish('room:' + room.code, 's', { v: room.v });
    return { code: room.code, snap: snapshot(room, u.name, now, { w: now, b: now, spec: {} }) };
  },

  // Full game state (first load / resync).
  async room(req, body) { const r = await roomState(req, body.code, null); return r.full; },

  // Heartbeat: tiny reply when nothing changed since version v, the full state otherwise.
  async sync(req, body) {
    const v = body.v == null ? null : +body.v, have = body.n ? { n: +body.n, lm: String(body.lm || ''), sa: +body.sa || 0, ns: !!body.ns, ld: !!body.ld } : null;
    const r = await roomState(req, body.code, v, have);
    // w: a browser without live updates may wait here for a change instead of asking every second. Only an "up to
    // date" answer waits (anything else goes out at once), for at most LP_MS, and any publish on the game wakes it.
    if (!body.w || !RT.canWait || r.full || v == null) return r;
    if (!(await RT.waitFor('room:' + String(body.code || '').toUpperCase(), LP_MS))) return { ...r, lp: 1 };
    return { ...(await roomState(req, body.code, v, have)), lp: 1 };
  },

  async move(req, body) {
    const t0 = Date.now();                                                  // the move is timed from when it arrived, not after the reads
    const u = await authFast(req);
    tmark(req, 'auth');
    let timedOut = false;
    const { room, result } = await mutateRoom(body.code, (room) => {
      const seat = seatOf(room, u.name);
      if (seat === 's') fail(403, 'Spectators cannot play.');
      if (!room.players.w || !room.players.b) fail(400, 'Waiting for an opponent.');
      const ts = room.clock ? room.clock.ts : 0;
      let now = Math.max(t0, ts || 0);                                      // never before the clock last started
      const lag = room.state.turn === seat && room.moves.length >= 2 ? lagComp(room, seat, now, body.cl) : 0;
      now -= lag;                                                           // the network's share of the time is given back
      emergDue(room, now);
      if (tick(room, now)) { markEnded(room); timedOut = true; return { timedOut: true }; }
      if (outcome(room).over) fail(400, 'Game is over.');
      if (room.paused) fail(400, 'The game is paused.');
      if (room.state.turn !== seat) fail(400, 'Not your turn.');
      if (body.ply != null && body.ply !== room.moves.length) fail(409, 'The board changed. Try again.');
      const m = Chess.legalMoves(room.state).find((x) => x.from === body.from && x.to === body.to && (x.promo || null) === (body.promo || null));
      if (!m) fail(400, 'Illegal move.');
      // thinking time per move (and the clock left after it), for the playstyle profile's time-management habits
      const spent = Math.max(0, Math.min(36e5, now - (room.tc ? room.clock.ts : room.lastAt || now)));
      if (room.tc) {
        if (room.moves.length >= 2) {
          const st = room.tc.stage, mn = Math.floor(room.moves.length / 2) + 1;   // the mover's move number
          const inc = st && mn > st.at ? st.inc : room.tc.inc, bonus = st && mn === st.at ? st.add * 1000 : 0;
          room.clock[seat] += inc * 1000 + bonus - (now - room.clock.ts);
          const b = room.lagb && room.lagb[seat] != null ? room.lagb[seat] : LAG_BANK;
          room.lagb = { ...(room.lagb || {}), [seat]: Math.min(LAG_BANK, b - lag + LAG_REFILL) };
        }
        room.clock.ts = now + lag;                                          // the opponent's clock starts when the move arrived
      }
      room.mt = room.mt || []; room.mt.push(Math.round(spent)); room.lastAt = now;
      if (room.tc) { room.ck = room.ck || []; room.ck.push(Math.max(0, Math.round(room.clock[seat]))); }
      if (!room.startedAt) room.startedAt = now;
      room.hist = room.hist || [];
      room.positions = room.positions || {};
      room.moves.push(Chess.notate(room.state, m));
      room.hist.push(m.promo ? { from: m.from, to: m.to, promo: m.promo } : { from: m.from, to: m.to });
      if (room.state.board[m.to] || room.state.board[m.from][1] === 'P') room.positions = {};   // after a capture or a pawn move no earlier position can come back
      room.state = Chess.apply(room.state, m);
      room.last = { from: m.from, to: m.to };
      const pk = Chess.key(room.state);
      room.positions[pk] = (room.positions[pk] || 0) + 1;
      if (room.positions[pk] >= 3) room.rep = true;
      if (room.drawOffer && room.drawOffer !== seat) room.drawOffer = null;   // moving on = declining
      if (room.pauseReq && room.pauseReq !== seat) room.pauseReq = null;
      markEnded(room);
      return { m };
    }, { live: (r) => r.moves.length % 8 === 1 || outcome(r).over, req });
    const topic = 'room:' + room.code;
    if (timedOut) { RT.publish(topic, 's', { v: room.v }); await afterEnd(room); fail(400, 'Time ran out.'); }
    // the whole event: "e2e4" (+promotion letter), the new version, and both clocks
    const m = result.m, sq = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
    const ev = { m: sq(m.from) + sq(m.to) + (m.promo ? m.promo.toLowerCase() : ''), v: room.v };
    if (room.clock) {
      const over = outcome(room).over, run = room.moves.length >= 2 && !over ? room.state.turn : null, now = Date.now();
      ev.k = ['w', 'b'].map((c) => Math.max(0, Math.round(room.clock[c] - (run === c ? now - room.clock.ts : 0))));
    }
    if (room.endedAt) ev.e = 1;
    // live rated games: the room channel is open to anyone who knows the code, so it only says "something changed";
    // the move itself goes to the opponent's private channel (a spectator account gets the delayed view from the server)
    let pub;
    if (room.tc && !room.unrated && !room.endedAt && room.players.w && room.players.b) {
      const opp = await getUser(room.players[room.state.turn].name);
      pub = Promise.all([RT.publish(topic, 's', { v: room.v }), opp ? RT.publish(RT.userTopic(opp), 'ping', { why: 'm', code: room.code, ev }) : null]);
    } else pub = RT.publish(topic, 'm', ev);
    tmark(req, 'push');
    if (process.env.PERF) perfLog.push({ v: room.v, code: room.code, recvAt: req[TM].wall, marks: req[TM].marks.slice(), pubAt: performance.timeOrigin + performance.now() });
    await pub;
    if (room.moves.length === 2 && room.tc && livePublic(room) && !room.anon) {   // a public game just got going: an alert for every game, quiet ones too
      const bg = later(tuneFire(room, 'start', { head: 'A LIVE GAME JUST STARTED.', text: `${room.players.w.name} and ${room.players.b.name} are playing ${tcText(room.tc)}.`, cat: 'start', score: 0 })); if (bg) await bg;
    }
    if (room.moves.length === 2 && room.tour) {                                // both have moved: a live match, however they got to the board
      const bg = later(mutateTour(room.tour.id, (t2) => { const f = Tour.find(t2, room.tour.fx); if (!f || f.res || f.on) return { noWrite: true }; f.on = Date.now(); }).catch(() => {})); if (bg) await bg;
    }
    { const bg = fairTrigger(room, req); if (bg) await bg; }                   // the fair-play check runs in the background (on Vercel: in its own function)
    await afterEnd(room);                                                      // rating update runs after the push
    return { ok: true, v: room.v };
  },

  async resign(req, body) {
    const u = await authFast(req);
    const { room } = await mutateRoom(body.code, async (room) => {
      const seat = seatOf(room, u.name);
      if (seat === 's') fail(403, 'Spectators cannot resign.');
      if (outcome(room).over) fail(400, 'Game is over.');
      room.resigned = seat;
      markEnded(room);
    }, { req });
    await RT.publish('room:' + room.code, 's', { v: room.v });
    await afterEnd(room);
    return { ok: true, v: room.v };
  },

  // Take back a game nobody has joined yet.
  async game_cancel(req, body) {
    const u = await auth(req);
    const { room } = await mutateRoom(body.code, async (room) => {
      await privateGate(room, u);
      if (seatOf(room, u.name) === 's') fail(403, 'Only the player who made the game can cancel it.');
      if (room.players.w && room.players.b) fail(400, 'Your opponent has already joined.');
      if (room.tour || room.cycle || room.lounge || room.place) fail(400, 'This game cannot be cancelled.');
      room.aborted = true; room.settled = true; room.endedAt = Date.now();
    });
    await RT.publish('room:' + room.code, 's', { v: room.v });
    return { ok: true };
  },

  async draw_offer(req, body) {
    const u = await auth(req);
    const { room } = await mutateRoom(body.code, async (room) => {
      const seat = seatOf(room, u.name);
      if (seat === 's') fail(403, 'Spectators cannot offer draws.');
      if (outcome(room).over) fail(400, 'Game is over.');
      if (!room.players.w || !room.players.b) fail(400, 'Waiting for an opponent.');
      if (room.moves.length < 2) fail(400, 'Play a couple of moves first.');
      room.offerLog = room.offerLog || { w: -1, b: -1 };
      if (room.drawOffer && room.drawOffer !== seat) { room.drawn = true; markEnded(room); }   // both want a draw
      else {
        if (room.offerLog[seat] === room.moves.length) fail(400, 'You already offered a draw this move.');
        room.drawOffer = seat;
        room.offerLog[seat] = room.moves.length;
      }
    }, { live: (r) => outcome(r).over, req });
    await RT.publish('room:' + room.code, 's', { v: room.v });
    await afterEnd(room);
    return { ok: true, v: room.v };
  },

  async draw_accept(req, body) {
    const u = await auth(req);
    const { room } = await mutateRoom(body.code, async (room) => {
      const seat = seatOf(room, u.name);
      if (seat === 's') fail(403, 'Spectators cannot accept draws.');
      if (outcome(room).over) fail(400, 'Game is over.');
      if (!room.drawOffer || room.drawOffer === seat) fail(400, 'There is no draw offer to accept.');
      room.drawn = true;
      markEnded(room);
    }, { req });
    await RT.publish('room:' + room.code, 's', { v: room.v });
    await afterEnd(room);
    return { ok: true, v: room.v };
  },

  async draw_decline(req, body) {
    const u = await auth(req);
    const { room, result } = await mutateRoom(body.code, (room) => {
      const seat = seatOf(room, u.name);
      if (seat === 's' || !room.drawOffer || room.drawOffer === seat) return { noWrite: true };
      room.drawOffer = null;
      return { changed: true };
    }, { live: false });
    if (result && result.changed) await RT.publish('room:' + room.code, 's', { v: room.v });
    return { ok: true };
  },

  // ---------- mutual pause: both players must agree to pause, and both press Resume to continue ----------
  async pause_request(req, body) {
    const u = await authFast(req);
    const { room } = await mutateRoom(body.code, (room) => {
      const seat = seatOf(room, u.name);
      if (seat === 's') fail(403, 'Only the players can pause.');
      if (outcome(room).over) fail(400, 'Game is over.');
      if (!room.players.w || !room.players.b) fail(400, 'Waiting for an opponent.');
      if (room.paused) fail(400, 'The game is already paused.');
      room.pauseCount = room.pauseCount || { w: 0, b: 0 };                  // counted, but no limit on how many times you can ask
      if (room.pauseReq === other(seat)) { pauseNow(room); return; }      // both asked: pause straight away
      if (room.pauseReq === seat) return { noWrite: true };
      room.pauseCount[seat]++;
      room.pauseReq = seat;
    }, { live: false, req });
    await RT.publish('room:' + room.code, 's', { v: room.v });
    return { ok: true, v: room.v };
  },
  async pause_respond(req, body) {
    const u = await authFast(req);
    const { room } = await mutateRoom(body.code, (room) => {
      const seat = seatOf(room, u.name);
      if (seat === 's') fail(403, 'Only the players can pause.');
      if (body.cancel) { if (room.pauseReq !== seat) return { noWrite: true }; room.pauseReq = null; return; }   // whoever asked can take it back
      if (!room.pauseReq || room.pauseReq === seat || room.paused || outcome(room).over) fail(400, 'There is no pause request.');
      if (body.accept) pauseNow(room); else room.pauseReq = null;
    }, { live: false, req });
    await RT.publish('room:' + room.code, 's', { v: room.v });
    return { ok: true, v: room.v };
  },
  async unpause(req, body) {
    const u = await authFast(req);
    const pres = (await store.get('pres:' + String(body.code || '').toUpperCase())) || {};
    let waitFor = null;
    const { room } = await mutateRoom(body.code, (room) => {
      const seat = seatOf(room, u.name);
      if (seat === 's') fail(403, 'Only the players can resume.');
      if (!room.paused) return { noWrite: true };
      if (room.pauseKind === 'emerg') {                                     // an emergency pause ends when the player who took it is back
        if (seat !== room.pauseBy) fail(400, 'Your opponent took an emergency pause. The game goes on when they are back.');
        if (!emergDue(room, Date.now())) emergEnd(room, Date.now());
        return;
      }
      const now = Date.now(), them = other(seat);
      const theirs = resumeLive(room, now).includes(them) && now - (pres[them] || 0) < 7000;   // their Resume still stands, and they're still here
      room.resumeAt = { ...(theirs ? { [them]: room.resumeAt[them] } : {}), [seat]: now };
      room.resumeReady = Object.keys(room.resumeAt);
      if (!theirs) waitFor = room.players[them] && !anonLive(room) ? room.players[them].name : 'your opponent';
      if (room.resumeReady.length === 2) {                                   // both ready within a minute, both here: clocks start again now
        room.pausedMs = (room.pausedMs || 0) + Math.max(0, now - (room.pausedAt || now));
        room.paused = false; room.resumeReady = []; room.resumeAt = {};
        if (room.clock) room.clock.ts = Date.now();
        room.lastAt = Date.now();                                   // a pause isn't thinking time (untimed games)
      }
    }, { live: false, req });
    await RT.publish('room:' + room.code, 's', { v: room.v });
    return { ok: true, v: room.v, ...(room.paused && waitFor ? { waiting: waitFor, ttl: RESUME_TTL } : {}) };
  },

  // ---------- emergency pause: once per game each, no agreement needed, 10 minutes at most (EMERG_MAX). Only the player who
  // took it can end it sooner. Afterwards the opponent says whether it looked like a real need or was used for an advantage (reports go to the admins).
  async pause_emergency(req, body) {
    const u = await authFast(req);
    const { room } = await mutateRoom(body.code, (room) => {
      const seat = seatOf(room, u.name);
      if (seat === 's') fail(403, 'Only the players can pause.');
      if (outcome(room).over) fail(400, 'Game is over.');
      if (!room.players.w || !room.players.b) fail(400, 'Waiting for an opponent.');
      if (room.paused) fail(400, 'The game is already paused.');
      room.emerg = room.emerg || {};
      if (room.emerg[seat]) fail(400, 'You have used your emergency pause in this game.');
      pauseNow(room);
      room.pauseKind = 'emerg'; room.pauseBy = seat; room.emerg = { ...room.emerg, [seat]: Date.now() };
    }, { live: false, req });
    await RT.publish('room:' + room.code, 's', { v: room.v });
    return { ok: true, v: room.v };
  },
  async pause_review(req, body) {
    const u = await authFast(req), report = !!body.report, note = String(body.note || '').trim().slice(0, 300);
    let ask = null;
    const { room } = await mutateRoom(body.code, (room) => {
      const seat = seatOf(room, u.name);
      if (!room.emergAsk || room.emergAsk.to !== seat) fail(400, 'There is no pause to review.');
      ask = room.emergAsk; room.emergAsk = null;
    }, { live: false, req });
    if (report) {
      const r = { id: crypto.randomUUID().slice(0, 10), code: room.code, game: gameId(room), by: ask.name, from: u.name, dur: ask.dur, ply: ask.ply,
        own: ask.turn === ask.by, note, at: Date.now() };
      await editList(PREP, (list) => [r, ...list].slice(0, 200));
    }
    await RT.publish('room:' + room.code, 's', { v: room.v });
    return { ok: true, v: room.v };
  },
  async admin_pause_reports(req) {
    await needAdmin(req);
    return { reports: await prepList() };
  },
  async admin_pause_report_close(req, body) {
    await needAdmin(req);
    await editList(PREP, (list) => list.filter((x) => x.id !== body.id));
    return { reports: await prepList() };
  },
  // ---------- World Championship ----------
  async wc_get(req) {
    const me = await auth(req);
    await wcTick().catch((e) => console.error('world championship tick failed:', e && e.message));
    const d = await wcGet(), now = Date.now();
    let match = null;
    if (d.cycle && d.cycle.match) {                                             // the title match so far
      const room = await loadRoom(d.cycle.match.code).catch(() => null);
      if (room && room.match) match = { ...room.match, score: Match.score(room.match).pts, live: !outcome(room).over && room.moves.length > 0, moves: room.moves.length, players: room.players };
    }
    let tour = null;
    if (d.cycle && d.cycle.tour) { const t = await store.get(tkey(d.cycle.tour)); if (t) tour = { id: t.id, name: t.name, phase: t.phase, n: t.players.length, startAt: t.startAt || null, champion: t.champion || null, joined: t.players.some((p) => p.name.toLowerCase() === me.name.toLowerCase()) }; }
    return { ...WC.view(d, now), match, tour };
  },
  // the Champion's perks: their board (a name and two colours) and their king's crest (crown or cross)
  async wc_perks_save(req, body) {
    const u = await auth(req), d0 = await wcGet();
    if (!d0.champ || d0.champ.name.toLowerCase() !== u.name.toLowerCase()) fail(403, 'Only the World Champion can do this.');
    let board = null, king = null;
    if (body.board) {
      const b = body.board, name = String(b.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 32);
      if (!HEX.test(b.l || '') || !HEX.test(b.d || '')) fail(400, 'Pick two colours for the board.');
      board = { name: name || `${u.name}'s Board`, l: b.l.toLowerCase(), d: b.d.toLowerCase() };
    }
    if (body.king != null && !(king = WC.cleanKing(body.king))) fail(400, 'Pick a crown or a cross, and at most 2 letters or digits, for your king.');
    if (!board && !king) fail(400, 'Nothing to save.');
    await wcMutate((x) => {
      if (!x.champ || x.champ.name.toLowerCase() !== u.name.toLowerCase()) fail(403, 'Only the World Champion can do this.');
      WC.setPerk(x, x.champ.name, { ...(board ? { board } : {}), ...(king ? { king } : {}) });
    });
    return routes.wc_get(req);
  },
  // the title at a glance, for a page opened straight from a link (the main page gets it from 'me')
  async wc_brief(req) {
    await auth(req);
    return { wc: wcBrief(await wcGet()) };
  },
  // an admin starts the next cycle now (only when none is running)
  async admin_wc_start(req) {
    await needAdmin(req);
    const r = await wcMutate((d) => { if (d.cycle && d.cycle.phase !== 'done') fail(400, 'A World Championship cycle is already running.'); if (d.next === 0 && !d.cycle) return false; d.next = 0; });
    await wcTick(true);
    return routes.wc_get(req);
  },
  async rematch(req, body) {
    const u = await auth(req);
    { const r0 = await roomFor(String(body.code || '').toUpperCase()).catch(() => null); if (r0 && r0.anon) fail(400, 'Anonymous games have no rematch. Search again for a new opponent.'); }
    { const r0 = await roomFor(String(body.code || '').toUpperCase()).catch(() => null); if (r0 && r0.guest && r0.rematch.length === 1 && !r0.rematch.includes(seatOf(r0, u.name))) await guestRate(req, 'games'); }   // the second tap starts the game: limited per network
    let asked = null;
    const { room } = await mutateRoom(body.code, async (room) => {
      asked = null;
      const seat = seatOf(room, u.name);
      if (seat === 's') fail(403, 'Spectators cannot rematch.');
      if (!outcome(room).over) fail(400, 'Game still in progress.');
      if (room.cycle) fail(400, 'Cycle games have no rematch: play your next fixture.');
      if (room.guest && room.guest.member) fail(400, 'Sign up to rematch.');
      if (room.guest && room.match && room.match.games.length >= GUEST_MAX_GAMES) fail(400, `Guest rivalries are limited to ${GUEST_MAX_GAMES} games. Keep this rivalry to play on.`);
      if (room.tour && (!room.match || room.match.done)) fail(400, 'This tournament match is over.');
      if (room.wc && (!room.match || room.match.done)) fail(400, 'The title match is over.');
      // "best of 3": either player can offer it; the other accepts with either rematch button
      // (not once the other player has asked for a plain rematch: that would start a series they never agreed to)
      if (body.series === 'bo3' && !room.tour && (!room.match || room.match.done) && !room.rematch.some((x) => x !== seat)) room.rematchSeries = 'bo3';
      if (body.cancel) {                                                    // taking the request back (not between the games of a match)
        if (room.match && !room.match.done || !room.rematch.includes(seat)) return { noWrite: true };
        room.rematch = room.rematch.filter((x) => x !== seat); if (!room.rematch.length) room.rematchSeries = null;
        return;
      }
      if (!room.rematch.includes(seat)) { room.rematch.push(seat); if (room.rematch.length === 1) asked = seat; }
      if (room.rematch.length === 2) {
        const series = room.rematchSeries;
        const [a, b] = [room.players.w, room.players.b];
        const [ua, ub] = await Promise.all([getUser(a.name), getUser(b.name)]);
        const cat = room.cat || R.category(room.tc);
        room.players = { w: seatInfo(ub || { name: b.name }, cat), b: seatInfo(ua || { name: a.name }, cat) };
        freshGame(room, Date.now());
        if (series) { room.match = Match.start(Match.clean({ fmt: 'bo', n: 3 })); room.match.p = [room.players.w.name, room.players.b.name]; }
        else if (room.match) {
          if (room.match.done) room.match = Match.again(room.match);            // a finished match: start the next one
          else if (room.match.arma) {                                         // the decider: Black has less time but draw odds
            room.arma = true;
            if (room.clock) room.clock.b = Math.round(room.tc.base * Match.ARMA_BLACK) * 1000;
          }
        }
      }
    }, { req });
    await RT.publish('room:' + room.code, 's', { v: room.v });
    if (asked && !(room.match && !room.match.done)) {                       // they may have left for the lobby: tell them there
      const o = room.players[other(asked)], t = o && !room.guest ? await getUser(o.name).catch(() => null) : null;
      if (t) await RT.publish(RT.userTopic(t), 'ping', { why: 'rematch', from: u.name, code: room.code, bo3: room.rematchSeries === 'bo3' }).catch(() => {});
    }
    return { ok: true };
  },

  // ---------- rivalries: derived from the server's own game archive (see lib/rivalry.js) ----------
  async rivalries(req) {
    const u = await auth(req), now = Date.now(), ln = u.name.toLowerCase();
    const [raw, lb, onlineRaw, live, prefs] = await Promise.all([store.get('games:' + ln), lbGet(), store.get('online'), store.get('live'), store.get('rivprefs:' + ln)]);
    const ctx = rivCtx(u, lb, onlineRaw, live, now), arch = (prefs && prefs.arch) || {};
    const list = [];
    for (const [k, games] of Riv.byOpponent(chatList(raw))) {
      const s = { ...rivCard(games, ctx, now), ...Riv.halves(games), recent: Riv.recentOf(games, now) };
      s.archived = !!(arch[k] && arch[k] >= s.last.at);
      list.push(s);
    }
    await Promise.all(list.filter((x) => !x.available).map(rivAway));
    list.sort((a, b) => b.last.at - a.last.at);
    const insights = Riv.insights(list), ins = (key) => (insights.find((x) => x.key === key) || {}).name;
    const featured = Riv.curate(list, { tough: ins('tough'), most: ins('most') }, now);
    const why = new Map(list.map((x) => [x.name, (Riv.reasonsFor(x, { tough: ins('tough'), most: ins('most') }, now)[0] || {}).text || null]));
    return { me: { name: u.name, ratings: R.summary(u) }, list: list.map(({ firstHalf, lastHalf, ...x }) => ({ ...x, why: why.get(x.name) })), insights, featured };
  },
  async rivalry(req, body) {
    const u = await auth(req), now = Date.now(), ln = u.name.toLowerCase(), k = String(body.name || '').trim().toLowerCase();
    if (!NAME_RE.test(k)) fail(400, 'No player with that name.');
    const [raw, lb, onlineRaw, live, prefs, seasonsRaw] = await Promise.all([store.get('games:' + ln), lbGet(), store.get('online'), store.get('live'), store.get('rivprefs:' + ln), store.get(rivSeasonKey(u.name, k))]);
    const games = Riv.byOpponent(chatList(raw)).get(k);
    if (!games) fail(404, "You haven't finished a game against this player yet.");
    const ctx = rivCtx(u, lb, onlineRaw, live, now), card = rivCard(games, ctx, now), name = card.name;
    await rivAway(card);
    card.archived = !!(((prefs && prefs.arch) || {})[k] >= card.last.at);
    const seasons = chatList(seasonsRaw).map((s) => Riv.seasonView(s, games, now)).reverse();
    const moments = Riv.moments(games, name);
    for (const s of seasons) if (s.done && s.games) moments.push({ type: 'season', at: s.end, id: null, accent: true, text: `Season ${s.no}: ${s.winner === 'me' ? 'you won it' : s.winner === 'them' ? `${name} won it` : 'it ended level'} ${Math.max(s.w, s.l)}–${Math.min(s.w, s.l)}${s.d ? `, ${s.d} drawn` : ''}` });
    moments.sort((a, b) => a.at - b.at);
    return {
      me: { name: u.name, ratings: R.summary(u) }, rival: card, stats: Riv.stats(games), moments,
      seasons, season: seasons.find((s) => !s.done) || null, seasonDays: Riv.SEASON_DAYS,
      // newest first; light rows (the replay loads the full game)
      encounters: games.slice().reverse().map((g) => ({ id: g.id || null, at: g.at, result: g.result, reason: g.reason || null, tc: 'tc' in g ? g.tc : undefined,   // undefined: an old row that never recorded it
        cat: g.cat || null, color: g.color,
        delta: g.delta != null ? g.delta : null, before: g.before != null ? g.before : null, opp: g.oppRating != null ? g.oppRating : null, op: g.op || null, eco: g.eco || null, moves: g.moves || null, dur: g.dur || null, rated: !!g.rated })),
    };
  },
  // around the community: interesting pairs on this server (from the same public game archive), cached for a minute
  async site_stats(req) {
    await authFast(req);
    const now = Date.now(), [rec, live, elo] = await Promise.all([siteGet(), store.get('live'), siteEloGet()]);
    const playing = (Array.isArray(live) ? live : []).filter((g) => now - g.ts < LIVE_TTL);
    return { at: rec.at, totals: rec.totals, now: { games: playing.length, moves: playing.reduce((a, g) => a + (g.moves || 0), 0) }, elo };
  },
  async rivalry_community(req, body) {
    const u = await authFast(req), now = Date.now(), srv = store.server();
    // your own matchups are under "Your rivalries": the community view is everyone else's
    const forMe = (ranked) => {
      if (body && body.all) return { featured: ranked[0] || null, picks: ranked.slice(1, 3) };   // the main page: the server's top matchups, the same for everyone
      const mine = (p) => [p.a, p.b].some((n) => n.toLowerCase() === u.name.toLowerCase()), list = ranked.filter((p) => !mine(p));
      return { featured: list[0] || null, picks: list.slice(1, 7) };
    };
    const c = communityCache.get(srv);
    if (c && now - c.at < 60e3) return forMe(c.ranked);
    const [rec, lb] = await Promise.all([pairsGet(), lbGet()]);
    const people = new Map(Object.entries(lb || {}).map(([n, x]) => [n.toLowerCase(), { name: n, ratings: x.ratings || R.summary(x) }]));
    const out = Riv.community((rec && rec.map) || {}, (n) => people.has(n.toLowerCase()), now);   // removed accounts are left out
    const dress = (p) => {
      if (!p) return null;
      const pa = people.get(p.a.toLowerCase()), pb = people.get(p.b.toLowerCase()), cat = 'blitz';
      return { ...p, a: pa.name, b: pb.name, ra: pa.ratings[cat] ? { r: pa.ratings[cat].r, prov: !!pa.ratings[cat].prov } : null, rb: pb.ratings[cat] ? { r: pb.ratings[cat].r, prov: !!pb.ratings[cat].prov } : null };
    };
    const ranked = out.map(dress);
    communityCache.set(srv, { v: rec && rec.v, at: now, ranked });
    return forMe(ranked);
  },
  // somebody else's rivalry: the same public archive anyone can open from a profile, read from the first player's side
  async rivalry_public(req, body) {
    const u = await authFast(req), a = String(body.a || '').trim(), b = String(body.b || '').trim(), now = Date.now();
    if (!NAME_RE.test(a) || !NAME_RE.test(b)) fail(400, 'No such rivalry.');
    const [raw, lb, onlineRaw, live] = await Promise.all([store.get('games:' + a.toLowerCase()), lbGet(), store.get('online'), store.get('live')]);
    const people = new Map(Object.entries(lb || {}).map(([n, x]) => [n.toLowerCase(), { name: n, ratings: x.ratings || R.summary(x) }]));
    const pa = people.get(a.toLowerCase()), pb = people.get(b.toLowerCase());
    if (!pa || !pb) fail(404, 'That rivalry is not available.');
    const mineToo = [a, b].some((n) => n.toLowerCase() === u.name.toLowerCase()), games = Riv.byOpponent(chatList(raw).filter((x) => mineToo || !x.priv)).get(b.toLowerCase());   // private-room games: only for the two of them
    if (!games) fail(404, 'These two have not finished a game yet.');
    const card = Riv.summary(pb.name, games, now), rate = (p) => (p.ratings[card.cat] ? { r: p.ratings[card.cat].r, prov: !!p.ratings[card.cat].prov } : null);
    const on = new Set(onlineList(onlineRaw, null, (live || []).filter((g) => now - g.ts < LIVE_TTL), u.name, now).filter((p) => p.st !== 'offline').map((p) => p.name.toLowerCase()));
    return {
      a: { name: pa.name, rating: rate(pa), online: on.has(pa.name.toLowerCase()) }, b: { name: pb.name, rating: rate(pb), online: on.has(pb.name.toLowerCase()) },
      rival: card, stats: Riv.stats(games), moments: Riv.moments(games, pb.name, pa.name),
      encounters: games.slice().reverse().slice(0, 200).map((g) => ({ id: g.id || null, at: g.at, result: g.result, reason: g.reason || null, tc: 'tc' in g ? g.tc : undefined, cat: g.cat || null, color: g.color, op: g.op || null, moves: g.moves || null })),
    };
  },
  // ---------- The Damage Report ----------
  async damage_feed(req) {
    const u = await auth(req), now = Date.now();
    if ((await featOff()).includes('dmg') || await store.get('dmgoff')) return { hide: false, off: true };   // an admin turned the Damage Report off (site-wide or for this server)
    if (u.hideDamage) return { hide: true, optOut: !!u.dmgOptOut };
    damageLater(damageSweep());                                                // unfinished games, a few at a time
    const [list, opt, lb, bf] = await Promise.all([store.get(DMG.feed), dmgOptOut(), lbGet(), store.get(DMG.backfill)]);
    if (!bf) damageLater(damageBackfill());
    const rows = chatList(list).filter((r) => dmgShown(r, opt, lb || {}));
    const pick = damagePick(rows, now);
    const q = chatList(await store.get(DMG.queue));
    return { hide: false, optOut: !!u.dmgOptOut, ...pick, pending: q.length, share: store.server() };
  },
  // hide the section (saved to the account, so it follows the player to every device) and opt out of being featured
  async damage_prefs(req, body) {
    const u = await auth(req);
    if (body.hide != null) u.hideDamage = !!body.hide;
    if (body.optOut != null) {
      u.dmgOptOut = !!body.optOut;
      let saved = false;
      for (let i = 0; i < 12 && !saved; i++) {
        const o = await store.get(DMG.opt), map = { ...((o && o.map) || {}) };
        if (u.dmgOptOut) map[u.name.toLowerCase()] = 1; else delete map[u.name.toLowerCase()];
        saved = o ? await store.cas(DMG.opt, { v: o.v + 1, map }, o.v) : await store.create(DMG.opt, { v: 1, map });
      }
      if (!saved) throw new HttpError(503, 'Could not save that. Try again.');
    }
    await saveUser(u);
    return { ok: true, hide: !!u.hideDamage, optOut: !!u.dmgOptOut };
  },
  // the result card after a game: the head-to-head in one glance
  async rivalry_brief(req, body) {
    const u = await auth(req), now = Date.now(), k = String(body.name || '').trim().toLowerCase();
    if (!NAME_RE.test(k)) fail(400, 'No player with that name.');
    const [raw, lb, onlineRaw, live] = await Promise.all([store.get('games:' + u.name.toLowerCase()), lbGet(), store.get('online'), store.get('live')]);
    const games = Riv.byOpponent(chatList(raw)).get(k);
    return { rival: games ? await rivAway(rivCard(games, rivCtx(u, lb, onlineRaw, live, now), now)) : null };
  },
  async rivalry_archive(req, body) {
    const u = await auth(req), k = String(body.name || '').trim().toLowerCase();
    if (!NAME_RE.test(k)) fail(400, 'No player with that name.');
    const key = 'rivprefs:' + u.name.toLowerCase(), [prefs0, raw] = await Promise.all([store.get(key), store.get('games:' + u.name.toLowerCase())]), prefs = prefs0 || {};
    if (body.on && !Riv.byOpponent(chatList(raw)).get(k)) fail(404, "You haven't played this player.");
    const arch = { ...(prefs.arch || {}) };
    if (body.on) arch[k] = Date.now(); else delete arch[k];
    await store.set(key, { ...prefs, arch });
    return { ok: true };
  },
  // seasons: either player starts one (7, 14 or 30 days); its score is counted from the same archived games
  async rivalry_season(req, body) {
    const u = await auth(req), k = String(body.name || '').trim().toLowerCase(), now = Date.now();
    if (!NAME_RE.test(k)) fail(400, 'No player with that name.');
    const [raw, opp] = await Promise.all([store.get('games:' + u.name.toLowerCase()), peerUser(k)]);
    if (!Riv.byOpponent(chatList(raw)).get(k)) fail(400, 'Play a game against them first.');
    if (!opp) fail(400, 'That player is not available.');
    let err = null;
    if (body.action === 'start') {
      const days = +body.days;
      if (!Riv.SEASON_DAYS.includes(days)) fail(400, 'Pick a season length.');
      await editList(rivSeasonKey(u.name, k), (list) => {
        if (list.some((s) => s.end > now)) { err = 'A season is already running.'; return list; }
        return [...list, { no: list.length + 1, start: now, end: now + days * 86400e3, by: u.name, len: days }].slice(-50);
      });
      if (err) fail(400, err);
      await RT.publish(RT.userTopic(opp), 'ping', { why: 'rivseason', from: u.name, days }).catch(() => {});
    } else if (body.action === 'end') {
      await editList(rivSeasonKey(u.name, k), (list) => {
        if (!list.some((s) => s.end > now)) { err = 'There is no season running.'; return list; }
        return list.map((s) => (s.end > now ? { ...s, end: now, endedBy: u.name } : s));
      });
      if (err) fail(400, err);
    } else fail(400, 'Unknown action.');
    return { ok: true };
  },

  // Stop a head-to-head match between games; whoever leads takes it.
  async match_end(req, body) {
    const u = await auth(req);
    const { room } = await mutateRoom(body.code, (room) => {
      if (!room.match) fail(400, 'This game is not part of a match.');
      if (seatOf(room, u.name) === 's') fail(403, 'Only the players can end the match.');
      if (room.tour) fail(400, "Tournament matches can't be ended early.");
      if (room.wc) fail(400, "The title match can't be ended early.");
      if (room.match.done) return { noWrite: true };
      const over = outcome(room).over;
      if (!over && room.moves.length) fail(400, 'Finish this game first.');
      Match.stop(room.match, u.name);
      room.rematch = [];
      if (!over && room.arma) {                                            // stopped before a decider began: it becomes a normal game
        room.arma = false;
        if (room.clock) room.clock.b = room.clock.w;
      }
    }, { req });
    await RT.publish('room:' + room.code, 's', { v: room.v });
    return { ok: true };
  },

  // ---------- tournaments ----------
  // who is online right now (names only), for the quiet online/offline notes on pages other than the lobby;
  // asking also keeps you online
  async presence(req) {
    const now = Date.now();
    const [u, raw, live] = await Promise.all([authFast(req), store.get('online'), store.get('live')]);
    { const bg = later(markOnline(u, 'lobby', raw)); if (bg) await bg; }
    return { on: onlineList(raw, null, (live || []).filter((g) => now - g.ts < LIVE_TTL), u.name, now).filter((p) => p.st !== 'offline').map((p) => p.name) };
  },
  // competitive cycles: my fixtures and the cycle's state (opens or closes a cycle when one is due)
  async cycle_get(req) {
    if (!CYCLES_ON()) { await auth(req); return { off: true }; }
    const u = await auth(req), doc = await cycleTick();
    const v = Cyc.view(doc, u.name, Date.now());
    v.inactive = Cyc.inactView(doc, u.name, ratedTimes(u));
    return v;
  },
  // cycles are compulsory for every rated player: there is no opting out
  async cycle_enter(req) {
    await auth(req);
    fail(400, 'Competitive cycles are compulsory for every rated player.');
  },
  // play a fixture: reserve the room code once, create the room, tell the opponent you're waiting
  async cycle_play(req, body) {
    const u = await auth(req), id = String(body.fx || '');
    let doc = await cycleTick();
    for (let i = 0; i < 4; i++) {
      const hit = Cyc.findFx(doc, id);
      if (!hit) fail(404, 'No such cycle game.');
      const { c, f } = hit;
      if (f.a !== u.name && f.b !== u.name) fail(403, 'This is not your game.');
      if (f.res) fail(400, f.res === 'unplayed' ? 'This cycle has ended.' : 'That game is already decided.');
      if (f.room) {
        const room = await cycleRoom(c, f);
        if (room) {
          const opp = f.a === u.name ? f.b : f.a;
          const o = await getUser(opp);
          if (!c.closedAt && !outcome(room).over) await mutateCycles((d) => (Cyc.ready(d, id, u.name, Date.now()) ? undefined : { noWrite: true }));   // "I'm ready" evidence
          if (o && seatOf(room, u.name) !== 's' && !outcome(room).over) await RT.publish(RT.userTopic(o), 'ping', { why: 'tourwait', from: u.name, name: 'Competitive cycle', stage: 'cycle ' + c.n, code: room.code }).catch(() => {});
          return { code: room.code };
        }
      }
      if (c.closedAt) fail(400, 'This cycle has ended.');
      if (doc.paused) fail(400, 'Competitive cycles are paused by an admin. Your games are kept and the deadline is frozen.');
      const old = f.room, code = newRoomCode();
      ({ doc } = await mutateCycles((d) => { const h = Cyc.findFx(d, id); if (!h || h.f.res || h.f.room !== old || d.paused) return { noWrite: true }; h.f.room = code; }));
    }
    fail(503, 'Could not open the game. Try again.');
  },
  // propose a time for a fixture ({ fx, at }), or accept the opponent's ({ fx, accept: true })
  async cycle_propose(req, body) {
    const u = await auth(req), id = String(body.fx || ''), at = +body.at || 0, accept = !!body.accept;
    let opp = null;
    await mutateCycles((d) => {
      const h = Cyc.findFx(d, id); if (!h || (h.f.a !== u.name && h.f.b !== u.name)) fail(404, 'No such cycle game.');
      if (!Cyc.propose(d, id, u.name, at, accept, Date.now())) fail(400, accept ? 'There is no proposal to accept.' : 'Pick a time before the deadline.');
      opp = h.f.a === u.name ? h.f.b : h.f.a;
    });
    await cycleNote(opp, accept ? `${u.name} accepted your proposed time` : `${u.name} proposed a time for your cycle game`, 'See it on the Competitive cycle card');
    return Cyc.view(await cycDoc(), u.name, Date.now());
  },
  // report a technical problem with a fixture's game, for an admin
  async cycle_report(req, body) {
    const u = await auth(req), id = String(body.fx || '');
    await mutateCycles((d) => { if (!Cyc.report(d, id, u.name, body.why, Date.now())) fail(404, 'No such cycle game.'); });
    return Cyc.view(await cycDoc(), u.name, Date.now());
  },
  // preferred hours ({ hours: [fromUTC, toUTC] } or null)
  async cycle_pref(req, body) {
    const u = await auth(req);
    await mutateCycles((d) => { if (!Cyc.setPref(d, u.name, body.hours || null)) fail(400, 'Pick two different hours.'); });
    return Cyc.view(await cycDoc(), u.name, Date.now());
  },
  async tour_list(req) {
    let [u, raw] = await Promise.all([auth(req), store.get('tours')]);
    { const bg = later(markOnline(u, 'lobby')); if (bg) await bg; }   // browsing tournaments counts as online
    const due = chatList(raw).filter(tourDue);
    if (due.length) { for (const x of due) await autoStart(x.id).catch((e) => console.error('auto start failed:', e.message)); raw = await store.get('tours'); }
    return { tours: chatList(raw), admin: !!u.admin || await isOwner(u) };   // the server owner runs every tournament on it
  },
  async tour_get(req, body) {
    let [u, t, chat] = await Promise.all([auth(req), loadTour(body.id), store.get('tchat:' + String(body.id || ''))]);
    { const bg = later(markOnline(u, 'lobby')); if (bg) await bg; }
    if (tourDue(t)) { await autoStart(t.id); [t, chat] = await Promise.all([loadTour(t.id), store.get('tchat:' + t.id)]); }
    const dues = {};                                                     // this player's match deadlines (the page shows the next one)
    if (!t.wc && (t.phase === 'groups' || t.phase === 'ko')) for (const f of Tour.myFixtures(t, u.name)) if (!f.held && fxDue(t, f)) dues[f.id] = fxDue(t, f);
    return { tour: t, dues, admin: !!u.admin || await isOwner(u), chat: chatList(chat).slice(-60) };
  },
  async tour_create(req, body) {
    const u = await auth(req), now = Date.now();
    if (u.muted) fail(403, 'You are muted.');
    if (!u.admin && ((await getServers()).list.find((x) => x.id === srvOf(u)) || {}).tourLock && !(await isOwner(u))) fail(403, 'Only the server owner can start tournaments here.');
    if (!u.admin && chatList(await store.get('tours')).filter((x) => x.by === u.name && x.phase !== 'done').length >= 2) fail(400, 'You are already running 2 tournaments. Finish or delete one first.');   // anyone can host; this keeps the list tidy
    const name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (name.length < 3) fail(400, 'Give the tournament a name (at least 3 letters).');
    // a time-control poll: 2-5 different options (null = no clock)
    let poll = null;
    if (Array.isArray(body.poll)) {
      const seen = new Set();
      poll = body.poll.slice(0, 5).map((x) => cleanTc(x)).filter((x) => { const k = JSON.stringify(x); return !seen.has(k) && seen.add(k); });
      if (poll.length < 2) fail(400, 'Pick at least two time controls for the vote.');
    }
    const t = Tour.create({ id: crypto.randomBytes(5).toString('hex'), name, by: u.name, tc: poll ? null : cleanTc(body.tc), cfg: body.cfg, now, poll });
    if (body.startAt != null && body.startAt !== '') {
      const at = +body.startAt;
      if (!Number.isSafeInteger(at) || at < now + 60e3 || at > now + 30 * 86400e3) fail(400, 'Pick a start time at least a minute from now and within 30 days.');
      t.startAt = at;
    }
    if (body.join !== false) { banCheck(u); }
    if (body.join !== false) Tour.join(t, { name: u.name, elo: R.show(R.ratingOf(u, R.category(t.tc))).r });
    t.v = 1;
    if (!(await store.create(tkey(t.id), t))) fail(503, 'Could not create the tournament. Try again.');
    await tourIndex((list) => [tourRow(t), ...list]);
    await tourSay(t.id, [`${u.name} created ${t.name}.${t.startAt ? ' It starts by itself at the scheduled time.' : ''}`]).catch(() => {});
    return { tour: t };
  },
  async tour_join(req, body) {
    const u = await auth(req);
    banCheck(u);
    let full = false;
    const wcd = await wcGet();
    const { t } = await mutateTour(body.id, (t) => {
      if (t.players.some((x) => x.name === u.name)) return { noWrite: true };
      if (t.wc && wcd.champ && wcd.champ.name === u.name) fail(400, 'You are the World Champion: you meet the winner of the Candidates in the title match.');
      tx(() => Tour.join(t, { name: u.name, elo: R.show(R.ratingOf(u, R.category(t.tc))).r }));
      if (t.wc && t.phase === 'signup' && t.cfg.max && t.players.length >= t.cfg.max) { t.startAt = null; full = true; return startTour(t); }   // the Candidates are full: they start now
    });
    if (full) {
      await tourSay(t.id, [`The Candidates are full (${t.players.length} players): they start now.`]).catch(() => {});
      await tourSweepInactive(t.id).catch((e) => console.error('tournament inactive sweep failed:', e.message));
      if (await wcSignupsClosed(t.wc, Date.now())) await wcAnnounce(`Title Race #${t.wc}: the Candidates are full and have started.`, await wcGet());
      return { tour: await loadTour(t.id) };
    }
    return { tour: t };
  },
  // a signed-up player's vote in the time-control poll (changing it is fine until the start)
  async tour_vote(req, body) {
    const u = await auth(req);
    const { t } = await mutateTour(body.id, (t) => {
      const same = t.poll && t.poll.votes[u.name] === +body.i;
      tx(() => Tour.vote(t, u.name, +body.i));                         // throws when voting is closed
      if (same) return { noWrite: true };
    });
    return { tour: t };
  },
  async tour_leave(req, body) {
    const u = await auth(req);
    const { t } = await mutateTour(body.id, (t) => {
      if (!t.players.some((x) => x.name === u.name)) return { noWrite: true };
      tx(() => Tour.leave(t, u.name));
    });
    return { tour: t };
  },
  // the organizer adds a player after the start (into a group, or the draw is made again for an untouched knockout)
  async tour_add(req, body) {
    const u = await auth(req), name = String(body.name || '').trim();
    const own = await isOwner(u);
    const who = name && (await peerUser(name));
    if (!who) fail(404, 'No player with that name on this server.');
    const { t } = await mutateTour(body.id, (t) => {
      if (!tourRun(t, u, own)) fail(403, 'Only the organizer can add players.');
      tx(() => Tour.addLate(t, { name: who.name, elo: R.show(R.ratingOf(who, R.category(t.tc))).r }, Date.now()));
    });
    return { tour: t };
  },
  async tour_start(req, body) {
    const u = await auth(req);
    const own = await isOwner(u);
    const { t } = await mutateTour(body.id, async (t) => {
      if (!tourRun(t, u, own)) fail(403, 'Only the organizer can start it.');
      t.startAt = null;
      await startTour(t);
    });
    const gone = await tourSweepInactive(t.id).catch((e) => { console.error('tournament inactive sweep failed:', e.message); return []; });
    return { tour: gone.length ? await loadTour(t.id) : t };
  },
  // a player's fixture: the room to play it in (made on first use)
  async tour_play(req, body) {
    const u = await auth(req), fxId = String(body.fx || '');
    let t = await loadTour(body.id), f = Tour.find(t, fxId);
    if (!f) fail(404, 'No such match.');
    const player = f.a === u.name || f.b === u.name;
    for (let i = 0; i < 4; i++) {
      if (f.room) {
        if (!player && !f.res) { try { return { code: (await loadRoom(f.room)).code }; } catch (e) { fail(404, 'That match has not started yet.'); } }
        const room = await tourRoom(t, f);
        if (room) {
          if (player && !f.res) {
            await tourWaiting(t, f, u.name, room.code, false).catch((e) => console.error('tournament wait failed:', e.message));   // also marks them safe (f.wait)
            await tourSweepInactive(t.id).catch(() => {});             // an inactive opponent loses once this player turns up
          }
          return { code: room.code };
        }
      } else {
        if (!player) fail(403, 'This is not your match.');
        if (!Tour.ready(f)) fail(400, f.res ? 'That match is already decided.' : 'That match is not ready yet.');
      }
      // reserve a (new) code for the fixture: none yet, or the reserved one turned out to belong to another game
      const old = f.room, code = newRoomCode();
      ({ t } = await mutateTour(t.id, (t) => { const g = Tour.find(t, fxId); if (g.room !== old || !Tour.ready(g)) return { noWrite: true }; g.room = code; delete g.on; }));
      f = Tour.find(t, fxId);
      if (!f.room) fail(400, 'That match is not ready yet.');
    }
    fail(503, 'Could not open the match. Try again.');
  },
  // "I'll play": safe from a strike for this match (tour deadlines)
  async tour_ok(req, body) {
    const u = await auth(req), fxId = String(body.fx || '');
    const { t } = await mutateTour(body.id, (t) => {
      const f = Tour.find(t, fxId);
      if (!f || (f.a !== u.name && f.b !== u.name)) fail(403, 'This is not your match.');
      if (!Tour.ready(f)) fail(400, 'That match is already decided.');
      if (f.ok && f.ok[u.name]) return { noWrite: true };
      f.ok = { ...(f.ok || {}), [u.name]: Date.now() };
    });
    if ((await tourSweepInactive(t.id).catch(() => [])).length) return { tour: await loadTour(t.id) };
    return { tour: t };
  },
  // nudge the opponent again from the waiting room
  async tour_remind(req, body) {
    const u = await auth(req), t = await loadTour(body.id), f = Tour.find(t, String(body.fx || ''));
    if (!f || (f.a !== u.name && f.b !== u.name)) fail(403, 'This is not your match.');
    if (!Tour.ready(f) || !f.room) fail(400, 'There is nothing to remind them about.');
    await tourWaiting(t, f, u.name, f.room, true);
    return { ok: true };
  },
  // the organizer settles a fixture by hand (a no-show, a dispute)
  // the organizer changes the match length (before the start, or for the games that haven't started yet)
  async tour_length(req, body) {
    const u = await auth(req);
    const own = await isOwner(u);
    const { t } = await mutateTour(body.id, (t) => {
      if (!tourRun(t, u, own)) fail(403, 'Only the organizer can change this.');
      const gn = body.gn == null ? t.cfg.gn : +body.gn, kn = body.kn == null ? t.cfg.kn : +body.kn;
      if (gn === t.cfg.gn && kn === t.cfg.kn) return { noWrite: true };
      tx(() => Tour.setLength(t, gn, kn));
    });
    return { tour: t };
  },
  async tour_award(req, body) {
    const u = await auth(req), res = body.res;
    const own = await isOwner(u);
    if (!['a', 'b', 'draw'].includes(res)) fail(400, 'Pick a result.');
    const { t } = await mutateTour(body.id, (t) => {
      if (!tourRun(t, u, own)) fail(403, 'Only the organizer can set results.');
      if (!tx(() => Tour.record(t, String(body.fx || ''), res, null, 'awarded', Date.now()))) fail(400, 'That match is already decided.');
    });
    const f = Tour.find(t, String(body.fx || ''));
    if (f && f.room) {                                                  // settled by hand: the room's match no longer counts
      try {
        const { room } = await mutateRoom(f.room, (r) => {
          if (!r.tour || r.tour.fx !== f.id || r.tourDone) return { noWrite: true };
          if (r.match && !r.match.done) Match.stop(r.match, null);
          r.tourDone = true; r.rematch = [];
        }, { live: false });
        await RT.publish('room:' + room.code, 's', { v: room.v });
      } catch (e) { if (!(e instanceof HttpError)) throw e; }
    }
    return { tour: t };
  },
  // the organizer reverses a decided match: mode 'flip' gives the win to the other player (set by hand),
  // 'undo' takes the result back so the match can be played or decided again
  async tour_reverse(req, body) {
    const u = await auth(req), fxId = String(body.fx || ''), flip = body.mode !== 'undo';
    const own = await isOwner(u);
    let oldRoom = null;
    const { t } = await mutateTour(body.id, (t) => {
      if (!tourRun(t, u, own)) fail(403, 'Only the organizer can reverse results.');
      const f0 = Tour.find(t, fxId);
      if (!f0) fail(404, 'No such match.');
      if (flip && f0.res === 'draw') fail(400, 'A draw cannot be flipped. Undo it and set a new result.');
      const was = f0.res; oldRoom = f0.room;
      tx(() => Tour.reopen(t, fxId));
      if (flip) tx(() => Tour.record(t, fxId, was === 'a' ? 'b' : 'a', null, 'awarded', Date.now()));
    });
    if (oldRoom) {                                                      // the old game must not report back into the tournament
      try {
        const { room } = await mutateRoom(oldRoom, (r) => {
          if (!r.tour || r.tour.fx !== fxId || r.tourDone) return { noWrite: true };
          if (r.match && !r.match.done) Match.stop(r.match, null);
          r.tourDone = true; r.rematch = [];
        }, { live: false });
        await RT.publish('room:' + room.code, 's', { v: room.v });
      } catch (e) { if (!(e instanceof HttpError)) throw e; }
    }
    return { tour: t };
  },
  // my mentions that haven't been shown yet (the push is best-effort; the page also asks now and then)
  async mentions(req) {
    const u = await auth(req), now = Date.now();
    return { mentions: chatList(await store.get(mentionsKey(u.name))).filter((x) => !x.seen && now - x.ts < MENTION_TTL * 1000) };
  },
  async mention_seen(req, body) {
    const u = await auth(req), ids = new Set((Array.isArray(body.ids) ? body.ids : []).map(String).slice(0, 50));
    if (!ids.size) return { ok: true };
    await editList(mentionsKey(u.name), (list) => (list.some((x) => ids.has(x.id) && !x.seen) ? list.map((x) => (ids.has(x.id) ? { ...x, seen: 1 } : x)) : list), MENTION_TTL);
    return { ok: true };
  },
  async tour_chat_send(req, body) {
    const u = await auth(req), t = await loadTour(body.id);
    if (u.muted) fail(403, 'You are muted.');
    const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text) fail(400, 'Type a message first.');
    chatThrottle('t:' + u.name.toLowerCase());
    const msg = { id: crypto.randomUUID().slice(0, 8), n: u.name, t: text, ts: Date.now(), ...(t.players.some((p) => p.name === u.name) ? { p: 1 } : {}), ...(u.admin ? { a: 1 } : {}) };
    await editList('tchat:' + t.id, (list, k) => { msg.k = k; return [...list, msg].slice(-TCHAT_MAX); });
    await mentionLater(u, text, { kind: 'tour', tid: t.id, title: t.name });
    return { ok: true, msg };
  },
  async tour_delete(req, body) {
    const u = await auth(req), t = await loadTour(body.id);
    const own = await isOwner(u);
    if (!tourRun(t, u, own)) fail(403, 'Only the organizer can delete it.');
    if (!u.admin && !own && t.phase !== 'signup' && t.phase !== 'done') fail(400, 'A tournament in progress can only be deleted by an admin or the server owner.');
    await Promise.all([store.del(tkey(t.id)), store.del('tchat:' + t.id)]);
    await tourIndex((list) => list.filter((x) => x.id !== t.id));
    return { ok: true };
  },

  // ---------- lounges ----------
  async lounge_mine(req) {
    const u = await auth(req);
    const list = chatList(await store.get(lmineKey(u.name)));
    // the time of each room's latest message from someone else, so the page can mark rooms with unread chat
    const chats = await Promise.all(list.map((x) => (x.st === 'in' ? store.get('lchat:' + x.id) : null)));
    return { rooms: list.map((x, i) => { const m = chatList(chats[i]).filter((c) => c.n !== u.name).pop(); return m ? { ...x, last: m.ts } : x; }) };
  },
  async lounge_create(req, body) {
    const u = await auth(req);
    const name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (name.length < 2) fail(400, 'Give the room a name.');
    if (chatList(await store.get(lmineKey(u.name))).filter((x) => x.st === 'in').length >= 10) fail(400, 'You are in 10 rooms already. Leave one first.');
    const id = crypto.randomBytes(5).toString('hex'), l = { id, name, kind: ['study', 'board'].includes(body.kind) ? body.kind : 'play', owner: u.name, members: [u.name], invited: [], created: Date.now(), v: 1 };
    if (!(await store.create(lkey(id), l))) fail(503, 'Could not create the room. Try again.');
    if (l.kind === 'board') await store.set('lboard:' + id, boardNew());
    await setMine(u.name, id, name, 'in', l.kind);
    return { ok: true, id };
  },
  // one room: members see everything; someone invited sees just enough to say yes or no
  async lounge_get(req, body) {
    const u = await auth(req), l = await loadLounge(body.id);
    if (!inLounge(l, u.name)) {
      if (!l.invited.includes(u.name)) fail(403, 'You are not in this room.');
      return { invite: { id: l.id, name: l.name, kind: l.kind || 'play', owner: l.owner, by: (l.invBy && l.invBy[u.name]) || l.owner, members: l.members.length } };
    }
    const [chat, res, tables, study, bd] = await Promise.all([store.get('lchat:' + l.id), store.get('lres:' + l.id), store.get('ltab:' + l.id), l.kind === 'study' ? store.get('lstudy:' + l.id) : null, l.kind === 'board' ? store.get('lboard:' + l.id) : null]);
    const now = Date.now(), games = chatList(res);
    { const bg = later(markOnline(u, 'lobby')); if (bg) await bg; }
    return {
      room: { id: l.id, name: l.name, kind: l.kind || 'play', owner: l.owner, members: l.members, invited: l.invited, me: u.name, topic: ltopic(l.id), ns: store.prefix(store.server()) },
      chat: chatList(chat).slice(-50), table: loungeTable(l, games, await bannedOf(l.members)), recent: games.slice(-8).reverse(),
      tables: chatList(tables).filter((x) => now - x.at < LTABLE_TTL * 1000 && inLounge(l, x.by)),   // not the tables of someone who has left
      ...(l.kind === 'study' ? { study: study || null } : {}),
      ...(l.kind === 'board' ? { board: bd || boardNew() } : {}),
    };
  },
  async lounge_invite(req, body) {
    const u = await auth(req), l0 = await loadLounge(body.id);
    if (!inLounge(l0, u.name)) fail(403, 'You are not in this room.');
    const t = await peerUser(String(body.name || '').trim());
    if (!t) fail(404, 'No player with that name on this server.');
    const { l } = await mutateLounge(body.id, (l) => {
      if (inLounge(l, t.name)) fail(400, t.name + ' is already in this room.');
      if (l.invited.includes(t.name)) return { noWrite: true };
      if (l.members.length + l.invited.length >= LOUNGE_MAX) fail(400, 'This room is full (' + LOUNGE_MAX + ' people).');
      l.invited.push(t.name); l.invBy = { ...(l.invBy || {}), [t.name]: u.name };
    });
    await setMine(t.name, l.id, l.name, 'invited', l.kind, u.name);
    await RT.publish(RT.userTopic(t), 'ping', { why: 'loungeinv', id: l.id, name: l.name, from: u.name }).catch(() => {});
    await lpush(l, 'mem');
    return { ok: true };
  },
  async lounge_reply(req, body) {
    const u = await auth(req);
    if (body.accept && chatList(await store.get(lmineKey(u.name))).filter((x) => x.st === 'in' && x.id !== body.id).length >= 10) fail(400, 'You are in 10 rooms already. Leave one first.');
    const { l } = await mutateLounge(body.id, (l) => {
      if (!l.invited.includes(u.name)) { if (inLounge(l, u.name)) return { noWrite: true }; fail(404, 'That invite is gone.'); }
      l.invited = l.invited.filter((x) => x !== u.name); if (l.invBy) delete l.invBy[u.name];
      if (body.accept) { if (l.members.length >= LOUNGE_MAX) fail(400, 'This room is full.'); l.members.push(u.name); }
    });
    await setMine(u.name, l.id, l.name, body.accept ? 'in' : null, l.kind);
    await lpush(l, 'mem');
    return { ok: true, id: l.id };
  },
  async lounge_leave(req, body) {
    const u = await auth(req);
    const { l } = await mutateLounge(body.id, (l) => {
      if (!inLounge(l, u.name)) return { noWrite: true };
      l.members = l.members.filter((x) => x !== u.name);
      if (l.owner === u.name && l.members.length) l.owner = l.members[0];   // the room carries on under the next member
    });
    await setMine(u.name, l.id, l.name, null);
    if (!l.members.length) await dropLounge(l);   // the last one out: the room and its pending invites go
    else await lpush(l, 'mem');
    RT.revoke(u.name, ltopic(l.id));
    return { ok: true };
  },
  async lounge_kick(req, body) {
    const u = await auth(req), who = String(body.name || '');
    const { l } = await mutateLounge(body.id, (l) => {
      if (l.owner !== u.name) fail(403, 'Only the room owner can remove people.');
      if (who === u.name) fail(400, 'Use Leave to leave.');
      if (!inLounge(l, who) && !l.invited.includes(who)) return { noWrite: true };
      l.members = l.members.filter((x) => x !== who); l.invited = l.invited.filter((x) => x !== who); if (l.invBy) delete l.invBy[who];
    });
    await setMine(who, l.id, l.name, null);
    await Promise.all([lpush(l, 'mem'), peerUser(who).then((t) => t && RT.publish(RT.userTopic(t), 'ping', { why: 'loungegone', id: l.id }).catch(() => {}))]);
    RT.revoke(who, ltopic(l.id));
    return { ok: true };
  },
  async lounge_rename(req, body) {
    const u = await auth(req), name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (name.length < 2) fail(400, 'Give the room a name.');
    const { l } = await mutateLounge(body.id, (l) => {
      if (l.owner !== u.name) fail(403, 'Only the room owner can rename it.');
      if (l.name === name) return { noWrite: true };
      l.name = name;
    });
    await Promise.all([...l.members.map((n) => setMine(n, l.id, name, 'in', l.kind)), ...l.invited.map((n) => setMine(n, l.id, name, 'invited', l.kind, l.invBy && l.invBy[n]))]);
    await lpush(l, 'mem');
    return { ok: true };
  },
  async lounge_delete(req, body) {
    const u = await auth(req), l = await loadLounge(body.id);
    if (l.owner !== u.name) fail(403, 'Only the room owner can delete it.');
    await Promise.all(l.members.map((n) => setMine(n, l.id, l.name, null)));
    await dropLounge(l);
    await lpush(l, 'mem');
    return { ok: true };
  },
  async lounge_chat(req, body) {
    const u = await auth(req), l = await loadLounge(body.id);
    if (!inLounge(l, u.name)) fail(403, 'You are not in this room.');
    if (u.muted) fail(403, 'You are muted.');
    const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!text) fail(400, 'Type a message first.');
    chatThrottle('lg:' + u.name.toLowerCase());
    const msg = { id: crypto.randomUUID().slice(0, 8), n: u.name, t: text, ts: Date.now() };
    await editList('lchat:' + l.id, (list, k) => { msg.k = k; return [...list, msg].slice(-LCHAT_MAX); });
    await lpush(l, 'chat', msg);
    await mentionLater(u, text, { kind: 'lobby' });
    return { ok: true, msg };
  },
  async lounge_msgs(req, body) {
    const u = await auth(req), l = await loadLounge(body.id);
    if (!inLounge(l, u.name)) fail(403, 'You are not in this room.');
    return { chat: chatList(await store.get('lchat:' + l.id)).slice(-50) };
  },
  // an open table: anyone in the room can sit down against you (the game is tagged with the room, so it counts on the table)
  async lounge_table(req, body) {
    const u = await auth(req), l = await loadLounge(body.id), now = Date.now();
    if (!inLounge(l, u.name)) fail(403, 'You are not in this room.');
    if (l.kind === 'study') fail(400, 'This is a study room: pick a game to annotate instead.');
    if (l.kind === 'board') fail(400, 'This is a board room: there are no tables.');
    const tc = cleanTc(body.tc), color = body.color === 'w' || body.color === 'b' ? body.color : Math.random() < 0.5 ? 'w' : 'b';
    const players = { w: null, b: null }; players[color] = seatInfo(u, R.category(tc));
    const room = await makeRoom(players, tc, now, null, null, { lounge: l.id });
    await editList('ltab:' + l.id, (list) => [...list.filter((x) => now - x.at < LTABLE_TTL * 1000 && x.by !== u.name), { code: room.code, by: u.name, tc, at: now }].slice(-12), LTABLE_TTL);
    await lpush(l, 'tbl');
    return { code: room.code, snap: snapshot(room, u.name, now, { w: now, b: 0, spec: {} }) };
  },
  // sit at someone's open table (members only)
  async lounge_sit(req, body) {
    const u = await auth(req), l = await loadLounge(body.id), now = Date.now();
    if (!inLounge(l, u.name)) fail(403, 'You are not in this room.');
    const code = String(body.code || '').toUpperCase();
    const { room, result } = await mutateRoom(code, (room) => {
      if (room.lounge !== l.id) fail(400, 'That table is not in this room.');
      if (seatOf(room, u.name) !== 's') return { noWrite: true };
      const c = !room.players.w ? 'w' : !room.players.b ? 'b' : null;
      if (!c) return { noWrite: true };
      room.players[c] = seatInfo(u, room.cat || R.category(room.tc));
      if (room.clock) room.clock.ts = now;
      return { joined: true };
    });
    if (result && result.joined) {
      await RT.publish('room:' + room.code, 's', { v: room.v });
      await editList('ltab:' + l.id, (list) => list.filter((x) => x.code !== room.code), LTABLE_TTL).catch(() => {});
      await lpush(l, 'tbl');
    }
    return { code: room.code, snap: snapshot(room, u.name, now, { w: now, b: now, spec: {} }) };
  },

  // ---------- win streaks ----------
  async streak_board(req) {
    await auth(req);
    const { lb, banned } = await lbBanned(), names = Object.keys(lb), docs = await store.getMany(names.map(strkKey));
    let todo = 0;
    const rows = [];
    for (let i = 0; i < names.length; i++) {
      let d = docs[i];
      if (!d || d.ver !== STRK_VER) { if (todo < 40) { todo++; d = await streakRebuild(names[i]); } else { todo++; continue; } }       // older players are built a few at a time
      rows.push({ name: names[i], ...(banned.has(names[i].toLowerCase()) ? { banned: true } : {}), cur: d.cur, lastTs: d.lastTs || 0, best: d.best, w: d.w, l: d.l, d: d.d, n: d.n, rate: d.rate, tier: Streaks.tierOf(d.cur), bestTier: Streaks.tierOf(d.best), partial: !!d.partial });
    }
    return { rows, min: Streaks.MIN_RATE_GAMES, pending: Math.max(0, todo - 40) };
  },
  // ---------- LIVE TUNE-IN ----------
  // an observing browser asks for work, and sends back evaluations (never scores: the server computes those itself)
  async live_obs(req, body) { const u = await auth(req), h = body.have; return { task: await liveTask(u.name, h && typeof h === 'object' ? { g: String(h.g || ''), n: +h.n, lm: String(h.lm || '') } : null) }; },
  async live_eval(req, body) { const u = await auth(req); return liveEval(u.name, body); },
  async live_feed(req) {
    await auth(req);
    const now = Date.now(), { rows, motm } = await motmUpdate(now);
    return { rows, motm: motm ? { ...motm, row: rows.find((r) => r.code === motm.code) || null } : null, now };
  },
  // ---------- REELS ----------
  async reels_feed(req, body) {
    const u = await auth(req), now = Date.now(), cat = String(body.cat || 'all'), sort = ['best', 'newest', 'trending', 'saved'].includes(body.sort) ? body.sort : 'trending';
    const off = Math.max(0, Math.min(5000, +body.off || 0)), n = Math.max(1, Math.min(12, +body.n || 6));
    let idx = chatList(await store.get(HL_IDX));
    if (sort === 'saved') { const mine = chatList(await store.get('hlsave:' + u.name.toLowerCase())); const set = new Set(mine.map((x) => x.id)); idx = idx.filter((x) => set.has(x.id)); }
    if (Reels.FILTER[cat]) idx = idx.filter((x) => Reels.FILTER[cat].includes(x.k));
    const fires = {};
    if (sort === 'trending' || sort === 'best') { const top = idx.slice(0, 400), rs = await store.getMany(top.map((x) => 'hlr:' + x.id)); top.forEach((x, i) => { fires[x.id] = rs[i] ? rs[i].n || 0 : 0; }); }
    // All + Trending: a random mix of every kind (seeded per visit so paging is stable); every other view keeps its order
    const seed = Number.isInteger(+body.seed) ? +body.seed : 0;
    const list = Reels.diversify(cat === 'all' && sort === 'trending' && seed ? Reels.shuffle(idx, seed) : Reels.rank(idx.slice(), sort === 'saved' ? 'newest' : sort, now, fires));
    const page = list.slice(off, off + n), docs = await store.getMany(page.map((x) => 'hl:' + x.id));
    const [rs, evs, saved] = await Promise.all([store.getMany(page.map((x) => 'hlr:' + x.id)), store.getMany(page.map((x) => 'gev:' + x.g)), store.get('hlsave:' + u.name.toLowerCase())]);
    const mySaved = new Set(chatList(saved).map((x) => x.id)), users = await reelUsers(docs);
    const evArr = evs.map((x) => Reels.evFrom(x));
    { const bg = reelStoryLater(docs, evArr); if (bg) await bg; }
    const reels = docs.map((d, i) => d && d.ver !== 'rejected' && d.ver !== 'pending' && {
      ...reelPublic(d, users), ...reelCopy(d, evArr[i]), ev: evArr[i], fire: rs[i] ? rs[i].n || 0 : 0, fired: !!(rs[i] && (rs[i].by || []).includes(u.name)), saved: mySaved.has(d.id),
    }).filter(Boolean);
    // live reels: games happening now with a confirmed moment (first page, matching filters only)
    let live = [];
    if (!off && (cat === 'all' || cat === 'brilliants' || cat === 'comebacks') && sort !== 'saved') {
      const rows = (await liveBoard(now)).filter((r) => r.hot && r.why && !r.stale).sort((a, b) => b.score - a.score).slice(0, 2);
      live = rows.map((r) => ({ id: 'live:' + r.code, live: true, code: r.code, k: 'live', cat: 'LIVE', head: r.why, text: `${r.w.name} vs ${r.b.name}, move ${Math.ceil(r.moves / 2)}. ${r.viewers ? r.viewers + ' watching.' : ''}`.trim(), w: r.w, b: r.b, board: r.board, evNow: r.ev, score: r.score }));
    }
    const q = await store.get(RQ);
    return { reels: [...live, ...reels], more: off + n < list.length, next: off + n, total: list.length, backfill: q ? { total: q.total, done: q.done, left: q.ids.length } : null };
  },
  async reel_get(req, body) {
    const u = await auth(req), id = String(body.id || ''), d = await store.get('hl:' + id);
    if (!d || d.ver === 'pending' || d.ver === 'rejected') fail(404, 'No such reel.');
    const [r, ev, saved] = await Promise.all([store.get('hlr:' + id), store.get('gev:' + d.g), store.get('hlsave:' + u.name.toLowerCase())]);
    const evA = Reels.evFrom(ev); { const bg = reelStoryLater([d], [evA]); if (bg) await bg; }
    return { reel: { ...reelPublic(d, await reelUsers([d])), ...reelCopy(d, evA), ev: evA, fire: r ? r.n || 0 : 0, fired: !!(r && (r.by || []).includes(u.name)), saved: chatList(saved).some((x) => x.id === id) } };
  },
  async reel_react(req, body) {
    const u = await auth(req), id = String(body.id || ''), d = await store.get('hl:' + id);
    if (!d || d.ver === 'pending' || d.ver === 'rejected') fail(404, 'No such reel.');
    for (let i = 0; i < 6; i++) {
      const cur = await store.get('hlr:' + id), by = cur ? cur.by || [] : [], on = !by.includes(u.name);
      const next = { n: on ? by.length + 1 : by.length - 1, by: on ? [...by, u.name].slice(-5000) : by.filter((x) => x !== u.name), last: Date.now(), v: (cur ? cur.v || 0 : 0) + 1 };
      if (cur ? await store.cas('hlr:' + id, next, cur.v || 0) : await store.create('hlr:' + id, next)) return { fire: next.n, fired: on };
    }
    fail(409, 'Busy, try again.');
  },
  async reel_save(req, body) {
    const u = await auth(req), id = String(body.id || ''), d = await store.get('hl:' + id);
    if (!d || d.ver === 'pending' || d.ver === 'rejected') fail(404, 'No such reel.');
    let on = false;
    await editList('hlsave:' + u.name.toLowerCase(), (list) => { on = !list.some((x) => x.id === id); return on ? [{ id, at: Date.now() }, ...list].slice(0, 500) : list.filter((x) => x.id !== id); });
    return { saved: on };
  },
  // idle browsers help: confirm a highlight, or analyse a slice of an old game (the Reels backfill)
  async reel_job(req) { const u = await auth(req); reelsBackfillLater(); return { job: await reelJobFor(u.name) }; },
  async reel_submit(req, body) { const u = await auth(req); return reelSubmit(u.name, body); },
  // KING OF THE SERVER: the crown, the live frenzy (with the server clock, so every countdown agrees), the reigns and the Kingslayers
  async king_state() {
    if (!(await kingBuild()).changed) await kingPurge();
    const doc = await store.get(KING_KEY);
    const now = Date.now(), fr = doc.frenzy && doc.frenzy.until > now ? doc.frenzy : null;
    return { king: doc.king, frenzy: fr, last: doc.last, hist: doc.hist.slice(0, 20), slayers: kingSlayerList(doc), min: King.MIN, now };
  },
  // STREAK SHOWDOWN: accept or decline an invitation (both accept: the game is made and everyone is told)
  async showdown_answer(req, body) {
    const u = await auth(req), id = String(body.id || '').slice(0, 80), yes = !!body.yes;
    const r = await sdEdit((cur) => SD.answer(cur, id, u.name, yes, Date.now()));
    if (r.error) fail(400, r.error);
    const ev = r.events[0], sd = ev.sd, other = sd.a.toLowerCase() === u.name.toLowerCase() ? sd.b : sd.a, c = SD.copy({ type: 'invite', sd });
    if (ev.type === 'declined' || ev.type === 'accepted') {
      await sdPing([other], { type: ev.type, sd, by: u.name, head: c.head, text: c.text });
      const p = SD.copy({ type: ev.type, sd, by: u.name, public: true });   // and the whole site follows along
      await RT.publish('lobby', 'showdown', { type: ev.type, sd, by: u.name, head: p.head, text: p.text }).catch(() => {});
      return { ok: true, status: ev.type === 'declined' ? 'off' : 'waiting' };
    }
    const code = await showdownGo(sd);
    return { ok: true, status: 'on', code };
  },
  // STREAK HUNT: the hunted (players on a 3+ win streak), the recent streak breaks and your own breaker record
  async streak_hunt(req) {
    const u = await auth(req);
    huntBackfillLater();
    const { lb, banned } = await lbBanned(), names = Object.keys(lb), docs = await store.getMany(names.map(strkKey));
    let todo = 0;
    for (let i = 0; i < names.length; i++) if (!docs[i] || docs[i].ver !== STRK_VER) { if (todo++ < 20) docs[i] = await streakRebuild(names[i]); else docs[i] = null; }
    const top = SH.hunted(docs.map((d, i) => d && { ...d, name: names[i] })).sort(banLast(banned)).slice(0, 15);   // banned players last
    const [lines, feed, mine] = await Promise.all([store.getMany(top.map((d) => slineKey(d.name))), store.get(SBRK_FEED), store.get(sbkKey(u.name))]);
    const me = docs[names.indexOf(u.name)] || (await streakOf(u.name)), myLine = await store.get(slineKey(u.name));
    return {
      hunted: top.map((d, i) => ({ name: d.name, ...(banned.has(d.name.toLowerCase()) ? { banned: true } : {}), cur: d.cur, best: d.best, lastTs: d.lastTs || null, tier: Streaks.tierOf(d.cur), line: SH.lineLive(lines[i], d) })),
      showdowns: await showdownState(u.name), feed: chatList(feed).slice(0, 12), me: { cur: me.cur, best: me.best, line: SH.lineLive(myLine, me), stats: SH.breakerStats(chatList(mine)) },
      min: SH.MIN, ach: SH.ACH.map((a) => ({ key: a.key, label: a.label, need: a.need })), pending: Math.max(0, todo - 20),
    };
  },
  // ON THE LINE: mark your current 3+ streak as one you will defend (a status, nothing is staked)
  async streak_line(req, body) {
    const u = await auth(req), doc = await streakRebuild(u.name);
    if (!body.on) { await store.del(slineKey(u.name)); return { ok: true, line: false }; }
    if (doc.cur < SH.MIN) fail(400, `You need at least ${SH.MIN} wins in a row to put your streak on the line.`);
    await store.set(slineKey(u.name), { nw: SH.lineKeyOf(doc), cur: doc.cur, at: Date.now() });
    return { ok: true, line: true };
  },
  // the Domination Report for one finished game of the asking player
  async streak_report(req, body) {
    const u = await auth(req), id = String(body.id || '');
    if (!GAME_ID_RE.test(id)) fail(400, 'Bad game.');
    const g = await store.get('game:' + id);
    if (!g || ![g.players.w.name, g.players.b.name].includes(u.name)) fail(404, 'No such game of yours.');
    let rows = chatList(await store.get('games:' + u.name.toLowerCase()));
    if (!rows.some((x) => x.id === id)) { await streakRebuild(u.name); rows = chatList(await store.get('games:' + u.name.toLowerCase())); }
    const f = Streaks.report(rows, id);
    if (!f) fail(404, 'That game does not count.');
    const doc = await streakOf(u.name), lb = (await lbGet()) || {}, names = Object.keys(lb).filter((n) => n !== u.name);
    const others = (await store.getMany(names.map(strkKey))).filter((d) => d && d.ver === STRK_VER);
    const above = (cur) => 1 + others.filter((d) => d.cur > cur).length;
    return { facts: f, name: u.name, doc: { cur: doc.cur, best: doc.best, rate: doc.rate, w: doc.w, n: doc.n }, rank: f.cur > 0 || f.prevCur > 0 ? { now: f.cur > 0 ? above(f.cur) : null, before: f.prevCur > 0 ? above(f.prevCur) : null, of: others.length + 1 } : null };
  },

  // ---------- SHUT UP ----------
  async game_shutup(req, body) {
    const u = await auth(req), code = String(body.code || '').toUpperCase(), now = Date.now(), name = typeof body.target === 'string' ? body.target.trim().slice(0, 20) : '';
    if (!name) fail(400, 'Pick a spectator.');
    anonOff(await loadRoom(code), 'SHUT UP');                                 // the answer would tell who the opponent is
    const t = await getUser(name);
    if (!t) fail(404, 'No such player.');
    const [pres, chat] = await Promise.all([store.get('pres:' + code), store.get('gchat:' + code)]);
    const watching = (pres && pres.spec && now - (pres.spec[t.name] || 0) < 60e3) || chatList(chat).some((m) => m.n === t.name && m.s === 's');
    const lt = t.name.toLowerCase();
    const { room, result } = await mutateRoom(code, (r) => {
      const seat = seatOf(r, u.name);
      if (seat !== 'w' && seat !== 'b') fail(403, 'Only the two players can tell a spectator to SHUT UP.');
      if (!r.players.w || !r.players.b || outcome(r).over) fail(400, 'The game is not in progress.');
      if (seatOf(r, t.name) !== 's') fail(400, 'You can only tell a spectator to SHUT UP, not a player.');
      if (!watching) fail(400, 'They are not watching this game.');
      const sh = r.shut = r.shut || { t: {}, cd: {}, lastAt: 0 };
      const e = sh.t[lt] = sh.t[lt] || { name: t.name, w: 0, b: 0 };
      if (e[seat]) fail(409, 'You already told them to SHUT UP.');
      if (now - (sh.cd[seat] || 0) < SU_COOLDOWN) fail(429, 'Easy. Wait a few seconds before telling someone else to SHUT UP.');
      if (now - (sh.lastAt || 0) < SU_GLOBAL) fail(429, 'Easy. One SHUT UP at a time.');
      if (!(e.w || e.b) && Object.values(sh.t).filter((x) => x.w || x.b).length >= SU_MAX) fail(400, 'That is enough silencing for one game.');
      const other = seat === 'w' ? 'b' : 'w', double = !!e[other];
      e[seat] = now; sh.cd[seat] = now; sh.lastAt = now;
      sh.last = { id: crypto.randomUUID().slice(0, 8), k: double ? 'double' : 'su', by: u.name, target: t.name, at: now };
      return { double };
    }, { live: false, req });
    await RT.publish('room:' + room.code, 's', { v: room.v }).catch(() => {});
    await suAnnounce(room, `${u.name} told ${t.name} to SHUT UP.`).catch(() => {});
    if (result.double) await suAnnounce(room, `DOUBLE SHUT UP. ${t.name} is in absolute silence.`).catch(() => {});
    return { ok: true, double: result.double, shut: suView(room, Date.now()) };
  },
  // take back your own SHUT UP (the other player's one stays)
  async game_shutup_revoke(req, body) {
    const u = await auth(req), code = String(body.code || '').toUpperCase(), now = Date.now(), lt = typeof body.target === 'string' ? body.target.trim().toLowerCase().slice(0, 20) : '';
    const { room, result } = await mutateRoom(code, (r) => {
      const seat = seatOf(r, u.name);
      if (seat !== 'w' && seat !== 'b') fail(403, 'Only the two players can do that.');
      const sh = suOf(r), e = sh && sh.t[lt];
      if (!e || !e[seat]) fail(404, 'You have not told them to SHUT UP in this game.');
      e[seat] = 0;
      sh.last = { id: crypto.randomUUID().slice(0, 8), k: 'revoke', by: u.name, target: e.name, at: now };
      return { name: e.name, still: !!(e.w || e.b) };
    }, { live: false, req });
    await RT.publish('room:' + room.code, 's', { v: room.v }).catch(() => {});
    await suAnnounce(room, `${u.name} lifted their SHUT UP on ${result.name}.${result.still ? ' They are still silenced by the other player.' : ' They can talk again.'}`).catch(() => {});
    return { ok: true, shut: suView(room, Date.now()) };
  },

  // ----- puzzle trainer -----
  async puzzle_meta(req) {
    const u = await auth(req); PZ.ready().catch(() => {});                       // the totals are enough here; the index is read meanwhile, for the first puzzle
    const p = (await store.get(pzKey(u))) || PZ.newProgress();
    return { ...(await pzMeta()), ai: PZAI.enabled(), rating: p.rating, n: p.n };
  },
  async puzzle_count(req, body) {
    await auth(req); await pzNeed();
    const { filter, dropped } = PZ.normalizeFilter(body.filter || {});
    const n = PZ.count(filter);
    return { count: n, filter, described: PZ.describe(filter), dropped, relax: n ? [] : PZ.relax(filter) };
  },
  // study chat: one short AI answer about openings, endgames or a position; lines are checked move by move (lib/studyai.js).
  // { off: true } tells the browser to answer with its built-in coach instead (AI off, over the limit, or no answer).
  async study_ask(req, body) {
    const u = await auth(req);
    if (!String(body.q || '').trim()) fail(400, 'Ask a question.');
    if (!STUDY.enabled()) return { off: true, why: 'off' };
    if (!pzAiLimit('st:' + u.name, 15) || !pzAiLimit('sd:' + u.name, 50, 86400e3)) return { off: true, why: 'limit' };
    const out = await STUDY.ask(body);
    return out || { off: true, why: 'error' };
  },
  async puzzle_ai(req, body) {
    const u = await auth(req); await pzNeed();
    if (!pzAiLimit(u.name)) fail(429, 'Easy there: that is a lot of searches in an hour. Use the theme picker for now.');
    const r = await PZAI.interpret(String(body.text || ''));
    const n = r.empty ? 0 : PZ.count(r.filter);
    return { src: r.src, filter: r.filter, understood: r.understood, limits: r.limits, empty: r.empty, count: n, relax: !r.empty && !n ? PZ.relax(r.filter) : [] };
  },
  // the next puzzle for a mode: custom (a filter), ai (a filter made by puzzle_ai), weakness (from past mistakes) or mixed
  async puzzle_next(req, body) {
    const u = await auth(req); await pzNeed();
    const mode = ['custom', 'ai', 'weakness', 'mixed'].includes(body.mode) ? body.mode : 'custom', now = Date.now();
    const p0 = (await store.get(pzKey(u))) || PZ.newProgress();
    const { filter, weak } = PZ.filterFor(mode, mode === 'weakness' || mode === 'mixed' ? body.filter || {} : body.filter, p0);
    const exclude = new Set([...p0.seen.slice(-250), ...(Array.isArray(body.exclude) ? body.exclude.slice(0, 100).map(String) : [])]);
    const adaptive = !!body.adaptive || mode === 'weakness';
    const r = PZ.pick(filter, { exclude, target: adaptive ? PZ.adaptiveTarget(p0) : null });
    if (!r) return { empty: true, filter, described: PZ.describe(filter), relax: PZ.relax(filter), weak: weak || [] };
    await pzEdit(u, (p) => { p.cur = { id: r.id, t0: now, hints: 0, wrong: 0, recorded: false, done: false, gaveUp: false }; });
    return { puzzle: PZ.present(r), filter, described: PZ.describe(filter), matches: PZ.count(filter), mode, weak: weak || [], target: adaptive ? PZ.adaptiveTarget(p0) : null };
  },
  // the daily puzzle: how the streak stands, and with start: true today's puzzle to solve
  async puzzle_daily(req, body) {
    const u = await auth(req); if ((await featOff()).includes('daily')) return { off: true };
    const day = DP.dayIn(body.tz);
    if (body.start) {
      await pzNeed(); const r = DP.puzzleOf(PZ, day);
      if (!r) fail(503, 'There is no puzzle today.');
      await pzEdit(u, (p) => {
        const rated = !!p.daily && (p.daily.tried === day || p.daily.last === day);                              // it counts towards the rating once
        if (p.cur && p.cur.id === r.id && p.cur.daily === day && !p.cur.done) return { noWrite: true };           // carry on, mistakes and all
        p.cur = { id: r.id, t0: Date.now(), hints: 0, wrong: 0, recorded: rated, done: false, gaveUp: false, daily: day };
      });
      return { puzzle: PZ.present(r), day };
    }
    const [p, b] = await Promise.all([store.get(pzKey(u)), store.get('pzday')]), d = (p && p.daily) || DP.fresh(), l = DP.live(d, day), rows = (b && b.rows) || {};
    const bans = Object.keys(rows).length ? (await lbBanned()).banned : new Set();
    return { day, cur: l.cur, done: l.done, missed: l.missed, lost: !l.cur && d.cur > 1 ? d.cur : 0, best: d.best, saves: l.cur ? d.saves - l.missed : d.saves, maxSaves: DP.MAX_SAVES, earn: DP.EARN, next: DP.next(l.cur), week: DP.week(d, day), ...DP.board(rows, day, bans) };
  },
  // a mistake from the list, again
  async puzzle_load(req, body) {
    const u = await auth(req); await pzNeed();
    const r = pzRow(body.id), p0 = (await store.get(pzKey(u))) || PZ.newProgress();
    if (!p0.miss.some((m) => m.id === r.id) && !(p0.race && p0.race.miss.includes(r.id)) && !(p0.cur && p0.cur.id === r.id)) fail(403, 'Only puzzles you have missed can be loaded again.');
    await pzEdit(u, (p) => { p.cur = { id: r.id, t0: Date.now(), hints: 0, wrong: 0, recorded: false, done: false, gaveUp: false }; });
    return { puzzle: PZ.present(r), mode: 'retry' };
  },
  // one move by the player. A wrong move is reported (and counted once as a failed puzzle); the right one brings the opponent's reply,
  // and the last one finishes the puzzle: only then does the server say how it went and reveal the themes.
  async puzzle_move(req, body) {
    const u = await auth(req); await pzNeed();
    const r = pzRow(body.id), step = Math.floor(+body.step), now = Date.now();
    const c = PZ.checkMove(r, step, String(body.move || '').slice(0, 5));
    if (c.bad === 'illegal' || c.bad === 'step') fail(400, 'That is not a legal move here.');
    const { p, out } = await pzEdit(u, (p) => {
      if (!p.cur || p.cur.id !== r.id) fail(409, 'This puzzle is not the one you are on. Start it from the trainer.');
      const cur = p.cur;
      if (!c.ok) {
        cur.wrong++;
        if (cur.recorded) return { wrong: true, counted: false };
        cur.recorded = true; if (cur.daily) (p.daily = p.daily || DP.fresh()).tried = cur.daily;
        return { wrong: true, counted: true, res: PZ.record(p, { id: r.id, rating: r.rating, themes: r.themes, ok: false, ms: now - cur.t0, now }) };
      }
      if (!c.done) return { noWrite: true };
      const clean = !cur.wrong && !cur.hints && !cur.gaveUp;
      cur.done = true;
      const day = cur.daily ? DP.finish((p.daily = p.daily || DP.fresh()), cur.daily) : null;                     // today's puzzle: the streak
      if (cur.recorded) return { done: true, clean: false, counted: false, day };
      cur.recorded = true; if (cur.daily) p.daily.tried = cur.daily;
      return { done: true, clean, counted: true, day, res: PZ.record(p, { id: r.id, rating: r.rating, themes: r.themes, ok: clean, ms: now - cur.t0, now }) };
    });
    if (out.wrong) return { correct: false, counted: out.counted, rating: out.res ? out.res.after : p.rating, delta: out.res ? out.res.delta : 0 };
    if (!out.done) return { correct: true, reply: c.reply, next: c.next };
    if (out.day) await dailyBoardAdd(u, p.daily).catch((e) => console.error('daily board not saved:', e && e.message));
    return { correct: true, done: true, ...(out.day ? { daily: out.day } : {}), mate: c.mate, alt: c.alt, clean: out.clean, counted: out.counted, rating: p.rating, delta: out.res ? out.res.delta : 0, puzzleRating: r.rating, themes: r.themes.filter((t) => PZ.THEME_BY_ID.has(t)).map((t) => ({ id: t, label: PZ.labelOf(t) })) };
  },
  async puzzle_hint(req, body) {
    const u = await auth(req); await pzNeed();
    const r = pzRow(body.id), step = Math.floor(+body.step), level = +body.level >= 2 ? 2 : 1;
    if (!(step >= 1 && step < r.mv.length && step % 2 === 1)) fail(400, 'No hint for that step.');
    await pzEdit(u, (p) => { if (!p.cur || p.cur.id !== r.id) fail(409, 'This puzzle is not the one you are on. Start it from the trainer.'); p.cur.hints++; });
    return { hint: PZ.hintFor(r, step, level), level };
  },
  // "show the solution": counts as a failed puzzle (once), then the whole line and the facts are available
  async puzzle_solution(req, body) {
    const u = await auth(req); await pzNeed();
    const r = pzRow(body.id), now = Date.now();
    const { p, out } = await pzEdit(u, (p) => {
      if (!p.cur || p.cur.id !== r.id) fail(409, 'This puzzle is not the one you are on. Start it from the trainer.');
      p.cur.gaveUp = true;
      if (p.cur.recorded) return { counted: false };
      p.cur.recorded = true; if (p.cur.daily) (p.daily = p.daily || DP.fresh()).tried = p.cur.daily;
      return { counted: true, res: PZ.record(p, { id: r.id, rating: r.rating, themes: r.themes, ok: false, ms: now - p.cur.t0, now }) };
    });
    const f = PZ.reviewFacts(r);
    return { facts: f, counted: out.counted, rating: p.rating, delta: out.res ? out.res.delta : 0 };
  },
  // the verified facts for a finished puzzle (solved, or the solution was shown)
  async puzzle_review(req, body) {
    const u = await auth(req); await pzNeed();
    const r = pzRow(body.id), p = (await store.get(pzKey(u))) || PZ.newProgress();
    if (!pzFinished(p, r.id)) fail(403, 'Finish the puzzle first, or show the solution.');
    return { facts: PZ.reviewFacts(r) };
  },
  // the explanation in words: written by the AI from those facts when it is on and the text checks out, otherwise built in
  async puzzle_explain(req, body) {
    const u = await auth(req); await pzNeed();
    const r = pzRow(body.id), p = (await store.get(pzKey(u))) || PZ.newProgress();
    if (!pzFinished(p, r.id)) fail(403, 'Finish the puzzle first, or show the solution.');
    if (pzExplained.has(r.id)) return pzExplained.get(r.id);
    const facts = PZ.reviewFacts(r);
    const out = pzAiLimit('x:' + u.name, 40) ? await PZAI.explain(facts) : { text: PZAI.templateExplain(facts), src: 'template' };
    pzExplained.set(r.id, out); if (pzExplained.size > 300) pzExplained.delete(pzExplained.keys().next().value);
    return out;
  },
  // ----- the positions from your own games where a move cost you most (public/mistakes.js); found by the move stats (mlog) -----
  // The answer names the position and the move played; the browser's engine judges what is played instead. Nothing here is rated.
  async puzzle_mine(req, body) {
    const u = await auth(req), { list, doc } = await mineList(u), st = doc.k, id = (x) => x.g + ':' + x.p;
    const sum = { total: 0, fixed: 0 }; for (const x of list) { const s = st[id(x)]; if (s && s.r === 'skip') continue; sum.total++; if (s && s.r === 'ok') sum.fixed++; }
    if (body.count) return sum;
    const ex = new Set((Array.isArray(body.exclude) ? body.exclude : []).slice(0, 100).map(String)), gone = [];
    const open = list.filter((x) => !ex.has(id(x)) && !(st[id(x)] && st[id(x)].r !== 'miss')), fresh = open.filter((x) => !st[id(x)]);
    // the latest games' first, in no fixed order; then the ones missed before, longest ago first
    const top = fresh.splice(0, 8); for (let i = top.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [top[i], top[j]] = [top[j], top[i]]; }
    const order = [...top, ...fresh, ...open.filter((x) => st[id(x)]).sort((a, b) => st[id(a)].at - st[id(b)].at)];
    let puzzle = null;
    let games = [], from = 0;                                             // read one at first, then in batches: most games are there
    for (let i = 0; i < order.length && !puzzle; i++) {
      if (i >= from + games.length) { from = i; games = await store.getMany(order.slice(i, i + (i ? 40 : 1)).map((y) => 'game:' + y.g)); }
      const x = order[i], g = games[i - from], rep = g && Array.isArray(g.hist) && Dmg.replay(g.hist), h = rep && g.hist[x.p - 1], pos = rep && rep.states[x.p - 1];
      if (!h || !pos || pos.turn !== x.c) { gone.push(id(x)); continue; }                                      // the game is gone
      const last = g.hist[x.p - 2];
      puzzle = { id: id(x), game: x.g, ply: x.p, pos, last: last ? { from: last.from, to: last.to } : null, uci: MStats.uciOf(h), san: x.san, kind: x.k, opp: x.o, at: x.t };
    }
    if (gone.length) { await mineMark(u, gone, 'skip'); sum.total -= gone.length; }
    return { ...sum, puzzle };
  },
  async puzzle_mine_done(req, body) {
    const u = await auth(req), id = String(body.id || ''), res = String(body.res || '');
    if (!['ok', 'miss', 'skip'].includes(res)) fail(400, 'Bad result.');
    if (!(await mineList(u)).list.some((x) => x.g + ':' + x.p === id)) fail(404, 'That position is not one of yours.');
    await mineMark(u, id, res);
    return {};
  },
  async puzzle_stats(req) {
    const u = await auth(req);
    return pzSummary((await store.get(pzKey(u))) || PZ.newProgress());
  },

  // ----- board rooms: members share one blank board (place pieces anywhere, then play) and leave notes -----
  async lounge_board(req, body) {
    const u = await auth(req), l = await loadLounge(body.id), op = String(body.op || '');
    if (!inLounge(l, u.name)) fail(403, 'You are not in this room.');
    if (l.kind !== 'board') fail(400, 'This is not a board room.');
    for (let i = 0; i < 6; i++) {
      const cur = await store.get('lboard:' + l.id), d = cur ? { ...cur, board: cur.board.slice(), hist: cur.hist.slice(), notes: cur.notes.slice() } : boardNew(), play = d.mode === 'play';
      const setup = () => { if (play) fail(400, 'Go back to placing pieces first.'); };
      if (op === 'put') { setup(); const sq = Math.floor(+body.sq), pc = body.piece == null ? null : String(body.piece); if (!(sq >= 0 && sq < 64) || (pc !== null && !/^[wb][KQRBNP]$/.test(pc))) fail(400, 'Bad square.'); d.board[sq] = pc; }
      else if (op === 'clear') { setup(); d.board = new Array(64).fill(null); }
      else if (op === 'standard') { setup(); d.board = Chess.initial().board; d.turn = 'w'; }
      else if (op === 'shift') {   // move a piece already on the board (to = -1 takes it off)
        setup(); const f = Math.floor(+body.from), t = Math.floor(+body.to);
        if (!(f >= 0 && f < 64) || !d.board[f] || !(t === -1 || (t >= 0 && t < 64))) fail(400, 'Bad square.');
        const pc = d.board[f]; d.board[f] = null; if (t >= 0) d.board[t] = pc;
      }
      else if (op === 'turn') { setup(); d.turn = body.turn === 'b' ? 'b' : 'w'; }
      else if (op === 'mode') { if (body.mode === 'play') { d.mode = 'play'; d.hist = []; } else { d.mode = 'setup'; d.hist = []; } }
      else if (op === 'move') {
        if (!play) fail(400, 'Start playing first.');
        const st = boardSt(d), ms = Chess.legalMoves(st).filter((m) => m.from === +body.from && m.to === +body.to), m = ms.find((x) => x.promo === 'Q') || ms[0];
        if (!m) fail(400, 'That move is not legal now.');
        d.hist.push({ from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}) }); d.hist = d.hist.slice(-600);
      }
      else if (op === 'undo') { if (!d.hist.length) return { ok: true, board: d }; d.hist.pop(); }
      else if (op === 'note') {
        if (u.muted) fail(403, 'You are muted.');
        const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 240); if (!text) fail(400, 'Write a note first.');
        d.notes = [...d.notes, { id: crypto.randomUUID().slice(0, 8), by: u.name, text, ply: play ? d.hist.length : 0, at: Date.now() }].slice(-200);
      }
      else if (op === 'ndel') {
        const n = d.notes.find((x) => x.id === String(body.note || '')); if (!n) return { ok: true, board: d };
        if (n.by !== u.name && l.owner !== u.name) fail(403, 'You can only remove your own notes.');
        d.notes = d.notes.filter((x) => x !== n);
      }
      else fail(400, 'Unknown action.');
      d.v = (d.v || 0) + 1;
      if (cur ? await store.cas('lboard:' + l.id, d, cur.v) : await store.create('lboard:' + l.id, d)) { await lpush(l, 'tbl'); return { ok: true, board: d }; }
    }
    fail(409, 'Busy. Try again.');
  },

  // ----- study rooms: members annotate a game together, Stockfish (in each browser) checks the verdicts -----
  // choose the game to study (from the archive); starts a fresh set of notes
  async lounge_study_pick(req, body) {
    const u = await auth(req), l = await loadLounge(body.id), id = String(body.game || '');
    if (!inLounge(l, u.name)) fail(403, 'You are not in this room.');
    if (l.kind !== 'study') fail(400, 'This is not a study room.');
    if (!GAME_ID_RE.test(id)) fail(400, 'That is not a game.');
    const g = await store.get('game:' + id);
    if (!g || !(g.hist || []).length) fail(404, 'That game is not in the archive.');
    // a game from a private room stays in that room: its moves would otherwise reach this room's members
    if (g.lounge && g.lounge !== l.id) {
      if (!(await canSeePrivate(g.lounge, g, u))) fail(404, 'That game is not in the archive.');
      fail(400, 'That game was played in another private room, so it cannot be studied here.');
    }
    const study = { v: 1, by: u.name, at: Date.now(), game: { id, w: g.players.w.name, b: g.players.b.name, result: g.result, hist: g.hist.slice(0, 300).map((m) => ({ from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}) })) }, notes: [] };
    await store.set('lstudy:' + l.id, study);
    await lpush(l, 'tbl');
    return { ok: true };
  },
  // one note per member per move: a mark (!! ! !? ?! ? ??) and/or a comment
  async lounge_study_note(req, body) {
    const u = await auth(req), l = await loadLounge(body.id), ply = Math.floor(+body.ply);
    if (!inLounge(l, u.name)) fail(403, 'You are not in this room.');
    if (u.muted) fail(403, 'You are muted.');
    const mark = ['!!', '!', '!?', '?!', '?', '??'].includes(body.mark) ? body.mark : '', text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
    if (!mark && !text) fail(400, 'Pick a mark or write a comment.');
    for (let i = 0; i < 6; i++) {
      const st = await store.get('lstudy:' + l.id);
      if (!st) fail(404, 'Pick a game to study first.');
      if (!(ply >= 1 && ply <= st.game.hist.length)) fail(400, 'No such move.');
      const next = { ...st, v: (st.v || 0) + 1, notes: [...st.notes.filter((n) => !(n.by === u.name && n.ply === ply)), { id: crypto.randomUUID().slice(0, 8), ply, by: u.name, mark, text, at: Date.now() }].slice(-400) };
      if (await store.cas('lstudy:' + l.id, next, st.v)) { await lpush(l, 'tbl'); return { ok: true }; }
    }
    fail(409, 'Busy. Try again.');
  },
  async lounge_study_del(req, body) {
    const u = await auth(req), l = await loadLounge(body.id), nid = String(body.note || '');
    if (!inLounge(l, u.name)) fail(403, 'You are not in this room.');
    for (let i = 0; i < 6; i++) {
      const st = await store.get('lstudy:' + l.id);
      if (!st) return { ok: true };
      const n = st.notes.find((x) => x.id === nid);
      if (!n) return { ok: true };
      if (n.by !== u.name && l.owner !== u.name) fail(403, 'You can only remove your own notes.');
      if (await store.cas('lstudy:' + l.id, { ...st, v: (st.v || 0) + 1, notes: st.notes.filter((x) => x.id !== nid) }, st.v)) { await lpush(l, 'tbl'); return { ok: true }; }
    }
    fail(409, 'Busy. Try again.');
  },

  // ---------- anonymous matchmaking ----------
  async mm_get(req) {
    await authFast(req);
    const q = MM.norm(await store.get(MMQ)); MM.prune(q, Date.now());
    const u = await auth(req);
    return { tcs: MM.TCS, waiting: MM.waiting(q), searching: q.list.length, boost: ANON_BOOST, duty: await mmDuty(u) };
  },
  async mm_join(req, body) {
    // no time control: any (picked together once paired); or one (tc) or several (tcs) set in advance. any: any rating gap
    const u = await auth(req), raw = Array.isArray(body.tcs) && body.tcs.length ? body.tcs : body.tc ? [body.tc] : MM.TCS;
    const tcs = [];
    for (const t of raw.slice(0, MM.TCS.length)) {
      const x = t && { base: +t.base, inc: +t.inc };
      if (!MM.validTc(x)) fail(400, 'Pick one of the time controls.');
      if (!tcs.some((y) => MM.tcKey(y) === MM.tcKey(x))) tcs.push(x);
    }
    const tc = tcs[0], same = (e) => MM.tcsOf(e).map(MM.tcKey).join() === tcs.map(MM.tcKey).join();
    const mine = await curGames(u.name, Date.now(), null).catch(() => []);
    if (mine.length) fail(409, 'Finish the game you are playing first.');
    if (await placingNow(u)) fail(409, `Play your ${Place.GAMES} placement games first: they set your rating. Find them on the home page.`);
    const opts = tcs.map((t) => { const rt = R.show(R.ratingOf(u, R.category(cleanTc(t)))); return { tc: t, r: rt.r, prov: rt.prov }; });
    let fresh = false;
    const { q } = await mmStep((q, now) => {
      const cur = MM.find(q, u.name);
      if (cur) { if (same(cur)) { cur.hb = now; if (body.any) cur.any = true; return; } fail(409, 'You are already searching. Cancel first to change the time control.'); }   // the same search again: fine ("any" can be turned on while waiting)
      MM.join(q, { name: u.name, tcs: opts, any: !!body.any }, now); fresh = true;
    });
    const st = MM.state(q, u.name, Date.now());
    // nobody to play yet: a call to everyone online ("up for the challenge?", never who); at most one call a minute, so a
    // busy queue doesn't flood the lobby. The call has an id: saying Not now to it counts as a skip (mm_skip).
    if (fresh && st.state === 'searching' && await store.create('mmann:call', { at: Date.now() }, 60).catch(() => false)) {
      const call = crypto.randomUUID().slice(0, 8);
      await store.set(MM_CALL, { id: call, at: Date.now(), by: u.name }, 300);
      await RT.publish('lobby', 'mmwait', { call, n: st.searching, ...(tcs.length < MM.TCS.length ? { tc } : {}), boost: ANON_BOOST }).catch(() => {});
    }
    return st;
  },
  // pick the time control after being paired (lib/matchmaking.js: same pick = it, different = a coin flip)
  async mm_pick(req, body) {
    const u = await authFast(req), lname = u.name.toLowerCase(), k = String(body.tc || '');
    const { q } = await mmStep((q) => {
      const m = q.made[lname];
      if (!m || m.tc || !m.opts.some((t) => MM.tcKey(t) === k)) return { noWrite: true };
      for (const x of Object.values(q.made)) if (x.code === m.code) x.pick[lname] = k;   // both players' copies
    });
    const st = MM.state(q, u.name, Date.now());
    if (st.state === 'matched') await mmRoom(q.made[lname]).catch(() => {});
    return st;
  },
  // Not now to a call ("up for the challenge?"): a skip, once per call. MM_SKIPS skips a week (since your last anonymous
  // game) and your next rated game has to be an anonymous one.
  async mm_skip(req, body) {
    const u = await auth(req), call = await store.get(MM_CALL);
    if (call && call.id === String(body.call || '') && Date.now() - call.at < 120e3 && call.by !== u.name && !(await placingNow(u)))
      await editList(mmSkipKey(u.name), (l) => (l.some((x) => x.call === call.id) ? l : [...l.filter((x) => Date.now() - x.at < WEEK_MS), { at: Date.now(), call: call.id }]), WEEK_MS / 1000);
    return { duty: await mmDuty(u) };
  },
  async mm_poll(req) {
    const u = await authFast(req);
    const { q } = await mmStep((q, now) => (MM.beat(q, u.name, now) ? undefined : { noWrite: true }));
    const st = MM.state(q, u.name, Date.now()), lname = u.name.toLowerCase();
    if (st.state === 'matched') {
      const room = await loadRoom(st.code).catch(() => null);
      if (room && outcome(room).over) {                  // that game is finished: the pairing is spent, you are free to search again
        await mutateMM((x) => { if (!x.made[lname] || x.made[lname].code !== st.code) return { noWrite: true }; delete x.made[lname]; });
        return { state: 'idle' };
      }
      await mmRoom(q.made[lname]).catch(() => {});      // repairs a pairing whose room was not made yet
    }
    return st;
  },
  async mm_cancel(req) {
    const u = await authFast(req);
    const { q } = await mutateMM((q, now) => { MM.prune(q, now); if (!MM.cancel(q, u.name)) return { noWrite: true }; });
    return MM.state(q, u.name, Date.now());             // already matched: the game stands (it is "matched", with its code)
  },
  // ---------- server records ----------
  async records_get(req) {
    await auth(req); await recordsSeed(); await recordsStreakFix().catch((e) => console.error('streak record check failed:', e && e.message));
    { const bg = later(recordsGameSeed()); if (bg) await bg; }
    const d = await recDoc(), now = Date.now();
    return { ...Rec.view(d, now), feed: (d.feed || []).map((x) => ({ ...x, label: Rec.CATS[x.cat].label, text: Rec.copy(x.cat, x, x.scope).text })), now };
  },
  async admin_records_season(req, body) {
    await needAdmin(req);
    const len = body.len === 'month' ? 'month' : +body.len;
    let ok = true; await mutateRecords((d, now) => { ok = Rec.setLen(d, len, now); return ok; });
    if (!ok) fail(400, 'A season is a calendar month or 1 to 365 days.');
    return routes.records_get(req);
  },
  // ---------- stats leaderboard ----------
  // Counting in the players' browsers: a browser asks for a game, searches the positions it is told to with its own Stockfish, and sends the scores back.
  // A game is leased to one browser at a time, and never to one of its own players.
  async stats_job(req, body) {
    // tab: one browser tab's id, so several tabs of one account each count a different game
    const me = (await auth(req)).name, tab = String((body && body.tab) || '').slice(0, 40);
    const [job] = await statsClaim(me, tab, 1);
    return { job: job || null };
  },
  async stats_submit(req, body) {
    const me = (await auth(req)).name, r = await statsSubmitOne(me, String(body.tab || '').slice(0, 40), String(body.id || ''), body.res);
    const q = await store.get(MQ);
    return { done: r.done, pending: q ? q.ids.length : 0, total: q ? Math.max(q.total || 0, q.ids.length) : 0 };
  },
  // Count faster in one call per batch: send finished results, get the next round of a game straight back, and claim
  // several new games ahead (held for MS_HOLD), so the engines never wait on the server. have: games the tab already holds; release: games it won't count.
  async stats_sync(req, body) {
    // the server stops a request at 10 s, and finishing a game (stats, records, reels) takes many reads and writes:
    // work to a budget and hand back what's left (retry) for the next call instead of being cut off mid-way
    const t0 = Date.now(), END = t0 + 7000, me = (await auth(req)).name, tab = String(body.tab || '').slice(0, 40), results = [], retry = []; let slow = 0;
    for (const x of (Array.isArray(body.done) ? body.done : []).slice(0, 32)) {
      const id = String((x && x.id) || '');
      if (Date.now() + slow > END) { retry.push(id); continue; }        // start another only if the slowest one so far still fits
      const t1 = Date.now();
      try { results.push({ id, ...(await statsSubmitOne(me, tab, id, x.res, true)) }); }
      catch (e) { results.push(e && e.code === 409 ? { id, gone: true } : { id, error: (e && e.message) || 'failed' }); }   // gone: already recorded (an earlier call that timed out) or taken back
      slow = Math.max(slow, Date.now() - t1);
    }
    for (const id of (Array.isArray(body.release) ? body.release : []).slice(0, 32).map(String)) {
      const l = await store.get('mlease:' + id); if (l && l.by === me && (l.tab || '') === tab) await store.del('mlease:' + id).catch(() => {});
    }
    const want = Math.max(0, Math.min(16, Math.floor(+body.want || 0))), skip = new Set((Array.isArray(body.have) ? body.have : []).slice(0, 128).map(String));
    const jobs = want && Date.now() + Math.max(slow, 1500) < END ? await statsClaim(me, tab, want, MS_HOLD, skip, END, 400) : [], q = await store.get(MQ);
    return { results, retry, jobs, why: jobs.why || null, more: !!jobs.more, pending: q ? q.ids.length : 0, total: q ? Math.max(q.total || 0, q.ids.length) : 0, ms: Date.now() - t0 };
  },
  // Engine work for a host without an engine (LITE): fair-play analysis and the Damage Report, in players' browsers (see bjClaim)
  async engine_job(req, body) {
    const me = (await auth(req)).name, tab = String((body && body.tab) || '').slice(0, 40);
    return { job: await bjClaim(me, tab) };
  },
  async engine_submit(req, body) {
    const me = (await auth(req)).name;
    return bjSubmit(me, String(body.tab || '').slice(0, 40), String(body.kind || ''), String(body.id || ''), body.res);
  },
  async stats_board(req) {
    await auth(req);
    { const bg = later(statsKick(req)); if (bg) await bg; }                               // older games are counted a few at a time, in the background (kept alive past the response)
    const { lb, banned } = await lbBanned(), names = Object.keys(lb), q = await store.get(MQ);
    const rows = (await store.getMany(names.map((n) => 'mstat:' + n.toLowerCase()))).map((r, i) => (r && r.ver === STATS_VER && r.t && r.t.n ? { name: names[i], ...(banned.has(names[i].toLowerCase()) ? { banned: true } : {}), games: r.games, ...r.t } : null)).filter(Boolean);
    const [last, lock, merr, mcur] = await Promise.all([store.get('mlast'), store.get('mlock'), store.get('merr'), store.get('mcur')]);
    // the status of the Stockfish checks: counting (a browser or the server is on it), waiting for a browser, or idle
    const pending = q ? q.ids.length : 0, leases = pending ? (await store.getMany(q.ids.slice(0, 40).map((id) => 'mlease:' + id))).filter(leaseLive) : [];
    const counting = leases.length || (lock && Date.now() - lock.at < 120e3);
    return { rows, pending, total: q ? Math.max(q.total || 0, q.ids.length) : 0, depth: MS_DEPTH, verifyDepth: MS_VERIFY_DEPTH, status: { state: counting ? 'working' : pending ? 'waiting' : 'idle', helpers: new Set(leases.map((l) => l.by + '|' + (l.tab || ''))).size, lastAt: last && last.ver === STATS_VER ? last.at : null, done: last && last.ver === STATS_VER ? last.done : 0, now: Date.now(), current: mcur && Date.now() - mcur.at < 600e3 ? { done: mcur.done, total: mcur.total } : null, error: merr && Date.now() - merr.at < 3600e3 ? { msg: merr.msg, at: merr.at } : null } };
  },
  // the games and moves behind one number: a player's most recent brilliant moves, blunders, ... (newest first)
  async stats_moves(req, body) {
    await auth(req);
    const kind = String(body.kind || ''), t = await getUser(String(body.name || '').trim());
    if (!MLOG_CAP[kind]) fail(400, 'No such kind of move.');
    if (!t) fail(404, 'No such player.');
    const [log, st] = await Promise.all([store.get('mlog:' + t.name.toLowerCase()), store.get('mstat:' + t.name.toLowerCase())]);
    const list = ((log && log.k && log.k[kind]) || []).slice(0, MLOG_CAP[kind]);
    return { name: t.name, kind, total: (st && st.ver === STATS_VER && st.t && st.t[kind]) || 0, games: (st && st.ver === STATS_VER && st.games) || 0, list: st && st.ver === STATS_VER ? list : [] };
  },

  // ---------- profile pictures ----------
  // the browser shrinks the picture to a small square first; the server only accepts a small png/jpeg/webp
  async avatar_set(req, body) {
    const u = await auth(req), img = String(body.img || '');
    const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+=*)$/.exec(img);
    // still pictures are shrunk by the browser first (small); a GIF or animated WebP is kept as it is so it stays animated (up to 400 KB)
    const max = m && (m[1] === 'gif' || m[1] === 'webp') ? 560000 : 70000;
    if (!m || img.length > max) fail(400, m && (m[1] === 'gif' || m[1] === 'webp') ? 'That animation is too big. Keep it under 400 KB.' : 'That picture is not usable. Pick a png, jpg, webp or gif.');
    const head = Buffer.from(m[2].slice(0, 24), 'base64'), is = { png: head[0] === 0x89 && head.toString('latin1', 1, 4) === 'PNG', jpeg: head[0] === 0xff && head[1] === 0xd8, gif: /^GIF8[79]a/.test(head.toString('latin1', 0, 6)), webp: head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP' };
    if (!is[m[1]]) fail(400, 'That file is not really a ' + m[1] + ' picture.');
    chatThrottle('av:' + u.name.toLowerCase());
    const at = Date.now();
    await store.set('avatar:' + u.name.toLowerCase(), { img, at });
    const t = await getUser(u.name); t.avAt = at; await saveUser(t); authCache.delete(u.name.toLowerCase());
    return { ok: true, at };
  },
  async avatar_clear(req) {
    const u = await auth(req);
    await store.del('avatar:' + u.name.toLowerCase());
    const t = await getUser(u.name); delete t.avAt; await saveUser(t); authCache.delete(u.name.toLowerCase());
    return { ok: true };
  },
  async admin_avatar_clear(req, body) {
    await needAdmin(req);
    const t = await getUser(String(body.name || '')); if (!t) fail(404, 'No such player.');
    await store.del('avatar:' + t.name.toLowerCase()); delete t.avAt; await saveUser(t); authCache.delete(t.name.toLowerCase());
    return { ok: true };
  },

  // ---------- GIFs in chat: a search through Giphy (needs GIPHY_API_KEY); without a key people paste a GIF link ----------
  async gif_search(req, body) {
    const u = await auth(req);
    const key = process.env.GIPHY_API_KEY;
    if (!key) return { gifs: [], nokey: true };
    chatThrottle('gif:' + u.name.toLowerCase());
    const q = String(body.q || '').trim().slice(0, 60);
    const url = `https://api.giphy.com/v1/gifs/${q ? 'search' : 'trending'}?api_key=${encodeURIComponent(key)}&limit=24&rating=pg-13${q ? '&q=' + encodeURIComponent(q) : ''}`;
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok) fail(502, 'GIF search is not available right now.');
      const j = await r.json();
      const clean = (x) => String(x || '').split('?')[0].replace(/^https:\/\/media\d+\.giphy\.com\//, 'https://media.giphy.com/');
      return { gifs: (j.data || []).map((g) => ({ prev: clean(g.images && g.images.fixed_height_small && g.images.fixed_height_small.url), url: clean(g.images && g.images.fixed_height && g.images.fixed_height.url) })).filter((g) => /^https:\/\/media\.giphy\.com\//.test(g.url) && /^https:\/\/media\.giphy\.com\//.test(g.prev)) };
    } catch (e) { if (e instanceof HttpError) throw e; fail(502, 'GIF search is not available right now.'); }
    finally { clearTimeout(timer); }
  },

  async chat_delete(req, body) {
    const u = await auth(req), id = String(body.id || '').slice(0, 16);
    if (await dropOwnMessage('chat:lobby', id, u, 'name', await isStaff(u))) await RT.publish('lobby', 'chatdel', { id });
    return { ok: true };
  },
  async game_chat_delete(req, body) {
    const code = String(body.code || '').toUpperCase(), u = await auth(req), room = await roomFor(code), id = String(body.id || '').slice(0, 16);
    await privateGate(room, u);
    if (await dropOwnMessage('gchat:' + room.code, id, u, 'n', !!u.admin)) await gchatPush(room, { id }, 'cd');
    return { ok: true };
  },
  async tour_chat_delete(req, body) {
    const u = await auth(req), t = await loadTour(body.id);
    await dropOwnMessage('tchat:' + t.id, body.mid, u, 'n', await isStaff(u));
    return { ok: true };
  },
  async lounge_chat_delete(req, body) {
    const u = await auth(req), l = await loadLounge(body.id);
    if (!inLounge(l, u.name)) fail(403, 'You are not in this room.');
    if (await dropOwnMessage('lchat:' + l.id, body.mid, u, 'n', false)) await lpush(l, 'cd', { id: String(body.mid) });
    return { ok: true };
  },

  // ---------- feature requests: everyone can ask for a feature and vote; admins set the status ----------
  // ---------- the site poll: one question for everyone, set in SITE_POLL; one vote per account (it can be changed) ----------
  // games waiting for this player (play reminders on every page): tournament matches and their title match.
  // Cycle games come from cycle_get, which the page already loads.
  async nudge_get(req) {
    const u = await authFast(req), now = Date.now();
    const [toursRaw, wcd] = await Promise.all([store.get('tours'), wcGet().catch(() => WC.fresh())]);
    const tours = await tourNextFor(u.name, toursRaw, now);
    let title = null; const c = wcd.cycle, M = c && c.phase === 'match' && c.match;
    if (M && [M.champ, M.challenger].some((n) => n && n.toLowerCase() === u.name.toLowerCase())) {
      const room = await loadRoom(M.code).catch(() => null);
      if (room && room.match && !room.match.done) {
        const pts = Match.score(room.match).pts, me = u.name === M.champ ? M.champ : M.challenger, opp = me === M.champ ? M.challenger : M.champ;
        title = { code: M.code, no: c.no, opp, champ: M.champ === u.name, mine: pts[me] || 0, theirs: pts[opp] || 0, games: room.match.games.length, live: room.moves.length > 0 && !outcome(room).over };
      }
    }
    return { tours, title };
  },
  async poll_get(req) {
    const u = await auth(req), p = SITE_POLL; if (!p) return { poll: null };
    const v = (await store.inServer('1', () => store.get('poll:' + p.id))) || { votes: {} };
    const mine = v.votes[u.name.toLowerCase()];
    const me = u.name.toLowerCase(), ideas = v.ideas || {}, myIdea = ideas[me];
    // players' ideas are options too: everyone sees them and can back any number of them (most backed first)
    const list = Object.entries(ideas).map(([k, x]) => ({ k, name: x.name, t: x.t, at: x.at, n: (x.up || []).length, mine: (x.up || []).includes(me), own: k === me,
      ...(u.admin ? { opt: v.votes[k] == null ? null : v.votes[k] } : {}) })).sort((a, b) => b.n - a.n || a.at - b.at);
    return { poll: { id: p.id, q: p.q, sub: p.sub, opts: p.opts, mine: mine == null ? null : mine, counts: mine == null && !u.admin ? null : pollCounts(v),
      idea: p.idea || null, myIdea: myIdea ? myIdea.t : '', ...(p.idea ? { ideas: list } : {}) } };
  },
  // a player's own idea for the poll's problem (polls with `idea` only): one per account, can be edited or cleared
  async poll_idea(req, body) {
    const u = await auth(req), p = SITE_POLL;
    if (!p || !p.idea || String(body.id) !== p.id) fail(404, 'That poll has ended.');
    if (u.muted) fail(403, 'You are muted.');
    const t = String(body.t || '').replace(/[ \t]+/g, ' ').trim().slice(0, 500), k = u.name.toLowerCase();
    if (t && t.length < 5) fail(400, 'Write a little more (at least 5 letters).');
    if (!(await store.create('pidea:' + k, 1, 5))) fail(429, 'Slow down a little.');
    let out = null;
    for (let i = 0; i < 6 && !out; i++) {
      const cur = await store.inServer('1', () => store.get('poll:' + p.id)), ideas = { ...((cur && cur.ideas) || {}) };
      if (t) ideas[k] = { name: u.name, t, at: Date.now(), up: ideas[k] && ideas[k].t === t ? ideas[k].up || [] : [] }; else delete ideas[k];   // new wording: its backing starts again
      const next = { ...(cur || { votes: {} }), v: ((cur && cur.v) || 0) + 1, ideas };
      if (await store.inServer('1', () => (cur ? store.cas('poll:' + p.id, next, cur.v || 0) : store.create('poll:' + p.id, next)))) out = next;
    }
    if (!out) fail(409, 'Busy, try again.');
    return { ok: true, myIdea: t };
  },
  // back (or stop backing) another player's idea; an admin can remove one
  async poll_idea_vote(req, body) {
    const u = await auth(req), p = SITE_POLL, k = String(body.k || '').toLowerCase().slice(0, 40), me = u.name.toLowerCase();
    if (!p || !p.idea || String(body.id) !== p.id) fail(404, 'That poll has ended.');
    if (body.del && !u.admin) fail(403, 'Admins only.');
    if (!body.del && k === me) fail(400, "That's your own idea.");
    let out = null, on = false;
    for (let i = 0; i < 6 && !out; i++) {
      const cur = await store.inServer('1', () => store.get('poll:' + p.id)), ideas = { ...((cur && cur.ideas) || {}) }, x = ideas[k];
      if (!cur || !x) fail(404, 'That idea is gone.');
      if (body.del) delete ideas[k];
      else { const up = x.up || []; on = !up.includes(me); ideas[k] = { ...x, up: on ? [...up, me] : up.filter((n) => n !== me) }; }
      if (await store.inServer('1', () => store.cas('poll:' + p.id, { ...cur, v: (cur.v || 0) + 1, ideas }, cur.v || 0))) out = ideas;
    }
    if (!out) fail(409, 'Busy, try again.');
    return { ok: true, on };
  },
  async poll_vote(req, body) {
    const u = await auth(req), p = SITE_POLL, i = +body.opt;
    if (!p || String(body.id) !== p.id) fail(404, 'That poll has ended.');
    if (!Number.isInteger(i) || i < 0 || i >= p.opts.length) fail(400, 'Pick an answer.');
    let out = null;
    for (let k = 0; k < 6 && !out; k++) {                                     // across all servers: one poll for the whole site
      const cur = await store.inServer('1', () => store.get('poll:' + p.id)), next = { ...(cur || {}), v: ((cur && cur.v) || 0) + 1, votes: { ...((cur && cur.votes) || {}), [u.name.toLowerCase()]: i } };
      if (await store.inServer('1', () => (cur ? store.cas('poll:' + p.id, next, cur.v || 0) : store.create('poll:' + p.id, next)))) out = next;
    }
    if (!out) fail(409, 'Busy, try again.');
    return { ok: true, mine: i, counts: pollCounts(out) };
  },
  async feat_list(req) {
    const u = await auth(req);
    const list = chatList(await store.get('feats'));
    return { feats: list.map((x) => ({ id: x.id, by: x.by, t: x.t, d: x.d, at: x.at, st: x.st, note: x.note || '', votes: x.votes.length, mine: x.votes.includes(u.name) })).sort((a, b) => (a.st === 'done' || a.st === 'no') - (b.st === 'done' || b.st === 'no') || b.votes - a.votes || b.at - a.at), admin: !!u.admin };
  },
  async feat_add(req, body) {
    const u = await auth(req);
    if (u.muted) fail(403, 'You are muted.');
    const t = String(body.t || '').replace(/\s+/g, ' ').trim().slice(0, 80), d = String(body.d || '').replace(/[ \t]+/g, ' ').trim().slice(0, 600);
    if (t.length < 4) fail(400, 'Give the idea a short title (at least 4 letters).');
    const now = Date.now(), f = { id: crypto.randomBytes(4).toString('hex'), by: u.name, t, d, at: now, st: 'open', note: '', votes: [u.name] };
    await editList('feats', (list) => {
      if (list.filter((x) => x.by === u.name && x.st === 'open').length >= 5) fail(400, 'You already have 5 open ideas. Wait for those to be looked at.');
      if (list.some((x) => x.by === u.name && now - x.at < 20e3)) fail(429, 'Slow down a little.');
      return [f, ...list].slice(0, 300);
    });
    return { ok: true, id: f.id };
  },
  async feat_vote(req, body) {
    const u = await auth(req), id = String(body.id || '').slice(0, 12);
    let on = false;
    await editList('feats', (list) => {
      const f = list.find((x) => x.id === id);
      if (!f) fail(404, 'That idea is gone.');
      const has = f.votes.includes(u.name); on = !has;
      return list.map((x) => (x.id === id ? { ...x, votes: has ? x.votes.filter((n) => n !== u.name) : [...x.votes, u.name] } : x));
    });
    return { ok: true, on };
  },
  // admin: status open | planned | done | no (declined), with an optional note shown to everyone
  async admin_feat_set(req, body) {
    await needAdmin(req);
    const id = String(body.id || '').slice(0, 12), st = ['open', 'planned', 'done', 'no'].includes(body.st) ? body.st : null, note = String(body.note || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    await editList('feats', (list) => {
      if (!list.some((x) => x.id === id)) fail(404, 'That idea is gone.');
      return list.map((x) => (x.id === id ? { ...x, ...(st ? { st } : {}), ...(body.note != null ? { note } : {}) } : x));
    });
    return { ok: true };
  },
  async feat_delete(req, body) {
    const u = await auth(req), id = String(body.id || '').slice(0, 12);
    await editList('feats', (list) => {
      const f = list.find((x) => x.id === id);
      if (!f) return list;
      if (f.by !== u.name && !u.admin) fail(403, 'You can only remove your own ideas.');
      return list.filter((x) => x.id !== id);
    });
    return { ok: true };
  },

  async chat_send(req, body) {
    const u = await auth(req), now = Date.now();
    if (u.muted) fail(403, 'You are muted.');
    const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text) fail(400, 'Type a message first.');
    if (((await getServers()).list.find((x) => x.id === srvOf(u)) || {}).chatLock && !(await isStaff(u))) fail(403, 'The owner has locked this chat.');
    chatThrottle('l:' + u.name.toLowerCase());
    const msg = { id: crypto.randomUUID().slice(0, 8), name: u.name, text, ts: now, admin: !!u.admin };
    await editChat('chat:lobby', (list) => [...list, msg].slice(-60));
    await RT.publish('lobby', 'chat', msg);
    await mentionLater(u, text, { kind: 'lobby' });
    return { ok: true, msg };
  },

  // Unlock admin on this account with the ADMIN_KEY set in the server environment.
  async admin_claim(req, body) {
    const u = await auth(req);
    const key = process.env.ADMIN_KEY;
    if (!key) fail(403, 'Admin access is not set up on this server.');
    const fk = 'afail:' + u.name.toLowerCase();
    const fails = (await store.get(fk)) || 0;
    if (fails >= 5) fail(429, 'Too many attempts. Try again later.');
    const h = (x) => crypto.createHash('sha256').update(String(x)).digest();
    if (!crypto.timingSafeEqual(h(body.key || ''), h(key))) {
      await store.set(fk, fails + 1, 900);
      fail(403, 'Wrong admin key.');
    }
    u.admin = true;
    await saveUser(u);
    return { ok: true };
  },

  // how far the analysis has got: the move-stats queue (finished games), the Reels backfill and checks, and live observing
  async admin_analysis(req) {
    await needAdmin(req);
    const now = Date.now();
    const [mq, mcur, mlast, merr, rq, pend, idx, live, motm] = await Promise.all(['mq', 'mcur', 'mlast', 'merr', RQ, HL_PEND, HL_IDX, 'live', 'motm'].map((k) => store.get(k)));
    const mIds = (mq && mq.ids) || [], rIds = (rq && rq.ids) || [], games = ((live || []).filter((g) => now - g.ts < LIVE_TTL));
    const [mLeases, rLeases, lLeases, levs] = await Promise.all([store.getMany(mIds.slice(0, 40).map((id) => 'mlease:' + id)), store.getMany(rIds.slice(0, 40).map((id) => 'rlease:' + id)), store.getMany(games.map((g) => 'lobs:' + g.code)), store.getMany(games.map((g) => 'lev:' + g.code))]);
    const fresh = (l, ms) => !!(l && now - l.at < ms);
    const mFresh = (l) => !!l && (l.until ? leaseLive(l) : fresh(l, 90e3));   // a game claimed ahead by Count faster counts as being worked on
    const browsers = new Set([...mLeases.filter(mFresh), ...rLeases.filter((l) => fresh(l, RLEASE_MS)), ...lLeases.filter((l) => fresh(l, LOBS_MS))].map((l) => l.by));
    const kinds = {}; for (const x of chatList(idx)) kinds[x.k] = (kinds[x.k] || 0) + 1;
    return {
      now, browsers: browsers.size, server: statsServerOn(),
      // helper accounts, and how many engines each has on a game right now
      boost: ((await store.get('mboost')) || []).map((name) => ({ name, engines: mLeases.filter((l) => mFresh(l) && l.by.toLowerCase() === name.toLowerCase()).length })),
      stats: { pending: mIds.length, total: Math.max((mq && mq.total) || 0, mIds.length), working: mLeases.filter(mFresh).length, current: mcur && now - mcur.at < 600e3 ? mcur : null, last: mlast || null, error: merr || null },
      reels: { backfill: rq ? { total: rq.total || 0, done: rq.done || 0, left: rIds.length, working: rLeases.filter((l) => fresh(l, RLEASE_MS)).length, at: rq.at || null } : null, checking: chatList(pend).length, published: chatList(idx).length, kinds },
      live: { games: games.length, observed: lLeases.filter((l) => fresh(l, LOBS_MS)).length, scored: levs.filter((d) => d && d.at && now - d.at < LIVE_STALE).length, motm: motm ? motm.code : null },
    };
  },
  // competitive cycles: status, and pause / resume (deadlines are frozen while paused; who and when is logged)
  async admin_cycles(req) {
    if (!CYCLES_ON()) { await needAdmin(req); return { off: true }; }
    await needAdmin(req);
    const doc = await cycleTick(true), c = doc.cur, now = Date.now();
    const reports = [doc.cur, ...doc.hist].filter(Boolean).flatMap((cy) => cy.fx.filter((f) => f.rep && !f.rep.done).map((f) => ({ fx: f.id, a: f.a, b: f.b, room: f.room, res: f.res, open: !cy.closedAt, ...f.rep })));
    const rel = Object.entries(doc.rel).filter(([, r]) => r.st || r.sit > doc.n).map(([name, r]) => ({ name, strikes: r.st, sitUntil: r.sit > doc.n ? r.sit : 0, played: r.played, owed: r.owed }));
    const inactive = Object.entries(doc.inact || {}).map(([name, x]) => ({ name, ...x })).sort((x, y) => y.at - x.at);
    return { paused: doc.paused, log: doc.log.slice(0, 20), entrants: doc.entered.length, next: doc.next, set: doc.set, tcs: Cyc.TCS, reports, adj: doc.adj.slice(0, 20), rel, inactive,
      cur: c ? { n: c.n, openAt: c.openAt, endAt: c.endAt, left: Math.max(0, c.endAt - (doc.paused ? doc.paused.at : now)), fx: c.fx.length, played: c.fx.filter((f) => f.res && f.res !== 'unplayed').length } : null };
  },
  // mark an account inactive (out of competitive cycles until an admin marks it active again; its unplayed games in a
  // running cycle go to the opponents) or active again (back in from the next draw)
  // Count faster helpers: accounts an admin picked whose browsers also run several Stockfish engines on the queue
  // (the flag is on the account; 'mboost' lists the names for the admin page, across servers)
  async admin_features(req, body) {
    await needAdmin(req);
    if (body.id != null) {
      if (!FEATS[body.id]) fail(400, 'No such feature.');
      const cur = new Set(await featOff()); if (body.off) cur.add(body.id); else cur.delete(body.id);
      await store.set('featoff', [...cur]); OFFC.v = [...cur]; OFFC.at = Date.now();
    }
    const off = await featOff();
    return { feats: Object.entries(FEATS).map(([id, label]) => ({ id, label, off: off.includes(id) })) };
  },
  // the clip maker's batch: the best Damage Report games not clipped yet (blunder games first, then by score);
  // { done: id } marks one as made so it is never picked again
  async admin_clip_games(req, body) {
    await needAdmin(req);
    const done = (await store.get('clipdone').catch(() => null)) || [];
    if (body.done) { await store.set('clipdone', [String(body.done), ...done.filter((x) => x !== String(body.done))].slice(0, 500)); return {}; }
    if ((await featOff()).includes('dmg')) return { games: [], off: true };
    const [list, opt, lb] = await Promise.all([store.get(DMG.feed), dmgOptOut(), lbGet()]), seen = new Set(done);
    const rows = chatList(list).filter((r) => r.line && r.plies >= 6 && !seen.has(r.id) && dmgShown(r, opt, lb || {}));
    rows.sort((x, y) => (y.low && y.low.ply ? 1 : 0) - (x.low && x.low.ply ? 1 : 0) || (y.score || 0) - (x.score || 0));
    return { games: rows.slice(0, Math.max(1, Math.min(20, Math.floor(+body.n) || 5))), left: rows.length, made: done.length };
  },
  // the clip maker's big moments: streak breaks, upsets, tournament finals, last-second wins, mates, brilliancies, not clipped
  // yet (done ids are 'm:' + the moment's id), best first. From the verified Reels moments and the tournament game list.
  async admin_clip_moments(req, body) {
    await needAdmin(req);
    const n = Math.max(1, Math.min(20, Math.floor(+body.n) || 5));
    const [done, idx, tours, opt] = await Promise.all([store.get('clipdone').catch(() => null), store.get(HL_IDX), store.get('cliptours'), dmgOptOut()]);
    const seen = new Set(done || []), KIND = { streak: 30, upset: 20, scramble: 10, brilliant: 12, mate: 0, comeback: 8, tactic: 4 };
    const hl = chatList(idx).filter((r) => r.k in KIND && !seen.has('m:' + r.id)).sort((x, y) => (y.sc || 0) + KIND[y.k] - (x.sc || 0) - KIND[x.k]).slice(0, 60);
    const docs = (await store.getMany(hl.map((r) => 'hl:' + r.id))).filter(Boolean);
    const out = [];
    for (const h of docs) {
      if (opt[h.w.name.toLowerCase()] || opt[h.b.name.toLowerCase()]) continue;          // players who don't want to be featured
      const win = h.result === 'w' || h.result === 'b' ? h.result : null, lo = win ? h[win].elo : null, hi = win ? h[win === 'w' ? 'b' : 'w'].elo : null;
      const secs = h.k === 'scramble' ? +((/^(\d+)/.exec(h.head || '') || [])[1]) || null : null;
      const big = { streak: [h.len, 'GAME STREAK'], upset: [hi && lo ? hi - lo : '', 'RATING GAP'], scramble: [secs, secs === 1 ? 'SECOND LEFT' : 'SECONDS LEFT'], mate: ['#', 'CHECKMATE'], brilliant: ['!!', 'BRILLIANT'], comeback: ['↺', 'COMEBACK'], tactic: ['!', 'TACTIC'] }[h.k];
      out.push({ mid: 'm:' + h.id, g: h.g, k: h.k, cat: h.cat, head: h.head, text: h.text, ply: h.ply, len: h.len || null, gap: h.k === 'upset' && hi && lo ? hi - lo : null, secs, big: String(big[0] ?? ''), unit: big[1], sc: (h.sc || 0) + KIND[h.k] });
    }
    const STAGE = (st) => (/^final$/i.test(st) ? 100 : /semi/i.test(st) ? 82 : /quarter/i.test(st) ? 66 : 50);
    for (const t of chatList(tours)) if (!seen.has('m:tour:' + t.id)) out.push({ mid: 'm:tour:' + t.id, g: t.id, k: 'tour', cat: 'TOURNAMENT', head: `${String(t.stage || 'TOURNAMENT').toUpperCase()}.`, text: `${t.stage || 'A game'} of ${t.name}.`, tour: { name: t.name, stage: t.stage || '' }, big: '🏆', unit: String(t.stage || 'TOURNAMENT').toUpperCase(), sc: STAGE(t.stage) });
    out.sort((x, y) => y.sc - x.sc);
    return { moments: out.slice(0, n), left: out.length };
  },
  // fresh on-screen lines for a clip (the admin clip maker), never the same as the last clips' lines
  async admin_clip_lines(req, body) {
    await needAdmin(req);
    const card = clipCardOf(body.card);
    const recent = (await store.get('cliplines').catch(() => null)) || [];
    const out = await CLIPAI.lines(card, recent);
    if (!out) return { lines: null };
    await store.set('cliplines', [...Object.values(out).filter((x) => typeof x === 'string'), ...recent].slice(0, 60)).catch(() => {});
    return { lines: out };
  },
  // the staged clips (game chat, SHUT UP, emergency pause): the AI writes the chat and the lines; null = the ready-made ones
  async admin_clip_social(req, body) {
    await needAdmin(req);
    const fmt = String(body.fmt || ''), moves = (Array.isArray(body.moves) ? body.moves : []).slice(-10).map((x) => String(x).slice(0, 30));
    if (!CLIPAI.aiOn()) return { lines: null, why: 'nokey' };
    const recent = (await store.get('clipsocial').catch(() => null)) || [];
    const out = await CLIPAI.social(fmt, clipCardOf(body.card), moves, recent, {}, String(body.story || '').slice(0, 300));
    if (!out) return { lines: null, why: 'failed' };
    await store.set('clipsocial', [...Object.values(out).filter((x) => typeof x === 'string'), ...(out.chat || []).map((m) => m[1]), ...recent].slice(0, 80)).catch(() => {});
    return { lines: out };
  },
  // comments vs the computer: the game, counting the asked-for moves, playing the winner (lib/crowd.js)
  async admin_crowd(req, body) { await needAdmin(req); return CROWD.admin(body); },
  // a reel's puzzle gets its number (and opens at /p<number>); which one /puzzle shows; the counts
  async admin_reel_puzzle(req, body) {
    await needAdmin(req);
    if (body.pin !== undefined) return { pin: await RPZ.pin(body.pin) };
    if (typeof body.offer === 'boolean') return { offer: await RPZ.offer(body.offer) };
    if (body.tip) return RPZ.tip(); if (body.vs) return RPZ.versus(); if (body.levels) return RPZ.levels(); if (body.beat) return RPZ.beat(String(body.beat)); if (body.feat) return RPZ.feat();
    return body.make ? RPZ.publish(String(body.level || '')) : RPZ.admin();      // make: number a new Lichess puzzle for a reel
  },
  async admin_boost(req, body) {
    await needAdmin(req);
    const t = await getUser(String(body.name || '').trim()); if (!t) fail(404, 'No such player.');
    const on = body.on !== false;
    if (on) t.boost = true; else delete t.boost;
    await saveUser(t);
    const names = new Set(((await store.get('mboost')) || []).filter((n) => n.toLowerCase() !== t.name.toLowerCase())); if (on) names.add(t.name);
    await store.set('mboost', [...names].sort((x, y) => x.localeCompare(y)));
    return { boost: [...names] };
  },
  async admin_cycle_inactive(req, body) {
    const a = await needAdmin(req), t = await getUser(String(body.name || '').trim());
    if (!t) fail(404, 'No such player.');
    const on = body.on !== false;
    await store.inServer(srvOf(t), async () => {
      if (!on) {
        let changed = false;
        await mutateCycles((d) => { changed = Cyc.markActive(d, t.name, a.name, Date.now()); if (!changed) return { noWrite: true }; });
        if (changed) await cycleNote(t.name, "You're back in competitive cycles", 'An admin marked you active. Your games come with the next draw.');
        return;
      }
      const live = await cycleLiveOf(t.name);
      let won = null;
      await mutateCycles((d) => { won = Cyc.markInactive(d, t.name, a.name, Date.now(), (f) => live.has(f.id)); if (!won) return { noWrite: true }; });
      if (!won) return;
      await cycleNote(t.name, 'An admin marked you inactive in competitive cycles', "You're out of the draws until an admin marks you active again. Normal games work as usual.");
      for (const x of won) await cycleNote(x.opp, `Your cycle game vs ${t.name} counts as a win`, 'Their account was marked inactive');
      await tourSweepPlayers([t.name]);
    });
    return routes.admin_cycles(req);                     // the admin's own panel (the mark is made on the player's server)
  },
  // time control (from the next cycle) and whether no-show strikes cost rating points
  async admin_cycle_settings(req, body) {
    const a = await needAdmin(req);
    await mutateCycles((d) => { if (!Cyc.settings(d, a.name, { tc: body.tc, penalty: body.penalty }, Date.now())) fail(400, 'Unknown time control.'); });
    return routes.admin_cycles(req);
  },
  // a reported technical failure: void the live game (unrated, blames nobody) so the fixture can be played again; or dismiss
  async admin_cycle_void(req, body) {
    await needAdmin(req);
    const id = String(body.fx || ''), hit = Cyc.findFx(await cycDoc(), id);
    if (!hit) fail(404, 'No such cycle game.');
    if (!body.dismiss) {
      if (hit.c.closedAt) fail(400, 'That cycle has ended.');
      if (hit.f.res || !hit.f.room) fail(400, 'Only a game still being played can be voided.');
      const { room } = await mutateRoom(hit.f.room, (room) => { if (outcome(room).over) fail(400, 'That game is already over.'); room.aborted = true; room.settled = true; room.endedAt = Date.now(); });
      await RT.publish('room:' + room.code, 's', { v: room.v });
      await afterEnd(room);
      for (const n of [hit.f.a, hit.f.b]) await cycleNote(n, 'An admin voided your cycle game', 'It can be played again before the deadline');
    }
    await mutateCycles((d) => { const h = Cyc.findFx(d, id); if (!h || !h.f.rep) return { noWrite: true }; h.f.rep.done = true; });
    return routes.admin_cycles(req);
  },
  // undo a no-show rating deduction
  async admin_cycle_unpen(req, body) {
    const a = await needAdmin(req), id = String(body.id || '');
    const x = (await cycDoc()).adj.find((y) => y.id === id);
    if (!x || !x.applied || x.reversed) fail(400, 'Nothing to reverse.');
    const u = await getUser(x.name);
    if (u && (u.cycAdj || []).includes(x.id) && !(u.cycUndo || []).includes(x.id)) {
      const rec = R.ratingOf(u, x.cat), r = rec.r - (x.delta || 0);
      u.ratings = { ...(u.ratings || {}), [x.cat]: { ...rec, r, hist: [...(rec.hist || []), [Date.now(), Math.round(r), `cycle no-show reversed +${-(x.delta || 0)}`]].slice(-150) } };
      u.cycUndo = [...(u.cycUndo || []), x.id].slice(-50); u.elo = R.show(R.ratingOf(u, 'blitz')).r;
      await saveUser(u); await bumpLeaderboard(u).catch(() => {});
    }
    await mutateCycles((d) => { const y = d.adj.find((z) => z.id === id); if (!y) return { noWrite: true }; y.reversed = { by: a.name, at: Date.now() }; });
    return routes.admin_cycles(req);
  },
  async admin_cycle_pause(req) {
    const a = await needAdmin(req);
    await mutateCycles((d) => (Cyc.pause(d, a.name, Date.now()) ? undefined : { noWrite: true }));
    return routes.admin_cycles(req);
  },
  async admin_cycle_resume(req) {
    const a = await needAdmin(req);
    await mutateCycles((d) => (Cyc.resume(d, a.name, Date.now()) ? undefined : { noWrite: true }));
    return routes.admin_cycles(req);
  },
  // the page opened, or is still open (public/main.js, every couple of minutes): kept for the admin page's Visitors panel
  async visit(req, body) {
    const who = req.headers['x-token'] ? await auth(req).catch(() => null) : null;   // not the cached sign-in: a deleted account must not come back in the log
    await Visits.record(req, body, who, store.server()).catch((e) => console.error('visit not logged:', e && e.message));   // never the visitor's problem
    const msg = body.auto ? null : await Visits.message(body, who).catch(() => null);   // a message an admin left for this visitor
    return { ok: true, ...(msg ? { msg } : {}) };
  },
  async admin_visits(req, body) {
    await needAdmin(req);
    return Visits.view([1, 7, 30].includes(+body.days) ? +body.days : 1, BW.level(), String(body.kind || 'all'), String(body.q || '').trim().toLowerCase().slice(0, 16));
  },
  // a message to visitors (people without an account): it shows on the site, now or when they come back
  async admin_visit_msg(req, body) {
    await needAdmin(req);
    const r = await Visits.send(body);
    if (r.error) fail(400, r.error);
    return { ok: true, ...r };
  },
  async admin_overview(req) {
    await needAdmin(req);
    const now = Date.now();
    const [lb, live, chat, ann] = await Promise.all([lbGet(), store.get('live'), store.get('chat:lobby'), store.get('announce')]);
    const names = Object.keys(lb || {});
    const [accts, fair] = await Promise.all([Promise.all(names.map((n) => getUser(n))), fairSummaries(names)]);
    const users = accts.filter(Boolean).map((x) => ({
      name: x.name, email: x.email || '', elo: R.show(R.ratingOf(x, 'blitz')).r, ratings: R.summary(x), w: x.w || 0, l: x.l || 0, d: x.d || 0, muted: !!x.muted, banUntil: x.banUntil && x.banUntil > Date.now() ? x.banUntil : 0, admin: !!x.admin, srv: srvOf(x), srvAccess: x.srvAccess || [], created: x.created || 0,
      fair: fair[x.name.toLowerCase()],
    })).sort((a2, b2) => b2.created - a2.created);
    const games = (live || []).filter((g) => now - g.ts < LIVE_TTL);
    return { users, live: games, announce: ann ? ann.text : '', bw: BW.view(), stats: { users: users.length, live: games.length, chat: chatList(chat).length } };
  },

  // Fair play, from the player's browser: something on the page looks like an engine helper (an extension drawing on
  // the board, or its traces in the page). Kept for admins to see; it changes nothing in the game.
  async fair_report(req, body) {
    const u = await authFast(req);
    const what = String(body.what || '').replace(/\s+/g, ' ').trim().slice(0, 160), game = String(body.code || '').slice(0, 20);
    if (!what) fail(400, 'Nothing to report.');
    await editList(fairExtKey(u.name), (list) => (list.some((x) => x.game === game && x.what === what) ? list : [{ ts: Date.now(), game, what }, ...list].slice(0, FAIR_EXT_MAX)));
    // the first report in a live game also puts a notice over the board for both players (and anyone watching):
    // the flagged player is told it was noticed, the opponent that the game is being looked at. Play goes on.
    if (game && game !== 'BOT' && game !== 'ARCHIVE') {
      try {
        const { room, result } = await mutateRoom(game, (rm) => {
          const side = seatOf(rm, u.name);
          if (!(side === 'w' || side === 'b') || rm.fw || outcome(rm).over) return { noWrite: true };
          rm.fw = { by: u.name, at: Date.now(), kind: /top-left/.test(what) ? 'quadrant' : /toolbar/.test(what) ? 'toolbar' : 'layer' };
          return { warned: true };
        }, { live: false });
        if (result && result.warned) await RT.publish('room:' + room.code, 's', { v: room.v }).catch(() => {});
      } catch {}
    }
    return { ok: true };
  },
  // Fair play, for admins: a player's extension reports and how engine-like their recent games are. With scan, also
  // checks games not looked at yet, as many as fit in this request; the admin panel calls again while more remain.
  async admin_fair(req, body) {
    await needAdmin(req);
    const t = await getUser(String(body.name || ''));
    if (!t) fail(404, 'No such player.');
    const lname = t.name.toLowerCase();
    const [rows, scans, ext] = await Promise.all([fairGames(lname), store.get(fairScanKey(lname)), store.get(fairExtKey(lname))]);
    const done = (scans && scans.games) || {};
    let todo = rows.filter((x) => !(x.id in done));
    if (body.scan && todo.length) {
      const t0 = Date.now();
      const recs = await store.getMany(todo.map((x) => 'game:' + x.id));
      let i = 0;
      for (; i < todo.length && Date.now() - t0 < FAIR_BUDGET_MS; i++) {
        const g = recs[i];
        done[todo[i].id] = g && Array.isArray(g.hist) ? Fair.scanGame(g.hist, todo[i].color, g.mt) : null;
      }
      todo = todo.slice(i);
      const kept = {};
      for (const x of rows) if (x.id in done) kept[x.id] = done[x.id];   // only the games still in their recent list
      await store.set(fairScanKey(lname), { at: Date.now(), games: kept, verdict: Fair.verdict(Object.values(kept)) });
    }
    const games = rows.filter((x) => x.id in done).map((x) => ({ id: x.id, at: x.at, color: x.color, opp: x.opp, result: x.result, scan: done[x.id] }));
    const [hist, last, conf] = await Promise.all([FairAn.history(t.name), store.get('fairlast:' + lname), store.get('fconf:' + lname)]);
    return { name: t.name, ext: chatList(ext), games, verdict: Fair.verdict(games.map((g) => g.scan)), pending: todo.length, det: { ...detSummary(hist, chatList(conf)), history: hist.slice(-30), last: last || null } };
  },

  // lift a fair-play ban now (any ban, from any source); the player can play again straight away
  async admin_unban(req, body) {
    const a = await needAdmin(req);
    const t = await getUser(String(body.name || ''));
    if (!t) fail(404, 'No such player.');
    const was = t.banUntil || 0;
    delete t.banUntil;
    await saveUser(t); authCache.delete(t.name.toLowerCase()); await banChanged(t);
    await store.del('fconf:' + t.name.toLowerCase());                          // no longer a confirmed violation
    const ids = chatList(await store.get(FCASES)).filter((x) => x.name.toLowerCase() === t.name.toLowerCase()).slice(0, 5);
    for (const x of ids) { try { await fcaseMutate(x.id, (c) => { if (c.status === 'closed' || c.status === 'decided' || c.status === 'appeal') fairLog(c, a.name, 'unbanned', 'ban lifted by an admin'); else return false; }); } catch (e) { /* the case may be gone */ } }
    return { ok: true, wasBanned: was > Date.now() };
  },
  async admin_mute(req, body) {
    await needAdmin(req);
    const t = await getUser(String(body.name || ''));
    if (!t) fail(404, 'No such player.');
    if (t.admin) fail(400, "Can't mute an admin.");
    t.muted = !!body.muted;
    await saveUser(t);
    return { ok: true };
  },

  async admin_reset(req, body) {
    await needAdmin(req);
    const t = await getUser(String(body.name || ''));
    if (!t) fail(404, 'No such player.');
    Object.assign(t, { elo: START_ELO, ratings: {}, w: 0, l: 0, d: 0 });
    await saveUser(t);
    await store.inServer(srvOf(t), () => bumpLeaderboard(t));
    return { ok: true };
  },

  // A one-time password reset link for a player who has lost access (emails are not verified, so the admin
  // should check who they are talking to before passing it on).
  async admin_reset_link(req, body) {
    await needAdmin(req);
    const t = await getUser(String(body.name || ''));
    if (!t) fail(404, 'No such player.');
    return { path: '/?reset=' + (await newResetToken(t, ADMIN_RESET_TTL)) };
  },

  async admin_delete(req, body) {
    await needAdmin(req);
    const t = await getUser(String(body.name || ''));
    if (!t) fail(404, 'No such player.');
    if (t.admin) fail(400, "Can't delete an admin account.");
    return store.inServer(srvOf(t), () => deleteUser(t));
  },

  // ---------- servers (admin) ----------
  async admin_servers(req) {
    const me = await needAdmin(req);
    const servers = await getServers();
    const lbs = await Promise.all(servers.list.map((x) => store.inServer(x.id, () => lbGet())));
    const offs = await Promise.all(servers.list.map((x) => store.inServer(x.id, () => store.get('dmgoff'))));
    return { current: srvOf(me), servers: servers.list.map((x, i) => ({ ...x, players: Object.keys(lbs[i] || {}).length, dmgOff: !!offs[i] })) };
  },
  // the Damage Report on or off for one server (no new cards, and the section is hidden there)
  async admin_dmg_server(req, body) {
    await needAdmin(req);
    const servers = await getServers();
    if (!servers.list.some((x) => x.id === String(body.id))) fail(404, 'No such server.');
    await store.inServer(String(body.id), () => (body.off ? store.set('dmgoff', { at: Date.now() }) : store.del('dmgoff')));
    return { ok: true };
  },
  async admin_server_new(req, body) {
    await needAdmin(req);
    const name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!name) fail(400, 'Give the server a name.');
    for (let i = 0; i < 5; i++) {
      const servers = await getServers(), id = String(servers.next || servers.list.length + 1);
      const next = { v: (servers.v || 0) + 1, next: +id + 1, list: [...servers.list, { id, name, code: newServerCode(), ...(body.hand ? { hand: 1 } : {}) }] };
      if (await saveServers(servers, next)) return { ok: true, id };
    }
    fail(409, 'Busy. Try again.');
  },
  // ---------- server owner (or an admin, for the server they are on) ----------
  async owner_server(req) {
    const { u, servers, s } = await needOwner(req, true), now = Date.now(), boss = !!u.admin || ownsSrv(u, servers), help = (n) => (s.helpers || []).some((x) => lcName(x) === lcName(n));
    const [lb0, live, ann, off, log] = await Promise.all([lbGet(), store.get('live'), store.get('announce'), store.get('dmgoff'), store.get('ownlog')]), lb = lb0 || {};
    const names = Object.keys(lb).filter((n) => lcName(n) !== lcName(u.name)).sort((a, b) => a.localeCompare(b)).slice(0, 300);
    const us = await Promise.all(names.map((n) => getUser(n)));
    return { helper: !boss, server: { id: s.id, name: s.name, code: (boss && s.code) || null, chatLock: !!s.chatLock, tourLock: !!s.tourLock, owner: s.owner || null, paused: s.paused ? { at: s.paused.at, own: !!s.paused.own } : null, dmgOff: !!off },
      announce: ann ? ann.text : '', log: chatList(log).filter((x) => boss || !/^asked the admins/.test(x.text)).slice(0, 30),   // fair play is between the owner and the admins
     
      live: (live || []).filter((g) => now - g.ts < LIVE_TTL).map((g) => ({ code: g.code, w: g.w.name, b: g.b.name, tc: g.tc, moves: g.moves, mine: !u.admin && (g.w.name === u.name || g.b.name === u.name) })),
      players: us.filter((t) => t && srvOf(t) === s.id).map((t) => ({ name: t.name, muted: !!t.muted, admin: !!t.admin, helper: help(t.name), boss: lcName(t.name) === lcName(s.owner), out: srvOutOf(t), pic: !!t.avAt })) };
  },
  // FAIR PLAY for the owner (not helpers): how the detector sees each player here, and with a name their recent games. Less than admins get: no
  // evidence texts or browser traces, only how many, nothing about admins or the owner, and private-room games are left out.
  async owner_fair(req, body) {
    const { u, s } = await needOwner(req);
    if (body.name) {
      const t = await ownPlayer(u, s, body.name, 'check'), ln = lcName(t.name), [rows, scans, sum] = await Promise.all([fairGames(ln), store.get(fairScanKey(ln)), fairSummaries([t.name])]), seen = (scans && scans.games) || {}, f = sum[ln];
      return { name: t.name, level: f.det.level, games: f.det.games, reports: f.ext, recent: rows.filter((x) => !x.priv).slice(0, 10).map((x) => ({ at: x.at, opp: x.opp, color: x.color, result: x.result, ...(seen[x.id] ? { match: seen[x.id].match, loss: seen[x.id].acpl } : {}) })) };
    }
    const names = Object.keys((await lbGet()) || {}).filter((n) => lcName(n) !== lcName(u.name) && lcName(n) !== lcName(s.owner)).slice(0, 300), us = (await Promise.all(names.map((n) => getUser(n)))).filter((t) => t && !t.admin && srvOf(t) === s.id), sum = {};
    for (let i = 0; i < us.length; i += 60) Object.assign(sum, await fairSummaries(us.slice(i, i + 60).map((t) => t.name)));
    return { players: us.map((t) => { const f = sum[lcName(t.name)]; return { name: t.name, level: f.det.level, games: f.det.games, reports: f.ext, out: srvOutOf(t) }; }).sort((a, b) => b.level - a.level || b.reports - a.reports || a.name.localeCompare(b.name)) };
  },
  // body: { name, note } asks the admins to look at a player: it joins their list of investigations. Bans stay with them
  async owner_fair_ask(req, body) {
    const { u, s } = await needOwner(req), t = await ownPlayer(u, s, body.name, 'report'), note = String(body.note || '').replace(/\s+/g, ' ').trim().slice(0, 200), now = Date.now(), id = `own-${lcName(t.name)}-${Math.floor(now / 86400e3)}`;
    if (note.length < 3) fail(400, 'Say in a few words what looked wrong.');
    const g = (await fairGames(lcName(t.name)))[0], sum = (await fairSummaries([t.name]))[lcName(t.name)];
    if (!(await store.create('finv:' + id, { id, gid: g ? g.id : null, code: g ? g.code : null, name: t.name, color: g ? g.color : 'w', at: now, status: 'open', level: sum.det.level, label: sum.det.label, p: sum.det.p, evidence: [`${u.name}, who runs this server, asked for a look: ${note}`], corroboration: [], src: 'owner' }, 400 * 86400))) fail(400, 'The admins already have this one today.');
    await editList('finvs', (list) => [{ id, at: now }, ...list].slice(0, 100), 400 * 86400); await ownLog(u, `asked the admins to look at ${t.name}`);
    return { ok: true };
  },
  // the last seven days (lib/srvweek.js): the owner's results card, and when each player last played. Counted at most every 5 minutes, as it reads every player's games
  async owner_week(req) {
    const { s } = await needOwner(req, true), had = weekMem.get(s.id); if (had && Date.now() - had.at < 5 * 60e3) return had.r;
    const lb = (await lbGet()) || {}, names = Object.keys(lb).slice(0, 300), lists = [];
    for (let i = 0; i < names.length; i += 100) lists.push(...(await store.getMany(names.slice(i, i + 100).map((n) => 'games:' + lcName(n)))));
    const r = SrvWeek.week(names, lists.map(chatList), Date.now(), new Set(names.filter((n) => lbBan(lb, n)))); weekMem.set(s.id, { at: Date.now(), r });
    return r;
  },
  // body: { name, hours: 1 | 24 | 168 | 720, -1: until lifted, 0: lift it } suspends a player, on the owner's server only
  async owner_suspend(req, body) {
    const { u, s } = await needOwner(req), t = await ownPlayer(u, s, body.name, 'suspend'), h = +body.hours;
    if (![-1, 0, 1, 24, 168, 720].includes(h)) fail(400, 'Pick how long.');
    const out = { ...(t.srvOut || {}) }; for (const k of Object.keys(out)) if (out[k] <= Date.now()) delete out[k];
    if (h) out[s.id] = h < 0 ? Trib.PERM_UNTIL : Date.now() + h * 3600e3; else delete out[s.id];
    if (Object.keys(out).length) t.srvOut = out; else delete t.srvOut;
    await saveUser(t); authCache.delete(lcName(t.name));
    if (h) await outWithdraw(t);
    await ownLog(u, h ? `suspended ${t.name} (${{ 1: '1 hour', 24: '1 day', 168: '7 days', 720: '30 days', '-1': 'until lifted' }[h]})` : `lifted ${t.name}'s suspension`);
    return { ok: true, until: out[s.id] || 0 };
  },
  // body: { code } end a game nobody finishes: no result, no rating change. Not one the owner plays in.
  async owner_abort(req, body) {
    const { u } = await needOwner(req, true);
    const { room } = await mutateRoom(body.code, (room) => {
      if (room.anon || room.lounge || room.guest) fail(403, "You can't end that game.");
      if (room.tour) fail(403, 'That is a tournament game: set its result on the tournament page instead.');   // ended without a result, these would never move on
      if (room.wc || room.cycle || room.place) fail(403, room.place ? "That is a placement game, so you can't end it." : "That is a World Championship game, so you can't end it.");
      if (outcome(room).over) fail(400, 'That game is already over.');
      if (!u.admin && seatOf(room, u.name) !== 's') fail(403, "You can't end a game you are playing in.");
      room.aborted = true; room.settled = true; room.endedAt = Date.now();
    });
    await RT.publish('room:' + room.code, 's', { v: room.v });
    await afterEnd(room);
    await ownLog(u, `ended the game ${['w', 'b'].map((c) => (room.players[c] ? room.players[c].name : 'nobody')).join(' vs ')}`);
    return { ok: true };
  },
  // body: { text } the message on the home page of this server ('' takes it down)
  async owner_announce(req, body) {
    const { u } = await needOwner(req), text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    await store.set('announce', { text, ts: Date.now() });
    await ownLog(u, text ? `posted the announcement "${text}"` : 'took the announcement down');
    return { ok: true };
  },
  async owner_clear_chat(req) {
    const { u } = await needOwner(req);
    await editChat('chat:lobby', () => []); await RT.publish('lobby', 'chatdel', { all: true }); await ownLog(u, 'cleared the lobby chat');
    return { ok: true };
  },
  async owner_avatar_clear(req, body) {
    const { u, s } = await needOwner(req), t = await ownPlayer(u, s, body.name, 'remove the picture of');
    await store.del('avatar:' + lcName(t.name)); delete t.avAt; await saveUser(t); authCache.delete(lcName(t.name)); await ownLog(u, `removed ${t.name}'s picture`);
    return { ok: true };
  },
  async owner_damage(req, body) {
    const { u } = await needOwner(req);
    await (body.off ? store.set('dmgoff', { at: Date.now() }) : store.del('dmgoff')); await ownLog(u, `turned the Damage Report ${body.off ? 'off' : 'on'}`);
    return { ok: true };
  },
  // body: { name?, code?: 'new' | 'off', chatLock?, tourLock?, helper?: name, on?, owner?: name (hand it over) } for the owner's own server only
  async owner_server_edit(req, body) {
    const { u, s: mine } = await needOwner(req);
    for (let i = 0; i < 5; i++) {
      const servers = await getServers(), list = servers.list.map((x) => ({ ...x })), s = list.find((x) => x.id === mine.id), did = [];
      if (!s) fail(404, 'No such server.');
      if (!u.admin && !ownsSrv(u, servers)) fail(403, 'Only the server owner can do this.');   // handed over a moment ago
      if (typeof body.chatLock === 'boolean') { s.chatLock = body.chatLock; did.push(body.chatLock ? 'locked the lobby chat' : 'opened the lobby chat'); }
      if (typeof body.tourLock === 'boolean') { s.tourLock = body.tourLock; did.push(body.tourLock ? 'kept tournaments to the owner' : 'let everyone start tournaments'); }
      if (body.helper != null) {
        const t = await ownPlayer(u, s, body.helper, 'pick'), rest = (s.helpers || []).filter((n) => lcName(n) !== lcName(t.name));
        if (body.on) {
          if (t.guest) fail(400, 'A guest can\'t be a helper.'); if (lcName(t.name) === lcName(s.owner)) fail(400, 'That is the owner.');
          const here = (await Promise.all(rest.map((n) => getUser(n)))).filter((x) => x && srvOf(x) === s.id).map((x) => x.name);   // one who moved away gives up the place
          if (here.length >= HELPERS) fail(400, `You can have ${HELPERS} helpers. Remove one first.`); s.helpers = [...here, t.name];
        } else s.helpers = rest;
        did.push(body.on ? `made ${t.name} a helper` : `took ${t.name} off the helpers`);
      }
      if (body.owner != null) {
        const t = await ownPlayer(u, s, body.owner, 'hand the server to');
        if (t.guest) fail(400, 'A guest can\'t own a server.'); if (srvOutOf(t)) fail(400, `${t.name} is suspended here. Lift that first.`);
        s.owner = t.name; s.helpers = (s.helpers || []).filter((n) => lcName(n) !== lcName(t.name)); did.push(`handed the server to ${t.name}`);
      }
      if (body.name != null) { const n = String(body.name).replace(/\s+/g, ' ').trim().slice(0, 30); if (!n) fail(400, 'Give the server a name.'); s.name = n; did.push(`renamed the server to ${n}`); }
      if (body.code === 'new') { if (s.id === '1') fail(400, 'Server 1 is closed to new players, so it has no code.'); s.code = newServerCode(); did.push('made a new join code'); }
      if (body.code === 'off') { s.code = null; did.push('turned the join code off'); }
      let resumed = 0;                                                     // an admin's pause is the admin's to end
      if (body.pause === true && !s.paused) { s.paused = { at: Date.now(), by: u.name, ...(u.admin ? {} : { own: true }) }; did.push('paused the competitions'); }
      if (body.pause === false && s.paused) { if (!s.paused.own && !u.admin) fail(403, 'An admin paused this server, so only an admin can resume it.'); resumed = Math.max(0, Date.now() - s.paused.at); delete s.paused; did.push('resumed the competitions'); }
      if (await saveServers(servers, { ...servers, v: (servers.v || 0) + 1, list })) {
        if (resumed) await srvShiftClocks(resumed);                        // deadlines don't run out while paused
        for (const d of did) await ownLog(u, d);
        return { ok: true, server: { id: s.id, name: s.name, code: s.code || null } };
      }
    }
    fail(409, 'Busy. Try again.');
  },
  // body: { name, muted } a player on the owner's server (not an admin, not themselves)
  async owner_mute(req, body) {
    const { u, s } = await needOwner(req, true), t = await ownPlayer(u, s, body.name, 'mute');
    t.muted = !!body.muted;
    await saveUser(t); authCache.delete(lcName(t.name)); await ownLog(u, `${t.muted ? 'muted' : 'unmuted'} ${t.name}`);
    return { ok: true };
  },
  // body: { id, name? , code: 'new' | 'off', owner?: name | '', hand?: true (see HANDOVER) }
  async admin_server_edit(req, body) {
    const me = await needAdmin(req);
    for (let i = 0; i < 5; i++) {
      const servers = await getServers();
      const list = servers.list.map((x) => ({ ...x })), s = list.find((x) => x.id === String(body.id));
      if (!s) fail(404, 'No such server.');
      if (body.name != null) { const n = String(body.name).replace(/\s+/g, ' ').trim().slice(0, 30); if (!n) fail(400, 'Give the server a name.'); s.name = n; }
      if (body.code === 'new') { if (s.id === '1') fail(400, 'Server 1 is closed to new players, so it has no code.'); s.code = newServerCode(); }
      if (body.code === 'off') s.code = null;
      if (body.owner !== undefined) {                                   // '' or null: no owner
        const n = String(body.owner || '').trim();
        if (!n) delete s.owner;
        else {
          const t = await getUser(n);
          if (!t) fail(404, 'No such player.');
          if (srvOf(t) !== s.id) fail(400, `${t.name} is not on this server. Move them here first.`);
          if (t.admin) fail(400, 'Admins can already do everything an owner can.');
          s.owner = t.name; s.helpers = (s.helpers || []).filter((n) => lcName(n) !== lcName(t.name));
        }
      }
      if (body.hand) {
        if (s.id === '1') fail(400, 'Server 1 is closed to new players, so it can\'t be handed over.');
        s.hand = 1; if (!s.code) s.code = newServerCode();
        const on = (await store.getMany(Object.keys((await store.inServer(s.id, () => lbGet())) || {}).map(ukey))).filter((t) => t && !t.admin && srvOf(t) === s.id);
        if (!s.owner && on.length > 1) fail(400, 'Several people are on this server already. Use "Set owner" to pick one, then hand it over.');
        if (!s.owner && on.length) s.owner = on[0].name;              // they signed up before the handover
      }
      let resumed = 0;
      if (body.pause === true && !s.paused) s.paused = { at: Date.now(), by: me.name };
      if (body.pause === false && s.paused) { resumed = Math.max(0, Date.now() - s.paused.at); delete s.paused; }
      if (await saveServers(servers, { ...servers, v: (servers.v || 0) + 1, list })) {
        if (resumed) await store.inServer(s.id, () => srvShiftClocks(resumed));   // deadlines don't run out while paused
        if (body.hand) {
          const t = await getUser(me.name);
          if (srvOf(t) === s.id) { t.hid = 1; await saveUser(t); authCache.delete(lcName(t.name)); }
          await offLists(s.id, t.name);
        }
        return { ok: true, owner: s.owner || null };
      }
    }
    fail(409, 'Busy. Try again.');
  },
  // a player switches between the servers an admin has opened to them
  async server_switch(req, body) {
    const u = await auth(req), to = String(body.to || ''), servers = await getServers();
    if (!srvAllowed(u, servers).some((x) => x.id === to)) fail(403, 'An admin has not given you access to that server.');
    const t = await getUser(u.name), from = srvOf(t);
    if (!t.admin && from !== to) t.srvAccess = [...new Set([...(t.srvAccess || []), from])].filter((x) => x !== to);   // so they can always switch back
    await moveUser(t, to);
    return { ok: true };
  },
  // body: { name, servers: [ids] } the servers (besides their own) that player may switch to
  async admin_server_access(req, body) {
    await needAdmin(req);
    const servers = await getServers(), t = await getUser(String(body.name || ''));
    if (!t) fail(404, 'No such player.');
    const ids = new Set(servers.list.map((x) => x.id));
    t.srvAccess = [...new Set((Array.isArray(body.servers) ? body.servers : []).map(String))].filter((x) => ids.has(x) && x !== srvOf(t));
    await saveUser(t); authCache.delete(t.name.toLowerCase());
    return { ok: true, servers: t.srvAccess };
  },
  // Move a player (or yourself: that is how admins switch servers) to another server.
  async admin_move(req, body) {
    const me = await needAdmin(req);
    const to = String(body.to || ''), servers = await getServers();
    if (!servers.list.some((x) => x.id === to)) fail(404, 'No such server.');
    const t = body.name ? await getUser(String(body.name)) : me;
    if (!t) fail(404, 'No such player.');
    await moveUser(t, to);
    return { ok: true };
  },

  async admin_abort(req, body) {
    await needAdmin(req);
    const { room } = await mutateRoom(body.code, (room) => {
      if (outcome(room).over) fail(400, 'That game is already over.');
      room.aborted = true;
      room.settled = true;                 // no rating change
      room.endedAt = Date.now();
    });
    await RT.publish('room:' + room.code, 's', { v: room.v });
    await afterEnd(room);
    return { ok: true };
  },

  async admin_clear_chat(req) { await needAdmin(req); await editChat('chat:lobby', () => []); await RT.publish('lobby', 'chatdel', { all: true }); return { ok: true }; },

  async admin_delete_msg(req, body) {
    await needAdmin(req);
    await editChat('chat:lobby', (list) => list.filter((m) => m.id !== body.id));
    await RT.publish('lobby', 'chatdel', { id: String(body.id || '') });
    return { ok: true };
  },

  // ---------- fair-play tribunal ----------
  async fair_cases(req) {
    const u = await authFast(req), now = Date.now();
    const sw = later(fairSweep()); if (sw) await sw;                           // finish any game analysis that was cut short
    const ids = chatList(await store.get(FCASES)).slice(0, 12), raws = ids.length ? await store.getMany(ids.map((x) => fcaseKey(x.id))) : [];
    const out = [];
    for (let c of raws) { if (!c) continue; c = await fairClose(c, now); out.push(fairPublic(c, u.name)); }
    return { ok: true, cases: out.filter((c) => c.status !== 'closed' || now - (c.result ? c.result.at : c.createdAt) < 7 * 86400e3) };
  },
  async fair_vote(req, body) {
    const u = await auth(req), id = String(body.id || '');
    if (!GAME_ID_RE.test(id)) fail(400, 'No such case.');
    const o = String(body.opt || '');
    if (!Trib.canVote(u, Date.now())) fail(403, `Only accounts at least ${Trib.VOTE_DAYS} days old with ${Trib.VOTE_GAMES} games played can vote.`);   // fresh accounts can't decide a ban
    const c = await fcaseMutate(id, (x) => {
      const now = Date.now(), k = u.name.toLowerCase();
      if (k === x.name.toLowerCase()) fail(403, 'You cannot vote on your own case.');
      if (x.status === 'poll' && now < x.pollEnds) {
        if (!Trib.OPTIONS.some((y) => y.key === o)) fail(400, 'Pick one of the options.');
        const prev = x.votes[k]; x.votes[k] = { o, ts: now }; fairLog(x, u.name, 'vote', prev && prev.o !== o ? `${prev.o} -> ${o}` : o);
      } else if (x.status === 'appeal' && now < x.appeal.ends) {
        if (!['uphold', 'overturn'].includes(o)) fail(400, 'Uphold or overturn.');
        const prev = x.appeal.votes[k]; x.appeal.votes[k] = { o, ts: now }; fairLog(x, u.name, 'appeal vote', prev && prev.o !== o ? `${prev.o} -> ${o}` : o);
      } else fail(400, 'Voting is closed.');
    });
    return { ok: true, case: fairPublic(c, u.name) };
  },
  async fair_comment(req, body) {
    const u = await auth(req), id = String(body.id || '');
    if (!GAME_ID_RE.test(id)) fail(400, 'No such case.');
    if (u.muted) fail(403, 'You are muted.');
    const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!text) fail(400, 'Write something first.');
    chatThrottle('f:' + u.name.toLowerCase());
    const c = await fcaseMutate(id, (x) => {
      if (x.status === 'closed') fail(400, 'This case is closed.');
      x.comments = [...(x.comments || []), { id: crypto.randomUUID().slice(0, 8), name: u.name, text, ts: Date.now(), accused: u.name.toLowerCase() === x.name.toLowerCase() }].slice(-100);
      fairLog(x, u.name, 'comment');
    });
    return { ok: true, case: fairPublic(c, u.name) };
  },
  // the accused player asks the community to look again: a second vote, with its own discussion
  async fair_appeal(req, body) {
    const u = await auth(req), id = String(body.id || '');
    if (!GAME_ID_RE.test(id)) fail(400, 'No such case.');
    const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (text.length < 10) fail(400, 'Say why, in at least a sentence.');
    const c = await fcaseMutate(id, (x) => {
      if (x.name.toLowerCase() !== u.name.toLowerCase()) fail(403, 'Only the player can appeal.');
      if (x.status !== 'decided' || x.appeal) fail(400, 'This case cannot be appealed.');
      x.status = 'appeal'; x.appeal = { text, at: Date.now(), ends: Date.now() + Trib.APPEAL_MS, votes: {} };
      fairLog(x, u.name, 'appeal', text);
    });
    return { ok: true, case: fairPublic(c, u.name) };
  },
  // admins: the full record (evidence, votes, log), a decision of their own, or the announcement phrases
  async admin_fair_case(req, body) {
    await needAdmin(req);
    const id = String(body.id || '');
    if (!GAME_ID_RE.test(id)) fail(400, 'No such case.');
    const c = await store.get(fcaseKey(id));
    if (!c) fail(404, 'No such case.');
    return { ok: true, case: c };
  },
  // end the vote now and apply what the community chose (the same rules as when the 48 hours run out: quorum, caps, then the ban)
  async admin_fair_apply(req, body) {
    const a = await needAdmin(req), id = String(body.id || '');
    if (!GAME_ID_RE.test(id)) fail(400, 'No such case.');
    const now = Date.now();
    let c = await fcaseMutate(id, (x) => {
      if (x.status === 'poll') { x.pollEnds = now; fairLog(x, a.name, 'ended the vote early', 'to apply the result'); }
      else if (x.status === 'appeal') { x.appeal.ends = now; fairLog(x, a.name, 'ended the appeal vote early', 'to apply the result'); }
      else return false;
    });
    c = await fairClose(c, now);
    return { ok: true, case: fairPublic(c, a.name) };
  },
  async admin_fair_decide(req, body) {
    const a = await needAdmin(req), id = String(body.id || ''), act = String(body.act || '');
    if (!GAME_ID_RE.test(id)) fail(400, 'No such case.');
    const c = await fcaseMutate(id, async (x) => {
      const t = await getUser(x.name), now = Date.now();
      if (act === 'dismiss') { x.status = 'closed'; x.result = { key: 'dismissed', by: a.name, at: now }; if (t && t.banUntil) { delete t.banUntil; await saveUser(t); authCache.delete(t.name.toLowerCase()); await banChanged(t); } fairLog(x, a.name, 'dismissed', 'ban lifted if any'); await fairConfirm(x.name, x.id, false); }
      else if (Trib.OPTIONS.some((o) => o.key === act) && t && !t.admin) { const until = Trib.untilOf(act, now); if (until) t.banUntil = until; else delete t.banUntil; await saveUser(t); authCache.delete(t.name.toLowerCase()); await banChanged(t); x.status = 'closed'; x.result = { key: act, by: a.name, at: now, until }; fairLog(x, a.name, 'decided', act); if (until) await fairConfirm(x.name, x.id, true); }
      else fail(400, 'Unknown action.');
    });
    return { ok: true, case: c };
  },
  // Suspicious detections waiting for an admin: open the community vote, or dismiss. Only admins ever see them.
  async admin_fair_inv(req) {
    await needAdmin(req);
    const ids = chatList(await store.get('finvs')).slice(0, 30), raws = ids.length ? await store.getMany(ids.map((x) => 'finv:' + x.id)) : [];
    return { ok: true, items: raws.filter((x) => x && x.status === 'open') };
  },
  async admin_fair_inv_act(req, body) {
    const a = await needAdmin(req), id = String(body.id || ''), act = String(body.act || '');
    const inv = await store.get('finv:' + id);
    if (!inv) fail(404, 'No such investigation.');
    if (inv.status !== 'open') return { ok: true, already: inv.status };
    if (act === 'vote') {
      const t = await getUser(inv.name);
      if (!t || t.admin) fail(400, "Can't open a vote on them.");
      const g = await store.get('game:' + inv.gid);
      const caseId = await fairOpenManual(a.name, t, g ? inv.gid : null, 'from an investigation', [...inv.evidence, ...inv.corroboration.map((x) => 'Supporting: ' + x)].slice(0, 8));
      await store.set('finv:' + id, { ...inv, status: 'voted', by: a.name, at2: Date.now(), caseId }, 400 * 86400);
      return { ok: true, caseId };
    }
    if (act !== 'dismiss') fail(400, 'Unknown action.');
    await store.set('finv:' + id, { ...inv, status: 'dismissed', by: a.name, at2: Date.now() }, 400 * 86400);
    return { ok: true };
  },
  // an admin flags a player: opens the community poll right away (no forfeit, no automatic confidence)
  async admin_fair_flag(req, body) {
    const a = await needAdmin(req);
    const t = await getUser(String(body.name || ''));
    if (!t) fail(404, 'No such player.');
    if (t.admin) fail(400, "Can't flag an admin.");
    const note = String(body.note || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    let game = String(body.game || '').trim();
    if (game) { const g = GAME_ID_RE.test(game) && (await store.get('game:' + game)); if (!g || ![g.players.w.name, g.players.b.name].some((n) => n.toLowerCase() === t.name.toLowerCase())) fail(400, 'That game is not one of theirs.'); } else game = null;
    const id = await fairOpenManual(a.name, t, game, note);
    return { ok: true, id };
  },
  async admin_fair_phrases(req, body) {
    await needAdmin(req);
    if (Array.isArray(body.phrases)) {
      const list = body.phrases.map((x) => String(x).trim()).filter(Boolean).slice(0, 20);
      for (const p of list) { const bad = Trib.phraseProblem(p); if (bad) fail(400, bad + ' (' + p.slice(0, 40) + ')'); }
      await store.set('fairphrases', list);
    }
    return { ok: true, phrases: (await store.get('fairphrases')) || [], defaults: Trib.DEFAULT_PHRASES };
  },
  // Fair-play exceptions: admin only, never shown to the player or anyone else, never announced
  async admin_fair_exempt(req, body) {
    await needAdmin(req);
    let list = (await store.get('fairexempt')) || [];
    if (body.name) {
      const t = await getUser(String(body.name));
      if (!t) fail(404, 'No such player.');
      const k = t.name.toLowerCase();
      list = list.filter((x) => x !== k);
      if (body.on) list.push(k);
      await store.set('fairexempt', list);
    }
    return { ok: true, exempt: list };
  },
  // The Damage Report: players marked for extra mean commentary
  async admin_dmg_targets(req) { await needAdmin(req); return { ok: true, targets: Object.keys(await dmgTargets()) }; },
  async admin_dmg_target(req, body) {
    await needAdmin(req);
    const t = await getUser(String(body.name || ''));
    if (!t) fail(404, 'No such player.');
    const k = t.name.toLowerCase();
    for (let i = 0; i < 12; i++) {
      const o = await store.get('dmgtarget'), map = { ...((o && o.map) || {}) };
      if (body.on) map[k] = 1; else delete map[k];
      if (o ? await store.cas('dmgtarget', { v: o.v + 1, map }, o.v) : await store.create('dmgtarget', { v: 1, map })) return { ok: true, targets: Object.keys(map) };
    }
    fail(503, 'Try again.');
  },
  // Email every registered player (e.g. "the site has a new link"), through the same email service as password resets.
  // scope: 'server' = the admin's server only, 'all' = every server. test: send it to the admin alone first. "{name}" in the
  // message becomes each player's name. One full send per 10 minutes, so a double click can't email everyone twice.
  // the same personal sign-in links without any email service: for the admin to send each player themselves (a chat
  // message), e.g. when email can't be sent from the host. Like a reset link an admin can already make: one use, 14 days.
  async admin_signin_links(req, body) {
    const me = await needAdmin(req);
    if (!(await store.create('signinlinks:lock', { at: Date.now(), by: me.name }, 60).catch(() => false))) fail(429, 'Links were made in the last minute. Use those, or wait a moment.');
    const users = (await adminPlayers(me, body.scope)).sort((a, b) => a.name.localeCompare(b.name));
    const links = [];
    for (const u of users) links.push({ name: u.name, link: await newSigninLink(u) });
    return { links };
  },
  async admin_email_all(req, body) {
    const me = await needAdmin(req);
    if (!mailOn()) fail(501, 'No email service is set up on this server (set BREVO_API_KEY, SMTP_USER + SMTP_PASS, or RESEND_API_KEY, with MAIL_FROM).');
    const subject = String(body.subject || '').trim().slice(0, 150), text = String(body.text || '').trim().slice(0, 5000);
    if (!subject || !text) fail(400, 'Write a subject and a message.');
    const fill = async (u) => { let t = text.replace(/\{name\}/g, u.name); if (t.includes('{link}')) t = t.replace(/\{link\}/g, await newSigninLink(u)); return t; };   // {link}: that player's own sign-in link
    if (body.test) {
      if (!me.email) fail(400, 'Your account has no email to send the test to.');
      try { await sendMail(me.email, subject, await fill(me)); } catch (e) { console.error('test email failed:', e && e.message); fail(502, `The email didn't go out: ${String((e && e.message) || e).slice(0, 300)}`); }   // the reason, not just "Server error"
      return { ok: true, sent: 1, test: true, to: me.email };
    }
    const users = await adminPlayers(me, body.scope);
    const seen = new Set(), to = [];
    for (const u of users) { const e = String(u.email || '').trim().toLowerCase(); if (EMAIL_RE.test(e) && !seen.has(e)) { seen.add(e); to.push(u); } }
    if (!(await store.create('mailall:lock', { at: Date.now(), by: me.name }, 600).catch(() => false))) fail(429, 'An email to everyone went out in the last 10 minutes. Wait a little before sending another.');
    let sent = 0; const failed = [];
    for (let i = 0; i < to.length; i += 5) {                // five at a time: quick, but gentle on the email service's limits
      await Promise.all(to.slice(i, i + 5).map((u) => fill(u).then((t) => sendMail(u.email, subject, t)).then(() => { sent++; }, (e) => { failed.push(u.name); console.error('email to', u.name, 'failed:', e && e.message); })));
    }
    return { ok: true, sent, failed, total: to.length, noEmail: users.filter((u) => !EMAIL_RE.test(String(u.email || '').trim().toLowerCase())).length };
  },
  async admin_announce(req, body) {
    await needAdmin(req);
    await store.set('announce', { text: String(body.text || '').trim().slice(0, 200), ts: Date.now() });
    return { ok: true };
  },

  async result_send(req, body) { return sendResult(req, body); },
  async clone_played(req, body) { return clonePlayed(req, body); },
  async clone_dismiss(req, body) {
    const u = await auth(req);
    // kept (marked seen) rather than deleted, so a late retry of the same game can't bring it back
    await editList(clonesKey(u.name), (list) => (list.some((x) => x.id === body.id && !x.seen) ? list.map((x) => (x.id === body.id ? { ...x, seen: true } : x)) : list), CLONE_TTL);
    return { ok: true };
  },
  async result_answer(req, body) { return answerResult(req, body); },
  async result_dismiss(req, body) {
    const u = await auth(req);
    await editList(resultsOutKey(u.name), (list) => (list.some((x) => x.id === body.id && x.status !== 'pending') ? list.filter((x) => x.id !== body.id) : list), RESULT_TTL);
    return { ok: true };
  },

  async challenge(req, body) {
    const now = Date.now(), ok = 'outbox:' + hname(req);
    const [u, target, prev] = await Promise.all([auth(req), peerUser(String(body.to || '').trim()), store.get(ok)]);
    if (!target) fail(404, 'No player with that name.');
    if (target.name === u.name) fail(400, "You can't challenge yourself.");
    await needNoDuty(u);
    const live = prev && prev.status === 'pending' && now - prev.ts < CHALLENGE_TTL;
    const same = (x) => JSON.stringify(x || null);
    if (live && prev.to === target.name && same(prev.tc) === same(cleanTc(body.tc)) && same(prev.match) === same(Match.clean(body.match)))
      return { ok: true, id: prev.id };                                    // double-click / retry: already sent
    if (live) { // switching opponent or terms: withdraw the old challenge first
      await editList('inbox:' + prev.to.toLowerCase(), (pin) => (pin.some((c) => c.id === prev.id) ? pin.filter((c) => c.id !== prev.id) : pin), 3600);
    }
    // a player's inbox gets challenges from many people at once: changed with compare-and-swap (editList), never overwritten
    const ik = 'inbox:' + target.name.toLowerCase();
    const ctc = cleanTc(body.tc), cat = R.category(ctc), mine = R.show(R.ratingOf(u, cat));
    let lounge = null;
    if (body.lounge) { const l = await store.get(lkey(body.lounge)); if (l && inLounge(l, u.name) && inLounge(l, target.name)) lounge = l.id; }
    const ch = { ...(lounge ? { lounge } : {}), id: crypto.randomUUID().slice(0, 8), from: u.name, fromElo: mine.r, fromProv: mine.prov, cat, to: target.name, tc: ctc, ts: now, match: Match.clean(body.match) };
    await Promise.all([editList(ik, (list) => [...list.filter((c) => now - c.ts < CHALLENGE_TTL && c.from !== u.name), ch], 3600), store.set(ok, { ...ch, status: 'pending' }, 3600)]);
    await Promise.all([RT.publish(RT.userTopic(target), 'ping', { why: 'challenge', ch }), live ? notifyName(prev.to, 'ping') : null]);
    const tour = lounge ? null : await sharedTourMatch(u.name, target.name).catch(() => null);   // they have a tournament match waiting: offer it instead
    return { ok: true, id: ch.id, ...(tour ? { tour } : {}) };
  },

  // ---------- placement (lib/placement.js) ----------
  async place_get(req) {
    const u = await auth(req);
    const v = (await placingNow(u)) ? Place.view(u) : null;
    if (!v) return { placing: null, given: u.placeGiven || 0 };
    const [cands, req0] = await Promise.all([placeCands(u), store.get(placeReqKey(u.name))]);
    const open = req0 && !req0.taken && Date.now() - req0.ts < PLACE_TTL ? { tc: req0.tc, to: req0.to.length, ts: req0.ts } : null;
    return { placing: v, cands, open };
  },
  async place_ask(req, body) {
    const u = await auth(req), now = Date.now();
    if (!(await placingNow(u))) fail(400, 'Your placement is done.');
    const tc = cleanTc(body.tc); if (!tc) fail(400, 'Placement games need a clock.');
    if ((await curGames(u.name, now, null).catch(() => [])).length) fail(409, 'Finish the game you are playing first.');
    const cands = await placeCands(u), to = [];
    for (const s of Place.SLOTS) for (const n of cands[s] || []) if (!to.some((x) => x.name === n)) to.push({ name: n, slot: s });
    if (!to.length) fail(409, 'Nobody on this server can play a placement game yet.');
    const id = crypto.randomUUID().slice(0, 8), cat = R.category(tc);
    const prev = await store.get(placeReqKey(u.name));
    if (prev && !prev.taken) await placeWithdraw(prev);
    await store.set(placeReqKey(u.name), { id, from: u.name, tc, to: to.map((x) => x.name), ts: now, taken: null }, PLACE_TTL / 1000);
    await store.set('outbox:' + u.name.toLowerCase(), { id, from: u.name, to: 'a placement opponent', tc, cat, ts: now, status: 'pending', place: true }, 3600);
    for (const x of to) {
      const tu = await getUser(x.name); if (!tu) continue;
      const ch = { id, from: u.name, fromElo: null, fromProv: true, cat, to: x.name, tc, ts: now, place: { slot: x.slot, k: Place.view(u).n + 1, of: Place.GAMES } };
      await editList('inbox:' + x.name.toLowerCase(), (list) => [...list.filter((c) => now - c.ts < CHALLENGE_TTL && c.from !== u.name), ch], 3600);
      await RT.publish(RT.userTopic(tu), 'ping', { why: 'challenge', ch }).catch(() => {});
    }
    return { ok: true, sent: to.length };
  },
  async farm_report(req, body) {
    const u = await auth(req), t = await peerUser(String(body.name || '').trim());
    if (!t) fail(404, 'No player with that name.');
    if (t.name === u.name) fail(400, "You can't report yourself.");
    if (!Place.playedRated(u) || await placingNow(u)) fail(403, 'Only placed players with rated games can report farming.');
    if (Place.active(t) && t.place) fail(409, `${t.name} is already playing placement games.`);
    let already = false;
    const list = await editList(farmRepKey(t.name), (l) => { const live = l.filter((x) => Date.now() - x.at < FARM_REP_MS); if (live.some((x) => x.by === u.name)) { already = true; return l; } return [...live, { by: u.name, at: Date.now() }]; }, FARM_REP_MS / 1000);
    const votes = [...new Set(list.filter((x) => Date.now() - x.at < FARM_REP_MS).map((x) => x.by))];
    const replaced = votes.length >= FARM_VOTES ? await farmReplace(t.name, votes) : false;
    return { ok: true, already, votes: replaced ? FARM_VOTES : votes.length, need: FARM_VOTES, replaced };
  },
  async admin_farm(req) {
    await needAdmin(req);
    return { log: chatList(await store.get('farmlog')), need: FARM_VOTES };
  },
  // undo a re-placement: the player keeps the rating they had (or, mid-way, gets it back) and is placed again
  async admin_farm_undo(req, body) {
    const a = await needAdmin(req), t = await getUser(String(body.name || ''));
    if (!t || !(t.place && t.place.again)) fail(400, 'Nothing to undo.');
    if (!t.place.done) { t.place = t.place.prev ? { games: [], done: true, r: t.place.prev.r, at: t.place.prev.at } : { games: [], done: true }; }
    else fail(400, 'They already finished the placement games again: their new rating stands.');
    await saveUser(t); await bumpLeaderboard(t).catch(() => {});
    await editList('farmlog', (list) => list.map((x) => (x.name === t.name && !x.undone ? { ...x, undone: { by: a.name, at: Date.now() } } : x)), 0);
    return routes.admin_farm(req);
  },
  async place_cancel(req) {
    const u = await auth(req), r = await store.get(placeReqKey(u.name));
    if (r && !r.taken) { await placeWithdraw(r); await store.del(placeReqKey(u.name)); }
    const out = await store.get('outbox:' + u.name.toLowerCase());
    if (out && out.place && out.status === 'pending') await store.del('outbox:' + u.name.toLowerCase());
    return { ok: true };
  },

  async accept(req, body) {
    const now = Date.now(), ik = 'inbox:' + hname(req);
    const u = await auth(req);
    // take the challenge out of the inbox first (compare-and-swap): of two accepts at once (double click, two tabs) only one starts a game
    let ch = null;
    await editList(ik, (list) => { ch = list.find((c) => c.id === body.id && now - c.ts < CHALLENGE_TTL) || null; return ch ? list.filter((c) => c.id !== ch.id) : list; }, 3600);
    if (!ch) fail(404, 'That challenge expired.');
    await outPeer(ch.from);
    if (ch.place) return placeAccept(u, ch, now);
    await needNoDuty(u).catch(async (e) => { await editList(ik, (list) => [...list, ch], 3600); throw e; });   // put it back: they may play their anonymous game first
    const cat = R.category(ch.tc), meFirst = Math.random() < 0.5;
    const me = seatInfo(u, cat), them = { name: ch.from, elo: ch.fromElo, prov: !!ch.fromProv };   // the challenge already carries their rating
    const room = await makeRoom({ w: meFirst ? me : them, b: meFirst ? them : me }, ch.tc, now, ch.match, null, ch.lounge ? { lounge: ch.lounge } : null);
    const ok = 'outbox:' + ch.from.toLowerCase();
    const theirTopic = await getUser(ch.from).then((x) => x && RT.userTopic(x));
    await Promise.all([
      // tell the challenger first, with everything needed to draw the game without another request
      theirTopic ? RT.publish(theirTopic, 'ping', { why: 'accepted', code: room.code, g: { players: room.players, tc: room.tc, cat: room.cat, v: room.v, match: room.match || null } }) : null,
      store.get(ok).then((out) => (out && out.id === ch.id ? store.set(ok, { ...out, status: 'accepted', code: room.code }, 600) : null)),
    ]);
    return { code: room.code, snap: snapshot(room, u.name, now, { w: now, b: now, spec: {} }) };
  },

  async decline(req, body) {
    const ik = 'inbox:' + hname(req);
    await auth(req);
    let ch = null;
    await editList(ik, (list) => { ch = list.find((c) => c.id === body.id) || null; return ch ? list.filter((c) => c.id !== ch.id) : list; }, 3600);
    if (ch && ch.place) return { ok: true };                     // a placement request went to several players: one saying no doesn't end it
    await Promise.all([
      ch ? (async () => {
        const ok = 'outbox:' + ch.from.toLowerCase();
        const out = await store.get(ok);
        if (out && out.id === ch.id) await store.set(ok, { ...out, status: 'declined' }, 600);
      })() : null,
    ]);
    if (ch) await notifyName(ch.from, 'ping');
    return { ok: true };
  },

  async cancel(req) {
    const ok = 'outbox:' + hname(req);
    const [, out] = await Promise.all([auth(req), store.get(ok)]);
    if (out) {
      await Promise.all([editList('inbox:' + out.to.toLowerCase(), (list) => (list.some((c) => c.id === out.id) ? list.filter((c) => c.id !== out.id) : list), 3600), store.del(ok)]);
      if (out.status === 'pending') await notifyName(out.to, 'ping');
    }
    return { ok: true };
  },
};

const Visits = require('./visits')({ store, editList, ukey, chatList });

// guest-first play (lib/guestplay.js): guest games, the rivalry, keeping it as a club
const GP = require('./guestplay')({ store, fail, crypto, auth, getUser, ukey, ekey, EMAIL_RE, NAME_RE, scrypt, newRecovery, makeRoom, mutateRoom, seatInfo, seatOf, R, outcome, featOff, getServers, saveServers: (p, n) => saveServers(p, n), newServerCode,
  bumpLeaderboard, storeArchive, pub, authCache, snapshot, RT, gameId, Match, Dmg, Opening, openingsTsv, GUEST_DAYS, GUEST_MAX_GAMES, srvOf,
  damageAfter: (g) => damageLater((async () => { const r = await damageEnqueue(g); if (r && (r.card || r.dup)) await damageRun(g.id); })()) });
Object.assign(routes, GP.routes);
const Google = require('./google'); Object.assign(routes, Google({ store, fail, getUser, saveUser, ekey, NAME_RE, pub, signup, login, setPassword, newRecovery, server1Open }));   // Continue with Google
// the puzzle behind each cliffhanger reel, open to everyone at /puzzle (lib/reelpuz.js)
const Wrap = require('./wrapped'), SrvWeek = require('./srvweek'), weekMem = new Map();
const RACE = require('./race')({ store, fail, auth, authFast, PZ, pzNeed, pzEdit, pzKey, RT, getUser, srvOf, isBanned, featOff,
  online: async () => { const m = ((await store.get('online')) || {}).list || {}, now = Date.now(); return Object.keys(m).filter((n) => now - m[n].ts < ONLINE_MS && m[n].st !== 'playing').sort((a, b) => a.localeCompare(b)); } });   // puzzle races
Object.assign(routes, RACE.routes);
const RPZ = require('./reelpuz')({ store, fail, Chess, PZ, explain: PZAI.templateExplain, featOff });
Object.assign(routes, RPZ.routes);
const CROWD = require('./crowd')({ store, fail });
const AUTOPOST = require('./autopost')({ store, fail, needAdmin, srvOf, igToken: CROWD.igToken, appUrl });   // posting reels by itself
Object.assign(routes, AUTOPOST.routes);
const BACKUP = require('./backup')({ store, fail, needAdmin, sent: require('./bw').add });   // copies of the whole database
Object.assign(routes, BACKUP.routes);
const PROMO = require('./promo')({ store, fail, needAdmin, players: adminPlayers, isBanned, sendMail, mailOn, appUrl, EMAIL_RE });   // promotional email, with unsubscribe
Object.assign(routes, PROMO.routes);
const guestArchive = GP.archive, guestRate = GP.rate;

async function saveServers(prev, next) {
  return prev.v == null ? store.create('servers', next) : store.cas('servers', next, prev.v);
}

async function deleteUser(t) {
  await Visits.forget(t.name);                                         // first: if it fails nothing is deleted yet, and the admin can try again
  const live = (await store.get('live')) || [];
  for (const g of live) {
    if (g.w.name !== t.name && g.b.name !== t.name) continue;
    try {
      await mutateRoom(g.code, (r) => { if (outcome(r).over) return { noWrite: true }; r.aborted = true; r.settled = true; r.endedAt = Date.now(); });
      await RT.publish('room:' + g.code, 's', {});
    } catch (e) { /* room already gone */ }
  }
  await store.set('live', live.filter((g) => g.w.name !== t.name && g.b.name !== t.name), 3600);
  await cycleGone(t.name, 'deleted').catch((e) => console.error('cycle forfeit failed:', e && e.message));   // their cycle games go to the opponents
  // whoever signs up with this name later must not inherit anything: a server they owned, their rooms, private messages or private games
  for (let i = 0; i < 6; i++) {
    const sv = await getServers(); const mine = (n) => !!n && lcName(n) === lcName(t.name); if (!sv.list.some((x) => mine(x.owner) || (x.helpers || []).some(mine))) break;
    if (await saveServers(sv, { ...sv, v: (sv.v || 0) + 1, list: sv.list.map((x) => { const { owner, ...rest } = x; return { ...rest, ...(owner && !mine(owner) ? { owner } : {}), ...(x.helpers ? { helpers: x.helpers.filter((n) => !mine(n)) } : {}) }; }) })) break;
    if (i === 5) fail(409, 'The server list is busy. Try again.');
  }
  await store.inServer(srvOf(t), async () => {
    for (const x of chatList(await store.get(lmineKey(t.name)))) {
      try {
        const { l } = await mutateLounge(x.id, (l) => {
          if (!inLounge(l, t.name) && !l.invited.includes(t.name)) return { noWrite: true };
          l.members = l.members.filter((n) => n !== t.name); l.invited = l.invited.filter((n) => n !== t.name);
          if (l.owner === t.name && l.members.length) l.owner = l.members[0];
        });
        if (!l.members.length) await dropLounge(l); else await lpush(l, 'mem');
      } catch (e) { if (!(e instanceof HttpError && e.code === 404)) throw e; }   // that room is already gone
    }
    const ln = lcName(t.name);
    await editList('games:' + ln, (list) => (list.some((x) => x.priv) ? list.filter((x) => !x.priv) : list));
    for (const k of [lmineKey(t.name), 'inbox:' + ln, 'outbox:' + ln, mentionsKey(t.name), 'avatar:' + ln]) await store.del(k);
  });
  await store.del(ukey(t.name)); authCache.delete(lcName(t.name)); RT.revoke(t.name);
  if (t.email) await store.del(ekey(t.email));
  if (t.gsub) await store.del('gsub:' + t.gsub);
  await lbEdit((lb) => { delete lb[t.name]; });
  await Visits.forget(t.name).catch((e) => console.error('visitor log clean-up failed:', e && e.message));   // a check-in that arrived meanwhile
  return { ok: true };
}

async function notifyName(name, event) {
  const t = await getUser(name);
  if (t) await RT.publish(RT.userTopic(t), event, {});
}

// Always an object: routes read body.x, so a body of null, a number, an array or broken JSON must not become a 500.
const asObj = (b) => (b && typeof b === 'object' && !Array.isArray(b) ? b : {});
async function readBody(req, max = 1e4) {
  if (req.body !== undefined) { if (typeof req.body !== 'string') return asObj(req.body); try { return asObj(JSON.parse(req.body || '{}')); } catch { return {}; } }
  return new Promise((resolve, reject) => {
    let s = '', done = false;
    // an oversized or aborted upload answers 413 at once instead of leaving the request waiting for an 'end' that never comes
    const stop = (code, msg) => { if (!done) { done = true; reject(new HttpError(code, msg)); } };
    req.on('data', (d) => { if (done) return; s += d; if (s.length > max) { stop(413, 'Request too large.'); req.destroy(); } });
    req.on('error', () => stop(400, 'Request aborted.'));
    req.on('aborted', () => stop(400, 'Request aborted.'));
    req.on('end', () => { if (done) return; done = true; try { resolve(asObj(JSON.parse(s || '{}'))); } catch { resolve({}); } });
  });
}

// Every request answers within 9.5s, even if something inside it is stuck, so players get "busy, try again" instead of a hang.
function guarded(req, res) {
  const t = setTimeout(() => {
    if (res.headersSent || res.writableEnded) return;
    console.error('request over 9.5s, answered 503:', req.url);
    try { res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end('{"error":"Server busy. Try again."}'); } catch {}
  }, 9500);
  if (typeof res.on === 'function') { res.on('finish', () => clearTimeout(t)); res.on('close', () => clearTimeout(t)); }
  return Promise.resolve(handler(req, res)).finally(() => clearTimeout(t));
}
module.exports = guarded;
module.exports.streakRebuild = streakRebuild; module.exports.huntAfterGame = huntAfterGame; module.exports.setSitePoll = (p) => { SITE_POLL = p === 'rooms' ? SITE_POLL_ROOMS : p === 'proving' ? SITE_POLL_PROVING : p === 'pause' ? SITE_POLL_PAUSE : p; };
module.exports.showdownAfterGame = showdownAfterGame; module.exports.reelsBackfill = reelsBackfill; module.exports.reelsFromEval = reelsFromEval; module.exports.motmUpdate = motmUpdate; module.exports.huntBackfill = huntBackfill; module.exports.statsRecord = statsRecord; module.exports.recordsOffer = recordsOffer; module.exports.mmStep = mmStep; module.exports.recordsAfterGame = recordsAfterGame; module.exports.recordsFromStats = recordsFromStats; module.exports.statsFinish = statsFinish; module.exports.recordsSeed = recordsSeed; module.exports.statsWork = statsWork; module.exports.statsEnqueue = statsEnqueue; module.exports.statsBackfill = statsBackfill;                            // for tests
module.exports.kingAfterGame = kingAfterGame; module.exports.kingRecheck = kingRecheck; module.exports.banChanged = banChanged; module.exports.kingPurge = kingPurge; module.exports.kingDoc = () => store.get(KING_KEY); module.exports.kingReset = () => store.del(KING_KEY);   // for tests
module.exports.archiveTried = archiveTried; module.exports.weekMem = weekMem;
// long-running hosts (server.js): check every server's competitive cycle once a minute, so deadlines, reminders and new cycles
// happen on time even when nobody is on the site (on Vercel the same check runs lazily on the next lobby request)
module.exports.promoIdle = PROMO.idle; module.exports.backupTick = BACKUP.tick; module.exports.reelTick = AUTOPOST.tick; module.exports.postPicture = AUTOPOST.picture;
module.exports.cycleSweep = async () => { for (const sv of (await getServers()).list) { await store.inServer(sv.id, () => cycleTick(true)).catch((e) => console.error('cycle sweep failed:', e.message)); await store.inServer(sv.id, () => tourDeadlines()).catch((e) => console.error('tournament deadlines failed:', e.message)); } };
module.exports.tourDeadlines = (force) => tourDeadlines(force);   // tests                          // for tests
module.exports.damageIdle = async () => { while (dmgInflight.size) await Promise.all([...dmgInflight]); };   // for tests: wait for the Damage Report's background work
module.exports.fairCase = async (id) => store.get(fcaseKey(id));          // for tests
module.exports.fairBackground = (b) => (b.stats ? fairWork(b).catch((e) => console.error('move stats batch failed:', e && e.message)) : later(fairWork(b)));              // api/fairplay.js: start the work, keep the function alive for it
module.exports.fairRun = fairRun;
module.exports.damage = { damageEnqueue, damageRun, damageSweep, damageRelive, DMG, dmgKey, damagePick, sweepReset() { dmgSweepAt.clear(); } };
// a profile picture, or 404 when the player has none (the page then keeps its original letter avatar); public so <img> tags work.
// Pictures can be hundreds of KB (animated ones), so they are sent once: the ETag is the picture's version, a browser
// that has it gets a 304, and a URL that names the version (v= or e=, from the page) is cached for good.
async function avatarPublic(req, res, u) {
  const name = String(u.searchParams.get('n') || '').trim().slice(0, 16);
  let rec = null;
  if (NAME_RE.test(name)) rec = await store.get('avatar:' + name.toLowerCase());
  const m = rec && /^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/.exec(rec.img);
  if (m) {
    const tag = '"a' + (rec.at || crypto.createHash('sha1').update(rec.img).digest('base64url').slice(0, 12)) + '"';
    const pinned = [u.searchParams.get('v'), u.searchParams.get('e')].some((x) => x && ('"a' + x + '"' === tag || x === tag));
    const h = { ETag: tag, 'Cache-Control': pinned ? 'public, max-age=31536000, immutable' : 'public, max-age=120' };
    if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(tag)) { res.writeHead(304, h); return res.end(); }
    res.writeHead(200, { ...h, 'Content-Type': m[1], 'X-Content-Type-Options': 'nosniff' }); return res.end(Buffer.from(m[2], 'base64'));
  }
  res.writeHead(404, { 'Cache-Control': 'public, max-age=300' });   // no picture: the page keeps its old letter avatar (or shows nothing)
  res.end();
}
async function handler(req, res) {
  req[TM] = { marks: [], last: performance.now(), start: performance.now(), wall: performance.timeOrigin + performance.now() };
  const send = (code, obj) => {
    let body = JSON.stringify(obj);
    const t = req[TM];
    // lean headers, the same for the page: an answer to a POST is never cached, so no-store only goes on GETs, and the
    // Date line (37 bytes on every answer, a game sends one every few seconds) is left out: nothing here reads it
    const h = req.method === 'POST' ? { 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
    res.sendDate = false;
    if (PERF_HDR || req.headers['x-timing']) h['Server-Timing'] = [...t.marks.map(([n, d]) => `${n};dur=${d.toFixed(1)}`), `total;dur=${(performance.now() - t.start).toFixed(1)}`].join(', ');   // diagnostics, on request: it was ~60 bytes on every answer
    // Unchanged answers: a client that already holds an answer to this exact request names its tag (x-have); when the
    // new answer is the same it gets an empty 204 instead of the whole body again. Tags are a hash of the answer itself,
    // so nothing is stored here and every route can take part (public/main.js asks for it only on routes it polls).
    // A top-level "now" (the server's clock, which many answers carry) is left out of the tag and sent as x-now instead.
    if (code === 200 && (body.length > 120 || /[?&]r=sync\b/.test(req.url)) && req.headers['x-have'] !== undefined) {   // sync: a game's heartbeat repeats the same ~50 bytes
      const clock = obj && typeof obj.now === 'number' ? obj.now : null;
      const tag = crypto.createHash('sha1').update(clock == null ? body : JSON.stringify({ ...obj, now: 0 })).digest('base64url').slice(0, 12);
      if (req.headers['x-have'] === tag) { if (!res.headersSent) { res.writeHead(204, { 'x-v': tag, ...(clock == null ? {} : { 'x-now': String(clock) }) }); res.end(); } return; }
      h['x-v'] = tag;
    }
    if (body.length > 300 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {   // JSON shrinks a lot: worth it from a few hundred bytes (the two headers cost ~50)
      const gz = zlib.gzipSync(body);
      if (gz.length + 60 < body.length) { body = gz; h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }
    }
    if (res.headersSent) return;                                               // already answered "busy" (over 9.5s)
    h['Content-Length'] = Buffer.byteLength(body);                             // not chunked: a few bytes less on every answer
    res.writeHead(code, h);
    res.end(body);
  };
  try {
    if (req.method === 'GET') {                                                  // share images and link pages: public, and checked there
      const u = new URL(req.url, 'http://x'), r = u.searchParams.get('r');
      if (r === 'damage_img' || r === 'damage_page' || u.pathname.startsWith('/d/')) return await damagePublic(req, res, u);
      if (r === 'avatar') return await avatarPublic(req, res, u);
    }
    if (/[?&]r=mail_stop(&|$)/.test(req.url)) return await PROMO.page(req, res, new URL(req.url, 'http://x'));   // the unsubscribe link, opened (GET) or confirmed (POST)
    if (req.method !== 'POST') return send(405, { error: 'POST only.' });
    const route = new URL(req.url, 'http://x').searchParams.get('r');
    if (!Object.prototype.hasOwnProperty.call(routes, route)) return send(404, { error: 'Unknown route.' });
    const auto = req.headers['x-reel-key'] ? await AUTOPOST.signIn(req, route) : null; if (auto) req.autopost = auto;   // checked before the body is read
    const body = await readBody(req, route === 'avatar_set' ? 8e5 : route === 'admin_crowd' ? 2e5 : route === 'auto_publish' ? 2.5e7 : route === 'admin_post_now' ? 1.5e6 : 1e4);   // a picture is bigger than any other request
    const au = auto || (req.headers['x-token'] ? await authFast(req).catch(() => null) : null);
    if (au && au.guest && !GUEST_OK.has(route)) return send(403, { error: 'Guests can only play their game. Sign up to use the rest.' });   // a guest sees only their game
    const srv = au ? srvOf(au) : '1';   // signed out: only shared data is touched
    send(200, await store.inServer(srv, () => routes[route](req, body)));
  } catch (e) {
    if (e instanceof HttpError) return send(e.code, { error: e.message });
    console.error(e);
    send(500, { error: 'Server error.' });
  }
};
