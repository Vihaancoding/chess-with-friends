// Visitor log for the admin page's Visitors panel: who opened the site, when, and whether they have an account.
// The page sends a small "visit" call when it opens and every couple of minutes while it is on screen (public/main.js).
// One document per UTC day, shared by all servers: "visits:YYYY-MM-DD" = { v, list: [visit] }, deleted after KEEP_DAYS.
//   visit: { v browser id (random, made by the page), n account or guest name, g 1 for a guest, a first seen, z last seen,
//            d device, r the site they came from, s server, b 1 for an automated browser, k how they came in (LAND),
//            p { page: seconds } and u { thing done or gone wrong: times } (only the words in PAGES and DID), l where they were last, j what the last page error said }
// No network addresses are read or stored. The limits below keep one caller from filling the log.
// Messages an admin sends to visitors are one more document, "visitmsgs": { v, list: [{ i id, t text, b button, at, to: { browser id: how far it got } }] },
// handed over in the answer to a check-in, shown once (public/main.js), and dropped after MSG_DAYS.
const DAY = 86400e3, KEEP_DAYS = 31, GAP = 30 * 60e3;          // 30 minutes away: coming back is a new visit
const DAY_MAX = 1000, NAME_MAX = 15, TOTAL_MAX = 4000;         // a day: signed-out visits, visits of one name, everything
const FLUSH = 30e3;                                            // check-ins are written together this often (at once on serverless)
const BEAT = 120e3, SHOWN = 300, TIMES = 10;
const CRAWLER = /bot\b|crawl|spider|slurp|facebookexternalhit|preview|lighthouse/i;

const lc = (n) => String(n || '').toLowerCase();
const dayKey = (t) => 'visits:' + new Date(t).toISOString().slice(0, 10);
const cleanVid = (v) => (/^[a-z0-9]{10,24}$/.test(String(v || '')) ? String(v) : '');
const cleanHost = (h) => { const s = String(h || '').toLowerCase().replace(/^www\./, ''); return /^[a-z0-9.-]{3,60}$/.test(s) ? s : ''; };
// "Chrome on Windows": enough to tell two devices apart, nothing finer
function device(ua) {
  ua = String(ua || '');
  const br = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  const os = /iPhone|iPod/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /CrOS/.test(ua) ? 'Chromebook' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return br && os ? br + ' on ' + os : br || os || 'Unknown device';
}

// ---------- what they used ----------
const PAGES = { welcome: 'Front page', signup: 'Sign-up form', login: 'Log-in form', ask: 'Access request form', gate: '"Needs a server" page', guest: 'Invite or club page', lobby: 'Home', waiting: 'Waiting for an opponent', game: 'Live game',
  watch: 'Watching a game', bot: 'Computer game', local: 'Pass and play', replay: 'Game replay', puzzles: 'Puzzles', learn: 'Lessons', analysis: 'Analysis', study: 'Study', reels: 'Reels', tune: 'Live page', tours: 'Tournaments',
  wcpage: 'Championship', rivals: 'Rivalries', records: 'Hall of Fame', profile: 'Profiles', lounge: 'Rooms', sandbox: 'Sandbox', mm: 'Anonymous match', coach: 'Coach', owner: 'My server', admin: 'Admin' };
const DID = { guest: 'Started a guest game', gjoin: "Joined a friend's game", club: 'Made or joined a club', signup: 'Signed up', login: 'Logged in', asked: 'Requested access', newgame: 'Created a game', joingame: 'Joined a game', challenge: 'Challenged someone',
  accept: 'Accepted a challenge', move: 'Moves played', resign: 'Resigned', rematch: 'Rematch', chat: 'Chat messages', puzzle: 'Puzzle moves', study: 'Asked Study', tour: 'Joined a tournament', anon: 'Looked for an anonymous game', react: 'Reacted to a reel',
  vote: 'Voted', idea: 'Suggested an idea', bot: 'Played the computer', local: 'Pass and play', share: 'Copied a link', typed: 'Began the sign-up or log-in form', lp: 'Tried a front page puzzle', lpw: 'Solved a front page puzzle',
  pzwin: 'Solved a reel puzzle', pzask: 'Saw the name box', kept: 'Added an email' };
