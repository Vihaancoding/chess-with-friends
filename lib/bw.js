// Monthly data meter, for a host whose free plan stops the site once a month's data passes a cap (Render free).
// server.js counts every byte this server sends (sockets' bytesWritten: bodies, headers and live streams alike) and
// adds it here, and so do the server's own requests that weigh something (every one to the database, the daily backup,
// uploaded reels), as hosts count those too. The total goes into the store ("bwmeter:YYYY-MM", compare-and-swap, so
// several instances add up): once a minute, or every 10 minutes while hardly anything is sent, as saving it is itself
// a request. As the month's total nears BW_LIMIT_GB, pages are told to check in less often (level), and admins see a
// warning. Static files served from the CDN (lib/cdn.js) never pass through here, so they don't count.
// Without server.js (Netlify Functions) the meter is off and nothing changes.
const LIMIT = (+process.env.BW_LIMIT_GB > 0 ? +process.env.BW_LIMIT_GB : 5) * 1e9;
const WARN = 0.6, SLOW = 0.75, SLOWER = 0.9;              // warn admins; pages poll 2x less; pages poll 4x less
const month = (t = Date.now()) => new Date(t).toISOString().slice(0, 7);
const key = (m) => 'bwmeter:' + m;
let pending = 0, known = { m: month(), used: 0 }, on = false, store = null;

function add(n) { if (n > 0) pending += n; }
async function flush() {
  if (!store) return;
  const m = month(), part = pending; pending = 0;
  try {
    for (let i = 0; i < 8; i++) {
      const cur = await store.get(key(m)), v = (cur && cur.v) || 0, used = ((cur && cur.used) || 0) + part;
      const next = { v: v + 1, used, at: Date.now() };
      if (cur ? await store.cas(key(m), next, v, 40 * 86400) : await store.create(key(m), next, 40 * 86400)) { known = { m, used }; return; }
    }
  } catch (e) { console.error('data meter:', e && e.message); }
  pending += part;                                         // not saved: kept for the next try
}
function start(s, everyMs = 60e3) { store = s; on = true; flush(); let skipped = 0; return setInterval(() => { if (pending < 50e3 && ++skipped < 10) return; skipped = 0; flush(); }, everyMs).unref(); }
const frac = () => (on && known.m === month() ? (known.used + pending) / LIMIT : 0);
// how much less often pages should check in: 1 normally, 2 past 75 % of the month's cap, 4 past 90 %
const level = () => { const f = frac(); return f >= SLOWER ? 4 : f >= SLOW ? 2 : 1; };
const view = () => ({ on, month: known.m, used: Math.round(known.used + pending), limit: LIMIT, level: level(), warn: frac() >= WARN });
module.exports = { add, flush, start, level, view, frac, LIMIT, WARN, SLOW, SLOWER, _set: (used) => { known = { m: month(), used }; pending = 0; } };
