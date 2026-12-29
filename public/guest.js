// Guest-first play, the page's side (loaded on demand: the landing page's "Play a friend now", a friend's invite link, or a saved guest).
// Uses the page's globals: $, api, esc, user, show, enterGame, finishAuth, kick, dmgCardHTML, snap, gameCode.
//
//   start / invite / resume   -> a guest game (the board is the page's own; the sidebar, lobby and account features stay hidden)
//   inGame / snap             -> the link to send (while waiting) and the running score beside the board
//   over                      -> the card after each game: the score, the games, rematch (3 games in all), Keep this rivalry
//   preview -> create         -> the club before it exists, then making it (name, username, email, password, the animation)
//   the friend's card         -> "<name> made <club>. Your score is saved there" with Join
(function () {
  const G = window.Guest = { code: null, inv: null, v: null, timer: null, shownFor: null, closedFor: null, last: null, off: false };
  const half = (v) => { v = +v || 0; const w = Math.floor(v); return v - w ? (w ? w + '½' : '½') : String(w); };
  const link = () => `${location.origin}/?play=${G.inv}`;
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const copyBtn = (b, t) => { put(t); if (!b._t) b._o = b.textContent; clearTimeout(b._t); b.textContent = 'Copied!'; b._t = setTimeout(() => { b._t = 0; b.textContent = b._o; }, 1300); };
  const put = (t) => (track('share'), navigator.clipboard.writeText(t).catch(() => {}));
  const box = () => $('#guest');
  const screen = (html) => { G.hide(); show('guest'); box().innerHTML = html; };
  const fixName = (v) => String(v || '').trim().replace(/\s+/g, '-');

  // ---------- getting in ----------
  G.start = async function (name, out) {                                    // out: where an error goes (the puzzle page has its own)
    const err = (t) => { (out || $('#gErr')).textContent = t || ''; };
    name = fixName(name);
    if (!/^[A-Za-z0-9_-]{2,16}$/.test(name)) return track('f_name'), err('Pick a name: 2-16 letters, numbers, _ or -.');
    err('');
    const r = await api('guest_start', { name });
    if (!r.ok) return err(r.error || 'Could not start a game.');
    finishAuth(r); G.inv = r.invite; try { localStorage.setItem('chess:ginv', r.invite); } catch {}
    enterGame(r.code, r.snap);
    return true;
  };

  const noServer = () => screen(`<div class="gpanel"><div class="gpals">${Pals.svg('asleep', 92)}</div><h1 class="gh">Could not reach the server</h1><p class="muted">Check your connection, then reload the page.</p></div>`);
  // the friend opens the link: "<name> invited you", pick a name, play at once
  G.invite = async function (inv) {
    const r = await patient(() => api('guest_invite', { inv }));
    if (noAnswer(r) || r.status >= 500) return noServer();
    if (!r.ok) { screen(`<div class="gpanel"><div class="gpals">${Pals.svg('oops', 92)}</div><h1 class="gh">This link has expired</h1><p class="muted">${esc(r.error || 'Ask your friend for a new one.')}</p><div class="grow"><a class="gbtn" href="/">Play your own game</a></div></div>`); return; }
    if (!r.on || r.full) { screen(`<div class="gpanel"><div class="gpals">${Pals.svg('look', 92)}</div><h1 class="gh">${esc(r.host)} already has someone to play</h1><p class="muted">${r.on ? 'Ask for a new link, or start your own game.' : 'Guest play is switched off right now.'}</p><div class="grow"><a class="gbtn" href="/">Back</a></div></div>`); return; }
    screen(`<div class="gpanel"><div class="gpals">${Pals.svg('hello', 104)}</div><h1 class="gh"><b>${esc(r.host)}</b> invited you</h1><p class="muted">Pick a name and play. No account needed.</p>
      <form id="gjForm" novalidate><label class="gsr" for="gjName">Your name</label><input id="gjName" maxlength="16" placeholder="Your name" autocomplete="nickname" spellcheck="false" autofocus>
      <button class="primary big" type="submit">Play now</button><div id="gjErr" class="gerr" role="alert"></div></form></div>`);
    $('#gjName').focus();
    $('#gjForm').onsubmit = async (e) => {
      e.preventDefault();
      const name = fixName($('#gjName').value);
      if (!/^[A-Za-z0-9_-]{2,16}$/.test(name)) { track('f_name'); $('#gjErr').textContent = 'Pick a name: 2-16 letters, numbers, _ or -.'; return; }
      const j = await api('guest_join', { inv, name });
      if (!j.ok) { $('#gjErr').textContent = j.error || 'Could not join.'; return; }
      finishAuth(j); history.replaceState(null, '', '/');
      enterGame(j.code, j.snap);
    };
  };

  // a guest coming back (their rivalry lasts a week)
  G.resume = async function (saved) {
    user = saved;
    const r = await patient(() => api('guest_rivalry'));
    if (!r.ok) {
      if (r.status === 401 || r.status === 404 || r.status === 403) { localStorage.removeItem('chess:user'); localStorage.removeItem('chess:ginv'); location.href = '/'; return; }
      return noServer();
    }
    G.inv = r.invite || localStorage.getItem('chess:ginv'); G.v = r;
    history.replaceState(null, '', '/');
    enterGame(r.code, null);
  };

  // ---------- beside the board ----------
  G.inGame = function (code) {
    G.code = code; G.shownFor = null; G.closedFor = null;
    const sp = document.querySelector('#game .side-panel');
    if (!$('#gSide')) { const d = document.createElement('div'); d.id = 'gSide'; d.className = 'panel'; sp.prepend(d); }
    G.refresh(); G.poll();
    paintSide();
  };
  G.poll = function () { clearInterval(G.timer); G.timer = setInterval(() => { if (!document.hidden && user && user.guest) G.refresh(); }, 2500); };
  G.stop = function () { clearInterval(G.timer); G.timer = null; G.hide(); };
  G.refresh = async function () {
    if (G.busy) return;                                                   // the account is being turned into a real one: the guest login is about to go
    const r = await api('guest_rivalry', { code: G.code });
    if (!r.ok) { if (r.status === 401 || r.status === 404) { G.stop(); localStorage.removeItem('chess:user'); location.href = '/'; } return; }
    const was = JSON.stringify(G.v && [G.v.keepers, G.v.club, G.v.games.length, G.v.opp]);
    G.v = r; if (r.invite) G.inv = r.invite;
    paintSide();
    if (G.shown() && was !== JSON.stringify([r.keepers, r.club, r.games.length, r.opp])) paintOver();
  };
  G.shown = () => !!$('#gOver') && !$('#gOver').classList.contains('hidden');
  G.snap = function (r) {
    G.last = r;
    paintSide();
    if (G.shown()) paintOver();                                           // a rematch tap, from either of us
    if (r.status.over && G.shownFor !== r.startedAt && G.closedFor !== r.startedAt) G.over(r);
  };
  const phoneShare = () => !!navigator.share && matchMedia('(pointer: coarse)').matches;   // the phone's own share sheet
  function paintSide() {
    const d = $('#gSide'); if (!d) return;
    const r = G.last, v = G.v, both = r && r.players && r.players.w && r.players.b;
    if (r && !both) {
      d.innerHTML = G.inv && (!v || !v.opp) ? `<div class="gpals">${Pals.svg('wait', 92)}</div><div class="gsh">Send this link to your friend</div><div class="glink" id="gLinkTxt">${esc(link())}</div><div class="actions">${phoneShare() ? '<button id="gSend" class="primary">Send it</button>' : ''}<button id="gCopy"${phoneShare() ? '' : ' class="primary"'}>Copy</button></div><div class="muted gsn">They open it, pick a name and you play at once.</div>` : '<div class="muted">Waiting for your opponent…</div>';
      const b = $('#gCopy'); if (b) b.onclick = () => copyBtn(b, link());
      if ($('#gSend')) $('#gSend').onclick = () => navigator.share({ text: 'Play me at chess. No account needed:', url: link() }).catch(() => {});
      return;
    }
    if (!v || !v.opp) { d.innerHTML = ''; return; }
    d.innerHTML = `<div class="gsh">${esc(v.me)} vs ${esc(v.opp)}</div><div class="gsc">${esc(v.scoreText)}</div><div class="muted gsn">Game ${Math.min(v.played + (v.over ? 0 : 1), v.max)} of ${v.max} · unrated</div>${chal(v)}`;
    wireChal(d);
  }

  // other friends who took a challenge link: one click to their game, and back
  const chal = (v) => (v.challenges || []).filter((c) => !c.over).map((c) => `<button class="gchal" data-chal="${esc(c.code)}">${esc(c.opp)} took your challenge: play</button>`).join('') + (!v.main ? '<button class="gchal" data-chal="">Back to your first rivalry</button>' : '');
  function wireChal(d) { d.querySelectorAll('[data-chal]').forEach((b) => { b.onclick = async () => { const c = b.dataset.chal; if (c) return enterGame(c, null); const r = await api('guest_rivalry', {}); if (r.ok) enterGame(r.code, null); }; }); }

  // ---------- after each game: the rivalry ----------
  G.over = async function (r) {
    G.shownFor = r.startedAt;
    await G.refresh();
    ensureOver(); $('#gOver').classList.remove('hidden');
    paintOver();
  };
  G.hide = function () { const o = $('#gOver'); if (o) o.classList.add('hidden'); };
  function ensureOver() {
    if ($('#gOver')) return;
    const o = document.createElement('div'); o.id = 'gOver'; o.className = 'hidden'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', 'Your rivalry');
    document.body.appendChild(o);
    o.addEventListener('click', onClick); dialogSeen.observe(o, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && G.shown() && !$('#sheet')) shut(); });
  }
  const kindOf = (r, v) => { const res = r.status.result; return res === 'draw' ? 'draw' : res === r.you ? 'win' : 'loss'; };
  function paintOver() {
    const o = $('#gOver'), r = G.last || snap, v = G.v;
    if (!o || !r || !v) return;
    const kind = kindOf(r, v), title = kind === 'draw' ? 'Draw' : kind === 'win' ? 'You won' : 'You lost';
    const rows = v.games.map((g) => `<li><b>Game ${g.no}</b><span>${g.winner ? esc(g.winner) + ' won' : 'Draw'}</span><span class="muted">${esc(g.reason)} · ${g.moves} move${g.moves === 1 ? '' : 's'}</span></li>`).join('');
    const asked = (r.rematch || []).includes(r.you), theyAsked = (r.rematch || []).length > 0 && !asked;
    let act = '';
    if (v.club) {
      const mine = v.club.mine;
      act = mine ? `<div class="gclub"><b>${esc(v.club.name)}</b> is yours. Your game is waiting there.</div><div class="gbtns"><button class="primary big" data-g="gohome">Go to ${esc(v.club.name)}</button></div>`
        : `<div class="gclub"><b>${esc(v.club.by)}</b> made <b>${esc(v.club.name)}</b>. Your ${esc(half(v.score.me))}–${esc(half(v.score.opp))} is saved there.</div>
           <form id="gJoin" class="gform" novalidate><label class="gsr" for="gjEm">Email</label><input id="gjEm" type="email" placeholder="Email" autocomplete="email"><label class="gsr" for="gjPw">Password</label><input id="gjPw" type="password" placeholder="Password (8 or more)" autocomplete="new-password"><div class="gerr" id="gjErr" role="alert"></div><button class="primary big" type="submit">Join ${esc(v.club.name)}</button></form>`;
    } else if (v.member) {
      act = `<div class="gclub">Want a rematch? Sign up to <b>${esc(v.member.club || 'their club')}</b> and play on.</div>
           <form id="gJoin" class="gform" novalidate><label class="gsr" for="gjEm">Email</label><input id="gjEm" type="email" placeholder="Email" autocomplete="email"><label class="gsr" for="gjPw">Password</label><input id="gjPw" type="password" placeholder="Password (8 or more)" autocomplete="new-password"><div class="gerr" id="gjErr" role="alert"></div><button class="primary big" type="submit">Sign up and rematch</button></form>`;
    } else {
      const rm = v.canRematch ? `<button class="big" data-g="rematch"${asked ? ' disabled' : ''}>${asked ? `Waiting for ${esc(v.opp)}…` : theyAsked ? `${esc(v.opp)} wants a rematch: accept` : `Rematch · game ${v.played + 1} of ${v.max}`}</button>` : `<div class="muted gsn">That was game ${v.max} of ${v.max}. To play on, keep this rivalry.</div>`;
      const keep = v.kept ? '<button class="primary big" data-g="preview">See your club</button>' : '<button class="primary big" data-g="keep">Keep this rivalry</button>';
      const lead = v.score.me - v.score.opp, hook = lead < 0 ? `${esc(v.opp)} leads ${esc(half(v.score.opp))}–${esc(half(v.score.me))}. Keep this rivalry to win it back.` : lead > 0 ? `You lead ${esc(half(v.score.me))}–${esc(half(v.score.opp))}. Keep this rivalry to defend it.` : 'All square. Keep this rivalry to settle it.';
      act = `<div class="ghook">${hook} <span class="muted">${v.kept ? 'Create your club to save it, or it' : 'Otherwise it'} is deleted in ${v.left} day${v.left === 1 ? '' : 's'}.</span></div>${v.oppKept && !v.kept ? `<div class="gwant"><b>${esc(v.opp)}</b> wants to keep this rivalry</div>` : ''}<div class="gbtns">${keep}${rm}</div>`;
    }
    const f0 = o.contains(document.activeElement) && document.activeElement.dataset.g;
    setHTML(o, `<div class="box"><div class="gpals">${Pals.svg(theyAsked && !asked ? 'poke' : { win: 'won', loss: 'lost' }[kind] || 'draw', 92)}</div><div class="gotitle ${kind}">${title}</div><div class="gosub">by ${esc(r.status.reason)}</div>
      <div class="gscore">${esc(v.scoreText || '')}</div><ul class="glist">${rows}</ul>
      ${v.member && !v.club ? `<div class="gdel">This rivalry is deleted in ${v.left} day${v.left === 1 ? '' : 's'}.</div>` : ''}${act}<div class="gfoot"><button class="link" data-g="share">Challenge another friend</button> · <button class="link" data-g="close">Look at the board</button></div></div>`);
    if (f0 && !o.contains(document.activeElement)) { const b = o.querySelector(`[data-g="${f0}"]:not([disabled])`) || o.querySelector('button:not([disabled])'); if (b) b.focus(); }
    const f = $('#gJoin'); if (f) f.onsubmit = join;
  }
  const shut = () => { G.closedFor = (G.last || snap).startedAt; G.hide(); };
  async function onClick(e) {
    const b = e.target.closest('[data-g]'); if (!b) return;
    const a = b.dataset.g;
    if (a === 'close') return shut();
    if (a === 'rematch') { b.disabled = true; const r = await api('rematch', { code: G.code }); if (!r.ok) alert(r.error || 'No rematch.'); kick(); return G.refresh(); }
    if (a === 'keep') { b.disabled = true; const r = await api('guest_keep', { code: G.code }); if (!r.ok) { alert(r.error || 'Could not keep it.'); b.disabled = false; return; } G.v = r; return G.preview(); }
    if (a === 'preview') return G.preview();
    if (a === 'share') return share(b);
    if (a === 'gohome') return finish();
  }
  // "I'm up 2–1 on Sam. Think you can beat me?" with a link to a new game of mine (the share card)
  async function share(b) {
    const r = await api('guest_challenge');
    if (!r.ok) return alert(r.error || 'Could not make a challenge link.');
    const v = G.v, url = `${location.origin}/?play=${r.invite}`, lead = v.score.me - v.score.opp;
    const text = `${lead > 0 ? `I'm up ${half(v.score.me)}–${half(v.score.opp)} on ${v.opp}` : lead < 0 ? `I'm down ${half(v.score.me)}–${half(v.score.opp)} to ${v.opp}` : `${v.opp} and I are level at ${half(v.score.me)}–${half(v.score.opp)}`} at chess. Think you can beat me? No sign-up: ${url}`;
    if (navigator.share) { try { await navigator.share({ text }); return; } catch { /* closed: copy instead */ } }
    copyBtn(b, text);
  }
  async function join(e) {
    e.preventDefault();
    const email = $('#gjEm').value.trim(), password = $('#gjPw').value;
    G.busy = true; stopGame();
    const r = await api('guest_club_join', { code: G.code, email, password });
    if (!r.ok) { G.busy = false; kick(); $('#gjErr').textContent = r.error || 'Could not join.'; return; }
    G.stop(); finishAuth(r); localStorage.removeItem('chess:ginv');
    codes(r, `You're in ${r.clubName}`);
  }
  function finish(code) { location.href = code ? '/?game=' + code : '/'; }

  // ---------- the club, before it exists ----------
  G.preview = async function () {
    const r = await api('guest_preview', { code: G.code });
    if (!r.ok) return alert(r.error || 'Could not show the club.');
    const v = r;
    G.pv = r; G.hide();
    const board = r.board.map((x, i) => `<tr><td>${i + 1}</td><td><b>${esc(x.name)}</b></td><td>${x.w}</td><td>${x.l}</td></tr>`).join('');
    const hist = r.matches.map((m) => `<li><b>Match #${m.no}</b><span>${m.winner ? esc(m.winner) + ' won' : 'Draw'}</span><span class="muted">${esc(m.reason)} · ${m.moves} move${m.moves === 1 ? '' : 's'}</span></li>`).join('');
    let rep = '';
    if (r.last && r.last.card) {
      const c = { ...r.last.card, line: r.last.card.line || '' };
      rep = `<h2 class="gh2">Your last game, analysed</h2><div class="gdmg">${dmgCardHTML(c, true, 'Damage Report')}</div>`;
    } else if (r.last) rep = '<h2 class="gh2">Your last game</h2><p class="muted">That one was too short for a Damage Report. The next one will have one.</p>';
    screen(`<div class="gpanel gwide"><div class="gtop">Your club, before it exists</div><h1 class="gh">${esc(r.clubName)}</h1><div class="gstand">${esc(v.scoreText)} · ${v.played} game${v.played === 1 ? '' : 's'} already on the record</div>
      <table class="gtable"><thead><tr><th></th><th>Player</th><th>W</th><th>L</th></tr></thead><tbody>${board}</tbody></table>
      <h2 class="gh2">Match history</h2><ul class="glist">${hist}</ul>${rep}
      <ul class="greasons"><li><b>Keep the record</b><span>Your ${esc(half(v.score.me))}–${esc(half(v.score.opp))} and ${v.played === 1 ? 'your first game' : `all ${v.played} games`}, saved for good. Otherwise they are gone in ${v.left} day${v.left === 1 ? '' : 's'}.</span></li><li><b>Rematch in one tap</b><span>${esc(v.opp)}'s next game is already waiting for you${v.score.me < v.score.opp ? ', and so is your revenge' : ''}.</span></li><li><b>Bring friends with one code</b><span>One code puts anyone on your leaderboard, where you are playing for first place.</span></li></ul>
      <div class="grow"><button class="primary big" id="gMake">Create ${esc(r.clubName)}</button><button id="gBack" class="link">Back to the game</button></div></div>`);
    $('#gMake').onclick = G.form;
    $('#gBack').onclick = () => { show('game'); };
  };
  G.form = function () {
    const r = G.pv, v = G.v;
    screen(`<div class="gpanel"><h1 class="gh">Make it official</h1><form id="gmForm" class="gform" novalidate>
      <label class="glab" for="gmClub">Club name</label><input id="gmClub" maxlength="40" value="${esc(r.clubName)}" spellcheck="false">
      <label class="glab" for="gmUser">Your username</label><input id="gmUser" maxlength="16" value="${esc(v.me)}" autocomplete="username" spellcheck="false">
      <label class="glab" for="gmEm">Email</label><input id="gmEm" type="email" placeholder="you@example.com" autocomplete="email">
      <label class="glab" for="gmPw">Password</label><input id="gmPw" type="password" placeholder="At least 8 characters" autocomplete="new-password">
      <div class="gerr" id="gmErr" role="alert"></div>
      <div class="grow"><button class="primary big" type="submit">Create the club</button><button class="link" type="button" id="gmBack">Back</button></div></form></div>`);
    $('#gmBack').onclick = G.preview;
    $('#gmForm').onsubmit = async (e) => {
      e.preventDefault();
      const body = { code: G.code, clubName: $('#gmClub').value, username: $('#gmUser').value.trim(), email: $('#gmEm').value.trim(), password: $('#gmPw').value };
      if (!/^[A-Za-z0-9_-]{2,16}$/.test(body.username)) { $('#gmErr').textContent = 'Username must be 2-16 letters, numbers, _ or -.'; return; }
      if (!body.email) { $('#gmErr').textContent = 'Enter your email.'; return; }
      if (body.password.length < 8) { $('#gmErr').textContent = 'Password must be at least 8 characters.'; return; }
      $('#gmErr').textContent = ''; $('#gmForm button[type=submit]').disabled = true;
      const anim = animate(body.username, v.opp, body.clubName);                 // runs while the club is being made
      G.busy = true; stopGame();                                                // the old guest login is about to go: stop its game polling first
      const res = await api('guest_club_create', body);
      if (!res.ok) { G.busy = false; kick(); await anim.cancel(); $('#gmErr').textContent = res.error || 'Could not make the club.'; $('#gmForm button[type=submit]').disabled = false; return; }
      await anim.done;
      G.stop(); finishAuth(res); localStorage.removeItem('chess:ginv');
      codes(res, `${res.clubName} is ready`);
    };
  };

  // both names come together, a small chessboard forms between them, and it becomes the club name
  function animate(a, b, club) {
    const stage = document.createElement('div'); stage.id = 'gAnim'; stage.setAttribute('aria-hidden', 'true');
    const cells = Array.from({ length: 16 }, (_, i) => `<i class="${(Math.floor(i / 4) + i) % 2 ? 'd' : ''}" style="--i:${i}"></i>`).join('');
    stage.innerHTML = `<div class="gaw"><span class="gaL">${esc(a)}</span><div class="gaBoard">${cells}</div><span class="gaR">${esc(b)}</span><div class="gaClub">${esc(club)}</div></div>`;
    document.body.appendChild(stage);
    let cancelled = false;
    const wait = (ms) => new Promise((ok) => setTimeout(ok, reduced() ? Math.min(ms, 60) : ms));
    const done = (async () => {
      await wait(30); stage.classList.add('s1');           // the names slide together
      await wait(900); stage.classList.add('s2');          // the board forms between them
      await wait(1100); stage.classList.add('s3');         // and becomes the club name
      await wait(1100);
      stage.remove();
    })();
    return { done, cancel: async () => { cancelled = true; stage.remove(); } };
  }

  // the club's invite code and the one-time recovery code, then into the new game
  function codes(r, title) {
    const gameUrl = r.code;
    screen(`<div class="gpanel"><h1 class="gh">${esc(title)}</h1>
      <div class="gcode"><div class="glab">Club invite code</div><div class="gbig" id="gInv">${esc(r.inviteCode)}</div><div class="muted gsn">Anyone with this code can join the club.</div><button id="gCopyInv">Copy</button></div>
      <div class="gcode"><div class="glab">Recovery code (shown only now)</div><div class="gbig" id="gRec">${esc(r.recovery)}</div><div class="muted gsn">If you forget your password, this code and your email set a new one. Write it down.</div><button id="gCopyRec">Copy</button></div>
      <div class="grow"><button id="gCopyMsg">Copy invite message</button><button class="primary big" id="gGo">${gameUrl ? 'I saved them: go to the game' : 'I saved them: continue'}</button></div></div>`);
    $('#gCopyInv').onclick = (e) => copyBtn(e.target, r.inviteCode);
    $('#gCopyRec').onclick = (e) => copyBtn(e.target, r.recovery);
    $('#gCopyMsg').onclick = (e) => copyBtn(e.target, `Join ${r.clubName} on Chess. Sign up with the club code ${r.inviteCode}: ${location.origin}/?join=${r.inviteCode}`);
    $('#gGo').onclick = () => finish(gameUrl);
  }
})();
