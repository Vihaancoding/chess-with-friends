// Replies to the comments on "guess the rating" part 1 reels: each one gets a short line that sends them to part 2 for the answer.
// Runs on the posting timer (lib/autopost.js, auto_next) and from the admin page's "Reply now". Every comment is answered once, never the
// owner's own, never one the owner already answered. A line never gives the rating away, and says part 2 is up only when it is.
// One shared document: "autoreply" = { v, off, ids [answered comment ids, newest last], sent, at, why, by { reel id: replies sent } }. No names or comment text are kept.
const PART1 = /\banswer in part 2/i, PART2 = /^\s*part 2\b/i, DAY = 864e5, BATCH = 12, KEEP = 3000, LEASE = 10 * 60e3;
const SOON = ['the real answer’s coming in part 2', 'real answer’s in part 2, posting it soon', 'we’ll see in part 2 👀', 'part 2 has the real answer, coming soon', 'not telling yet. it’s in part 2', 'you’ll find out in part 2', 'keep that guess for part 2, the real answer’s in there', 'i’ll show the real one in part 2'];
const UP = ['part 2 is up, go check the real answer', 'the real answer’s in part 2, it’s on my page', 'go check part 2 for the real answer 👀', 'part 2’s out now, see if you got it', 'real answer’s in part 2, it’s up now', 'have a look at part 2, the real rating’s in there', 'it’s in part 2, on my page now', 'check part 2 and tell me if you were close'];
// the guess in a comment, to repeat it back: "B", "b!", "it's C", "1200", "maybe 900?"; '' when it isn't clearly one
function guessIn(text) {
  const t = String(text || '').trim(), l = t.match(/^(?:(?:it'?s|it’s|i think|i say|def(?:initely)?|probably|maybe|option|answer|gotta be)\s+)*\(?([abc])\)?[\s.!?]*$/i); if (l) return l[1].toUpperCase();
  const n = t.match(/(?<![\w.,])\d{3,4}(?![\w,]|\.\d)/g); return n && n.length === 1 && +n[0] >= 100 && +n[0] <= 3500 && t.length < 40 ? n[0] : '';
}
const line = (text, up, used = [], rnd = Math.random) => { const all = up ? UP : SOON, free = all.filter((x) => !used.includes(x)), l = (free.length ? free : all)[Math.floor(rnd() * (free.length || all.length))], g = guessIn(text); used.push(l); if (used.length >= all.length) used.splice(0, used.length - 3); return g && rnd() < 0.6 ? `${g}? ${l}` : l; };

module.exports = function replies({ store, igToken }) {
  const KEY = 'autoreply', IG = 'https://graph.facebook.com/v27.0/', GAP = +process.env.REPLY_GAP_MS || 4000;
  const get = async () => ({ ids: [], sent: 0, at: 0, why: '', ...((await store.get(KEY)) || {}) });
  async function edit(fn) { for (let i = 0; i < 6; i++) { const raw = await store.get(KEY), next = { ...fn({ ids: [], sent: 0, at: 0, why: '', ...(raw || {}) }), v: ((raw && raw.v) || 0) + 1 }; if (raw ? await store.cas(KEY, next, raw.v) : await store.create(KEY, next)) return next; } throw new Error('Busy, try again.'); }
  async function ig(path, params, t, post) {
    const q = new URLSearchParams({ ...params, access_token: t }); let r, j;
    try { r = await fetch(`${IG}${path}${post ? '' : `?${q}`}`, { ...(post ? { method: 'POST', body: q } : {}), signal: AbortSignal.timeout(15e3) }); j = await r.json(); } catch { throw Object.assign(new Error('Instagram did not answer.'), { lost: true }); }
    if (!r.ok || j.error) { const e = j.error || {}; throw Object.assign(new Error(`Instagram said no: ${String(e.error_user_msg || e.message || r.status).slice(0, 180)}`), { code: e.code }); }
    return j;
  }
  // the comments still without an answer, on part 1 reels of the last 7 days: [{ id, text, up }], oldest first
  async function open(t, done) {
    const id = (((await ig('me/assigned_instagram_accounts', { fields: 'id' }, t)).data || [])[0] || {}).id; if (!id) throw new Error('The Instagram token has no Instagram account. Make a new one.');
    const me = (await ig(id, { fields: 'username' }, t)).username; if (!me) throw new Error('Instagram did not say which account this is.');   // needed to leave the owner's own comments alone
    const media = ((await ig(`${id}/media`, { fields: 'id,caption,timestamp', limit: '30' }, t)).data || []).map((m) => ({ ...m, at: Date.parse(m.timestamp) || 0 })).sort((a, b) => a.at - b.at), out = [];
    for (const [i, m] of media.entries()) {
      if (!PART1.test(m.caption || '') || Date.now() - m.at > 7 * DAY) continue;
      const next = media.slice(i + 1).find((x) => PART1.test(x.caption || '') || PART2.test(x.caption || '')), up = !!next && PART2.test(next.caption);   // its part 2 comes before the next part 1
      let after = '';
      for (let p = 0; p < 10; p++) {
        const r = await ig(`${m.id}/comments`, { fields: 'id,text,username,timestamp,replies{username}', limit: '50', ...(after ? { after } : {}) }, t);
        for (const c of r.data || []) if (c.id && c.username !== me && !done.has(String(c.id)) && !((c.replies && c.replies.data) || []).some((x) => x.username === me)) out.push({ id: String(c.id), text: c.text, reel: String(m.id), up, at: Date.parse(c.timestamp) || 0 });
        after = r.paging && r.paging.next && r.paging.cursors ? r.paging.cursors.after : ''; if (!after) break;
      }
    }
    return out.sort((a, b) => a.at - b.at);
  }
  // answers up to 12 comments. They are marked as answered BEFORE sending, so a lost answer or a second run never replies twice
  async function run() {
    let mine = [], sent = 0, left = 0; const by = {};
    const take = await edit((d) => { if (d.busy && Date.now() - d.busy < LEASE) throw new Error('Already replying.'); return { ...d, busy: Date.now() }; });
    let why = '';
    try {
      const t = await igToken(), list = await open(t, new Set(take.ids)); mine = list.slice(0, BATCH); left = list.length - mine.length;
      if (mine.length) await edit((d) => ({ ...d, ids: [...d.ids, ...mine.map((c) => c.id)].slice(-KEEP) }));
      const used = [];
      while (mine.length) {
        const c = mine[0];
        try { await ig(`${c.id}/replies`, { message: line(c.text, c.up, used) }, t, true); sent++; by[c.reel] = (by[c.reel] || 0) + 1; mine.shift(); }
        catch (e) {
          if (e.lost || e.code === 100) mine.shift();                          // it may have gone out, or the comment is gone: never tried again
          if (e.code !== 100) throw e;                                         // a limit or a missing permission: stop here
        }
        if (mine.length) await new Promise((ok) => setTimeout(ok, GAP));
      }
    } catch (e) { why = String(e.message || e); }
    const back = new Set(mine.map((c) => c.id));                               // the ones not sent get their turn next time
    await edit((d) => ({ ...d, busy: 0, ids: d.ids.filter((x) => !back.has(x)), sent: d.sent + sent, at: Date.now(), why, by: Object.fromEntries([...Object.entries(d.by || {}).filter(([k]) => !by[k]), ...Object.entries(by).map(([k, n]) => [k, ((d.by || {})[k] || 0) + n])].slice(-60)) }));
    return { sent, left: left + mine.length, why };
  }
  return { run, counts: async () => (await get()).by || {}, view: async () => { const d = await get(); return { on: !d.off, sent: d.sent, at: d.at, why: d.why }; }, set: (on) => edit((d) => ({ ...d, off: !on })) };
};
module.exports.guessIn = guessIn; module.exports.line = line; module.exports.LINES = { SOON, UP };
