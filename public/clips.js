// Clip maker (admin page): turns a Damage Report card and its game into a short portrait video (1080x1920) for
// YouTube Shorts, Instagram Reels and TikTok. It is made to look like someone screen-recorded the real game and edited
// it on their phone: it starts on the board, pieces slide with move sounds, the clocks run, the blunder gets a "??",
// a zoom and a shake, and the captions are short outlined meme text. Drawn on a canvas and recorded in the browser
// (MediaRecorder), so the server does no work. MP4 where the browser can record it (Chrome, Edge, Safari), WebM
// otherwise. Loaded only when an admin opens the clip maker.
// Clips.make({ card, game, url, pieces, lines, onProgress }): lines are the AI's captions (lib/clipai.js), if any
//   -> Promise<{ blob, type, ext, seconds }>
(function () {
  const W = 1080, H = 1920, FPS = 30;
  const BG = '#302e2b', INK = '#ffffff', MUTED = '#9e9b98', RED = '#ca3431', BLUNDER = '#fa412d';
  const LIGHT = '#ebecd0', DARK = '#739552', HI = 'rgba(255, 255, 51, 0.5)';
  const FONT = (px, w = 800) => `${w} ${px}px "Noto Sans", system-ui, -apple-system, "Segoe UI", Arial, sans-serif`;
  const BOARD = 1040, BX = (W - BOARD) / 2, BY = 670, SQ = BOARD / 8;

  function pickType(audio) {
    const types = [...(audio ? ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'] : []),
      'video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (const t of types) if (window.MediaRecorder && MediaRecorder.isTypeSupported(t)) return t;
    return '';
  }
  const canRecord = () => !!(window.VideoEncoder || (window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && pickType(false)));

  function loadPieces(base) {
    const names = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'], out = {};
    const one = (n, src) => new Promise((ok, no) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = no; im.src = src + n + '.svg'; });
    return Promise.all(names.map((n) => one(n, base).catch(() => one(n, '/piece/cburnett/')).then((im) => { out[n] = im; }))).then(() => out);
  }

  // the positions after each move (index 0 = the start), with what the move did (for the sound)
  function positions(hist) {
    let st = Chess.initial();
    const out = [{ board: st.board.slice(), last: null }];
    for (const h of hist) {
      const m = Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || null) === (h.promo || null));
      if (!m) break;
      const n0 = st.board.filter(Boolean).length;
      const san = Chess.notate(st, m);
      st = Chess.apply(st, m);
      out.push({ san, st, board: st.board.slice(), last: { from: h.from, to: h.to }, cap: st.board.filter(Boolean).length < n0, chk: Chess.inCheck(st, st.turn) });
    }
    return out;
  }

  // a Lichess puzzle's two positions (before and after the opponent's move), padded so that White's moves stay the odd ones
  function puzzlePositions(z) {
    const st0 = z.pos || Chess.fromFEN(z.fen), first = { board: st0.board.slice(), last: null, san: '' }, m = z.setup && Chess.findUci(st0, z.setup);
    const st = Chess.apply(st0, m), after = { san: Chess.notate(st0, m), st, board: st.board.slice(), last: { from: m.from, to: m.to }, cap: !!st0.board[m.to], chk: Chess.inCheck(st, st.turn) };
    const out = z.side === 'w' ? [first, first, after] : [first, after], w = z.win && Chess.findUci(st, z.win.u);
    if (w) { const st2 = Chess.apply(st, w); out.push({ san: z.win.san, st: st2, board: st2.board.slice(), last: { from: w.from, to: w.to }, cap: !!(st.board[w.to] || w.enPassant), chk: Chess.inCheck(st2, st2.turn) }); }   // the payoff
    return out;
  }

  // a chess tip's positions, from the lesson it belongs to (public/tips.js)
  function tipPositions(x) {
    let st = x.st; const at = (last, san, cap) => ({ san, st, board: st.board.slice(), last, cap, chk: !!last && Chess.inCheck(st, st.turn) }), out = [at(null, '', false)];
    for (const m of x.mv) { const san = Chess.notate(st, m), cap = !!(st.board[m.to] || m.enPassant); st = Chess.apply(st, m); out.push(at({ from: m.from, to: m.to }, san, cap)); }
    return out;
  }

  function lines(ctx, text, maxW) {
    const words = String(text).split(/\s+/), out = [];
    let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t; }
    if (cur) out.push(cur);
    return out;
  }
  function fit(ctx, text, maxW, maxLines, sizes, weight) {
    for (const px of sizes) { ctx.font = FONT(px, weight); const l = lines(ctx, text, maxW); if (l.length <= maxLines) return { px, l }; }
    const px = sizes[sizes.length - 1]; ctx.font = FONT(px, weight); return { px, l: lines(ctx, text, maxW).slice(0, maxLines) };
  }
  // the caption people put on reels: white, heavy, a thick black outline, centred on y; it pops in (age = seconds
  // since it appeared) and its last real word is yellow
  // an emoji as a picture, drawn once at full size: Safari's engine (the Mac app) stops drawing emoji text that was scaled up from nothing
  const EMOJI = {};
  function emoji(w, px) {
    const k = w + px; if (EMOJI[k]) return EMOJI[k];
    const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); c.width = Math.ceil(px * 1.6 * [...w].length); c.height = Math.ceil(px * 1.6);
    x.font = FONT(px, 900); x.textBaseline = 'top'; x.fillText(w, px * 0.2, px * 0.2); return (EMOJI[k] = c);
  }
  function meme(ctx, text, cy, { sizes = [80, 70, 60, 52], maxLines = 3, maxW = 940, alpha = 1, age = 9 } = {}) {
    if (!text || alpha <= 0) return;
    const f = fit(ctx, text, maxW, maxLines, sizes, 900), lh = f.px * 1.18, y0 = cy - (f.l.length * lh) / 2;
    const words = f.l.map((l) => l.split(' ')), flat = words.flat(), hiAt = flat.map((w) => /[a-z0-9]/i.test(w)).lastIndexOf(true);
    const sc = pop(age / 0.22), tilt = (1 - clamp01(age / 0.22)) * -0.05;
    ctx.save(); ctx.globalAlpha = alpha * clamp01(age / 0.06);
    ctx.translate(W / 2, cy); ctx.rotate(tilt); ctx.scale(sc, sc); ctx.translate(-W / 2, -cy);
    ctx.font = FONT(f.px, 900); ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
    ctx.lineWidth = f.px * 0.16; ctx.strokeStyle = '#000';
    const sp = ctx.measureText(' ').width;
    let n = 0;
    words.forEach((ws, i) => {
      let x = W / 2 - ctx.measureText(ws.join(' ')).width / 2;
      for (const w of ws) {
        if (/^[\p{Extended_Pictographic}\u200d\ufe0f]+$/u.test(w)) ctx.drawImage(emoji(w, f.px), x - f.px * 0.2, y0 + i * lh - f.px * 0.2);
        else { ctx.strokeText(w, x, y0 + i * lh); ctx.fillStyle = n === hiAt && flat.length > 1 ? '#ffd400' : INK; ctx.fillText(w, x, y0 + i * lh); }
        x += ctx.measureText(w).width + sp; n++;
      }
    });
    ctx.restore();
  }
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  const ease = (x) => 1 - Math.pow(1 - clamp01(x), 3);
  const pop = (x) => { x = clamp01(x); return 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2); };   // overshoots, then settles
  function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const hue = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };

  // the keywords at the end of every post caption, for search
  const KEYWORDS = 'play chess with friends online, free chess game, chess no sign up, chess link game, browser chess, chess memes, funny chess, chess with friends, online chess free, chess challenge, beat your friends at chess, chess for beginners, unblocked chess, chess unblocked, unblocked games, unblocked games for school, school games, games to play in class, games to play at school, games to play when bored, 2 player games unblocked, online games to play with friends, chromebook games, no download games, study hall games';
  const ABC = ['#e8590c', '#1c7ed6', '#9c36b5'];                                // the arrows of an A, B or C puzzle
  const STYLES = [{ kind: 'trap', bpms: [140, 145, 150], mpb: 2 }, { kind: 'phonk', bpms: [128, 132, 136], mpb: 2 }, { kind: 'lofi', bpms: [84, 88, 92], mpb: 1 }];
  const rand = (i) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };   // the same "random" every frame
  // parts of the site a clip can show off now and then (only what the site really has)
  const FEATURES = [
    { id: 'rival', icon: '⚔️', title: 'Rivalries', line: 'your head-to-head record with every friend', cap: 'and it keeps the score between you two' },
    { id: 'tour', icon: '🏆', title: 'Tournaments', line: 'run one for your friends, the site does the pairings', cap: 'we run tournaments on here too' },
    { icon: '🧩', title: 'Puzzles', line: 'type what you want to practise, like "knight forks"', cap: 'you can just type the puzzles you want' },
    { icon: '🔥', title: 'Win streaks', line: 'see who is on a run right now', cap: 'it shows who’s on a win streak' },
    { icon: '🔗', title: 'Play with a link', line: 'send a link, your friend is in. free, no ads', cap: 'you just send your friend a link' },
    { icon: '👀', title: 'Watch live', line: 'watch your friends play and talk in the game chat', cap: 'you can watch your friends play live' },
  ];
  // the built-in lines rotate from clip to clip (a counter in this browser), so even without the AI they change
  const turn = () => { let n = 0; try { n = +(localStorage.getItem('chess:clipn') || 0) + 1; localStorage.setItem('chess:clipn', String(n)); } catch {} return n; };
  // where a clip stops: a highlight on its moment (the move, or the end), a Damage Report game on its blunder; 0 for none
  function hitOf(card, plies) {
    const m = card.moment;
    if (m) return Math.min(plies, m.ply > 0 && /brilliant|tactic|comeback/.test(m.k) ? m.ply : plies);
    return card.low && card.low.ply > 0 && card.low.ply <= plies ? card.low.ply : 0;
  }
  // the puzzle in a game, only where the answer holds up: the mating move, an engine-checked brilliant move or tactic, or
  // the reply right after a blunder that takes a piece nobody can take back
  function puzzleOf(card, all, game) {
    const plies = all.length - 1, m = card.moment;
    if (/mate/i.test(card.reason || (game && game.reason) || '') && plies >= 2 && all[plies].chk) return { key: plies, kind: 'mate' };
    if (m && /brilliant|tactic/.test(m.k) && m.ply > 1 && m.ply <= plies) return { key: m.ply, kind: 'find' };
    const lp = !m && card.low && card.low.ply, re = lp && all[lp + 1];
    if (re && re.cap && re.last) {
      const V = { P: 1, N: 3, B: 3, R: 5, Q: 9 }, t = String(all[lp].board[re.last.to] || '')[1], had = all[lp].last ? String(all[lp - 1].board[all[lp].last.to] || '')[1] : '';
      if (t && t !== 'P' && V[t] > (V[had] || 0) && !Chess.legalMoves(re.st).some((x) => x.to === re.last.to)) return { key: lp + 1, kind: 'punish', piece: PIECE[t] };
    }
    return null;
  }
  // the formats this game can be made in; 'chat' and 'shutup' show the social side, only when asked for; 'pause' is the emergency pause in class
  const SOCIAL = /^(chat|shutup|watch)$/;                            // 'watch' is a live game as its spectators see it
  // how the emergency pause really works (lib/app.js pause_emergency, unpause, pause_review): change these with it
  const RULES = ['the whole board disappears', 'both clocks stop', 'only you can unpause it', 'you only get one per game', 'fake it and you can get reported'], ALERT = 2.3;
  // 'rate' (guess the rating), 'rival' (the pair's story) and 'clone' (I cloned my friend) open on the action like the cold
  // open, then rewind
  // 'crown' is the site's King of the Server (lib/king.js): the longest win streak, 5 or more, wears the crown until someone beats them
  const STORY = /^(rate|rival|clone|crown)$/;
  const CROWN = 'M2 6l4.5 4L12 3l5.5 7L22 6l-2 13H4z';                // the site's crown (main.js K_CROWN)
  // the reign that ends in a crown clip: the real streak when the game broke one, else a staged number (like the names)
  const reignOf = (card) => (card.moment && card.moment.k === 'streak' && card.moment.len >= 5 ? card.moment.len : 5 + (hue(card.id || card.w) % 9));
  // the stories in class: rules = which of RULES it shows, tell = what happens, for the AI. 'mate' needs a game that ends in checkmate
  const SCENES = {
    class: { rules: [0, 1, 2, 3, 4], tell: 'The teacher leaves and they play on.', hook: ['POV: playing chess at the back of class', 'me and my friend during maths', 'we play chess in class. it was going fine'], back: ['ok they’re gone', 'ok where were we', 'that was so close 😭'] },
    mate: { rules: [0, 1, 2], tell: '"me" was one move away from checkmate when the teacher came. The teacher leaves and "me" plays the checkmate.', hook: ['i was one move from checkmate', 'about to win in class and then this', 'worst possible time for the teacher to come 😭'], back: ['ok they’re gone. one move', 'right. where was i'] },
    again: { rules: [0, 1, 3], tell: 'The teacher leaves and they play on, but then the teacher comes back, the pause is already used, and they get caught.', hook: ['how we got caught playing chess in class', 'we really thought we got away with it', 'this is why we’re not allowed phones 😭'], back: ['ok they’re gone', 'easy'] },
    plays: { rules: [0, 1], tell: 'The teacher already saw the board, tells them to go on, and watches the end of the game.', hook: ['my teacher caught us playing chess', 'the teacher saw the whole game 😭', 'so we got caught in class'], back: ['wait what', 'is this a trap'] },
  };
  // a story this game can tell, not the one told last (in this browser)
  function sceneOf(card, game) {
    let last = ''; try { last = localStorage.getItem('chess:scene') || ''; } catch {}
    const list = Object.keys(SCENES).filter((k) => k !== last && (k !== 'mate' || /mate/i.test(card.reason || game.reason || ''))), s = list[Math.floor(Math.random() * list.length)];
    try { localStorage.setItem('chess:scene', s); } catch {}
    return s;
  }
  // the rating the player who made move k had before the game (rated games only; none while they were being placed)
  function ratingAt(game, k) {
    const r = game && game.ratings && game.ratings[k % 2 ? 'w' : 'b'];
    return r && !r.place && r.before > 0 ? Math.round(r.before) : 0;
  }
  // the pair's record around one game, from rivalry_public (White's side): the score before it and after it, the results
  // up to it, and who was on a run. null when the game is not in their list or had no winner
  function recordOf(rv, id, result) {
    const list = (rv && rv.encounters) || [], i = list.findIndex((g) => g.id && g.id === id), T = rv && rv.rival;
    if (i < 0 || !T || (result !== 'w' && result !== 'b')) return null;
    const won = result === 'w' ? 'win' : 'loss', count = (r, a) => a.filter((g) => g.result === r).length, later = list.slice(0, i);
    const w = T.w - count('win', later), l = T.l - count('loss', later), d = T.d - count('draw', later);
    const me = won === 'win' ? w : l, them = won === 'win' ? l : w, prev = list.slice(i + 1); let run = 0;
    for (const g of prev) { if (g.result === 'draw' || g.result !== prev[0].result) break; run++; }
    return { n: w + l + d, before: { me: me - 1, them }, after: { me, them }, d, run: run >= 3 ? { who: prev[0].result === won ? 'me' : 'them', n: run } : null,
      last: list.slice(i, i + 8).reverse().map((g) => (g.result === 'draw' ? 'd' : g.result === won ? 'me' : 'them')) };
  }
  // the story in one line for the AI, under the made-up names
  function storyOf(card, fmt, scene) {
    if (fmt === 'pause') return SCENES[scene].tell;
    if (fmt === 'crown') return `${card.result === 'b' ? card.w : card.b} had won ${reignOf(card)} games in a row and wore the crown. ${card.result === 'b' ? card.b : card.w} won this game and took the crown.`;
    if (fmt === 'watch') return card.moment ? 'That move is a great one.' : card.low && card.low.ply ? `That move is a blunder by ${card.low.ply % 2 ? card.w : card.b}.` : 'That move ends the game.';
    if (fmt !== 'rival') return '';
    const r = card.record, win = card.result === 'b' ? card.b : card.w, lose = card.result === 'b' ? card.w : card.b;
    if (!r) return '';
    return `This was game ${r.n} between them. Before it: ${win} ${r.before.me} wins, ${lose} ${r.before.them} wins. After it: ${r.after.me}-${r.after.them}.${r.run ? ` ${r.run.who === 'me' ? win : lose} had won the last ${r.run.n} in a row.` : ''}`;
  }
  function formats(card, game) {
    if (card.crowd) return ['crowd'];                                 // comments vs the computer (public/crowd.js) is only ever that
    if (card.tip) return ['tip'];                                     // a chess tip from the lessons
    if (card.puzzle) return ['cliff'];                                // a real Lichess puzzle, not a game
    const all = positions((game && game.hist) || []), out = ['full'];
    if (hitOf(card, all.length - 1) >= 4) out.push('cold');
    if (puzzleOf(card, all, game)) out.push('puzzle');
    if (all.length > 4) out.push('chat', 'shutup', 'watch');
    if (all.length > 8) out.push('pause', 'clone');
    if (all.length > 8 && /^[wb]$/.test(card.result || '')) out.push('crown');
    if (all.length > 8 && ratingAt(game, hitOf(card, all.length - 1) || all.length - 1)) out.push('rate');
    if (all.length > 8 && card.record && card.record.n >= 3) out.push('rival');
    return out;
  }
  // the chat in a social clip: the admin's own lines ("me: …", "them: …", anything else is the spectator), or a script.
  // Staged messages under made-up names, never the players' real chat.
  function chatScript(fmt, text, ai, nice) {
    const own = String(text || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 6).map((x) => { const m = /^(me|them|fan[23]?)\s*:\s*(.+)$/i.exec(x); return [m ? m[1].toLowerCase() : 'fan', (m ? m[2] : x).slice(0, 60)]; });
    if (own.length && (fmt === 'chat' || own.some((x) => x[0] === 'fan'))) return own;
    if (Array.isArray(ai) && ai.length) return ai;                  // written by the AI for this game (lib/clipai.js social)
    const r = (a) => a[Math.floor(Math.random() * a.length)];
    if (fmt === 'watch') return r(nice ? [                            // three messages before the big move, three right after it
      [['fan', 'ok this is getting good'], ['fan2', 'nobody say anything'], ['fan3', 'who’s winning'], ['fan', 'NO WAY'], ['fan2', 'did you all see that'], ['me', 'thanks for coming everyone']],
      [['fan2', 'i have to go in 2 min'], ['fan', 'you can’t leave now'], ['fan2', 'fine one more move'], ['fan2', 'WHAT'], ['fan', 'see'], ['them', 'why are there so many of you']],
    ] : [
      [['fan2', 'who’s winning'], ['fan', 'it’s close'], ['fan3', 'just got here what did i miss'], ['fan', 'NOOO'], ['fan2', 'why would you do that'], ['fan3', 'ok good timing']],
      [['fan', 'this is about to go wrong'], ['fan2', 'have some faith'], ['fan', 'wait for it'], ['fan2', 'oh my god'], ['fan', 'told you'], ['them', 'can everyone leave']],
      [['fan3', 'i give it 3 more moves'], ['fan', 'be nice'], ['fan2', 'they can read this you know'], ['fan', 'oh no'], ['fan3', 'that was ONE move'], ['them', 'i can read this you know']],
    ]);
    return fmt === 'shutup' ? r([
      [['fan', 'why would you move there'], ['fan', 'my little cousin plays better'], ['them', 'who invited this person'], ['fan', 'just resign already'], ['fan', 'hello??? RESIGN']],
      [['fan', 'i saw a better move'], ['fan', 'not telling you though'], ['me', 'can you not'], ['fan', 'you missed it AGAIN'], ['fan', 'i would be winning btw']],
    ]) : r([
      [['them', 'this will be quick'], ['me', 'we will see'], ['them', 'wait'], ['them', 'can i take that back'], ['me', 'no 😂']],
      [['me', 'you sure about that move?'], ['them', 'yes stop talking'], ['me', 'ok 😂'], ['them', 'OH NO'], ['them', 'rematch. now']],
    ]);
  }
  // the moves a staged clip shows, for the AI: "me: Qxf7#"
  function lastMoves(card, game) {
    const all = positions((game && game.hist) || []), end = hitOf(card, all.length - 1) || all.length - 1, winC = card.result === 'b' ? 'b' : 'w';
    return all.slice(Math.max(1, end - 7), end + 1).map((p, i) => { const k = Math.max(1, end - 7) + i; return `${(k % 2 ? 'w' : 'b') === winC ? 'me' : 'them'}: ${p.san}`; });
  }
  async function make({ card, game, url, pieces: pieceBase, lines: ai, rival, feature, format, part = 0, seed: seed0, num = 0, chat, story, ac: liveAc, onProgress }) {
    if (!canRecord()) throw new Error('This browser cannot record video. Use Chrome or Edge on a computer.');
    const pieces = await loadPieces(pieceBase || '/piece/cburnett/');
    const all = card.tip ? tipPositions(card.tip) : card.puzzle ? puzzlePositions(card.puzzle) : positions(game.hist || []);
    const winC = card.result === 'w' || card.result === 'b' ? card.result : (game.result === 'b' ? 'b' : 'w');
    const nm = { w: card.w || (game.players.w && game.players.w.name) || 'White', b: card.b || (game.players.b && game.players.b.name) || 'Black' };
    const rt = { w: card.rw, b: card.rb }, winner = nm[winC], loser = nm[winC === 'w' ? 'b' : 'w'];
    const plies = all.length - 1, mo = card.moment || null;
    // the format: 'full' (the moves around the key moment, then the end), 'cold' (opens on the blunder or the moment, then "how did we get
    // here?"), 'puzzle' (the position as a challenge: a countdown, then the answer), 'chat' / 'shutup' (the game chat)
    const fmt = formats(card, game).includes(format) ? format : 'full', cliff = fmt === 'cliff', win = (cliff && card.puzzle.win) || null, pz = cliff ? { key: win ? all.length - 1 : all.length, kind: (win ? card.puzzle.mateIn === 1 : card.puzzle.mateIn) ? 'mate' : 'find' } : fmt === 'puzzle' ? puzzleOf(card, all, game) : null, soc = SOCIAL.test(fmt), su = fmt === 'shutup', wa = fmt === 'watch', ep = fmt === 'pause', crn = fmt === 'crown', reign = crn ? reignOf(card) : 0, st = STORY.test(fmt), rec = card.record || null, cr = fmt === 'crowd' ? card.crowd : null, tip = fmt === 'tip' ? card.tip : null;
    const hitPly = hitOf(card, plies);                                // a highlight stops on its big moment instead of a blunder
    const low = cr || tip ? null : crn ? { ply: plies, label: '' } : wa ? { ply: hitPly || plies, label: '' } : soc || ep ? (su || ep ? { ply: -1, label: '' } : null) : pz ? { ply: pz.key, label: '' } : mo ? (hitPly > 0 ? { ply: hitPly, label: mo.cat } : null) : hitPly ? card.low : st ? { ply: plies, label: '' } : null;
    const plain = crn || ((st || wa) && !mo && !hitPly);                              // no blunder and no big moment: the finish is the action
    const good = mo && /brilliant|tactic/.test(mo.k), gold = !!(mo || pz || plain);
    const flip = cr ? false : tip ? tip.side === 'b' : pz ? pz.key % 2 === 0 : winC === 'b';               // the winner (the solver) sits at the bottom, like it's their recording
    const seed = seed0 != null ? seed0 : hue(card.id || winner + loser) + turn(), pick = (a) => a[seed % a.length];
    const L = ai || {};
    const feats = FEATURES.filter((f) => f.id !== 'rival' || (rival && rival.w + rival.l + rival.d > 1));
    const feat = cr || tip || soc || ep || st || fmt === 'cliff' ? null : feature ? feats.find((f) => f.id === feature || f.title === feature) || null : seed % 2 === 0 ? feats[Math.floor(seed / 2) % feats.length] : null;   // every other clip shows off another part of the site
    const lowN = low ? Math.ceil(low.ply / 2) : 0;
    const why = String(card.reason || game.reason || '').toLowerCase();
    const how = /mate/.test(why) ? 'mate' : /resign/.test(why) ? 'resign' : /time|flag/.test(why) ? 'time' : /aband|left/.test(why) ? 'left' : '';
    // clocks: each mover's time after every move, when the game had a clock
    const base = game.tc && game.tc.base ? game.tc.base * 1000 : 0, ck = base && Array.isArray(game.ck) && game.ck.length >= plies ? game.ck : null;
    const clockOf = (c, k) => { if (!base) return null; if (ck) for (let i = k; i >= 1; i--) if ((i % 2 ? 'w' : 'b') === c) return ck[i - 1]; return base; };

    // timings (seconds)
    // the music: a beat made for this clip (lib-free, synthesised), and the moves land on it
    const style = STYLES[Math.floor(seed / 7) % STYLES.length], BPM = style.bpms[seed % style.bpms.length], BEAT = 60 / BPM;
    const PER = BEAT * style.mpb, SLIDE = Math.min(0.2, PER * 0.3), LEAD = 2 * BEAT - SLIDE, PAUSE = low ? BEAT * (style.mpb === 1 ? 3 : 4) : 0;
    // the timeline: steps (ply k starts sliding in at t, over sl seconds; sl 0 is a cut) and pauses (ply k held with the
    // blunder or moment effects for len seconds)
    const steps = [], pauses = [], scn = ep ? (SCENES[story] && (story !== 'mate' || how === 'mate') ? story : 'class') : '', rules = ep ? SCENES[scn].rules.map((i) => RULES[i]) : [];
    let k0 = 0, T2 = 0, coldEnd = 0, skipAt = -1, skipN = 0, QT = 0, RV = 0, slam = -9, msgs = [], EP = 0, EB = 0, UI = 0, UE = 0, SC = 0, A2 = 0, A3 = 0, says = [], VW = 0, VR = 0, XT = 0; const no = (win && card.puzzle.no) || [];
    const CUT = 4;                                                    // more moves left than this: cut to the end
    if (soc) {                                                        // the chat fills up while the moves play; SHUT UP opens on the slam, then rewinds
      const A = su ? 1.3 : 0, GAP = 1.15; coldEnd = A;
      msgs = chatScript(fmt, chat, L.chat, gold).map(([who, text], i) => ({ who, text, t: A + 0.35 + i * GAP }));
      const tC = msgs[msgs.length - 1].t + 1.1, n = Math.max(1, Math.floor((tC - A - 0.8) / PER)), end = hitPly || plies;
      k0 = Math.max(0, end - n); let from = A + 0.6;
      if (wa) {                                                       // the big move lands right before the reactions to it
        const land = msgs[Math.min(3, msgs.length - 1)].t - 0.4; k0 = Math.max(0, end - Math.max(1, Math.floor((land - 0.3 - SLIDE) / PER) + 1));
        from = land - SLIDE - (end - k0 - 1) * PER; pauses.push({ k: end, at: land + 0.02, len: PAUSE });
      }
      for (let k = k0 + 1; k <= end; k++) steps.push({ k, t: from + (k - k0 - 1) * PER, sl: SLIDE });
      if (su) { slam = tC + 0.5; T2 = slam + 2.4 + 1.7; } else T2 = tC + 1.2;
    } else if (ep) {                                                  // in class: moves, the teacher comes, the pause and its rules, then play goes on
      const n1 = Math.floor(3.2 / PER), n2 = scn === 'mate' ? 1 : scn === 'again' ? 4 : 3; k0 = Math.max(0, plies - n1 - n2);
      let t = 0.5, k = k0 + 1; for (; k <= Math.min(plies - 1, k0 + n1); k++, t += PER) steps.push({ k, t, sl: SLIDE });
      EP = Math.max(4.1, t + 0.1); EB = EP + 1.2 + rules.length * 1.35;
      if (scn === 'plays') { says.push([EB, EB + 1.5, 'i saw the board.'], [EB + 1.6, EB + 3.1, 'unpause it.']); EB += 3.4; says.push([EB + 0.2, EB + 2, 'now finish the game.']); }
      t = EB + (scn === 'mate' ? 1.3 : 0.5); for (; k <= (scn === 'again' ? Math.min(plies - 1, k0 + n1 + 2) : plies); k++, t += PER) steps.push({ k, t, sl: SLIDE });
      T2 = t + (scn === 'mate' ? 1.7 : 0.9);
      if (scn === 'plays') { says.push([t + 0.2, t + 1.7, 'not bad.'], [t + 1.8, t + 3.5, 'detention. both of you.']); T2 = t + 3.5; }
      if (scn === 'again') { A2 = Math.max(t, EB + 2); A3 = A2 + 2.1; says.push([A3 + 0.5, A3 + 2.9, 'phones. on my desk.']); T2 = A3 + 2.9; }   // the second visit, then the close-up
    } else if (cr) {                                                  // the vote fills up, the winner is played, the computer answers
      k0 = Math.min(cr.k, plies); T2 = 3.2;
      if (cr.votes.length || cr.day > 1) { VW = 2.9; steps.push({ k: k0 + 1, t: VW + 0.9, sl: 0.35 }); T2 = VW + 3; if (plies > k0 + 1) { VR = VW + 3.2; steps.push({ k: k0 + 2, t: VR, sl: 0.35 }); T2 = VR + 1.7; } }
    } else if (tip) {                                                 // the hook, the moves with what each one does, then the tip itself
      let t = 1.9; for (let k = 1; k <= plies; k++) { steps.push({ k, t, sl: 0.25 }); t += tip.say[k - 1] ? (k === plies ? 2.3 : 1.9) : 0.95; }
      QT = t; T2 = t + 2.8;
    } else if (win) {                                                 // the hook, two tempting moves crossed out, 3-2-1, and the right move lands
      k0 = low.ply - 2; steps.push({ k: k0 + 1, t: 0.45, sl: 0.3 }); XT = 2.1; QT = XT + no.length * 1.05 + 0.1; RV = QT + 3;
      steps.push({ k: low.ply, t: RV, sl: SLIDE }); pauses.push({ k: low.ply, at: RV + SLIDE + 0.02, len: 2.5 }); T2 = RV + SLIDE + 2.6;
    } else if (cliff) {                                               // the question, the countdown, and it stops right before the answer
      k0 = low.ply - 2; steps.push({ k: k0 + 1, t: 0.45, sl: 0.3 }); QT = 1.6; RV = QT + 5; T2 = RV;   // the opponent's move first
    } else if (fmt === 'puzzle') {
      k0 = low.ply - 1; QT = 1.6; RV = QT + 5;
      steps.push({ k: low.ply, t: RV, sl: SLIDE }); pauses.push({ k: low.ply, at: RV + SLIDE + 0.05, len: 2.6 });
      T2 = RV + SLIDE + 2.9;
    } else if (st) {                                                  // frozen on the action, back a few moves (by way of the clone page), then up to it again
      const FAST = PER * (fmt === 'rate' ? 0.75 : 0.5), fs = Math.min(SLIDE, FAST * 0.6), kb = Math.max(0, low.ply - (fmt === 'clone' ? 5 : part === 2 ? 4 : 8));
      k0 = low.ply; coldEnd = 2.2; pauses.push({ k: low.ply, at: 0, len: coldEnd }); steps.push({ k: kb, t: coldEnd, sl: 0 });
      let t = coldEnd + 1;
      if (fmt === 'clone') { UI = coldEnd; UE = UI + 6.6; t = UE + 0.9; }
      for (let k = kb + 1; k <= low.ply; k++, t += FAST) steps.push({ k, t, sl: fs });
      t = t - FAST + fs;
      if (fmt === 'rate') { QT = t + 0.35; RV = QT + (part === 2 ? 2 : 3); if (part === 1) T2 = RV; else { pauses.push({ k: low.ply, at: RV, len: 2.4 }); T2 = RV + 2.6; } }   // part 1 stops before the answer
      else {
        pauses.push({ k: low.ply, at: t + 0.05, len: PAUSE }); t += PAUSE + 0.05;
        const rem = plies - low.ply;
        if (rem > CUT) { skipAt = t; skipN = Math.ceil(rem / 2); steps.push({ k: plies, t, sl: 0 }); t += 1.4; } else for (let k = low.ply + 1; k <= plies; k++, t += PER) steps.push({ k, t, sl: SLIDE });
        SC = t + 0.2; T2 = SC + (crn ? 4.9 : 2.4);                                  // the score ticks over (rival), the last caption
      }
    } else if (fmt === 'cold') {
      const FAST = PER / 2, fs = Math.min(SLIDE, FAST * 0.6), kb = Math.max(0, low.ply - 8);
      k0 = low.ply; coldEnd = PAUSE + 0.6; pauses.push({ k: low.ply, at: 0, len: coldEnd });
      steps.push({ k: kb, t: coldEnd, sl: 0 });                        // rewind: cut back a few moves
      let t = coldEnd + 0.9;
      for (let k = kb + 1; k <= low.ply; k++, t += FAST) steps.push({ k, t, sl: fs });
      const lowT0 = t - FAST + 0.5; pauses.push({ k: low.ply, at: lowT0, len: PAUSE }); t = lowT0 + PAUSE;
      const rem = plies - low.ply;
      if (rem > CUT) { skipAt = t; skipN = Math.ceil(rem / 2); steps.push({ k: plies, t, sl: 0 }); T2 = t + 2.6; }   // "12 moves later…"
      else { for (let k = low.ply + 1; k <= plies; k++, t += PER) steps.push({ k, t, sl: SLIDE }); T2 = t + (rem ? 1.1 : 1.6); }
    } else {
      const hit = low ? low.ply : plies; k0 = Math.max(0, hit - (low ? 8 : 12));
      let t = LEAD; for (let k = k0 + 1; k <= hit; k++, t += PER) steps.push({ k, t, sl: SLIDE });
      if (low) { pauses.push({ k: low.ply, at: t, len: PAUSE }); t += PAUSE; }
      const rem = plies - hit;
      if (rem > CUT) { skipAt = t; skipN = Math.ceil(rem / 2); steps.push({ k: plies, t, sl: 0 }); T2 = t + 2.6; }
      else { for (let k = hit + 1; k <= plies; k++, t += PER) steps.push({ k, t, sl: SLIDE }); T2 = t + 1.1; }
    }
    const lastP = pauses[pauses.length - 1], kEnd = steps.length ? steps[steps.length - 1].k : k0;
    const lowAt = cliff && !win ? RV : ep ? EP : su ? slam : lastP ? lastP.at : 0, lowEnd = cliff && !win ? RV + 0.8 : ep ? EB : su ? slam + 2.4 : lastP ? lastP.at + lastP.len : 0;
    const T3 = T2 + (cr || tip || pz || soc || ep || st ? 0 : 2.6), TF = T3 + (feat ? (feat.id === 'tour' ? 2.9 : 2.2) : 0), TOTAL = TF + (cr ? (cr.abc && cr.abc.length ? 4.8 : 3.6) : cliff && card.offer ? (win ? 3.4 : 4.6) : win ? 2.6 : cliff || tip ? 3.4 : pz || soc || ep || st ? 2.8 : 2);
    const landAt = (k) => { for (let i = steps.length - 1; i >= 0; i--) if (steps[i].k === k) return steps[i].t + steps[i].sl; return -9; };
    const endAt = steps.length ? steps[steps.length - 1].t + steps[steps.length - 1].sl : 0;
    const host = String(url || location.origin).replace(/^https?:\/\//, '').replace(/\/$/, ''), addr = host + (tip ? '/learn-' + tip.slug : '');

    // the captions, in the voice of someone posting their friend's game
    const secs = mo && mo.secs ? `${mo.secs} second${mo.secs === 1 ? '' : 's'}` : '', final = mo && /^final$/i.test(mo.stage);
    const MO = mo ? {
      streak: { hook: [`${loser} had won ${mo.len} in a row before this`, `${mo.len} wins in a row. this was the next game`, `we all thought ${loser} couldn’t lose`], low: ['and that’s the streak gone', `${winner} actually did it`, 'oh. it’s over 💀'], end: [`${mo.len} wins, gone in one game`, `${winner} will never shut up about this 😭`] },
      upset: { hook: [`${loser} is rated ${mo.gap} points higher. watch`, `${mo.gap} points apart. should’ve been easy`], low: ['wait. hold on', `${winner} really played that`], end: [`${mo.gap} points and it didn’t matter`, 'so much for ratings'] },
      tour: { hook: [`this was the ${String(mo.stage || 'big game').toLowerCase()} of ${mo.tourName}`, `${String(mo.stage || 'tournament game').toLowerCase()}. no second chances`], low: ['this is the moment', 'right here'], end: [final ? `${winner} wins the whole thing 🏆` : `${winner} goes through`, `${winner} earned that`] },
      scramble: { hook: [`${secs} left. look at the clock`, 'keep an eye on the clock'], low: [`with ${secs} left`, 'how'], end: [`${winner} had ${secs} left btw`, 'way too close 😭'] },
    }[mo.k] || { hook: [`i still don’t get how ${winner} saw this`, `watch what ${winner} plays here`], low: ['yeah. that', 'i had to look twice'], end: [`${winner} knew the whole time`, 'good game honestly'] } : null;
    const hook = L.hook || (MO ? pick(MO.hook) : low ? pick([`${loser} was fine until move ${lowN}`, `everything was normal until move ${lowN}`, `keep an eye on move ${lowN}`, `${loser} still thinks about move ${lowN} 😭`])
      : pick([`${loser} thought this would be a quick one`, `${winner} vs ${loser}. this got bad fast`, `nobody warned ${loser}`]));
    const lowCap = L.low || (MO ? pick(MO.low) : low ? pick([`and there it is. ${String(low.label || 'blunder').toLowerCase()}`, 'no no no', 'why. just why', `${loser} saw it one second too late`]) : '');
    const after = L.after || pick(['it doesn’t get better', 'there’s no saving this', 'and it keeps going']);
    const wait = L.wait || pick(['ok here', 'any second now', 'watch this one']), cta = L.cta || pick(['play your own friends 👇', 'who would you play first? 👇', 'go play your friends 👇']);
    const endCap = L.end || (MO ? pick(MO.end) : how === 'mate' ? pick(['checkmate', 'and that’s mate']) : how === 'resign' ? `${loser} resigned` : how === 'time' ? `${loser} ran out of time` : how === 'left' ? `${loser} just left 😭` : 'good game');
    const roast = card.line || `${winner} beat ${loser}.`;
    const side = pz ? (pz.key % 2 ? 'white' : 'black') : '', ans = pz && !cliff ? all[pz.key].san : '';
    const lv = cliff ? card.puzzle.lv : '', abc = (cliff && card.puzzle.abc) || null;
    const pzHook = cliff && card.puzzle.hook ? card.puzzle.hook : abc ? `${side} to move. A, B or C?` : lv === 'hard' ? `rated ${card.puzzle.rating}. ${side} to move. can you solve it?` : cliff ? (card.puzzle.mateIn ? pick([`${side} to move. mate in ${card.puzzle.mateIn}`, `there’s a mate in ${card.puzzle.mateIn} here. see it?`, `${side} can force checkmate. how?`]) : pick([`${side} to move. what would you play?`, `only one move wins here. ${side} to move`])) : pz ? (pz.kind === 'mate' ? pick([`${side} to move. mate in 1`, 'there’s a mate in 1 here. see it?', `${side} has checkmate. where?`])
      : pz.kind === 'punish' ? pick([`${side} to move. win the ${pz.piece}`, `${loser} just blundered. what now?`]) : pick([`${side} to move. what would you play?`])) : '';
    const pzAns = win ? win.close : pz ? (pz.kind === 'mate' ? `${ans}. checkmate` : `${ans}. did you get it?`) : '';
    const rewind = pick(['ok so how did this happen', 'let me go back a bit', 'so here’s what happened']), again = pick(['there. that one', 'still hurts', 'yep']);
    const fan = FIRST[(seed * 7) % FIRST.length] === nm.w || FIRST[(seed * 7) % FIRST.length] === nm.b ? 'Milo' : FIRST[(seed * 7) % FIRST.length];
    const mates = FIRST.filter((n) => n !== nm.w && n !== nm.b && n !== fan), whoIs = { me: winner, them: loser, fan, fan2: mates[(seed * 11) % mates.length], fan3: mates[(seed * 11 + 5) % mates.length] };
    const withFan = (s) => (s ? s.replace(/\{fan\}/g, fan) : '');
    const socHook = withFan(L.hook) || (su ? pick([`${fan} would not stop talking`, `there’s always one ${fan}`, `${fan} was only supposed to watch 😭`]) : wa ? pick(['POV: your friends are playing and you’re watching', 'watching your friends play is so stressful 😭', 'everyone came to watch this game']) : pick(['read the chat', 'they should’ve stayed quiet', 'never talk before you’ve won 😭']));
    const socEnd = withFan(L.end) || pick(['finally', 'you can actually do this 😭', 'so peaceful']);
    const socCta = withFan(L.cta) || (su ? pick(['for the friend who won’t shut up 👇', 'you know who this is for 👇']) : wa ? pick(['watch your friends play live 👇', 'come watch your friends lose 👇']) : pick(['play and talk to your friends 👇', 'who’s this in your group? 👇']));
    const epHook = L.hook || (ep && pick(SCENES[scn].hook)), epAlert = L.alert || pick(['TEACHER', 'teacher’s coming', 'act normal act normal 😭']);
    const epBack = L.back || (ep && pick(SCENES[scn].back)), epCta = L.cta || pick(['for when you’re playing in class 👇', 'you’ll need this one day 👇', 'who would you play in class? 👇']);
    // guess the rating, the rivalry, the clone
    const guess = fmt === 'rate' ? ratingAt(game, low.ply) : 0, good2 = gold && !(mo && !good && mo.k === 'comeback');
    const opts = guess ? (() => { const g = Math.round(guess / 50) * 50, at0 = seed % 3, gap = 250 + (seed % 3) * 50; return [0, 1, 2].map((i) => Math.max(50, g + (i - (g - at0 * gap < 100 ? 0 : at0)) * gap)); })() : [], right = guess ? opts.indexOf(Math.round(guess / 50) * 50) : -1;
    const sideName = low && low.ply % 2 ? 'white' : 'black';
    const rec0 = rec && fmt === 'rival' ? rec : null, sc = (o) => `${o.me}-${o.them}`;
    const rvHook = !rec0 ? '' : rec0.before.me === rec0.before.them ? pick([`${sc(rec0.before)} all time. this one breaks the tie`, `they were level at ${sc(rec0.before)}`])
      : rec0.run && rec0.run.who === 'them' ? `${winner} lost ${rec0.run.n} in a row to ${loser}. then this` : rec0.after.me === rec0.after.them ? `${winner} needed this one to catch up`
      : rec0.run ? `${loser} had already lost ${rec0.run.n} in a row to ${winner} 😭` : pick([`game ${rec0.n} between these two`, `they’ve played ${rec0.n} times and still aren’t done`]);
    const rvEnd = !rec0 ? '' : rec0.after.me === rec0.after.them ? `${sc(rec0.after)}. all level now` : rec0.before.me === rec0.before.them ? `${winner} goes ahead` : pick([`${sc(rec0.after)} now`, `so it’s ${sc(rec0.after)}. again?`]);
    const stHook = (part === 2 && pick(['ok here’s the answer', 'last chance to guess', 'did you guess it?'])) || L.hook || (fmt === 'rate' ? (good2 ? pick(['what rating finds this move?', 'guess the rating of whoever saw this']) : pick(['what rating do you think this is?', 'guess the rating. be honest', 'who plays this 😭']))
      : fmt === 'rival' ? rvHook : crn ? pick([`${loser} won ${reign} in a row. nobody could take the crown`, `${loser} was king for ${reign} wins`, `${reign} wins in a row, and then this`]) : pick([`i practised against a copy of ${loser}`, `${loser} doesn’t know i cloned them`, `i kept losing to ${loser} so i cloned them 😭`]));
    const stEnd = L.end || (fmt === 'rival' ? rvEnd : pick([`${loser} still has no idea`, 'the clone was harder honestly', 'nobody tell them 😭']));
    const stCta = (part === 1 && pick(['A, B or C? answer in part 2', 'comment your guess. answer in part 2'])) || L.cta || (fmt === 'rate' ? pick(['find out your own rating 👇', 'what’s yours? 👇']) : fmt === 'rival' ? pick(['who’s your rival? 👇', 'who do you always play? 👇']) : crn ? pick(['go take your friend’s crown 👇', 'who’d be king in your group? 👇', 'how long would you keep it? 👇']) : pick(['clone your own friends 👇', 'who would you clone? 👇']));
    const pzCta = win ? (card.puzzle.steps > 1 ? 'how does it end? comment the next move 👇' : 'did you see it in time? follow for a new puzzle every day') : abc ? 'comment A, B or C. follow for a new puzzle every day' : cliff ? pick(['comment your move. follow for a new puzzle every day', 'got it? comment it. follow for a new puzzle every day']) : pick(['would you see it in a real game? 👇', 'try it on a friend 👇']);
    const verdict = L.verdict || (mo ? pick(['it’s on the record now', 'the site saved it forever']) : null) || pick(['this is what the site said', 'the site was not kind', 'the report made it worse 😭']);

    // comments vs the computer: the captions, and the vote in an order that doesn't give the winner away
    const crT = cr && cr.votes[0], crQ = !!cr && !crT && cr.day > 1, crShare = crT ? Math.round((100 * crT.n) / cr.total) : 0, crRows = cr ? cr.votes.slice().sort((a, b) => (a.san < b.san ? -1 : 1)) : [];
    const crWon = card.result === 'w' ? 'the comments WON 👑' : card.result === 'b' ? 'checkmate. the computer wins 🤖' : 'it ends in a draw 🤝';
    const crHook = !cr ? '' : crQ ? `day ${cr.day}: nobody picked a move 😭` : !crT ? 'my comments vs the computer. day 1' : `day ${cr.day}: ${cr.total === 1 ? '1 of you' : cr.total + ' of you'} voted`;
    const crAsk = cr && cr.abc && cr.abc.length ? 'comment A, B or C 👇' : 'comment your move 👇';
    const crEnd = !cr ? '' : how || card.result ? crWon : crT || crQ ? `it played ${all[plies].san}. what now?` : 'you play white. first move?';
    // which move is on the board at time t, how far it has slid (0..1), and how far into the blunder (or moment) pause
    const at = (t) => {
      for (const p of pauses) if (t >= p.at && t < p.at + p.len) return { k: p.k, s: 1, lowT: t - p.at };
      for (let i = steps.length - 1; i >= 0; i--) { const st = steps[i]; if (t >= st.t) return { k: st.k, s: st.sl ? Math.min(1, (t - st.t) / st.sl) : 1, lowT: -1 }; }
      return { k: k0, s: 1, lowT: -1 };
    };

    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const sqXY = (i) => { const r = Math.floor(i / 8), c = i % 8, vr = flip ? 7 - r : r, vc = flip ? 7 - c : c; return [BX + vc * SQ, BY + vr * SQ]; };

    // Instagram, TikTok and Shorts put their own text and buttons over a reel (the bottom 320 px and the right side), and the feed shows only the
    // middle 4:5 of it (y 285 to 1635). So everything drawn on the background is scaled into what always shows; TOP and END are where this
    // format's drawing starts and stops. Things that belong to the whole screen (washes, the emojis, the teacher) undo it with whole().
    const [TOP, END] = tip ? [92, 1812] : pz ? [50, 1812] : soc ? [50, 1800] : ep ? [125, 1765] : cr ? [185, 1800] : fmt === 'rate' ? [115, 1735] : fmt === 'rival' ? [150, 1808] : fmt === 'clone' ? [195, 1665] : crn ? [195, 1560] : [190, 1812];
    const SAFE0 = 292, SAFE1 = 1618, FS = Math.min(0.78, (SAFE1 - SAFE0) / (END - TOP)), FX = (W - W * FS) / 2, FY = (SAFE0 + SAFE1) / 2 - FS * (TOP + END) / 2;
    const whole = (fn) => { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); fn(); ctx.restore(); }, wash = () => whole(() => ctx.fillRect(0, 0, W, H));

    function drawBoard(pos, prev, s) {
      for (let i = 0; i < 64; i++) {
        const [x, y] = sqXY(i), r = Math.floor(i / 8), c = i % 8;
        ctx.fillStyle = (r + c) % 2 ? DARK : LIGHT; ctx.fillRect(x, y, SQ, SQ);
        if (pos.last && (i === pos.last.from || i === pos.last.to)) { ctx.fillStyle = HI; ctx.fillRect(x, y, SQ, SQ); }
      }
      ctx.font = FONT(24, 700); ctx.textBaseline = 'top';            // the coordinates, like the site's board
      for (let v = 0; v < 8; v++) {
        const file = 'abcdefgh'[flip ? 7 - v : v], rank = flip ? v + 1 : 8 - v;
        ctx.textAlign = 'left'; ctx.fillStyle = v % 2 ? LIGHT : DARK; ctx.fillText(String(rank), BX + 6, BY + v * SQ + 4);
        ctx.textAlign = 'right'; ctx.fillStyle = v % 2 ? LIGHT : DARK; ctx.fillText(file, BX + (v + 1) * SQ - 6, BY + BOARD - 30);
      }
      const moving = s < 1 && pos.last ? pos.last.to : -1;
      for (let i = 0; i < 64; i++) {
        const p = i === moving ? prev.board[i] : pos.board[i];       // a captured piece stays until the mover lands
        if (p && pieces[p]) { const [x, y] = sqXY(i); ctx.drawImage(pieces[p], x + SQ * 0.03, y + SQ * 0.03, SQ * 0.94, SQ * 0.94); }
      }
      if (moving >= 0) {
        const p = pos.board[moving], [x0, y0] = sqXY(pos.last.from), [x1, y1] = sqXY(moving), e = ease(s);
        if (p && pieces[p]) ctx.drawImage(pieces[p], x0 + (x1 - x0) * e + SQ * 0.03, y0 + (y1 - y0) * e + SQ * 0.03, SQ * 0.94, SQ * 0.94);
      }
    }
    function badge(i, text, color, scale = 1) {                       // the round marker in a square's corner ("??", "#")
      if (i < 0 || scale <= 0) return;
      const [x, y] = sqXY(i), r = SQ * 0.22 * scale, cx = x + SQ - SQ * 0.14, cy = y + SQ * 0.14;
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      ctx.lineWidth = 4 * scale; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.font = FONT(Math.round(r * 1.05), 900); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, cx, cy + r * 0.06);
    }
    let T = 0;                                                        // the time of the frame being drawn
    function crownAt(x, y, d, rot = 0, a = 1, sx = 1, sy = 1) {
      if (a <= 0) return;
      ctx.save(); ctx.globalAlpha *= a; ctx.translate(x, y); ctx.rotate(rot); ctx.scale((d / 24) * sx, (d / 24) * sy); ctx.translate(-12, -11);
      const p = new Path2D(CROWN); ctx.shadowColor = 'rgba(247,198,49,.7)'; ctx.shadowBlur = d * 0.2; ctx.fillStyle = '#f7c631'; ctx.fill(p); ctx.shadowColor = 'transparent';
      ctx.lineWidth = 0.9; ctx.lineJoin = 'round'; ctx.strokeStyle = '#6b4e00'; ctx.stroke(p); ctx.restore();
    }
    // the King's crown on the board: on their king (it follows a king move), tipping off as the king falls; on the new King's at the end
    function kingCrown(pos, s, t) {
      const c = t >= T2 ? winC : winC === 'w' ? 'b' : 'w', i = pos.board.indexOf(c + 'K'); if (i < 0) return;
      let [x, y] = sqXY(i); if (pos.last && pos.last.to === i && s < 1) { const [x0, y0] = sqXY(pos.last.from), e = ease(s); x = x0 + (x - x0) * e; y = y0 + (y - y0) * e; }
      const f = t >= T2 ? 0 : ease((t < coldEnd ? t - 0.7 : t >= lowAt ? t - lowAt - 0.3 : 0) / 0.6);
      crownAt(x + SQ * (0.5 + 0.42 * f), y + SQ * (-0.08 + 0.58 * f), SQ * 1.05, f * 1.8);
    }
    // the site's full-screen "THE KING HAS FALLEN." (main.js kingPlay, main.css #kingFx), u = seconds since it began
    function kingFx(u) {
      const cx = W / 2, cy = 640, hit = 0.85, rise = 2.7;
      let g = ctx.createRadialGradient(cx, cy, 0, cx, cy, H * 0.62); g.addColorStop(0, '#3c2d08'); g.addColorStop(1, '#050504'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const q = u > hit && u < hit + 0.5 ? 16 * (1 - (u - hit) / 0.5) : 0;
      ctx.save(); ctx.translate(Math.sin(u * 90) * q, Math.cos(u * 75) * q); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const ra = clamp01((u - 0.6) / 0.4); if (ra > 0) { ctx.save(); ctx.globalAlpha = ra; ctx.translate(cx, cy); ctx.rotate(u * 0.35); g = ctx.createRadialGradient(0, 0, 60, 0, 0, 470); g.addColorStop(0, 'rgba(247,198,49,.3)'); g.addColorStop(1, 'rgba(247,198,49,0)'); ctx.fillStyle = g; for (let i = 0; i < 16; i++) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 470, (i / 16) * Math.PI * 2, (i / 16) * Math.PI * 2 + 0.14); ctx.fill(); } ctx.restore(); }
      for (const h of [hit, hit + 0.15, rise]) { const a = (u - h) / 0.8; if (a > 0 && a < 1) { ctx.save(); ctx.globalAlpha = 0.9 * (1 - a); ctx.lineWidth = 9; ctx.strokeStyle = '#f7c631'; ctx.beginPath(); ctx.arc(cx, cy, 40 + 380 * ease(a), 0, Math.PI * 2); ctx.stroke(); ctx.restore(); } }
      const sh = (u - hit) / 0.9; if (sh > 0 && sh < 1) for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2, d = (300 + (i % 4) * 80) * ease(sh); ctx.save(); ctx.globalAlpha = 1 - sh; ctx.translate(cx + Math.cos(a) * d, cy + Math.sin(a) * d); ctx.rotate(a + sh * 9); ctx.fillStyle = '#f7c631'; ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(11, 14); ctx.lineTo(-11, 14); ctx.fill(); ctx.restore(); }
      if (u < rise) {                                                 // it drops, squashes, tips over
        const d = clamp01((u + 0.25) / (hit + 0.25)), b = clamp01((u - hit) / 0.35), f = ease((u - 1.3) / 0.5), sq = b > 0 && b < 1 ? Math.sin(b * Math.PI) * 0.22 : 0;
        crownAt(cx + 60 * f, cy - 520 * (1 - d * d) + 70 * f, 270, -0.4 * (1 - d) + 1.83 * f, 1 - 0.45 * f, 1 + sq, 1 - sq);
      } else { const z = pop((u - rise) / 0.35); crownAt(cx, cy, 300 * z); }   // and stands up again, for the new King
      const line = (s, y, at, px, col, big) => { const a = clamp01((u - at) / 0.25); if (a <= 0) return; ctx.save(); ctx.globalAlpha = a; ctx.translate(cx, y); const z = big ? 1 + 1.2 * Math.pow(1 - a, 2) : 0.9 + 0.1 * a; ctx.scale(z, z); ctx.font = FONT(px, big ? 900 : 700); ctx.fillStyle = col; if (big) { ctx.shadowColor = 'rgba(247,198,49,.5)'; ctx.shadowBlur = 40; } ctx.fillText(s, 0, 0, 800); ctx.restore(); };
      line('THE KING HAS FALLEN.', 960, 1.0, 88, '#fff', true);
      line(`${loser} and ${/^(8|11|18|8\d)$/.test(reign) ? 'an' : 'a'} ${reign}-game win streak`, 1065, 1.5, 48, '#d9d8d6'); line(`defeated by ${winner}`, 1135, 2.0, 48, '#d9d8d6');
      line('A NEW KING HAS RISEN.', 1275, rise, 82, '#f7c631', true); line(`Long live ${winner}`, 1375, rise + 0.4, 54, '#fff');
      ctx.restore();
      const fl = (u - hit) / 0.45; if (fl > 0 && fl < 1) { ctx.fillStyle = `rgba(255,246,208,${0.7 * (1 - fl)})`; ctx.fillRect(0, 0, W, H); }
    }
    function bar(c, y, k, active) {                                   // a player row like the game page: avatar, name, rating, clock
      rrect(ctx, BX, y, 76, 76, 8); ctx.fillStyle = `hsl(${hue(nm[c]) % 360}, 45%, 45%)`; ctx.fill();
      ctx.font = FONT(44, 800); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(nm[c]).slice(0, 1).toUpperCase(), BX + 38, y + 40);
      ctx.font = FONT(40, 700); ctx.textAlign = 'left'; ctx.fillStyle = INK; ctx.fillText(nm[c], BX + 96, y + 38);
      let w = ctx.measureText(nm[c]).width;
      if (crn && (c === winC) === (T >= T2)) { crownAt(BX + 96 + w + 42, y + 36, 60); w += 72; }   // the crown after the name, like on the site
      if (rt[c]) { ctx.font = FONT(36, 500); ctx.fillStyle = MUTED; ctx.fillText(`(${rt[c]})`, BX + 96 + w + 14, y + 39); }
      const ms = clockOf(c, k);
      if (ms == null) return;
      const bw = 220, bx = BX + BOARD - bw;
      rrect(ctx, bx, y + 4, bw, 72, 6); ctx.fillStyle = c === 'w' ? (active ? '#ffffff' : '#989795') : (active ? '#262421' : '#21201d'); ctx.fill();
      ctx.font = FONT(46, 700); ctx.textAlign = 'right';
      ctx.fillStyle = active && ms < 20e3 ? RED : c === 'w' ? '#262421' : active ? '#fff' : '#8b8987';
      ctx.fillText(clock(ms), bx + bw - 22, y + 42);
    }
    // the site's own cards, drawn from its CSS (main.css .dmgcd and the Rivalries list) at S times their size
    const ACC = { slight: '#8fa3b8', dominant: '#81b64c', brutal: '#ee6a3c', complete: '#fa412d', comeback: '#f7c631' };
    const spaced = (em) => { if ('letterSpacing' in ctx) ctx.letterSpacing = em; };
    function circle(x, cy, d, name, side, S) {                        // .rvcir: the player's initial in a circle
      ctx.beginPath(); ctx.arc(x + d / 2, cy, d / 2, 0, Math.PI * 2); ctx.fillStyle = side === 'a' ? '#ebecd0' : '#4b4845'; ctx.fill();
      if (side === 'b') { ctx.lineWidth = S; ctx.strokeStyle = '#5d5a56'; ctx.stroke(); }
      ctx.font = FONT(Math.round(d * 0.45), 800); ctx.fillStyle = side === 'a' ? '#302e2b' : '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(name || '?')[0].toUpperCase(), x + d / 2, cy + S);
    }
    function dmgCard(a) {                                             // the Damage Report card from the home page
      const sc = pop(a); if (sc <= 0) return;
      const S = 2.85, w = 340 * S, x = -w / 2, P = 16 * S, cb = card.kind === 'comeback', acc = mo ? '#f7c631' : cb ? ACC.comeback : ACC[card.band] || ACC.slight;
      ctx.font = FONT(Math.round(16.3 * S), 700); const ln = lines(ctx, roast, w - 2 * P).slice(0, 4);
      const h = 14 * S + 12 * S + 8 * S + 66 * S + 12 * S + ln.length * 22 * S + 8 * S + 14 * S + 14 * S, y = -h / 2;
      ctx.save(); ctx.translate(W / 2, BY + BOARD * 0.52); ctx.rotate(-0.025 * (1 - clamp01(a))); ctx.scale(sc, sc);
      ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 12;
      rrect(ctx, x, y, w, h, 12 * S);
      let g;
      if (card.band === 'complete' && !cb) { g = ctx.createRadialGradient(x + w * 0.85, y, 0, x + w * 0.85, y, w * 1.2); g.addColorStop(0, '#5a1b14'); g.addColorStop(0.55, '#251513'); g.addColorStop(1, '#1d1b19'); }
      else { g = ctx.createLinearGradient(x, y, x + w * 0.5, y + h); const top = card.band === 'brutal' && !cb ? '#38261f' : cb ? '#3a3320' : '#2f2c28'; g.addColorStop(0, top); g.addColorStop(1, '#201f1c'); }
      ctx.fillStyle = g; ctx.fill(); ctx.shadowColor = 'transparent';
      ctx.save(); ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.016)';                       // the faint check pattern
      for (let yy = y, i = 0; yy < y + h; yy += 19 * S, i++) for (let xx = x + (i % 2) * 19 * S; xx < x + w; xx += 38 * S) ctx.fillRect(xx, yy, 19 * S, 19 * S);
      ctx.fillStyle = acc; ctx.fillRect(x, y, 4 * S, h);               // the band colour down the left
      ctx.restore();
      ctx.lineWidth = S; ctx.strokeStyle = card.band === 'complete' ? '#fa412d77' : 'rgba(255,255,255,0.07)'; rrect(ctx, x, y, w, h, 12 * S); ctx.stroke();
      let yy = y + 14 * S;
      ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.font = FONT(Math.round(11.5 * S), 900); spaced(`${1.15 * S}px`);
      const tag = String(mo ? mo.cat : cb ? 'Comeback' : card.label || 'Damage').toUpperCase();
      ctx.fillStyle = acc; ctx.fillText(tag, x + P, yy); const tw = ctx.measureText(tag).width;
      ctx.fillStyle = MUTED; ctx.fillText('JUST NOW', x + P + tw + 8 * S, yy); spaced('0px');
      yy += 12 * S + 8 * S;
      const win = card.result, scW = 78 * S;
      [['w', 'a'], ['b', 'b']].forEach(([c, side], i) => {            // .dmgp rows
        const cy = yy + 15 * S + i * 36 * S, isW = win === c;
        circle(x + P, cy, 30 * S, nm[c], side, S);
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = FONT(Math.round(16 * S), isW ? 900 : 700); ctx.fillStyle = isW ? '#fff' : MUTED;
        const nx = x + P + 38 * S; ctx.fillText(nm[c], nx, cy + S, w - 2 * P - scW - 120 * S);
        const nw = Math.min(ctx.measureText(nm[c]).width, w - 2 * P - scW - 120 * S);
        if (rt[c]) { ctx.font = FONT(Math.round(13.5 * S), 700); ctx.fillStyle = MUTED; ctx.fillText(String(rt[c]), nx + nw + 8 * S, cy + S); }
        ctx.textAlign = 'right'; ctx.font = FONT(Math.round(16 * S), 900); ctx.fillStyle = isW ? '#81b64c' : MUTED; ctx.fillText(isW ? '1' : '0', x + w - P - scW - 14 * S, cy + S);
      });
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = acc;    // .dmgsc: the score
      ctx.font = FONT(Math.round((cb || (mo && String(mo.big).length > 3) ? 35 : 48) * S), 900); ctx.fillText(mo ? String(mo.big) : cb ? '↺' : String(Math.round(card.score || 0)), x + w - P - scW / 2, yy + 26 * S, scW + 10 * S);
      ctx.font = FONT(Math.round(10.5 * S), 900); spaced(`${1.25 * S}px`); ctx.fillText(String(mo ? mo.unit : cb ? 'Comeback' : card.label || '').toUpperCase(), x + w - P - scW / 2, yy + 58 * S, scW + 20 * S); spaced('0px');
      yy += 66 * S + 12 * S;
      ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.font = FONT(Math.round(16.3 * S), 700); ctx.fillStyle = '#f2f1ec';
      ln.forEach((l, i) => ctx.fillText(l, x + P, yy + i * 22 * S));
      yy += ln.length * 22 * S + 8 * S;
      ctx.font = FONT(Math.round(12.8 * S), 700); ctx.fillStyle = MUTED; ctx.fillText(String(card.headline || card.detail || ''), x + P, yy, w - 2 * P);
      if (card.band === 'complete' && !cb) {                           // the stamp
        ctx.save(); ctx.translate(x + w - 70 * S, y + h - 52 * S); ctx.rotate(-0.157); ctx.font = FONT(Math.round(16 * S), 900); spaced(`${2.2 * S}px`);
        const st = (card.id || '').charCodeAt(0) % 2 ? 'FINISHED' : 'NO SURVIVORS', sw = ctx.measureText(st).width + 18 * S;
        ctx.globalAlpha *= 0.85; ctx.lineWidth = 3 * S; ctx.strokeStyle = '#fa412dcc'; ctx.strokeRect(-sw / 2, -12 * S, sw, 24 * S);
        ctx.fillStyle = '#fa412dcc'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(st, 0, S); spaced('0px'); ctx.restore();
      }
      ctx.restore();
    }
    function rivalCard(a, y0) {                                       // the "Rivalries to watch" panel from the home page
      const S = 2.85, w = 340 * S, x = (W - w) / 2, P = 18 * S, h = 150 * S, y = y0;
      ctx.save(); ctx.globalAlpha = a; ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 12;
      rrect(ctx, x, y, w, h, 10 * S); ctx.fillStyle = '#262522'; ctx.fill(); ctx.shadowColor = 'transparent';
      ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.font = FONT(Math.round(17 * S), 800); ctx.fillStyle = '#fff'; ctx.fillText('Rivalries', x + P, y + P);
      const cy = y + P + 52 * S, aw = rival.w, bw = rival.l;
      circle(x + P, cy, 30 * S, nm.w, 'a', S); circle(x + w - P - 30 * S, cy, 30 * S, nm.b, 'b', S);
      ctx.font = FONT(Math.round(16 * S), 700); ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
      ctx.textAlign = 'left'; ctx.fillText(nm.w, x + P + 38 * S, cy + S, 100 * S); ctx.textAlign = 'right'; ctx.fillText(nm.b, x + w - P - 38 * S, cy + S, 100 * S);
      ctx.font = FONT(Math.round(21 * S), 800); ctx.textAlign = 'center';   // .rvw .n: the score, the leader in white
      const mid = W / 2, dash = '–';
      ctx.fillStyle = aw >= bw ? '#fff' : '#77756f'; ctx.fillText(String(aw), mid - 22 * S, cy + S);
      ctx.fillStyle = bw >= aw ? '#fff' : '#77756f'; ctx.fillText(String(bw), mid + 22 * S, cy + S);
      ctx.font = FONT(Math.round(17 * S), 800); ctx.fillStyle = '#5a5855'; ctx.fillText(dash, mid, cy + S);
      const tier = String((rival.tier && rival.tier.label) || 'Rivals').toUpperCase(), games = rival.w + rival.l + rival.d;
      const why = `${games} game${games === 1 ? '' : 's'}${rival.d ? ` · ${rival.d} draw${rival.d === 1 ? '' : 's'}` : ''}${rival.streak && rival.streak.n > 1 ? ` · ${rival.streak.who === 'me' ? nm.w : nm.b} won the last ${rival.streak.n}` : ''}`;
      ctx.font = FONT(Math.round(10.2 * S), 800); spaced(`${1 * S}px`); const tw = ctx.measureText(tier).width + 18 * S; spaced('0px');
      ctx.font = FONT(Math.round(12.5 * S), 600); const ww = ctx.measureText(why).width, tot = tw + 8 * S + ww, ty = cy + 40 * S;
      let tx = mid - tot / 2;
      rrect(ctx, tx, ty - 10 * S, tw, 20 * S, 10 * S); ctx.fillStyle = '#f7c63126'; ctx.fill();
      ctx.font = FONT(Math.round(10.2 * S), 800); spaced(`${1 * S}px`); ctx.fillStyle = '#f7c631'; ctx.textAlign = 'center'; ctx.fillText(tier, tx + tw / 2, ty + S); spaced('0px');
      ctx.font = FONT(Math.round(12.5 * S), 600); ctx.fillStyle = MUTED; ctx.textAlign = 'left'; ctx.fillText(why, tx + tw + 8 * S, ty + S);
      ctx.restore();
    }

    // a small label in a box (spectator, SHUT UP...), in CSS pixels; returns its width
    function tag(x, cy, text, { px, pad, h, bg, fg, line, sp = 0.08, r = 4 }) {
      ctx.font = FONT(px, 900); spaced(`${px * sp}px`); const w = ctx.measureText(text).width + pad * 2;
      if (x != null) {
        rrect(ctx, x, cy - h / 2, w, h, r); ctx.fillStyle = bg; ctx.fill(); if (line) { ctx.lineWidth = 1; ctx.strokeStyle = line; ctx.stroke(); }
        ctx.fillStyle = fg; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(text, x + pad, cy + 0.6);
      }
      spaced('0px'); return w;
    }
    const SPEC = { px: 8.9, pad: 5, h: 14, bg: '#ffffff1a', fg: '#c3c2c1', sp: 0.04 }, SUACT = { px: 9.3, pad: 7, h: 16, bg: '#e6394633', fg: '#ffb3b9', line: '#e6394688' }, SUBADGE = { px: 9, pad: 6, h: 16, bg: '#e63946', fg: '#fff', sp: 0.1 };
    // the game chat, drawn to the measurements of the site's own panel (main.css #gchat, #specbar, #gclog, #gcForm), in CSS
    // pixels scaled up: tabs, who is watching, the messages (white's name cream, black's blue), the message box
    function chatPanel(t) {
      const S = 960 / 360, told = su && t >= slam + 0.3, pressed = su && t >= slam - 0.55, hasFan = wa || msgs.some((m) => m.who === 'fan');
      const top = hasFan ? 88 : 51, H0 = top + 170 + 63;
      ctx.save(); ctx.translate(60, 940); ctx.scale(S, S);
      rrect(ctx, 0, 0, 360, H0, 10); ctx.fillStyle = '#262522'; ctx.fill(); ctx.clip();
      ctx.fillStyle = '#1f1e1b'; ctx.fillRect(0, 0, 360, 51); ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(0, 50, 360, 1);
      rrect(ctx, 14, 9, 68, 33.5, 8); ctx.fillStyle = '#161512'; ctx.fill(); rrect(ctx, 16, 11, 64, 29.5, 6); ctx.fillStyle = '#1f1e1b'; ctx.fill();
      ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.font = FONT(11.8, 800); spaced('1.2px');
      ctx.fillStyle = '#fff'; ctx.fillText('CHAT', 48.5, 26.3); spaced('0px');
      if (wa) {                                                       // what a spectator reads on the game page
        const n = 3 + msgs.filter((m) => t >= m.t).length; ctx.textAlign = 'left'; ctx.fillStyle = '#81b64c'; ctx.beginPath(); ctx.arc(18, 69.5, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.font = FONT(14, 700); ctx.fillStyle = '#fff'; ctx.fillText('You are spectating', 30, 69.8); const w = ctx.measureText('You are spectating').width; ctx.font = FONT(14, 500); ctx.fillStyle = '#a09f9d'; ctx.fillText(`· ${n} watching`, 35 + w, 69.8);
      } else if (hasFan) {                                            // the bar with who is watching
        ctx.textAlign = 'left'; ctx.font = FONT(13.4, 400); ctx.fillStyle = '#a09f9d'; ctx.fillText('Watching', 8, 69.5);
        ctx.font = FONT(13.4, 700); const nw = ctx.measureText(fan).width, bw = tag(null, 0, 'SHUT UP', told ? SUBADGE : SUACT);
        const rw = told ? 6 + tag(null, 0, 'Let them talk', SUACT) : 0;
        rrect(ctx, 75, 58, nw + bw + 22 + rw, 22.5, 11.2); ctx.fillStyle = told ? '#e6394622' : '#ffffff0d'; ctx.fill();
        ctx.font = FONT(13.4, 700); ctx.fillStyle = '#fff'; ctx.fillText(fan, 85, 69.8);
        tag(85 + nw + 8, 69.3, 'SHUT UP', told ? SUBADGE : SUACT);
        if (told) tag(85 + nw + 8 + bw + 6, 69.3, 'Let them talk', { ...SUACT, bg: '#ffffff14', fg: '#ddd', line: 'rgba(255,255,255,.07)' });
      }
      // each message flows like text: name, badges, words, the button, wrapping at the panel's edge
      const seen = msgs.filter((m) => t >= m.t), rows = told ? [...seen, { sys: true, t: slam + 0.3 }] : seen, LH = 21, X0 = 12, XR = 348;
      let y = 0, tap = null; const draw = [];
      rows.forEach((m) => {
        const y0 = y + 2, a = clamp01((t - m.t) / 0.12);
        if (m.sys) { draw.push([a, () => {
          ctx.fillStyle = '#e6394614'; rrect(ctx, X0, y0, XR - X0, 25, 4); ctx.fill(); ctx.fillStyle = '#e63946'; ctx.fillRect(X0, y0, 3, 25);
          ctx.textAlign = 'left'; ctx.font = FONT(12, 400); ctx.fillStyle = '#fff'; ctx.fillText('🤐', X0 + 6, y0 + 13);
          ctx.font = 'italic ' + FONT(13.1, 800); ctx.fillStyle = '#a09f9d'; ctx.fillText(`${winner} told ${fan} to SHUT UP.`, X0 + 25, y0 + 13.3);
        }]); y = y0 + 27; return; }
        const n = whoIs[m.who], isFan = /^fan/.test(m.who), side = m.who === 'me' ? winC : m.who === 'them' ? (winC === 'w' ? 'b' : 'w') : '';
        let x = X0, ly = y0 + LH / 2;
        const put = (w, gap, fn) => { if (x > X0 && x + w > XR) { x = X0; ly += LH; } const px = x, py = ly; draw.push([a, () => fn(px, py)]); x += w + gap; return [px, py]; };
        const text = (str, wt, col, gap) => { ctx.font = FONT(14.4, wt); put(ctx.measureText(str).width, gap, (px, py) => { ctx.font = FONT(14.4, wt); ctx.textAlign = 'left'; ctx.fillStyle = col; ctx.fillText(str, px, py + 0.4); }); };
        text(n, 700, side === 'w' ? '#e9e6d3' : side === 'b' ? '#8fc1ff' : '#fff', 4);
        if (isFan && told) put(tag(null, 0, 'SHUT UP', SUBADGE), 4, (px, py) => tag(px, py, 'SHUT UP', SUBADGE));
        if (isFan) put(tag(null, 0, 'SPECTATOR', SPEC), 4, (px, py) => tag(px, py, 'SPECTATOR', SPEC));
        for (const w of m.text.split(' ')) text(w, 400, '#fff', 3.75);
        if (isFan && !told && !wa) {
          const last = m === seen[seen.length - 1], st = last && pressed ? { ...SUACT, bg: '#e63946', fg: '#fff' } : SUACT; x += 6;
          const at0 = put(tag(null, 0, 'SHUT UP', SUACT), 0, (px, py) => tag(px, py, 'SHUT UP', st)); if (last) tap = at0;
        }
        y = ly + LH / 2 + 2;
      });
      const scroll = Math.max(0, y + 8 - 162);                         // the log keeps its end in view
      ctx.save(); ctx.beginPath(); ctx.rect(0, top, 360, 170); ctx.clip(); ctx.translate(0, top + 8 - scroll); ctx.textBaseline = 'middle';
      for (const [a, fn] of draw) { ctx.globalAlpha = a; fn(); }
      ctx.restore();
      const fy = top + 170; ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(0, fy, 360, 1);
      rrect(ctx, 8, fy + 9, 230, 45, 8); ctx.fillStyle = '#1f1e1b'; ctx.fill();
      ctx.save(); ctx.beginPath(); ctx.rect(24, fy, 199, 60); ctx.clip(); ctx.textAlign = 'left'; ctx.font = FONT(15, 400); ctx.fillStyle = '#757575'; ctx.fillText('Message everyone in this game…', 24, fy + 32); ctx.restore();
      for (const [bx, bw, col, sh, label] of [[244, 46, '#454441', '#2a2926', 'GIF'], [296, 56, '#81b64c', '#45753c', 'Send']]) {
        rrect(ctx, bx, fy + 15, bw, 38, 8); ctx.fillStyle = sh; ctx.fill(); rrect(ctx, bx, fy + 13, bw, 37.5, 8); ctx.fillStyle = col; ctx.fill();
        ctx.textAlign = 'center'; ctx.font = FONT(13.4, 800); ctx.fillStyle = '#fff'; ctx.fillText(label, bx + bw / 2, fy + 32);
      }
      ctx.restore();
      if (tap && t > slam - 1.1 && t < slam) {                         // the finger on the button
        ctx.font = FONT(96, 400); ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = '#fff';
        ctx.fillText('👆', 60 + (tap[0] + 34) * S, 940 + (top + 8 - scroll + tap[1] + 5) * S + 60 * (1 - ease((t - slam + 1.1) / 0.4)));
      }
    }
    // the tournament page's knockout bracket (main.css .kb, .km, .kchamp), in CSS pixels scaled up: the final gets decided,
    // the champion lights up, and it scrolls sideways like the page does (age = seconds on screen)
    const others = FIRST.filter((n) => n !== nm.w && n !== nm.b), o1 = others[seed % others.length], o2 = others[(seed + 5) % others.length];
    function bracketCard(a, age, y0) {
      const S = 2.3, PW = 612, PH = 372, VIEW = 1020, fin = age > 1.1, champ = age > 1.45, G = '#81b64c', K = '#4a4845';
      const pan = (PW * S - VIEW) * ease(clamp01((age - 0.6) / 1));
      ctx.save(); ctx.globalAlpha = a; ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 40;
      rrect(ctx, (W - VIEW) / 2, y0, VIEW, PH * S, 10 * S); ctx.fillStyle = '#262522'; ctx.fill(); ctx.shadowColor = 'transparent'; ctx.clip();
      ctx.translate((W - VIEW) / 2, y0); ctx.scale(S, S); ctx.textBaseline = 'middle';
      ctx.textAlign = 'left'; ctx.font = FONT(17.6, 800); ctx.fillStyle = '#fff'; ctx.fillText('Knockout', 18, 31);
      ctx.textAlign = 'right'; ctx.font = FONT(12.8, 700); ctx.fillStyle = '#a09f9d'; ctx.fillText(`${fin ? 3 : 2} / 3 played`, VIEW / S - 18, 31);
      ctx.beginPath(); ctx.rect(18, 48, VIEW / S - 36, PH); ctx.clip(); ctx.translate(-pan / S, 0);
      const head = (cx, name, small) => { ctx.textAlign = 'center'; ctx.font = FONT(12.5, 700); spaced('1px'); ctx.fillStyle = '#fff'; ctx.fillText(name, cx, 68); ctx.font = FONT(10.9, 700); spaced('.4px'); ctx.fillStyle = '#a09f9d'; ctx.fillText(small, cx, 88); spaced('0px'); };
      const line = (col, pts) => { ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.lineJoin = 'miter'; ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); };
      const match = (x, y, w, border, ps, foot) => {
        rrect(ctx, x + 1, y + 1, w - 2, 109, 9); ctx.fillStyle = '#1f1e1b'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = border; ctx.stroke();
        ps.forEach(([sd, name, sc], i) => {
          const cy = y + 20.5 + i * 38, won = sc === 1, lost = sc === 0;
          ctx.save(); if (lost) ctx.globalAlpha *= 0.5;
          rrect(ctx, x + 12, cy - 9, 22, 18, 5); ctx.fillStyle = '#3a3936'; ctx.fill(); ctx.textAlign = 'center'; ctx.font = FONT(10.9, 700); ctx.fillStyle = '#a09f9d'; ctx.fillText(String(sd), x + 23, cy + 0.6);
          ctx.textAlign = 'left'; ctx.font = FONT(14.7, 700); ctx.fillStyle = won ? G : '#fff'; ctx.fillText(name, x + 42, cy + 0.8);
          if (name === winner) { const nw = ctx.measureText(name).width; tag(x + 42 + nw + 5, cy + 1, 'YOU', { ...SPEC, px: 9.9, h: 15 }); }
          if (won) { rrect(ctx, x + w - 36, cy - 12, 24, 24, 6); ctx.fillStyle = '#45753c'; ctx.fill(); }
          if (sc != null) { ctx.textAlign = 'center'; ctx.font = FONT(14.7, 800); ctx.fillStyle = '#fff'; ctx.fillText(String(sc), x + w - 24, cy + 0.8); }
          ctx.restore();
          ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(x + 2, y + 39 + i * 38, w - 4, 1);
        });
        ctx.textAlign = 'left'; ctx.font = FONT(11.5, 700); ctx.fillStyle = '#a09f9d'; ctx.fillText(foot, x + 12, y + 94);
      };
      const small = '1 game (Armageddon if drawn)', A = 20, B = 246, C = 472;
      head(A + 95, 'SEMI-FINALS', small); head(B + 95, 'FINAL', small); head(C + 60, 'CHAMPION', '');
      match(A, 109, 190, '#3a3936', [[1, winner, 1], [4, o1, 0]], 'Final score');
      match(A, 236, 190, '#3a3936', [[2, o2, 0], [3, loser, 1]], 'Final score');
      match(B, 172.5, 190, '#f7c631', [[1, winner, fin ? 1 : null], [3, loser, fin ? 0 : null]], fin ? 'Final score' : 'Live');
      line(G, [[A + 190, 164.5], [A + 208, 164.5], [A + 208, 291.5], [A + 190, 291.5]]); line(K, [[A + 209, 228], [B, 228]]);
      line(fin ? G : K, [[B + 190, 228], [B + 208, 228]]); line(K, [[B + 208, 228], [C, 228]]);
      const cs = champ ? pop((age - 1.45) / 0.3) * 0.12 + 0.88 : 1;   // the champion's card
      ctx.save(); ctx.translate(C + 60, 228); ctx.scale(cs, cs); rrect(ctx, -59, -63.5, 118, 127, 11);
      if (champ) { const g = ctx.createLinearGradient(-40, -63, 40, 63); g.addColorStop(0, '#4a3f1c'); g.addColorStop(1, '#1f1e1b'); ctx.fillStyle = g; } else ctx.fillStyle = '#1f1e1b';
      ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = champ ? '#f7c631' : K; if (!champ) ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
      ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = FONT(28.8, 400); ctx.save(); if (!champ) { ctx.globalAlpha *= 0.4; ctx.filter = 'grayscale(1)'; } ctx.fillText('🏆', 0, -23); ctx.restore();
      ctx.fillStyle = champ ? '#f7c631' : '#fff'; ctx.font = FONT(17.6, 700); ctx.fillText(champ ? winner : '?', 0, 13, 100);
      ctx.fillStyle = champ ? '#f7c631' : '#a09f9d'; ctx.font = FONT(champ ? 11.5 : 10, 700); spaced(champ ? '.9px' : '.4px'); ctx.fillText(champ ? 'THAT’S YOU!' : 'TO BE DECIDED', 0, 38); spaced('0px');
      ctx.restore(); ctx.restore();
    }
    // the site's full-screen SHUT UP (main.css #suOverlay): age = seconds since the slam
    function suSlam(age) {
      const g = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, H * 0.6); g.addColorStop(0, '#3a0000'); g.addColorStop(1, '#000'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 3; i++) { const a = (age - 0.1 - i * 0.2) / 1.1; if (a > 0 && a < 1) { ctx.globalAlpha = 1 - a; ctx.lineWidth = 12; ctx.strokeStyle = '#e63946'; ctx.beginPath(); ctx.arc(W / 2, H * 0.42, 60 + a * 1000, 0, Math.PI * 2); ctx.stroke(); } }
      ctx.globalAlpha = 1; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const z = 1 + 2.2 * (1 - ease(age / 0.22)), sh = age < 1 ? 14 * (1 - age) : 0;
      ctx.save(); ctx.translate(W / 2 + Math.sin(age * 95) * sh, 700 + Math.cos(age * 80) * sh); ctx.scale(z, z); ctx.font = FONT(290, 900);
      [['SHUT', -130], ['UP.', 140]].forEach(([w, y]) => { ctx.fillStyle = '#f0f'; ctx.fillText(w, 10, y); ctx.fillStyle = '#0ff'; ctx.fillText(w, -10, y); ctx.fillStyle = '#fff'; ctx.fillText(w, 0, y); }); ctx.restore();
      if (age > 0.45) { const p = pop((age - 0.45) / 0.3); ctx.save(); ctx.translate(W / 2, 1110); ctx.scale(p, p); ctx.font = FONT(170, 900); ctx.fillStyle = '#ffd23f'; ctx.fillText(fan.toUpperCase(), 0, 0, 980); ctx.restore(); }
      if (age > 0.8) { ctx.globalAlpha = clamp01((age - 0.8) / 0.2); ctx.font = FONT(50, 800); ctx.fillStyle = '#ff8d95'; ctx.fillText('THE PLAYERS HAVE HAD ENOUGH.', W / 2, 1270, 980); ctx.globalAlpha = 1; }
      if (age < 0.16) { ctx.fillStyle = `rgba(255,255,255,${0.85 * (1 - age / 0.16)})`; ctx.fillRect(0, 0, W, H); }
    }
    // the emergency pause, like the game page (main.css #emergBtn, #pausedOv, .epaused): the button, then the board with
    // no pieces and the "Game paused" card with I'm back
    function button(cx, cy, w, h, label, bg, sh, px, down, icon) {
      const d = down ? h * 0.06 : 0;
      if (!down) { rrect(ctx, cx - w / 2, cy - h / 2 + h * 0.08, w, h, h * 0.18); ctx.fillStyle = sh; ctx.fill(); }
      rrect(ctx, cx - w / 2, cy - h / 2 + d, w, h, h * 0.18); ctx.fillStyle = bg; ctx.fill();
      ctx.font = FONT(px, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText(label, cx + (icon ? px * 0.75 : 0), cy + d + px * 0.05);
      if (icon) {
        const x = cx - ctx.measureText(label).width / 2 - px * 0.45, s = px * 0.052;
        ctx.save(); ctx.translate(x - 12 * s, cy + d - 12 * s); ctx.scale(s, s); ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(12, 12, 9, 0, Math.PI * 2); ctx.moveTo(10, 9); ctx.lineTo(10, 15); ctx.moveTo(14, 9); ctx.lineTo(14, 15); ctx.stroke(); ctx.restore();
      }
    }
    const finger = (x, y, a) => { if (a <= 0) return; ctx.save(); ctx.globalAlpha = clamp01(a * 3); ctx.font = FONT(120, 400); ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = '#fff'; ctx.fillText('👆', x, y + 90 * (1 - ease(a))); ctx.restore(); };
    function pausedBoard(t) {
      for (let i = 0; i < 64; i++) { const r = Math.floor(i / 8), c = i % 8; ctx.fillStyle = (r + c) % 2 ? '#1e1d18' : '#1b1a17'; ctx.fillRect(BX + c * SQ, BY + r * SQ, SQ, SQ); }
      const S = 2.75, p = pop((t - EP) / 0.25), w = 330 * S, h = 174 * S;
      ctx.save(); ctx.translate(W / 2, BY + BOARD / 2 - 60); ctx.scale(p, p);
      ctx.shadowColor = '#000'; ctx.shadowBlur = 90; ctx.shadowOffsetY = 40; rrect(ctx, -w / 2, -h / 2, w, h, 12 * S); ctx.fillStyle = '#262522'; ctx.fill(); ctx.shadowColor = 'transparent';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.font = FONT(20.8 * S, 700); ctx.fillText('Game paused', 0, -54 * S);
      ctx.fillStyle = '#a09f9d'; ctx.font = FONT(14.4 * S, 600); ctx.fillText('Emergency pause. Clocks are stopped', 0, -21 * S); ctx.fillText('for up to 10 minutes.', 0, 0);
      button(0, 44 * S, 112 * S, 44 * S, 'I\'m back', '#81b64c', '#45753c', 15 * S, t > EB - 0.18);
      ctx.restore();
    }
    // the teacher: a stern figure from the chest up, arms folded, light on the glasses. (0, 0) is the chin; look is -1..1
    // (where the eyes point), glare 0..1 lights the glasses up
    function teacher(look, glare) {
      const path = (d, fill, stroke, lw) => { const p = new Path2D(d); if (fill) { ctx.fillStyle = fill; ctx.fill(p); } if (stroke) { ctx.lineWidth = lw; ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = stroke; ctx.stroke(p); } };
      const lin = (x0, y0, x1, y1, a, b) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, a); g.addColorStop(1, b); return g; };
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = 50;
      const coat = 'M-58 22 C-130 44 -196 62 -214 128 C-232 210 -240 330 -244 760 L250 760 C240 330 232 210 214 128 C196 62 130 44 58 22 Z';
      path(coat, lin(-240, 0, 240, 0, '#3d4a66', '#1b2233')); ctx.shadowColor = 'transparent';
      path('M-52 18 L0 118 L52 18 L40 -20 L-40 -20 Z', '#eef0f3');                                        // shirt
      path('M-36 -44 L-36 24 C-20 52 20 52 36 24 L36 -44 Z', '#b9805f'); path('M-36 -22 C-14 14 20 14 36 -10 L36 -44 L-36 -44 Z', '#8f5d43');   // neck, in the chin's shadow
      path('M-15 48 L15 48 L10 74 L24 250 L0 284 L-24 250 L-10 74 Z', lin(0, 48, 0, 280, '#c8313a', '#7d1a22'));                                  // tie
      path('M-54 14 L-15 50 L-44 92 L-76 30 Z', '#fff'); path('M54 14 L15 50 L44 92 L76 30 Z', '#d5d9e0');  // collar
      path('M-78 28 L-22 262 L-52 760 L-160 760 L-128 128 L-104 104 L-126 84 Z', '#2c374f'); path('M78 28 L22 262 L52 760 L160 760 L128 128 L104 104 L126 84 Z', '#232c41');   // lapels
      // folded arms
      path('M-226 236 C-214 210 -168 214 -120 236 L132 300 C158 310 158 356 128 362 L-150 372 C-212 372 -240 320 -226 236 Z', lin(-220, 220, 130, 370, '#46557a', '#2a3550'), '#151b29', 5);
      path('M226 236 C214 206 168 206 124 236 L-104 304 C-134 316 -134 362 -100 366 L150 384 C214 384 240 320 226 236 Z', lin(-120, 300, 230, 240, '#394768', '#232c43'), '#151b29', 5);
      path('M-104 304 L-78 296 L-72 368 L-100 366 C-134 362 -134 316 -104 304 Z', '#eef0f3');
      path('M-112 312 C-140 304 -168 310 -170 330 C-172 356 -146 364 -110 360 Z', '#c98f6b'); path('M-164 326 L-132 326 M-166 340 L-132 340', null, '#8f5d43', 4);
      // head
      path('M-98 -128 C-112 -132 -118 -112 -112 -92 C-108 -76 -98 -70 -90 -76 Z', '#b9805f'); path('M98 -128 C112 -132 118 -112 112 -92 C108 -76 98 -70 90 -76 Z', '#9c6a4d');
      path('M-96 -150 C-98 -80 -84 -36 -48 -8 C-22 10 22 10 48 -8 C84 -36 98 -80 96 -150 C92 -226 -92 -226 -96 -150 Z', lin(-90, -200, 100, 0, '#d9a27c', '#a87152'));
      path('M-104 -118 C-122 -196 -92 -252 -26 -258 C48 -268 112 -232 106 -118 L92 -138 C92 -176 74 -192 46 -196 C6 -200 -34 -184 -66 -192 C-84 -182 -92 -160 -92 -136 Z', lin(-100, -250, 100, -120, '#4a4a52', '#1f1f25'));   // grey-black hair, parted
      path('M-60 -240 C-30 -252 10 -252 34 -246', null, 'rgba(255,255,255,.18)', 7);
      path('M-52 -28 C-28 -8 28 -8 52 -28 C34 6 -34 6 -52 -28 Z', 'rgba(60,30,20,.16)');                    // jaw shade
      path('M-4 -112 C-12 -88 -16 -74 -8 -68 C0 -64 8 -66 12 -72', null, '#8f5d43', 5);                    // nose
      path('M-34 -34 C-16 -44 16 -44 34 -30', null, '#6d3a2b', 7); path('M-44 -26 L-34 -34 M46 -20 L34 -30', null, '#8f5d43', 4);   // a flat, unimpressed mouth
      path('M-70 -70 C-62 -58 -54 -52 -50 -40 M70 -68 C62 -56 56 -50 54 -38', null, 'rgba(110,65,45,.55)', 4);
      // eyes under heavy brows, and the glasses
      for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.ellipse(s * 42, -114, 21, 12, 0, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
        ctx.beginPath(); ctx.arc(s * 42 + look * 10, -113, 9, 0, Math.PI * 2); ctx.fillStyle = '#1c1310'; ctx.fill();
        path(s < 0 ? 'M-68 -130 L-16 -116 L-16 -128 L-68 -142 Z' : 'M68 -130 L16 -116 L16 -128 L68 -142 Z', '#b27a59');
        rrect(ctx, s * 42 - 35, -138, 70, 50, 14); ctx.fillStyle = `rgba(214,232,255,${0.1 + 0.88 * glare})`; ctx.fill(); ctx.lineWidth = 7; ctx.strokeStyle = '#15161b'; ctx.stroke();
        path(s < 0 ? 'M-64 -98 L-40 -130 M-50 -96 L-30 -122' : 'M20 -98 L44 -130 M34 -96 L54 -122', null, `rgba(255,255,255,${0.45 * (1 - glare)})`, 5);
      }
      path('M-8 -120 C-4 -126 4 -126 8 -120 M-77 -122 L-98 -128 M77 -122 L98 -128', null, '#15161b', 7);
      path('M-84 -158 C-62 -162 -36 -154 -12 -138 L-14 -150 C-36 -168 -62 -176 -82 -172 Z M84 -158 C62 -162 36 -154 12 -138 L14 -150 C36 -168 62 -176 82 -172 Z', '#1c1c22');   // brows
      ctx.restore();
    }
    // under the board: the button, then the note the site shows while the moves are hidden; the teacher stomps in beside it
    function pauseUnder(t) {
      const a = t < A2 || !A2 ? t - ALERT : t - A2, out = scn === 'plays' || (A2 && t >= A2) ? 0 : ease((t - (EB - 1.1)) / 0.7), away = ease((t - EP - 1.4) / 0.3) * (1 - ease((t - EP - 4.2) / 0.3));
      if (a > 0 && out < 1 && !(A3 && t >= A3)) {
        const walk = Math.min(3, a / 0.28), step = Math.floor(walk), x = W + 260 - 455 * ((step + ease(walk - step)) / 3) + 520 * out;   // three heavy steps
        const bob = a < 0.84 ? Math.abs(Math.sin(walk * Math.PI)) * -26 : Math.sin(t * 1.8) * 3, glare = Math.max(0, 1 - Math.abs(a - 1.15) / 0.3, 1 - Math.abs(t - EP - 5.4) / 0.35, ...says.map((x) => 1 - Math.abs(t - x[0] - 0.2) / 0.25));
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.translate(x - 40, 1400 + bob); ctx.rotate(-0.03 * (1 - away)); ctx.scale(0.88, 0.88); teacher(-1 + 2 * away, glare); ctx.restore();
      }
      if (A3 && t >= A3) whole(() => {                                 // caught: the teacher fills the screen
        const u = t - A3, z = 1.45 + 0.2 * ease(u / 0.35) + 0.02 * u;
        ctx.fillStyle = `rgba(0,0,0,${0.8 * clamp01(u / 0.15)})`; ctx.fillRect(0, 0, W, H);
        ctx.save(); ctx.translate(W / 2 + (u < 0.4 ? Math.sin(u * 80) * 14 * (1 - u / 0.4) : 0), 1000); ctx.scale(z, z); teacher(0, Math.max(0, 1 - Math.abs(u - 0.45) / 0.35)); ctx.restore();
      });
      for (const [from, to, text] of says) if (t >= from && t < to) whole(() => {   // what the teacher says
        const big = A3 && t >= A3, z = pop((t - from) / 0.22); ctx.font = FONT(big ? 66 : 54, 800);
        const tl = lines(ctx, text, big ? 760 : 470), lh = big ? 80 : 66, w = Math.max(...tl.map((l) => ctx.measureText(l).width)) + 76, h = tl.length * lh + 50, x = big ? W / 2 : 655 - w / 2, y = big ? 1370 : 1215;
        ctx.save(); ctx.translate(x, y); ctx.scale(z, z); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 30; ctx.fillStyle = '#fff'; ctx.beginPath();
        if (big) { ctx.moveTo(-34, -h / 2 + 4); ctx.lineTo(0, -h / 2 - 52); ctx.lineTo(34, -h / 2 + 4); } else { ctx.moveTo(w / 2 - 6, -18); ctx.lineTo(w / 2 + 62, 34); ctx.lineTo(w / 2 - 6, 26); } ctx.fill();
        rrect(ctx, -w / 2, -h / 2, w, h, 30); ctx.fill(); ctx.shadowColor = 'transparent'; ctx.fillStyle = '#1c1b19'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        tl.forEach((l, i) => ctx.fillText(l, 0, (i - (tl.length - 1) / 2) * lh + 3)); ctx.restore();
      });
      const bx = 385;
      if (t < EP) button(bx, 1640, 590, 118, 'Emergency pause', '#454441', '#2a2926', 48, t > EP - 0.18, true);
      else if (t < EB) { rrect(ctx, 90, 1594, 590, 92, 12); ctx.fillStyle = '#262421'; ctx.fill(); ctx.font = FONT(32, 600); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#a09f9d'; ctx.fillText('Moves are hidden during the pause', bx, 1641, 560); }
      if (t < EP + 0.05) finger(bx + 90, 1650, (t - (EP - 0.75)) / 0.45);
      if (t > EP && t < EB + 0.05) finger(W / 2 + 40, 1165, (t - (EB - 0.7)) / 0.4);
    }
    // under the board in guess the rating: three answers, a countdown on them, then the real rating
    function ratePanel(t) {
      const w = 290, g = 22, x0 = (W - 3 * w - 2 * g) / 2, y = 1590, a = ease((t - coldEnd) / 0.3), shown = part !== 1 && t >= RV;
      if (a <= 0) return;
      ctx.save(); ctx.globalAlpha = a;
      opts.forEach((o, i) => {
        const x = x0 + i * (w + g), win = shown && i === right;
        if (shown && !win) ctx.globalAlpha = 0.35; else ctx.globalAlpha = a;
        const z = win ? 0.9 + 0.1 * pop((t - RV) / 0.3) : 1;
        ctx.save(); ctx.translate(x + w / 2, y + 65); ctx.scale(z, z);
        rrect(ctx, -w / 2, -57, w, 130, 20); ctx.fillStyle = win ? '#45753c' : '#2a2926'; ctx.fill(); rrect(ctx, -w / 2, -65, w, 130, 20); ctx.fillStyle = win ? '#81b64c' : '#454441'; ctx.fill();
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = FONT(40, 900); ctx.fillStyle = win ? '#fff' : '#f7c631'; ctx.fillText('ABC'[i], -w / 2 + 30, 3);
        ctx.textAlign = 'center'; ctx.font = FONT(62, 900); ctx.fillStyle = '#fff'; ctx.fillText(String(o), 24, 4); ctx.restore();
      });
      ctx.globalAlpha = 1;
      if (t >= QT && t < RV) { rrect(ctx, x0, y + 160, 3 * w + 2 * g, 14, 7); ctx.fillStyle = '#262522'; ctx.fill(); rrect(ctx, x0, y + 160, Math.max(14, (3 * w + 2 * g) * (1 - (t - QT) / (RV - QT))), 14, 7); ctx.fillStyle = '#f7c631'; ctx.fill(); }
      ctx.restore();
    }
    // the rivalry's score under the board (the Rivalries look): names, the score, the last results; it ticks over at SC
    function rivalPanel(t) {
      const after = t >= SC, s = after ? rec.after : rec.before, x = 70, w = W - 140, y = 1572, h = 232, z = after ? pop((t - SC) / 0.35) : 1;
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 40; rrect(ctx, x, y, w, h, 24); ctx.fillStyle = '#262522'; ctx.fill(); ctx.shadowColor = 'transparent';
      ctx.textBaseline = 'middle'; ctx.font = FONT(46, 800); ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(winner, x + 40, y + 82, 260); ctx.textAlign = 'right'; ctx.fillText(loser, x + w - 40, y + 82, 260);
      ctx.textAlign = 'center'; ctx.font = FONT(88, 900); ctx.fillStyle = '#5a5855'; ctx.fillText('–', W / 2, y + 82); ctx.fillStyle = s.them >= s.me ? '#fff' : '#77756f'; ctx.textAlign = 'left'; ctx.fillText(String(s.them), W / 2 + 44, y + 86);
      ctx.save(); ctx.translate(W / 2 - 44, y + 86); ctx.scale(z, z); ctx.textAlign = 'right'; ctx.fillStyle = after ? '#81b64c' : s.me >= s.them ? '#fff' : '#77756f'; ctx.fillText(String(s.me), 0, 0); ctx.restore();
      const L8 = after ? rec.last : rec.last.slice(0, -1), dw = 50, x1 = W / 2 - (rec.last.length * dw) / 2 + dw / 2;   // green: the winner here won it, red: they lost it
      rec.last.forEach((r, i) => { const on = i < L8.length; ctx.beginPath(); ctx.arc(x1 + i * dw, y + 178, 17, 0, Math.PI * 2); ctx.fillStyle = !on ? '#3a3936' : r === 'me' ? '#81b64c' : r === 'them' ? '#fa412d' : '#8b8987'; ctx.fill(); });
      ctx.restore();
    }
    // the vote under the board: a bar for each of the most requested moves, filling up together; then the winner lights up. It
    // stays inside the part of the screen Instagram keeps free of its caption and buttons (y under 1590, x under 940)
    function votePanel(t) {
      const x = 100, w = 830, rh = 68, y = 1300, best = crT.n, e = ease((t + 0.25) / 2.7), won = t >= VW;
      crRows.forEach((v, i) => {
        const yy = y + i * rh, top = v === crT, a = won && !top ? 0.4 : 1, bw = w - 300, f = (v.n / best) * e, z = won && top ? 1 + 0.05 * (1 - ease((t - VW) / 0.4)) : 1;
        ctx.save(); ctx.globalAlpha = a; ctx.translate(x + w / 2, yy + 28); ctx.scale(z, z); ctx.translate(-x - w / 2, -yy - 28); ctx.textBaseline = 'middle';
        ctx.font = FONT(42, 900); ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.fillText((v.l ? v.l + ' ' : '') + v.san, x, yy + 30, 132);
        rrect(ctx, x + 140, yy + 4, bw, 50, 12); ctx.fillStyle = '#2f2d2a'; ctx.fill();
        rrect(ctx, x + 140, yy + 4, Math.max(24, bw * f), 50, 12); ctx.fillStyle = won && top ? '#81b64c' : won ? '#6b6966' : '#f7c631'; ctx.fill();
        ctx.textAlign = 'right'; ctx.fillStyle = won && top ? '#81b64c' : '#fff'; ctx.fillText(won ? `${Math.round((100 * v.n) / cr.total)}%` : String(Math.round(v.n * e)), x + w, yy + 30, 140);
        ctx.restore();
      });
    }
    // the clone page (index.html #cloneOnly, main.css .cl*): type a name, Analyze, the games being read, the profile, Play.
    // The profile's numbers are staged, like the names
    function clonePage(t) {
      const S = 2.6, w = 376, x = (W / S - w) / 2, y = 205, u = t - UI, P = 16, iw = w - 2 * P, X = x + P;
      ctx.fillStyle = 'rgba(0,0,0,.55)'; wash();
      ctx.save(); ctx.scale(S, S); ctx.translate(0, 30 * (1 - ease(u / 0.25)));
      ctx.shadowColor = '#000'; ctx.shadowBlur = 60; rrect(ctx, x, y, w, 432, 12); ctx.fillStyle = '#262522'; ctx.fill(); ctx.shadowColor = 'transparent';
      const txt = (s, tx, ty, px, wt, col, al = 'left') => { ctx.font = FONT(px, wt); ctx.fillStyle = col; ctx.textAlign = al; ctx.textBaseline = 'middle'; ctx.fillText(s, tx, ty); };
      spaced('1.2px'); txt('WHOSE STYLE?', X, y + 26, 12.5, 700, '#a09f9d'); spaced('0px');
      const typed = loser.slice(0, Math.max(0, Math.floor((u - 0.35) / 0.09)));
      rrect(ctx, X, y + 42, iw - 104, 46, 8); ctx.fillStyle = '#1f1e1b'; ctx.fill(); txt(typed, X + 14, y + 66, 17, 600, '#fff');
      if (u < 1.6 && Math.floor(u * 3) % 2 === 0) { ctx.font = FONT(17, 600); ctx.fillStyle = '#fff'; ctx.fillRect(X + 15 + ctx.measureText(typed).width, y + 55, 1.6, 21); }
      button(X + iw - 46, y + 65, 92, 44, 'Analyze', '#81b64c', '#45753c', 15, u > 1.55 && u < 1.75);
      ctx.save();
      if (u > 1.7) {
        const f = clamp01((u - 1.7) / 1.5), n = Math.max(1, Math.round(40 * f));
        txt(f < 1 ? `Studying ${loser}'s games… ${n} of 40` : 'Built from 40 games', X, y + 112, 15, 600, '#a09f9d');
        if (f < 1) { rrect(ctx, X, y + 128, iw, 9, 4.5); ctx.fillStyle = '#1f1e1b'; ctx.fill(); rrect(ctx, X, y + 128, Math.max(9, iw * f), 9, 4.5); ctx.fillStyle = '#81b64c'; ctx.fill(); }
        else {
          const v = u - 3.2, tags = [['Attacker', 'Early queen'], ['Plays fast', 'Favourite tactic: fork']];
          tags.forEach((row, j) => { let tx = X; row.forEach((s, i) => { const q = pop((v - (j * 2 + i) * 0.1) / 0.25); ctx.font = FONT(14.5, 700); const tw = ctx.measureText(s).width + 24; if (v > (j * 2 + i) * 0.1) { ctx.save(); ctx.translate(tx + tw / 2, y + 146 + j * 36); ctx.scale(q, q); rrect(ctx, -tw / 2, -14, tw, 28, 14); ctx.fillStyle = '#3a3150'; ctx.fill(); txt(s, 0, 0.6, 14.5, 700, '#e4d8fb', 'center'); ctx.restore(); } tx += tw + 7; }); });
          [['Aggression', 62 + (seed % 27)], ['Tactical', 45 + (seed % 31)], ['Risk-taking', 58 + (seed % 35)]].forEach(([s, val], i) => {
            const e = ease((v - 0.3 - i * 0.12) / 0.5), yy = y + 222 + i * 32; txt(s, X, yy, 14.5, 700, '#a09f9d');
            rrect(ctx, X + 112, yy - 5, iw - 156, 10, 5); ctx.fillStyle = '#1f1e1b'; ctx.fill(); if (e > 0) { rrect(ctx, X + 112, yy - 5, Math.max(10, (iw - 156) * e * val / 100), 10, 5); ctx.fillStyle = '#a57fd8'; ctx.fill(); }
            txt(String(Math.round(val * e)), X + iw, yy, 14.5, 700, '#fff', 'right');
          });
          ctx.globalAlpha = clamp01((v - 0.7) / 0.2); button(X + iw / 2, y + 350, iw, 60, `Play ${loser}'s clone`, '#81b64c', '#45753c', 21.6, u > 6.2); txt('Clone games are practice: not rated.', X, y + 406, 13.5, 600, '#a09f9d'); ctx.globalAlpha = 1;
        }
      }
      ctx.restore(); ctx.restore();
      finger(S * (X + iw - 40), S * (y + 72), u < 1.95 ? (u - 1.1) / 0.35 : 0); finger(W / 2 + 60, S * (y + 358), (u - 5.6) / 0.4);
    }
    function countdown(n, f) {                                        // the puzzle's 5…1, a ring that empties each second
      const sc = 1 + 0.25 * (1 - ease(Math.min(1, f / 0.25)));
      ctx.save(); ctx.translate(W / 2, 155); ctx.scale(sc * 0.62, sc * 0.62);   // above the caption, so no piece is covered
      ctx.beginPath(); ctx.arc(0, 0, 150, 0, Math.PI * 2); ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fill();
      ctx.lineWidth = 14; ctx.strokeStyle = '#f7c631'; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, 0, 150, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - f)); ctx.stroke();
      ctx.font = FONT(180, 900); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(n), 0, 10);
      ctx.restore();
    }
    function arrow(from, to, a, color) {                                     // the blunder, drawn like an engine arrow
      const [x0, y0] = sqXY(from), [x1, y1] = sqXY(to), ang = Math.atan2(y1 - y0, x1 - x0), len = Math.hypot(x1 - x0, y1 - y0) - SQ * 0.32;
      ctx.save(); ctx.globalAlpha = a; ctx.translate(x0 + SQ / 2, y0 + SQ / 2); ctx.rotate(ang); ctx.fillStyle = color || 'rgba(250, 65, 45, 0.85)';
      ctx.fillRect(0, -SQ * 0.09, len - SQ * 0.25, SQ * 0.18);
      ctx.beginPath(); ctx.moveTo(len, 0); ctx.lineTo(len - SQ * 0.32, -SQ * 0.25); ctx.lineTo(len - SQ * 0.32, SQ * 0.25); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    function burst(age, set, n = 14) {                                // emojis flying up
      if (age < 0 || age > 2.2) return;
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let i = 0; i < n; i++) {
        const d = rand(i + set.length) * 0.4, a = age - d; if (a < 0) continue;
        const x = 80 + rand(i * 3 + 1) * (W - 160), y = H + 60 - a * (700 + rand(i * 7) * 600), sz = 70 + rand(i * 5) * 70;
        ctx.globalAlpha = clamp01(1 - (a - 1.2) / 0.8); ctx.font = FONT(Math.round(sz), 400);
        ctx.fillText(set[i % set.length], x + Math.sin(a * 4 + i) * 30, y);
      }
      ctx.restore();
    }
    // the background: the board itself, softly blurred and dark (last frame's board, so it moves with the game). Made
    // at a third of the size with a wide blur and scaled up smoothly, so it stays soft rather than blocky
    const bgc = document.createElement('canvas'); bgc.width = 360; bgc.height = 640;
    const bgx = bgc.getContext('2d');
    let bgN = 0;
    function frame(t) {
      if (bgN++ % 3 === 0) { bgx.filter = 'blur(18px)'; bgx.drawImage(cv, FX + BX * FS, FY + BY * FS, BOARD * FS, BOARD * FS, -60, -60, 480, 760); bgx.filter = 'none'; }   // the blur is slow: every third frame is plenty
      ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.globalAlpha = 0.85; ctx.drawImage(bgc, 0, 0, W, H); ctx.globalAlpha = 1;
      const vg = ctx.createRadialGradient(W / 2, H * 0.55, 200, W / 2, H * 0.55, H * 0.75);
      vg.addColorStop(0, 'rgba(0,0,0,0.45)'); vg.addColorStop(1, 'rgba(0,0,0,0.85)'); ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
      const done = t >= T2, r = done ? { k: kEnd, s: 1, lowT: -1 } : at(t);
      T = t;
      if (crn && t >= SC && t < T2) return kingFx(t - SC);
      if (su && t < coldEnd) return suSlam(t + 0.12);                 // SHUT UP opens on the slam itself
      if (su && t >= slam && t < slam + 2.4) return suSlam(t - slam);
      ctx.save(); ctx.translate(FX, FY); ctx.scale(FS, FS); scene(t, done, r); ctx.restore();
    }
    function scene(t, done, r) {
      const pos = all[r.k], prev = all[Math.max(0, r.k - 1)];
      const top = flip ? 'w' : 'b', bot = flip ? 'b' : 'w', turn = r.k % 2 ? 'b' : 'w', over = r.k === plies && r.s >= 1;

      // the blunder: a quick zoom into the square with a shake, easing back out before play goes on
      ctx.save();
      const hid = ep && t >= EP && t < EB;
      if (cr) { ctx.translate(W * 0.14, 390 - 0.72 * (BY - 96)); ctx.scale(0.72, 0.72); }
      if (ep || st) { ctx.translate(W * 0.1, 90); ctx.scale(0.8, 0.8); }
      if (soc) { ctx.translate(W * 0.25, 22); ctx.scale(0.5, 0.5); }  // a smaller board, the chat under it
      ctx.beginPath(); ctx.rect(-W, BY - 190, 3 * W, BOARD + 340); ctx.clip();   // the zoom stays under the caption
      if (r.lowT >= 0 && pos.last) {
        const [x, y] = sqXY(pos.last.to), cx = x + SQ / 2, cy = y + SQ / 2;
        const z = 1 + 0.07 * ease(r.lowT / 0.25) * (1 - ease((r.lowT - (PAUSE - 0.35)) / 0.35));
        const sh = r.lowT < 0.35 ? Math.sin(r.lowT * 90) * 14 * (1 - r.lowT / 0.35) : 0;
        ctx.translate(cx + sh, cy); ctx.scale(z, z); ctx.translate(-cx, -cy);
      } else {                                                        // the camera: a slow drift, and a punch on captures and checks
        let z = 1.0 + 0.015 * Math.sin(t * 0.6);
        if (!done && pos.last && (pos.cap || pos.chk) && r.k) { const a = t - landAt(r.k); if (a >= 0 && a < 0.5) z += 0.035 * Math.exp(-a * 9); }
        if (over && !done && steps.length) { const a = t - endAt; if (a >= 0 && a < 0.6) z += 0.06 * Math.exp(-a * 7); }
        const cx = W / 2, cy = BY + BOARD / 2;
        ctx.translate(cx, cy); ctx.scale(z, z); ctx.translate(-cx, -cy);
      }
      bar(top, BY - 96, r.k, !over && turn === top);
      bar(bot, BY + BOARD + 20, r.k, (!over || cliff) && turn === bot);
      if (hid) pausedBoard(t); else drawBoard(pos, prev, r.s);
      if (crT && r.k === k0) for (const v of cr.votes.slice().reverse()) { const top = v === crT; if (t < VW || top) arrow(v.from, v.to, (0.35 + (0.5 * v.n) / crT.n) * ease((t + 0.25) / 0.6), top && t >= VW ? '#81b64c' : '#f7a531'); }   // the asked-for moves, drawn on the board
      if (cr && cr.abc && !card.result && !how && t >= T2) cr.abc.forEach((o, i) => { const a = ease((t - T2 - i * 0.25) / 0.25); if (a > 0) { arrow(o.from, o.to, 0.8 * a, ABC[i]); badge(o.to, 'ABC'[i], ABC[i], 1.6 * a); } });   // the comments' choices
      if (abc && t >= QT) abc.forEach((o, i) => { const sq = (q) => 'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8, a = ease((t - QT - i * 0.25) / 0.25); if (a > 0) { arrow(sq(o.u), sq(o.u.slice(2)), 0.8 * a, ABC[i]); badge(sq(o.u.slice(2)), 'ABC'[i], ABC[i], 1.6 * a); } });   // three moves to pick from
      no.forEach((u, i) => { const sq = (q) => 'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8, from = XT + i * 1.05, a = t < RV ? ease((t - from) / 0.2) : 0; if (a > 0) { const old = t > from + 1.05 ? 0.35 : 0.85; arrow(sq(u), sq(u.slice(2)), old * a, BLUNDER); badge(sq(u.slice(2)), '✕', BLUNDER, 1.6 * pop((t - from) / 0.25)); } });   // tempting, and wrong
      if (tip && !done && tip.show && tip.show[r.k]) for (const u of tip.show[r.k]) { const sq = (q) => 'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8, a = ease((t - landAt(r.k) - 0.15) / 0.25); if (a > 0) arrow(sq(u), sq(u.slice(2)), 0.85 * a, '#f7a531'); }   // what the move does
      if (low && !gold && r.k === low.ply && r.lowT >= 0) arrow(pos.last.from, pos.last.to, clamp01((r.lowT - 0.15) / 0.15));
      if (low && !plain && (!mo || good) && r.k === low.ply && pos.last) badge(pos.last.to, pz ? (pz.kind === 'mate' ? '#' : '!!') : good ? '!!' : '??', pz || good ? '#26c2a3' : BLUNDER, r.lowT >= 0 ? pop(r.lowT / 0.3) : 1);
      if (crn) kingCrown(pos, r.s, t);
      if (over && how === 'mate' && !crn) badge(pos.board.indexOf(winC === 'w' ? 'bK' : 'wK'), '#', RED);   // the mated king
      ctx.restore();
      if (r.lowT >= 0) {                                              // the blunder: a white flash, then a red pulse round the edges
        if (r.lowT < 0.18 && t > 0.5) {                               // (not on the first frame: it is the thumbnail)
          ctx.fillStyle = `rgba(255,255,255,${0.75 * (1 - r.lowT / 0.18)})`; wash(); }
        const rv = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.7);
        const rc = gold ? '255,190,0' : '200,0,0';                     // a highlight glows gold, a blunder pulses red
        rv.addColorStop(0, `rgba(${rc},0)`); rv.addColorStop(1, `rgba(${rc},${0.35 + 0.15 * Math.sin(r.lowT * 12)})`); ctx.fillStyle = rv; wash();
      }
      if (soc) chatPanel(t);
      if (ep && !done) pauseUnder(t);
      if (low && !soc && !ep && (!cliff || win) && !crn) burst(t - lowAt - (win ? 0.7 : 0.2), gold ? ['🔥', '👑', '😱', '🔥'] : ['💀', '😭', '💀', '🤡'], win ? 6 : 14);
      if (fmt === 'cold' || (st && !crn)) burst(t - 0.15, gold ? ['🔥', '👑', '😱', '🔥'] : ['💀', '😭', '💀', '🤡']);
      if (!soc && !(st && low.ply === plies) && fmt !== 'rate' && kEnd === plies && (how === 'mate' || how === 'resign')) burst(t - endAt - 0.1, ['💀', '🔥', '👑', '💀'], 12);

      if (fmt === 'rate') ratePanel(t); else if (fmt === 'rival') rivalPanel(t); else if (UE && t >= UI && t < UE) clonePage(t);

      // the captions
      // (the opening captions start already popped in: the first frame is often the thumbnail)
      if (cr) {
        const o = { sizes: [84, 76, 66, 58], maxLines: 2, maxW: 900 }, one = (s) => { ctx.font = FONT(62, 900); return ctx.measureText(s).width <= 900 ? { ...o, sizes: [84, 76, 70, 66, 62], maxLines: 1 } : o; }, say = (s, from) => meme(ctx, s, 275, { ...one(s), age: t - from }), fin = !VR && (crT || crQ);
        if (!crT && !crQ) say(t < T2 ? crHook : crEnd, t < T2 ? -0.25 : T2);
        else if (t < VW) say(crHook, -0.25);
        else if (t < VW + 1.7) say(crQ ? `so the computer played ${all[k0 + 1].san} for you` : `${crT.l ? crT.l + ', ' : ''}${crT.san} wins with ${crShare}%`, VW);
        else if (fin) say(crEnd, VW + 1.7);
        else if (t < VR + 0.35) say('the computer is thinking… 🤖', VW + 1.7);
        else say(crEnd, VR + 0.35);
        if (crT && !done) votePanel(t);
        else if (!done) { if (t > 1.2) meme(ctx, 'the most requested move gets played every day', 1430, { ...o, maxW: 800, age: t - 1.2 }); }
        else {
          meme(ctx, card.result || how ? 'new game tomorrow. follow so you’re in it' : crAsk, 1385, { ...(card.result || how ? { ...o, maxW: 800 } : one(crAsk)), age: t - T2 });
          ctx.save(); ctx.globalAlpha = ease((t - T2) / 0.25); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          if (!card.result && !how) { ctx.font = FONT(40, 700); ctx.fillStyle = '#fff'; ctx.fillText(cr.abc && cr.abc.length ? 'or write your own, like e4 or Nf3' : 'write it like e4 or Nf3', W / 2, 1470); }
          ctx.font = FONT(36, 800); const tw = Math.min(800, ctx.measureText(host).width + 60); rrect(ctx, (W - tw) / 2, 1518, tw, 66, 33); ctx.fillStyle = '#fff'; ctx.fill(); ctx.fillStyle = '#1c1b19'; ctx.fillText(host, W / 2, 1552, 740);
          ctx.restore();
        }
      } else if (!done && soc) {
        if (su && t < coldEnd + 1.3) meme(ctx, '10 seconds before that', 190, { sizes: [84], age: t - coldEnd });
        else meme(ctx, su && t > slam ? socEnd : socHook, 190, { sizes: [84, 74, 64], maxLines: 2, age: t - (su ? (t > slam ? slam + 2.4 : coldEnd + 1.3) : -0.25) });
      } else if (!done && ep) {                                         // the scene, then the pause's real rules one by one
        const i = Math.floor((t - EP - 1.2) / 1.35), o = { sizes: [92, 80, 70, 60], maxLines: 2 };
        if (t < ALERT) meme(ctx, epHook, 300, { ...o, age: t + 0.25 });
        else if (t < EP) meme(ctx, epAlert, 300, { ...o, sizes: [120, 104, 88, 74], age: t - ALERT });
        else if (t < EP + 1.2) meme(ctx, 'emergency pause', 300, { ...o, sizes: [84, 76], age: t - EP });
        else if (t < EB && t >= EP + 1.2 + rules.length * 1.35) meme(ctx, 'oh no', 300, { ...o, age: t - EP - 1.2 - rules.length * 1.35 });
        else if (t < EB) { const n = Math.min(rules.length - 1, i), age = t - EP - 1.2 - n * 1.35; ctx.save(); ctx.globalAlpha = clamp01(age / 0.1); ctx.font = FONT(40, 900); spaced('4px'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#f7c631'; ctx.fillText(`RULE ${n + 1} OF ${rules.length}`, W / 2, 150); spaced('0px'); ctx.restore(); meme(ctx, rules[n], 310, { ...o, age }); }
        else if (A3 && t >= A3) meme(ctx, 'caught', 215, { ...o, sizes: [120], age: t - A3 });
        else if (A2 && t >= A2) meme(ctx, t < A2 + 0.95 ? 'they’re BACK' : 'and we already used the pause', 300, { ...o, age: t < A2 + 0.95 ? t - A2 : t - A2 - 0.95 });
        else if (scn === 'mate' && t >= endAt) meme(ctx, 'checkmate. in class', 300, { ...o, age: t - endAt });
        else if (scn === 'plays' && t >= says[3][0]) meme(ctx, 'still counts', 300, { ...o, age: t - says[3][0] });
        else meme(ctx, epBack, 300, { ...o, age: t - EB });
      } else if (!done && st) {
        const o = { sizes: [92, 80, 70, 60], maxLines: 2 }, say = (s, from, y = 300) => meme(ctx, s, y, { ...o, age: t - from });
        if (part) { ctx.save(); ctx.font = FONT(40, 900); spaced('4px'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#f7c631'; ctx.fillText(`PART ${part} OF 2`, W / 2, 140); spaced('0px'); ctx.restore(); }
        if (t < coldEnd) say(stHook, -0.25);
        else if (fmt === 'rate') { if (t < RV) say(t < QT ? `watch ${sideName}. what rating?` : 'A, B or C?', t < QT ? coldEnd : QT); else say(`${guess}. did you get it?`, RV); }
        else if (fmt === 'clone' && t < UE) { const u = t - UI; if (u < 1.7) say('type your friend’s name', UI, 330); else if (u < 3.2) say('it reads their last 40 games', UI + 1.7, 330); else say('and now you can play their clone', UI + 3.2, 330); }
        else if (fmt === 'clone' && t < lowAt) say(`then i played the real ${loser}`, UE);
        else if (fmt === 'rival' && t < lowAt) say(`game ${rec.n}. here’s how it went`, coldEnd);
        else if (crn && t < lowAt) say('here’s how it went', coldEnd);
        else if (t >= SC) say(stEnd, SC);
        else if (crn && r.lowT >= 0) say('and there goes the crown', lowAt);
        else if (r.lowT >= 0) say(again, lowAt);
        else if (skipAt >= 0 && t >= skipAt) say(`${skipN} move${skipN === 1 ? '' : 's'} later`, skipAt);
      } else if (!done && tip) {
        ctx.save(); ctx.font = FONT(40, 900); spaced('4px'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#f7c631'; ctx.fillText(`CHESS TIP #${tip.n}`, W / 2, 118); spaced('0px'); ctx.restore();
        const o = { sizes: [96, 84, 72, 62, 54], maxLines: 3 }; let k = r.k; while (k > 0 && !tip.say[k - 1]) k--;   // a reply keeps the caption before it
        if (t >= QT) meme(ctx, tip.rule, 345, { ...o, age: t - QT }); else if (k > 0) meme(ctx, tip.say[k - 1], 330, { ...o, age: t - landAt(k) + 0.25 }); else meme(ctx, tip.hook, 330, { ...o, age: t + 0.25 });
      } else if (!done && pz) {
        if (cliff) { ctx.save(); ctx.font = FONT(40, 900); spaced('4px'); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#f7c631'; ctx.fillText(`PUZZLE #${num}`, 44, card.puzzle.rating ? 134 : 150); spaced('0px'); if (card.puzzle.rating) { ctx.font = FONT(34, 700); ctx.fillStyle = '#d9d8d6'; ctx.fillText(`rated ${card.puzzle.rating}`, 44, 184); } if (win && t < RV) { ctx.font = FONT(38, 900); ctx.fillStyle = '#fff'; ctx.fillText(`you’re ${side}`, 44, 236); } ctx.restore(); }
        if (win && no.length && t >= XT && t < QT) { const i = Math.min(no.length - 1, Math.floor((t - XT) / 1.05)); meme(ctx, i ? 'not this either' : 'not this', 400, { sizes: [104, 92], age: t - XT - i * 1.05 }); }
        else if (win && t >= QT && t < RV) { meme(ctx, 'last chance. do you see it?', 400, { sizes: [96, 84, 72], maxLines: 2, age: t - QT }); countdown(Math.ceil(RV - t), (t - QT) % 1); }
        else if (t < RV) { meme(ctx, pzHook, 400, { sizes: [96, 84, 72, 60], maxLines: 2, age: t + 0.25 }); if (t >= QT) countdown(Math.ceil(RV - t), (t - QT) % 1); }
        else if (r.lowT >= 0) meme(ctx, pzAns, 370, { sizes: [104, 92, 80, 68], age: r.lowT });
      } else if (!done) {
        if (fmt === 'cold' && t < coldEnd) meme(ctx, lowCap, 370, { sizes: [110, 96, 84, 72], age: t + 0.25 });
        else if (fmt === 'cold' && t < coldEnd + 2.2) meme(ctx, rewind, 370, { sizes: [96, 84, 72], age: t - coldEnd });
        else if (fmt !== 'cold' && t < 2.6) meme(ctx, hook, 370, { sizes: [96, 84, 72, 60], age: t + 0.25 });
        else if (r.lowT >= 0) meme(ctx, fmt === 'cold' ? again : lowCap, 370, { sizes: [110, 96, 84, 72], age: r.lowT });
        else if (skipAt >= 0 && t >= skipAt && t < skipAt + 1.4) meme(ctx, `${skipN} moves later`, 370, { sizes: [96, 84], age: t - skipAt });
        else if (low && lowAt - t > 0 && lowAt - t < 1.6) meme(ctx, wait, 370, { sizes: [96, 84], age: t - (lowAt - 1.6) });
        else if (over) meme(ctx, endCap, 370, { sizes: [110, 96, 84, 72], age: t - endAt });
        else if (low && t > lowEnd && t < lowEnd + 1.8) meme(ctx, after, 370, { sizes: [96, 84, 72], age: t - lowEnd });
      } else if (t < T3) {
        ctx.fillStyle = `rgba(0, 0, 0, ${0.45 * ease((t - T2) / 0.3)})`; wash();
        dmgCard((t - T2) / 0.35);
        meme(ctx, verdict, 360, { sizes: [92, 82, 72], age: t - T2 - 0.3 });
      } else if (t < TF) {                                          // "btw the site also has…"
        const a = ease((t - T3) / 0.3), w = 820, h = 420, y = BY + BOARD / 2 - h / 2 + 80 * (1 - a);
        ctx.fillStyle = `rgba(0, 0, 0, ${0.55 * a})`; wash();
        meme(ctx, feat.cap, 360, { sizes: [88, 78, 68, 58], alpha: a, age: t - T3 });
        if (feat.id === 'rival') rivalCard(a, y);
        else if (feat.id === 'tour') bracketCard(a, t - T3, BY + BOARD / 2 - 428 + 80 * (1 - a));
        else {                                                        // the other features, as a panel in the site's colours
          ctx.save(); ctx.globalAlpha = a; ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 40;
          rrect(ctx, (W - w) / 2, y, w, h, 28); ctx.fillStyle = '#262522'; ctx.fill(); ctx.shadowColor = 'transparent';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.font = FONT(110, 400); ctx.fillText(feat.icon, W / 2, y + 100);
          ctx.font = FONT(60, 900); ctx.fillStyle = '#fff'; ctx.fillText(feat.title, W / 2, y + 220, w - 60);
          ctx.font = FONT(40, 600); ctx.fillStyle = MUTED; lines(ctx, feat.line, w - 100).slice(0, 2).forEach((l, i) => ctx.fillText(l, W / 2, y + 300 + i * 52));
          ctx.restore();
        }
      } else {
        const a = ease((t - TF) / 0.25);
        if (soc) { ctx.fillStyle = `rgba(0,0,0,${0.7 * a})`; wash(); }
        meme(ctx, soc ? socCta : ep ? epCta : st ? stCta : pz ? pzCta : tip ? 'learn more on the chess website. link in the caption' : cta, cliff && card.offer ? 245 : part === 1 || cliff || tip ? 285 : 310, { sizes: [88, 78, 68], alpha: a, age: t - TF });
        // a puzzle asks for the follow, then offers a free server (card.offer); its link is in the caption
        if (cliff) {
          const b = card.offer ? ease((t - TF - (win ? 0.6 : 1.2)) / 0.3) : 0;
          if (b > 0) {
            ctx.save(); ctx.globalAlpha = b; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            rrect(ctx, (W - 860) / 2, 440, 860, 136, 40); ctx.fillStyle = '#fff'; ctx.fill(); ctx.fillStyle = '#1c1b19';
            ctx.font = FONT(38, 700); ctx.fillText('want a free server to play your friends?', W / 2, 480, 800);
            ctx.font = FONT(50, 900); ctx.fillText('comment “server”', W / 2, 536, 800);
            ctx.restore();
          }
        } else {
          ctx.save(); ctx.globalAlpha = a;
          ctx.font = FONT(50, 800); const tw = Math.min(900, ctx.measureText(addr).width + 80);
          rrect(ctx, (W - tw) / 2, 450, tw, 96, 48); ctx.fillStyle = '#fff'; ctx.fill();
          ctx.fillStyle = '#1c1b19'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(addr, W / 2, 500, 840);
          ctx.restore();
        }
      }
    }

    // the sounds, at fixed times on the clip's timeline: a short knock (wood on wood) as each move lands, two for a
    // capture, a click on check, and a low thud at the blunder
    const cues = [];
    for (const m of msgs) cues.push([m.t, 0.8, 1300]);                // a pop for each chat message
    if (ep) { cues.push([EP, 1.2, 900], [EB, 1.2, 900]); for (let i = 0; i < 3; i++) cues.push([ALERT + i * 0.28, 1, 380]); rules.forEach((_, i) => cues.push([EP + 1.2 + i * 1.35, 0.8, 1600])); for (const x of says) cues.push([x[0], 1, 1100]); if (A2) for (let i = 0; i < 3; i++) cues.push([A2 + i * 0.28, 1, 380]); }   // taps, footsteps, a pop per rule
    if (fmt === 'rate') for (let i = 0; i < Math.round(RV - QT); i++) cues.push([QT + i, 0.8, 2200]);
    if (crn) cues.push([SC + 0.85, 1.6, 300], [SC + 1.35, 1, 500], [SC + 2.7, 1.3, 1600]);   // the crown lands, tips over, rises
    if (fmt === 'rival') cues.push([SC, 1.2, 1600]);
    if (UE) { for (let i = 0; i < loser.length; i++) cues.push([UI + 0.35 + (i + 1) * 0.09, 0.45, 2600]); cues.push([UI + 1.55, 1.1, 900], [UI + 3.2, 0.9, 1600], [UI + 6.2, 1.2, 900]); }   // typing, taps
    if (crT) { for (let i = 0; i < 9; i++) cues.push([0.2 + i * 0.28, 0.4 + i * 0.05, 1500 + i * 120]); cues.push([VW, 1.2, 1600]); }   // the votes ticking up
    no.forEach((_, i) => cues.push([XT + i * 1.05, 1.1, 260], [XT + i * 1.05 + 0.09, 0.9, 200]));   // wrong, wrong
    if (pz) for (let i = 0; i < Math.round(RV - QT); i++) cues.push([QT + i, 0.7, win ? 1600 + i * 400 : 2200]);   // the countdown ticks
    for (const st of steps) {
      if (!st.sl) continue;
      const land = st.t + st.sl, p = all[st.k];
      if (p.cap) cues.push([land, 1.1, 650], [land + 0.05, 0.8, 500]); else cues.push([land, 0.9, 720]);
      if (p.chk) cues.push([land + 0.08, 0.5, 1500]);
    }
    const extra = { format: fmt, story: scn, num, part, seed, answer: right >= 0 ? 'ABC'[right] : null, options: opts, puzzle: pz ? pz.kind : null, seconds: Math.round(TOTAL), canvas: cv, frame, marks: { lowAt, T2, T3, TF }, feat: feat && feat.title };
    return record({ TOTAL, frame, cv, mus: { cues, low, lowAt, lowEnd, SLIDE, BEAT, TOTAL, style, seed }, ac: liveAc, onProgress, extra });
  }
  function soundOf(ac, dest, base, { cues, low, lowAt, lowEnd, SLIDE, BEAT, TOTAL, style, seed }) {                                  // schedules every cue on an audio context, from time base
    for (const [t, vol, freq] of cues) {
      const n = Math.floor(ac.sampleRate * 0.05), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
      const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t0 = base + t;
      f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2; g.gain.value = vol * 0.7;
      src.buffer = buf; src.connect(f); f.connect(g); g.connect(dest); src.start(t0);
      const o = ac.createOscillator(), og = ac.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(130, t0); o.frequency.exponentialRampToValueAtTime(80, t0 + 0.07);
      og.gain.setValueAtTime(vol * 0.3, t0); og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);
      o.connect(og); og.connect(dest); o.start(t0); o.stop(t0 + 0.1);
    }
    if (low) {
      const t0 = base + lowAt + 0.02, o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(110, t0); o.frequency.exponentialRampToValueAtTime(38, t0 + 0.5);
      g.gain.setValueAtTime(0.6, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6);
      o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + 0.65);
    }
    music(ac, dest, base, { low, lowAt, lowEnd, SLIDE, BEAT, TOTAL, style, seed });
  }
  // the beat: trap, phonk or lofi, a new key, tempo and chords each clip. It builds up (a closing filter) before the
  // blunder, drops out during it and comes back hard on the next move; it fades at the end
  function music(ac, dest, base, { low, lowAt, lowEnd, SLIDE, BEAT, TOTAL, style, seed }) {
    const bus = ac.createGain(), lp = ac.createBiquadFilter(), comp = ac.createDynamicsCompressor();
    lp.type = 'lowpass'; lp.frequency.value = 18000; bus.gain.value = 0.9;
    bus.connect(lp); lp.connect(comp); comp.connect(dest);
    const T = (x) => base + x;
    if (low) {
      const drop = lowEnd + SLIDE;
      lp.frequency.setValueAtTime(18000, T(Math.max(0, lowAt - 2 * BEAT)));
      lp.frequency.exponentialRampToValueAtTime(450, T(lowAt));
      bus.gain.setValueAtTime(0.9, T(lowAt)); bus.gain.linearRampToValueAtTime(0.2, T(lowAt + 0.05));
      bus.gain.setValueAtTime(0.2, T(drop - 0.02)); bus.gain.linearRampToValueAtTime(1, T(drop));
      lp.frequency.setValueAtTime(450, T(drop - 0.02)); lp.frequency.exponentialRampToValueAtTime(18000, T(drop + 0.01));
    }
    bus.gain.setValueAtTime(low ? 1 : 0.9, T(TOTAL - 1.3)); bus.gain.linearRampToValueAtTime(0.0001, T(TOTAL));
    const noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const env = (g, t0, v, dec, att = 0.003) => { g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(v, t0 + att); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dec); };
    const osc = (type, f, t0, dur, v, dec, to = bus) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0); env(g, t0, v, dec); o.connect(g); g.connect(to); o.start(t0); o.stop(t0 + dur); return o; };
    const hiss = (t0, v, dec, type, f, q = 1) => { const n = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain(); n.buffer = noise; fl.type = type; fl.frequency.value = f; fl.Q.value = q; env(g, t0, v, dec); n.connect(fl); fl.connect(g); g.connect(bus); n.start(t0, Math.random() * 0.5); n.stop(t0 + dec + 0.02); };
    // small speakers can't play deep bass, so the kick ends higher and has a click on top
    const kick = (t0, v = 1) => { const o = osc('sine', 180, t0, 0.3, v, 0.28); o.frequency.exponentialRampToValueAtTime(58, t0 + 0.1); hiss(t0, v * 0.35, 0.02, 'bandpass', 3500, 0.7); };
    const clap = (t0, v = 0.8) => { for (const d of [0, 0.012, 0.024]) hiss(t0 + d, v, 0.12, 'bandpass', 1400, 0.8); };
    const hat = (t0, v = 0.2) => hiss(t0, v, 0.035, 'highpass', 8000);
    const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const sat = ac.createWaveShaper(), curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 511.5) - 1; curve[i] = Math.tanh(x * (style.kind === 'phonk' ? 4 : 2)); }
    sat.curve = curve; const satG = ac.createGain(); satG.gain.value = 0.8; sat.connect(satG); satG.connect(bus);
    const sub = (m, t0, dur, v = 0.7) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(midi(m), t0); g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(v, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); o.connect(g); g.connect(sat); o.start(t0); o.stop(t0 + dur + 0.02); };
    // key and chords (a minor key: i, VI, III, VII, or a variation)
    const root = [45, 43, 40, 41, 38][seed % 5], PROGS = [[0, -4, 3, -2], [0, -2, -4, -5], [0, 3, -4, -2], [0, -4, -2, -5]];
    const prog = PROGS[Math.floor(seed / 5) % PROGS.length], minorAt = (o) => o === 0 || o === -5;
    const STEP = BEAT / 4, BAR = BEAT * 4, bars = Math.ceil(TOTAL / BAR) + 1;
    const SCALE = [0, 3, 5, 7, 10, 12, 15];                         // minor pentatonic; the line changes with the seed
    let r = seed * 9301 + 49297; const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    const melody = [0, 3, 6, 8, 10, 14].filter((st, i) => i === 0 || rnd() > 0.25).map((st) => [st, SCALE[Math.floor(rnd() * SCALE.length)]]);
    const swing = style.kind === 'lofi' ? STEP * 0.33 : 0;
    for (let b = 0; b < bars; b++) {
      const t0 = b * BAR, deg = prog[b % prog.length], third = minorAt(deg) ? 3 : 4;
      if (T(t0) > base + TOTAL) break;
      const at = (step) => T(t0 + step * STEP + (step % 2 ? swing : 0));
      if (style.kind !== 'phonk') {                                  // a pluck melody in the mids, heard on any speaker
        for (const [st, n] of melody) osc('triangle', midi(root + 24 + deg + n), at(st), STEP * 2, style.kind === 'lofi' ? 0.13 : 0.16, STEP * 1.9);
        for (const [st, n] of melody) osc('square', midi(root + 36 + deg + n), at(st), STEP, 0.025, STEP * 0.9);
      }
      if (style.kind === 'lofi') {
        [0, 10].forEach((st) => kick(at(st), 0.7)); [4, 12].forEach((st) => hiss(at(st), 0.3, 0.15, 'bandpass', 2200, 0.6));
        for (let st = 0; st < 16; st += 2) hat(at(st), st % 4 ? 0.1 : 0.16);
        for (const n of [0, third, 7, 10]) osc('triangle', midi(root + 12 + deg + n), T(t0), BAR, 0.09, BAR * 0.95);
        sub(root - 12 + deg + 12, T(t0), BAR * 0.9, 0.5);
        hiss(T(t0), 0.015, BAR, 'highpass', 3000);                  // vinyl hiss
      } else {
        const kicks = style.kind === 'trap' ? [0, 6, 10] : [0, 8, 10];
        kicks.forEach((st) => { kick(at(st)); sub(root + deg, at(st), style.kind === 'phonk' ? STEP * 5 : STEP * 3.5); });
        [4, 12].forEach((st) => clap(at(st)));
        const roll = style.kind === 'trap' && b % 2 === 1;
        for (let st = 0; st < 16; st += style.kind === 'trap' ? 1 : 2) { if (roll && st >= 13) { for (let k = 0; k < 3; k++) hat(at(st) + k * STEP / 3, 0.14); } else if (style.kind === 'phonk' || st % 2 === 0) hat(at(st), st % 4 ? 0.12 : 0.18); }
        if (style.kind === 'phonk') {                                // the cowbell riff
          const riff = [[0, 7], [3, 10], [6, 7], [8, 3], [10, 5], [12, 7], [14, 3]];
          for (const [st, n] of riff) { osc('square', midi(root + 36 + deg + n), at(st), STEP * 1.5, 0.09, STEP * 1.4); osc('square', midi(root + 36 + deg + n) * 1.48, at(st), STEP * 1.5, 0.05, STEP * 1.2); }
        } else {                                                     // a dark pad
          for (const n of [0, third, 7]) osc('sawtooth', midi(root + 24 + deg + n), T(t0), BAR, 0.045, BAR * 0.98);
        }
      }
    }
    if (low) { const d = T(lowEnd + SLIDE); kick(d, 1.2); sub(root, d, 1.2, 0.9); hiss(d, 0.25, 0.6, 'highpass', 4000); }   // the drop
  }
  // the frames and their sound as a video file: every format ends here, and public/versus.js. mus: { cues: [[seconds, loudness, pitch]], low, lowAt, lowEnd, SLIDE, BEAT, TOTAL, style, seed }
  async function record({ TOTAL, frame, cv, mus, ac: ac0, onProgress, extra }) {
    const sound = (ac, dest, base) => soundOf(ac, dest, base, mus);
    const fast = await encode({ TOTAL, frame, cv, sound, onProgress }).catch(() => null);
    if (fast && !fast.retryLive) return { ...fast, ...extra };
    if (fast) extra.note = fast.retryLive + ', so it was recorded live';

    // the fallback (no WebCodecs): record the canvas live, so the tab has to stay in front
    // the page turns the sound on when the button is clicked (ac0): many browsers keep sound off when it starts later
    let ac = ac0 || null, dest = null, offWhy = 'this browser cannot record sound';
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state !== 'running') await Promise.race([ac.resume().catch(() => {}), new Promise((ok) => setTimeout(ok, 800))]);
      if (ac.state !== 'running') { offWhy = 'the browser kept the sound off: click Make again and stay on this tab'; ac = null; }
      else dest = ac.createMediaStreamDestination();
    } catch { ac = null; }
    const type = pickType(!!ac), withSound = !!ac && /opus|mp4a/.test(type);
    const stream = new MediaStream([...cv.captureStream(FPS).getVideoTracks(), ...(withSound ? dest.stream.getAudioTracks() : [])]);
    const mrec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 }), chunks = [];
    mrec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise((ok) => { mrec.onstop = ok; });
    frame(0); mrec.start(500);
    if (withSound) try { sound(ac, dest, ac.currentTime); } catch {}
    const t0 = performance.now();
    await new Promise((ok) => {
      const tick = () => {
        const t = (performance.now() - t0) / 1000;
        frame(Math.min(t, TOTAL));
        if (onProgress) onProgress(Math.min(1, t / TOTAL));
        if (t >= TOTAL + 0.3) return ok();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    mrec.stop(); await stopped;
    stream.getTracks().forEach((x) => x.stop());
    if (ac && ac !== ac0) ac.close().catch(() => {});
    const mime = type.split(';')[0], blob = new Blob(chunks, { type: mime });
    if (blob.size < 5e4) throw new Error('This browser made an empty video. Open the site in Chrome or Edge and make it there.');   // Safari's recorder can do this
    return { blob, type: mime, ext: mime === 'video/mp4' ? 'mp4' : 'webm', sound: withSound ? (/mp4a/.test(type) ? 'aac' : 'opus') : false, soundWhy: withSound ? '' : offWhy, live: true, ...extra };
  }

  // The fast way (Chrome, Edge, recent Safari and Firefox): draw each frame, encode it with WebCodecs and write the MP4
  // with mp4-muxer (loaded by the page as self.Mp4Muxer). It does not run in real time, so it is quicker than the clip
  // and keeps going when the tab is in the background. null when the browser cannot: then the clip is recorded live.
  // plays an encoded sound track back in this browser (packed alone into a small MP4, as in the clip):
  // 'yes' when it has sound, 'silent', or 'unknown: …' when this browser can't decode it
  async function playsBack(au) {
    try {
      const m = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), fastStart: 'in-memory', firstTimestampBehavior: 'offset', audio: { codec: au.m, sampleRate: 48000, numberOfChannels: 1 } });
      for (const [c, meta] of au.chunks) m.addAudioChunk(c, meta);
      m.finalize();
      const C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const d = (await new C(1, 1, 48000).decodeAudioData(m.target.buffer)).getChannelData(0);
      let e = 0, n = 0; for (let i = 0; i < d.length; i += 97) { e += d[i] * d[i]; n++; }
      return n && Math.sqrt(e / n) > 1e-4 ? 'yes' : 'silent';
    } catch (e) { return 'unknown: ' + ((e && e.message) || e); }
  }
  async function encode({ TOTAL, frame, cv, sound, onProgress }) {
    const vcfg = { codec: 'avc1.640028', width: W, height: H, bitrate: 8e6, framerate: FPS };
    if (!self.Mp4Muxer || !window.VideoEncoder || !window.VideoFrame || !(await VideoEncoder.isConfigSupported(vcfg)).supported) return null;
    // the sound is mixed and encoded on its own threads while the frames are drawn: AAC (what every player and app
    // plays), Opus only when AAC is missing and live recording can't do better. A silent mix is reported, never hidden.
    const RATE = 48000, acfg = (codec) => ({ codec, sampleRate: RATE, numberOfChannels: 1, bitrate: 128000 });
    const can = async (codec) => !!(window.AudioEncoder && (await AudioEncoder.isConfigSupported(acfg(codec)).catch(() => ({}))).supported);
    const aac = await can('mp4a.40.2');
    if (!aac && pickType(true).includes('mp4a')) return null;          // live recording can make AAC here: use that
    let why = '';
    const audioP = (async () => {
      if (!window.AudioEncoder || !window.OfflineAudioContext) throw new Error('this browser cannot encode sound');
      const oac = new OfflineAudioContext(1, Math.ceil(TOTAL * RATE), RATE);
      sound(oac, oac.destination, 0);
      const pcm = (await oac.startRendering()).getChannelData(0);
      let e2 = 0; for (let i = 0; i < pcm.length; i += 64) e2 += pcm[i] * pcm[i];
      if (Math.sqrt(e2 / (pcm.length / 64)) < 1e-4) throw new Error('the sound mix came out silent');
      const tryCodec = async (codec, m) => {
        if (!(await can(codec))) return null;
        const chunks = []; let aerr = null;
        const ae = new AudioEncoder({ output: (c, meta) => chunks.push([c, meta]), error: (e) => { aerr = e; } });
        ae.configure(acfg(codec));
        for (let off = 0; off < pcm.length; off += 4800) {
          const n = Math.min(4800, pcm.length - off);
          const ad = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: n, numberOfChannels: 1, timestamp: Math.round((off / RATE) * 1e6), data: pcm.slice(off, off + n) });
          ae.encode(ad); ad.close();
        }
        await ae.flush().catch((e) => { aerr = aerr || e; }); try { ae.close(); } catch {}
        if (aerr || !chunks.length) { why = `${m.toUpperCase()} failed: ${(aerr && aerr.message) || 'no output'}`; return null; }
        return { m, chunks };
      };
      const au = (aac && await tryCodec('mp4a.40.2', 'aac')) || await tryCodec('opus', 'opus');
      if (!au) throw new Error(why || 'no sound encoder');
      au.heard = await playsBack(au);
      return au;
    })().catch((e) => { why = e.message || String(e); return null; });
    const vchunks = [];
    let err = null;
    const ve = new VideoEncoder({ output: (c, m) => vchunks.push([c, m]), error: (e) => { err = e; } });
    ve.configure(vcfg);
    const N = Math.ceil(TOTAL * FPS), dq = 'ondequeue' in ve;
    for (let i = 0; i <= N; i++) {
      if (err) throw err;
      frame(Math.min(i / FPS, TOTAL));
      const vf = new VideoFrame(cv, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      ve.encode(vf, { keyFrame: i % (FPS * 2) === 0 }); vf.close();
      if (ve.encodeQueueSize > 4) {                                   // let the encoder catch up (events still fire in a background tab)
        if (dq) await new Promise((ok) => { const f = () => { if (ve.encodeQueueSize <= 2 || err) { ve.removeEventListener('dequeue', f); ok(); } }; ve.addEventListener('dequeue', f); f(); });
        else await ve.flush();
      }
      if (onProgress) onProgress(i / N);
    }
    await ve.flush(); ve.close();
    if (err) throw err;
    const au = await audioP;
    // the sound track did not play back in this browser (Safari's own AAC can come out unplayable): record live
    // instead, with the browser's recorder, if it can make AAC
    if (au && au.heard !== 'yes' && pickType(true).includes('mp4a')) return { retryLive: `${au.m.toUpperCase()} check: ${au.heard}` };
    const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), fastStart: 'in-memory', firstTimestampBehavior: 'offset',
      video: { codec: 'avc', width: W, height: H, frameRate: FPS }, ...(au ? { audio: { codec: au.m, sampleRate: RATE, numberOfChannels: 1 } } : {}) });
    for (const [c, m] of vchunks) muxer.addVideoChunk(c, m);
    if (au) for (const [c, meta] of au.chunks) muxer.addAudioChunk(c, meta);
    muxer.finalize();
    return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), type: 'video/mp4', ext: 'mp4', sound: au && au.heard !== 'silent' ? au.m : false, heard: au ? au.heard : '', soundWhy: !au ? why : au.heard === 'silent' ? `the ${au.m.toUpperCase()} track played back silent` : '', live: false };
  }

  // made-up first names for the two players (no usernames in a public video), also inside the card's text; a new pair each clip
  const FIRST = ['James', 'Jack', 'Colin', 'Liam', 'Noah', 'Oliver', 'Ethan', 'Mason', 'Lucas', 'Ryan', 'Dylan', 'Owen', 'Leo', 'Max', 'Sam', 'Ben',
    'Tom', 'Harry', 'Charlie', 'George', 'Oscar', 'Finn', 'Jake', 'Luke', 'Adam', 'Nathan', 'Kyle', 'Connor', 'Aiden', 'Caleb', 'Logan', 'Tyler',
    'Emma', 'Olivia', 'Ava', 'Mia', 'Sophie', 'Chloe', 'Grace', 'Lily', 'Ella', 'Zoe', 'Ruby', 'Isla', 'Maya', 'Leah', 'Hannah', 'Amy'];
  function alias(card) {
    const real = [card.w, card.b].map((n) => String(n || '').toLowerCase());
    const pool = FIRST.filter((n) => !real.includes(n.toLowerCase()));
    const w = pool.splice(Math.floor(Math.random() * pool.length), 1)[0], b = pool[Math.floor(Math.random() * pool.length)];
    const names = [[card.w, w], [card.b, b]].filter(([n]) => n).sort((x, y) => String(y[0]).length - String(x[0]).length);
    const scrub = (s) => { let o = String(s || ''); for (const [n, a] of names) o = o.replace(new RegExp(String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), a); return o; };
    const keep = ['id', 'result', 'reason', 'plies', 'moves', 'tc', 'cat', 'kind', 'score', 'band', 'label', 'at'];   // nothing else leaves (other fields can carry names)
    return { ...Object.fromEntries(keep.filter((k) => k in card).map((k) => [k, card[k]])), w, b, headline: scrub(card.headline), line: scrub(card.line), detail: scrub(card.detail), ...(card.low ? { low: { ply: card.low.ply, move: card.low.move, label: scrub(card.low.label) } } : {}),
      ...(card.moment ? { moment: { ...card.moment, head: scrub(card.moment.head), victim: scrub(card.moment.victim), breaker: scrub(card.moment.breaker) } } : {}) };
  }

  const PIECE = { Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
  // the post text: short and casual, the link, a few hashtags
  function caption(card, url, ai, out) {
    const lose = card.result === 'b' ? card.w : card.b;
    const n = card.low && card.low.ply ? Math.ceil(card.low.ply / 2) : 0;
    const m = card.moment, win = card.result === 'b' ? card.b : card.w;
    const any = (a) => a[Math.floor(Math.random() * a.length)], f = out && out.format;
    const mtop = m ? ({ streak: any([`${m.len} wins in a row, then ${win} turned up`, `${win} ended a ${m.len} game win streak and won’t stop mentioning it`]), upset: `${m.gap} rating points between them and it didn’t matter at all`, tour: `the ${String(m.stage || 'big game').toLowerCase()} of ${m.tourName}. i was stressed just watching`, scramble: `won with ${m.secs} second${m.secs === 1 ? '' : 's'} left. never again` }[m.k] || `still thinking about this move from ${win}`) : null;
    const where = `${any(['we play here, it’s free and there’s no ads', 'if you want to play your own friends, it’s free', 'you just send your friend a link and play, it’s free'])}: ${url}`;
    if (card.crowd) { const c = card.crowd, pick = c.abc && c.abc.length && !(card.result || card.reason) ? `\n\n${c.abc.map((o, i) => `${'ABC'[i]}: ${o.san}`).join('\n')}\n\ncomment A, B or C, or write your own move 👇` : ''; return `${card.result || card.reason ? `day ${c.day}. it’s over, new game tomorrow` : c.votes.length ? `day ${c.day}. comment your move, the most requested one gets played` : c.day > 1 ? `day ${c.day}. nobody picked a move so the computer did it for you. comment the next one` : 'my comments vs the computer. comment the first move'}${pick}\n\n(comments vs the computer: game ${c.no}, day ${c.day})\n\nplay your friends free, no ads: ${url}\n\n#chess #chesstok #chessgame #reels\n.\n.\n.\n${KEYWORDS}`; }
    if (card.tip) return `chess tip: ${card.tip.rule}\n\nlearn more on the chess website, you don’t need an account:\n\n${url}/learn-${card.tip.slug}\n\n#chess #chesstips #learnchess #chesstok #shorts\n.\n.\n.\n${KEYWORDS}`;
    if (out && out.format === 'cliff') return `puzzle #${out.num}. ${card.puzzle.win ? `${card.puzzle.side === 'b' ? 'black' : 'white'} to move. ${card.puzzle.hook.replace(/([^?])$/, '$1.')} ${card.puzzle.steps > 1 ? 'the first move is in the video. comment the next one 👇' : 'did you see it in time? 👇'}` : `${card.puzzle.side === 'b' ? 'black' : 'white'} to move${card.puzzle.mateIn ? `, mate in ${card.puzzle.mateIn}` : ''}. ${card.puzzle.abc ? `${card.puzzle.abc.map((o, i) => `${'ABC'[i]}: ${o.san}`).join(', ')}. comment A, B or C 👇` : `${card.puzzle.lv === 'hard' ? `it’s rated ${card.puzzle.rating}, can you solve it? ` : ''}comment your move 👇`}`}\n\nfollow for a new puzzle every day ♟️\n\nplay it free, no account needed:\n${url}/p${out.num}\n\n#chess #chesspuzzle #chesstok #shorts\n.\n.\n.\n${KEYWORDS}`;
    const pk = f === 'puzzle' ? out.puzzle : null;
    const ptop = pk === 'mate' ? 'mate in 1. how long did it take you?' : pk ? 'pause before the answer and tell me what you’d play' : null;
    const stop = { shutup: any(['yes the shut up button is real. yes we needed it', 'we all have a friend who needs this']), chat: any(['the chat is honestly the best part', 'typing before you’ve won is always a mistake']), watch: any(['watching your friends play is more stressful than playing', 'nobody plays well with the whole group watching', 'we all watch each other’s games now. it’s a problem']),
      rate: out && out.part === 2 ? 'part 2, here’s the answer. were you close?' : out && out.part === 1 ? 'A, B or C? comment your guess, i’ll post the answer in part 2' : 'what did you guess?', rival: card.record ? `game ${card.record.n} between them and neither will stop` : 'these two will not stop playing each other', clone: 'you can make a bot that plays like your friend. so i did',
      crown: `${reignOf(card)} wins in a row, then one bad game`, pause: any(['every class has two people doing this', 'not saying we play chess in class. but this button helps', 'tag who you’d play in class']) }[f] || null;
    const top = (stop && !(out && out.part) && ai && ai.post) || stop || ptop || (ai && ai.post ? ai.post : mtop || (n ? any([`move ${n}. that’s all i’ll say`, `it was going so well for ${lose} until move ${n}`]) : any([`${lose} would like us all to forget this game`, `not ${lose}’s best game`])));
    return `${top}\n\n${where}\n\n#chess #chessmemes #chesstok #shorts\n.\n.\n.\n${KEYWORDS}`;
  }

  // for a video drawn somewhere else (public/versus.js): the same beat, going quiet and coming back at drop
  const film = ({ drop, seed, cues, ...o }) => { const style = STYLES[seed % 2], BEAT = 60 / style.bpms[seed % 3]; return record({ ...o, mus: { cues, low: true, lowAt: drop, lowEnd: drop + 0.9, SLIDE: 0.1, BEAT, TOTAL: o.TOTAL, style, seed } }); };
  self.Clips = { film, meme, clamp01, ease, pop, KEYWORDS, CROWN, FONT, lines, fit, rrect, loadPieces, make, caption, canRecord, positions, alias, formats, lastMoves, recordOf, storyOf, sceneOf, SCENES };
})();
