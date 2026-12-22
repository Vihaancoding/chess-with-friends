// The tabs that need a server, for someone with no account (they came from a reel's puzzle or lesson). Each opens to a faded outline of
// the real page, in the site's own panels, with a card on top: this needs a server, what that is, and the ways to get on one.
// Every account belongs to a server, so there is no signed-in version of this. The outline is only grey shapes: no made-up players or numbers.
// Uses the page's globals: $, esc, show, showAuth, reqOpen, view, enterLearn, enterPuzzles.
(function () {
  const bar = (w, h = 14) => `<i class="gb" style="width:${w};height:${h}px"></i>`, many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
  const line = (i) => `<div class="gr"><i class="gb gd"></i><span>${bar(['46%', '58%', '38%', '52%'][i % 4])}${bar(['28%', '22%', '34%', '26%'][i % 4], 10)}</span>${bar('64px', 30)}</div>`;
  const panel = (title, inner) => `<div class="panel">${title ? `<h2 class="ph">${title}</h2>` : ''}${inner}</div>`;
  const board = `<div class="gbd">${many(64, (i) => `<i class="${((i >> 3) + i) % 2 ? 'd' : ''}"></i>`)}</div>`, form = many(4, () => `<div class="gf">${bar('32%', 10)}${bar('100%', 42)}</div>`) + bar('100%', 50);
  const two = (a, b) => `<div class="g2">${a}${b}</div>`, tiles = (n, c) => `<div class="g${c}">${many(n, () => `<div class="panel">${bar('62%')}${bar('40%', 26)}${bar('78%', 10)}</div>`)}</div>`;
  // the heading, what it needs a server for, and the outline of the real page
  const PAGES = {
    navPlay: ['Play', 'The lobby', 'you find people to play, see who is online and keep a rating', () => two(board, panel('Play Chess', `<div class="g3">${many(9, () => bar('100%', 38))}</div>${bar('100%', 50)}`))],
    navTour: ['Tournaments', 'Tournaments', 'your group plays knockouts and leagues against each other', () => two(panel('All tournaments', many(5, line)), panel('Create a tournament', form))],
    navWc: ['World Championship', 'The championship', 'its players fight for one title, and someone is always the champion', () => panel('', line(0)) + tiles(2, 2) + panel('Title records', many(4, line))],
    navLounge: ['Rooms', 'Rooms', 'you open a room and play your friends back and forth', () => two(panel('', many(5, line)), panel('', form))],
    navRivals: ['Rivalries', 'Rivalries', 'the site keeps score between you and the people you keep playing', () => tiles(3, 3) + panel('All rivalries', many(4, line))],
    navTune: ['Live', 'Live games', 'you watch your friends’ games as they happen', () => two(panel('Happening now', board), panel('Alerts', many(5, line)))],
    navReels: ['Reels', 'Reels', 'the best moments from your group’s games end up here', () => `<div class="g2 rev">${panel('', many(4, line))}${panel('', board)}</div>`],
    navAnalysis: ['Analysis', 'The analysis board', 'your account, your games and your saved analysis are kept', () => two(board, panel('Engine', many(3, line)) + panel('Moves', many(2, line)))],
    navStudy: ['Study', 'Study', 'your account and your saved lines are kept', () => two(panel('', many(5, line)), board)],
    navCoach: ['Coach', 'The coach', 'it looks at your own games', () => panel('', many(5, line))],
    navIdeas: ['Ideas', 'Ideas', 'its players suggest and vote on what gets built next', () => panel('', many(6, line))],
    navLb: ['Leaderboard', 'The leaderboard', 'your group is ranked against each other', () => panel('', many(8, line))],
    navRecords: ['Hall of Fame', 'The Hall of Fame', 'its players hold the records', () => tiles(9, 3)],
  };
  const LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.01M7 17.5h.01"/></svg>';
  const Gate = window.Gate = { id: null, back: null };
  Gate.has = (id) => Object.hasOwn(PAGES, id);
  Gate.open = function (id, { join, back }) {
    const [title, what, why, body] = PAGES[id], box = $('#gate'), plural = /s$/.test(what);
    Gate.id = id; view = 'gate'; show('gate'); document.title = `${title} · Chess With Friends`; window.scrollTo(0, 0);
    document.querySelectorAll('.side .nav button').forEach((b) => b.classList.toggle('gon', b.id === id));
    box.innerHTML = `<h1 class="ptitle">${esc(title)}</h1><div class="gwrap"><div class="gsk" aria-hidden="true">${body()}</div>
      <section class="panel gcard" aria-labelledby="gateH"><div class="gic">${LOCK}</div><h2 id="gateH">${esc(what)} need${plural ? '' : 's'} a server</h2>
        <p>A server is your group’s own space here: a class, a club or just your friends. With one, ${esc(why)}.</p>
        <form id="gateForm" novalidate><label class="gsr" for="gateCode">Server code</label><input id="gateCode" maxlength="12" placeholder="Server code" autocomplete="off" autocapitalize="characters" spellcheck="false"><button class="primary" type="submit">Join</button></form>
        <div class="gor"><span>No code?</span></div>
        <div class="gtbtns"><button type="button" data-gate="join">Ask to be let in</button><button type="button" data-gate="server">Ask for your own server</button></div>
        <div class="gft"><button type="button" class="pzlink" data-gate="in">Log in</button><button type="button" class="pzlink" data-gate="back">Go back</button></div></section></div>`;
    $('#gateForm').onsubmit = (e) => { e.preventDefault(); const c = $('#gateCode').value.trim().toUpperCase(); join('up'); $('#srvIn').value = c; };
    box.onclick = (e) => { const b = e.target.closest('[data-gate]'); if (!b) return; const g = b.dataset.gate; if (g === 'back') return back(); join(g === 'in' ? 'in' : 'up'); if (g !== 'in') reqOpen(g); };
  };
  // ---------- the site's menu for someone with no account: sign up where the profile is; puzzles and lessons open, the rest need a server ----------
  function join(m) { if (window.Puzzles) { Puzzles.P = null; Puzzles.epoch = (Puzzles.epoch || 0) + 1; } Gate.close(); document.body.classList.remove('visitor'); view = 'welcome'; document.title = 'Chess With Friends'; history.replaceState(null, '', '/'); show('welcome'); showAuth(m); }
  const free = { puzzles() { return Gate.puzzle ? Gate.puzzle() : enterPuzzles({ reel: 0 }); }, learn() { return enterLearn(); } };   // Gate.puzzle: back to the open one (public/reelpuzzle.js)
  let last = 'puzzles';                                                          // where "Go back" goes
  const go = (k) => { Gate.close(); last = k; document.title = `${k === 'learn' ? 'Learn' : 'Puzzle'} · Chess With Friends`; free[k](); };
  Gate.shell = function () {
    document.body.classList.add('visitor'); last = view === 'puzzles' ? 'puzzles' : 'learn'; if ($('#vbox')) return;
    const b = document.createElement('div'); b.id = 'vbox'; b.innerHTML = '<button type="button" class="primary" data-vjoin="up">Sign up</button><button type="button" data-vjoin="in">Log in</button>'; $('.side .userbox').after(b);
    document.addEventListener('click', (e) => {                                  // before the menu's own handlers: they need an account
      if (!document.body.classList.contains('visitor')) return;
      const j = e.target.closest('[data-vjoin]'); if (j) { e.stopPropagation(); return join(j.dataset.vjoin); }
      if (e.target.closest('[data-vpz]')) return go('puzzles');
      const n = e.target.closest('.side .nav button'); if (!n) return;
      e.stopPropagation(); e.preventDefault(); if (n.id === 'navPuzzles') return go('puzzles'); if (n.id === 'navLearn') return go('learn');
      if (Gate.has(n.id)) { if (view === 'learn' || view === 'puzzles') last = view; Gate.open(n.id, { join, back: () => go(last) }); }
    }, true);
  };
  Gate.close = () => { Gate.id = null; document.querySelectorAll('.side .nav .gon').forEach((b) => b.classList.remove('gon')); };
})();
