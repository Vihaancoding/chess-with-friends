// Puzzle races: 2 to 8 players get the same puzzles in the same order, each a little harder, and most solved when the time is up wins.
// A wrong move loses that puzzle and brings the next one. Not rated: nobody's puzzle rating changes. The solutions stay on the server.
//   "prace:<code>" { v, code, host, level, mins, open, ids, at, startAt, players: [P], settled, next }   P: { name, c, n, step, ok, bad, seen, left, miss }
//   "prace:list" { v, list: [code] }   the newest races, for the list of open ones
// On a long-running server both live in its memory only (LOCAL in lib/store.js), so a race costs the database nothing while it is on; a restart
// ends the races in progress. What stays is one write per player at the end: "pz:<name>".race { n, w, best, miss }.
const crypto = require('crypto');
const LEVELS = { easy: ['Easy', 600], medium: ['Medium', 1000], hard: ['Hard', 1500] }, MINS = [1, 3, 5];
const MAX = 8, PUZZLES = 100, STEP = 18, COUNT_MS = 4000, GRACE = 400, AWAY_MS = 90e3, WAIT_MS = 30 * 60e3, TTL = 3600, CODE_RE = /^[A-Z2-9]{5}$/;
const lc = (s) => String(s || '').toLowerCase();
const newCode = () => Array.from(crypto.randomBytes(5), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b & 31]).join('');
// c: which colour their tile is (TILES in public/pals.js), the first one nobody in this race has
const player = (name, now, others = []) => ({ name, c: [...Array(MAX).keys()].find((c) => !others.some((p) => p.c === c)) || 0, n: 0, step: 1, ok: 0, bad: 0, seen: now, left: false, miss: [] });

// ---------- the rules (pure) ----------
const find = (R, name) => R.players.find((p) => lc(p.name) === lc(name)) || null;
const endsAt = (R) => R.startAt + R.mins * 60e3;
const done = (R, p) => p.left || p.n >= R.ids.length;
function stage(R, now) {
  if (!R.startAt) return 'wait';
  if (now < R.startAt) return 'count';
  return now >= endsAt(R) + GRACE || R.players.every((p) => done(R, p)) ? 'over' : 'run';
}
// best first; the same number solved: fewer mistakes is better; the same again: they share the place
function standings(R) {
  const l = R.players.slice().sort((a, b) => b.ok - a.ok || a.bad - b.bad); let place = 0;
  return l.map((p, i) => { if (!i || p.ok !== l[i - 1].ok || p.bad !== l[i - 1].bad) place = i + 1; return { name: p.name, c: p.c, ok: p.ok, bad: p.bad, left: p.left, place }; });
}
// before the start: whoever closed the page is dropped after a while, and the next in line becomes the host
function prune(R, now) {
  if (R.startAt) return;
  R.players = R.players.filter((p) => now - p.seen < AWAY_MS);
  if (R.players.length && !find(R, R.host)) R.host = R.players[0].name;
}
// one move. row: the puzzle they are on; c: the answer of PZ.checkMove for it
function play(p, c, id) {
  if (c.ok && !c.done) { p.step = c.next; return { correct: true, reply: c.reply }; }
  if (c.ok) p.ok++; else { p.bad++; p.miss.push(id); }
  p.n++; p.step = 1;
  return { correct: c.ok, done: true };
}

