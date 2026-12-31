// The server's weekly results (lib/srvweek.js). Run: node scripts/test-srvweek.js
const assert = require('assert'), { week } = require('../lib/srvweek'), now = 1e12, H = 3600e3;
const g = (id, h, opp, result, before, oppRating, more) => ({ id, at: now - h * H, opp, result, rated: before != null, before, oppRating, ...more });
const ana = [g('1', 1, 'Ben', 'win', 900, 1200), g('2', 2, 'Cy', 'win', 900, 910), g('3', 3, 'Ben', 'loss', 900, 1200), g('p', 4, 'Cy', 'win', 100, 2000, { priv: 1 }), g('old', 24 * 8, 'Ben', 'win', 100, 1900)];
const ben = [g('1', 1, 'Ana', 'loss', 1200, 900), g('3', 3, 'Ana', 'win', 1200, 900), g('4', 5, 'Cy', 'win', 1200, 910), g('5', 6, 'Cy', 'draw', 1200, 910)], cy = [g('2', 2, 'Ana', 'loss', 910, 900), g('4', 5, 'Ben', 'loss', 910, 1200), g('5', 6, 'Ben', 'draw', 910, 1200)];
const names = ['Ana', 'Ben', 'Cy', 'Dan', 'Eve'], lists = [ana, ben, cy, null, [g('z', 24 * 20, 'Ana', 'win')]], w = week(names, lists, now);
assert.equal(w.games, 5, 'each game once, without private and older ones'); assert.equal(w.active, 3);
assert.deepEqual(w.best, { name: 'Ana', w: 2, l: 1, d: 0 }, 'level on wins and losses: by name'); assert.deepEqual(w.busy, { name: 'Ben', n: 4 });
assert.deepEqual(w.upset, { name: 'Ana', opp: 'Ben', gap: 300 });
assert.deepEqual([w.players.Dan, w.players.Eve.n, w.players.Eve.last], [{ n: 0, last: 0 }, 0, now - 480 * H]);
const b = week(names, lists, now, new Set(['Ana'])); assert.equal(b.best.name, 'Ben'); assert.equal(b.upset, null, 'a banned player is not on the card');
const none = week([], [], now); assert.deepEqual([none.games, none.best, none.busy, none.upset], [0, null, null, null]);
console.log('9 passed, 0 failed');