const WRONG = { f_net: 'Connection failed', f_busy: 'Server error', f_js: 'Page error', f_slow: 'Slow page load', f_code: 'Server code refused', f_taken: 'Name or email taken', f_signup: 'Sign-up refused', f_login: 'Log-in refused', f_guest: 'Guest game refused', f_name: 'Name refused' };
const LAND = { puzzle: 'a puzzle link', lesson: 'a lesson link', invite: "a friend's invite", join: 'a server invite', game: 'a game link' };
const END = { won: 'Won a game', lost: 'Lost a game', drew: 'Drew a game' };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// counts from a page: known words only, sane numbers only
function counts(raw, known, max) {
  const out = {};
  for (const k of Object.keys(known)) { const n = raw && typeof raw === 'object' && has(raw, k) ? Math.floor(+raw[k]) : 0; if (n > 0) out[k] = Math.min(n, max); }
  return Object.keys(out).length ? out : null;
}
function add(a, b) { if (!b) return a; const o = { ...(a || {}) }; for (const k in b) o[k] = Math.min((o[k] || 0) + b[k], 1e6); return o; }
// put a check-in's details on its visit
function fill(e, x) {
  const p = add(e.p, x.p), u = add(e.u, x.u);
  return { ...e, ...(p ? { p } : {}), ...(u ? { u } : {}), ...(x.l ? { l: x.l } : {}), ...(x.k && !e.k ? { k: x.k } : {}), ...(x.j ? { j: x.j } : {}) };
}

// ---------- why they left: a guess ----------
// The most telling thing about how a visit ended, checked from hard evidence (something failed) down to plain guesses.
// Returns { k, t: the reason, ev: what it is based on, sure: 1 something we saw happen, 0 a guess, ok: 1 a visit that went fine }, null for visits from before this was recorded.
function why(e) {
  if (!e.p && !e.u && !e.l) return null;
  const p = e.p || {}, u = e.u || {}, l = e.l || '', secs = Object.values(p).reduce((a, b) => a + b, 0), s = (n) => (n < 60 ? n + ' s' : n < 600 && n % 60 ? Math.floor(n / 60) + ' min ' + (n % 60) + ' s' : Math.round(n / 60) + ' min'), x = (n) => (n > 1 ? ` ${n} times` : '');
  const played = (u.move || 0) + (u.puzzle || 0) > 0 || p.bot > 30 || p.local > 30, member = !!e.n && !e.g, front = (p.welcome || 0) + (p.gate || 0);
  const r = (k, t, ev, sure = 0, ok = 0) => ({ k, t, ev, sure, ok });
  if (l === 'won' || l === 'drew') return r('done', 'Finished a game', l === 'won' ? 'won it' : 'a draw', 1, 1);
  if (l === 'lost') return r('lost', 'Left after losing', 'their last game was a loss');
  if (l === 'waiting') return r('waiting', 'Nobody joined their game', `waited ${s(p.waiting || 0)}${u.share ? ', had copied the link' : ', no link copied with the button'}`, 1);
  if (!played && u.f_js) return r('error', 'The page broke', `page error${x(u.f_js)}`);
  if (!played && (u.f_busy || u.f_net > 1)) return r('net', 'Connection or server trouble', [u.f_net && `connection failed${x(u.f_net)}`, u.f_busy && `server error${x(u.f_busy)}`].filter(Boolean).join(', '));
  if (!member && !u.signup) {
    if (u.f_code) return r('code', 'No working server code', `sign-up refused${x(u.f_code)}: it needs a server code`, 1);
    if (u.f_taken) return r('taken', 'Name or email already taken', `sign-up refused${x(u.f_taken)}`, 1);
    if (u.f_signup) return r('signup', 'Sign-up was refused', `tried${x(u.f_signup) || ' once'}`, 1);
    if (u.asked) return r('asked', 'Waiting for access', 'sent an access request', 1);
    if (u.f_login && !u.login) return r('login', "Couldn't log in", `log-in refused${x(u.f_login)}`, 1);
    if ((u.f_guest || u.f_name) && !e.g) return r('gname', "Couldn't start a guest game", 'their name was refused', 1);
    if (l === 'gate') return r('gate', 'Wanted a page that needs an account', `${s(p.gate || 0)} on the "needs a server" page`);
    if (l === 'signup' || l === 'login' || l === 'ask') return r('form', u.typed ? 'Gave up part-way through the form' : 'Saw the form and left', `${s(p[l] || 0)} on the ${PAGES[l].toLowerCase()}`);
  }
  if (l === 'game' && u.move) return r('mid', 'Left in the middle of a game', `${u.move} move${u.move > 1 ? 's' : ''} played`);
  if (!played && u.f_slow && secs < 30) return r('slow', 'The page loaded slowly', 'over 6 s to load');
  if (!member && u.puzzle) return r('pzl', 'Did the puzzle, nothing pulled them further', `${u.puzzle} puzzle move${u.puzzle > 1 ? 's' : ''}`);
  if (!member && !played && p.puzzles && l === 'puzzles') return r('pzl0', "Saw the puzzle but didn't try it", `${s(p.puzzles)} on it`);
  if (!member && l === 'guest') return r('invite', "Opened the invite but didn't join", `${s(p.guest || 0)} on it`);
  if (!member && !played && u.lp) return r('lp', 'Did the front page puzzle, nothing pulled them further', `${u.lp} tried, ${u.lpw || 0} solved`);
  if (!played && secs < 10) return r('bounce', 'Left within seconds', `${s(secs)} on the site`);
  if (!member && !played && front && front >= secs * 0.6) return r('front', "The front page didn't win them over", `${s(front)} there, started nothing`);
  if (played) return r('done', 'Used the site, then left', `${s(secs)} active`, 0, 1);
  return r('look', 'Looked around, then left', `${s(secs)} active`, 0, member ? 1 : 0);
}

