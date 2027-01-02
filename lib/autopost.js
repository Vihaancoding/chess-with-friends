// SINCE 2 JAN 2027 NOTHING STARTS THIS BY ITSELF: the GitHub job and the site's own timer are gone, to save the host's monthly data. Post now (admin page)
// still uses publish() below. The timer's half stays because Post now and its tests share it; bringing it back takes the workflow file and server.js's reelTick.
// Automatic Instagram posting: which reel is due, and publishing the finished file. The reel itself is made in a real browser on GitHub's
// timer (.github/workflows/autopost.yml -> scripts/autopost.js -> public/autopost.js), so this server only keeps the plan and does the upload.
// The timer signs in with AUTOPOST_KEY, which opens only the routes in OK. The Instagram token (INSTAGRAM_TOKEN) never leaves the server.
// One shared document: "autopost" = { v, on, tz, srv, plan { kind: { every days (0 off), at "HH:MM" } }, done { kind: day }, tries { kind: { d, n } },
//   auto (reels a day at times it picks itself, 0 off), pick { day, at: [times], learning }, last (when the last reel went out), ats { kind: when it last went out }, asked (when the site last started the GitHub job), yt (post to YouTube Shorts), noIg (not to Instagram: YouTube only), claim { kind, at, id: a Post now, not the timer }, part2 { id, card, seed, day }, pz (1: past the change to puzzles only), log [{ at, kind, part, ok, why, link }] }. Cards hold made-up names only.
const crypto = require('crypto'), YT = require('./youtube'), BW = require('./bw');
const KINDS = { pause: 'teacher in class', crown: 'the crown changes hands', cliff: 'puzzle cliffhanger', tip: 'chess tip', vs: 'us vs the big chess app', crowd: 'comments vs the computer', mix: 'mixed reel', rate: 'guess the rating', swpuz: 'swipe post: puzzle', swfeat: 'swipe post: a feature of the site', swtip: 'swipe post: chess tip' };
const SWIPE = /^sw/;                                                        // pictures people swipe through (public/slides.js), not a video
const IGONLY = (k) => SWIPE.test(k) || k === 'crowd';                        // YouTube takes no pictures, and the comments game counts its moves on Instagram
const OK = new Set(['auto_next', 'auto_publish', 'auto_state', 'auto_fail', 'admin_clip_games', 'admin_clip_moments', 'admin_clip_lines', 'admin_clip_social', 'admin_reel_puzzle', 'reel_puzzle_show', 'admin_crowd', 'game_get', 'rivalry_public']);
const START = { on: false, tz: 'UTC', srv: '1', plan: { pause: { every: 0, at: '18:00' }, crown: { every: 0, at: '14:00' }, cliff: { every: 1, at: '19:00' }, tip: { every: 0, at: '16:00' }, vs: { every: 0, at: '12:30' }, crowd: { every: 0, at: '17:00' }, mix: { every: 0, at: '15:00' }, rate: { every: 0, at: '13:00' }, swpuz: { every: 0, at: '12:00' }, swfeat: { every: 0, at: '20:00' }, swtip: { every: 0, at: '11:00' } }, done: {}, tries: {}, asked: 0, yt: false, noIg: false, auto: 0, pick: null, last: 0, ats: {}, claim: null, part2: null, log: [] };
const LATE = 8 * 60, TRIES = 3, CLAIM = 40 * 60e3, ASK = 20 * 60e3, DISPATCH = 'https://api.github.com/repos/Vihaancoding/chess-with-friends/actions/workflows/autopost.yml/dispatches';
const mins = (hm) => +hm.slice(0, 2) * 60 + +hm.slice(3), days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400e3);
function local(now, tz) { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute }; }
// the one reel to make now, or null: its time has come today (up to 8 hours late), it isn't resting, and it hasn't failed 3 times today.
// auto: one reel at each of today's picked times (a missed time is skipped, not made up for), part 2 first, then the kind that has waited longest.
// When every kind has had its turn, the "every day" ones go again with new content (not crowd or rate: they need a day of comments; not swfeat: there are only so many features)
function due(d, now) {
  if (!d.on || (d.claim && now - d.claim.at < CLAIM)) return null;
  const t = local(now, d.tz), two = (k) => k === 'rate' && !!d.part2 && d.part2.day < t.day, onTime = (at) => { const late = t.min - mins(at); return late >= 0 && late < LATE; };
  const able = Object.keys(KINDS).filter((k) => { const tr = d.tries[k]; return d.plan[k].every > 0 && !(d.noIg && IGONLY(k)) && !(tr && tr.d === t.day && tr.n >= TRIES); });
  let list = able.filter((k) => { const p = d.plan[k]; return (!d.done[k] || days(d.done[k], t.day) >= (two(k) ? 1 : p.every)); });
  if (d.auto) {
    const at = d.pick && d.pick.day === t.day && d.pick.at.filter(onTime).pop(), last = local(d.last, d.tz);
    if (!at || (last.day === t.day && last.min >= mins(at))) return null;
    if (!list.length) list = able.filter((k) => d.plan[k].every === 1 && !['crowd', 'rate', 'swfeat'].includes(k)).sort((a, b) => (d.ats[a] || 0) - (d.ats[b] || 0));
    else list.sort((a, b) => two(b) - two(a) || (d.done[a] || '').localeCompare(d.done[b] || ''));
  } else list = list.filter((k) => onTime(d.plan[k].at)).sort((a, b) => mins(d.plan[a].at) - mins(d.plan[b].at));
  if (!list.length) return null;
  const kind = list[0]; return { kind, ...(kind === 'rate' ? (two(kind) ? { part: 2, id: d.part2.id, card: d.part2.card, seed: d.part2.seed } : { part: 1 }) : {}) };
}
// today's n times for auto: each time is tried twice, then the ones whose reels got the most likes and comments (a comment counts as 3 likes).
// A reel belongs to the last time before it went up, as the timer runs late; one under a day old is still collecting likes. Times already over today are left out
// 5 times are tried, or as many as there are reels a day
const TIMES = ['19:00', '17:00', '21:00', '13:00', '08:00', '15:00', '11:00', '20:00', '18:00', '22:00'];
function pickTimes(reels, tz, now, n) {
  const t = local(now, tz), use = TIMES.slice(0, Math.max(5, n)), by = Object.fromEntries(use.map((x) => [x, { n: 0, sum: 0 }])), early = [...use].sort();
  for (const r of reels) { const at = Date.parse(r.timestamp); if (!(now - at > 86400e3)) continue; const m = local(at, tz).min, x = by[early.filter((s) => mins(s) <= m).pop() || early[early.length - 1]]; x.n++; x.sum += (+r.like_count || 0) + 3 * (+r.comments_count || 0); }
  const open = use.filter((x) => mins(x) >= t.min), fresh = open.filter((x) => by[x].n < 2).sort((a, b) => by[a].n - by[b].n), best = open.filter((x) => by[x].n >= 2).sort((a, b) => by[b].sum / by[b].n - by[a].sum / by[a].n);
  return { day: t.day, at: [...fresh, ...best].slice(0, n).sort(), learning: !!fresh.length };
}

