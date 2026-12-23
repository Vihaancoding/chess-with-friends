// Runs the test scripts (scripts/test-*.js), several at once. Used by .github/workflows/tests.yml; also by hand:
//   node scripts/run-tests.js              everything
//   node scripts/run-tests.js puzzles seo  only the tests with these words in their name
//   SHARD=2/6 JOBS=3                       this machine's part of the tests, and how many at once
// Many tests time real clocks, so a busy machine can fail one that is fine. A test that fails is run once more by itself at
// the end; if it passes then it counts as passed, and is listed as such so that it does not go unnoticed.
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const SLOW = { 'test-autopost': 25, 'test-clip-formats': 25 };              // minutes; these record real videos. Each gets a part to itself
const LIMIT = 5, JOBS = +process.env.JOBS || 3, words = process.argv.slice(2);
const [part, parts] = (process.env.SHARD || '1/1').split('/').map(Number);
if (!(part >= 1 && part <= parts)) { console.error('SHARD must look like 2/6'); process.exit(2); }

const all = fs.readdirSync(__dirname).filter((f) => /^test-.*\.js$/.test(f)).map((f) => f.slice(0, -3)).sort();
const slow = all.filter((t) => SLOW[t]), rest = all.filter((t) => !SLOW[t]);
let mine;
if (words.length) mine = all.filter((t) => words.some((w) => t.includes(w)));
else if (parts <= slow.length) mine = [...slow, ...rest].filter((t, i) => i % parts === part - 1);
else mine = part <= slow.length ? [slow[part - 1]] : rest.filter((t, i) => i % (parts - slow.length) === part - 1 - slow.length);
if (!mine.length) { console.error('No test to run.'); process.exit(2); }

function run(t) {
  return new Promise((done) => {
    const t0 = Date.now(), env = { ...process.env, ...(/cycle/.test(t) ? { CYCLES: '1' } : {}) };   // competitive cycles are off unless asked for
    const c = spawn(process.execPath, [path.join(__dirname, t + '.js')], { env, detached: true });
    let out = '', late = false;
    c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    const kill = () => { try { process.kill(-c.pid, 'SIGKILL'); } catch {} };   // with the browsers it started
    const timer = setTimeout(() => { late = true; kill(); }, (SLOW[t] || LIMIT) * 60e3);
    c.on('exit', (code) => { clearTimeout(timer); kill(); setTimeout(() => done({ t, ok: code === 0 && !late, out: out + (late ? `\nStopped: still running after ${SLOW[t] || LIMIT} minutes.` : ''), s: Math.round((Date.now() - t0) / 1000) }), 100); });
  });
}
const say = (r, more = '') => console.log(`${r.ok ? '✓' : '✗'} ${r.t} (${r.s} s)${more}`);
const show = (r) => console.log(`${process.env.CI ? '::group::' : '--- '}what ${r.t} said\n${r.out.trim().split('\n').slice(-60).join('\n')}${process.env.CI ? '\n::endgroup::' : '\n'}`);
(async () => {
  const queue = [...mine], bad = [], again = [], failed = [];
  await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, async () => { while (queue.length) { const r = await run(queue.shift()); say(r); if (!r.ok) { show(r); bad.push(r.t); } } }));
  for (const t of bad.sort()) { const r = await run(t); say(r, ' second try, alone'); if (r.ok) again.push(t); else { show(r); failed.push(t); } }
  const lines = [`${mine.length - failed.length} of ${mine.length} tests passed.`, again.length ? `Passed only on the second try: ${again.join(', ')}` : '', failed.length ? `Failed: ${failed.join(', ')}` : ''].filter(Boolean);
  console.log('\n' + lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n\n') + '\n');
  if (process.env.CI) { again.forEach((t) => console.log(`::warning title=Unsteady test::${t} failed, then passed on the second try`)); failed.forEach((t) => console.log(`::error title=Failed test::${t}`)); }
  process.exit(failed.length ? 1 : 0);
})();
