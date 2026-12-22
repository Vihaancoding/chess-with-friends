// Chess tip reels (the 'tip' format in public/clips.js): one idea each, shown on the board. The moves come from the lesson of the same name in
// public/lessons.js (checked by scripts/check-lessons.js), and the reel's link opens that lesson: /learn-<id without its prefix>.
//   lesson, part (default 0), n: how many half moves to show (default all)
//   hook: on screen first · say: a caption for each half move (0 keeps the one before) · show: arrows after a half move ({ 1: ['c7e8'] }) · rule: the tip itself
(function (root) {
  const TIPS = [
    { lesson: 'mg-fork', hook: 'win a free rook with one move 🐴', say: ['check the king AND hit the rook', 0, 'free rook 😌'], show: { 1: ['c7e8', 'c7a8'] }, rule: 'always look for one move that attacks two things' },
    { lesson: 'op-scholar', hook: 'stop the 4 move checkmate 🛑', say: [0, 0, 0, 0, 'here comes the queen…', 'block her with the g pawn', 'she tries again', 'block with the knight. it’s over 😌'], show: { 5: ['h5f7'], 7: ['f3f7'] }, rule: 'early queen attack? stay calm, block, and develop' },
    { lesson: 'mg-backrank', hook: 'don’t get mated like this 💀', say: ['the king is stuck behind its own pawns'], show: { 1: ['e8g8'] }, rule: 'push one pawn early so your king has a way out' },
    { lesson: 'mg-skewer', hook: 'win a queen in 2 moves 😳', say: ['check. the king HAS to move', 0, 'and the queen was right behind it 💀'], show: { 1: ['a4h4'] }, rule: 'king in front, big piece behind? check it' },
    { lesson: 'op-principles', hook: '3 rules for every opening ♟️', say: ['1. take the centre', 0, '2. bring out your knights and bishops', 0, 0, 0, '3. castle. king safe 🏰', 0], n: 8, rule: 'centre. pieces out. castle. that’s the whole opening' },
    { lesson: 'mg-pin', hook: 'this knight can’t move 📌', say: ['it’s pinned to the king. so attack it with a pawn', 0, 'a pawn for a whole knight 😌'], show: { 1: ['f4e5'] }, n: 3, rule: 'pinned piece? attack it with something cheap' },
    { lesson: 'eg-rook', part: 1, hook: 'how to mate with two rooks 🪜', say: ['one rook makes a wall', 0, 'the other one finishes it 💀'], show: { 1: ['a7h7'] }, rule: 'one rook walls, one rook checks. then swap' },
    { lesson: 'mg-discovered', hook: 'the sneakiest move in chess 🥷', say: ['the knight takes the queen, and the bishop gives check'], show: { 1: ['b2h8'] }, rule: 'move one piece to open a line for another' },
    { lesson: 'eg-square', hook: 'can the king catch this pawn? 🏃', say: [0, 0, 0, 0, 'he’s one step too slow…', 0, 0, 0, 'new queen 👑'], rule: 'king outside the pawn’s square? just run' },
    { lesson: 'op-italian', hook: 'an easy opening to start with 🇮🇹', say: ['king’s pawn', 0, 'knight', 0, 'bishop points at f7 👀', 0, 'get ready…', 0, 'and take over the centre 🔥'], show: { 5: ['c4f7'] }, n: 9, rule: 'e4, knight, bishop to c4, then c3 and d4' },
    { lesson: 'eg-queen', hook: 'how to actually mate with a queen 👑', say: ['king up close, then the queen lands the check'], rule: 'push their king to the edge, then bring your own king' },
    { lesson: 'eg-opposition', hook: 'how to win with ONE pawn left 😤', say: ['king first, not the pawn', 0, 'now guard the way', 0, 'walk it up', 0, 0, 0, 'new queen 👑'], rule: 'keep your king in front of your pawn' },
    { lesson: 'op-sicilian', hook: 'how to play for a win with black 😈', say: [0, 'don’t copy. play c5', 0, 0, 0, 'trade a side pawn for a centre pawn', 0, 'hit their pawn', 0, 'and that’s the najdorf'], rule: 'c5, trade it for the d pawn, then attack' },
    { lesson: 'op-qgd', hook: 'giving away a pawn on purpose? 🤔', say: ['queen’s pawn', 0, 'offer the c pawn', 0, 'develop', 0, 'and pin the knight 📌'], show: { 7: ['g5d8'] }, n: 7, rule: 'c4 fights for the centre. that’s the queen’s gambit' },
    { lesson: 'op-ruy', hook: 'one of the oldest openings still works 🇪🇸', say: ['king’s pawn', 0, 'knight hits e5', 0, 'bishop hits the knight guarding it', 0, 'step back, keep the pressure', 0, 'and castle 🏰'], show: { 5: ['b5c6'] }, n: 9, rule: 'attack the piece that defends' },
  ];
  const slug = (id) => id.replace(/^\w+-/, '');
  const lessonOf = (C, id) => Object.values(C).flatMap((c) => c.lessons).find((l) => l.id === id);
  // number n (from 1, round and round) with its position and moves
  function tip(C, n) {
    const i = (((n - 1) % TIPS.length) + TIPS.length) % TIPS.length, T = TIPS[i], L = lessonOf(C, T.lesson), P = L.parts[T.part || 0];
    let st = P.fen ? Chess.fromFEN(P.fen) : Chess.initial(); const start = st, mv = [];
    const go = (u) => { const m = u ? Chess.findUci(st, u) : Chess.legalMoves(st).find((x) => Chess.status(Chess.apply(st, x)).reason === 'checkmate'); mv.push(m); st = Chess.apply(st, m); };
    (P.pre || []).forEach(go); for (const s of P.steps) { go((s.move || [])[0]); if (s.reply) go(s.reply); }
    return { ...T, n: i + 1, slug: slug(T.lesson), title: L.title, side: L.side, st: start, mv: mv.slice(0, T.n || mv.length) };
  }
  root.ChessTips = { TIPS, tip, slug };
  if (typeof module === 'object' && module.exports) { root.Chess = root.Chess || require('./chess.js'); module.exports = root.ChessTips; }
})(typeof self !== 'undefined' ? self : globalThis);
