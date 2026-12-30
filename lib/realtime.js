// Push events to browsers so opponents see moves immediately instead of waiting for a poll.
//  - "sse":      Server-Sent Events from this process (`node server.js`, so Render too). One connection per browser,
//                topics are added/removed on it without reconnecting.
//  - "none":     no push (serverless hosts); the client polls.
// Browsers can only listen, and only to topics the server allows their account (setAllow, filled in by lib/app.js).
// Supabase Realtime was used here once: its public channels let anyone with the browser's key send and read, so it must not come back
// without private channels and per-user access rules.
// Events are hints: the server state is authoritative and clients resync on any gap.
const crypto = require('crypto');
const store = require('./store');   // topics get the request's server prefix, so pushes never cross servers
const mode = process.env.REALTIME === 'none' || process.env.VERCEL || process.env.SERVERLESS ? 'none' : 'sse';   // REALTIME=none: test the polling fallback
// Every publish also wakes requests waiting in this process for that topic (a game heartbeat held open while the
// browser has no live updates: see roomState in lib/app.js). Not on serverless hosts (Vercel, Netlify: SERVERLESS=1),
// where no process is shared between requests and a held request is billed compute.
const local = new (require('events'))(); local.setMaxListeners(0);
const canWait = !process.env.VERCEL && !process.env.SERVERLESS;
function waitFor(topic0, ms) {
  if (!canWait) return Promise.resolve(false);
  const topic = store.prefix(store.server()) + topic0;
  return new Promise((done) => {
    const on = () => { clearTimeout(t); done(true); };
    const t = setTimeout(() => { local.off(topic, on); done(false); }, ms);
    local.once(topic, on);
  });
}

const TOPIC_RE = /^(srv\w+:)?(room|u|lobby)[:\w-]*$/;
const conns = new Map();   // connId -> { res, topics:Set, gc, name }
const byTopic = new Map(); // topic -> Set<connId>

function publish(topic, event, payload) {
  topic = store.prefix(store.server()) + topic;
  local.emit(topic);
  const msg = JSON.stringify(payload || {});
  if (mode !== 'sse') return Promise.resolve('off');
  const ids = byTopic.get(topic);
  if (ids) { const frame = `event: ${event}\ndata: ${msg}\n\n`; for (const id of ids) { const c = conns.get(id); if (c && c.res) c.res.write(frame); } }
  return Promise.resolve('sse');
}

function addTopic(id, t) { const c = conns.get(id); if (!TOPIC_RE.test(t) || c.topics.size >= 200) return; c.topics.add(t); if (!byTopic.has(t)) byTopic.set(t, new Set()); byTopic.get(t).add(id); }
function delTopic(id, t) { const c = conns.get(id); if (c) c.topics.delete(t); const s = byTopic.get(t); if (s) { s.delete(id); if (!s.size) byTopic.delete(t); } }

// who may listen to what: (req, topics) -> { name, ok: [topics] }; throws when the sign-in is not valid
let allow = async () => ({ name: null, ok: [] });
const setAllow = (fn) => { allow = fn; };
// someone lost access (left a room, was banned, moved server, changed password): stop their pushes. No topic = all of them
function revoke(name, topic0) {
  const topic = topic0 && store.prefix(store.server()) + topic0, n = String(name).toLowerCase();
  for (const [id, c] of conns) if (c.name === n) for (const t of topic ? [topic] : [...c.topics]) delTopic(id, t);
}

// GET  /api/events?conn=ID                -> the stream. It carries nothing until topics are added (reconnecting with the same conn keeps them)
// POST /api/events?conn=ID&add=a&remove=b -> change topics on the open stream, signed in like any other request; answers { ok: [topics added] }
async function sseHandler(req, res) {
  const q = new URL(req.url, 'http://x').searchParams;
  if (mode !== 'sse') { res.writeHead(404); return res.end(); }
  const id = (q.get('conn') || crypto.randomUUID()).slice(0, 40);
  const list = (k) => (q.get(k) || '').split(',').filter(Boolean).slice(0, 200);
  let who = null;
  if (req.method === 'POST') {
    try { who = await allow(req, list('add').filter((t) => TOPIC_RE.test(t))); }
    catch (e) { const code = e && e.code >= 400 && e.code < 500 ? e.code : 503; res.writeHead(code, { 'Content-Type': 'application/json' }); return res.end('{"ok":[]}'); }
  }
  if (!conns.has(id)) conns.set(id, { res: null, topics: new Set(), gc: null, name: null });
  const c = conns.get(id);
  const drop = () => { for (const t of [...c.topics]) delTopic(id, t); if (conns.get(id) === c) conns.delete(id); };
  if (who) {
    const n = String(who.name).toLowerCase();
    if (c.name !== n) { for (const t of [...c.topics]) delTopic(id, t); c.name = n; }   // another account signed in on this page: nothing carries over
    list('remove').forEach((t) => delTopic(id, t)); who.ok.forEach((t) => addTopic(id, t));
    if (!c.res && !c.gc) c.gc = setTimeout(drop, 30000);   // a topic change with no stream open (or any made-up conn id) must not stay in memory for good
    res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok: who.ok }));
  }
  clearTimeout(c.gc); c.gc = null;
  if (c.res) c.res.end();
  c.res = res;
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
  if (res.socket) res.socket.setNoDelay(true);
  res.write('retry: 1000\n\n');
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => {
    clearInterval(ping);
    if (c.res !== res) return;   // replaced by a reconnect on the same conn: that stream owns the topics now (dropping them would cut its pushes)
    c.res = null;
    clearTimeout(c.gc); c.gc = setTimeout(drop, 30000);   // keep topics for a quick reconnect
  });
}

const userTopic = (u) => 'u:' + crypto.createHash('sha256').update(u.token + ':' + u.name).digest('hex').slice(0, 24);
const config = () => ({ rt: mode });
const stats = () => ({ conns: conns.size, topics: byTopic.size });

module.exports = { mode, publish, sseHandler, setAllow, revoke, userTopic, config, stats, waitFor, canWait };
