// Copies of the whole database (the kv table), made by the site itself about once a day and kept in a private Supabase
// Storage bucket next to it. How to get one back: docs/backups.md (scripts/restore-backup.js).
//   files: 2026-12-23-174501.1.gz (.2.gz … when large): gzip, one row of the table per line {key, value, expires_at};
//   2026-12-23-174501.done.json comes last. A copy without it was cut short: it is not listed, and goes at the next tidy-up.
// The files hold everyone's email address and sign-in data. Only the server's own key and a link an admin asks for (one
// minute) can open them. Never put them in this repository, which is public.
const zlib = require('zlib');
const { once } = require('events');
const BUCKET = 'backups', DAY = 86400e3, PART = 20e6, PAGE = 200;
const DAILY_MAX = 12e6;                                    // a copy larger than this is made once a week, not daily: hosts cap the data sent each month
const FILE = /^((\d{4}-\d\d-\d\d)-\d{6})\.(\d+\.gz|done\.json)$/;    // 1: the copy's id, 2: its day
const SERVERLESS = !!(process.env.VERCEL || process.env.SERVERLESS || process.env.NETLIFY);   // stopped after each answer: no time for a copy

// which copies to keep (ids, any order): the newest of each day for the 7 days up to the newest copy, the newest of each of
// the 4 weeks before that, and always the newest 3
function keep(ids) {
  const all = [...new Set(ids)].sort().reverse(), out = new Set(all.slice(0, 3)), seen = new Set(), at = (id) => Date.parse(id.slice(0, 10)) / DAY;
  for (const id of all) { const age = at(all[0]) - at(id), slot = age < 7 ? 'd' + age : age < 35 ? 'w' + Math.floor(age / 7) : ''; if (slot && !seen.has(slot)) { seen.add(slot); out.add(id); } }
  return out;
}

