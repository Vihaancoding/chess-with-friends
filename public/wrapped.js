// YEAR WRAPPED: a playful tap-through recap of 2026, shown once, the first time the site opens in 2027.
// The flag is set as soon as it is due, so closing it early or reloading never brings it back.
(function () {
  const KEY = 'chess:wrapped:2026', YEAR = 2027;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const plural = (n, w) => n + ' ' + (n === 1 ? w : w + 's');

  function slides(d) {
    if (!d.signedIn || !d.games) {
      return [
        ['🎉', 'Happy 2027!', 'Your 2026 recap needs a game or two. Play this year and your Wrapped will be waiting.'],
        ['♟️', 'See you on the board', 'Tap to close and go play.'],
      ];
    }
    const pct = Math.round((100 * d.wins) / d.games);
    const s = [
      ['🎉', 'Hi ' + d.name + '!', 'Let\u2019s see how your 2026 went on the board. Tap to go on.'],
      ['♟️', 'You played', null, d.games, 'games', 'Every one of them counted.'],
      ['🏆', 'Your record', d.wins + ' wins · ' + d.losses + ' losses · ' + d.draws + ' draws', null, null, pct + '% of your games were wins.'],
      ['🔥', 'Longest hot streak', null, d.bestStreak, 'wins in a row', d.bestStreak >= 5 ? 'Nobody wanted to face you then.' : 'Keep building it in 2027.'],
    ];
    if (d.how && d.wins) {
      s.push(['🎯', 'How you won', d.how.checkmate + ' by checkmate · ' + d.how.timeout + ' on time · ' + d.how.resign + ' by resignation',
        null, null, d.how.timeout > d.how.checkmate ? 'Your opponents\u2019 clocks did half the work.' : 'Mostly you, the board, and no shortcuts.']);
    }
    if (d.worstSlump >= 3) s.push(['🧊', 'Worst slump', null, d.worstSlump, 'losses in a row', 'And you still came back. That\u2019s the real stat.']);
    if (d.bigWin) s.push(['🦁', 'Biggest scalp', 'You beat ' + d.bigWin.opp + (d.bigWin.rating ? ' (rated ' + d.bigWin.rating + ')' : '') + '.', null, null, 'Big name, big win.']);
    if (d.rival) {
      const r = d.rival, note = r.w > r.l ? 'You own them. Sorry, ' + r.name + '.' : r.l > r.w ? r.name + ' owns you. Rematch in 2027?' : 'Dead even. Spooky.';
      s.push(['😈', 'Your nemesis', r.name, null, null, 'You played them ' + plural(r.n, 'time') + ': ' + r.w + 'W ' + r.l + 'L ' + r.d + 'D. ' + note]);
    }
    if (d.opening) s.push(['📖', 'Favourite opening', d.opening.name, null, null, 'Played ' + plural(d.opening.n, 'time') + '. Your comfort zone.']);
    if (d.cursed) s.push(['💀', 'Most cursed opening', d.cursed.name, null, null, 'You lost ' + d.cursed.losses + ' of the ' + d.cursed.of + ' games you started with it. Maybe retire it?']);
    if (d.marathonDay) s.push(['🏃', 'Marathon day', d.marathonDay.date, d.marathonDay.n, 'games in one day', 'Your eyes deserve a medal.']);
    if (d.repeats) s.push(['🔁', 'Draws by repetition', null, d.repeats, 'times the position repeated itself', 'Groundhog Day, but with rooks.']);
    if (d.weekday) s.push(['🗓️', 'Your chess day', d.weekday.name, null, null, plural(d.weekday.n, 'game') + ' on ' + d.weekday.name + 's. Scheduled, or just a vibe?']);
    if (d.month) s.push(['📅', 'Busiest month', d.month.name, null, null, plural(d.month.n, 'game') + ' that month.']);
    if (d.moves >= 100) {
      const km = ((d.moves * 0.75) / 1000).toFixed(1);
      s.push(['👟', 'Your legs were idle', km + ' km', null, null, 'If every half-move were a step, that\u2019s how far you\u2019d walk. Your legs have opinions.']);
    }
    if (d.fastest) s.push(['⚡', 'Speediest win', 'vs ' + d.fastest.opp, d.fastest.moves, 'half-moves', 'Blink and it was over.']);
    if (d.longest && d.longest.moves >= 20) s.push(['🐢', 'Longest battle', 'vs ' + d.longest.opp, d.longest.moves, 'half-moves', 'Grit in its purest form.']);
    s.push(['👑', 'Your 2026 title', d.title, null, null, 'Thanks for playing. See you in 2027!']);
    return s;
  }

  function show(list) {
    const wrap = el('div', 'wr-wrap'), box = el('div', 'wr-box'), bar = el('div', 'wr-bar');
    const stage = el('div', 'wr-stage'), hint = el('div', 'wr-hint', 'Tap or press → to continue');
    const close = el('button', 'wr-x', '×'); close.setAttribute('aria-label', 'Close Wrapped');
    let i = -1, timer = null;
    list.forEach(() => bar.appendChild(el('i')));
    box.append(bar, stage, hint, close); wrap.appendChild(box); document.body.appendChild(wrap);
    const done = () => { clearInterval(timer); removeEventListener('keydown', key); wrap.remove(); };
    const next = () => { if (i >= list.length - 1) return done(); go(i + 1); };
    const key = (e) => { if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') next(); else if (e.key === 'Escape') done(); };
    close.addEventListener('click', (e) => { e.stopPropagation(); done(); });
    box.addEventListener('click', next);
    addEventListener('keydown', key);

    function go(n) {
      i = n;
      [...bar.children].forEach((b, k) => b.classList.toggle('on', k <= n));
      const [icon, title, sub, num, unit, note] = list[n];
      const card = el('div', 'wr-card');
      card.append(el('div', 'wr-icon', icon), el('h2', '', title));
      if (sub) card.appendChild(el('p', 'wr-sub', sub));
      if (num != null) { const big = el('div', 'wr-num', '0'); card.appendChild(big); countUp(big, num); if (unit) card.appendChild(el('div', 'wr-unit', unit)); }
      if (note) card.appendChild(el('p', 'wr-note', note));
      if (n === list.length - 1) card.appendChild(el('button', 'wr-end', 'Close'));
      stage.replaceChildren(card);
      confetti(card, n === list.length - 1 ? 60 : 14);
    }
    function countUp(node, to) {
      const t0 = performance.now(), dur = Math.min(1200, 300 + to * 40);
      const f = (t) => { const p = Math.min(1, (t - t0) / dur); node.textContent = Math.round(to * p); if (p < 1 && node.isConnected) requestAnimationFrame(f); };
      requestAnimationFrame(f);
    }
    function confetti(host, n) {
      const cols = ['#e8b64c', '#5fb36b', '#e0645e', '#6b8fe0', '#c97be0'];
      for (let k = 0; k < n; k++) {
        const p = el('span', 'wr-bit');
        p.style.left = Math.random() * 100 + '%'; p.style.background = cols[k % cols.length];
        p.style.animationDelay = Math.random() * 0.4 + 's'; p.style.animationDuration = 1.6 + Math.random() * 1.2 + 's';
        host.appendChild(p); setTimeout(() => p.remove(), 3200);
      }
    }
    go(0);
  }

  function css() {
    const s = el('style');
    s.textContent = `.wr-wrap{position:fixed;inset:0;z-index:9000;background:radial-gradient(circle at 30% 20%,#2d5a8a,#14243b 70%);display:grid;place-items:center;font-family:inherit;color:#fff}
.wr-box{position:relative;width:min(92vw,520px);height:min(80vh,560px);cursor:pointer;display:flex;flex-direction:column;padding:18px;box-sizing:border-box;overflow:hidden;border-radius:18px}
.wr-bar{display:flex;gap:4px;margin-bottom:12px}.wr-bar i{flex:1;height:4px;border-radius:2px;background:rgba(255,255,255,.25)}.wr-bar i.on{background:#e8b64c}
.wr-stage{flex:1;display:grid;place-items:center}.wr-card{position:relative;text-align:center;animation:wr-in .5s cubic-bezier(.2,1.4,.4,1)}
.wr-icon{font-size:72px;animation:wr-bob 1.6s ease-in-out infinite}.wr-card h2{font-size:clamp(24px,5vw,34px);margin:8px 0;line-height:1.15}
.wr-sub{font-size:18px;opacity:.9;margin:6px 0}.wr-num{font-size:clamp(64px,16vw,110px);font-weight:800;color:#e8b64c;line-height:1}
.wr-unit{font-size:20px;margin-top:4px}.wr-note{margin-top:14px;font-style:italic;opacity:.85}
.wr-hint{text-align:center;font-size:13px;opacity:.6}.wr-x{position:absolute;top:10px;right:12px;background:none;border:0;color:#fff;font-size:28px;cursor:pointer;opacity:.7;z-index:2}
.wr-end{margin-top:18px;padding:10px 26px;border:0;border-radius:999px;background:#e8b64c;color:#14243b;font-weight:700;font-size:16px;cursor:pointer}
.wr-bit{position:absolute;top:-10px;width:8px;height:12px;border-radius:2px;pointer-events:none;animation:wr-fall linear forwards}
@keyframes wr-in{from{opacity:0;transform:scale(.7) rotate(-4deg)}to{opacity:1;transform:none}}
@keyframes wr-bob{50%{transform:translateY(-8px) rotate(6deg)}}
@keyframes wr-fall{to{transform:translateY(420px) rotate(540deg);opacity:0}}`;
    document.head.appendChild(s);
  }

  async function maybe() {
    if (new Date().getFullYear() !== YEAR) return;
    let seen = true;
    try { seen = !!localStorage.getItem(KEY); localStorage.setItem(KEY, '1'); } catch { return; }
    if (seen) return;
    let d = { signedIn: false };
    try { if (typeof user !== 'undefined' && user) { const r = await api('wrapped', {}); if (r && r.ok) d = r; } } catch {}
    css(); show(slides(d));
  }
  window.Wrapped = { maybe, slides, show, css };
  addEventListener('load', () => setTimeout(maybe, 1200));
})();
