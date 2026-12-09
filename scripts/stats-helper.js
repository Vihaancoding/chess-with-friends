// Counts the move-stats queue faster: opens several headless browser tabs, logged in as one account, and each tab counts a
// different game with the site's own browser Stockfish (the same engine and depth as every player's browser, so the numbers
// are identical). It only does what a player's open tab does; it changes nothing else. Stops when the queue is empty.
//
//   SITE=http://localhost:3000 EMAIL=you@example.com PASSWORD=... TABS=4 node scripts/stats-helper.js
//
// Needs Playwright (npm i playwright && npx playwright install chromium). Use an account that played few of the games:
// nobody is handed their own games. TABS defaults to the number of CPU cores minus one (at most 8).
const os = require('os');
let chromium;
try { ({ chromium } = require('playwright')); } catch { console.error('Playwright is missing: run  npm i playwright && npx playwright install chromium'); process.exit(1); }
const SITE = (process.env.SITE || 'http://localhost:3000').replace(/\/+$/, '');
const TABS = Math.max(1, Math.min(8, +process.env.TABS || os.cpus().length - 1));
const { EMAIL, PASSWORD } = process.env;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => {
  const r = await fetch(`${SITE}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) });
  return { ...(await r.json().catch(() => ({}))), http: r.status };
};
const mmss = (ms) => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };

(async () => {
  if (!EMAIL || !PASSWORD) { console.error('Set EMAIL and PASSWORD for the account the tabs log in as.'); process.exit(1); }
  const me = await api('login', { email: EMAIL, password: PASSWORD });
  if (me.http !== 200 || !me.token) { console.error('Login failed:', me.error || me.http); process.exit(1); }
  const { http, ...user } = me;
  const b0 = await api('stats_board', {}, user);
  if (b0.http !== 200) { console.error('Could not read the queue:', b0.error || b0.http); process.exit(1); }
  console.log(`${SITE}: ${b0.pending} game${b0.pending === 1 ? '' : 's'} to count. Opening ${TABS} tab${TABS === 1 ? '' : 's'} as ${user.name}…`);
  if (!b0.pending) { console.log('Nothing to count.'); process.exit(0); }

  const br = await chromium.launch();
  for (let i = 0; i < TABS; i++) {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
    await ctx.addInitScript((u) => { localStorage.setItem('chess:user', JSON.stringify(u)); localStorage.setItem('chess:help', '0'); localStorage.setItem('chess:whatsnew', 'x'); }, user);
    p.on('pageerror', (e) => console.warn(`tab ${i + 1}:`, e.message));
    await p.goto(SITE + '/');
    await p.evaluate(() => setTimeout(() => typeof mcCount === 'function' && mcCount(), 500)).catch(() => {});
    await sleep(1500);                                                   // staggered, so the tabs don't all ask at once
  }
  // the tabs stop asking when the queue is empty for them; nudge them now and then (a game can be freed by someone else)
  const t0 = Date.now(), start = b0.pending; let idle = 0, last = b0.pending;
  while (true) {
    await sleep(15000);
    for (const ctx of br.contexts()) for (const p of ctx.pages()) await p.evaluate(() => typeof mcCount === 'function' && mcCount()).catch(() => {});
    const b = await api('stats_board', {}, user); if (b.http !== 200) continue;
    const done = start - b.pending, rate = done / ((Date.now() - t0) / 60000);
    console.log(`${b.pending} left · ${done} counted · ${rate.toFixed(1)} games/min${rate > 0 ? ` · about ${mmss((b.pending / rate) * 60000)} to go` : ''}`);
    if (!b.pending) { if (++idle >= 2) break; continue; }
    // nothing moved for a minute: what is left can't be counted by this account (a record's second look must come from
    // someone who didn't count the game the first time)
    if (b.pending === last) { if (++idle >= 4) { console.log(`${b.pending} left that this account can't count: second checks for possible Hall of Fame records (they need another account), or games ${user.name} played. Run again with another account, or leave them to players' browsers.`); break; } }
    else idle = 0;
    last = b.pending;
  }
  console.log(`Done in ${mmss(Date.now() - t0)}.`);
  await br.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
