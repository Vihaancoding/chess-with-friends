// Runs the test scripts (scripts/test-*.js), several at once. Used by .github/workflows/tests.yml; also by hand:
//   node scripts/run-tests.js              everything
//   node scripts/run-tests.js puzzles seo  only the tests with these words in their name
//   SHARD=2/6 JOBS=3                       this machine's part of the tests, and how many at once
// Many tests time real clocks, so a busy machine can fail one that is fine. A test that fails is run once more by itself at
// the end; if it passes then it counts as passed, and is listed as such so that it does not go unnoticed.
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
// these record real videos: too slow to run whole, and their sections expect a fresh start, so each section runs by itself
const SECTIONS = {
  'test-autopost': ['ONLY', 'reply,cliff,tip,vs,crowd,rate,mix,pause,crown,auto,now,tick,swipe,yt'],
  'test-clip-formats': ['FMT', 'ai,ui,parts,pack,full,cold,puzzle,chat,shutup,watch,pause,rate,rival,clone,crown,cliff,tip,vs:1,vs:2,vs:3,levels,feat,elo,send,blink,ask,pause:mate,pause:again,pause:plays'],
};
const LIMIT = 8, JOBS = +process.env.JOBS || 3, words = process.argv.slice(2);
const [part, parts] = (process.env.SHARD || '1/1').split('/').map(Number);
if (!(part >= 1 && part <= parts)) { console.error('SHARD must look like 2/6'); process.exit(2); }

const all = fs.readdirSync(__dirname).filter((f) => /^test-.*\.js$/.test(f)).map((f) => f.slice(0, -3)).sort();
const units = [...Object.keys(SECTIONS).flatMap((t) => SECTIONS[t][1].split(',').map((s) => `${t} ${s}`)), ...all.filter((t) => !SECTIONS[t])];
const mine = units.filter((t) => !words.length || words.some((w) => t.includes(w))).filter((t, i) => i % parts === part - 1);
if (!mine.length) { console.error('No test to run.'); process.exit(2); }

function run(t) {
  return new Promise((done) => {
    const t0 = Date.now(), [file, section] = t.split(' '), env = { ...process.env, ...(section ? { [SECTIONS[file][0]]: section, TEST_PORT: String(6100 + units.indexOf(t)) } : {}), ...(/cycle/.test(file) ? { CYCLES: '1' } : {}) };   // competitive cycles are off unless asked for
    const c = spawn(process.execPath, [path.join(__dirname, file + '.js')], { env, detached: true });
    let out = '', late = false;
    c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    const kill = () => { try { process.kill(-c.pid, 'SIGKILL'); } catch {} };   // with the browsers it started
    const timer = setTimeout(() => { late = true; kill(); }, LIMIT * 60e3);
    c.on('exit', (code) => { clearTimeout(timer); kill(); setTimeout(() => done({ t, ok: code === 0 && !late, out: out + (late ? `\nStopped: still running after ${LIMIT} minutes.` : ''), s: Math.round((Date.now() - t0) / 1000) }), 100); });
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
