// Clip maker (admin page, public/clips.js): a Damage Report game becomes a portrait video recorded in the browser,
// with a download link and a caption that carries the site's link. Frames are drawn to PNGs when SHOTS is set.
// Run: node scripts/test-clips-ui.js          (needs Playwright)
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
process.env.PORT = String(4130 + Math.floor(Math.random() * 9));
process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
process.env.DAMAGE_MOVE_MS = '2000'; process.env.DAMAGE_BUDGET_MS = '60000'; delete process.env.ANTHROPIC_API_KEY;
const PORT = process.env.PORT, SHOTS = process.env.SHOTS || '';
// a fake ElevenLabs: the commentator's lines come back as a short WAV (a tone), and are counted
process.env.ELEVENLABS_API_KEY = 'el-test'; process.env.CLIP_VOICE_ID = 'gant';
const tts = [], realFetch = global.fetch; let elOn = true;
const wav = () => { const n = 22050, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 8) * 12000), 44 + i * 2); return b; };
global.fetch = async (u, o) => { if (/api\.elevenlabs\.io/.test(String(u))) { if (!elOn) return { ok: false, status: 401, text: async () => 'no key' }; tts.push({ u: String(u), key: o.headers['xi-api-key'], text: JSON.parse(o.body).text }); const b = wav(); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; } return realFetch(u, o); };
const origLog = console.log; console.log = () => {};
require('../server.js');
console.log = origLog;
const app = require('../lib/app');
const fx = require('./fixtures/damage-games.json');
let failed = 0, passed = 0;
const ok = (name, cond, got) => { if (cond) { passed++; console.log('  ✓', name); } else { failed++; console.log('  ✗', name, '\n      got:', JSON.stringify(got)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const sq = (q) => 'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8;
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const P = {}; for (const n of ['ann', 'bob']) P[n] = await su(n);
  await api('admin_claim', { key: 'k' }, P.ann);
  const g = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, P.ann); await api('join', { code: g.code }, P.bob);
  for (const [i, u] of fx[0].ucis.entries()) await api('move', { code: g.code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, i % 2 ? P.bob : P.ann);
  const g2 = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, P.ann); await api('join', { code: g2.code }, P.bob);
  for (const [i, u] of fx[1].ucis.entries()) await api('move', { code: g2.code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, i % 2 ? P.bob : P.ann);
  await sleep(50); await app.damageIdle();
  const feed = await api('damage_feed', {}, P.ann);
  ok('the game has a Damage Report card', !!feed.headline, feed);

  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true }), p = await ctx.newPage();
  await p.route(/fonts\.g|jsdelivr/, (x) => x.abort());
  // a fake Kokoro (the free voice): a short tone for each line, and what it was asked for
  const KOKORO = 'export class KokoroTTS { static async from_pretrained(m, o) { self.__kok = { m, o, n: 0, voice: null }; return new KokoroTTS(); } async generate(text, o) { self.__kok.n++; self.__kok.voice = o.voice; const a = new Float32Array(12000); for (let i = 0; i < a.length; i++) a[i] = Math.sin(i / 6) * 0.3; return { audio: a, sampling_rate: 24000 }; } }';
  await p.route(/kokoro-js@1\.2\.1\/dist\/kokoro\.web\.js/, (x) => x.fulfill({ contentType: 'text/javascript', body: KOKORO, headers: { 'access-control-allow-origin': '*' } }));
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, P.ann);
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://localhost:${PORT}/?admin=1`); await p.waitForSelector('#onlinelist');
  await p.evaluate(() => (typeof enterAdmin === 'function' ? enterAdmin() : null));
  await p.waitForFunction(() => document.querySelector('#clipPick option[value="0"]'), null, { timeout: 15000 });
  ok('the clip maker offers the game', /ann vs bob|bob vs ann/.test(await p.textContent('#clipPick')), await p.textContent('#clipPick'));
  const turns = await p.evaluate(() => { localStorage.removeItem('chess:clipvo'); return [1, 2, 3, 4].map(() => clipVoiceTurn()); });
  ok('by default the commentator is on 1 reel in 3', JSON.stringify(turns) === '[true,false,false,true]', turns);
  await p.selectOption('#clipVo', '1');
  const t0 = Date.now();
  await p.click('#clipMake');
  await p.waitForSelector('#clipOut:not(.hidden)', { timeout: 90000 });
  const secs = (Date.now() - t0) / 1000;
  const info = await p.evaluate(async () => { const a = document.querySelector('#clipDl'), b = await (await fetch(a.href)).blob(); const head = new TextDecoder('latin1').decode(new Uint8Array(await b.arrayBuffer())); const v = document.querySelector('#clipVid'); await new Promise((ok) => (v.readyState >= 1 ? ok() : v.addEventListener('loadedmetadata', ok, { once: true }))); return { size: b.size, type: b.type, name: a.download, w: v.videoWidth, h: v.videoHeight, msg: document.querySelector('#clipMsg').textContent, cap: document.querySelector('#clipCap').value, dur: v.duration, soun: head.includes('soun'), mp4: head.slice(4, 8) === 'ftyp' }; });
  ok('a portrait video comes out (1080x1920)', info.w === 1080 && info.h === 1920, info);
  ok('it has real content', info.size > 100e3, info.size);
  ok('it is named after the game, ready to download', /^chess-clip-.+\.(mp4|webm)$/.test(info.name), info.name);
  ok('the caption has the link and hashtags', info.cap.includes(`http://localhost:${PORT}`) && /#chess/.test(info.cap), info.cap);
  ok('the caption ends with the search keywords', /\n\.\n\.\n\.\nplay chess with friends online, .*chess for beginners$/.test(info.cap), info.cap);
  ok('the commentator is voiced by ElevenLabs (the set voice and key)', tts.length >= 2 && tts.every((x) => /text-to-speech\/gant\?/.test(x.u) && x.key === 'el-test' && x.text), tts);
  const al = await p.evaluate(() => Clips.alias({ w: 'ann', b: 'bob', result: 'w', headline: 'ann crushed bob', line: 'bob blundered', low: { ply: 9, label: 'bob hung the queen' } }));
  ok('players get made-up first names, also inside the card text', /^[A-Z][a-z]+$/.test(al.w) && /^[A-Z][a-z]+$/.test(al.b) && al.w !== al.b && !/\b(ann|bob)\b/i.test(JSON.stringify(al)) && al.headline === `${al.w} crushed ${al.b}`, al);
  ok('no username in the caption or the commentator lines', !/\b(ann|bob)\b/i.test(info.cap + tts.map((x) => x.text).join(' ')), { cap: info.cap, tts: tts.map((x) => x.text) });
  const said = await p.evaluate(async (card) => { const g = (await (await fetch('/api?r=game_get', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: card.id }) })).json()).game; localStorage.removeItem('chess:clipvo:said'); return [1, 2, 3, 4].map(() => Clips.voiceLines(Clips.alias(card), null, g)); }, feed.headline);
  const flat = said.flat().filter(Boolean);
  ok('the commentator never repeats a line across clips, and talks about the game', new Set(flat).size === flat.length && said.every((x) => x[0] && x[2]) && !/\b(chat|cooked|bro)\b/i.test(flat.join(' ')), said);
  ok('the page says it has sound, checked by playing the file back', /🔊 music \+ voice \(sound checked\)/.test(info.msg), info.msg);
  ok('an MP4 made frame by frame, with the move sounds', info.mp4 && info.soun && /\.mp4$/.test(info.name), info);
  ok('it plays for the whole clip', info.dur > 10 && info.dur < 60, info.dur);
  ok('it is made faster than real time', secs < info.dur + 8, { secs, dur: info.dur });
  ok('no page errors', !errs.length, errs);
  // the batch: asks for 2, only 1 game is left (the other was just clipped), then none
  elOn = false; delete process.env.ELEVENLABS_API_KEY;          // no ElevenLabs key: the free open-source voice is used
  await p.fill('#clipN', '2'); await p.click('#clipBatch');
  const other = await ctx.newPage(); await other.goto('about:blank'); await other.bringToFront();   // the clip page goes to the background
  const hidden = await p.evaluate(() => document.visibilityState);
  await p.waitForFunction(() => /^Made |No new games|Could not/.test(document.querySelector('#clipMsg').textContent), null, { timeout: 120000 });
  const b1 = await p.evaluate(() => ({ msg: document.querySelector('#clipMsg').textContent, n: document.querySelectorAll('#clipList .clipItem').length, dl: [...document.querySelectorAll('#clipList [data-clipdl]')].map((a) => a.download), all: !document.querySelector('#clipAll').classList.contains('hidden') }));
  await p.bringToFront();
  ok('the batch makes the games not clipped yet (from a background tab: ' + hidden + ')', b1.n === 1 && /Made 1 of 2/.test(b1.msg) && b1.all, b1);
  const kok = await p.evaluate(() => ({ kok: self.__kok || null, cv: typeof ClipVoice, why: typeof CLIP !== 'undefined' ? CLIP.voiceWhy : '?', list: document.querySelector('#clipList').textContent }));
  ok('without a key, the free voice (Kokoro) is the commentator', kok.kok && kok.kok.n >= 2 && kok.kok.voice === 'am_fenrir' && /\+ voice/.test(kok.list), kok);
  ok('it never repeats the game clipped before', b1.dl.length === 1 && b1.dl[0] !== info.name, b1);
  await p.click('#clipBatch');
  await p.waitForFunction(() => /No new games/.test(document.querySelector('#clipMsg').textContent), null, { timeout: 15000 }).catch(() => {});
  ok('then it says every game is done', /No new games/.test(await p.textContent('#clipMsg')), await p.textContent('#clipMsg'));
  // big moments: a streak break on record becomes a highlight clip
  const store = require('../lib/store'), gid = feed.headline.id, gm = (await api('game_get', { id: gid }, P.ann)).game;
  const wn = gm.result === 'b' ? 'b' : 'w', brk = gm.players[wn].name, vic = gm.players[wn === 'w' ? 'b' : 'w'].name, hid = gid + ':streak';
  await store.set('hl:' + hid, { id: hid, g: gid, k: 'streak', cat: 'STREAK BREAKER', ply: gm.hist.length, w: { name: gm.players.w.name, elo: 1200 }, b: { name: gm.players.b.name, elo: 1200 }, result: gm.result, reason: gm.reason, head: '8 WINS. ONE DEFEAT.', text: `${brk} ended ${vic}'s 8-game win streak.`, sc: 64, ver: 'record', len: 8 });
  await store.set('hlidx', [{ id: hid, g: gid, k: 'streak', sc: 64, at: Date.now() }]);
  const mlist = await api('admin_clip_moments', { n: 5 }, P.ann);
  ok('the big moments list has the streak break, with its number', mlist.moments && mlist.moments.length === 1 && mlist.moments[0].big === '8' && mlist.moments[0].unit === 'GAME STREAK', mlist);
  await p.selectOption('#clipKind', 'moments'); await p.fill('#clipN', '1'); await p.click('#clipBatch');
  await p.waitForFunction(() => /^Made |No new|Could not/.test(document.querySelector('#clipMsg').textContent), null, { timeout: 120000 });
  const mo = await p.evaluate(() => ({ msg: document.querySelector('#clipMsg').textContent, items: [...document.querySelectorAll('#clipList .clipItem')].map((el) => ({ dl: el.querySelector('[data-clipdl]').download, cap: el.querySelector('textarea').value })) }));
  const mi = mo.items.find((x) => /^chess-clip-m-/.test(x.dl));
  if (process.env.MOMENT_OUT && mi) { const bytes = await p.evaluate(async (dl) => { const a = [...document.querySelectorAll('#clipList [data-clipdl]')].find((x) => x.download === dl); const b = await (await fetch(a.href)).blob(); return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(b); }); }, mi.dl); fs.writeFileSync(process.env.MOMENT_OUT, Buffer.from(bytes, 'base64')); }   // MOMENT_OUT=file.mp4 saves the highlight clip
  ok('a highlight clip is made from the moment', /Made 1 of 1/.test(mo.msg) && !!mi, mo);
  ok('its post text hypes the streak break, with made-up names', !!mi && /ended a 8 game win streak/.test(mi.cap) && !/\b(ann|bob)\b/i.test(mi.cap), mi);
  await sleep(300);
  const after = await api('admin_clip_moments', { n: 5 }, P.ann);
  ok('a moment is never clipped twice', after.moments && after.moments.length === 0, after);
  ok('still no page errors', !errs.length, errs);
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    const shots = await p.evaluate(async (card) => {
      const g = await api('game_get', { id: card.id }), out = [];
      localStorage.setItem('chess:clipn', '0');
      let C = null;
      const rv = await api('rivalry_public', { a: card.w, b: card.b });
      C = await Clips.make({ card, game: g.game, url: location.origin, pieces: '/piece/cburnett/', rival: rv.ok ? rv.rival : null, feature: 'rival' });
      const m = C.marks;
      for (const t of [0.3, 1.5, m.lowAt + 0.2, m.lowAt + 1, m.T2 - 0.3, m.T2 + 1.5, m.T3 + 1, m.TF + 1]) { C.frame(t); out.push(C.canvas.toDataURL('image/jpeg', 0.7)); }
      out.push('data:video/mp4;base64,' + await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result.split(',')[1]); fr.readAsDataURL(C.blob); }));
      return out;
    }, feed.headline);
    fs.writeFileSync(path.join(SHOTS, 'clip.mp4'), Buffer.from(shots.pop().split(',')[1], 'base64'));
    shots.forEach((d, i) => fs.writeFileSync(path.join(SHOTS, `clip-${i}.jpg`), Buffer.from(d.split(',')[1], 'base64')));
  }
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
