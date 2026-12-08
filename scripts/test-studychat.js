// Study chat, server side: lines are replayed with the real rules and cut at the first illegal move, answers are cached,
// earlier turns are sent as a conversation, and the request is small. Run: node scripts/test-studychat.js
const San = require('../public/studysan');
process.env.ANTHROPIC_API_KEY = 'test'; delete process.env.LLAMA_API_KEY; delete process.env.DAMAGE_PROVIDER; delete process.env.STUDY_LLM;
const St = require('../lib/studyai');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const reply = (obj) => async (url, opt) => { reply.last = { url, body: JSON.parse(opt.body) }; reply.n = (reply.n || 0) + 1; return { ok: true, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Sure:\n' + JSON.stringify(obj) }] }) }; };

(async () => {
  // SAN reading
  const r1 = San.line(null, '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7');
  ok('a Ruy Lopez line reads fully, castling included', r1.moves.length === 10 && !r1.bad && r1.moves[8].uci === 'e1g1', r1);
  const r2 = San.line(null, 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+ Ke6 Nc3');
  ok('Fried Liver: check symbols and captures are fine', r2.moves.length === 15 && !r2.bad && r2.moves[12].san === 'Qf3+', r2.bad);
  const r3 = San.line(null, 'e4 e5 Bb6 a6');
  ok('an illegal move stops the line there', r3.moves.length === 2 && r3.bad === 'Bb6', r3);
  ok('promotion and disambiguation', San.line('7k/P7/8/8/8/8/8/R3R2K w - - 0 1', 'a8=Q+ Kh7 Rad1').moves.map((m) => m.uci).join() === 'a7a8q,h8h7,a1d1');
  ok('ambiguous SAN is rejected', San.line('7k/8/8/8/8/8/8/R3R2K w - - 0 1', 'Rd1').bad === 'Rd1');
  ok('FEN check: castling letters are not counted as kings', !!San.validFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1') && !San.validFen('8/8/8/8/8/8/8/8 w - - 0 1'));

  // shaping the AI answer
  const sh = St.shape({ answer: 'Play for ...d5.', lines: [{ label: 'Main', from: 'start', san: 'e4 c6 d4 d5' }, { label: 'Bad', from: 'start', san: 'e4 c6 Qh5 Qxh5 Nf3' }, { label: 'Junk', from: 'start', san: 'Ke2 Ke7' }], follow: ['Advance variation?'] }, null);
  ok('legal line kept whole', sh.lines[0].moves.length === 4 && !sh.lines[0].cut);
  ok('line with a bad move is cut and marked', sh.lines[1].moves.length === 3 && sh.lines[1].cut, sh.lines[1]);
  ok('line that is illegal from move one is dropped', sh.lines.length === 2 && sh.dropped === 2, sh.dropped);
  ok('no answer text -> null', St.shape({ lines: [] }) === null);
  const lucena = '1K6/1P1k4/8/8/8/8/r7/2R5 w - - 0 1';
  const sp = St.shape({ answer: 'Build a bridge.', lines: [{ label: 'Bridge', from: 'position', san: 'Rd1+ Ke7 Rd4' }] }, lucena);
  ok('a "position" line starts from the sent FEN', sp.lines[0].fen === lucena && sp.lines[0].moves.length === 3, sp.lines[0]);

  // the call
  const deps = { fetch: reply({ answer: 'The Caro-Kann is solid.', lines: [{ label: 'Classical', from: 'start', san: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5' }], follow: ['What about the Advance?'] }) };
  const a = await St.ask({ q: 'Teach me the Caro-Kann' }, deps);
  ok('answer comes back with a checked line', a && a.src === 'ai' && a.lines[0].moves.length === 8, a);
  const b = reply.last.body;
  ok('request: cached system prompt, low effort, no sampling settings', b.system[0].cache_control && b.output_config.effort === 'low' && b.temperature === undefined && reply.last.url.endsWith('/v1/messages'), b);
  const n = reply.n;
  const a2 = await St.ask({ q: 'teach me the caro-kann!' }, deps);
  ok('the same fresh question is answered from the cache', a2.cached && reply.n === n);
  await St.ask({ q: 'And the Advance?', history: [{ q: 'Teach me the Caro-Kann', a: 'The Caro-Kann is solid.' }] }, deps);
  const m = reply.last.body.messages;
  ok('earlier turns are sent as a conversation', m.length === 3 && m[0].role === 'user' && m[1].role === 'assistant' && m[2].content === 'And the Advance?', m);
  await St.ask({ q: 'Plan here?', fen: lucena, engine: [{ eval: '+5.0', san: 'Rd1+ Ke7' }], opening: '' }, deps);
  ok('the position and engine lines go with the question', /FEN\): 1K6/.test(reply.last.body.messages[0].content) && /Stockfish/.test(reply.last.body.messages[0].content));
  ok('a bad FEN is not sent', !/FEN/.test(St.userText(St.brief({ q: 'x', fen: 'nonsense' }))));
  const refused = await St.ask({ q: 'refuse me' }, { fetch: async () => ({ ok: true, json: async () => ({ stop_reason: 'refusal', content: [] }) }) });
  ok('a refusal gives no answer (the browser falls back)', refused === null);
  const fail = await St.ask({ q: 'server down' }, { fetch: async () => ({ ok: false, status: 500 }) });
  ok('an API error gives no answer', fail === null);
  process.env.STUDY_LLM = 'off';
  ok('STUDY_LLM=off turns it off', !St.enabled() && (await St.ask({ q: 'brand new question' }, deps)) === null);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