// Add one check-in to a day's list; the same list back means nothing to write. x: { v, n, g, d, r, s, b, p, u, l, k }
function apply(list, x, now) {
  // the same browser within GAP is the same visit, as long as it is the same person: signing in continues a signed-out visit
  // (they turn out to be that player), signing out or changing account starts a new one
  let i = list.findIndex((e) => e.v === x.v && now - e.z < GAP && (!e.n || lc(e.n) === lc(x.n)));
  if (i < 0 && x.n) {                                           // one name can't fill the log by changing browser ids
    const mine = list.filter((e) => lc(e.n) === lc(x.n));
    if (mine.length >= NAME_MAX) i = list.indexOf(mine[0]);
  }
  if (i >= 0) {
    const e = list[i], next = { ...e, z: Math.max(e.z, now), ...(x.n ? { n: x.n, s: x.s } : {}) };
    if (x.n) { if (x.g) next.g = 1; else delete next.g; }
    return [fill(next, x), ...list.slice(0, i), ...list.slice(i + 1)];
  }
  if (list.length >= TOTAL_MAX) return list;
  if (!x.n && list.filter((e) => !e.n).length >= DAY_MAX) {     // full: the oldest signed-out visit that never checked in again makes room
    const k = list.findLastIndex((e) => !e.n && e.z === e.a);
    if (k < 0) return list;
    list = list.filter((_, n) => n !== k);
  }
  const e = { v: x.v, a: now, z: now, d: x.d };
  if (x.n) { e.n = x.n; e.s = x.s; if (x.g) e.g = 1; }
  if (x.r) e.r = x.r;
  if (x.b) e.b = 1;
  return [fill(e, x), ...list];
}

// The account a signed-out visit's browser was last used with BEFORE that visit ('' when none): never one that only came later.
function ownerOf(visits) {
  const by = new Map();
  for (const e of [...visits].sort((a, b) => b.a - a.a)) if (e.n && !e.g) { if (!by.has(e.v)) by.set(e.v, []); by.get(e.v).push(e); }
  return (e) => ((by.get(e.v) || []).find((o) => o.a <= e.a) || {}).n || '';
}

