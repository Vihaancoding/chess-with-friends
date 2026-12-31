// Comments vs the computer (admin page, in the clip maker): count the moves people asked for under the last reel, play the most
// requested one, let the engine answer, and make the next "Day N" reel with the vote on screen. The game and the counting are in
// lib/crowd.js, the video in public/clips.js ('crowd'). Uses the page's globals: $, api, esc, setHTML, Chess, Clips, CLIP, clipAdd…
(function () {
  const Z = (window.Crowd = { load, auto, d: null, c: null }), box = () => $('#crowdBox');
  const call = async (b) => { const r = await api('admin_crowd', b || {}); if (!r.ok) throw new Error(r.error || 'Could not reach the server.'); return r; };
  const say = (t) => { const m = $('#crMsg'); if (m) m.textContent = t || ''; };
  const pct = (n, t) => Math.round((100 * n) / Math.max(1, t));

  async function load() { try { Z.d = await call(); Z.c = null; paint(); } catch {} }
  function paint(text) {
    const d = Z.d, c = Z.c; if (!box() || !d) return;
    if (d.none) { setHTML(box(), `<p style="margin:0 0 8px">Your comments play one long game against the computer. Every day the most requested move gets played, and you post it as "Day 2", "Day 3"…</p><button type="button" class="primary" id="crNew">Start and make the Day 1 reel</button><div class="muted" id="crMsg" role="status"></div>`); $('#crNew').onclick = () => run(async () => { Z.d = await call({ op: 'new' }); paint(); await reel(); }); return; }
    const top = c && c.votes[0], tie = top && c.votes[1] && c.votes[1].n === top.n;
    const votes = !c ? '' : !c.votes.length ? `<p>Read ${c.read} line${c.read === 1 ? '' : 's'}, but none of them is a legal move right now.</p>`
      : `<div style="display:grid;gap:5px;margin:10px 0">${c.votes.slice(0, 6).map((v, i) => `<div style="display:grid;grid-template-columns:84px 1fr 110px;gap:8px;align-items:center"><b>${v.l ? v.l + ' · ' : ''}${esc(v.san)}</b><div style="height:16px;border-radius:5px;background:var(--panel)"><div style="height:100%;width:${Math.max(3, pct(v.n, top.n))}%;border-radius:5px;background:${i ? '#6b6966' : '#81b64c'}"></div></div><span>${v.n} · ${pct(v.n, c.total)}%</span></div>`).join('')}</div>
        <div class="muted" style="font-size:.8rem;font-weight:600">${c.total} vote${c.total === 1 ? '' : 's'}${c.unclear ? `, ${c.unclear} line${c.unclear === 1 ? '' : 's'} with no clear move left out` : ''}.${tie ? ` It's a tie: ${esc(top.san)} goes first (${top.likes > c.votes[1].likes ? 'more likes' : 'asked first'}).` : ''}</div>
        <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px"><button type="button" class="primary" id="crPlay">Play ${esc(top.san)} and make the Day ${d.day + 1} reel</button><label>Computer: <select id="crLvl" style="width:auto"><option value="mid">medium</option><option value="max">strongest</option></select></label></div>`;
    setHTML(box(), `<b>Game ${d.no}, day ${d.day}.</b> ${d.over ? `It's over: ${esc(d.over.result === 'w' ? 'the comments won' : d.over.result === 'b' ? 'the computer won' : 'a draw')} (${esc(d.over.reason || '')}).` : `Now count the comments under your Day ${d.day} reel.${d.abc.length ? ` ${d.abc.map((m, i) => `${'ABC'[i]} is ${esc(m.san)}`).join(', ')}.` : ''}`}
      ${d.over ? '' : `<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px">${d.ig ? '<button type="button" class="primary" id="crIg">Read my Instagram comments</button>' : ''}</div>
      <textarea id="crText" rows="4" style="width:100%;margin-top:8px" placeholder="${d.ig ? 'Or paste the comments here' : 'Paste all the comments here, just as they are'}">${esc(text || '')}</textarea>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:6px"><button type="button" id="crCount">Count the moves</button><button type="button" id="crNone" title="The computer picks a move for your followers, and the reel says nobody picked one">Nobody commented: make the Day ${d.day + 1} reel</button></div>${votes}`}
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px"><button type="button" class="small" id="crReel">Make the Day ${d.day} reel again</button>${d.days.length ? '<button type="button" class="small" id="crUndo">Take back the last day</button>' : ''}<button type="button" class="small" id="crNew">New game</button></div>
      <div class="muted" id="crMsg" role="status" style="font-size:.85rem;font-weight:600;margin-top:6px"></div>
      ${d.ig ? '' : `<details style="margin-top:8px;font-size:.85rem"><summary>Read Instagram comments automatically</summary><ol style="margin:6px 0 0;padding-left:20px;line-height:1.5"><li>In Instagram, switch your account to Creator or Business (free).</li><li>On developers.facebook.com, make an app and add Instagram, with "API setup with Unified login" (it needs a business portfolio). Add your own account as an Instagram Tester, and accept the invite in Instagram.</li><li>Under Facebook Login for Business, Configurations, create one: system-user token, Instagram accounts, and only the permissions instagram_basic and instagram_manage_comments. Then generate a token.</li><li>In Render, open your site's Environment page and add it as INSTAGRAM_TOKEN. Never paste it anywhere else.</li></ol></details>`}`);
    const on = (id, f) => { const b = $(id); if (b) b.onclick = f; };
    on('#crIg', () => run(async () => { say('Reading the comments…'); Z.c = await call({ op: 'count', ig: true }); paint(); }));
    on('#crCount', () => { const t = $('#crText').value; return run(async () => { if (!t.trim()) throw new Error('Paste some comments first.'); Z.c = await call({ op: 'count', text: t }); paint(t); }); });
    on('#crPlay', () => { const lvl = $('#crLvl').value; return run(async () => { say('The computer is thinking…'); const reply = await answer(d, top, lvl); Z.d = await call({ op: 'play', at: d.hist.length, votes: c.votes, reply }); Z.c = null; paint(); await reel(); }); });
    on('#crNone', () => confirm(`Nobody picked a move under your Day ${d.day} reel? The computer picks one for them, and the Day ${d.day + 1} reel says so.`) && run(async () => { say('The computer is thinking…'); const quiet = await think(d.st, 'max'), reply = await answer(d, quiet, 'mid'); Z.d = await call({ op: 'play', at: d.hist.length, votes: [], quiet, reply }); Z.c = null; paint(); await reel(); }));
    on('#crReel', () => run(reel));
    on('#crUndo', () => confirm('Take back the last day: its vote and both moves?') && run(async () => { Z.d = await call({ op: 'undo' }); Z.c = null; paint(); }));
    on('#crNew', () => confirm('Start a new game? This one is dropped.') && run(async () => { Z.d = await call({ op: 'new' }); Z.c = null; paint(); await reel(); }));
  }
  async function run(f) {
    if (CLIP.busy) return say('A video is being made. Wait for it to finish.');
    clipAudioOn(); CLIP.busy = true; box().querySelectorAll('button').forEach((b) => { b.disabled = true; });
    let err = ''; try { await f(); } catch (e) { err = e.message || 'That did not work.'; }
    CLIP.busy = false; box().querySelectorAll('button').forEach((b) => { b.disabled = false; });
    if (err) say(err);
  }
  // the computer's move: the engine's best, or on medium any move nearly as good, so the comments have a chance
  function answer(d, vote, lvl) {
    const m = Chess.legalMoves(d.st).find((x) => x.from === vote.from && x.to === vote.to && (x.promo || null) === (vote.promo || null)), st = Chess.apply(d.st, m);
    return Chess.status(st).over ? null : think(st, lvl);
  }
  async function think(st, lvl) {
    const { best, scores } = await scan(st), s = scores.filter((x) => x.s != null), top = Math.max(...s.map((x) => x.s)), near = lvl === 'max' || !(Math.abs(top) < 5000) ? [] : s.filter((x) => top - x.s <= 30);
    const r = near.length ? near[Math.floor(Math.random() * near.length)] : best; return { from: r.from, to: r.to, ...(r.promo ? { promo: r.promo } : {}) };
  }
  // three moves for the comments to pick from, in any order: the best one, another good one with a different piece if there is one, and a worse one that tempts (a capture or a check first)
  async function choices(st) {
    const { best, scores } = await scan(st), all = scores.filter((x) => x.s != null && (!x.promo || x.promo === 'Q')).sort((a, b) => b.s - a.s); if (all.length < 2) return [];
    const key = (x) => `${x.from}-${x.to}`, one = all.find((x) => key(x) === key(best)) || all[0], out = [one], left = () => all.filter((x) => !out.some((o) => o.to === x.to || key(o) === key(x))), loss = (x) => one.s - x.s;
    const tempts = (x) => (st.board[x.to] ? 2 : 0) + (Chess.inCheck(Chess.apply(st, Chess.legalMoves(st).find((m) => m.from === x.from && m.to === x.to && (m.promo || null) === (x.promo || null)))) ? 1 : 0);
    const good = left(); if (good.length) out.push(good.find((x) => x.from !== one.from && loss(x) <= 80) || good[0]);
    const rest = left(), bad = rest.filter((x) => loss(x) >= 80 && loss(x) <= 900).sort((a, b) => tempts(b) - tempts(a) || loss(a) - loss(b)); if (rest.length) out.push(bad[0] || rest[rest.length - 1]);
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out.map((x) => ({ from: x.from, to: x.to, ...(x.promo ? { promo: x.promo } : {}) }));
  }
  // every legal move with its score
  function scan(st) {
    return new Promise((ok, no) => {
      const w = new Worker(botJs()), end = setTimeout(() => { w.terminate(); no(new Error('The computer took too long. Try again.')); }, 30000);
      w.onerror = (e) => { e.preventDefault(); clearTimeout(end); w.terminate(); no(new Error('The chess engine could not start in this browser.')); };
      w.onmessage = (e) => {
        if (e.data.done || !e.data.best) return;
        clearTimeout(end); w.terminate();
        ok({ best: e.data.best, scores: e.data.scores || [] });
      };
      w.postMessage({ type: 'analyze', id: 1, states: [st], hist: [], order: [0], ms: 1200, scores: true });
    });
  }
  // automatic posting (public/autopost.js): post today's reel if it isn't up yet, else play the vote and post the next day (a new game after the last one). test: today's reel, no move played
  async function auto(test, tell) {
    Z.tell = tell; let d = (Z.d = await call());
    if (d.none) d = Z.d = await call({ op: 'new' });
    else if (!test) {
      const up = await call({ op: 'posted' }); if (!up.posted) return build();
      if (d.over) Z.d = await call({ op: 'new' });
      else {
        const c = await call({ op: 'count', ig: true });
        if (!c.votes.length && Date.now() - up.at < 12 * 3600e3) throw new Error('No votes in the comments yet. The reel is less than 12 hours old, so it waits.');
        const quiet = c.votes.length ? null : await think(d.st, 'max');                            // nobody picked a move: the computer picks for them, and the reel says so
        Z.d = await call({ op: 'play', at: d.hist.length, votes: c.votes, quiet, reply: await answer(d, quiet || c.votes[0], 'mid') });
      }
    }
    return build();
  }
  async function build() {
    if (!Z.d.over && !Z.d.abc.length) { say('Picking the A, B and C moves…'); const m = await choices(Z.d.st); if (m.length > 1) Z.d = await call({ op: 'abc', at: Z.d.hist.length, moves: m }); }
    const d = Z.d;
    if (!self.Clips) await loadScript('clips.js');
    if (!self.Mp4Muxer) await loadScript('mp4-muxer.js').catch(() => {});
    if (!Clips.canRecord()) throw new Error('This browser cannot record video. Use Chrome or Edge on a computer.');
    const v = d.days[d.days.length - 1] || null, o = d.over;
    const card = { id: `day-${d.no}-${d.day}`, w: 'The comments', b: 'The computer', result: o ? o.result : null, reason: o && o.result !== 'draw' ? o.reason : '', crowd: { no: d.no, day: d.day, k: v ? v.k : 0, votes: v ? v.votes : [], total: v ? v.total : 0, abc: d.abc } };
    const game = { hist: d.hist, players: {} };
    const out = await Clips.make({ card, game, url: location.origin, pieces: PIECE_HOME, format: 'crowd', ac: CLIP.ac, onProgress: (f) => say(`Making the video… ${Math.round(f * 100)}%`) });
    if (out.sound) out.heard = out.live ? await clipHeard(out.blob) : out.heard || 'unknown';
    return { ...out, d, cap: await capOffer(Clips.caption(card, location.origin, null, out)) };
  }
  async function reel() {
    const out = await build(), d = out.d;
    paint(); clipAdd({ ...out, by: '', url: URL.createObjectURL(out.blob), name: `chess-comments-game-${d.no}-day-${d.day}.${out.ext}` });
    say(`The Day ${d.day} reel is in the list below. Post it with its caption${d.ig ? ' (the caption is how your comments are found tomorrow)' : ''}.`);
  }
})();