module.exports = ({ store, fail, needAdmin, sent = () => {} }) => {
  const BASE = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), KEY = process.env.SUPABASE_SERVICE_KEY || '';
  let failedAt = null;                                     // the last failure, for the panel if even that could not be stored
  let busy = null;                                         // { rows } while one is being made
  const call = async (path, o = {}) => {
    const r = await fetch(BASE + path, { signal: AbortSignal.timeout(60e3), ...o, headers: { apikey: KEY, ...(KEY.startsWith('eyJ') ? { Authorization: 'Bearer ' + KEY } : {}), 'Content-Type': 'application/json', ...o.headers } });
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
    if (!r.ok) throw Object.assign(new Error(`${r.status} ${(j && (j.message || j.error)) || text.slice(0, 120)}`), { status: r.status });
    return j;
  };
  const json = (method, body) => ({ method, body: JSON.stringify(body) });
  // every file in the bucket, and the finished copies among them
  async function files() {
    const out = [];
    for (;;) {
      const l = await call(`/storage/v1/object/list/${BUCKET}`, json('POST', { prefix: '', limit: 1000, offset: out.length, sortBy: { column: 'name', order: 'desc' } })); out.push(...l);
      if (l.length < 1000) break;
    }
    const list = out.map((f) => ({ name: f.name, m: FILE.exec(f.name), size: (f.metadata && f.metadata.size) || 0 })).filter((f) => f.m).map((f) => ({ name: f.name, id: f.m[1], day: f.m[2], size: f.size })), done = new Set(list.filter((f) => /done/.test(f.name)).map((f) => f.id));
    return { list, done };
  }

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
    const now = Date.now(), id = new Date(now).toISOString().slice(0, 19).replace('T', '-').replace(/:/g, ''); let part = 0, size = 0, count = 0, gz = null, chunks = [], held = 0;
    try { await call('/storage/v1/bucket', json('POST', { id: BUCKET, name: BUCKET, public: false })); } catch (e) { if (!/exist|duplicate/i.test(e.message)) throw e; }
    const info = await call('/storage/v1/bucket/' + BUCKET); if (!info || info.public !== false) throw new Error('the "backups" bucket is not private, so nothing was saved');
    const open = () => { gz = zlib.createGzip(); chunks = []; held = 0; gz.on('data', (c) => { chunks.push(c); held += c.length; }); };
    const close = async () => {
      gz.end(); await once(gz, 'end'); const body = Buffer.concat(chunks); chunks = []; size += body.length;
      await call(`/storage/v1/object/${BUCKET}/${id}.${++part}.gz`, { method: 'POST', body, headers: { 'Content-Type': 'application/gzip' } }); sent(body.length); gz = null;
    };
    for await (const page of rows()) {
      if (!gz) open();
      const live = page.filter((r) => !r.expires_at || Date.parse(r.expires_at) > now); count += live.length; busy.rows = count;
      if (live.length && !gz.write(live.map((r) => JSON.stringify(r) + '\n').join(''))) await once(gz, 'drain');
      if (held > PART) await close();
    }
    if (gz) await close();
    if (!count) throw new Error('the database looked empty, so nothing was saved');
    await call(`/storage/v1/object/${BUCKET}/${id}.done.json`, json('POST', { parts: part, rows: count, size }));
    return { id, parts: part, rows: count, size };
  }
  // old copies go only after a good new one; if the new one is much smaller than the last, something may be wrong: keep them all
  async function tidy(b, before) {
    const { list, done } = await files(), shrunk = !!before && b.rows < before.rows * 0.7, stay = keep([...done]);
    const gone = done.has(b.id) ? list.filter((f) => !done.has(f.id) || (!shrunk && !stay.has(f.id))).map((f) => f.name) : [];
    if (gone.length) await call(`/storage/v1/object/${BUCKET}`, json('DELETE', { prefixes: gone }));
    return shrunk;
  }
  function run() {
    if (busy) return busy.done;
    busy = { rows: 0 };
    return (busy.done = (async () => {
      let was = null, next;
      try { was = (await store.get('backup')) || {}; const b = await make(); next = { last: { ...b, at: Date.now() }, tried: Date.now(), err: '', shrunk: false }; try { next.shrunk = await tidy(b, was.last); } catch (e) { console.error('backup tidy-up failed:', e.message); } }
      catch (e) { console.error('backup failed:', e.message); next = { ...was, tried: Date.now(), err: String(e.message).slice(0, 200) }; }
      failedAt = next.err ? next : null; if (was) await store.set('backup', next).catch(() => {}); return next;   // status unreadable: don't write over what it says
    })().finally(() => { busy = null; }));
  }
  const due = (s, now = Date.now()) => !s || (now - (s.tried || 0) > 3 * 3600e3 && (!s.last || now - s.last.at > (s.last.size > DAILY_MAX ? 6.9 : 0.95) * DAY));
  const tick = async () => { if (!store.persistent || SERVERLESS || busy || process.env.BACKUPS === 'off') return false; if (!due(await store.get('backup'))) return false; await run(); return true; };

  const routes = {
    async admin_backup(req, body) {
      await needAdmin(req);
      if (!store.persistent) return { off: true };
      if (SERVERLESS) return { off: 'host' };
      if (body.link) {
        if (!/\.gz$/.test(body.link) || !FILE.test(body.link)) fail(400, 'No such copy.');
        const r = await call(`/storage/v1/object/sign/${BUCKET}/${body.link}`, json('POST', { expiresIn: 60 })).catch(() => fail(502, 'Could not get that copy. Try again.'));
        return { url: `${BASE}/storage/v1${r.signedURL}&download=chess-${body.link}` };
      }
      if (body.now) run();
      const s = (await store.get('backup').catch(() => null)) || {}; if (failedAt && !s.err && (s.tried || 0) < failedAt.tried) s.err = failedAt.err; let list = [];
      if (!busy) list = await files().then((f) => f.list.filter((x) => f.done.has(x.id) && /\.gz$/.test(x.name)), () => []);
      return { busy: busy ? busy.rows : null, last: s.last || null, err: s.err || '', shrunk: !!s.shrunk, weekly: !!s.last && s.last.size > DAILY_MAX, list };
    },
  };
  return { routes, tick, run, due };
};
module.exports.keep = keep;