module.exports = function autopost({ store, fail, needAdmin, srvOf, igToken, appUrl }) {
  const REPLIES = require('./replies')({ store, igToken });       // answers the comments on guess-the-rating part 1
  const KEY = 'autopost', IG = 'https://graph.facebook.com/v27.0/', jobs = new Map(), shown = new Map(), WAIT = +process.env.AUTOPOST_WAIT_MS || 5000;
  // a plan saved before a kind of reel existed has that kind off
  // a plan from before 29 Dec 2026 (no pz) becomes one puzzle reel a day and is switched off, once: only the puzzles get views
  const whole = (raw) => { const d = { ...START, ...(raw || {}), pz: 1 }; if (raw && !raw.pz) return { ...d, on: false, auto: raw.auto ? 1 : 0, pick: null, plan: { ...START.plan, ...(raw.plan && raw.plan.cliff ? { cliff: { every: 1, at: raw.plan.cliff.at } } : {}) } }; if (raw && raw.plan) d.plan = { ...Object.fromEntries(Object.entries(START.plan).map(([k, p]) => [k, { ...p, every: 0 }])), ...raw.plan }; return d; };
  const get = async () => whole(await store.get(KEY));
  async function edit(fn) { for (let i = 0; i < 6; i++) { const raw = await store.get(KEY), next = { ...fn(whole(raw)), v: ((raw && raw.v) || 0) + 1 }; if (raw ? await store.cas(KEY, next, raw.v) : await store.create(KEY, next)) return next; } fail(503, 'Busy, try again.'); }
  const note = (d, e) => [{ at: Date.now(), ...e }, ...d.log].slice(0, 20);
  const tried = (d, kind) => { const t = local(Date.now(), d.tz).day, x = d.tries[kind]; return { ...d.tries, [kind]: { d: t, n: x && x.d === t ? x.n + 1 : 1 } }; };
  const needKey = (req) => { if (!req.autopost) fail(403, 'Only the posting timer can do that.'); };
  // why nothing can be posted with this choice of places, or ''
  const cant = (d) => { const s = setup(); return d.noIg ? (!d.yt ? 'Tick Instagram or YouTube first.' : s.ytReady ? '' : 'Add the three YOUTUBE values in Render first.') : s.ig ? '' : 'Add INSTAGRAM_TOKEN in Render first.'; };
  const setup = () => ({ ig: !!process.env.INSTAGRAM_TOKEN, key: String(process.env.AUTOPOST_KEY || '').length >= 20, gh: !!process.env.AUTOPOST_GITHUB_TOKEN, ytReady: YT.ready() });

  const SHAPE = /aspect ratio|2207009|36003/i;                                // Instagram does not take pictures of this shape
  async function call(url, o, what) {
    let r, j; try { r = await fetch(url, { ...o, signal: AbortSignal.timeout(120e3) }); j = await r.json(); } catch { throw new Error(`Instagram did not answer (${what}).`); }
    if (!r.ok || j.error || j.success === false) throw Object.assign(new Error(`Instagram said no (${what}): ${String((j.error && (j.error.error_user_msg || j.error.message)) || (j.debug_info && j.debug_info.message) || r.status).slice(0, 200)}`), { shape: !!j.error && (+j.error.code === 36003 || +j.error.error_subcode === 2207009 || SHAPE.test(j.error.error_user_msg || j.error.message || '')) });
    return j;
  }
  async function account(t) {
    const me = await call(`${IG}me/assigned_instagram_accounts?fields=id&access_token=${encodeURIComponent(t)}`, {}, 'your account'), id = ((me.data || [])[0] || {}).id;
    if (!id) throw new Error('The Instagram token has no Instagram account. Make a new one.');
    return id;
  }
  // The site's own replies count as comments on Instagram: taken off, or the times of those reels would look better than they are.
  // Instagram not answering is no reason to skip a day: then it picks as if there were no reels yet
  async function recent() { if ((await get()).noIg) return []; try { const t = await igToken(), list = (await call(`${IG}${await account(t)}/media?fields=id,timestamp,like_count,comments_count&limit=50&access_token=${encodeURIComponent(t)}`, {}, 'your reels')).data || [], own = await REPLIES.counts(); return list.map((m) => (own[m.id] ? { ...m, comments_count: Math.max(0, (+m.comments_count || 0) - own[m.id]) } : m)); } catch { return []; } }
  // the same reel as a Short, once it is up on Instagram. A failure is written down, not tried again
  async function toYouTube(x) {
    if (IGONLY(x.kind) || !YT.ready() || !(await get()).yt) return;
    const e = { kind: x.kind, part: x.part || 0, yt: true }; let r; try { r = { ok: true, link: await YT.upload(x.video, x.caption) }; } catch (err) { r = { ok: false, why: String(err.message || err) }; }
    await edit((d) => ({ ...d, log: note(d, { ...e, ...r }) }));
  }
  // upload, wait until Instagram has processed it, publish. The day is marked done just before the last step: a lost answer must not post twice
  async function publish(job, x) {
    let sent = false, only = false; const names = [];
    const mark = async () => { const day = local(Date.now(), (await get()).tz).day; await edit((d) => ({ ...d, done: { ...d.done, [x.kind]: day }, last: Date.now(), ats: { ...d.ats, [x.kind]: Date.now() } })); sent = true; return day; };
    const posted = (day, link) => edit((d) => ({ ...d, claim: null, part2: x.kind !== 'rate' ? d.part2 : x.part === 1 && x.next ? { ...x.next, day } : null, log: note(d, { kind: x.kind, part: x.part || 0, ok: true, link, ...(only ? { yt: true } : {}) }) }));
    try {
      only = (await get()).noIg;
      if (only) {                                                            // YouTube only: Instagram is not asked anything
        if (IGONLY(x.kind)) throw new Error('That one is for Instagram only.');
        let day; const link = await YT.upload(x.video, x.caption, async () => { day = await mark(); });
        await posted(day, link); job.state = 'done'; job.link = link; return;
      }
      const t = await igToken(), form = (o) => ({ method: 'POST', body: new URLSearchParams({ ...o, access_token: t }) }), id = await account(t);
      const ready = async (cid) => {
        for (let i = 0; ; i++) {
          const s = await call(`${IG}${cid}?fields=status_code,status&access_token=${encodeURIComponent(t)}`, {}, 'processing');
          if (s.status_code === 'FINISHED') return;
          if (/ERROR|EXPIRED/.test(s.status_code || '')) throw Object.assign(new Error(`Instagram could not use the ${x.pics ? 'pictures' : 'video'}: ${String(s.status || s.status_code).slice(0, 200)}`), { shape: SHAPE.test(s.status || '') });
          if (i >= 60) throw new Error(`Instagram took too long to process the ${x.pics ? 'pictures' : 'video'}.`);
          await new Promise((ok) => setTimeout(ok, WAIT));
        }
      };
      let c;
      if (x.pics) {                                                          // Instagram fetches pictures from an address, so they are at /post/<name> until it has them
        const base = appUrl(); if (!/^https:/.test(base)) throw new Error('Instagram needs the site\'s public address to get the pictures. Add APP_URL in Render.');
        for (const set of [x.pics, x.low]) {                                   // 3:4 first; if Instagram refuses that shape, the same pictures as 4:5
          const kids = [];
          try {
            for (const p of set) { const name = crypto.randomUUID() + '.jpg'; names.push(name); shown.set(name, p); kids.push((await call(`${IG}${id}/media`, form({ image_url: `${base}/post/${name}`, is_carousel_item: 'true' }), 'sending a picture')).id); }
            for (const k of kids) await ready(k);
            c = await call(`${IG}${id}/media`, form({ media_type: 'CAROUSEL', children: kids.join(','), caption: x.caption }), 'putting the pictures together'); await ready(c.id); break;
          } catch (e) { if (!e.shape || set === x.low || !x.low) throw e; }
        }
      } else {
      c = await call(`${IG}${id}/media`, form({ media_type: 'REELS', upload_type: 'resumable', caption: x.caption, share_to_feed: 'true' }), 'starting the upload');
      const to = /^https:\/\/rupload\.facebook\.com\//.test(c.uri || '') ? c.uri : `https://rupload.facebook.com/ig-api-upload/${c.id}`;
      await call(to, { method: 'POST', headers: { Authorization: `OAuth ${t}`, offset: '0', file_size: String(x.video.length), 'Content-Type': 'application/octet-stream' }, body: x.video }, 'uploading'); BW.add(x.video.length);
      await ready(c.id);
      }
      const day = await mark();
      const p = await call(`${IG}${id}/media_publish`, form({ creation_id: c.id }), 'publishing');
      const link = await call(`${IG}${p.id}?fields=permalink&access_token=${encodeURIComponent(t)}`, {}, 'the link').then((m) => (/^https:\/\/www\.instagram\.com\//.test(m.permalink || '') ? m.permalink : '')).catch(() => '');
      await posted(day, link);
      await toYouTube(x).catch(() => {}); job.state = 'done'; job.link = link;
    } catch (e) {
      job.state = 'failed'; job.error = String(e.message || e);
      await edit((d) => ({ ...d, claim: null, tries: sent ? d.tries : tried(d, x.kind), log: note(d, { kind: x.kind, part: x.part || 0, ok: false, ...(only ? { yt: true } : {}), why: job.error + (sent ? ` Check ${only ? 'YouTube' : 'Instagram'}: it may be up. It will not be posted again today.` : '') }) })).catch(() => {});
    } finally { names.forEach((n) => shown.delete(n)); }
  }

  const jpegs = (list) => list.length >= 2 && list.length <= 10 && list.every((b) => b && b.length > 5e3 && b.length < 8e6 && b.readUInt16BE(0) === 0xffd8);
  const halves = (list, low) => (low ? [list.slice(0, list.length / 2), list.slice(list.length / 2)] : [list]), good = (list, low) => (!low || list.length % 2 === 0) && halves(list, low).every(jpegs);   // low: the second half is the same pictures as 4:5
  function send(id, body, kind, file) {
    const next = body.next && body.next.id && body.next.card ? { id: String(body.next.id), card: body.next.card, seed: +body.next.seed } : null, job = { state: 'working' };
    jobs.set(id, job); if (jobs.size > 20) jobs.delete(jobs.keys().next().value);
    publish(job, { kind, part: +body.part || 0, caption: String(body.caption || '').slice(0, 2200), ...(SWIPE.test(kind) ? { pics: halves(file, body.low)[0], low: halves(file, body.low)[1] } : { video: file }), next });
  }
  let up = null;                                                             // Post now: the video being uploaded, { id, parts }
  // why this kind can't go up again today, or ''
  const wait = (d, k, day) => (d.noIg && IGONLY(k) ? 'That one is for Instagram only, and Instagram is switched off.' : d.done[k] !== day ? '' : k === 'crowd' ? 'Comments vs the computer is already up today. Give people a day to comment.' : k === 'rate' && d.part2 ? 'Guess the rating is already up today. Part 2 comes tomorrow.' : '');

  // the plan, with today's times picked
  async function today() {
    const d = await get(); if (!d.on || !d.auto || (d.pick || {}).day === local(Date.now(), d.tz).day) return d;
    const reels = await Promise.race([recent(), new Promise((ok) => setTimeout(ok, 5000, []).unref())]);   // the admin page waits for this, and a request may take 9.5 s at most
    return edit((x) => ({ ...x, pick: pickTimes(reels, x.tz, Date.now(), x.auto) }));
  }
  // the second timer: GitHub's own schedule skips most of its runs, so the site starts the job itself when a reel is due (server.js calls this
  // every few minutes; cron-job.org loads /ping.txt to keep a free host awake). AUTOPOST_GITHUB_TOKEN may only run Actions on this repository
  async function tick() {
    const t = process.env.AUTOPOST_GITHUB_TOKEN; if (!t || !due(await today(), Date.now())) return false;
    let job = null; await edit((d) => { job = Date.now() - d.asked < ASK ? null : due(d, Date.now()); return job ? { ...d, asked: Date.now() } : d; }); if (!job) return false;
    let why = ''; try { const r = await fetch(DISPATCH, { method: 'POST', headers: { Authorization: `Bearer ${t}`, Accept: 'application/vnd.github+json', 'User-Agent': 'autopost', 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: 'main', inputs: { test: 'false' } }), signal: AbortSignal.timeout(20e3) }); if (!r.ok) why = `GitHub said no (${r.status}).${[401, 403, 404].includes(r.status) ? ' Check AUTOPOST_GITHUB_TOKEN in Render: it may have run out.' : ''}`; } catch { why = 'GitHub did not answer.'; }
    if (why) await edit((d) => (d.log[0] && d.log[0].why === why ? d : { ...d, log: note(d, { kind: job.kind, part: job.part || 0, ok: false, why }) }));   // said once, not at every try
    return !why;
  }

  return {
    OK, tick, picture: (name) => shown.get(name) || null,
    // the timer's sign-in: { name, admin, srv } for a request with the right key on one of its own routes, null without a key
    async signIn(req, route) {
      const k = req.headers['x-reel-key']; if (!k) return null;
      const want = String(process.env.AUTOPOST_KEY || ''), h = (s) => crypto.createHash('sha256').update(String(s)).digest();
      if (want.length < 20 || !crypto.timingSafeEqual(h(k), h(want))) fail(403, 'Wrong posting key.');
      if (!OK.has(route)) fail(403, 'The posting key cannot do that.');
      return { name: 'autopost', admin: true, auto: true, srv: (await get()).srv };
    },
    routes: {
      async admin_autopost(req, body) {
        const u = await needAdmin(req); let d = await get(), now = null;
        if (body.reply === 'now') now = await REPLIES.run().catch((e) => ({ sent: 0, left: 0, why: e.message }));
        else if (typeof body.reply === 'boolean') await REPLIES.set(body.reply);
        if (body.plan) {
          const plan = {}; for (const k of Object.keys(KINDS)) { const p = body.plan[k] || {}; if (![0, 1, 2, 3, 7].includes(+p.every) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.at || '')) fail(400, 'Pick how often and a time for each reel.'); plan[k] = { every: +p.every, at: p.at }; }
          let tz = 'UTC'; try { new Intl.DateTimeFormat('en', { timeZone: String(body.tz) }); tz = String(body.tz); } catch { /* unknown: UTC */ }
          const to = { yt: !!body.yt, noIg: !!body.noIg }, no = body.on && (cant(to) || (setup().key ? '' : 'Add AUTOPOST_KEY in Render first.')); if (no) fail(400, no);
          d = await edit((x) => ({ ...x, on: !!body.on, ...to, part2: to.noIg === x.noIg ? x.part2 : null, auto: Math.min(TIMES.length, Math.max(0, Math.floor(+body.auto) || 0)), pick: null, plan, tz, srv: srvOf(u) }));
        }
        d = await today();                                                     // the page shows the times straight after saving
        return { reply: { ...(await REPLIES.view()), now }, on: d.on, yt: d.yt, noIg: d.noIg, auto: d.auto, pick: d.pick && d.pick.day === local(Date.now(), d.tz).day ? d.pick : null, plan: d.plan, tz: d.tz, log: d.log, kinds: KINDS, ...setup() };
      },
      // Post now: the admin's own browser makes the reel. start claims it, part uploads it piece by piece (a request may take 9.5 s at most), go posts it
      async admin_post_now(req, body) {
        await needAdmin(req); const op = body.op, id = String(body.id || '');
        if (op === 'state') return jobs.get(id) || { state: 'failed', error: 'The site restarted while posting. Check Instagram.' };
        if (op === 'start') {
          const plan = await get(), cannot = cant(plan); if (cannot) fail(400, cannot);
          if (body.kind && !Object.hasOwn(KINDS, body.kind)) fail(400, 'Pick a reel.');
          const nid = crypto.randomUUID(); let job;
          await edit((d) => {
            const day = local(Date.now(), d.tz).day, two = !!d.part2 && d.part2.day < day;
            if (d.claim && Date.now() - d.claim.at < CLAIM && (!d.claim.id || (jobs.get(d.claim.id) || {}).state === 'working')) fail(409, 'Another reel is being posted right now. Try again in a few minutes.');
            const kind = body.kind || Object.keys(KINDS).filter((k) => d.plan[k].every > 0 && !wait(d, k, day)).sort((a, b) => (d.done[a] || '').localeCompare(d.done[b] || ''))[0] || 'mix', no = wait(d, kind, day); if (no) fail(409, no);
            job = { kind, ...(kind === 'rate' ? (two ? { part: 2, id: d.part2.id, card: d.part2.card, seed: d.part2.seed } : { part: 1 }) : {}), ...(kind === 'mix' ? { skip: ['pause', 'crown'].filter((k) => d.plan[k].every > 0) } : {}) };
            return { ...d, claim: { kind, at: Date.now(), id: nid } };
          });
          up = { id: nid, parts: [] }; return { id: nid, job, only: plan.noIg };
        }
        const d = await get(); if (!d.claim || !d.claim.id || d.claim.id !== id) fail(409, 'That reel was stopped. Press Post now again.');
        const kind = d.claim.kind, part = +body.part || 0;
        if (op === 'fail') { if (jobs.has(id)) fail(409, 'It is already being posted.'); up = null; await edit((x) => ({ ...x, claim: null, log: note(x, { kind, part, ok: false, why: String(body.why || 'failed').slice(0, 250) }) })); return {}; }
        if (!up || up.id !== id) fail(409, 'The site restarted. Press Post now again.');
        if (op === 'part') { const i = +body.i; if (!Number.isInteger(i) || i < 0 || i > 59) fail(400, 'That video is too big.'); up.parts[i] = Buffer.from(String(body.data || ''), 'base64'); return {}; }
        if (op !== 'go') fail(400, 'Unknown step.');
        if (SWIPE.test(kind)) {                                                // one part for each picture
          const pics = Array.from(up.parts); if (!good(pics, body.low) || pics.reduce((n, b) => n + b.length, 0) !== +body.size) fail(400, 'The pictures did not arrive whole. Press Post now again.');
          send(id, body, kind, pics); up = null; return {};
        }
        const video = Buffer.concat(Array.from(up.parts, (b) => b || Buffer.alloc(0)));
        if (video.length < 5e4 || video.length !== +body.size || video.toString('latin1', 4, 8) !== 'ftyp') fail(400, 'The video did not arrive whole. Press Post now again.');
        send(id, body, kind, video); up = null; return {};
      },
      // what to make now (and claim it); test: a kind to make without posting
      async auto_next(req, body) {
        needKey(req); if (body.test) return { job: { kind: KINDS[body.test] ? String(body.test) : 'mix', test: true, ...(body.test === 'rate' ? { part: 1 } : {}) } };
        let job = null; const d = await today();
        if (d.on && !d.noIg && setup().ig && (await REPLIES.view()).on) REPLIES.run().catch(() => {});   // on its own, in the background
        if (!due(d, Date.now())) return { job };
        await edit((d) => { job = due(d, Date.now()); return job ? { ...d, claim: { kind: job.kind, at: Date.now() } } : d; });
        if (job && job.kind === 'mix') { const p = (await get()).plan; job.skip = ['pause', 'crown'].filter((k) => p[k].every > 0); }
        return { job };
      },
      async auto_publish(req, body) {
        needKey(req); const d = await get(), kind = String(body.kind || ''), swipe = SWIPE.test(kind), video = swipe ? (Array.isArray(body.pics) ? body.pics : []).map((p) => Buffer.from(String(p), 'base64')) : Buffer.from(String(body.video || ''), 'base64');
        if (!d.on) fail(403, 'Automatic posting is switched off.');
        if (!d.claim || d.claim.id || d.claim.kind !== kind) fail(409, 'That reel is not due.');
        if (swipe ? !good(video, body.low) : video.length < 5e4 || video.toString('latin1', 4, 8) !== 'ftyp') fail(400, swipe ? 'Those are not 2 to 10 JPEG pictures.' : 'That is not an MP4 video.');
        const id = crypto.randomUUID(); send(id, body, kind, video); return { id };
      },
      async auto_state(req, body) { needKey(req); return jobs.get(String(body.id)) || { state: 'failed', error: 'The site restarted while posting. Check Instagram.' }; },
      async auto_fail(req, body) { needKey(req); const kind = KINDS[body.kind] ? body.kind : 'mix'; await edit((d) => ({ ...d, claim: null, tries: tried(d, kind), log: note(d, { kind, part: +body.part || 0, ok: false, why: String(body.why || 'failed').slice(0, 250) }) })); return {}; },
    },
  };
};
module.exports.due = due; module.exports.pickTimes = pickTimes; module.exports.START = START;