// the details in words, biggest first: pages [[name, seconds]], did [[name, times]], bad [[name, times]]
function words(e) {
  const list = (o, names) => Object.entries(o || {}).filter(([k]) => has(names, k)).sort((a, b) => b[1] - a[1]).map(([k, n]) => [names[k], n]);
  return { pages: list(e.p, PAGES), did: list(e.u, DID), bad: list(e.u, WRONG), ...(e.j ? { err: e.j } : {}) };
}
// for the charts: how many people used each page or did each thing, and why they left. Automated browsers are left out.
function summary(rows) {
  const real = rows.filter((r) => !r.auto), top = (m) => [...m.values()].sort((a, b) => b.n - a.n || (b.x || 0) - (a.x || 0));
  const tally = (f) => { const m = new Map(); for (const r of real) for (const [k, t, x] of f(r)) { const o = m.get(k) || { t, n: 0, x: 0 }; o.n++; o.x += x || 0; m.set(k, o); } return top(m); };
  const gone = real.filter((r) => !r.on), told = gone.filter((r) => r.why);
  return {
    pages: tally((r) => Object.entries(r.p || {}).filter(([k]) => PAGES[k]).map(([k, x]) => [k, PAGES[k], x])).slice(0, 10),
    did: tally((r) => Object.entries(r.u || {}).filter(([k]) => DID[k]).map(([k, x]) => [k, DID[k], x])).slice(0, 10),
    why: tally((r) => (told.includes(r) ? [[r.why.t, r.why.t, 0]] : [])).slice(0, 10), gone: told.length, people: real.filter((r) => r.p || r.u).length,
  };
}

// How long someone was really there: seconds with the page on screen and in use. Visits from before that was recorded only have first to last check-in.
const stay = (e) => (e.p ? Object.values(e.p).reduce((a, b) => a + b, 0) * 1000 : e.z - e.a);

// Visits grouped into people, newest first. users: Map(lowercase name -> account or null).
function people(visits, users, now, onlineMs) {
  const owner = ownerOf(visits);
  const by = new Map();
  for (const e of visits) {
    const k = e.n ? 'n:' + e.n.toLowerCase() : 'v:' + e.v + (owner(e) ? ':' + lc(owner(e)) : '');   // a shared browser: one row per account before it
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(e);
  }
  const rows = [];
  for (const [id, raw] of by) {
    raw.sort((a, b) => a.a - b.a);
    const list = [];                                            // a visit over midnight is in two days' documents: one visit
    for (const e of raw) {
      const p = list.find((q) => q.v === e.v && e.a - q.z < GAP);
      if (p) Object.assign(p, fill(p, e), { z: Math.max(p.z, e.z) }); else list.push({ ...e });
    }
    list.sort((a, b) => b.z - a.z);
    const top = list[0], u = top.n ? users.get(top.n.toLowerCase()) : null, guest = !!top.n && (u ? !!u.guest : !!top.g);
    const was = top.n ? '' : owner(top);
    rows.push({
      id, vid: top.v, name: top.n || '', kind: !top.n ? (was ? 'signedout' : 'none') : guest ? 'guest' : u ? 'account' : 'deleted', was,
      admin: !!(u && u.admin), joined: u && !guest ? u.created || 0 : 0, srv: top.s || '', on: now - top.z < onlineMs,
      first: Math.min(...list.map((e) => e.a)), last: top.z, n: list.length, ms: list.reduce((t, e) => t + stay(e), 0),
      devices: [...new Set(list.map((e) => e.d))].slice(0, 4), from: (list.find((e) => e.r) || {}).r || '', auto: list.every((e) => e.b),
      p: list.reduce((o, e) => add(o, e.p), null), u: list.reduce((o, e) => add(o, e.u), null), land: LAND[(list.find((e) => e.k) || {}).k] || '',
      why: now - top.z < onlineMs ? null : why(top),
      visits: list.slice(0, TIMES).map((e) => ({ a: e.a, z: e.z, ms: stay(e), d: e.d, ...words(e), end: END[e.l] || PAGES[e.l] || '', why: e === top ? null : why(e) })),
    });
  }
  return rows.sort((a, b) => b.last - a.last);
}