module.exports = ({ store, fail, auth, authFast, PZ, pzNeed, pzEdit, pzKey, RT, getUser, srvOf, isBanned, featOff, online }) => {
  const key = (code) => 'prace:' + code, topic = (code) => 'room:race:' + code, invited = new Map();
  const codeOf = (b) => { const c = String((b && b.code) || '').trim().toUpperCase(); if (!CODE_RE.test(c)) fail(404, 'That race is over, or the link is wrong.'); return c; };
  const push = (code, x) => RT.publish(topic(code), 'race', { code, ...x }).catch(() => {});
  async function edit(code, fn) {
    for (let i = 0; i < 12; i++) {
      const R = await store.get(key(code)); if (!R) fail(404, 'That race is over, or the link is wrong.');
      const v = R.v, out = fn(R); if (out && out.same) return { R, out };
      R.v = v + 1; if (await store.cas(key(code), R, v, TTL)) return { R, out };
    }
    fail(503, 'Busy, try again.');
  }
  async function listEdit(fn) {
    for (let i = 0; i < 6; i++) {
      const L = await store.get('prace:list'), next = { v: ((L && L.v) || 0) + 1, list: fn((L && L.list) || []).slice(0, 40) };
      if (L ? await store.cas('prace:list', next, L.v, TTL) : await store.create('prace:list', next, TTL)) return;
    }
  }
  async function player0(req) {
    const u = await auth(req); if (u.guest) fail(403, 'Make an account to race.');
    if ((await featOff()).includes('race')) fail(403, 'Puzzle races are switched off.');
    await pzNeed(); return u;
  }
  // the puzzle a player is on, with the moves already played in it (after a reload); never its id: that would lead to the answer
  function puzzleOf(R, p) {
    const r = p.n < R.ids.length && PZ.load().byId.get(R.ids[p.n]); if (!r) return null;
    const { id, ...x } = PZ.present(r); return { ...x, n: p.n, step: p.step, line: r.mv.slice(1, p.step) };
  }
  function view(R, u, now = Date.now()) {
    const st = stage(R, now), me = find(R, u.name), out = { code: R.code, st, host: R.host, level: R.level, label: LEVELS[R.level][0], mins: R.mins, open: R.open, max: MAX, me: me ? me.name : null, players: st === 'wait' ? R.players.map((p) => ({ name: p.name, c: p.c })) : standings(R), next: R.next || null };
    if (st === 'count') out.startsIn = R.startAt - now;
    if (st === 'count' || st === 'run') out.left = Math.max(0, endsAt(R) - Math.max(now, R.startAt));
    if (st === 'run' && me && !done(R, me)) out.puzzle = puzzleOf(R, me);
    if (st === 'over' && me) out.miss = me.miss.slice(0, 12).map((id) => { const r = PZ.load().byId.get(id); return { id, rating: r.rating, theme: PZ.labelOf(r.themes.find((t) => PZ.THEME_BY_ID.has(t) && !/^(mate|short|long|veryLong|oneMove|advantage|crushing|equality|opening|middlegame|endgame)$/.test(t)) || r.themes[0]) }; });
    return out;
  }
  // the waiting room also lists who is online and could be asked
  async function room(R, u) { const v = view(R, u); if (v.st === 'wait') v.online = (await online()).filter((n) => !find(R, n)).slice(0, 16); return v; }
  // the first look after the end writes it down, once
  async function settle(R, now = Date.now()) {
    if (R.settled || stage(R, now) !== 'over') return R;
    const { R: S, out } = await edit(R.code, (x) => (x.settled ? { same: true } : (x.settled = true, { first: true })));
    if (!out.first) return S;
    const win = S.players.length > 1 ? standings(S).filter((p) => p.place === 1 && p.ok) : [];
    for (const p of S.players) await pzEdit({ name: p.name }, (doc) => { const o = doc.race || { n: 0, w: 0, best: 0 }; doc.race = { n: o.n + 1, w: o.w + (win.some((w) => w.name === p.name) ? 1 : 0), best: Math.max(o.best, p.ok), miss: p.miss.slice(0, 12) }; }).catch((e) => console.error('race result not saved:', e && e.message));
    await push(S.code, { again: 1 }); return S;
  }
  async function make(u, o) {
    const level = LEVELS[o.level] ? o.level : 'medium', mins = MINS.includes(+o.mins) ? +o.mins : 3, now = Date.now();
    const seen = new Set(((await store.get(pzKey(u))) || { seen: [] }).seen || []), { filter } = PZ.normalizeFilter({ maxLen: 3 }), ids = [];
    for (let i = 0; i < PUZZLES; i++) { const r = PZ.pick(filter, { exclude: seen, target: LEVELS[level][1] + i * STEP }); if (!r) break; ids.push(r.id); seen.add(r.id); }
    for (let i = 0; i < 5; i++) {
      const code = newCode(), R = { v: 1, code, host: u.name, level, mins, open: !!o.open, ids, at: now, startAt: 0, players: [player(u.name, now)], settled: false, next: null };
      if (!(await store.create(key(code), R, TTL))) continue;
      if (R.open) await listEdit((l) => [code, ...l]);
      return R;
    }
    fail(503, 'Busy, try again.');
  }
  const last = new Map(), slow = (k, ms, msg) => { const t = Date.now(); if (t - (last.get(k) || 0) < ms) fail(429, msg); last.set(k, t); if (last.size > 2000) last.delete(last.keys().next().value); };

  const routes = {
    // the race tab: open races to join, and how my races went
    async race_list(req) {
      const u = await authFast(req); if ((await featOff()).includes('race')) return { off: true };
      const L = await store.get('prace:list'), codes = (L && L.list) || [], now = Date.now(), all = codes.length ? await store.getMany(codes.map(key)) : [], me = u.guest ? null : ((await store.get(pzKey(u))) || {}).race;
      const races = all.filter((R) => { if (!R || !R.open || R.startAt || now - R.at > WAIT_MS) return false; prune(R, now); return R.players.length > 0 && R.players.length < MAX; });
      return { races: races.map((R) => ({ code: R.code, host: R.host, label: LEVELS[R.level][0], mins: R.mins, n: R.players.length, names: R.players.map((p) => p.name) })), mine: me ? { n: me.n, w: me.w, best: me.best } : null };
    },
    async race_create(req, body) {
      const u = await player0(req); slow('c:' + lc(u.name), 2000, 'Slow down a little.');
      return room(await make(u, body), u);
    },
    async race_join(req, body) {
      const u = await player0(req), code = codeOf(body), now = Date.now();
      const { R, out } = await edit(code, (R) => {
        const p = find(R, u.name); if (p && !R.startAt) { p.seen = now; prune(R, now); return {}; }
        if (p) { if (!p.left || stage(R, now) === 'over') return { same: true }; p.left = false; return {}; }
        if (R.startAt) fail(409, stage(R, now) === 'over' ? 'That race is over.' : 'That race has already started.');
        prune(R, now); if (R.players.length >= MAX) fail(409, `That race is full (${MAX} players).`);
        R.players.push(player(u.name, now, R.players)); if (!find(R, R.host)) R.host = u.name;
        return { joined: true };
      });
      if (out.joined) await push(code, { again: 1 });
      return room(await settle(R), u);
    },
    async race_get(req, body) {
      const u = await authFast(req), code = codeOf(body), now = Date.now(); await pzNeed();
      let R = await store.get(key(code)); if (!R) fail(404, 'That race is over, or the link is wrong.');
      if (!R.startAt && find(R, u.name)) {                                   // still waiting: this look also says "I am here"
        const n = R.players.length; R = (await edit(code, (x) => { const p = find(x, u.name); if (!p || x.startAt) return { same: true }; p.seen = now; prune(x, now); return {}; })).R;
        if (R.players.length !== n) await push(code, { again: 1 });
      }
      return room(await settle(R), u);
    },
    async race_start(req, body) {
      const u = await player0(req), code = codeOf(body), now = Date.now();
      const { R } = await edit(code, (R) => {
        if (R.startAt) return { same: true };
        const p = find(R, u.name); if (p) p.seen = now; prune(R, now);
        if (lc(R.host) !== lc(u.name)) fail(403, `Only ${R.host} can start this race.`);
        R.startAt = now + COUNT_MS;
      });
      await push(code, { again: 1 }); return view(R, u);
    },
    async race_move(req, body) {
      const u = await authFast(req), code = codeOf(body), now = Date.now(), n = Math.floor(+body.n), step = Math.floor(+body.step), move = String(body.move || '').slice(0, 5); await pzNeed();
      const { R, out } = await edit(code, (R) => {
        const p = find(R, u.name), st = stage(R, now); if (!p) fail(403, 'You are not in this race.');
        if (st === 'over' || done(R, p)) return { same: true, over: true };
        if (st !== 'run') fail(409, 'The race has not started yet.');
        if (p.n !== n || p.step !== step) return { same: true, stale: true };                   // another tab, or an answer that got lost: the page takes the puzzle it gets
        const id = R.ids[p.n], c = PZ.checkMove(PZ.load().byId.get(id), step, move); if (c.bad) fail(400, 'That is not a legal move here.');
        return play(p, c, id);
      });
      const p = find(R, u.name); if (out.over) return { over: true, ...view(await settle(R), u) };
      if (out.done) await push(code, { p: { name: p.name, ok: p.ok, bad: p.bad } });
      if (stage(R, Date.now()) === 'over') return { correct: out.correct, over: true, ...view(await settle(R), u) };
      return { ...(out.stale ? { stale: true } : { correct: out.correct, done: !!out.done, reply: out.reply }), ok: true, solved: p.ok, bad: p.bad, ...(out.done || out.stale ? { puzzle: puzzleOf(R, p) } : {}) };
    },
    async race_leave(req, body) {
      const u = await authFast(req), code = codeOf(body); if (!(await store.get(key(code)))) return { ok: true };
      const { R, out } = await edit(code, (R) => {
        const p = find(R, u.name); if (!p || p.left || R.settled) return { same: true };
        if (R.startAt) p.left = true; else { R.players = R.players.filter((x) => x !== p); if (R.players.length && lc(R.host) === lc(u.name)) R.host = R.players[0].name; }
        return {};
      });
      if (!out.same) { if (!R.players.length) await store.del(key(code)); else { await settle(R); await push(code, { again: 1 }); } }
      return { ok: true };
    },
    // another one with the same settings: the first to ask makes it, everyone else gets a button to join
    async race_again(req, body) {
      const u = await player0(req), code = codeOf(body), R = await store.get(key(code)); if (!R || !find(R, u.name)) fail(404, 'That race is gone. Start a new one.');
      if (stage(R, Date.now()) !== 'over') fail(409, 'This race is still on.');
      const old = R.next && (await store.get(key(R.next))); if (old && !old.startAt) return routes.race_join(req, { code: R.next });
      const N = await make(u, R), { out } = await edit(code, (x) => (x.next && x.next !== R.next ? { same: true, code: x.next } : (x.next = N.code, {})));
      if (out.code) { await store.del(key(N.code)); return routes.race_join(req, { code: out.code }); }   // two pressed at once: one race
      await push(code, { next: N.code, by: u.name }); return room(N, u);
    },
    // a pop-up on the page of someone who is online
    async race_invite(req, body) {
      const u = await player0(req), code = codeOf(body), R = await store.get(key(code)); if (!R || !find(R, u.name)) fail(404, 'That race is over, or the link is wrong.');
      if (R.startAt) fail(409, 'The race has already started.');
      const t = await getUser(String(body.name || '').slice(0, 30)); if (!t || t.guest || srvOf(t) !== srvOf(u) || isBanned(t)) fail(404, 'No such player.');
      if (find(R, t.name)) fail(409, `${t.name} is already here.`);
      slow('i:' + lc(u.name), 700, 'Slow down a little.'); slow('i:' + lc(u.name) + ':' + lc(t.name), 20e3, `${t.name} was just invited. Give them a moment.`);
      await RT.publish(RT.userTopic(t), 'ping', { why: 'race', from: u.name, code, label: LEVELS[R.level][0], mins: R.mins }); return { ok: true, name: t.name };
    },
  };
  const member = async (code, name) => { const R = CODE_RE.test(code) && (await store.get(key(code))); return !!(R && find(R, name)); };   // who may listen to a race
  return { routes, member };
};
Object.assign(module.exports, { LEVELS, MINS, MAX, COUNT_MS, GRACE, AWAY_MS, stage, standings, prune, play, player });
