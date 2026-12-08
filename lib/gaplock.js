// Rating-gap lock: stops players from farming rating off much weaker opponents.
//   - A rated game against someone rated more than DOWN (50) below you counts toward a streak.
//   - STREAK (5) such games in a row locks you: you can't start games against anyone rated more than 50 below you.
//   - The lock lifts after UNLOCK (3) rated games against opponents rated no more than NEAR (100) below you
//     (any opponent you are still allowed to play counts, since the lock already keeps you within 50).
// Ratings are each player's rating in the game's time control just before the game. Tournament games never add to the
// streak (you don't choose those opponents) but do count toward lifting a lock. ELO_GAP_LOCK=off turns the rule off.
const DOWN = 50, STREAK = 5, UNLOCK = 3, NEAR = 100;
const on = () => process.env.ELO_GAP_LOCK !== 'off';

// after a rated game: update one player's record (mutates u.gap). Returns 'locked' | 'unlocked' | null.
function record(u, mine, opp, opts = {}) {
  const g = u.gap || (u.gap = { streak: 0, locked: false, need: 0 });
  if (g.locked) {
    if (opp >= mine - NEAR) g.need = Math.max(0, g.need - 1);
    if (g.need === 0) { g.locked = false; g.streak = 0; g.at = Date.now(); return 'unlocked'; }
    return null;
  }
  if (opts.tour) return null;
  if (opp < mine - DOWN) g.streak++; else g.streak = 0;
  if (g.streak >= STREAK) { g.locked = true; g.need = UNLOCK; g.streak = 0; g.at = Date.now(); return 'locked'; }
  return null;
}
// may this player start a game against this opponent? null if yes, otherwise the reason to show
function blocked(u, mine, opp) {
  const g = u && u.gap;
  if (!on() || !g || !g.locked || opp >= mine - DOWN) return null;
  return `${u.name} played ${STREAK} games in a row against players rated more than ${DOWN} below them, so they can only play opponents within ${DOWN} of their rating for now. ` +
    `${g.need} more game${g.need === 1 ? '' : 's'} against someone rated at most ${NEAR} below them lifts this.`;
}
// what the player sees about themselves
const view = (u) => {
  const g = (u && u.gap) || {};
  return on() ? { locked: !!g.locked, need: g.locked ? g.need : 0, streak: g.locked ? 0 : g.streak || 0, of: STREAK, down: DOWN, near: NEAR } : { locked: false, need: 0, streak: 0, of: STREAK, down: DOWN, near: NEAR };
};
module.exports = { record, blocked, view, on, DOWN, STREAK, UNLOCK, NEAR };
