// Comments vs the computer: one game where the comments on yesterday's reel choose the move. The admin page counts the moves people
// asked for (read from Instagram, or pasted), plays the most requested one, the computer answers, and the clip maker makes the
// "Day N" reel with the vote (public/clips.js 'crowd'). One shared document:
//   "crowd" = { v, no game number, at, hist [{from,to,promo}], days [{ day, votes: [{san,from,to,promo,n}], others, total, at, n moves before }] }
// The comments play White. Only the counts are stored, never who wrote a comment or what it said.
const Chess = require('../public/chess.js');
const FILES = 'abcdefgh', sq = (q) => FILES.indexOf(q[0]) + (8 - +q[1]) * 8;
const bare = (s) => String(s).replace(/[+#=x]/g, '');
const NAMES = { king: 'K', queen: 'Q', rook: 'R', castle: 'R', bishop: 'B', knight: 'N', night: 'N', horse: 'N', horsey: 'N', pawn: '' };

// the first legal move a comment asks for, or null: "Nf3", "nf3!!", "knight to f3", "e2e4", "e2 to e4", "castle"
function moveIn(text, st, legal = Chess.legalMoves(st)) {
  const t = ' ' + String(text || '').replace(/[@#][\w.]+/g, ' ').replace(/[–—]/g, '-').replace(/\s+/g, ' ') + ' ', found = [], words = t.trim().split(' ').length;
  const not = (i) => /\b(don'?t|do not|not|never|avoid)\b[^1-8]{0,14}$/i.test(t.slice(0, i));
  const one = (list) => { const l = list.filter((m) => !m.promo || m.promo === 'Q'); return l.length === 1 ? l[0] : null; };     // two pieces can go there and it doesn't say which: unclear
  const add = (i, m) => { if (m && !not(i)) found.push([i, m]); };
  for (const x of t.matchAll(/(?<![\w-])(?:([o0]-[o0]-[o0]|castles? (?:long|queen ?side)|(?:long|queen ?side) castles?)|([o0]-[o0]|castles?(?! (?:to|takes|on|x)\b)(?: (?:short|king ?side))?|(?:short|king ?side) castles?))(?![\w-])/gi)) add(x.index, legal.find((m) => m.castle === (x[1] ? 'Q' : 'K')));
  for (const x of t.matchAll(/(?<![\w.])([a-h][1-8]) ?(?:-|to|x|takes)? ?([a-h][1-8])([qrbn])?(?!\w)/gi)) { const l = legal.filter((m) => m.from === sq(x[1].toLowerCase()) && m.to === sq(x[2].toLowerCase())); add(x.index, x[3] ? l.find((m) => m.promo === x[3].toUpperCase()) : one(l)); }
  for (const x of t.matchAll(/\b(king|queen|rook|castle|bishop|knight|night|horsey|horse|pawn)s?\s+(?:(?:to|takes|x|on|goes to|captures)\s+)?([a-h][1-8])(?!\w)/gi)) { const p = NAMES[x[1].toLowerCase()] || 'P', to = sq(x[2].toLowerCase()); add(x.index, one(legal.filter((m) => m.to === to && st.board[m.from][1] === p))); }
  for (const x of t.matchAll(/(?<![\w.])([kqrbn])?([a-h])?([1-8])?x?([a-h][1-8])(?:=?([qrbn]))?[+#]?(?!\w)/gi)) {
    const [, P, f, r, to, pr] = x, T = sq(to.toLowerCase()), hit = (p, ff) => { const l = legal.filter((m) => m.to === T && st.board[m.from][1] === p && (!ff || FILES[m.from % 8] === ff.toLowerCase()) && (!r || 8 - Math.floor(m.from / 8) === +r)); return pr ? l.find((m) => m.promo === pr.toUpperCase()) || null : one(l); };
    if (!P && !f && to === 'b4' && words > 4) continue;                                                       // "b4" in a sentence usually means "before"
    if (P === 'b') { const pawn = !f && hit('P', 'b'); add(x.index, pawn || hit('B', f)); }                    // "bxc4": a pawn from the b-file, else the bishop
    else add(x.index, hit(P ? P.toUpperCase() : 'P', f));
  }
  found.sort((a, b) => a[0] - b[0]);
  return found.length ? found[0][1] : null;
}
// comments: [{ text, who, likes }]; one vote each (a person's last comment counts), most asked for first, then most liked, then first asked
function tally(comments, st) {
  const legal = Chess.legalMoves(st), by = new Map(), last = new Map(); let unclear = 0, k = 0;
  for (const c of comments) { const m = moveIn(c.text, st, legal); if (!m) { if (String(c.text || '').trim()) unclear++; continue; } last.set(c.who ? 'u:' + c.who : 'n:' + k++, { m, likes: +c.likes || 0 }); }
  for (const { m, likes } of last.values()) { const san = Chess.notate(st, m), v = by.get(san) || { san, from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}), n: 0, likes: 0 }; v.n++; v.likes += likes; by.set(san, v); }
  return { votes: [...by.values()].sort((a, b) => b.n - a.n || b.likes - a.likes), total: last.size, unclear };
}

module.exports = function crowd({ store, fail }) {
  const KEY = 'crowd', IG = 'https://graph.instagram.com/', DAY = 86400e3;
  const same = (m, x) => m.from === +x.from && m.to === +x.to && (m.promo || null) === (x.promo || null);
  const replay = (hist) => { let st = Chess.initial(); for (const h of hist) { const m = Chess.legalMoves(st).find((x) => same(x, h)); if (!m) fail(500, 'This game could not be replayed.'); st = Chess.apply(st, m); } return st; };
  const slim = (m) => ({ from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}) });
  const over = (st) => { const s = Chess.status(st); return s.over || !Chess.legalMoves(st).length ? s : null; };
  async function save(cur, next) { next.v = ((cur && cur.v) || 0) + 1; if (!(cur ? await store.cas(KEY, next, cur.v) : await store.create(KEY, next))) fail(409, 'The game changed in another tab. Reload the page.'); return next; }
  const need = async () => (await store.get(KEY)) || fail(404, 'Start a game first.');
  const view = (d) => (d ? { no: d.no, day: d.days.length + 1, hist: d.hist, days: d.days, st: replay(d.hist), over: over(replay(d.hist)), ig: !!process.env.INSTAGRAM_TOKEN } : { none: true, ig: !!process.env.INSTAGRAM_TOKEN });

  // ---------- Instagram: the comments on the owner's own reel (a Creator or Business account) ----------
  // The token lasts 60 days; it is renewed once a week and the new one kept beside a mark of the one in the settings, so a new setting always wins.
  async function token() {
    const env = String(process.env.INSTAGRAM_TOKEN || '').trim(); if (!env) fail(400, 'Instagram is not connected. Paste the comments instead.');
    const mark = require('crypto').createHash('sha256').update(env).digest('hex').slice(0, 16), kept = await store.get('crowdig').catch(() => null), cur = kept && kept.mark === mark ? kept : { mark, t: env, at: 0 };
    if (Date.now() - cur.at < 7 * DAY) return cur.t;
    const r = await fetch(`${IG}refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(cur.t)}`, { signal: AbortSignal.timeout(8000) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (r && r.access_token) { await store.set('crowdig', { mark, t: r.access_token, at: Date.now() }).catch(() => {}); return r.access_token; }
    return cur.t;                                                          // too new to renew, or Instagram is down: the old one may still work
  }
  async function ig(path, params, t) {
    let r, j; try { r = await fetch(`${IG}${path}?${new URLSearchParams({ ...params, access_token: t })}`, { signal: AbortSignal.timeout(8000) }); j = await r.json(); } catch { fail(502, 'Instagram did not answer. Try again, or paste the comments.'); }
    if (!r.ok || j.error) fail(502, `Instagram said no${j.error && j.error.message ? `: ${String(j.error.message).slice(0, 160)}` : ''}. Paste the comments instead.`);
    return j;
  }
  const tagOf = (d) => `game ${d.no}, day ${d.days.length + 1}`;            // in the caption the clip maker writes: how the right reel is found
  async function findReel(d, t) {
    const list = (await ig('me/media', { fields: 'id,caption,permalink,comments_count', limit: '30' }, t)).data || [];
    const tag = new RegExp(`game ${d.no}, day ${d.days.length + 1}(?!\\d)`, 'i'), reel = list.find((m) => tag.test(m.caption || ''));
    return reel || null;
  }
  async function comments(d) {
    const t = await token(), reel = await findReel(d, t);
    if (!reel) fail(404, `Could not find the reel on Instagram. Its caption needs "${tagOf(d)}" in it (the clip maker writes it). Or paste the comments.`);
    const out = []; let after = '';
    for (let i = 0; i < 20; i++) {                                         // up to 1,000 comments, oldest last
      const r = await ig(`${encodeURIComponent(reel.id)}/comments`, { fields: 'text,username,like_count,timestamp', limit: '50', ...(after ? { after } : {}) }, t);
      out.push(...(r.data || []).map((c) => ({ text: c.text, who: c.username || '', likes: c.like_count, at: Date.parse(c.timestamp) || 0 })));
      after = r.paging && r.paging.cursors && r.paging.next ? r.paging.cursors.after : ''; if (!after) break;
    }
    if (!out.length && reel.comments_count > 0) fail(502, `Instagram says the reel has ${reel.comments_count} comments but did not hand them over. Paste them instead.`);
    return { list: out.sort((a, b) => a.at - b.at), link: reel.permalink || '' };
  }

  return {
    moveIn, tally, igToken: token,
    async admin(body) {
      const op = String(body.op || '');
      if (!op) return view(await store.get(KEY));
      if (op === 'new') { const cur = await store.get(KEY); return view(await save(cur, { no: ((cur && cur.no) || 0) + 1, at: Date.now(), hist: [], days: [] })); }
      const d = await need(), st = replay(d.hist);
      if (op === 'undo') { const last = d.days[d.days.length - 1]; if (!last) fail(400, 'There is no day to take back.'); return view(await save(d, { ...d, hist: d.hist.slice(0, last.k), days: d.days.slice(0, -1) })); }
      if (op === 'posted') return { posted: !!(await findReel(d, await token())) };     // is the current day's reel up? (automatic posting)
      if (over(st)) fail(400, 'This game is over. Start a new one.');
      if (op === 'count') {
        if (body.ig) { const c = await comments(d); return { ...tally(c.list, st), read: c.list.length, link: c.link }; }
        const list = String(body.text || '').split('\n').map((text) => ({ text })); return { ...tally(list, st), read: list.filter((x) => x.text.trim()).length };
      }
      if (op === 'play') {                                                  // the vote, its winner and the computer's answer, as one step
        if (+body.at !== d.hist.length) fail(409, 'The game changed in another tab. Reload the page.');
        const legal = Chess.legalMoves(st), all = (Array.isArray(body.votes) ? body.votes : []).slice(0, 80).map((v) => { const m = legal.find((x) => same(x, v || {})), n = Math.floor(+(v && v.n)); return m && n > 0 && n < 1e6 ? { san: Chess.notate(st, m), ...slim(m), n } : null; }).filter(Boolean);
        if (!all.length) fail(400, 'No votes to play.');
        const top = all[0]; if (all.some((v) => v.n > top.n)) fail(400, 'The first move must be the most requested one.');
        const st2 = Chess.apply(st, legal.find((m) => same(m, top))), hist = [...d.hist, slim(top)];
        if (!over(st2)) { const re = Chess.legalMoves(st2).find((m) => same(m, body.reply || {})); if (!re) fail(400, 'The computer has no move there.'); hist.push(slim(re)); }
        const total = all.reduce((s, v) => s + v.n, 0), votes = all.slice(0, 4);
        return view(await save(d, { ...d, hist, days: [...d.days, { day: d.days.length + 2, k: d.hist.length, votes, others: total - votes.reduce((s, v) => s + v.n, 0), total, at: Date.now() }] }));
      }
      fail(400, 'Unknown step.');
    },
  };
};
module.exports.moveIn = moveIn; module.exports.tally = tally;
