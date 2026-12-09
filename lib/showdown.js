// STREAK SHOWDOWN: two players on the same active win streak (3+) settle it head to head. Pure: the server keeps the record
// ({ hot: { [lname]: { name, cur, ts } }, list: [showdown] }) and calls these after every counted game.
//   showdown: { id, a, b, n, crown, at, status: 'on' | 'won' | 'draw' | 'off', winner, loser, game, code, endAt }
// A showdown starts when a finished game leaves a player on the same streak as someone else on the hot list (the one who got
// there first is their opponent). It is settled by the two playing each other (won, or a draw: both streaks end), and called
// off quietly when either plays someone else first. A tie for the top streak (at least the crown's minimum) is a crown showdown.
const MIN = 3;
const INVITE_MS = 24 * 3600e3;                                      // an invitation not accepted by both within a day lapses
const live = (x, now) => x.status === 'on' || (x.status === 'invite' && now < (x.exp || 0));
const KEEP = 30;
const lc = (s) => String(s || '').toLowerCase();
const pairId = (a, b, n) => [lc(a), lc(b)].sort().join('~') + ':' + n;

// game: { id, code, w, b, result: 'w' | 'b' | 'draw', private }, docs: { w, b } (streak records after the game), crownMin
function apply(state, game, docs, now, crownMin = 5) {
  const s = expire({ hot: { ...(state.hot || {}) }, list: (state.list || []).map((x) => ({ ...x })) }, now), events = [];   // copies: the caller's record is never changed
  const names = { w: game.w, b: game.b };
  // 1. the hot list: who is on a streak now
  for (const c of ['w', 'b']) {
    const d = docs[c], k = lc(names[c]);
    if (d && d.cur >= MIN) s.hot[k] = { name: names[c], cur: d.cur, ts: now }; else delete s.hot[k];
  }
  // 2. showdowns this game settles or calls off
  for (const sd of s.list) {
    if (!live(sd, now)) continue;
    const inA = [lc(sd.a), lc(sd.b)];
    const mine = inA.includes(lc(game.w)), theirs = inA.includes(lc(game.b));
    if (!mine && !theirs) continue;
    if (mine && theirs && !game.private && sd.status === 'on') {
      sd.endAt = now; sd.game = game.id; sd.code = game.code || null;
      if (game.result === 'draw') { sd.status = 'draw'; }
      else { const win = game.result, lose = win === 'w' ? 'b' : 'w'; sd.status = 'won'; sd.winner = names[win]; sd.loser = names[lose]; sd.now = docs[win] ? docs[win].cur : sd.n + 1; }
      events.push({ type: 'end', sd: { ...sd } });
    } else { sd.status = 'off'; sd.endAt = now; }                          // one of them played someone else (or privately), or played before both accepted: over
  }
  // 3. new showdowns: a player of this game now level with someone already on that streak
  for (const c of ['w', 'b']) {
    const me = s.hot[lc(names[c])]; if (!me) continue;
    if (s.list.some((x) => live(x, now) && [lc(x.a), lc(x.b)].includes(lc(me.name)))) continue;          // one showdown at a time
    const other = Object.values(s.hot).filter((h) => lc(h.name) !== lc(me.name) && h.cur === me.cur && lc(h.name) !== lc(names[c === 'w' ? 'b' : 'w'])
      && !s.list.some((x) => live(x, now) && [lc(x.a), lc(x.b)].includes(lc(h.name)))).sort((x, y) => x.ts - y.ts)[0];
    if (!other) continue;
    const id = pairId(other.name, me.name, me.cur);
    if (s.list.some((x) => x.id === id)) continue;                         // this pair at this length was already a showdown
    const top = Math.max(0, ...Object.values(s.hot).map((h) => h.cur));
    const sd = { id, a: other.name, b: me.name, n: me.cur, crown: me.cur === top && me.cur >= crownMin, at: now, status: 'invite', acc: [], exp: now + INVITE_MS };
    s.list.unshift(sd);
    events.push({ type: 'invite', sd: { ...sd } });                       // the two are asked, and the whole site hears the challenge
  }
  s.list = s.list.slice(0, KEEP);
  return { state: s, events };
}

