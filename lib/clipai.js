// Captions for the admin clip maker (public/clips.js): the AI writes fresh on-screen lines for each clip, in the voice
// of someone posting their friend's game, and they are checked against the game's facts and the recent clips so no two
// clips read the same. No AI (or a bad answer) means null: the clip maker falls back to its own rotating lines.
// Same provider as the Damage Report (lib/damagetext.js); CLIP_MODEL overrides the model.
const Text = require('./damagetext');

const SYSTEM = `You write the on-screen text for short chess reels (TikTok, Shorts, Reels) made from real games between friends on a small chess site. It must read like a teenager posted their mate's game, never like an AI or a brand: lower case, short, slangy, at most one emoji per line, no hashtags in the on-screen lines, no exclamation-mark hype, no words like "epic", "insane journey", "masterclass" or "witness". Call the players only by the usernames in the facts (never invent other names). Only state what the facts say. Reply with one JSON object only.`;

function factsOf(card) {
  const win = card.result === 'b' ? card.b : card.w, lose = card.result === 'b' ? card.w : card.b;
  const why = String(card.reason || '').toLowerCase();
  return {
    winner: win, loser: lose, result: card.result === 'draw' ? 'draw' : 'win',
    how: /mate/.test(why) ? 'checkmate' : /resign/.test(why) ? 'resigned' : /time|flag/.test(why) ? 'ran out of time' : /aband|left/.test(why) ? 'left the game' : why || 'unknown',
    moves: Math.ceil((card.plies || 0) / 2), report: card.label, damageScore: Math.round(card.score || 0),
    blunderMove: card.low && card.low.ply ? Math.ceil(card.low.ply / 2) : null, blunderBy: card.low && card.low.ply ? (card.low.ply % 2 ? card.w : card.b) : null,
    blunderKind: card.low ? card.low.label : null, headline: card.headline || null, roast: card.line || null,
  };
}
const promptFor = (f, recent) => `Facts about the game:
${JSON.stringify(f, null, 1)}
Lines used in recent clips (do not reuse them, their jokes or their wording):
${recent.length ? recent.map((x) => '- ' + x).join('\n') : '(none)'}
Write:
{"hook": first 2 seconds, makes people stay (under 60 characters),
 "wait": shown just before the blunder (under 30 characters)${f.blunderMove ? '' : ', or null'},
 "low": shown on the blunder (under 40 characters)${f.blunderMove ? '' : ', or null'},
 "after": right after the blunder (under 40 characters)${f.blunderMove ? '' : ', or null'},
 "end": on the final position (under 40 characters),
 "verdict": shown over the site's Damage Report card, pointing at it (under 40 characters),
 "cta": asks viewers to play their own friends on the site (under 40 characters),
 "post": the post's caption, one casual sentence (under 120 characters, no link, no hashtags)}`;

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
const LIMITS = { hook: 70, wait: 40, low: 50, after: 50, end: 50, verdict: 50, cta: 50, post: 160 };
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
      const opt = !f.blunderMove && (k === 'wait' || k === 'low' || k === 'after');
      if (opt && j[k] == null) continue;
      const v = typeof j[k] === 'string' ? j[k].trim().replace(/^["“]|["”]$/g, '') : j[k];
      if (problem(k, v, f, recent)) { if (k === 'hook' || k === 'end') { out.bad = true; break; } continue; }
      out[k] = v;
    }
    if (!out.bad) return out;
  }
  return null;
}

module.exports = { lines, factsOf, problem, SYSTEM };
