// Chess tip reels (the 'tip' format in public/clips.js): one idea each, shown on the board. The moves come from the lesson of the same name in
// public/lessons.js (checked by scripts/check-lessons.js), and the reel's link opens that lesson: /learn-<id without its prefix>.
//   lesson, part (default 0), n: how many half moves to show (default all)
//   hook: on screen first · say: a caption for each half move (0 keeps the one before) · show: arrows after a half move ({ 1: ['c7e8'] }) · rule: the tip itself
(function (root) {
  const TIPS = [
    { lesson: 'tr-greek', hook: 'sacrifice a bishop, win the game 🎁', say: ['he castled. no knight on f6…', 'bishop takes h7', 0, 'knight joins with check', 0, 'and the queen threatens mate 💀'], show: { 6: ['h5h7'] }, n: 6, rule: 'no knight on f6? look at bishop takes h7' },
    { lesson: 'tr-stafford', hook: 'give away your queen, mate in 3 😈', say: ['he pins the knight to your queen', 'take the pawn anyway', 'he grabs the queen', 'check. only one square…', 0, 'mate 💀'], rule: 'a pinned knight can still move if it ends in mate' },
    { lesson: 'tr-smother', hook: 'the best looking mate in chess 🐴', say: ['check', 0, 'knight check', 0, 'double check', 0, 'give the queen', 0, 'smothered 💀'], show: { 5: ['c4g8', 'h6g8'] }, rule: 'king in the corner? look for queen to g8' },
    { lesson: 'tr-noah', hook: 'trap a bishop with 3 pawns 🪤', say: ['the queen takes. big mistake', 'kick her', 0, 'block f7 and save the rook', 0, 'block again', 0, 'and the bishop is stuck 😌'], show: { 8: ['c4b3'] }, rule: 'their bishop is on b3? see if your pawns can trap it' },
    { lesson: 'tr-legal', hook: 'your knight is pinned. move it anyway 🤯', say: ['black wastes a move', 'take the pawn. leave the queen', 'he takes the queen', 'check', 0, 'mate with 3 small pieces 💀'], rule: 'a pin to the queen is not a real pin' },
    { lesson: 'tr-elephant', hook: 'the trap in the queen’s gambit 🐘', say: ['he thinks your knight is pinned', 'take it. let him have the queen', 0, 'check. only the queen can block', 0, 'take her back', 0, 'and you’re a piece up 😌'], rule: 'if you have a check after it, the pin may be fake' },
    { lesson: 'tr-blackburne', hook: 'how to punish a greedy player 🍽️', say: ['he takes the free pawn…', 'hit two things at once', 'he gets greedy again', 'take g2', 0, 'check', 0, 'smothered 💀'], show: { 2: ['g5e5', 'g5g2'] }, rule: 'a free pawn in the opening is often bait' },
    { lesson: 'tr-caro', hook: 'mate on move 6 in the caro-kann 😳', say: [0, 'a weird queen move…', 'he plays what he always plays', 'mate. the pawn is pinned 💀'], show: { 2: ['e2e8'], 4: ['e2e7'] }, rule: 'a pinned pawn can’t take anything' },
    { lesson: 'tr-windmill', hook: 'the most painful tactic in chess 🌀', say: ['check', 0, 'the rook takes, the bishop checks', 0, 'again', 0, 'take another one', 0, 'again', 0, 'now go for the queen', 0, 'and she’s gone 💀'], show: { 3: ['f6h8'], 11: ['f6h8', 'g5h5'] }, rule: 'rook and bishop on g7? check, take, repeat' },
    { lesson: 'tr-anastasia', hook: 'throw away the queen, mate next move 👑', say: ['the knight takes the exits away', 0, 'now give the queen', 0, 'and the rook ends it 💀'], show: { 1: ['e7g8', 'e7g6'] }, rule: 'knight on e7? look for a rook on the h file' },
    { lesson: 'tr-lucena', hook: 'how to win a rook endgame 🌉', say: ['push the king away', 0, 'rook to the 4th row. wait for it', 0, 'walk out', 0, 0, 0, 0, 0, 'one more step', 0, 'and block. that’s the bridge 😌'], rule: 'rook on the 4th row, king out, block the check' },
    { lesson: 'tr-philidor', hook: 'a pawn down? here’s how you save it 🛟', say: ['your rook makes a wall', 'he has to push the pawn', 'now run all the way back', 0, 'check', 0, 'check', 0, 'he can’t hide. draw 😌'], show: { 1: ['a6h6'] }, rule: 'hold the row until the pawn moves, then check from behind' },
    { lesson: 'tr-reti', hook: 'this looks 100% lost. it’s not 😤', say: ['walk between the two pawns', 0, 'black has to stop', 0, 'still going for both', 0, 'now help your own pawn', 0, 'push', 0, 0, 0, 'two queens. draw 😌'], show: { 1: ['g7c7', 'g7h4'] }, rule: 'walk your king towards two things at once' },
    { lesson: 'tr-breakthrough', hook: '3 pawns vs 3. you win 🚀', say: ['push the middle one', 0, 'give another one', 0, 'and this one is free', 0, 0, 0, 'new queen 👑'], rule: 'three against three? push the middle pawn' },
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