// The panel is about visitors: people without an account, or not signed in. Account holders' visits are still kept, only to tell whose browser a signed-out visit came from.
// ---------- messages to visitors ----------
const MSGS = 'visitmsgs', MSG_DAYS = 14, MSG_LEN = 240, MSG_TO = SHOWN, MSG_ALL = 2000;   // to at most MSG_TO at once; MSG_ALL waiting or shown in all, newest kept
const MSG_BTN = new Set(['', 'friend', 'puzzle', 'learn', 'signup', 'login', 'access', 'server']);   // where its button goes (VNOTE_GO in public/main.js)
const SEEN = 1, CLOSED = 2, CLICKED = 3;                        // 0: not shown yet
const without = (list, vids) => list.map((m) => (Object.keys(m.to).some((v) => vids(v, m)) ? { ...m, to: Object.fromEntries(Object.entries(m.to).filter(([v]) => !vids(v, m))) } : m)).filter((m) => Object.keys(m.to).length);
const fresh = (list, now) => { let n = 0; return list.filter((m) => m.at > now - MSG_DAYS * DAY && (n += Object.keys(m.to).length) <= MSG_ALL); };
// a new one takes the place of one those people haven't seen yet: nobody comes back to a pile
function sendMsg(list, { t, b, to }, now) {
  const rest = without(list, (v, m) => !m.to[v] && to.includes(v));
  return fresh([{ i: Math.max(now, ...list.map((m) => m.i + 1)), t, b, at: now, to: Object.fromEntries(to.map((v) => [v, 0])) }, ...rest], now);
}
const waiting = (list, v, now) => list.find((m) => has(m.to, v) && !m.to[v] && m.at > now - MSG_DAYS * DAY);
const markMsg = (list, v, i, s) => (list.some((m) => m.i === i && has(m.to, v) && m.to[v] < s) ? list.map((m) => (m.i === i ? { ...m, to: { ...m.to, [v]: s } } : m)) : list);

const VISITOR = new Set(['guest', 'none', 'signedout']);
const TABS = { all: () => true, on: (r) => r.on, guest: (r) => r.kind === 'guest', none: (r) => r.kind === 'none' || r.kind === 'signedout' };

