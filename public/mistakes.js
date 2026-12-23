// "Your mistakes" on the puzzle page: the positions from your own games where a move cost you most, to find a better one.
// Same board and panel as any other puzzle (public/puzzles.js calls the Z.mine… functions here). The server picks the position
// (puzzle_mine in lib/app.js); Stockfish in this browser scores every move there first, so any good move counts, not just one.
// It never changes the puzzle rating. A position comes back until it is solved at the first try.
// Uses the page's globals: $, api, esc, Chess, MSRules, loadScript, enterArchive, view.
(function () {
  const Z = window.Puzzles, SURE = 12, GOOD = 5;                                          // points of winning chance a move may give up and still be right ("good" in the review)
  const uciOf = (m) => Chess.sqName(m.from) + Chess.sqName(m.to) + (m.promo ? m.promo.toLowerCase() : '');
  const same = (a, b) => a.from === b.from && a.to === b.to && (a.promo || '') === (b.promo || '');
  const when = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const words = (cp) => (cp >= 90000 ? 'you have a forced checkmate' : cp <= -90000 ? 'you get checkmated' : cp >= 300 ? 'you are winning' : cp >= 90 ? 'you are better' : cp > -90 ? 'it is about even' : cp > -300 ? 'you are worse' : 'you are losing');

  // A result is kept in this browser until the server has it, so a dropped connection doesn't bring a solved position back.
  // One the server doesn't know may belong to another server the player has switched from: it waits there, for a month at most.
  const keepKey = () => 'chess:pzmine:' + (user ? user.name.toLowerCase() : '');
  const kept = () => { try { return Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(keepKey())) || {}).filter(([, x]) => x && Date.now() - x.at < 30 * 86400e3)); } catch { return {}; } };
  const keep = (id, res) => { const k = kept(); if (res) k[id] = { r: res, at: Date.now() }; else delete k[id]; try { localStorage.setItem(keepKey(), JSON.stringify(k)); } catch {} };
  async function send(id, res) {
    const r = await api('puzzle_mine_done', { id, res });
    if ((r.ok || r.status === 400) && (kept()[id] || {}).r === res) keep(id, null);
  }
  const save = (id, res) => { keep(id, res); return send(id, res); };
  const resend = () => Promise.all(Object.entries(kept()).sort((a, b) => b[1].at - a[1].at).slice(0, 20).map(([id, x]) => send(id, x.r)));

  // ---------- the tab on the setup screen ----------
  Z.paintMine = async function (box) {
    const draw = (s) => {
      const left = s ? s.total - s.fixed : 0;
      box.innerHTML = `<div class="pzblock"><div class="pzlabel">Your mistakes</div>
        ${!s ? '<p class="pzp">Looking through your games…</p>' : s.error ? `<p class="pzp">${esc(s.error)}</p>`
          : !s.total ? '<p class="pzp">Nothing here yet. Finished games are checked by Stockfish, and the moves that cost you most turn up here as puzzles. That can take a while after a game.</p>'
          : `<p class="pzp">Positions from your own games where you went wrong. Find a better move than the one you played. A position comes back until you get it at the first try, and your puzzle rating does not change.</p>
          <div class="pzwrow pzmine"><b>${left ? `${left} to fix` : 'All fixed'}</b><span class="pzbar"><i style="width:${Math.round((100 * s.fixed) / s.total)}%"></i></span><span class="muted">${s.fixed} of ${s.total}</span></div>`}
        <div class="pzgo"><span></span><button class="primary" id="pzStart" data-pzstart="mine" ${left ? '' : 'disabled'}>Fix my mistakes</button></div></div>`;
    };
    draw(Z.mineStats); await resend();
    const r = await api('puzzle_mine', { count: true });
    if (view !== 'puzzles' || Z.mode !== 'mine' || !box.isConnected) return;
    Z.mineStats = r.ok ? r : { error: r.error || 'Could not load your mistakes. Check your connection and try again.' }; draw(Z.mineStats);
  };

  // ---------- the next position: scored before it is shown; one the engine no longer calls a mistake is passed over ----------
  Z.mineNext = async function () {
    const epoch = ++Z.epoch, gone = () => Z.epoch !== epoch || view !== 'puzzles' || !$('#pzPrompt');
    Z.P = null; Z.paintLoading(); await resend(); if (gone()) return;
    const stop = (html, btns) => { $('#pzPrompt').innerHTML = html; $('#pzBtns').innerHTML = btns; };
    const again = '<button data-pzretrynext>Try again</button><button data-pzback>Training setup</button>';
    for (let k = 0; k < 6; k++) {
      const r = await api('puzzle_mine', { exclude: [...new Set([...Object.keys(kept()), ...Z.session.ids.slice(-60)])].slice(0, 80) });
      if (gone()) return;
      if (!r.ok) return stop(`<div class="pzmsg bad">${esc(r.error || 'Could not load a position.')}</div>`, again);
      if (!r.puzzle) { Z.paintBoard(); return stop(`<div class="pzmsg good"><b>${r.total > r.fixed ? 'That is all for now.' : 'All fixed.'}</b> ${r.total > r.fixed ? 'The ones you missed come back next time.' : 'Every mistake we found in your games is solved.'}</div>`, '<button class="primary" data-pzback>Training setup</button>'); }
      const x = r.puzzle, st = x.pos;
      let A; try { A = await Z.analyse(st, 2000); } catch { A = null; }
      if (gone()) return;
      if (!A || !A.scores || !A.scores.length) return stop('<div class="pzmsg bad"><b>The engine could not run in this browser.</b> It is needed here to judge your move.</div>', again);
      const legal = Chess.legalMoves(st), best = Math.max(...A.scores.map((s) => s.s)), win = MSRules.winPct;
      const moves = A.scores.map((s) => ({ m: legal.find((m) => same(m, s)), s: s.s, loss: win(best) - win(s.s) })).filter((y) => y.m).sort((a, b) => b.s - a.s);
      const played = moves.find((y) => uciOf(y.m) === x.uci);
      // not a mistake after all: passed over. The server is only told when every move was scored as deep as its own check; a slow
      // device's quick look just leaves it out for now.
      if (!played || played.loss <= GOOD) { Z.session.ids.push(x.id); if (played && moves.length === legal.length && A.scores.every((s) => s.d >= SURE)) save(x.id, 'skip'); continue; }
      return Z.begin({ id: x.id, pos: st, side: st.turn, steps: 1, last: x.last }, { mine: { ...x, moves, played }, described: [`Against ${x.opp}`, when(x.at), `You played ${x.san}`] });
    }
    stop('<div class="pzmsg"><b>Nothing to show right now.</b> Try again in a moment.</div>', again);
  };

  // ---------- playing it ----------
  const count = (P, res) => { if (P.scored) return false; P.scored = true; save(P.id, res); return true; };
  Z.mineMove = async function (P, uci) {
    const M = P.meta.mine, y = M.moves.find((q) => uciOf(q.m) === uci), good = !!y && y.loss <= GOOD;
    P.note = good ? '' : uci === M.uci ? 'That is the move you played in the game.' : '';
    if (!good) return { ok: true, correct: false, counted: count(P, 'miss') };
    P.found = y; const clean = !P.wrongs && !P.usedHelp && !P.scored;
    return { ok: true, correct: true, done: true, clean, counted: count(P, clean ? 'ok' : 'miss') };
  };
  Z.mineHint = async function (P, level) {
    const m = P.meta.mine.moves[0].m, name = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' }[P.st.board[m.from][1]];
    return { ok: true, level, hint: { piece: name, from: Chess.sqName(m.from), ...(level > 1 ? { to: Chess.sqName(m.to) } : {}) } };
  };
  Z.mineSolution = async (P) => ({ ok: true, counted: count(P, 'miss'), line: [uciOf(P.meta.mine.moves[0].m)] });
  Z.mineDone = function (P, solved) {
    const M = P.meta.mine, st = M.pos, san = (y) => `<b>${esc(Chess.notate(st, y.m))}</b>`, top = M.moves[0], mine = P.found;
    const rows = [];
    if (solved && mine && mine !== top) rows.push(`${san(mine)} is a good move. After it, ${words(mine.s)}. Stockfish's first choice is ${san(top)}.`);
    else rows.push(`${san(top)} is Stockfish's first choice. After it, ${words(top.s)}.`);
    rows.push(`In the game you played ${san(M.played)}. After it, ${words(M.played.s)}. It cost you about ${Math.round(M.played.loss)} points of winning chance.`);
    const others = M.moves.filter((y) => y !== top && y !== mine && y.loss <= GOOD).slice(0, 3);
    if (others.length) rows.push(`Also good: ${others.map(san).join(', ')}.`);
    $('#pzResult').innerHTML = `<section class="pzcard pzresult"><div><div class="pzsect-h"><span>What happened</span><span class="pzchipv eng">Stockfish</span></div><ul class="pzfactlist">${rows.map((r) => `<li>${r}</li>`).join('')}</ul></div>
      <button type="button" id="pzMineGame">See it in the game</button></section>`;
    $('#pzMineGame').onclick = () => enterArchive(M.game, { at: M.ply });
  };
})();
