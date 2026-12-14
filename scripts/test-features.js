// Admin "Features": switching features off site-wide (FEATS in lib/app.js). The list rides on "me", the Damage Report
// stops answering, and the lobby hides the panels and skips their calls. Run: node scripts/test-features.js (needs Playwright)
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; delete process.env.VERCEL;
process.env.ADMIN_KEY = 'k'; process.env.NO_CYCLE_SWEEP = '1'; process.env.NO_BW_METER = '1';
process.env.PORT = String(4700 + Math.floor(Math.random() * 90));
const P = process.env.PORT, log = console.log; console.log = () => {}; require('../server.js'); console.log = log;
const store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const api = async (r, b, w) => { const x = await fetch(`http://localhost:${P}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(w ? { 'x-name': w.name, 'x-token': w.token } : {}) }, body: JSON.stringify(b || {}) }); return { status: x.status, ...(await x.json().catch(() => ({}))) }; };
(async () => {
  await new Promise((r) => setTimeout(r, 300));
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob');
  const u = await store.get('user:ann'); await store.set('user:ann', { ...u, admin: true });
  ok('players cannot switch features', (await api('admin_features', { id: 'dmg', off: true }, B)).status === 403, null);
  let r = await api('admin_features', {}, A);
  ok('the admin sees every feature, all on', r.feats && r.feats.length >= 6 && r.feats.every((f) => !f.off), r);
  ok('me carries no list while all are on', !('off' in (await api('me', {}, B))), null);
  r = await api('admin_features', { id: 'dmg', off: true }, A);
  ok('switching one off', r.feats.find((f) => f.id === 'dmg').off, r);
  ok('an unknown feature is refused', (await api('admin_features', { id: 'nope', off: true }, A)).status === 400, null);
  await api('admin_features', { id: 'stats', off: true }, A);
  const me = await api('me', {}, B);
  ok('me tells everyone what is off', JSON.stringify(me.off) === '["dmg","stats"]', me.off);
  ok('the Damage Report answers "off"', (await api('damage_feed', {}, B)).off === true, null);

  const { chromium } = require('playwright');
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
  await p.route(/fonts\.g|jsdelivr/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, B);
  const calls = []; p.on('request', (q) => { const m = /r=(\w+)/.exec(q.url()); if (m) calls.push(m[1]); });
  await p.goto(`http://localhost:${P}/`); await p.waitForSelector('#onlinelist'); await p.waitForTimeout(2500);
  const vis = (s) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && !e.classList.contains('hidden'); }, s);
  ok('the Damage Report panel is gone', !(await vis('#dmgcard')), null);
  ok('server stats are gone', !(await vis('#srvstats')), null);
  ok('the Damage Report is not asked for', !calls.includes('damage_feed'), calls);
  calls.length = 0; await p.reload(); await p.waitForSelector('#onlinelist'); await p.waitForTimeout(2500);
  ok('once the page knows (next visit), server stats are not asked for either', !calls.includes('site_stats') && !calls.includes('damage_feed'), calls);
  ok('the rest still loads (streaks)', calls.includes('streak_board'), calls);
  await api('admin_features', { id: 'stats', off: false }, A);
  await p.evaluate(() => { localStorage.removeItem('chess:me'); }); calls.length = 0;
  await new Promise((r) => setTimeout(r, 20500));   // the server keeps the list for 20 s
  await p.reload(); await p.waitForSelector('#onlinelist'); await p.waitForTimeout(2500);
  ok('switched back on: server stats return', (await vis('#srvstats')) && calls.includes('site_stats'), calls);
  ok('the Damage Report stays off', !(await vis('#dmgcard')), null);
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