module.exports = ({ store, editList, ukey, chatList }) => {
  let queue = [], timer = null, writing = Promise.resolve();
  const serverless = !!(process.env.VERCEL || process.env.SERVERLESS);
  async function write() {
    const items = queue; queue = [];
    const days = new Map();
    for (const it of items) { const k = dayKey(it.t); if (!days.has(k)) days.set(k, []); days.get(k).push(it); }
    let err = null;
    for (const [k, its] of days) {
      try { await editList(k, (list) => its.reduce((l, it) => apply(l, it.x, it.t), list), KEEP_DAYS * 86400); }
      catch (e) { err = e; queue = [...its, ...queue].slice(0, TOTAL_MAX); }   // kept for the next write
    }
    if (err) throw err;
  }
  // one write at a time; resolves when everything queued so far is stored
  function flush() { clearTimeout(timer); timer = null; const p = writing.catch(() => {}).then(write); writing = p; p.catch(() => {}); return p; }
  const arm = () => { if (!timer) { timer = setTimeout(() => { timer = null; flush().catch((e) => { console.error('visits not saved yet:', e && e.message); arm(); }); }, FLUSH); timer.unref(); } };
  // who: the signed-in user or null
  async function record(req, body, who, srv) {
    const v = cleanVid(body.v), ua = String(req.headers['user-agent'] || '');
    if (!v || CRAWLER.test(ua) || queue.length >= TOTAL_MAX) return;
    queue.push({ t: Date.now(), x: { v, n: who ? who.name : '', g: !!(who && who.guest), d: device(ua), r: cleanHost(body.from), s: srv, b: !!body.auto,
      p: counts(body.pg, PAGES, 3600), u: counts(body.did, { ...DID, ...WRONG }, 1000), l: has(PAGES, body.st) || has(END, body.st) ? body.st : '', k: has(LAND, body.land) ? body.land : '',
      j: typeof body.err === 'string' ? body.err.replace(/\s+/g, ' ').trim().slice(0, 160) : '' } });
    if (serverless) await flush(); else arm();
  }
  // the message waiting for this browser, if any; got: what became of the last one ({ i, s }). Only for visitors: someone signed in to an account gets none.
  async function message(body, who) {
    const v = cleanVid(body.v), g = body.got && typeof body.got === 'object' ? body.got : null;
    if (!v || (who && !who.guest && !g)) return null;
    let list = chatList(await store.get(MSGS));
    if (g && [SEEN, CLOSED, CLICKED].includes(g.s) && markMsg(list, v, g.i, g.s) !== list) list = await editList(MSGS, (l) => markMsg(l, v, g.i, g.s), MSG_DAYS * 86400);
    const m = who && !who.guest ? null : waiting(list, v, Date.now());
    return m ? { i: m.i, t: m.t, b: m.b } : null;
  }
  // an admin's message to these browsers; without a text: take back what they haven't seen yet
  async function send(body) {
    const to = [...new Set((Array.isArray(body.to) ? body.to : []).map(cleanVid).filter(Boolean))].slice(0, MSG_TO), t = String(body.text || '').trim().slice(0, MSG_LEN), b = MSG_BTN.has(body.btn) ? body.btn : '';
    if (!to.length) return { error: 'Pick who to send it to.' };
    if (!body.cancel && !t) return { error: 'Write a message first.' };
    await editList(MSGS, (l) => (body.cancel ? without(l, (v, m) => !m.to[v] && to.includes(v)) : sendMsg(l, { t, b, to }, Date.now())), MSG_DAYS * 86400);
    return { sent: body.cancel ? 0 : to.length };
  }
  async function load(days, now) {
    const keys = [...new Set(Array.from({ length: days + 1 }, (_, i) => dayKey(now - i * DAY)))];
    return (await store.getMany(keys)).flatMap(chatList).filter((e) => e.z > now - days * DAY);
  }
  // kind and q (a name) pick rows before the list is cut to SHOWN, so an older visitor can still be found
  async function view(days, slow = 1, kind = 'all', q = '') {
    await flush().catch((e) => console.error('visits not saved yet:', e && e.message));
    const now = Date.now(), visits = await load(days, now);
    const names = [...new Set(visits.filter((e) => e.n).map((e) => lc(e.n)))];
    const us = names.length ? await store.getMany(names.map(ukey)) : [];
    const rows = people(visits, new Map(names.map((n, i) => [n, us[i]])), now, (BEAT + FLUSH) * slow).filter((r) => VISITOR.has(r.kind)), real = rows.filter((r) => !r.auto), count = (k) => real.filter((r) => r.kind === k).length;
    const tabs = Object.fromEntries(Object.entries(TABS).map(([k, f]) => [k, rows.filter(f).length]));
    const hits = rows.filter((r) => (TABS[kind] || TABS.all)(r) && (!q || lc(r.name).includes(q) || lc(r.was).includes(q)));
    const msgs = fresh(chatList(await store.get(MSGS)), now), last = (v) => { const m = msgs.find((x) => has(x.to, v)); return m ? { msg: { t: m.t, at: m.at, s: m.to[v] } } : {}; };
    return {
      now, days, total: hits.length, rows: hits.slice(0, SHOWN).map(({ p, u, ...r }) => ({ ...r, ...last(r.vid), ...words({ p, u }) })), tabs, sum: summary(rows),
      stats: { online: real.filter((r) => r.on).length, signedout: count('signedout'), guest: count('guest'), none: count('none'), visits: real.reduce((t, r) => t + r.n, 0) },
    };
  }
  // a deleted account leaves the log too, with the signed-out visits that followed it in the same browser. Throws if anything is left.
  async function forget(name) {
    await flush();
    const now = Date.now(), keys = Array.from({ length: KEEP_DAYS + 1 }, (_, i) => dayKey(now - i * DAY)), docs = (await store.getMany(keys)).map(chatList);
    const owner = ownerOf(docs.flat()), mine = (e) => lc(e.n || owner(e)) === lc(name);
    const vids = new Set(docs.flat().filter(mine).map((e) => e.v)), gone = (v) => vids.has(v);
    if (chatList(await store.get(MSGS)).some((m) => Object.keys(m.to).some(gone))) await editList(MSGS, (l) => without(l, gone), MSG_DAYS * 86400);
    for (let i = 0; i < keys.length; i++)
      if (docs[i].some(mine)) await editList(keys[i], (list) => (list.some(mine) ? list.filter((e) => !mine(e)) : list), Math.max(1, KEEP_DAYS - i) * 86400);
  }
  return { record, view, forget, flush, message, send };
};
Object.assign(module.exports, { sendMsg, waiting, markMsg, apply, people, why, summary, device, dayKey, GAP, DAY_MAX, NAME_MAX, KEEP_DAYS });
