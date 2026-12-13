// Push events to browsers so opponents see moves immediately instead of waiting for a poll.
//  - "supabase": Supabase Realtime broadcast (production on Vercel; needs SUPABASE_ANON_KEY for the browser).
//                One websocket per browser; channels are joined/left on that same socket.
//  - "sse":      Server-Sent Events from this process (local `node server.js`). One connection per browser,
//                topics are added/removed on it without reconnecting.
//  - "none":     no push; the client polls.
// Events are hints: the server state is authoritative and clients resync on any gap.
const crypto = require('crypto');
const URL_ = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const KEY = process.env.SUPABASE_SERVICE_KEY || '';
const ANON = process.env.SUPABASE_ANON_KEY || '';
const store = require('./store');   // topics get the request's server prefix, so pushes never cross servers
const mode = process.env.REALTIME === 'none' ? 'none' : URL_ && KEY && ANON ? 'supabase' : process.env.VERCEL || process.env.SERVERLESS ? 'none' : 'sse';   // REALTIME=none: test the polling fallback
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
const conns = new Map();   // connId -> { res, topics:Set, gc }
const byTopic = new Map(); // topic -> Set<connId>

function publish(topic, event, payload) {
  topic = store.prefix(store.server()) + topic;
  local.emit(topic);
  const msg = JSON.stringify(payload || {});
  if (mode === 'sse') {
    const ids = byTopic.get(topic);
    if (ids) { const frame = `event: ${event}\ndata: ${msg}\n\n`; for (const id of ids) { const c = conns.get(id); if (c && c.res) c.res.write(frame); } }
    return Promise.resolve('sse');
  }
  if (mode !== 'supabase') return Promise.resolve('off');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 1500);
  return fetch(`${URL_}/realtime/v1/api/broadcast`, {
    method: 'POST', signal: ctl.signal,
    headers: { apikey: KEY, ...(KEY.startsWith('eyJ') ? { Authorization: 'Bearer ' + KEY } : {}), 'Content-Type': 'application/json' },
    body: `{"messages":[{"topic":${JSON.stringify(topic)},"event":${JSON.stringify(event)},"payload":${msg},"private":false}]}`,
  }).then((r) => r.status).catch((e) => 'error: ' + e.message).finally(() => clearTimeout(timer));   // best-effort; heartbeats still deliver the change
}

function addTopic(id, t) { const c = conns.get(id); if (!TOPIC_RE.test(t) || c.topics.size >= 200) return; c.topics.add(t); if (!byTopic.has(t)) byTopic.set(t, new Set()); byTopic.get(t).add(id); }
function delTopic(id, t) { const c = conns.get(id); if (c) c.topics.delete(t); const s = byTopic.get(t); if (s) { s.delete(id); if (!s.size) byTopic.delete(t); } }

// GET  /api/events?conn=ID&topics=a,b   -> the stream (reconnecting with the same conn keeps its topics)
// POST /api/events?conn=ID&add=a&remove=b -> change topics on the open stream
function sseHandler(req, res) {
  const q = new URL(req.url, 'http://x').searchParams;
  if (mode !== 'sse') { res.writeHead(404); return res.end(); }
  const id = (q.get('conn') || crypto.randomUUID()).slice(0, 40);
  if (!conns.has(id)) conns.set(id, { res: null, topics: new Set(), gc: null });
  const c = conns.get(id);
  const list = (k) => (q.get(k) || '').split(',').filter(Boolean);
  const drop = () => { for (const t of [...c.topics]) delTopic(id, t); conns.delete(id); };
  if (req.method === 'POST') {
    list('add').forEach((t) => addTopic(id, t)); list('remove').forEach((t) => delTopic(id, t));
    if (!c.res && !c.gc) c.gc = setTimeout(drop, 30000);   // a topic change with no stream open (or any made-up conn id) must not stay in memory for good
    res.writeHead(204); return res.end();
  }
  [...list('topics'), ...list('topic')].forEach((t) => addTopic(id, t));
  clearTimeout(c.gc); c.gc = null;
  if (c.res) c.res.end();
  c.res = res;
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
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
const config = () => ({ rt: mode, url: mode === 'supabase' ? URL_ : null, anon: mode === 'supabase' ? ANON : null });
const stats = () => ({ conns: conns.size, topics: byTopic.size });

module.exports = { mode, publish, sseHandler, userTopic, config, stats, waitFor, canWait };
