// YEAR WRAPPED: one player's finished games in one calendar year, boiled down to a few fun numbers.
// Pure: takes the archive rows (archiveRow in lib/app.js) and returns plain numbers and words. No I/O.
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function build(rows, year) {
  const start = Date.UTC(year, 0, 1), end = Date.UTC(year + 1, 0, 1);
  const games = (rows || []).filter((g) => g && g.id && g.at >= start && g.at < end).sort((a, b) => a.at - b.at);
  const out = { year, games: games.length, wins: 0, losses: 0, draws: 0, rated: 0, moves: 0, bestStreak: 0, worstSlump: 0, fastest: null, bigWin: null, longest: null, opening: null, cat: null, month: null, rival: null, how: null, weekday: null };
  if (!games.length) return out;

  const tally = (pick) => {
    const m = new Map();
    for (const g of games) { const k = pick(g); if (k) m.set(k, (m.get(k) || 0) + 1); }
    let best = null;
    for (const [k, n] of m) if (!best || n > best.n) best = { name: k, n };
    return best;
  };

  let run = 0, lose = 0;
  const h2h = new Map(), how = { checkmate: 0, timeout: 0, resign: 0 };
  for (const g of games) {
    if (g.result === 'win') { out.wins++; run++; lose = 0; out.bestStreak = Math.max(out.bestStreak, run); if (!out.bigWin || (g.oppRating || 0) > out.bigWin.rating) out.bigWin = { opp: g.opp, rating: g.oppRating || 0 }; }
    else { run = 0; if (g.result === 'loss') { out.losses++; lose++; out.worstSlump = Math.max(out.worstSlump, lose); } else out.draws++; }
    if (g.result === 'win' && g.reason === 'checkmate') how.checkmate++;
    if (g.result === 'win' && g.reason === 'timeout') how.timeout++;
    if (g.result === 'win' && g.reason === 'resignation') how.resign++;
    if (g.result === 'win' && g.moves && (!out.fastest || g.moves < out.fastest.moves)) out.fastest = { opp: g.opp, moves: g.moves };
    const h = h2h.get(g.opp) || { name: g.opp, n: 0, w: 0, l: 0, d: 0 };
    h.n++; h[g.result === 'win' ? 'w' : g.result === 'loss' ? 'l' : 'd']++; h2h.set(g.opp, h);
    if (g.rated) out.rated++;
    out.moves += g.moves || 0;
    if (!out.longest || (g.moves || 0) > out.longest.moves) out.longest = { opp: g.opp, moves: g.moves || 0 };
  }
  out.how = how;
  // the niche ones: the cursed opening (most losses with it), the marathon day (most games on one date), draws by repetition
  const cursed = new Map(), played = new Map(), perDay = new Map();
  for (const g of games) {
    const op = (typeof g.op === 'string' ? g.op : g.op && g.op.name) || null;
    if (op) played.set(op, (played.get(op) || 0) + 1);
    if (op && g.result === 'loss') cursed.set(op, (cursed.get(op) || 0) + 1);
    const day = new Date(g.at).toISOString().slice(0, 10);
    perDay.set(day, (perDay.get(day) || 0) + 1);
    if (g.reason === 'threefold repetition') out.repeats = (out.repeats || 0) + 1;
  }
  let worst = null;
  for (const [name, n] of cursed) if (!worst || n > worst.losses) worst = { name, losses: n, of: played.get(name) };
  out.cursed = worst && worst.losses >= 2 ? worst : null;
  let day = null;
  for (const [date, n] of perDay) if (!day || n > day.n) day = { date, n };
  out.marathonDay = day && day.n >= 3 ? { date: day.date, n: day.n } : null;
  let rival = null;
  for (const h of h2h.values()) if (!rival || h.n > rival.n || (h.n === rival.n && h.name < rival.name)) rival = h;
  out.rival = rival;
  out.weekday = tally((g) => DAYS[new Date(g.at).getUTCDay()]);

  const op = tally((g) => (typeof g.op === 'string' ? g.op : g.op && g.op.name) || null);
  out.opening = op ? { name: op.name, n: op.n } : null;
  const cat = tally((g) => (typeof g.cat === 'string' ? g.cat : null));
  out.cat = cat ? { name: cat.name, n: cat.n } : null;
  const mo = tally((g) => MONTHS[new Date(g.at).getUTCMonth()]);
  out.month = mo ? { name: mo.name, n: mo.n } : null;

  const rate = out.wins / games.length;
  out.title = rate >= 0.6 ? 'The Menace' : rate >= 0.45 ? 'The Steady Hand' : 'The Brave Underdog';
  if (out.moves / games.length >= 60) out.title = 'The Marathon Player';
  if (out.bestStreak >= 5) out.title = 'The Unstoppable';
  return out;
}

module.exports = { build };
