// Comments vs the computer: one game where the comments on yesterday's reel choose the move. The admin page counts the moves people
// asked for (read from Instagram, or pasted), plays the most requested one, the computer answers, and the clip maker makes the
// "Day N" reel with the vote (public/clips.js 'crowd'). One shared document:
//   "crowd" = { v, no game number, at, hist [{from,to,promo}], days [{ day, votes: [{san,from,to,promo,n,l}], others, total, at, k moves before, abc }], abc }
// abc = { at: moves before, m: [{from,to,promo}] }: the moves marked A, B and C on the current reel. A comment can say the letter or write any move (l: its letter).
// A day nobody picked a move has no votes: the computer chose for them, so the game goes on by itself.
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
// the letter a comment picks when it writes no move: "B", "bbb 🔥", "option a", "B for sure", "I say C". 0, 1, 2 or -1
function letterIn(text) {
  const t = String(text || '').replace(/[@#][\w.]+/g, ' ').trim();
  const whole = /^\W*(?:(?:option|move|pick|play|vote|choose|go(?: with| for)?|its|it['’]?s|i(?:['’]d)? (?:say|pick|think|vote|choose)|definitely|def|probably|obviously)\s+)*([abc])\1*\W*$/i.exec(t)
    || /^\W*([abc])(?:\s*[,.!:)]|\s+(?:for|because|cause|cuz|is|all|obviously|definitely|easy|100)\b)/i.exec(t);
  if (whole) return 'abc'.indexOf(whole[1].toLowerCase());
  if (/\b(don['’]?t|not|never|avoid)\b/i.test(t)) return -1;
  const caps = new Set([...t.matchAll(/(?<![\w'’-])(?:[BC](?![\w'’-])|A(?=\W*$))/g)].map((x) => x[0]));      // "A" inside a sentence is usually just the word
  return caps.size === 1 ? 'ABC'.indexOf([...caps][0]) : -1;
}
// comments: [{ text, who, likes }]; one vote each (a person's last comment counts), most asked for first, then most liked, then first asked
function tally(comments, st, abc = []) {
  const legal = Chess.legalMoves(st), by = new Map(), last = new Map(); let unclear = 0, k = 0;
  for (const c of comments) { const m = moveIn(c.text, st, legal) || abc[letterIn(c.text)]; if (!m) { if (String(c.text || '').trim()) unclear++; continue; } last.set(c.who ? 'u:' + c.who : 'n:' + k++, { m, likes: +c.likes || 0 }); }
  for (const { m, likes } of last.values()) { const san = Chess.notate(st, m), v = by.get(san) || { san, from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}), n: 0, likes: 0 }; v.n++; v.likes += likes; by.set(san, v); }
  return { votes: [...by.values()].sort((a, b) => b.n - a.n || b.likes - a.likes), total: last.size, unclear };
}

