// Study chat: a player asks about an opening, an endgame or a position and gets a short answer plus lines to play through.
// The server only relays one small AI call; the board, the engine check and the fallback answers all run in the browser.
// Every line the AI writes is replayed with the real rules (public/studysan.js) and cut at the first illegal move, so a
// made-up move never reaches the player. Provider: the one the damage report uses (lib/damagetext.js). STUDY_MODEL
// overrides the model; STUDY_LLM=off turns the AI off (the browser then answers with the built-in coach).
const Text = require('./damagetext');
const San = require('../public/studysan');

const providerFor = (deps = {}) => { const pv = Text.providerOf(deps); return process.env.STUDY_MODEL && !deps.model ? { ...pv, model: process.env.STUDY_MODEL } : pv; };
const enabled = (deps) => process.env.STUDY_LLM !== 'off' && !!providerFor(deps).key;

const SYSTEM = `You are a strong chess coach in a study chat on a chess website. Students ask about openings, endgames, plans and positions.
Reply with ONE JSON object only, no prose around it:
{"answer": string, "lines": [{"label": string, "from": "start" | "position", "san": string}], "follow": [string]}
- "answer": at most 150 words, plain text, short paragraphs separated by \\n. Explain ideas and plans (pawn structure, piece placement, typical tactics, what to aim for), not just moves. Name squares and pieces concretely. Be honest when something is a matter of taste.
- "lines": 0 to 3 concrete move sequences the student can play through on a board, in standard algebraic notation (SAN) separated by spaces, with no move numbers, for example "e4 c5 Nf3 d6 d4 cxd4 Nxd4". "from": "start" means the line starts from the initial position; "position" means it starts from the position the student sent. Only write lines you are sure are legal and sound; up to 16 half-moves each. "label" is 2 to 6 words, e.g. "Main line: Najdorf".
- "follow": 2 or 3 short follow-up questions the student might ask next.
Endgames: give the standard technique (e.g. Lucena: build a bridge; Philidor: third-rank defence) and a line from a typical position when useful (set "from": "position" only if the student sent a position).
If a question is not about chess, answer briefly that you only help with chess and give no lines.`;

// what the browser sends, cut to size: question, an optional position (FEN), its engine lines and opening name, and up to 4 earlier turns
function brief(body) {
  const q = String(body.q || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const fen = San.validFen(body.fen);
  const opening = String(body.opening || '').slice(0, 80);
  const engine = (Array.isArray(body.engine) ? body.engine : []).slice(0, 3).map((l) => ({ eval: String(l.eval || '').slice(0, 8), san: String(l.san || '').slice(0, 120) }));
  const history = (Array.isArray(body.history) ? body.history : []).slice(-4)
    .map((t) => ({ q: String(t.q || '').slice(0, 300), a: String(t.a || '').slice(0, 900) })).filter((t) => t.q && t.a);
  return { q, fen, opening, engine, history };
}
function userText(b) {
  let s = b.q;
  if (b.fen) {
    s += `\n\nPosition (FEN): ${b.fen}`;
    if (b.opening) s += `\nOpening: ${b.opening}`;
    if (b.engine.length) s += `\nStockfish (from this position): ${b.engine.map((l) => `${l.eval}: ${l.san}`).join(' | ')}`;
  }
  return s;
}
// the AI's JSON -> the answer the player sees, with every line replayed and cut at the first illegal move
function shape(j, fen) {
  if (!j || typeof j.answer !== 'string' || !j.answer.trim()) return null;
  const lines = [];
  let dropped = 0;
  for (const l of (Array.isArray(j.lines) ? j.lines : []).slice(0, 3)) {
    const start = l && l.from === 'position' && fen ? fen : San.START;
    const r = San.line(start, l && l.san);
    if (r.moves.length < 1) { dropped++; continue; }
    if (r.bad) dropped++;
    lines.push({ label: String(l.label || 'Line').slice(0, 40), fen: start, moves: r.moves, cut: !!r.bad });
  }
  const follow = (Array.isArray(j.follow) ? j.follow : []).map((x) => String(x).slice(0, 80)).filter(Boolean).slice(0, 3);
  return { answer: j.answer.trim().slice(0, 1400), lines, follow, dropped, src: 'ai' };
}

async function call(b, deps = {}) {
  const pv = providerFor(deps), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), deps.timeoutMs || 25000);
  const msgs = [];
  for (const t of b.history) msgs.push({ role: 'user', content: t.q }, { role: 'assistant', content: JSON.stringify({ answer: t.a }) });
  msgs.push({ role: 'user', content: userText(b) });
  try {
    const llama = pv.kind === 'llama';
    const r = await (deps.fetch || fetch)(llama ? `${pv.base}/chat/completions` : `${pv.base}/v1/messages`, {
      method: 'POST', signal: ctl.signal,
      headers: llama ? { 'content-type': 'application/json', authorization: `Bearer ${pv.key}` } : { 'content-type': 'application/json', 'x-api-key': pv.key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(llama
        ? { model: pv.model, max_tokens: 900, temperature: 0.3, messages: [{ role: 'system', content: SYSTEM }, ...msgs] }
        // the system prompt never changes, so it is marked for caching; low effort keeps answers quick and cheap
        : { model: pv.model, max_tokens: 3000, output_config: { effort: 'low' }, system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }], messages: msgs }),
    });
    if (!r.ok) throw new Error('AI ' + r.status);
    const j = await r.json();
    if (!llama && j.stop_reason === 'refusal') return null;
    const text = llama ? (((j.choices || [])[0] || {}).message || {}).content || '' : (j.content || []).filter((c) => c.type === 'text').map((c) => c.text || '').join('');
    const m = text.match(/\{[\s\S]*\}/);
    return m ? JSON.parse(m[0]) : null;
  } catch (e) { return null; } finally { clearTimeout(timer); }
}

// a fresh question (no earlier turns) about the same thing gets the same answer without a new AI call
const cache = new Map();
const cacheKey = (b) => (b.history.length ? null : b.q.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim() + '|' + (b.fen ? b.fen.split(' ').slice(0, 2).join(' ') : ''));

async function ask(body, deps = {}) {
  const b = brief(body);
  if (!b.q) return null;
  const k = cacheKey(b);
  if (k && cache.has(k)) return { ...cache.get(k), cached: true };
  if (!enabled(deps)) return null;
  const out = shape(await call(b, deps), b.fen);
  if (out && k) { cache.set(k, out); if (cache.size > 500) cache.delete(cache.keys().next().value); }
  return out;
}

module.exports = { enabled, ask, brief, shape, userText, SYSTEM, cache };
