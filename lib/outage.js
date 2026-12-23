// Time the server itself was down is given back to the player whose clock was running.
// While a timed game is being played, server.js saves "I am alive" every BEAT_MS. After a restart, the first request
// compares that with the time now: a gap means the server was down in the middle of play. Every room read from the
// database afterwards has the part of the gap its clock ran through taken off, once (clock.og marks it as done).
// Nothing is given back when nobody was playing (the last mark says idle) or when only one player's own internet failed.
const store = require('./store');
const KEY = 'alive', BEAT_MS = +process.env.OUTAGE_BEAT_MS || 10e3, MIN = BEAT_MS * 1.3, MAX = 30 * 60e3, KEEP = 5, PLAYING = 30e3;
let list = [], seen = 0, wrote = 0, idle = true, going = null, done = false, tries = 0;

const playing = (room) => !!(room && room.tc && room.clock && room.clock.ts && !room.paused && !room.endedAt && (room.moves || []).length >= 2);
function credit(room) {
  if (!list.length || !playing(room)) return room;
  for (const o of list) {
    if (o.to <= (room.clock.og || 0) || room.clock.ts >= o.to) continue;
    room.clock.ts += o.to - Math.max(o.from, room.clock.ts); room.clock.og = o.to;
  }
  return room;
}
store.onRead = (key, val) => (/(^|:)room:[^:]+$/.test(key) ? credit(val) : val);

async function check() {
  const a = await store.inServer('1', () => store.get(KEY)), now = Date.now();
  list = ((a && a.out) || []).filter((o) => now - o.to < 86400e3).slice(-KEEP);
  if (!a || a.idle || !(now - a.ts > MIN && now - a.ts < MAX)) return;
  list.push({ from: a.ts, to: now });
  console.log(`server was down for ${Math.round((now - a.ts) / 1000)}s during play: that time is given back on the clocks`);
  await save(now);                                                          // a second restart must still know about this one
}
async function save(now, quiet = false) { wrote = now; idle = quiet; await store.inServer('1', () => store.set(KEY, { ts: now, idle: quiet, out: list })); }
// before the first request is answered; a database that can't be reached is asked again by the next requests, a few times
exports.ready = () => {
  if (done) return null;
  if (!going) going = check().then(() => { done = true; }, (e) => { going = null; if (++tries >= 5) done = true; console.error('outage check failed:', e.message); });
  return going;
};
// a timed game is being played right now
exports.seen = (room) => { if (playing(room)) seen = Date.now(); };
exports.tick = async () => {
  const now = Date.now();
  if (now - seen < PLAYING) { if (now - wrote >= BEAT_MS * 0.9) await save(now); } else if (!idle) await save(now, true);
};
exports.start = () => setInterval(() => { if (done) exports.tick().catch(() => {}); }, Math.min(BEAT_MS, 2000)).unref();
