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

  const calls = [];
  const fk = async (u, o) => { calls.push([u, o]); return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }; };
  const v1 = await C.speak('Drop and give me twenty!', { apiKey: 'k', voice: 'gant', fetch: fk });
  await C.speak('Drop and give me twenty!', { apiKey: 'k', voice: 'gant', fetch: fk });
  ok('speech comes from the chosen ElevenLabs voice', v1 && v1.length === 3 && /v1\/text-to-speech\/gant\?output_format=mp3/.test(calls[0][0]) && calls[0][1].headers['xi-api-key'] === 'k', calls[0]);
  ok('the same line is only made once', calls.length === 1, calls.length);
  ok('no key: no speech', (await C.speak('x', { apiKey: '', voice: 'gant' })) === null, '');
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
