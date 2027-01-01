// A server's last seven days, from its players' own archive rows (games:<name>): the owner's weekly results card (public/srvweek.js) and when
// each player last played. Pure. Private-room games are left out: they are nobody else's business.
const DAY = 86400e3, UPSET = 50;                                               // rating points between them before a win is an upset
// names[i]'s rows are lists[i]; banned: names that can't be on the card
function week(names, lists, now, banned = new Set()) {
  const from = now - 7 * DAY, ids = new Set(), players = {}, on = []; let upset = null;
  names.forEach((name, i) => {
    const rows = (Array.isArray(lists[i]) ? lists[i] : []).filter((x) => x && x.at && !x.priv), p = players[name] = { n: 0, last: rows.reduce((a, x) => Math.max(a, x.at), 0) }, s = { name, w: 0, l: 0, d: 0 };
    for (const x of rows) {
      if (x.at < from || x.at > now) continue;
      p.n++; ids.add(x.id || `${x.code}:${x.at}`); s[x.result === 'win' ? 'w' : x.result === 'draw' ? 'd' : 'l']++;
      const gap = x.result === 'win' && x.rated && x.before != null ? x.oppRating - x.before : 0;
      if (gap >= UPSET && !banned.has(name) && (!upset || gap > upset.gap)) upset = { name, opp: x.opp, gap };
    }
    if (p.n && !banned.has(name)) on.push(s);
  });
  const best = on.filter((s) => s.w).sort((a, b) => b.w - a.w || a.l - b.l || a.name.localeCompare(b.name))[0] || null;
  const busy = on.map((s) => ({ name: s.name, n: s.w + s.l + s.d })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))[0] || null;
  return { from, to: now, games: ids.size, active: Object.values(players).filter((p) => p.n).length, best, busy, upset, players };
}
module.exports = { week };
