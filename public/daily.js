// The daily puzzle's streak card: on the home page (#dailycard) and at the top of the puzzle page (#pzDaily), and the message after solving.
// The rules are in lib/dailypuz.js. Uses the page's globals: $, api, esc, setHTML, enterPuzzles, view.
(function () {
  const D = (window.DailyPz = { load, paint, won, start, data: null, at: 0, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
  const days = (n) => `${n} day${n === 1 ? '' : 's'}`, today = () => new Date().toDateString();
  // asks the server when the day changed or after five minutes; force: right after solving
  async function load(force) {
    if (!force && D.data && D.on === today() && Date.now() - D.at < 300e3) return paint();
    const r = await api('puzzle_daily', { tz: D.tz });
    if (r.ok) { D.data = r; D.at = Date.now(); D.on = today(); }
    paint();
  }
  function text(r) {
    if (r.done) return r.next ? `Done for today. ${r.next - r.cur} more day${r.next - r.cur === 1 ? '' : 's'} to reach ${r.next}.` : 'Done for today. See you tomorrow.';
    if (r.cur && r.missed) return `A streak saver is holding your streak. Solve today's puzzle to make it ${r.cur + 1}.`;
    if (r.cur) return `Solve today's puzzle to make it ${r.cur + 1}.`;
    return r.lost ? `Your ${r.lost} day streak ended. Start a new one today.` : 'One puzzle a day, the same for everyone. Start your streak today.';
  }
  const LET = ['S', 'M', 'T', 'W', 'T', 'F', 'S'], SAY = { done: 'done', saved: 'covered by a streak saver', today: 'today, not done yet', none: 'not done' };
  function card(r) {
    return `<div class="dly${r.done ? ' done' : ''}">
      <div class="dlypals">${Pals.svg(r.done ? 'happy' : r.cur ? (r.missed ? 'saved' : 'danger') : r.lost ? 'oops' : 'hello', 84)}</div>
      <div class="dlymid"><div class="dlyttl">${r.cur ? `${r.cur} day streak` : 'Daily puzzle'}</div><div class="dlytxt">${esc(text(r))}</div>
        <div class="dlyweek">${r.week.map((x) => { const d = LET[new Date(x.d + 'T00:00:00Z').getUTCDay()]; return `<span class="${x.s}" role="img" title="${esc(x.d)}: ${SAY[x.s]}" aria-label="${esc(x.d)}: ${SAY[x.s]}">${x.s === 'done' ? '✓' : x.s === 'saved' ? '❄' : d}</span>`; }).join('')}
          <em title="A streak saver covers one missed day by itself. You earn one every ${r.earn} days in a row, and can hold ${r.maxSaves}.">❄ ${r.saves} streak saver${r.saves === 1 ? '' : 's'}</em></div></div>
      <button type="button" class="${r.done ? '' : 'primary'}" data-dly="${r.done ? 'more' : 'go'}">${r.done ? 'More puzzles' : 'Solve today\'s puzzle'}</button></div>
      <div class="dlyall">${r.today ? `<span><b>${r.today}</b> player${r.today === 1 ? '' : 's'} solved it today</span>` : '<span>Nobody has solved it yet today</span>'}${r.top.length ? `<span class="dlytop">${r.top.map((x) => `<span class="plink" data-name="${esc(x.name)}" title="${x.done ? 'Done today' : 'Not done today yet'}">${esc(x.name)} <b>🔥${x.cur}</b></span>`).join('')}</span>` : ''}</div>`;
  }
  function paint() {
    const r = D.data, on = !!r && !r.off, nav = $('#navPuzzles');
    const home = $('#dailycard'); if (home) { home.classList.toggle('hidden', !on); if (on) setHTML(home, card(r)); }
    const pz = $('#pzDaily'); if (pz) { pz.classList.toggle('hidden', !on); if (on) setHTML(pz, card(r)); }
    if (nav) { nav.classList.toggle('dlydue', on && !r.done); nav.title = on && !r.done ? 'Today\'s puzzle is waiting' : ''; }
  }
  // after today's puzzle: what happened to the streak
  function won(w) {
    const more = [w.used ? `${w.used === 1 ? 'A streak saver' : `${w.used} streak savers`} covered the ${w.used === 1 ? 'day' : 'days'} you missed.` : '', w.earned ? 'You earned a streak saver.' : '', w.record ? 'That is your longest streak yet.' : ''].filter(Boolean).join(' ');
    return `<div class="dlywon${w.mile ? ' mile' : ''}" role="status"><span>${Pals.svg('happy', w.mile ? 84 : 60)}</span><div><b>${w.mile ? `${w.mile} days in a row!` : w.cur === 1 ? 'Day 1. Your streak has started.' : `${w.cur} day streak`}</b><div>${esc(more || 'Come back tomorrow for the next one.')}</div></div></div>`;
  }
  function start() { return enterPuzzles({ daily: true }); }
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-dly]'); if (!b) return; if (b.dataset.dly === 'go') return start(); if (view !== 'puzzles') return enterPuzzles(); const s = $('#pzStart'); if (s) s.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
})();
