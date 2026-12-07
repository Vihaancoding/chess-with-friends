// STREAK SHOWDOWN: two players on the same active win streak (3+) settle it head to head. Pure: the server keeps the record
// ({ hot: { [lname]: { name, cur, ts } }, list: [showdown] }) and calls these after every counted game.
//   showdown: { id, a, b, n, crown, at, status: 'on' | 'won' | 'draw' | 'off', winner, loser, game, code, endAt }
// A showdown starts when a finished game leaves a player on the same streak as someone else on the hot list (the one who got
// there first is their opponent). It is settled by the two playing each other (won, or a draw: both streaks end), and called
// off quietly when either plays someone else first. A tie for the top streak (at least the crown's minimum) is a crown showdown.
const MIN = 3;
const KEEP = 30;
const lc = (s) => String(s || '').toLowerCase();
const pairId = (a, b, n) => [lc(a), lc(b)].sort().join('~') + ':' + n;

// game: { id, code, w, b, result: 'w' | 'b' | 'draw', private }, docs: { w, b } (streak records after the game), crownMin
function apply(state, game, docs, now, crownMin = 5) {
  const s = { hot: { ...(state.hot || {}) }, list: (state.list || []).map((x) => ({ ...x })) }, events = [];   // copies: the caller's record is never changed
  const names = { w: game.w, b: game.b };
  // 1. the hot list: who is on a streak now
  for (const c of ['w', 'b']) {
    const d = docs[c], k = lc(names[c]);
    if (d && d.cur >= MIN) s.hot[k] = { name: names[c], cur: d.cur, ts: now }; else delete s.hot[k];
  }
  // 2. showdowns this game settles or calls off
  for (const sd of s.list) {
    if (sd.status !== 'on') continue;
    const inA = [lc(sd.a), lc(sd.b)];
    const mine = inA.includes(lc(game.w)), theirs = inA.includes(lc(game.b));
    if (!mine && !theirs) continue;
    if (mine && theirs && !game.private) {
      sd.endAt = now; sd.game = game.id; sd.code = game.code || null;
      if (game.result === 'draw') { sd.status = 'draw'; }
      else { const win = game.result, lose = win === 'w' ? 'b' : 'w'; sd.status = 'won'; sd.winner = names[win]; sd.loser = names[lose]; sd.now = docs[win] ? docs[win].cur : sd.n + 1; }
      events.push({ type: 'end', sd: { ...sd } });
    } else { sd.status = 'off'; sd.endAt = now; }                          // one of them played someone else (or privately): over
  }
  // 3. new showdowns: a player of this game now level with someone already on that streak
  for (const c of ['w', 'b']) {
    const me = s.hot[lc(names[c])]; if (!me) continue;
    if (s.list.some((x) => x.status === 'on' && [lc(x.a), lc(x.b)].includes(lc(me.name)))) continue;          // one showdown at a time
    const other = Object.values(s.hot).filter((h) => lc(h.name) !== lc(me.name) && h.cur === me.cur && lc(h.name) !== lc(names[c === 'w' ? 'b' : 'w'])
      && !s.list.some((x) => x.status === 'on' && [lc(x.a), lc(x.b)].includes(lc(h.name)))).sort((x, y) => x.ts - y.ts)[0];
    if (!other) continue;
    const id = pairId(other.name, me.name, me.cur);
    if (s.list.some((x) => x.id === id)) continue;                         // this pair at this length was already a showdown
    const top = Math.max(0, ...Object.values(s.hot).map((h) => h.cur));
    const sd = { id, a: other.name, b: me.name, n: me.cur, crown: me.cur === top && me.cur >= crownMin, at: now, status: 'on' };
    s.list.unshift(sd);
    events.push({ type: 'start', sd: { ...sd } });
  }
  s.list = s.list.slice(0, KEEP);
  return { state: s, events };
}

// what to say (every line is true of the record)
function copy(ev) {
  const sd = ev.sd;
  if (ev.type === 'start') return sd.crown
    ? { head: 'CROWN SHOWDOWN.', text: `${sd.a} and ${sd.b} are tied for the crown at ${sd.n} wins in a row. Only one of them keeps it.` }
    : { head: 'STREAK SHOWDOWN.', text: `${sd.a} and ${sd.b} are both on ${sd.n} wins in a row. One of them is going down.` };
  if (sd.status === 'draw') return { head: 'THE SHOWDOWN IS A DRAW.', text: `${sd.a} and ${sd.b} drew. Both ${sd.n}-game streaks are over.` };
  return { head: sd.crown ? 'THE CROWN IS SETTLED.' : 'SHOWDOWN SETTLED.', text: `${sd.winner} beat ${sd.loser} and is now on ${sd.now} wins in a row. ${sd.loser}'s ${sd.n}-game streak is over.` };
}

module.exports = { MIN, KEEP, apply, copy, pairId };
