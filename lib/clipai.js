// Captions for the admin clip maker (public/clips.js): the AI writes fresh on-screen lines for each clip, in the voice
// of someone posting their friend's game, and they are checked against the game's facts and the recent clips so no two
// clips read the same. No AI (or a bad answer) means null: the clip maker falls back to its own rotating lines.
// Same provider as the Damage Report (lib/damagetext.js); CLIP_MODEL overrides the model.
const Text = require('./damagetext');

const SYSTEM = `You write the on-screen text for short chess reels (TikTok, Shorts, Reels) made from real games between friends on a small chess site. It must read like a teenager posted their mate's game, never like an AI or a brand: lower case, short, slangy, at most one emoji per line, no hashtags in the on-screen lines, no exclamation-mark hype, no words like "epic", "insane journey", "masterclass" or "witness". Call the players only by the names in the facts (never invent other names). Only state what the facts say. When the facts have a "moment" (a win streak broken, an upset, a tournament final or semi-final, a last-second win, a brilliant move), the clip is a highlight of that moment: hype it like a friend losing it over the clip, in the spirit of "nah he dethroned the king, stripped away an 8 game win streak", using the real numbers from the facts. Reply with one JSON object only.`;

function factsOf(card) {
  const win = card.result === 'b' ? card.b : card.w, lose = card.result === 'b' ? card.w : card.b;
  const why = String(card.reason || '').toLowerCase();
  return {
    winner: win, loser: lose, result: card.result === 'draw' ? 'draw' : 'win',
    how: /mate/.test(why) ? 'checkmate' : /resign/.test(why) ? 'resigned' : /time|flag/.test(why) ? 'ran out of time' : /aband|left/.test(why) ? 'left the game' : why || 'unknown',
    moves: Math.ceil((card.plies || 0) / 2), report: card.label, damageScore: Math.round(card.score || 0),
    blunderMove: card.low && card.low.ply ? Math.ceil(card.low.ply / 2) : null, blunderBy: card.low && card.low.ply ? (card.low.ply % 2 ? card.w : card.b) : null,
    blunderKind: card.low ? card.low.label : null, headline: card.headline || null, roast: card.line || null,
    ...(card.moment ? momentFacts(card) : {}),
  };
}
// a highlight clip's moment, stated only from what the site recorded; it replaces the blunder
function momentFacts(card) {
  const m = card.moment, hit = m.ply ? Math.ceil(m.ply / 2) : null;
  const what = { streak: `${m.breaker} ended ${m.victim}'s ${m.len}-game win streak`, upset: `${m.breaker} beat ${m.victim}, who was rated ${m.gap} points higher`,
    tour: `the ${m.stage || 'game'} of the tournament "${m.tourName}"`, scramble: `${m.breaker} won with ${m.secs} second${m.secs === 1 ? '' : 's'} left on the clock`,
    brilliant: `${m.breaker} played a brilliant sacrifice on move ${hit}`, tactic: `${m.breaker} found a winning tactic on move ${hit}`,
    mate: `${m.breaker} had a forced checkmate`, comeback: `${m.breaker} came back from a lost position` }[m.k] || m.head;
  return { moment: what, momentKind: m.k, blunderMove: hit, blunderBy: null, blunderKind: null, roast: null, report: null, damageScore: null,
    ...(m.k === 'streak' ? { streakLength: m.len } : {}), ...(m.k === 'upset' ? { ratingGap: m.gap } : {}), ...(m.k === 'tour' ? { tournament: m.tourName, stage: m.stage } : {}) };
}
const promptFor = (f, recent) => `Facts about the game:
${JSON.stringify(f, null, 1)}
Lines used in recent clips (do not reuse them, their jokes or their wording):
${recent.length ? recent.map((x) => '- ' + x).join('\n') : '(none)'}
Write:
{"hook": first 2 seconds, makes people stay (under 60 characters),
 "wait": shown just before ${f.moment ? 'the big moment' : 'the blunder'} (under 30 characters)${f.blunderMove ? '' : ', or null'},
 "low": shown on ${f.moment ? 'the big moment' : 'the blunder'} (under 40 characters)${f.blunderMove ? '' : ', or null'},
 "after": right after ${f.moment ? 'the big moment' : 'the blunder'} (under 40 characters)${f.blunderMove ? '' : ', or null'},
 "end": on the final position (under 40 characters),
 "verdict": shown over ${f.moment ? "the site's card for the moment" : "the site's Damage Report card"}, pointing at it (under 40 characters),
 "cta": asks viewers to play their own friends on the site (under 40 characters),
 "post": the post's caption, one casual sentence (under 120 characters, no link, no hashtags),
 "vo_hook", "vo_low", "vo_end": three lines a hype streamer SHOUTS over the clip, losing it like it's live on stream (talks to "chat", says things like "NO WAY", "bro is cooked", "are you kidding me"), about what actually happens in this game (at the start, on ${f.moment ? 'the big moment' : 'the blunder'}${f.blunderMove ? '' : ' (null: there is none)'}, on the final position): short and punchy, under 50 characters each, spoken words only: no emoji, no hashtags}`;

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
const LIMITS = { hook: 70, wait: 40, low: 50, after: 50, end: 50, verdict: 50, cta: 50, post: 160, vo_hook: 60, vo_low: 60, vo_end: 60 };
// why a line can't be used (null = fine): too long, a wrong move number, a claim the facts don't support, a repeat
function problem(key, s, f, recent) {
  if (typeof s !== 'string' || !s.trim()) return 'empty';
  if (s.length > LIMITS[key]) return 'too long';
  if (/#\w/.test(s) || /https?:|www\./i.test(s)) return 'hashtag or link';
  for (const m of s.matchAll(/move (\d+)/gi)) if (+m[1] !== f.blunderMove && +m[1] !== f.moves) return 'wrong move number';
  if (/\bmate\b|checkmate/i.test(s) && f.how !== 'checkmate') return 'says mate';
  if (/resign/i.test(s) && f.how !== 'resigned') return 'says resigned';
  if (/flag|time ?out|clock/i.test(s) && f.how !== 'ran out of time') return 'says time';
  const n = norm(s);
  if (recent.some((r) => norm(r) === n || (n.length > 12 && norm(r).includes(n)))) return 'repeat';
  return null;
}

// { hook, wait, low, after, end, cta, post } or null
async function lines(card, recent = [], deps = {}) {
  const f = factsOf(card);
  const d = process.env.CLIP_MODEL && !deps.model ? { ...deps, model: process.env.CLIP_MODEL } : deps;
  for (let tries = 0; tries < 2; tries++) {
    const j = await Text.ask(d, SYSTEM, promptFor(f, recent), 500).catch(() => null);
    if (!j) return null;
    const out = {};
    for (const k of Object.keys(LIMITS)) {
      const opt = !f.blunderMove && (k === 'wait' || k === 'low' || k === 'after' || k === 'vo_low');
      if (opt && j[k] == null) continue;
      const v = typeof j[k] === 'string' ? j[k].trim().replace(/^["“]|["”]$/g, '') : j[k];
      if (problem(k, v, f, recent)) { if (k === 'hook' || k === 'end') { out.bad = true; break; } continue; }
      out[k] = v;
    }
    if (!out.bad) return out;
  }
  return null;
}

// the commentator's voice: ElevenLabs text to speech (ELEVENLABS_API_KEY, and the voice in CLIP_VOICE_ID, e.g. the
// Voice Library's "Gant"). Each line comes back as MP3 bytes; the same line in the same voice is made only once.
const said = new Map();
const voiceReady = () => !!(process.env.ELEVENLABS_API_KEY && process.env.CLIP_VOICE_ID);
async function speak(text, deps = {}) {
  const key = deps.apiKey !== undefined ? deps.apiKey : process.env.ELEVENLABS_API_KEY, voice = deps.voice || process.env.CLIP_VOICE_ID;
  if (!key || !voice) return null;
  const k = voice + '|' + text;
  if (said.has(k)) return said.get(k);
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), deps.timeoutMs || 20000);
  try {
    const r = await (deps.fetch || fetch)(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
      method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'xi-api-key': key, accept: 'audio/mpeg' },
      body: JSON.stringify({ text, model_id: process.env.CLIP_VOICE_MODEL || 'eleven_multilingual_v2', voice_settings: { stability: 0.3, similarity_boost: 0.8, style: 0.7 } }),
    });
    if (!r.ok) throw new Error('voice ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 200));
    const buf = Buffer.from(await r.arrayBuffer());
    said.set(k, buf); if (said.size > 200) said.delete(said.keys().next().value);
    return buf;
  } finally { clearTimeout(timer); }
}

module.exports = { lines, factsOf, problem, SYSTEM, speak, voiceReady };
