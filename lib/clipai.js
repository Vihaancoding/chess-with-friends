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
 "vo_hook", "vo_low", "vo_end": three lines a friend says out loud over the clip, reacting for real (dry, funny, never forced slang like "chat", "cooked" or "bro"), about what actually happens in this game (at the start, on ${f.moment ? 'the big moment' : 'the blunder'}${f.blunderMove ? '' : ' (null: there is none)'}, on the final position): short and punchy, under 50 characters each, spoken words only: no emoji, no hashtags}`;

// ---------- the staged clips: the game chat, SHUT UP and the emergency pause ----------
// The AI writes the whole chat (made-up messages under made-up names, never the players' real ones) and the lines round
// it. The site's pause rules are fixed text in public/clips.js, so the AI can't get them wrong.
const { safe } = require('./damagechat');
const SOCIAL_SYS = `You write short, funny scripts for staged chess reels (TikTok, Shorts, Reels) that show off a small chess site where friends play each other. It must sound like real teenagers typing in a game chat: lower case, short, dry, a bit petty, sometimes a typo or a one-word reply. Never sound like an AI, an advert or an adult writing slang, and never use "cooked", "bro", "chat is this real", "skill issue" or "ez clap". The joke must come from the situation (someone cocky before a blunder, a spectator who won't stop), not from random insults. Keep it clean enough for school: no swearing, no slurs, nothing sexual, no threats, nothing about looks, race, religion or family. Reply with one JSON object only.`;
const SOCIAL_ASK = {
  chat: `Two players chat during the game. "me" wins, "them" loses. Write 4 to 6 messages that build to a punchline as the moves below land: the setup, the shift, the regret. React to what really happens in the moves (a piece taken, a check, the mate) without naming squares.
{"chat": [["them", "message"], ["me", "message"], ...] (only "me" and "them", each message under 38 characters),
 "hook": on screen from the first frame, makes people read the chat (under 45 characters),
 "cta": asks viewers to play and trash talk their own friends (under 40 characters),`,
  shutup: `A spectator ("fan") keeps commenting on the game and won't stop, until a player presses the site's real SHUT UP button. "me" wins, "them" loses. Write 5 messages, at least 3 from "fan", each more annoying than the last; the last one is from "fan" and is the final straw.
{"chat": [["fan", "message"], ["me", "message"], ...] (each message under 32 characters),
 "hook": on screen while they type, about the spectator, written as {fan} (under 45 characters),
 "end": on screen after they are silenced (under 35 characters),
 "cta": asks viewers to play their own friends (under 40 characters),`,
  pause: `Someone is playing in class when the teacher walks over, so they press the site's real Emergency pause button and the board disappears. Then the teacher leaves and they play on. Do not explain or mention any rule of the button: the video shows those itself.
{"hook": on screen from the first frame, sets the scene in class (under 45 characters),
 "alert": the second the teacher starts walking over (under 30 characters),
 "back": when the teacher has gone and the game goes on (under 35 characters),
 "cta": asks viewers to play their own friends (under 40 characters),`,
};
// guess the rating, the rivalry and the clone: the numbers and the site's steps are drawn by public/clips.js; the AI writes round them
Object.assign(SOCIAL_ASK, {
  rate: `The video freezes on a move, then viewers guess the rating of the player who made it from three answers. Never write a number or hint whether the rating is high or low.
{"hook": on screen from the first frame over the frozen move, dares people to guess the rating (under 40 characters),
 "cta": asks viewers to find out their own rating (under 40 characters),`,
  rival: `The video opens frozen on the key move of this game between two people who keep playing each other, then rewinds. Use only the numbers in the story below, exactly.
STORY
{"hook": on screen from the first frame, the tension between these two before this game (under 50 characters),
 "end": when the score changes after the game (under 35 characters),
 "cta": asks viewers who their rival is (under 40 characters),`,
  clone: `The site can build a bot that plays like a friend, from that friend's games. In this staged video "me" practised against a clone of "them", then beat the real one. Never write a number.
{"hook": on screen from the first frame, first person, the confession that I cloned my friend (under 45 characters),
 "end": after winning, the friend still doesn't know (under 35 characters),
 "cta": asks viewers to clone their own friends (under 40 characters),`,
});
const RUDE = /\b(f+u+c*k|fuk|shit|bitch|cunt|dick|cock|pussy|whore|slut|bastard|asshole|arse|wank|porn|sex|damn|wtf|stfu)/i, RULEY = /\b(rules?|unlimited|minutes?|seconds?|twice|times|per game|once)\b/i;
const socialPrompt = (fmt, f, moves, recent, story) => `The game: ${f.winner} ("me") beats ${f.loser} ("them"), ${f.how}, ${f.moves} moves.
The moves on screen: ${moves.length ? moves.join(', ') : '(not known)'}
Used in recent clips (do not reuse them, their jokes or their wording):
${recent.length ? recent.map((x) => '- ' + x).join('\n') : '(none)'}
${SOCIAL_ASK[fmt].replace('STORY', () => story || '(no numbers known: use none)')}
 "post": the post's caption, one casual sentence (under 100 characters, no link, no hashtags),
 "vo_hook", "vo_end": two lines a friend says out loud over the clip, at the start and at the end (dry, under 50 characters each, spoken words only, no emoji)}`;
const SOCIAL_LIM = { hook: 55, end: 45, cta: 50, alert: 38, back: 45, post: 130, vo_hook: 60, vo_end: 60 };
// the chat as [[who, text], ...], or null when it breaks a rule (who may speak, length, rude, links, a repeat)
function chatOf(fmt, list, recent) {
  if (!Array.isArray(list) || list.length < (fmt === 'shutup' ? 4 : 3)) return null;
  const who = fmt === 'shutup' ? ['me', 'them', 'fan'] : ['me', 'them'], out = [], old = new Set(recent.map(norm));
  for (const m of list.slice(0, 6)) {
    if (!Array.isArray(m) || !who.includes(m[0]) || typeof m[1] !== 'string') return null;
    const t = m[1].trim().replace(/^["“]|["”]$/g, '');
    if (t.length > 48 || !safe(t.padEnd(2)) || RUDE.test(t)) return null;
    if (norm(t).length > 12 && old.has(norm(t))) return null;
    out.push([m[0], t]);
  }
  if (fmt === 'shutup' && (out[out.length - 1][0] !== 'fan' || out.filter((x) => x[0] === 'fan').length < 3)) return null;
  if (fmt === 'chat' && new Set(out.map((x) => x[0])).size < 2) return null;
  return out;
}
// { chat?, hook, end?, alert?, back?, cta, post, vo_hook, vo_end } or null
async function social(fmt, card, moves = [], recent = [], deps = {}, story = '') {
  if (!Object.hasOwn(SOCIAL_ASK, fmt)) return null;
  const nums = fmt === 'rival' ? new Set(String(story).match(/\d+/g) || []) : /^(rate|clone)$/.test(fmt) ? new Set() : null;   // the only numbers its lines may use
  const f = factsOf(card), d = process.env.CLIP_MODEL && !deps.model ? { ...deps, model: process.env.CLIP_MODEL } : deps;
  for (let tries = 0; tries < 2; tries++) {
    const j = await Text.ask(d, SOCIAL_SYS, socialPrompt(fmt, f, moves, recent, story), 600).catch(() => null);
    if (!j) return null;
    const out = {};
    if (/^(chat|shutup)$/.test(fmt)) { out.chat = chatOf(fmt, j.chat, recent); if (!out.chat) continue; }
    for (const k of Object.keys(SOCIAL_LIM)) {
      const v = typeof j[k] === 'string' ? j[k].trim().replace(/^["“]|["”]$/g, '') : '';
      if (!v || v.length > SOCIAL_LIM[k] || RUDE.test(v) || /#\w|https?:|www\./i.test(v) || recent.some((r) => norm(r) === norm(v))) continue;
      if (/\{(?!fan\})/.test(v) || (v.includes('{fan}') && (fmt !== 'shutup' || /^(post|vo_)/.test(k)))) continue;   // the made-up name is only known on screen
      if (fmt === 'pause' && RULEY.test(v)) continue;
      if (nums && (v.match(/\d+/g) || []).some((x) => !nums.has(x))) continue;
      out[k] = v;
    }
    if (out.hook && (fmt !== 'pause' || out.alert)) return out;
  }
  return null;
}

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

const aiOn = () => Text.aiEnabled({});
module.exports = { lines, social, aiOn, chatOf, factsOf, problem, SYSTEM, speak, voiceReady };
