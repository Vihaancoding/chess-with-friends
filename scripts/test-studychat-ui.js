// Study chat in the browser: ask, get an answer with a checked line, play it on the board, Stockfish checks it on the
// device, the engine pauses while you play a game, and the built-in coach answers when the AI is over the limit.
// Run: node scripts/test-studychat-ui.js (needs Playwright)
const http = require('http');
const { chromium } = require('playwright');
const AI_PORT = 4620 + Math.floor(Math.random() * 9);
let aiCalls = 0, lastBody = null;
http.createServer((req, res) => {
  let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => {
    aiCalls++; lastBody = JSON.parse(d);
    const q = lastBody.messages[lastBody.messages.length - 1].content;
    const ans = /position/i.test(q)
      ? { answer: 'White is better: develop and castle.', lines: [{ label: 'Develop', from: 'position', san: 'Nf3 Nc6 Bc4' }], follow: [] }
      : { answer: 'The Caro-Kann is solid.\nBlack aims for ...c5 or ...e5 later.', lines: [{ label: 'Classical', from: 'start', san: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5' }, { label: 'Broken', from: 'start', san: 'e4 c6 Qh5 Qxh5' }], follow: ['What about the Advance?'] };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(ans) }] }));
  });
}).listen(AI_PORT);
process.env.PORT = String(4600 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
process.env.ANTHROPIC_API_KEY = 'test'; process.env.ANTHROPIC_BASE_URL = `http://localhost:${AI_PORT}`; delete process.env.LLAMA_API_KEY;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const waitFor = async (p, fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.evaluate(fn)) return true; await sleep(200); } return false; };
(async () => {
  await sleep(300);
  const r = await api('signup', { email: 'sam@x.io', password: 'password1', username: 'sam' }); const A = { name: r.name, token: r.token };
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1366, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); }, A);
  await p.goto(`http://localhost:${PORT}/`); await sleep(800);
  ok('Study is in the side menu', await p.isVisible('#navStudy'));
  await p.click('#navStudy'); await sleep(600);
  ok('the page opens with a board and starter questions', await p.evaluate(() => document.querySelectorAll('#stBoard .sq').length === 64 && document.querySelectorAll('#stLog [data-ask]').length >= 3 && location.search === '?study'));
  await p.fill('#stQ', 'Teach me the Caro-Kann'); await p.click('#stSend');
  await waitFor(p, () => document.querySelectorAll('#stLog .stline').length > 0, 8000);
  const ans = await p.evaluate(() => ({ text: document.querySelector('#stLog .ask-a').innerText, lines: [...document.querySelectorAll('#stLog .stline')].map((x) => x.innerText), moves: document.querySelectorAll('#stMoves .stmv').length, label: document.querySelector('#stLabel').textContent }));
  ok('the answer shows, in paragraphs', /Caro-Kann is solid/.test(ans.text) && /\.\.\.c5/.test(ans.text), ans.text);
  ok('the bad line is cut short at the illegal move', ans.lines.length === 2 && /cut short/.test(ans.lines[1]) && !/Qxh5/.test(ans.lines[1]), ans.lines);
  ok('the first line opens on the board', ans.moves === 8 && ans.label === 'Classical', ans);
  ok('Stockfish checks the line on this device', await waitFor(p, () => /Stockfish (agrees|disagrees)/.test(document.querySelector('#stCheck').textContent), 30000), await p.textContent('#stCheck'));
  await p.click('.stnav [data-nav="first"]');
  ok('stepping back to the start', await p.evaluate(() => !document.querySelector('#stMoves .stmv.on') && document.querySelectorAll('#stBoard .sq.last').length === 0));
  await p.click('#stMoves [data-ply="2"]');
  ok('clicking a move jumps there', await p.evaluate(() => document.querySelectorAll('#stBoard .sq.last').length === 2));
  ok('follow-up chips are offered', await p.isVisible('#stLog [data-ask="What about the Advance?"]'));

  // your own moves, then ask about the position
  await p.click('.stnav [data-nav="reset"]');
  const sqSel = (s) => `#stBoard [data-sq="${'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8}"]`;
  await p.click(sqSel('e2')); await p.click(sqSel('e4')); await p.click(sqSel('e7')); await p.click(sqSel('e5'));
  ok('moves can be played on the board', (await p.textContent('#stMoves')).replace(/\s/g, '') === '1.e4e5');
  await p.check('#stAttach');
  await p.fill('#stQ', 'What is the plan in this position?'); await p.click('#stSend');
  await waitFor(p, () => document.querySelectorAll('#stLog .ask-a').length === 2 && !/Thinking/.test(document.querySelectorAll('#stLog .ask-a')[1].textContent), 15000);
  const sent = lastBody.messages[lastBody.messages.length - 1].content;
  ok('the board position, opening and engine lines go with the question', /FEN\): rnbqkbnr\/pppp1ppp\/8\/4p3\/4P3\/8\/PPPP1PPP\/RNBQKBNR w/.test(sent) && /Stockfish/.test(sent), sent);
  ok('the earlier turn is part of the conversation', lastBody.messages.length === 3);
  ok('a "position" line continues from the board', await p.evaluate(() => document.querySelector('#stMoves').innerText.replace(/\s/g, '') === '1.e4e52.Nf3Nc63.Bc4'));

  // a live game pauses the engine
  await p.evaluate(() => localStorage.setItem('chess:playing', JSON.stringify({ at: Date.now() })));
  await p.click('#stLog .stline');
  ok('while you play a game the engine check is paused', /paused while you play/i.test(await p.textContent('#stCheck')), await p.textContent('#stCheck'));
  await p.evaluate(() => localStorage.removeItem('chess:playing'));
  ok('…and resumes when the game is over', await waitFor(p, () => /Stockfish (agrees|disagrees)/.test(document.querySelector('#stCheck').textContent), 30000));

  // leaving ends the engine
  await p.click('#navPuzzles'); await sleep(400);
  ok('leaving the page ends the engine', await p.evaluate(() => !Study._S.eng));

  // over the hourly limit: the built-in coach answers
  for (let i = 0; i < 15; i++) await api('study_ask', { q: 'q' + i }, A);
  const over = await api('study_ask', { q: 'one more' }, A);
  ok('over the limit the server says so instead of calling the AI', over.off === true && over.why === 'limit', over);
  await p.click('#navStudy'); await sleep(300);
  await p.fill('#stQ', 'What is a pin?'); await p.click('#stSend');
  await waitFor(p, () => document.querySelectorAll('#stLog .ask-a').length === 3 && !/Thinking/.test(document.querySelectorAll('#stLog .ask-a')[2].textContent), 15000);
  ok('…and the built-in coach answers with a note', /built-in coach/.test(await p.evaluate(() => document.querySelectorAll('#stLog .ask-a')[2].innerText)));
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
