// Placement: a new account plays GAMES (3) placement games before it gets a rating: one against a top rated player, one
// against a middle one and one against a low rated one. Pure rules; lib/app.js keeps the requests and applies results.
//  - Who is placing: an account with u.place not done, or (accounts from before placement) one with no rated game at all.
//  - Until done, the player's only rated games are placement games: any other rated game of theirs ends unrated.
//  - Opponents: the established players (rating settled, not banned, not placing) sorted by their main rating (the time
//    control they played most). Each slot (top / mid / low) offers up to CAND candidates, minus anyone already played. A
//    request goes to every candidate of every open slot at once; whoever accepts first plays, and that fills their slot.
//  - The helper's perk: their rating can't drop in a placement game (a loss leaves it as it was), and it counts on their
//    profile as a placement game given.
//  - The newcomer's rating doesn't move game by game. After the third game one Glicko-2 update over the three results, from
//    the starting rating, gives the rating; its deviation is capped at PLACED_RD so it is settled (not provisional) and later
//    games move it by normal amounts. That rating seeds every time control.
//  - Re-placement: a player reported for farming by enough players (lib/app.js, FARM_VOTES) plays the 3 placement games
//    again (u.place.again); the rating those give replaces their old one in every time control (games played are kept).
const R = require('./rating');
const GAMES = 3, CAND = 3, PLACED_RD = R.PROVISIONAL_RD, SLOTS = ['top', 'mid', 'low'];
const SLOT_NAME = { top: 'a top rated player', mid: 'a middle rated player', low: 'a lower rated player' };

const playedRated = (u) => Object.values(u.ratings || {}).some((r) => r && r.n > 0) || (!u.ratings && (u.w || 0) + (u.l || 0) + (u.d || 0) > 0);
const active = (u) => !!u && (u.place ? !u.place.done : !playedRated(u));
const gamesOf = (u) => (u.place && u.place.games) || [];
// the rating a player is known by: the time control with the most rated games (blitz on a tie)
function main(u) {
  let best = null;
  for (const c of R.CATS) { const rec = u.ratings && u.ratings[c]; if (rec && rec.n > 0 && (!best || rec.n > best.n || (rec.n === best.n && c === 'blitz'))) best = { cat: c, r: rec.r, rd: rec.rd, n: rec.n }; }
  return best;
}
// candidates per open slot. pool: [{ name, r }] established players (any order). Returns { top: [names], mid: [...], low: [...] }
function candidates(u, pool) {
  const played = new Set(gamesOf(u).map((g) => g.opp.toLowerCase())), filled = new Set(gamesOf(u).map((g) => g.slot));
  const list = pool.filter((p) => p.name.toLowerCase() !== u.name.toLowerCase() && !played.has(p.name.toLowerCase())).sort((a, b) => b.r - a.r || a.name.localeCompare(b.name));
  const out = {};
  if (!list.length) return out;
  const mid = (list.length - 1) / 2;
  const pick = { top: list.slice(0, CAND), low: list.slice(-CAND).reverse(), mid: list.slice().sort((a, b) => Math.abs(list.indexOf(a) - mid) - Math.abs(list.indexOf(b) - mid)).slice(0, CAND) };
  for (const s of SLOTS) if (!filled.has(s)) out[s] = pick[s].map((p) => p.name);
  return out;
}
// the slot an accepted candidate plays for (the first open slot that lists them)
const slotFor = (cands, name) => SLOTS.find((s) => (cands[s] || []).includes(name)) || null;
// a placement game finished. g: { id, opp, slot, r, rd, s (newcomer's score), cat }. Mutates u; returns { k, done, r } (r once done).
function record(u, g, now) {
  if (!u.place) u.place = { games: [], done: false };
  if (u.place.done || u.place.games.some((x) => x.id === g.id)) return { k: u.place.games.length, done: u.place.done, r: u.place.r, dup: true };
  u.place.games.push({ id: g.id, opp: g.opp, slot: g.slot, r: Math.round(g.r), rd: Math.round(g.rd), s: g.s, cat: g.cat, at: now });
  if (g.s === 1) u.w = (u.w || 0) + 1; else if (g.s === 0) u.l = (u.l || 0) + 1; else u.d = (u.d || 0) + 1;
  if (u.place.games.length < GAMES) return { k: u.place.games.length, done: false };
  const n = R.update({ ...R.START }, u.place.games.map((x) => ({ r: x.r, rd: x.rd, s: x.s })));
  const r = Math.max(100, n.r), rd = Math.min(PLACED_RD, n.rd), per = {};
  for (const x of u.place.games) per[x.cat] = (per[x.cat] || 0) + 1;
  u.ratings = { ...(u.ratings || {}) };
  for (const c of R.CATS) {
    const old = u.ratings[c] || {};
    u.ratings[c] = { r, rd, vol: n.vol, n: (old.n || 0) + (per[c] || 0), last: now, w: old.w || 0, l: old.l || 0, d: old.d || 0, peak: Math.round(r), hist: [...(old.hist || []), [now, Math.round(r), u.place.again ? 'placed again' : 'placement']].slice(-150) };
  }
  u.place.done = true; u.place.r = Math.round(r); u.place.at = now;
  u.elo = Math.round(r);
  return { k: GAMES, done: true, r: Math.round(r) };
}
const view = (u) => (active(u) ? { n: gamesOf(u).length, of: GAMES, games: gamesOf(u).map((g) => ({ opp: g.opp, slot: g.slot, s: g.s })), ...(u.place && u.place.again ? { again: { votes: u.place.again.votes.length, at: u.place.again.at } } : {}) } : null);
// start placement again (reported for farming); false when already placing
function again(u, votes, now) {
  if (active(u) && u.place) return false;
  u.place = { games: [], done: false, again: { at: now, votes }, prev: u.place && u.place.done ? { r: u.place.r, at: u.place.at } : null };
  return true;
}
module.exports = { again, GAMES, CAND, PLACED_RD, SLOTS, SLOT_NAME, playedRated, active, main, candidates, slotFor, record, view };
