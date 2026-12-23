// Copies of the whole database (the kv table), made by the site itself about once a day and kept in a private Supabase
// Storage bucket next to it. How to get one back: docs/backups.md (scripts/restore-backup.js).
//   file: backups/2026-12-23.1.gz (.2.gz … when large): gzip, one row of the table per line {key, value, expires_at}
// The files hold everyone's email address and sign-in data. Only the server's own key and a link an admin asks for (one
// minute) can open them. Never put them in this repository, which is public.
const zlib = require('zlib');
const { once } = require('events');
const BUCKET = 'backups', DAY = 86400e3, PART = 20e6, PAGE = 200;
const DAILY_MAX = 12e6;                                    // a copy larger than this is made once a week, not daily: hosts cap the data sent each month
const nameOf = (day, i) => `${day}.${i}.gz`, dayOf = (n) => (/^(\d{4}-\d\d-\d\d)\.\d+\.gz$/.exec(n) || [])[1];

// which days to keep: the newest 7, then the newest of each of the 4 weeks before
function keep(days) {
  const d = [...new Set(days)].sort().reverse(), out = new Set(d.slice(0, 7)), weeks = new Set();
  for (const x of d.slice(7)) { const w = Math.floor((Date.parse(x) / DAY + 3) / 7); if (!weeks.has(w) && weeks.size < 4) { weeks.add(w); out.add(x); } }
  return out;
}

module.exports = ({ store, fail, needAdmin, sent = () => {} }) => {
  const BASE = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), KEY = process.env.SUPABASE_SERVICE_KEY || '';
  let busy = null;                                         // { rows } while one is being made
  const call = async (path, o = {}) => {
    const r = await fetch(BASE + path, { signal: AbortSignal.timeout(60e3), ...o, headers: { apikey: KEY, ...(KEY.startsWith('eyJ') ? { Authorization: 'Bearer ' + KEY } : {}), 'Content-Type': 'application/json', ...o.headers } });
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
    if (!r.ok) throw Object.assign(new Error(`${r.status} ${(j && (j.message || j.error)) || text.slice(0, 120)}`), { status: r.status });
    return j;
  };
  const json = (method, body) => ({ method, body: JSON.stringify(body) });
  const files = async () => (await call(`/storage/v1/object/list/${BUCKET}`, json('POST', { prefix: '', limit: 1000, sortBy: { column: 'name', order: 'desc' } }))).filter((f) => dayOf(f.name)).map((f) => ({ name: f.name, day: dayOf(f.name), size: (f.metadata && f.metadata.size) || 0 }));

  // every row, in key order; a page that fails is asked for again, smaller
  async function* rows() {
    let last = null, n = PAGE, bad = 0;
    for (;;) {
      let page;
      try { page = await call(`/rest/v1/kv?select=key,value,expires_at&order=key.asc&limit=${n}${last == null ? '' : '&key=gt.' + encodeURIComponent(last)}`); if (!Array.isArray(page)) throw new Error('the database sent no list'); }
      catch (e) { if (++bad > 5) throw e; n = Math.max(5, n >> 2); await new Promise((r) => setTimeout(r, 300 * bad)); continue; }
      bad = 0;
      if (!page.length) return;
      yield page; last = page[page.length - 1].key;
      await new Promise((r) => setTimeout(r, 20));         // games being played come first
    }
  }

  async function make() {
    const day = new Date().toISOString().slice(0, 10), now = Date.now(); let part = 0, size = 0, count = 0, gz = null, chunks = [], held = 0;
    try { await call('/storage/v1/bucket', json('POST', { id: BUCKET, name: BUCKET, public: false })); } catch (e) { if (!/exist|duplicate/i.test(e.message)) throw e; }
    const info = await call('/storage/v1/bucket/' + BUCKET); if (!info || info.public !== false) throw new Error('the "backups" bucket is not private, so nothing was saved');
    const open = () => { gz = zlib.createGzip(); chunks = []; held = 0; gz.on('data', (c) => { chunks.push(c); held += c.length; }); };
    const close = async () => {
      gz.end(); await once(gz, 'end'); const body = Buffer.concat(chunks); chunks = []; size += body.length;
      await call(`/storage/v1/object/${BUCKET}/${nameOf(day, ++part)}`, { method: 'POST', body, headers: { 'Content-Type': 'application/gzip', 'x-upsert': 'true' } }); sent(body.length); gz = null;
    };
    for await (const page of rows()) {
      if (!gz) open();
      const live = page.filter((r) => !r.expires_at || Date.parse(r.expires_at) > now); count += live.length; busy.rows = count;
      if (live.length && !gz.write(live.map((r) => JSON.stringify(r) + '\n').join(''))) await once(gz, 'drain');
      if (held > PART) await close();
    }
    if (gz) await close();
    if (!count) throw new Error('the database looked empty, so nothing was saved');
    return { day, parts: part, rows: count, size };
  }
  // old copies go only after a good new one; if the new one is much smaller than the last, something may be wrong: keep them all
  async function tidy(b, before) {
    const all = await files(), shrunk = !!before && b.rows < before.rows * 0.7, stay = keep(all.map((f) => f.day));
    const gone = all.filter((f) => (f.day === b.day && +f.name.split('.')[1] > b.parts) || (!shrunk && !stay.has(f.day))).map((f) => f.name);
    if (gone.length) await call(`/storage/v1/object/${BUCKET}`, json('DELETE', { prefixes: gone }));
    return shrunk;
  }
  function run() {
    if (busy) return busy.done;
    busy = { rows: 0 };
    return (busy.done = (async () => {
      const was = (await store.get('backup')) || {}; let next;
      try { const b = await make(); next = { last: { ...b, at: Date.now() }, tried: Date.now(), err: '', shrunk: false }; try { next.shrunk = await tidy(b, was.last); } catch (e) { console.error('backup tidy-up failed:', e.message); } }
      catch (e) { console.error('backup failed:', e.message); next = { ...was, tried: Date.now(), err: String(e.message).slice(0, 200) }; }
      await store.set('backup', next).catch(() => {}); return next;
    })().finally(() => { busy = null; }));
  }
  const due = (s, now = Date.now()) => !s || (now - (s.tried || 0) > 3 * 3600e3 && (!s.last || now - s.last.at > (s.last.size > DAILY_MAX ? 6.9 : 0.95) * DAY));
  const tick = async () => { if (!store.persistent || busy || process.env.BACKUPS === 'off') return false; if (!due(await store.get('backup'))) return false; await run(); return true; };

  const routes = {
    async admin_backup(req, body) {
      await needAdmin(req);
      if (!store.persistent) return { off: true };
      if (body.link) {
        if (!/^\d{4}-\d\d-\d\d\.\d+\.gz$/.test(body.link)) fail(400, 'No such copy.');
        const r = await call(`/storage/v1/object/sign/${BUCKET}/${body.link}`, json('POST', { expiresIn: 60 })).catch(() => fail(502, 'Could not get that copy. Try again.'));
        return { url: `${BASE}/storage/v1${r.signedURL}&download=chess-${body.link}` };
      }
      if (body.now) run();
      const s = (await store.get('backup')) || {}; let list = [];
      if (!busy) list = await files().catch(() => []);
      return { busy: busy ? busy.rows : null, last: s.last || null, err: s.err || '', shrunk: !!s.shrunk, weekly: !!s.last && s.last.size > DAILY_MAX, list };
    },
  };
  return { routes, tick, run, due };
};
module.exports.keep = keep;
