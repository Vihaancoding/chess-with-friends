// Time the server itself was down is given back to the player whose clock was running.
// While a timed game is being played, server.js saves "I am alive" every BEAT_MS. After a restart, the first request
// compares that with the time now: a gap means the server was down in the middle of play. Every room read from the
// database afterwards has the part of the gap its clock ran through taken off, once (clock.og marks it as done).
// Nothing is given back when no clock was running (the last mark says idle) or when only one player's own internet failed.
// Only for the long-running server (server.js, as on Render): on serverless hosts there is no process that could be down.
const store = require('./store');
const KEY = 'alive', BEAT_MS = +process.env.OUTAGE_BEAT_MS || 10e3, MIN = BEAT_MS * 1.3, MAX = 30 * 60e3, KEEP = 5;
let list = [], wrote = 0, idle = true, going = null, done = false, tries = 0, again = 0;
const running = new Map();                                                  // game code -> when the clock now running reaches zero
const until = () => Math.max(0, ...running.values());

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
  if (!a || a.idle) return;
  if (a.until > now) running.set('', a.until);                              // games from before the restart that nobody has opened again yet
  if (!(now - a.ts > MIN && now - a.ts < MAX)) return save(now, until() <= now);   // no outage, but the old mark must not be compared with again
  list.push({ from: a.ts, to: now });
  console.log(`server was down for ${Math.round((now - a.ts) / 1000)}s during play: that time is given back on the clocks`);
  await save(now, until() <= now);                                          // a second restart must still know about this one
}
async function save(now, quiet = false) { wrote = now; idle = quiet; await store.inServer('1', () => store.set(KEY, { ts: now, idle: quiet, until: until(), out: list })); }
// before the first request is answered; if the database can't be reached, later requests try again (at most every 10 s)
exports.ready = () => {
  if (done || (!going && Date.now() < again)) return null;
  if (!going) going = check().then(() => { done = true; }, (e) => { going = null; again = Date.now() + Math.min(10e3, 1000 * tries++); console.error('outage check failed:', e.message); });
  return going;
};
// every game that is read or written passes here: is its clock running, and until when? (its players may well be on another page)
exports.seen = (room) => {
  if (!playing(room)) { running.delete(room.code); return; }
  running.set(room.code, room.clock.ts + room.clock[room.state.turn]);
};
exports.tick = async () => {
  const now = Date.now();
  for (const [k, t] of running) if (t <= now) running.delete(k);
  if (running.size) { if (now - wrote >= BEAT_MS * 0.9) await save(now); } else if (!idle) await save(now, true);
};
exports.start = () => setInterval(() => { if (done) exports.tick().catch(() => {}); }, Math.min(BEAT_MS, 2000)).unref();