// invitations past their time lapse quietly
function expire(s, now) { for (const x of s.list) if (x.status === 'invite' && now >= (x.exp || 0)) { x.status = 'off'; x.endAt = x.exp; } return s; }
// a player answers their invitation. Both yes: the showdown is on (the server then makes the game and tells everyone).
function answer(state, id, name, yes, now) {
  const s = expire({ hot: { ...(state.hot || {}) }, list: (state.list || []).map((x) => ({ ...x, acc: (x.acc || []).slice() })) }, now);
  const sd = s.list.find((x) => x.id === id);
  if (!sd || ![lc(sd.a), lc(sd.b)].includes(lc(name))) return { state: s, error: 'That showdown is not yours.' };
  if (sd.status !== 'invite') return { state: s, error: sd.status === 'on' ? 'It is already on.' : 'That invitation has ended.' };
  if (!yes) { sd.status = 'off'; sd.endAt = now; sd.declined = name; return { state: s, events: [{ type: 'declined', sd: { ...sd }, by: name }] }; }
  if (!sd.acc.map(lc).includes(lc(name))) sd.acc.push(name);
  if (sd.acc.length < 2) return { state: s, events: [{ type: 'accepted', sd: { ...sd }, by: name }] };
  sd.status = 'on'; sd.onAt = now;
  return { state: s, events: [{ type: 'start', sd: { ...sd } }] };
}

// what to say (every line is true of the record)
function copy(ev) {
  const sd = ev.sd;
  // to everyone: the challenge is out, one side is in, or it is off
  if (ev.public && ev.type === 'invite') return { head: sd.crown ? 'CROWN SHOWDOWN CALLED.' : 'STREAK SHOWDOWN CALLED.', text: `${sd.a} and ${sd.b} are both on ${sd.n} wins in a row${sd.crown ? ', tied for the crown' : ''}. If both accept, they play live.` };
  if (ev.public && ev.type === 'accepted') return { head: 'SHOWDOWN: ONE SIDE IS IN.', text: `${ev.by} accepted the showdown. Waiting on ${lc(ev.by) === lc(sd.a) ? sd.b : sd.a}.` };
  if (ev.public && ev.type === 'declined') return { head: 'SHOWDOWN OFF.', text: `${ev.by} passed on the showdown with ${lc(ev.by) === lc(sd.a) ? sd.b : sd.a}.` };
  if (ev.type === 'invite') return { head: sd.crown ? 'A CROWN SHOWDOWN?' : 'A STREAK SHOWDOWN?', text: `${sd.a} and ${sd.b} are both on ${sd.n} wins in a row${sd.crown ? ', tied for the crown' : ''}.` };
  if (ev.type === 'start') return sd.crown
    ? { head: 'CROWN SHOWDOWN IS LIVE.', text: `${sd.a} vs ${sd.b}, tied for the crown at ${sd.n} wins in a row. Only one of them keeps it.` }
    : { head: 'STREAK SHOWDOWN IS LIVE.', text: `${sd.a} vs ${sd.b}, both on ${sd.n} wins in a row. One of them is going down.` };
  if (sd.status === 'draw') return { head: 'THE SHOWDOWN IS A DRAW.', text: `${sd.a} and ${sd.b} drew. Both ${sd.n}-game streaks are over.` };
  return { head: sd.crown ? 'THE CROWN IS SETTLED.' : 'SHOWDOWN SETTLED.', text: `${sd.winner} beat ${sd.loser} and is now on ${sd.now} wins in a row. ${sd.loser}'s ${sd.n}-game streak is over.` };
}

module.exports = { MIN, KEEP, INVITE_MS, apply, answer, expire, live, copy, pairId };
