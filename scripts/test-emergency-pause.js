// Emergency pause: once per game each, no agreement, 10 minutes at most, only the player who took it ends it; the opponent reviews it and reports go to the admins.
// Run: node scripts/test-emergency-pause.js (~20 s, needs Playwright)
process.env.PORT = String(4860 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { ...(await r.json()), http: r.status }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;

(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), ADM = await su('root');
  await api('admin_claim', { key: 'k' }, ADM);
  const g = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, A); await api('join', { code: g.code }, B);
  const c = g.code, mv = (who, u) => api('move', { code: c, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, who);
  await mv(A, 'e2e4'); await mv(B, 'e7e5');
  const room = (who) => api('room', { code: c }, who);

  ok('the opponent needn\'t agree: ann pauses at once', (await api('pause_emergency', { code: c }, A)).ok, null);
  let s = await room(B);
  ok('the game is paused, as an emergency pause by ann', s.paused && s.pauseKind === 'emerg' && s.pauseBy === 'w', [s.paused, s.pauseKind, s.pauseBy]);
  const k1 = s.clock.w; await sleep(1200); s = await room(B);
  ok('the clocks are stopped', Math.abs(s.clock.w - k1) < 50, [k1, s.clock.w]);
  ok('bob can\'t end it', !(await api('unpause', { code: c }, B)).ok || (await room(B)).paused, null);
  ok('nor can moves be made', !(await mv(A, 'g1f3')).ok, null);
  ok('ann ends it', (await api('unpause', { code: c }, A)).ok && !(await room(A)).paused, null);
  ok('ann can\'t take another in this game', !(await api('pause_emergency', { code: c }, A)).ok, null);
  s = await room(B);
  ok('bob is asked whether it was a real need', s.emergAsk && s.emergAsk.name === 'ann' && s.emergAsk.dur >= 1000 && s.emergAsk.turn === 'w', s.emergAsk);
  ok('ann is not', !(await room(A)).emergAsk, null);

  ok('only admins see the reports', !(await api('admin_pause_reports', {}, A)).ok, null);
  ok('bob reports it', (await api('pause_review', { code: c, report: true, note: 'thought for ages' }, B)).ok, null);
  ok('and can\'t review it twice', !(await api('pause_review', { code: c, report: true }, B)).ok, null);
  let rep = (await api('admin_pause_reports', {}, ADM)).reports || [];
  ok('the admins get the report', rep.length === 1 && rep[0].by === 'ann' && rep[0].from === 'bob' && rep[0].own && rep[0].note === 'thought for ages', rep);

  // bob has his own one; ann says it was a real need: no report
  await mv(A, 'g1f3');
  ok('bob has his own emergency pause', (await api('pause_emergency', { code: c }, B)).ok, null);
  { // the game screen while bob is away
    const { chromium } = require('playwright'); const br = await chromium.launch();
    const pa = await br.newPage({ viewport: { width: 1366, height: 860 } });
    await pa.addInitScript((u) => localStorage.setItem('chess:user', JSON.stringify(u)), A);
    await pa.goto(`http://localhost:${PORT}/?game=${c}`); await pa.waitForSelector('#pausedOv:not(.hidden)');
    ok('ann sees who is away and can\'t resume it', /bob took an emergency pause/.test(await pa.textContent('#pausedTxt')) && await pa.isHidden('#resumeBtn'), await pa.textContent('#pausedTxt'));
    ok('her own emergency pause button is gone (used)', await pa.isHidden('#emergBtn'), null);
    ok('the position is hidden completely: no board, move list, opening or material', await pa.isHidden('#board') && await pa.isHidden('#moves > *') && await pa.isHidden('#opening'), null);
    await sleep(1200); ok('and she sees how long he has been away', /^Away for 0:0\d$/.test(await pa.textContent('#pausedAway')), await pa.textContent('#pausedAway'));
    await api('unpause', { code: c }, B);
    await pa.waitForSelector('#emergRev:not(.hidden)', { timeout: 15000 });
    ok('after it, ann is asked about it', /bob took an emergency pause for \d+ s/.test(await pa.textContent('#emergRevTxt')), await pa.textContent('#emergRevTxt'));
    await pa.click('#emergRep');
    ok('reporting opens a note form in place', await pa.isVisible('#emergNote') && await pa.isHidden('#emergRevAsk'), null);
    await pa.click('#emergRepCancel');
    ok('which can be cancelled', await pa.isHidden('#emergRepForm') && await pa.isVisible('#emergOk'), null);
    await pa.click('#emergOk'); await pa.waitForSelector('#emergRev', { state: 'hidden' });
    ok('after the pause everything is back', await pa.isVisible('#board') && await pa.isVisible('#opening'), null);
    ok('the answer is confirmed', /Nothing was reported/.test(await pa.textContent('#emergDone')), await pa.textContent('#emergDone'));
    ok('"Real need" sends no report', ((await api('admin_pause_reports', {}, ADM)).reports || []).length === 1, null);
    const pd = await br.newPage({ viewport: { width: 1366, height: 860 } });
    await pd.addInitScript((u) => localStorage.setItem('chess:user', JSON.stringify(u)), ADM);
    await pd.goto(`http://localhost:${PORT}/`); await pd.waitForSelector('#lobby:not(.hidden)');
    await pd.click('#userMenuBtn'); await pd.click('#navAdmin'); await pd.click('#adt-fair'); await pd.waitForSelector('#adPrep [data-prclose]');
    ok('the admin page lists the report', /ann.*paused for.*on their own move.*Reported by bob/.test((await pd.textContent('#adPrep')).replace(/\s+/g, ' ')), await pd.textContent('#adPrep'));
    await pd.click('#adPrep [data-prclose]'); await pd.waitForSelector('#adPrep [data-prclose]', { state: 'detached' });
    ok('and closing it removes it', ((await api('admin_pause_reports', {}, ADM)).reports || []).length === 0, null);
    await br.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
