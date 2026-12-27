// Puts rows from a backup (lib/backup.js) back into the database. How to use it: docs/backups.md
//   node scripts/restore-backup.js FILE.gz [MORE.gz …]              only shows what is in it and what is different now
//   node scripts/restore-backup.js FILE.gz --key user:ann --write   puts one row back
//   node scripts/restore-backup.js FILE.gz --prefix user: --write   puts back every row that starts so
//   node scripts/restore-backup.js FILE.gz --write                  puts everything back
// Needs SUPABASE_URL and SUPABASE_SERVICE_KEY. Rows made after the backup are left alone; nothing is ever deleted.
const fs = require('fs'), zlib = require('zlib'), readline = require('readline');
const args = process.argv.slice(2), opt = (n) => { const i = args.indexOf(n); if (i < 0) return null; const v = args.splice(i, 2)[1]; if (!v || v.startsWith('--')) { console.error(`${n} needs a value.`); process.exit(2); } return v; };
const key = opt('--key'), prefix = opt('--prefix'), wi = args.indexOf('--write'), write = wi >= 0; if (write) args.splice(wi, 1);
const BASE = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), KEY = process.env.SUPABASE_SERVICE_KEY || '';
if (!args.length || args.some((a) => a.startsWith('--')) || !BASE || !KEY) { console.error('Usage: SUPABASE_URL=… SUPABASE_SERVICE_KEY=… node scripts/restore-backup.js FILE.gz [--key K | --prefix P] [--write]'); process.exit(2); }
const rest = async (path, o = {}) => {
  const r = await fetch(`${BASE}/rest/v1/kv${path}`, { ...o, headers: { apikey: KEY, ...(KEY.startsWith('eyJ') ? { Authorization: 'Bearer ' + KEY } : {}), 'Content-Type': 'application/json', ...o.headers } });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.status === 204 || o.method === 'POST' ? null : r.json();
};
const dead = (r) => !!r.expires_at && new Date(r.expires_at) < new Date(), exp = (r) => (r.expires_at ? Date.parse(r.expires_at) : 0);
const same = (a, b) => JSON.stringify(sort(a)) === JSON.stringify(sort(b));
const sort = (v) => (Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v);
(async () => {
  const n = { rows: 0, missing: 0, changed: 0, same: 0 }; let batch = [], bytes = 0;
  const flush = async () => {
    if (!batch.length) return;
    const list = batch.map((r) => '"' + r.key.replace(/["\\]/g, '\\$&') + '"').join(',');
    const now = new Map((await rest(`?select=key,value,expires_at&key=in.(${encodeURIComponent(list)})`)).filter((r) => !dead(r)).map((r) => [r.key, r]));   // an expired row counts as missing, as on the site
    const put = batch.filter((r) => { if (!now.has(r.key)) { n.missing++; return true; } if (same(now.get(r.key).value, r.value) && exp(now.get(r.key)) === exp(r)) { n.same++; return false; } n.changed++; return true; });
    if (write && put.length) await rest('', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(put) });
    batch = []; bytes = 0;
  };
  for (const f of args) for await (const line of readline.createInterface({ input: fs.createReadStream(f).pipe(zlib.createGunzip()), crlfDelay: Infinity })) {
    if (!line) continue;
    const r = JSON.parse(line); if ((key && r.key !== key) || (prefix && !r.key.startsWith(prefix)) || dead(r)) continue;
    n.rows++; batch.push(r); bytes += line.length + r.key.length; if (batch.length >= 50 || bytes > 2e6) await flush();
  }
  await flush();
  console.log(`${n.rows} rows in the backup${key || prefix ? ' match' : ''}: ${n.same} are the same now, ${n.changed} are different, ${n.missing} are missing.`);
  console.log(write ? `Put back ${n.changed + n.missing}.` : 'Nothing was changed. Add --write to put them back.');
})().catch((e) => { console.error(e.message); process.exit(1); });
