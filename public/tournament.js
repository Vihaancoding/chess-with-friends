// Server-wide tournaments: sign-ups, then group stages and/or a knockout bracket.
//   gko  groups, then the top players of each group go into a knockout bracket (topped up or trimmed to a full
//        bracket with the best runners-up / third places, so again nobody gets a bye)
//   ko   a knockout, seeded by rating. A bracket needs 2, 4, 8, 16… players: with any other number, everyone first plays
//        a short qualifying group (about 3 players) and the best of them fill the bracket exactly. Nobody gets a bye.
//   rr   one round robin: everyone plays everyone, the table decides
// Every pairing ("fixture") is a head-to-head match (match.js) played in a normal room. Group fixtures can be
// drawn; knockout fixtures always produce a winner (a level best-of goes to Armageddon).
// Pure functions on a plain object, shared by the server (which stores it) and the page (window.Tour).
(function (root) {
  const KINDS = { gko: 'Groups + knockout', ko: 'Knockout', rr: 'Round robin' };
  const MIN = { gko: 4, ko: 2, rr: 3 }, MAX_PLAYERS = 64, MAX_RR = 12;
  const ROUND_NAMES = { 1: 'Final', 2: 'Semi-finals', 4: 'Quarter-finals', 8: 'Round of 16', 16: 'Round of 32', 32: 'Round of 64' };

  function clean(c) {
    c = c || {};
    const kind = KINDS[c.kind] ? c.kind : 'gko';
    const pick = (v, ok, d) => (ok.includes(+v) ? +v : d);
    return {
      kind,
      size: pick(c.size, [3, 4, 5, 6], 4),                     // players per group
      adv: pick(c.adv, [1, 2], 2),                             // who goes through from each group
      gn: pick(c.gn, [1, 3, 5], 1),                            // group fixture: best of n, draws allowed
      kn: pick(c.kn, [1, 3, 5], 1),                            // knockout fixture: best of n, always a winner
      max: Math.min(kind === 'rr' ? MAX_RR : MAX_PLAYERS, pick(c.max, [4, 8, 12, 16, 32, 64], 16)),
    };
  }
  const groupFmt = (t) => ({ fmt: 'bo', n: t.cfg.kind === 'ko' ? t.cfg.kn : t.cfg.gn, tie: true });   // a knockout's qualifying games use its match length
  const koFmt = (t) => ({ fmt: 'bo', n: t.cfg.kn });

  // poll: 2-5 time controls the signed-up players vote on; the winner becomes t.tc when the tournament starts
  function create({ id, name, by, tc, cfg, now, poll }) {
    return { id, name, by, tc: tc || null, cfg: clean(cfg), phase: 'signup', players: [], groups: null, ko: null, champion: null, created: now, started: null, ended: null,
      poll: poll && poll.length >= 2 ? { options: poll.slice(0, 5), votes: {}, chosen: null } : null };
  }
  function vote(t, name, i) {
    if (!t.poll || t.poll.chosen != null || t.phase !== 'signup') throw new Error('Voting is closed.');
    if (!t.players.some((x) => x.name === name)) throw new Error('Join the tournament to vote.');
    if (!(i >= 0 && i < t.poll.options.length)) throw new Error('Pick one of the options.');
    t.poll.votes[name] = i | 0;
    return t;
  }
  const pollCounts = (t) => t.poll.options.map((_, i) => Object.values(t.poll.votes).filter((v) => v === i).length);
  // most votes wins; a tie goes to the option listed first
  function resolvePoll(t) {
    if (!t.poll || t.poll.chosen != null) return t;
    const c = pollCounts(t), best = c.indexOf(Math.max(...c));
    t.poll.chosen = best; t.tc = t.poll.options[best];
    return t;
  }

  function join(t, p) {
    if (t.phase !== 'signup') throw new Error('Sign-ups are closed.');
    if (t.players.some((x) => x.name === p.name)) return t;
    if (t.players.length >= t.cfg.max) throw new Error('The tournament is full.');
    t.players.push({ name: p.name, elo: p.elo | 0 });
    return t;
  }
  function leave(t, name) {
    if (t.phase !== 'signup') throw new Error('The tournament has started.');
    t.players = t.players.filter((x) => x.name !== name);
    if (t.poll) delete t.poll.votes[name];
    return t;
  }

  // a player added after the start: into the smallest group (they play everyone in it), or, for a knockout that
  // has not played a game yet, the whole draw is made again
  function addLate(t, p, now) {
    if (t.phase === 'signup') return join(t, p);
    if (t.phase === 'done') throw new Error('The tournament is over.');
    if (t.players.some((x) => x.name === p.name)) throw new Error(p.name + ' is already in.');
    if (t.players.length >= t.cfg.max) throw new Error('The tournament is full.');
    if (t.phase === 'ko') {
      if (t.cfg.kind !== 'ko' || allFixtures(t).some((f) => f.room || (f.res && f.by !== 'bye'))) throw new Error('The knockout has started: a player can only be added during the group stage.');
      t.players.push({ name: p.name, elo: p.elo | 0 });
      t.phase = 'signup'; t.groups = null; t.ko = null;
      return start(t, t.started || now);
    }
    t.players.push({ name: p.name, elo: p.elo | 0 });
    const g = [...t.groups].sort((a, b) => a.players.length - b.players.length || a.fixtures.filter((f) => f.res).length - b.fixtures.filter((f) => f.res).length)[0];
    let n = g.fixtures.reduce((m, f) => Math.max(m, +f.id.replace(/^g[A-Z]+/, '') || 0), 0), r = g.fixtures.reduce((m, f) => Math.max(m, roundOf(t, f)), 0);
    for (const o of g.players) g.fixtures.push({ ...fx(`g${g.name}${++n}`, o, p.name, groupFmt(t)), r: ++r });
    g.players.push(p.name);
    return t;
  }

  const fx = (id, a, b, fmt) => ({ id, a, b, fmt, room: null, res: null, score: null, by: null });
  // everyone plays everyone once, in rounds (circle method), so nobody waits for one player's games to start theirs
  function roundRobin(names) {
    const p = names.length % 2 ? [...names, null] : [...names], n = p.length, out = [];
    for (let r = 0; r < n - 1; r++) {
      for (let i = 0; i < n / 2; i++) {
        const a = p[i], b = p[n - 1 - i];
        if (a && b) out.push(r % 2 ? [b, a, r + 1] : [a, b, r + 1]);   // [white-ish, other, round]
      }
      p.splice(1, 0, p.pop());
    }
    return out;
  }
  // bracket positions for seeds 1..n (n a power of two): 1 v n, and the top two seeds can only meet in the final
  function seedOrder(n) {
    let o = [1];
    while (o.length < n) { const m = o.length * 2 + 1; o = o.flatMap((s) => [s, m - s]); }
    return o;
  }

  function start(t, now) {
    const min = MIN[t.cfg.kind];
    if (t.phase !== 'signup') throw new Error('Already started.');
    if (t.players.length < min) throw new Error(`Needs at least ${min} players.`);
    resolvePoll(t);
    const seeds = [...t.players].sort((a, b) => b.elo - a.elo || a.name.localeCompare(b.name)).map((x) => x.name);
    t.started = now;
    if (t.cfg.kind === 'ko' && pow2(seeds.length) === seeds.length) { buildKo(t, seeds); return t; }   // a full bracket: straight in
    const ng = t.cfg.kind === 'rr' ? 1 : t.cfg.kind === 'ko' ? Math.max(1, Math.floor(seeds.length / 3)) : Math.max(2, Math.round(seeds.length / t.cfg.size));
    const groups = Array.from({ length: ng }, (_, i) => ({ name: String.fromCharCode(65 + i), players: [], fixtures: [] }));
    seeds.forEach((s, i) => { const r = Math.floor(i / ng), k = r % 2 ? ng - 1 - (i % ng) : i % ng; groups[k].players.push(s); });   // snake: groups of even strength
    for (const g of groups) g.fixtures = roundRobin(g.players).map(([a, b, r], i) => ({ ...fx(`g${g.name}${i + 1}`, a, b, groupFmt(t)), r }));
    t.groups = groups;
    t.phase = 'groups';
    return t;
  }

  const pow2 = (n) => { let p = 1; while (p * 2 <= n) p *= 2; return p; };   // the biggest full bracket that fits
  // how many go through to the knockout: a full bracket (P), the top `per` of every group, and the `extra` best of the
  // next place (best runners-up, best third places…)
  function qualifySpots(t) {
    const ng = t.groups.length;
    const q = Math.max(2, ng * t.cfg.adv), down = pow2(q), up = Math.min(down * 2, pow2(t.players.length));
    const P = t.cfg.kind === 'ko' ? pow2(t.players.length) : up - q < q - down || (up - q === q - down && down < 4) ? up : down;   // groups: the nearer full bracket (never just a final when a semi-final fits)
    const per = Math.min(t.cfg.kind === 'ko' ? Infinity : t.cfg.adv, Math.floor(P / ng));
    return { P, per, extra: P - per * ng };
  }

  // a group table: fixture points (win 1, draw ½), then game points, then head-to-head, then rating
  function standings(t, g) {
    const row = {};
    for (const n of g.players) row[n] = { name: n, pl: 0, w: 0, d: 0, l: 0, pts: 0, gp: 0 };
    for (const f of g.fixtures) {
      if (!f.res) continue;
      const A = row[f.a], B = row[f.b];
      A.pl++; B.pl++;
      if (f.res === 'draw') { A.d++; B.d++; A.pts += 0.5; B.pts += 0.5; }
      else { const [W, L] = f.res === 'a' ? [A, B] : [B, A]; W.w++; L.l++; W.pts += 1; }
      if (f.score) { A.gp += f.score[0]; B.gp += f.score[1]; }
    }
    const elo = Object.fromEntries(t.players.map((p) => [p.name, p.elo]));
    const h2h = (x, y) => { const f = g.fixtures.find((q) => q.res && ((q.a === x && q.b === y) || (q.a === y && q.b === x))); return !f || f.res === 'draw' ? 0 : (f.res === 'a') === (f.a === x) ? -1 : 1; };
    const all = Object.values(row), level = (x, y) => x.pts === y.pts && x.gp === y.gp;
    const pair = (x, y) => all.filter((z) => level(z, x)).length === 2;   // head-to-head only settles a two-way tie (a 3-way one can be a cycle)
    return all.sort((x, y) => y.pts - x.pts || y.gp - x.gp || (pair(x, y) ? h2h(x.name, y.name) : 0) || (elo[y.name] || 0) - (elo[x.name] || 0) || x.name.localeCompare(y.name));
  }

  function buildKo(t, seeds, groupOf = {}) {
    let size = 2; while (size < seeds.length) size *= 2;
    const order = seedOrder(size), slot = order.map((s) => seeds[s - 1] || null);
    // keep players from the same group apart in the first round: swap the lower seed with another pair's lower seed
    const g = (x) => (x ? groupOf[x] || null : null), clash = (i) => !!g(slot[i]) && g(slot[i]) === g(slot[i + 1]);
    for (let i = 0; i < slot.length; i += 2) {
      if (!clash(i)) continue;
      for (let j = 0; j < slot.length; j += 2) {
        if (j === i || !slot[j + 1]) continue;
        [slot[i + 1], slot[j + 1]] = [slot[j + 1], slot[i + 1]];
        if (!clash(i) && !clash(j)) break;
        [slot[i + 1], slot[j + 1]] = [slot[j + 1], slot[i + 1]];
      }
    }
    const rounds = [];
    for (let n = size / 2, r = 0; n >= 1; n /= 2, r++) rounds.push(Array.from({ length: n }, (_, i) => fx(`k${r + 1}-${i + 1}`, r ? null : slot[2 * i], r ? null : slot[2 * i + 1], koFmt(t))));
    for (const f of rounds[0]) if (!f.a || !f.b) { f.res = f.a ? 'a' : 'b'; f.by = 'bye'; }
    t.ko = { rounds, seeds };
    t.phase = 'ko';
    advance(t);
  }

  const winnerOf = (f) => (f.res === 'a' ? f.a : f.res === 'b' ? f.b : null);
  // move winners into the next round; crown the champion after the final
  function advance(t) {
    const R = t.ko.rounds;
    for (let r = 0; r + 1 < R.length; r++) {
      R[r].forEach((f, i) => {
        const w = winnerOf(f), nx = R[r + 1][i >> 1];
        if (w && !nx[i % 2 ? 'b' : 'a']) nx[i % 2 ? 'b' : 'a'] = w;
      });
    }
    const fin = R[R.length - 1][0];
    if (winnerOf(fin)) { t.champion = winnerOf(fin); t.phase = 'done'; }
  }

  // the organizer changes the match length: it applies to every game that hasn't started (no room yet)
  function setLength(t, gn, kn) {
    if (t.phase === 'done') throw new Error('The tournament is over.');
    const c = clean({ ...t.cfg, gn, kn });
    t.cfg.gn = c.gn; t.cfg.kn = c.kn;
    let n = 0;
    for (const f of allFixtures(t)) {
      if (f.room || f.res) continue;
      f.fmt = f.id[0] === 'g' ? groupFmt(t) : koFmt(t); n++;
    }
    return n;
  }
  const lengthText = (n, ko) => (n === 1 ? (ko ? '1 game (Armageddon if drawn)' : '1 game') : `best of ${n}`);
  const allFixtures = (t) => [...(t.groups || []).flatMap((g) => g.fixtures), ...(t.ko ? t.ko.rounds.flat() : [])];
  const find = (t, id) => allFixtures(t).find((f) => f.id === id) || null;
  const ready = (f) => !!(f && f.a && f.b && !f.res);
  const stageOf = (t, f) => {
    if (f.id[0] === 'g') return t.cfg.kind === 'rr' ? 'Round robin' : t.cfg.kind === 'ko' ? `Qualifying group ${f.id[1]}` : `Group ${f.id[1]}`;
    const r = +f.id.slice(1).split('-')[0], n = t.ko.rounds[r - 1].length;
    if (r === 1 && t.ko.rounds[0].some((x) => x.by === 'bye')) return 'Play-in';   // only some players play it; the rest have a bye
    return ROUND_NAMES[n] || `Round ${r}`;
  };

  // a fixture's result: res 'a' | 'b' | 'draw', score [a's game points, b's], by 'played' | 'awarded' | 'inactive' (the loser is inactive)
  function record(t, id, res, score, by, now) {
    const f = find(t, id);
    if (!f) throw new Error('No such match.');
    if (f.res) return false;
    if (!ready(f)) throw new Error('That match is not ready yet.');
    if (f.id[0] === 'k' && res === 'draw') throw new Error('A knockout match needs a winner.');
    f.res = res; f.by = by || 'played';
    f.score = score || (res === 'draw' ? [0.5, 0.5] : res === 'a' ? [1, 0] : [0, 1]);   // an awarded result counts like one game
    if (t.phase === 'groups' && t.groups.every((g) => g.fixtures.every((x) => x.res))) {
      if (t.cfg.kind === 'rr') { t.champion = standings(t, t.groups[0])[0].name; t.phase = 'done'; }
      else {
        // a full bracket: the top `per` of each group (group winners first, best first), then the best of the next place
        const tables = t.groups.map((g) => standings(t, g)), groupOf = {}, q = [], { per, extra } = qualifySpots(t);
        t.groups.forEach((g) => g.players.forEach((n) => { groupOf[n] = g.name; }));
        const elo = (x) => (t.players.find((p) => p.name === x.name) || {}).elo || 0;
        const ppg = (x) => (x.pl ? x.pts / x.pl : 0), gpg = (x) => (x.pl ? x.gp / x.pl : 0);   // groups can differ in size
        const best = (list) => list.filter(Boolean).sort((x, y) => ppg(y) - ppg(x) || gpg(y) - gpg(x) || elo(y) - elo(x)).map((x) => x.name);
        for (let k = 0; k < per; k++) q.push(...best(tables.map((tb) => tb[k])));
        if (extra) q.push(...best(tables.map((tb) => tb[per])).slice(0, extra));
        buildKo(t, q, groupOf);
      }
    } else if (t.phase === 'ko') advance(t);
    if (t.phase === 'done') t.ended = now;
    return true;
  }

  // take a decided match back to "not played": its room is forgotten, the winner leaves the next round, and a finished
  // tournament (or a drawn knockout bracket) is open again. Refused when something later already depends on it.
  function reopen(t, id) {
    const f = find(t, id);
    if (!f) throw new Error('No such match.');
    if (!f.res) throw new Error('That match has no result yet.');
    if (f.by === 'bye') throw new Error('A bye cannot be reversed.');
    if (f.id[0] === 'g') {
      if (t.ko) {
        if (t.ko.rounds.flat().some((x) => x.room || (x.res && x.by !== 'bye'))) throw new Error('The knockout has started. Reverse its results first.');
        t.ko = null; t.phase = 'groups';
      }
    } else {
      const [r, n] = f.id.slice(1).split('-').map(Number), nx = t.ko.rounds[r] && t.ko.rounds[r][(n - 1) >> 1];
      if (nx) {
        if (nx.room || nx.res) throw new Error('The next round match has been played. Reverse that one first.');
        nx[(n - 1) % 2 ? 'b' : 'a'] = null;
      }
    }
    if (t.phase === 'done') t.phase = t.ko ? 'ko' : 'groups';
    t.champion = null; t.ended = null;
    f.res = null; f.score = null; f.by = null; f.room = null;
    return f;
  }

  // fixtures a player can play now
  // a group fixture's round (older tournaments didn't store it: each round has floor(players / 2) games, in order)
  const roundOf = (t, f) => {
    if (f.r) return f.r;
    const g = (t.groups || []).find((x) => x.fixtures.includes(f)) || (t.groups || []).find((x) => x.fixtures.some((y) => y.id === f.id));
    return g ? Math.floor(g.fixtures.findIndex((y) => y.id === f.id) / Math.max(1, Math.floor(g.players.length / 2))) + 1 : 0;
  };
  // fixtures a player can play now, the one they should play next first
  const myFixtures = (t, name) => allFixtures(t).filter((f) => ready(f) && (f.a === name || f.b === name)).sort((x, y) => (x.room ? 0 : 1) - (y.room ? 0 : 1) || roundOf(t, x) - roundOf(t, y));

  const api = { pow2, qualifySpots, setLength, lengthText, roundOf, vote, pollCounts, resolvePoll, KINDS, MIN, MAX_PLAYERS, ROUND_NAMES, clean, create, join, addLate, leave, start, reopen, standings, record, allFixtures, find, ready, stageOf, myFixtures, winnerOf, groupFmt, koFmt, seedOrder, roundRobin };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Tour = api;
})(typeof self !== 'undefined' ? self : this);
