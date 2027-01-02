// The posting timer's job. Its GitHub workflow was removed on 2 Jan 2027, so only scripts/test-autopost.js runs this now. `check` asks the site what is due and writes it to JOB_FILE; `make` opens the site in
// Chrome, makes that reel (public/autopost.js), turns it into the H.264 + AAC file Instagram takes, and hands it to the site, which posts it.
// This runs in public logs: print no names, captions or keys. Env: SITE, AUTOPOST_KEY, TEST (a kind: make it, don't post), OUT (keep the video there).
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const SITE = String(process.env.SITE || '').replace(/\/$/, ''), KEY = process.env.AUTOPOST_KEY || '', FILE = process.env.JOB_FILE || path.join(os.tmpdir(), 'autopost-job.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(route, body, tries = 1) {
  for (let i = 1; ; i++) {
    let r, j = null; try { r = await fetch(`${SITE}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-reel-key': KEY }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(90e3) }); j = await r.json(); } catch { /* asleep or restarting */ }
    if (j && r.ok) return j;
    if (i >= tries || (r && r.status < 500)) throw new Error(`${route}: ${(j && j.error) || (r ? r.status : 'the site did not answer')}`);
    await sleep(15e3);
  }
}
async function check() {
  if (!KEY) { console.log('AUTOPOST_KEY is not set: nothing to do.'); return; }
  const { job } = await api('auto_next', process.env.TEST ? { test: process.env.TEST } : {}, 6);
  console.log(job ? `Due: ${job.kind}${job.part ? ` part ${job.part}` : ''}${job.test ? ' (test, not posted)' : ''}` : 'Nothing is due.');
  if (!job) return;
  fs.writeFileSync(FILE, JSON.stringify(job)); if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'due=yes\n');
}
async function make() {
  const job = JSON.parse(fs.readFileSync(FILE, 'utf8')), t0 = Date.now(); let br;
  try {
    let pw; try { pw = require('playwright-core'); } catch { pw = require('playwright'); }
    br = await pw.chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
    const p = await br.newPage({ viewport: { width: 1280, height: 900 } });
    await p.route((u) => u.origin === new URL(SITE).origin && u.pathname === '/api', (x) => x.continue({ headers: { ...x.request().headers(), 'x-reel-key': KEY } }));   // the key goes to the site only
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded', timeout: 120e3 }); await p.waitForFunction(() => typeof clipOne === 'function' && self.Chess);
    const o = await Promise.race([p.evaluate(async (job) => {
      try { await loadScript('/autopost.js'); await Promise.race([document.fonts.load('800 40px "Noto Sans"').catch(() => {}), new Promise((ok) => setTimeout(ok, 10000))]); const o = await Auto.make(job); const b64 = (f) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(f); }); return { cap: o.cap, next: o.next || null, ...(o.pics ? { pics: await Promise.all([...o.pics, ...o.low].map(b64)), n: o.pics.length } : { b64: await b64(o.blob) }) }; } catch (e) { return { err: e.message || String(e) }; }
    }, job), sleep(15 * 60e3).then(() => ({ err: 'Making the video took too long.' }))]);
    if (o.err) throw new Error(o.err);
    let file;
    if (o.pics) {                                                             // a swipe post: the pictures go as they are
      file = { pics: o.pics, low: true }; console.log(`Made ${o.n} pictures in ${Math.round((Date.now() - t0) / 1000)} s.`);
      if (process.env.OUT) o.pics.forEach((p, i) => fs.writeFileSync(path.join(process.env.OUT, `${job.kind}-${i + 1}.jpg`), Buffer.from(p, 'base64')));
    } else {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-')), a = path.join(dir, 'in'), b = path.join(dir, 'reel.mp4'); fs.writeFileSync(a, Buffer.from(o.b64, 'base64'));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', a, '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-maxrate', '5M', '-bufsize', '10M', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', b], { stdio: ['ignore', 'ignore', 'inherit'] });
    const video = fs.readFileSync(b); console.log(`Made a ${(video.length / 1048576).toFixed(1)} MB video in ${Math.round((Date.now() - t0) / 1000)} s.`);
    if (process.env.OUT) fs.copyFileSync(b, path.join(process.env.OUT, `${job.kind}${job.part || ''}.mp4`)); file = { video: video.toString('base64') };
    }
    if (job.test) { console.log('Test only: not posted.'); return; }
    const { id } = await api('auto_publish', { kind: job.kind, part: job.part || 0, caption: o.cap, next: o.next, ...file });
    job.sent = true;
    for (let i = 0; i < 100; i++) { await sleep(+process.env.POLL_MS || 5000); const s = await api('auto_state', { id }, 3); if (s.state === 'done') { console.log('Posted.'); return; } if (s.state === 'failed') throw new Error(s.error); }
    throw new Error('Posting took too long. Check Instagram.');
  } catch (e) {
    if (!job.sent && !job.test) await api('auto_fail', { kind: job.kind, part: job.part || 0, why: e.message }).catch(() => {});   // once it is sent, the site writes the result down itself
    console.log('Failed:', e.message); process.exitCode = 1;
  } finally { if (br) await br.close(); }
}
(process.argv[2] === 'make' ? make() : check()).catch((e) => { console.log('Failed:', e.message); process.exitCode = 1; }).finally(() => process.exit());   // the time limit's timer would keep it running
