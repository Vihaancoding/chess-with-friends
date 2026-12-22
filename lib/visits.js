// Visitor log for the admin page's Visitors panel: who opened the site, when, and whether they have an account.
// The page sends a small "visit" call when it opens and every couple of minutes while it is on screen (public/main.js).
// One document per UTC day, shared by all servers: "visits:YYYY-MM-DD" = { v, list: [visit] }, deleted after KEEP_DAYS.
//   visit: { v browser id (random, made by the page), n account or guest name, g 1 for a guest, a first seen, z last seen,
//            d device, r the site they came from, s server, b 1 for an automated browser }
// No network addresses are stored: one is only used, in memory, to stop one network flooding the log.
const DAY = 86400e3, KEEP_DAYS = 31, GAP = 30 * 60e3;          // 30 minutes away: coming back is a new visit
const DAY_MAX = 1000, NET_MAX = 60;                            // signed-out visits a day; new signed-out browsers per network per hour
const BEAT = 120e3, SHOWN = 300, TIMES = 20;
const CRAWLER = /bot\b|crawl|spider|slurp|facebookexternalhit|preview|lighthouse/i;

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

// Add one check-in to a day's list; the same list back means nothing to write. x: { v, n, g, d, r, s, b }, isNew(): may a new signed-out visit start?
function apply(list, x, now, isNew = () => true) {
  const lc = (n) => String(n || '').toLowerCase();
  // the same browser within GAP is the same visit, as long as it is the same person: signing in continues a signed-out visit
  // (they turn out to be that player), signing out or changing account starts a new one
  const i = list.findIndex((e) => e.v === x.v && now - e.z < GAP && (!e.n || lc(e.n) === lc(x.n)));
  if (i >= 0) {
    const e = list[i], next = { ...e, z: Math.max(e.z, now), ...(x.n ? { n: x.n, s: x.s } : {}) };
    if (x.n) { if (x.g) next.g = 1; else delete next.g; }
    return [next, ...list.slice(0, i), ...list.slice(i + 1)];
  }
  if (!x.n && (list.filter((e) => !e.n).length >= DAY_MAX || !isNew())) return list;
  const e = { v: x.v, a: now, z: now, d: x.d };
  if (x.n) { e.n = x.n; e.s = x.s; if (x.g) e.g = 1; }
  if (x.r) e.r = x.r;
  if (x.b) e.b = 1;
  return [e, ...list];
}

// Visits grouped into people, newest first. users: Map(lowercase name -> account or null).
function people(visits, users, now, onlineMs) {
  const owner = new Map();                                      // browser -> the account last used in it
  for (const e of [...visits].sort((a, b) => a.z - b.z)) if (e.n && !e.g) owner.set(e.v, e.n);
  const by = new Map();
  for (const e of visits) {
    const k = e.n ? 'n:' + e.n.toLowerCase() : 'v:' + e.v;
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
    const was = top.n ? '' : owner.get(top.v) || '';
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

module.exports = ({ store, editList, ukey, chatList }) => {
  const nets = new Map();                                       // network -> { h: hour, vids }
  function netOk(net, vid) {
    const h = Math.floor(Date.now() / 3600e3);
    let e = nets.get(net);
    if (!e || e.h !== h) { if (nets.size > 5000) nets.clear(); nets.set(net, (e = { h, vids: new Set() })); }
    if (e.vids.has(vid)) return true;
    if (e.vids.size >= NET_MAX) return false;
    e.vids.add(vid); return true;
  }
  // who: the signed-in user or null
  async function record(req, body, who, srv) {
    const v = cleanVid(body.v), ua = String(req.headers['user-agent'] || '');
    if (!v || CRAWLER.test(ua)) return;
    const net = String(req.headers['x-real-ip'] || '').trim() || String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || (req.socket && req.socket.remoteAddress) || 'local';
    const x = { v, n: who ? who.name : '', g: !!(who && who.guest), d: device(ua), r: cleanHost(body.from), s: srv, b: !!body.auto }, now = Date.now();
    await editList(dayKey(now), (list) => apply(list, x, now, () => netOk(net, v)), KEEP_DAYS * 86400);
  }
  async function load(days, now) {
    const keys = [...new Set(Array.from({ length: days + 1 }, (_, i) => dayKey(now - i * DAY)))];
    return (await store.getMany(keys)).flatMap(chatList).filter((e) => e.z > now - days * DAY);
  }
  async function view(days, slow = 1) {
    const now = Date.now(), visits = await load(days, now);
    const names = [...new Set(visits.filter((e) => e.n).map((e) => e.n.toLowerCase()))];
    const us = names.length ? await store.getMany(names.map(ukey)) : [];
    const rows = people(visits, new Map(names.map((n, i) => [n, us[i]])), now, (BEAT + 30e3) * slow), real = rows.filter((r) => !r.auto), count = (k) => real.filter((r) => r.kind === k).length;
    return {
      now, days, total: rows.length, rows: rows.slice(0, SHOWN),
      stats: { online: real.filter((r) => r.on).length, account: count('account'), fresh: real.filter((r) => r.kind === 'account' && r.joined > now - days * DAY).length,
        signedout: count('signedout'), guest: count('guest'), none: count('none'), visits: real.reduce((t, r) => t + r.n, 0) },
    };
  }
  // a deleted account leaves the log too
  async function forget(name) {
    const lc = name.toLowerCase(), now = Date.now(), keys = Array.from({ length: KEEP_DAYS + 1 }, (_, i) => dayKey(now - i * DAY)), docs = await store.getMany(keys);
    for (let i = 0; i < keys.length; i++) {
      const mine = (e) => e.n && e.n.toLowerCase() === lc;
      if (chatList(docs[i]).some(mine)) await editList(keys[i], (list) => (list.some(mine) ? list.filter((e) => !mine(e)) : list), Math.max(1, KEEP_DAYS - i) * 86400);
    }
  }
  return { record, view, forget };
};
Object.assign(module.exports, { apply, people, device, dayKey, GAP, DAY_MAX, KEEP_DAYS });
