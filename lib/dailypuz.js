// The daily puzzle and its day streak. Pure: the server keeps the streak in the player's puzzle document ("pz:<name>".daily) and a small
// board of everyone's streaks ("pzday"). One puzzle a day, the same for everyone, easy on Monday and hardest on Sunday. Finishing it keeps
// the streak, mistakes and hints or not: the streak is about coming back, the puzzle rating is about playing well.
//   daily: { cur, best, last the last day finished, n days finished, saves streak savers held, tried the last day it was rated, log [[day, 1 done | 0 saved]] }
// A streak saver covers one missed day by itself. Everyone starts with one, every 7th day in a row earns another, at most two are held.
// Days are the player's own calendar days ("2026-12-22"), in the time zone the browser sends.
const DAY = 86400e3, MAX_SAVES = 2, EARN = 7, MILES = [3, 7, 14, 30, 50, 100, 200, 365, 500, 1000];
const RATE = [1400, 800, 900, 1000, 1100, 1200, 1300];                        // Sunday first
const fresh = () => ({ cur: 0, best: 0, last: '', n: 0, saves: 1, tried: '', log: [] });
const gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY), plus = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
function dayIn(tz, now = Date.now()) {
  const f = (z) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: z, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`; };
  try { return f(String(tz || 'UTC').slice(0, 60)); } catch { return f('UTC'); }
}
// the streak as it stands on `day`: a missed day that a saver will cover is not lost yet
function live(d, day) {
  if (!d || !d.last || !d.cur) return { cur: 0, done: false, missed: 0 };
  const missed = Math.max(0, gap(d.last, day) - 1);
  return { cur: missed <= (d.saves || 0) ? d.cur : 0, done: gap(d.last, day) <= 0, missed };
}
// `day` is finished: changes d, and says what happened. null when that day (or a later one) was already done
function finish(d, day) {
  if (d.last && gap(d.last, day) <= 0) return null;
  const { cur, missed } = live(d, day), used = cur ? missed : 0, lost = !cur && d.cur > 1 ? d.cur : 0;
  for (let i = 1; i <= used; i++) d.log.push([plus(d.last, i), 0]);
  d.saves = (d.saves || 0) - used; d.cur = cur + 1; d.last = day; d.n++; d.log = [...d.log, [day, 1]].slice(-40);
  const earned = d.cur % EARN === 0 && d.saves < MAX_SAVES; if (earned) d.saves++;
  const record = d.cur > d.best && d.best > 1; d.best = Math.max(d.best, d.cur);
  return { cur: d.cur, used, earned, lost, record, mile: MILES.includes(d.cur) ? d.cur : 0 };
}
// the last seven days, oldest first, for the dots
const week = (d, day) => { const m = new Map((d && d.log) || []); return Array.from({ length: 7 }, (_, i) => plus(day, i - 6)).map((x) => ({ d: x, s: m.has(x) ? (m.get(x) ? 'done' : 'saved') : x === day ? 'today' : 'none' })); };
const next = (cur) => MILES.find((m) => m > cur) || null;
// the day's puzzle: the same row for the same day on every machine
const picked = new Map();
function puzzleOf(PZ, day) {
  if (picked.has(day)) return picked.get(day);
  let s = 2166136261; for (const c of 'daily ' + day) s = Math.imul(s ^ c.charCodeAt(0), 16777619) >>> 0;
  const rand = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const at = RATE[new Date(day).getUTCDay()], r = PZ.pick(PZ.normalizeFilter({ min: at - 75, max: at + 75, maxLen: 3 }).filter, { rand });
  picked.set(day, r); if (picked.size > 6) picked.delete(picked.keys().next().value);
  return r;
}
// everyone's streaks on `day`: who has done it, and the longest still alive. rows: { lowercase name: { n, cur, last, saves } }
function board(rows, day, skip = new Set()) {
  const all = Object.entries(rows || {}).filter(([k]) => !skip.has(k)).map(([, x]) => ({ name: x.n, ...live(x, day) })).filter((x) => x.cur > 0);
  return { today: all.filter((x) => x.done).length, top: all.filter((x) => x.cur > 1).sort((a, b) => b.cur - a.cur || a.name.localeCompare(b.name)).slice(0, 5).map((x) => ({ name: x.name, cur: x.cur, done: x.done })) };
}
module.exports = { fresh, live, finish, week, next, dayIn, puzzleOf, board, gap, MAX_SAVES, EARN, MILES };