module.exports = function crowd({ store, fail }) {
  const KEY = 'crowd', IG = 'https://graph.facebook.com/v27.0/';
  const same = (m, x) => m.from === +x.from && m.to === +x.to && (m.promo || null) === (x.promo || null);
  const replay = (hist) => { let st = Chess.initial(); for (const h of hist) { const m = Chess.legalMoves(st).find((x) => same(x, h)); if (!m) fail(500, 'This game could not be replayed.'); st = Chess.apply(st, m); } return st; };
  const slim = (m) => ({ from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}) });
  const picks = (d, st) => (d.abc && d.abc.at === d.hist.length ? d.abc.m.map((x) => Chess.legalMoves(st).find((m) => same(m, x))).filter(Boolean) : []);   // this day's A, B and C
  const letter = (list, m) => { const i = list.findIndex((x) => same(x, m)); return i < 0 ? {} : { l: 'ABC'[i] }; };
  const over = (st) => { const s = Chess.status(st); return s.over || !Chess.legalMoves(st).length ? s : null; };
  async function save(cur, next) { next.v = ((cur && cur.v) || 0) + 1; if (!(cur ? await store.cas(KEY, next, cur.v) : await store.create(KEY, next))) fail(409, 'The game changed in another tab. Reload the page.'); return next; }
  const need = async () => (await store.get(KEY)) || fail(404, 'Start a game first.');
  const view = (d) => (d ? { abc: picks(d, replay(d.hist)).map((m) => ({ san: Chess.notate(replay(d.hist), m), ...slim(m) })), no: d.no, day: d.days.length + 1, hist: d.hist, days: d.days, st: replay(d.hist), over: over(replay(d.hist)), ig: !!process.env.INSTAGRAM_TOKEN } : { none: true, ig: !!process.env.INSTAGRAM_TOKEN });

  // ---------- Instagram: the comments on the owner's own reel (a Creator or Business account) ----------
  // A Unified login token (Meta's setup for new apps). It lasts as long as its configuration there says; an expired one is replaced by hand.
  async function token() { return String(process.env.INSTAGRAM_TOKEN || '').trim() || fail(400, 'Instagram is not connected. Paste the comments instead.'); }
  async function ig(path, params, t) {
    let r, j; try { r = await fetch(`${IG}${path}?${new URLSearchParams({ ...params, access_token: t })}`, { signal: AbortSignal.timeout(8000) }); j = await r.json(); } catch { fail(502, 'Instagram did not answer. Try again, or paste the comments.'); }
    if (!r.ok || j.error) fail(502, `Instagram said no${j.error && j.error.message ? `: ${String(j.error.message).slice(0, 160)}` : ''}. Paste the comments instead.`);
    return j;
  }
  const tagOf = (d) => `game ${d.no}, day ${d.days.length + 1}`;            // in the caption the clip maker writes: how the right reel is found
  async function findReel(d, t) {
    const me = ((await ig('me/assigned_instagram_accounts', { fields: 'id' }, t)).data || [])[0]; if (!me) fail(502, 'The Instagram token has no Instagram account. Make a new one, or paste the comments instead.');
    const list = (await ig(`${encodeURIComponent(me.id)}/media`, { fields: 'id,caption,permalink,comments_count,timestamp', limit: '30' }, t)).data || [];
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
      if (op === 'undo') { const last = d.days[d.days.length - 1]; if (!last) fail(400, 'There is no day to take back.'); return view(await save(d, { ...d, hist: d.hist.slice(0, last.k), days: d.days.slice(0, -1), abc: last.abc || null })); }
      if (op === 'posted') { const r = await findReel(d, await token()); return { posted: !!r, at: (r && Date.parse(r.timestamp)) || 0 }; }     // is the current day's reel up? (automatic posting)
      if (over(st)) fail(400, 'This game is over. Start a new one.');
      const abc = picks(d, st), count = (list) => { const c = tally(list, st, abc); return { ...c, votes: c.votes.map((v) => ({ ...v, ...letter(abc, v) })) }; };
      if (op === 'abc') {                                                   // the choices for this day's reel: set once, so a reel made again shows the same letters
        if (+body.at !== d.hist.length) fail(409, 'The game changed in another tab. Reload the page.');
        if (abc.length) return view(d);
        const legal = Chess.legalMoves(st), m = (Array.isArray(body.moves) ? body.moves : []).slice(0, 3).map((x) => legal.find((y) => same(y, x || {})));
        if (m.length < 2 || m.some((x, i) => !x || m.indexOf(x) !== i)) fail(400, 'Those are not moves to choose from.');
        return view(await save(d, { ...d, abc: { at: d.hist.length, m: m.map(slim) } }));
      }
      if (op === 'count') {
        if (body.ig) { const c = await comments(d); return { ...count(c.list), read: c.list.length, link: c.link }; }
        const list = String(body.text || '').split('\n').map((text) => ({ text })); return { ...count(list), read: list.filter((x) => x.text.trim()).length };
      }
      if (op === 'play') {                                                  // the vote, its winner and the computer's answer, as one step
        if (+body.at !== d.hist.length) fail(409, 'The game changed in another tab. Reload the page.');
        const legal = Chess.legalMoves(st), all = (Array.isArray(body.votes) ? body.votes : []).slice(0, 80).map((v) => { const m = legal.find((x) => same(x, v || {})), n = Math.floor(+(v && v.n)); return m && n > 0 && n < 1e6 ? { san: Chess.notate(st, m), ...slim(m), n, ...letter(abc, m) } : null; }).filter(Boolean);
        const own = body.quiet && !all.length ? legal.find((x) => same(x, body.quiet)) : null;       // nobody picked a move: the computer's choice for them
        if (!all.length && !own) fail(400, 'No votes to play.');
        const top = all[0] || slim(own); if (all.some((v) => v.n > top.n)) fail(400, 'The first move must be the most requested one.');
        const st2 = Chess.apply(st, legal.find((m) => same(m, top))), hist = [...d.hist, slim(top)];
        if (!over(st2)) { const re = Chess.legalMoves(st2).find((m) => same(m, body.reply || {})); if (!re) fail(400, 'The computer has no move there.'); hist.push(slim(re)); }
        const total = all.reduce((s, v) => s + v.n, 0), votes = all.slice(0, 4);
        return view(await save(d, { ...d, hist, days: [...d.days, { day: d.days.length + 2, k: d.hist.length, votes, others: total - votes.reduce((s, v) => s + v.n, 0), total, at: Date.now(), ...(abc.length ? { abc: d.abc } : {}) }] }));
      }
      fail(400, 'Unknown step.');
    },
  };
};
module.exports.moveIn = moveIn; module.exports.tally = tally; module.exports.letterIn = letterIn;
