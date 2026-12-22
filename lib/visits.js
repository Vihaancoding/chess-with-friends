// Visitor log for the admin page's Visitors panel: who opened the site, when, and whether they have an account.
// The page sends a small "visit" call when it opens and every couple of minutes while it is on screen (public/main.js).
// One document per UTC day, shared by all servers: "visits:YYYY-MM-DD" = { v, list: [visit] }, deleted after KEEP_DAYS.
//   visit: { v browser id (random, made by the page), n account or guest name, g 1 for a guest, a first seen, z last seen,
//            d device, r the site they came from, s server, b 1 for an automated browser }
// No network addresses are read or stored. The limits below keep one caller from filling the log.
const DAY = 86400e3, KEEP_DAYS = 31, GAP = 30 * 60e3;          // 30 minutes away: coming back is a new visit
const DAY_MAX = 1000, NAME_MAX = 15, TOTAL_MAX = 4000;         // a day: signed-out visits, visits of one name, everything
const FLUSH = 30e3;                                            // check-ins are written together this often (at once on serverless)
const BEAT = 120e3, SHOWN = 300, TIMES = 20;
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

// Add one check-in to a day's list; the same list back means nothing to write. x: { v, n, g, d, r, s, b }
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
    return [next, ...list.slice(0, i), ...list.slice(i + 1)];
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
  return [e, ...list];
}

// The account a signed-out visit's browser was last used with BEFORE that visit ('' when none): never one that only came later.
function ownerOf(visits) {
  const by = new Map();
  for (const e of [...visits].sort((a, b) => b.a - a.a)) if (e.n && !e.g) { if (!by.has(e.v)) by.set(e.v, []); by.get(e.v).push(e); }
  return (e) => ((by.get(e.v) || []).find((o) => o.a <= e.a) || {}).n || '';
}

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
      if (p) p.z = Math.max(p.z, e.z); else list.push({ ...e });
    }
    list.sort((a, b) => b.z - a.z);
    const top = list[0], u = top.n ? users.get(top.n.toLowerCase()) : null, guest = !!top.n && (u ? !!u.guest : !!top.g);
    const was = top.n ? '' : owner(top);
    rows.push({
      id, name: top.n || '', kind: !top.n ? (was ? 'signedout' : 'none') : guest ? 'guest' : u ? 'account' : 'deleted', was,
      admin: !!(u && u.admin), joined: u && !guest ? u.created || 0 : 0, srv: top.s || '', on: now - top.z < onlineMs,
      first: Math.min(...list.map((e) => e.a)), last: top.z, n: list.length, ms: list.reduce((t, e) => t + (e.z - e.a), 0),
      devices: [...new Set(list.map((e) => e.d))].slice(0, 4), from: (list.find((e) => e.r) || {}).r || '', auto: list.every((e) => e.b),
      visits: list.slice(0, TIMES).map((e) => ({ a: e.a, z: e.z, d: e.d })),
    });
  }
  return rows.sort((a, b) => b.last - a.last);
}

const TABS = { all: () => true, on: (r) => r.on, account: (r) => r.kind === 'account', guest: (r) => r.kind === 'guest', none: (r) => r.kind === 'none' || r.kind === 'signedout' };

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
    queue.push({ t: Date.now(), x: { v, n: who ? who.name : '', g: !!(who && who.guest), d: device(ua), r: cleanHost(body.from), s: srv, b: !!body.auto } });
    if (serverless) await flush(); else arm();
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
    const rows = people(visits, new Map(names.map((n, i) => [n, us[i]])), now, (BEAT + FLUSH) * slow), real = rows.filter((r) => !r.auto), count = (k) => real.filter((r) => r.kind === k).length;
    const tabs = Object.fromEntries(Object.entries(TABS).map(([k, f]) => [k, rows.filter(f).length]));
    const hits = rows.filter((r) => (TABS[kind] || TABS.all)(r) && (!q || lc(r.name).includes(q) || lc(r.was).includes(q)));
    return {
      now, days, total: hits.length, rows: hits.slice(0, SHOWN), tabs,
      stats: { online: real.filter((r) => r.on).length, account: count('account'), fresh: real.filter((r) => r.kind === 'account' && r.joined > now - days * DAY).length,
        signedout: count('signedout'), guest: count('guest'), none: count('none'), visits: real.reduce((t, r) => t + r.n, 0) },
    };
  }
  // a deleted account leaves the log too, with the signed-out visits that followed it in the same browser. Throws if anything is left.
  async function forget(name) {
    await flush();
    const now = Date.now(), keys = Array.from({ length: KEEP_DAYS + 1 }, (_, i) => dayKey(now - i * DAY)), docs = (await store.getMany(keys)).map(chatList);
    const owner = ownerOf(docs.flat()), mine = (e) => lc(e.n || owner(e)) === lc(name);
    for (let i = 0; i < keys.length; i++)
      if (docs[i].some(mine)) await editList(keys[i], (list) => (list.some(mine) ? list.filter((e) => !mine(e)) : list), Math.max(1, KEEP_DAYS - i) * 86400);
  }
  return { record, view, forget, flush };
};
Object.assign(module.exports, { apply, people, device, dayKey, GAP, DAY_MAX, NAME_MAX, KEEP_DAYS });
