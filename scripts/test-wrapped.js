// YEAR WRAPPED: the 2026 numbers from one player's archive rows. Run: node scripts/test-wrapped.js
const W = require('../lib/wrapped');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const at = (y, m, d) => Date.UTC(y, m, d, 12);
const g = (id, when, result, extra = {}) => ({ id, at: when, result, moves: 30, opp: 'rival', oppRating: 1000, rated: true, cat: 'blitz', op: 'Sicilian Defense', ...extra });

console.log('the year');
let r = W.build([], 2026);
ok('no games: zero everything and no title', r.games === 0 && r.wins === 0 && r.title === undefined, r);

const rows = [
  g('a', at(2025, 11, 31), 'win'),                       // last year: left out
  g('b', at(2026, 0, 5), 'win', { oppRating: 1500, opp: 'bigfish' }),
  g('c', at(2026, 0, 6), 'win'),
  g('d', at(2026, 0, 7), 'win'),
  g('e', at(2026, 5, 1), 'loss', { moves: 120, op: { name: 'Italian Game' } }),
  g('f', at(2026, 5, 2), 'draw', { rated: false }),
  g('h', at(2027, 0, 1), 'win'),                         // next year: left out
];
r = W.build(rows, 2026);
ok('only 2026 games count', r.games === 5, r);
ok('wins, losses and draws add up', r.wins === 3 && r.losses === 1 && r.draws === 1, r);
ok('longest win streak', r.bestStreak === 3, r);
ok('biggest win is the highest rated beaten opponent', r.bigWin && r.bigWin.opp === 'bigfish' && r.bigWin.rating === 1500, r.bigWin);
ok('rated games only', r.rated === 4, r);
ok('favourite opening (string or object name)', r.opening && r.opening.name === 'Sicilian Defense' && r.opening.n === 4, r.opening);
ok('longest game', r.longest && r.longest.moves === 120 && r.longest.opp === 'rival', r.longest);
ok('busiest month', r.month && r.month.name === 'January' && r.month.n === 3, r.month);
ok('a title is always given', typeof r.title === 'string' && r.title.length > 0, r.title);

const grind = [g('x', at(2026, 2, 1), 'win', { moves: 80 }), g('y', at(2026, 2, 2), 'loss', { moves: 80 })];
ok('long games give the marathon title', W.build(grind, 2026).title === 'The Marathon Player', W.build(grind, 2026).title);

console.log('the niche ones');
const nk = W.build([
  g('p', at(2026, 1, 3), 'loss', { op: 'Ruy Lopez', opp: 'ana' }), g('q', at(2026, 1, 3), 'win', { op: 'Sicilian Defense', opp: 'ana' }),
  g('s', at(2026, 1, 3), 'loss', { op: 'Ruy Lopez', opp: 'bo' }), g('t', at(2026, 1, 4), 'loss', { op: 'Ruy Lopez', opp: 'bo' }),
  g('u', at(2026, 1, 5), 'draw', { op: 'Ruy Lopez', reason: 'threefold repetition', opp: 'bo' }),
], 2026);
ok('most cursed opening: most losses, and how many games it was played in', nk.cursed && nk.cursed.name === 'Ruy Lopez' && nk.cursed.losses === 3 && nk.cursed.of === 4, nk.cursed);
ok('marathon day is the date with the most games', nk.marathonDay && nk.marathonDay.date === '2026-02-03' && nk.marathonDay.n === 3, nk.marathonDay);
ok('threefold repetitions are counted', nk.repeats === 1, nk.repeats);
ok('rival is the most-played opponent (ties by name)', nk.rival && nk.rival.name === 'bo' && nk.rival.n === 3 && nk.rival.w === 0, nk.rival);

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
