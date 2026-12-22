// Clip captions from the AI (lib/clipai.js): fresh lines are used, lines that get the facts wrong or repeat recent
// clips are dropped, and no AI means null (the clip maker's own rotating lines).
// Run: node scripts/test-clip-ai.js
const C = require('../lib/clipai');
let failed = 0, passed = 0;
const ok = (name, cond, got) => { if (cond) { passed++; console.log('  ✓', name); } else { failed++; console.log('  ✗', name, '\n      got:', JSON.stringify(got)); } };
const card = { w: 'ann', b: 'bob', result: 'w', reason: 'checkmate', plies: 13, label: 'Slight edge', score: 29, low: { ply: 10, label: 'Blunder' }, line: 'bob barely got the pieces warm.' };
const fakeAI = (answers) => { let i = 0; const seen = []; return { seen, fetch: async (u, o) => { seen.push(JSON.parse(o.body)); const a = answers[Math.min(i++, answers.length - 1)]; return { ok: true, json: async () => ({ content: [{ text: JSON.stringify(a) }] }) }; } }; };
const good = { hook: 'bob was cooking until move 5', wait: 'here it comes', low: 'why the bishop 😭', after: 'downhill from here', end: 'checkmate. rip bob', cta: 'go play your friends 👇', post: 'my friend bob thought he had this one' };

(async () => {
  const f = fakeAI([good]);
  const a = await C.lines(card, [], { apiKey: 'k', fetch: f.fetch });
  ok('fresh lines come back', a && a.hook === good.hook && a.post === good.post && a.end === good.end, a);
  ok('the prompt carries the facts', /"blunderMove": 5/.test(f.seen[0].messages[0].content) && /"loser": "bob"/.test(f.seen[0].messages[0].content), f.seen[0].messages[0].content);

  const f2 = fakeAI([good]);
  await C.lines(card, ['bob was cooking until move 5'], { apiKey: 'k', fetch: f2.fetch });
  ok('recent lines go in the prompt', f2.seen[0].messages[0].content.includes('- bob was cooking until move 5'), '');
  ok('a repeated hook is refused, the AI asked again', f2.seen.length === 2, f2.seen.length);

  const f3 = fakeAI([{ ...good, hook: 'watch move 9 lol' }]);
  ok('a wrong move number is refused', (await C.lines(card, [], { apiKey: 'k', fetch: f3.fetch })) === null, '');
  const f4 = fakeAI([{ ...good, after: 'and then he resigned' }]);
  const b = await C.lines(card, [], { apiKey: 'k', fetch: f4.fetch });
  ok('a minor line with a wrong claim is just left out', b && !b.after && b.hook === good.hook, b);
  const f5 = fakeAI([{ ...good, cta: 'link #chess' }]);
  ok('no hashtags on screen', !(await C.lines(card, [], { apiKey: 'k', fetch: f5.fetch })).cta, '');
  ok('a draw card never says mate', C.problem('end', 'and that’s mate', C.factsOf({ ...card, reason: 'agreement', result: 'draw' }), []) === 'says mate', '');
  ok('no key: null', (await C.lines(card, [], { apiKey: '' })) === null, '');

  // the staged clips: the AI writes the chat, checked before it goes in a video
  const chat = [['them', 'this will be quick'], ['me', 'we will see'], ['them', 'wait my bishop'], ['me', 'yes your bishop']], line = { hook: 'read the chat', cta: 'annoy your friends', post: 'he talked too early', vo_hook: 'Watch the chat.', vo_end: 'Silence.' };
  const soc = async (fmt, ans, recent) => { const f = fakeAI(ans); return [await C.social(fmt, card, ['me: Bxf7+', 'them: Ke7'], recent || [], { apiKey: 'k', fetch: f.fetch }), f]; };
  const [s1, sf] = await soc('chat', [{ ...line, chat }]);
  ok('the AI writes the whole chat, from the moves on screen', s1 && s1.chat.length === 4 && s1.hook === line.hook && sf.seen[0].messages[0].content.includes('me: Bxf7+'), s1);
  ok('a rude chat, a link or a stranger in the chat is refused (then the ready-made one is used)', !(await soc('chat', [{ ...line, chat: [...chat.slice(0, 3), ['me', 'fuck off']] }]))[0] && !(await soc('chat', [{ ...line, chat: [...chat, ['me', 'go to scam.com']] }]))[0] && !(await soc('chat', [{ ...line, chat: [...chat, ['fan', 'hi']] }]))[0]);
  ok('a chat from a recent clip is refused', !(await soc('chat', [{ ...line, chat }], ['this will be quick']))[0]);
  const fans = [['fan', 'nice blunder'], ['me', 'please stop'], ['fan', 'i am helping'], ['fan', 'you missed it again']];
  ok('SHUT UP: the spectator has the last word before the button', !!(await soc('shutup', [{ ...line, hook: '{fan} never stops', chat: fans }]))[0] && !(await soc('shutup', [{ ...line, chat: [...fans, ['me', 'enough']] }]))[0]);
  const pause = { ...line, hook: 'pov: maths class', alert: 'teacher!!', back: 'all clear' };
  const [p1] = await soc('pause', [{ ...pause, back: 'unlimited pauses, 5 minutes each' }]);
  ok('the pause clip: the AI sets the scene but may not state rules of the button', p1 && p1.alert === 'teacher!!' && !p1.back, p1);

  const tale = async (fmt, ans, story) => C.social(fmt, card, [], [], { apiKey: 'k', fetch: fakeAI([ans]).fetch }, story);
  const r1 = await tale('rival', { ...line, hook: '4-4. nobody blinks', end: '9-2 now' }, 'Before it: 4 wins, 4 wins. After it: 5-4.');
  ok('the rivalry clip: only the real numbers', r1 && r1.hook === '4-4. nobody blinks' && !r1.end, r1);
  ok('guess the rating: the AI may not give a number away', !(await tale('rate', { ...line, hook: 'this is 800 for sure' })) && !!(await tale('rate', { ...line, hook: 'guess it' })));

  const calls = [];
  const fk = async (u, o) => { calls.push([u, o]); return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }; };
  const v1 = await C.speak('Drop and give me twenty!', { apiKey: 'k', voice: 'gant', fetch: fk });
  await C.speak('Drop and give me twenty!', { apiKey: 'k', voice: 'gant', fetch: fk });
  ok('speech comes from the chosen ElevenLabs voice', v1 && v1.length === 3 && /v1\/text-to-speech\/gant\?output_format=mp3/.test(calls[0][0]) && calls[0][1].headers['xi-api-key'] === 'k', calls[0]);
  ok('the same line is only made once', calls.length === 1, calls.length);
  ok('no key: no speech', (await C.speak('x', { apiKey: '', voice: 'gant' })) === null, '');
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
