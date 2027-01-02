// The page's main script (was inline in index.html; a separate file so a CDN can serve it). A classic script:
// its top-level names are globals shared with the other scripts and the inline handlers in index.html.
const $ = (s) => document.querySelector(s);
const GLYPH = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' };
// ---------- board & piece skins (saved per device) ----------
const PIECE_ROOT = 'https://cdn.jsdelivr.net/gh/lichess-org/lila@master/public/piece/';
const BOARDS = {
  green: ['Green', '#ebecd0', '#739552'], brown: ['Brown', '#f0d9b5', '#b58863'], blue: ['Blue', '#dee3e6', '#8ca2ad'],
  ice: ['Ice', '#e9f1f8', '#8db3d1'], purple: ['Purple', '#e8e2f2', '#8877b7'], walnut: ['Walnut', '#e8c99b', '#a26d3f'],
  coral: ['Coral', '#f3e3d3', '#c97b63'], olive: ['Olive', '#e6e6c8', '#9a9a61'], gray: ['Gray', '#dcdcdc', '#8f8f8f'],
  pink: ['Pink', '#f6e1ea', '#d48aa7'], night: ['Night', '#a7adb3', '#4f5964'], tournament: ['Tournament', '#f5f5f0', '#3f8a5e'],
};
const PIECE_SETS = { cburnett: 'Classic', merida: 'Merida', alpha: 'Alpha', california: 'California', cardinal: 'Cardinal', chessnut: 'Chessnut',
  companion: 'Companion', fresca: 'Fresca', gioco: 'Gioco', governor: 'Governor', kosal: 'Kosal', leipzig: 'Leipzig', maestro: 'Maestro',
  staunty: 'Staunty', tatiana: 'Tatiana', celtic: 'Celtic', icpieces: 'IC', riohacha: 'Riohacha', caliente: 'Caliente', firi: 'Firi',
  cooke: 'Cooke', anarcandy: 'Candy', horsey: 'Horsey', pixel: 'Pixel', spatial: 'Spatial', shapes: 'Shapes', letter: 'Letters' };
let SKIN = (() => { try { return { board: 'green', pieces: 'cburnett', ...(JSON.parse(localStorage.getItem('chess:skin')) || {}) }; } catch { return { board: 'green', pieces: 'cburnett' }; } })();
if (!BOARDS[SKIN.board]) SKIN.board = 'green';
if (!PIECE_SETS[SKIN.pieces]) SKIN.pieces = 'cburnett';
// The default set ships with the app, so pieces still show when the CDN is blocked or slow (school / office networks);
// any other set falls back to it, then to a text glyph.
const PIECE_LOCAL = '/piece/cburnett/', PIECE_HOME = self.CDN ? self.CDN + 'piece/cburnett/' : PIECE_LOCAL;   // from our CDN when there is one
const pieceDir = (k) => k === 'cburnett' ? PIECE_HOME : PIECE_ROOT + k + '/';
let PIECE_CDN = pieceDir(SKIN.pieces);
const pieceFallback = (p) => `onerror="if(this.src.indexOf(location.host+'${PIECE_LOCAL}')<0)this.src='${PIECE_LOCAL}${p}.svg';else this.remove()"`;
function applyBoardColors() {
  const [, l, d] = BOARDS[SKIN.board];
  document.documentElement.style.setProperty('--light', l);
  document.documentElement.style.setProperty('--dark', d);
}
applyBoardColors();
let WCK_SRC = null;                       // the World Champion's king design, when it replaces the kings in this game (paintWcGame)
function pieceHTML(p) {
  if (p[1] === 'K' && WCK_SRC && view === 'game') return wcKingTag(WCK_SRC, p[0], 'piece wck');
  const g = GLYPH[p[1]] + '\uFE0E';
  return `<img class="piece" src="${PIECE_CDN}${p}.svg" alt="" draggable="false" onerror="if(this.src.indexOf(location.host+'${PIECE_LOCAL}')<0)this.src='${PIECE_LOCAL}${p}.svg';else{this.outerHTML='<span class=&quot;glyph ${p[0]}&quot;>${g}</span>'}">`;
}
// The Coach is archived: hidden from the menu, and ?coach links open the main page. Set to false to bring it back.
const COACH_ARCHIVED = true;
// Rooms (private rooms for friends) are archived the same way: no sidebar link, no Rooms card, room links open the main page.
const ROOMS_ARCHIVED = (() => { try { return localStorage.getItem('chess:rooms') !== '1'; } catch { return true; } })();   // tests (or an admin) can switch it back on in one browser
let showSeq = 0;                           // counts screen changes (see lazyOpen)
// The address bar: each page is a step in the browser's history, so Back and Forward move inside the site. While a page is being
// opened from its address (first load, Back, Forward) the address is only corrected, never added to.
let routing = null, addrSeq = 0;
document.addEventListener('click', () => { routing = null; }, true);   // a click while a page is still opening is a step of its own
function setUrl(url) {
  const to = new URL(url, location.origin);
  if (to.pathname + to.search === location.pathname + location.search) return;
  history[routing || !user || user.guest ? 'replaceState' : 'pushState'](null, '', url);
}
const VIEW_NAV = { lobby: 'navPlay', tours: 'navTour', wcpage: 'navWc', lounge: 'navLounge', sandbox: 'navLounge', rivals: 'navRivals', tune: 'navTune', reels: 'navReels', learn: 'navLearn', puzzles: 'navPuzzles', analysis: 'navAnalysis', study: 'navStudy', coach: 'navCoach', records: 'navRecords' };
const VIEW_TITLE = { tours: 'Tournaments', rivals: 'Rivalries', lounge: 'Rooms', sandbox: 'Board room', tune: 'Live', reels: 'Reels', learn: 'Learn', coach: 'Coach', profile: 'Profile', admin: 'Admin', owner: 'My server' };
const PAGE_NAME = {};   // the thing open on a page (a tournament's name), when it has one
const HEAD_TITLE = { welcome: 'Play Chess With Friends Online: Free, No Sign-Up', learn: 'Learn Chess: Free Interactive Lessons', puzzles: 'Free Chess Puzzles Online, No Sign-Up' };   // for visitors and search engines, the same as in lib/seo.js
const viewTitle = () => { const v = document.body.dataset.view; if (!user && HEAD_TITLE[v]) return HEAD_TITLE[v]; const t = PAGE_NAME[v] || VIEW_TITLE[v]; return t ? `${t} · Chess` : 'Chess With Friends'; };
// another page: its title (pages with their own set it after this), the sidebar's highlight, the top of the page, and nothing left open over it
function viewChanged(id) {
  document.body.dataset.view = id; document.title = viewTitle();
  document.querySelectorAll('.side .nav button').forEach((b) => { const on = b.id === VIEW_NAV[id]; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  { const n = document.querySelector('.side .nav'), on = n.querySelector('button.on'); if (on && n.scrollWidth > n.clientWidth) n.scrollLeft = on.offsetLeft - n.offsetLeft - (n.clientWidth - on.offsetWidth) / 2; }   // phones: the open page's button in view
  window.scrollTo(0, 0);
  closeSheet(); ['#skinModal', '#homeModal', '#dmgModal', '#promo'].forEach((x) => $(x).classList.add('hidden'));
}
const show = (id) => { showSeq++; { const b = document.getElementById('boot'); if (b) b.remove(); } if (document.body.dataset.view !== id) viewChanged(id); if (id === 'game') ensureOpenings(); document.body.dataset.view = id; ['welcome', 'lobby', 'game', 'admin', 'owner', 'profile', 'learn', 'coach', 'tours', 'rivals', 'lounge', 'sandbox', 'puzzles', 'records', 'wcpage', 'mm', 'tune', 'reels', 'analysis', 'study', 'guest', 'gate'].forEach((v) => $('#' + v).classList.toggle('hidden', v !== id)); if (id !== 'analysis' && window.AnBoard) AnBoard.leave(); if (id !== 'study' && window.Study) Study.leave(); };

let user = null;       // { name, token, elo, ... }
let view = 'welcome';
let pickColor = 'r';
let lobbyTimer = null, gameTimer = null, clockTimer = null, adminTimer = null;
let gameCode = null, snap = null, snapAt = 0, sig = '';
let selected = null, legal = [];
let viewPly = null;                       // null = live position; otherwise ply index being reviewed
const CAM = { pollN: 0, tab: 'chat', on: false, starting: false, stream: null, pc: null, peerOn: false, peerSeq: 0, peerConn: null, nid: 0, lastN: 0, oid: 0, seq: 0, state: 'idle', failN: 0, retryT: null, remote: null, early: [] };   // the camera (see "camera" below)
// a game that starts from a hand-made position (a sandbox room's Play) carries it as `start` ({ board, turn }); no castling there
const startState = (s) => (s ? { board: s.board.slice(), turn: s.turn, castle: { wK: false, wQ: false, bK: false, bQ: false }, ep: null, half: 0, full: 1 } : Chess.initial());
let stCache = { start: null, hist: [], states: [Chess.initial()], caps: [null] };
let prevMoves = null, prevOver = false, prevCode = null;
let drag = null, lastDragEnd = 0, myElo = 1200, myRatings = null, lbCat = 'blitz', curMuted = false;
let pollGen = 0, sending = false, pending = null, sendSeq = 0;

const QUIET = new Set(['visit', 'admin_visits', 'nudge_get', 'cam_signal', 'puzzle_move', 'race_move', 'race_get', 'race_list', 'race_leave', 'puzzle_hint', 'puzzle_count', 'puzzle_mine', 'puzzle_mine_done', 'sync', 'ping', 'me', 'room', 'config', 'move', 'chat_send', 'profile', 'games', 'game_get', 'admin_overview', 'admin_servers', 'admin_fair', 'fair_report', 'game_chat', 'game_chat_send', 'rtc_signal', 'cam_poll', 'engine_job', 'engine_submit']);   // background work or already shown instantly
let busyCount = 0, busyTimer = null, lastBtn = null, lastBtnAt = 0;
document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button'); if (b) { lastBtn = b; lastBtnAt = Date.now(); } }, true);
const API_TIMEOUT = { sync: 5000, ping: 5000, move: 6000 };   // heartbeats are tiny and a move is quick: retry sooner (move retries are safe)
// Routes read again and again with the same question: the last answer is kept here, and the server answers an empty 204
// when it would send exactly the same again (lib/app.js, x-have / x-v), so an unchanged list costs a few bytes, not kilobytes.
// features an admin switched off site-wide (admin page > Features; FEATS in lib/app.js): their panels hide and their calls stop
let OFF = new Set(); try { OFF = new Set(JSON.parse(localStorage.getItem('chess:off') || '[]')); } catch {}
const offFeat = (id) => OFF.has(id);
function applyOff(list) {
  if (list) {
    const next = new Set(list), back = [...OFF].filter((x) => !next.has(x));
    if ([...next].join() !== [...OFF].join()) { OFF = next; try { localStorage.setItem('chess:off', JSON.stringify(list)); } catch {} }
    if (back.length && view === 'lobby') setTimeout(() => back.forEach((x) => ({ dmg: () => loadDamage(true), fair: () => loadFair(true), stats: loadSiteStats, streaks: () => { loadStreaks(true); loadHunt(true); }, poll: loadSitePoll, daily: loadDaily }[x] || (() => {}))()), 0);   // switched back on: load it now
  }
  ['dmg', 'fair', 'stats', 'streaks', 'poll', 'pics'].forEach((id) => document.documentElement.classList.toggle('off-' + id, OFF.has(id)));   // CSS in index.html hides them
}
applyOff();
// tournament strikes (missed match deadlines: tourDeadlines in lib/app.js), from "me"
const TSTRIKE = { n: 0, ban: 0 };
const fmtDue = (ts) => new Date(ts).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const SAME_OK = new Set(['me', 'sync', 'tour_list', 'tour_get', 'wc_get', 'wc_brief', 'live_feed', 'site_stats', 'streak_board', 'streak_hunt', 'cycle_get', 'presence', 'lounge_mine', 'lounge_get', 'lounge_msgs', 'records_get', 'poll_get', 'nudge_get', 'mentions', 'games', 'profile', 'game_chat', 'damage_feed', 'rivalry_community', 'stats_board', 'rivalries', 'fair_cases', 'mm_get', 'puzzle_stats', 'puzzle_meta', 'feat_list', 'admin_overview', 'admin_servers', 'admin_analysis', 'admin_cycles', 'admin_pause_reports', 'admin_fair', 'admin_access_list', 'admin_dmg_targets', 'admin_fair_phrases', 'admin_fair_exempt', 'admin_fair_inv', 'live_obs']);
const SAME = new Map();   // route + body + who -> { tag, text }
async function api(route, body, opts) { const r = await apiCall(route, body, opts); wakeHeard(route, r); trackApi(route, r, opts); return r; }
async function apiCall(route, body, opts) {
  const headers = { 'Content-Type': 'application/json' };
  if (user) { headers['x-name'] = user.name; headers['x-token'] = user.token; }
  const bodyText = JSON.stringify(body || {}), sameKey = SAME_OK.has(route) ? route + '|' + (user ? user.name : '') + '|' + bodyText : null, kept = sameKey && SAME.get(sameKey);
  if (sameKey) headers['x-have'] = kept ? kept.tag : '';
  const loud = !QUIET.has(route);
  const btn = loud && lastBtn && Date.now() - lastBtnAt < 1000 ? lastBtn : null;
  let btnTimer = null;
  if (loud) {
    if (busyCount++ === 0) busyTimer = setTimeout(() => $('#busybar').classList.add('on'), 120);
    if (btn) btnTimer = setTimeout(() => btn.classList.add('busy'), 120);
  }
  // A request that never gets an answer (a dropped phone/Wi-Fi connection) would otherwise hang forever and stall
  // whatever awaits it, like the game heartbeat or a move. Give up and let the caller retry. The server stops at 10s anyway.
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), (opts && opts.timeout) || API_TIMEOUT[route] || 10000);
  if (opts && opts.signal) { if (opts.signal.aborted) ctl.abort(); else opts.signal.addEventListener('abort', () => ctl.abort()); }
  try {
    const r = await fetch('/api?r=' + route, { method: 'POST', headers, body: bodyText, signal: ctl.signal, ...(opts && opts.keepalive ? { keepalive: true } : {}) });
    let j;
    if (r.status === 204 && kept && r.headers.get('x-v') === kept.tag) {   // unchanged: the copy we have (with the server's clock now, if it sends one)
      SAME.delete(sameKey); SAME.set(sameKey, kept); j = JSON.parse(kept.text);
      if (r.headers.get('x-now')) j.now = +r.headers.get('x-now');
      return { ok: true, status: 200, ...j };
    }
    if (sameKey && r.ok && r.headers.get('x-v')) {
      const text = await r.text().catch(() => null);
      try { j = JSON.parse(text); } catch { j = text == null && ctl.signal.aborted ? null : { error: 'Bad response.' }; }
      if (j && !j.error) { SAME.delete(sameKey); SAME.set(sameKey, { tag: r.headers.get('x-v'), text }); if (SAME.size > 60) SAME.delete(SAME.keys().next().value); }
    } else j = await r.json().catch(() => (ctl.signal.aborted ? null : { error: 'Bad response.' }));
    if (!j) return { ok: false, error: 'Connection problem.' };            // timed out mid-download: same as no answer
    return { ok: r.ok, status: r.status, ...j };
  } catch { return { ok: false, error: 'Connection problem.' }; }
  finally {
    clearTimeout(timer);
    if (loud) {
      clearTimeout(btnTimer); if (btn) btn.classList.remove('busy');
      if (--busyCount === 0) { clearTimeout(busyTimer); $('#busybar').classList.remove('on'); }
    }
  }
}
// ---------- the server is still waking up ----------
// Until the server answers this page for the first time: a card where the page would otherwise be empty, a note at the top
// of a page that is already drawn. Once it answers, whatever failed meanwhile is opened again. Later drops are not shown
// here (a game keeps its moves by itself, see keepMove).
const WAKE = { up: false, failed: false, t0: Date.now(), waiting: [], timer: null, probe: false };
function wakeHeard(route, r) {
  if (WAKE.up) return;
  if (noAnswer(r)) { if (!QUIET_WAKE.has(route)) WAKE.failed = true; return; }
  WAKE.up = true; clearInterval(WAKE.timer);
  const el = $('#wake'), again = WAKE.failed; if (el) el.remove();
  const w = WAKE.waiting.splice(0); w.forEach((f) => f());
  if (again && !w.length && user && !user.guest && view !== 'welcome' && !isBot()) start();   // the page's own calls had given up
}
const QUIET_WAKE = new Set(['config', 'visit', 'resume', 'cam_signal']);     // these look after themselves
const wakeUp = () => (WAKE.up ? Promise.resolve() : new Promise((ok) => WAKE.waiting.push(ok)));
// for what a page can't open without: asked again when the server is there, and a few more times if it stumbles as it starts
async function patient(ask) {
  let r = await ask();
  for (let i = 0; i < 4 && (noAnswer(r) || r.status >= 500); i++) { const was = WAKE.up; await wakeUp(); if (was) await new Promise((ok) => setTimeout(ok, 1000 * 2 ** Math.min(i, 2))); r = await ask(); }
  return r;
}
function wakePaint() {
  if (WAKE.up) return;
  const s = Math.round((Date.now() - WAKE.t0) / 1000), blank = view === 'welcome' && $('#welcome').classList.contains('hidden');
  if (s >= 4 && !WAKE.probe) { WAKE.probe = true; api('config').then(() => setTimeout(() => { WAKE.probe = false; }, 2000)); }
  if (s < (blank ? 1 : 4)) return;
  const off = navigator.onLine === false, slow = s >= 4;
  const head = off ? 'You are offline' : !slow ? 'Loading…' : s < 90 ? 'Waking up the server…' : 'Still no answer from the server';
  const sub = off ? 'This page carries on by itself when your connection is back.' : !slow ? '' : s < 90 ? 'It goes to sleep when nobody is playing. This can take up to a minute.' : 'Check your internet connection. This page keeps trying.';
  let el = $('#wake');
  if (!el) { el = document.createElement('div'); el.id = 'wake'; el.setAttribute('role', 'status'); el.innerHTML = `<div class="wkpals" aria-hidden="true"></div><div><b></b><span></span></div>`; document.body.appendChild(el); }
  setHTML(el.querySelector('.wkpals'), Pals.svg(off ? 'wait' : slow ? 'asleep' : 'hello', blank ? 132 : 46));
  el.className = blank ? 'full' : 'note'; setText(el.querySelector('b'), head); setText(el.querySelector('span'), sub);
}
WAKE.timer = setInterval(wakePaint, 500);
const tcOf = () => { const [base, inc] = $('#tc').value.split(',').map(Number); return base ? { base, inc } : null; };
const tcLabel = (tc) => (tc ? `${tc.base / 60} + ${tc.inc}${tc.stage ? `, then +${tc.stage.add / 60} min at move ${tc.stage.at}, +${tc.stage.inc} s a move` : ''}` : 'No clock');


// ---------- live updates: pushed events (Supabase Realtime in production, SSE locally), polling as a fallback ----------
const RTC = { mode: 'none', ready: null, conn: [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('') };   // conn: names this page's stream, so it must not be guessable
const loadOne = (src) => new Promise((ok, no) => { const el = document.createElement('script'); el.src = src; el.onload = ok; el.onerror = () => { el.remove(); no(new Error('could not load ' + src)); }; document.head.appendChild(el); });
// our own scripts come from the CDN when index.html names one (self.CDN, see lib/cdn.js), from this server if that fails
const cdnUrl = (src) => (self.CDN && !/^([a-z]+:)?\/\//i.test(src) ? self.CDN + src.replace(/^\//, '') : '');
const loadScript = (src) => (cdnUrl(src) ? loadOne(cdnUrl(src)).catch(() => loadOne(src)) : loadOne(src));
function rtInit() {
  if (RTC.ready) return RTC.ready;
  RTC.ready = (async () => {
    let c = await api('config');
    for (let wait = 1000; !c.ok && !(c.status && c.status < 500); wait = Math.min(wait * 2, 30000)) {   // no answer (the connection dropped
      await new Promise((ok) => setTimeout(ok, wait)); c = await api('config');                          // as the page opened): try again; polling covers the gap
    }
    RTC.mode = c.ok ? c.rt : 'none';
    RTC.ice = (c.ok && c.ice) || [{ urls: 'stun:stun.l.google.com:19302' }];
  })();
  return RTC.ready;
}
// a small dialog used for the server pickers
function openSheet(title, body, onMount) {
  closeSheet();
  const o = document.createElement('div'); o.id = 'sheet'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-label', title);
  o.style.cssText = 'position:fixed;inset:0;z-index:80;background:#0008;display:flex;align-items:center;justify-content:center;padding:16px';
  o.innerHTML = `<div class="panel" style="width:min(440px,100%);max-height:100%;overflow:auto;margin:0;border-radius:14px;padding:18px"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><h2 class="ph" style="margin:0">${esc(title)}</h2><button class="small" data-sx aria-label="Close">✕</button></div>${body}</div>`;
  o.addEventListener('click', (e) => { if (e.target === o || e.target.closest('[data-sx]')) closeSheet(); });
  document.body.appendChild(o); if (onMount) onMount(o);
}
function closeSheet() { const o = $('#sheet'); if (o) o.remove(); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
// Dialogs: the keyboard goes into the one that opens, stays inside it, and returns to where it was when it closes
const DIALOGS = ['#wrapped', '#splash', '#sheet', '#skinModal', '#homeModal', '#dmgModal', '#promo', '#over', '#gOver'];
const openDialog = () => DIALOGS.map((s) => $(s)).find((d) => d && !d.classList.contains('hidden')) || null;
let dlgOpen = null, dlgFrom = null;
function dialogFocus() {
  const d = openDialog(); if (d === dlgOpen) return;
  if (!dlgOpen) dlgFrom = document.activeElement;
  dlgOpen = d;
  if (d) { if (!d.contains(document.activeElement) && !(d.id === 'over' && /^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName))) {   // a result never takes the keyboard from someone typing in the chat
    const b = d.firstElementChild || d; b.tabIndex = -1; b.style.outline = 'none'; b.focus({ preventScroll: true }); } }
  else { const f = dlgFrom; dlgFrom = null; if (f && f.isConnected && f.offsetParent && (!document.activeElement || document.activeElement === document.body)) f.focus({ preventScroll: true }); }
}
const dialogSeen = new MutationObserver(dialogFocus);
{ dialogSeen.observe(document.body, { childList: true }); DIALOGS.forEach((s) => { const d = $(s); if (d) dialogSeen.observe(d, { attributes: true, attributeFilter: ['class'] }); }); }
document.addEventListener('keydown', (e) => {
  const d = e.key === 'Tab' && openDialog(); if (!d || $('#chatToast').contains(document.activeElement)) return;
  const all = [...d.querySelectorAll('button, input, select, textarea, a[href], [tabindex="0"]')].filter((x) => !x.disabled && x.offsetParent); if (!all.length) return;
  const at = all.indexOf(document.activeElement), to = e.shiftKey ? (at <= 0 ? all.length - 1 : -1) : (at < 0 || at === all.length - 1 ? 0 : -1);
  if (to >= 0) { e.preventDefault(); all[to].focus(); }
});
// the server chip next to the logo (admins, and players an admin has opened more than one server to): tap to pick a server
function paintServerSwitch(opts) {
  document.querySelectorAll('.brand').forEach((b) => {
    let c = b.querySelector('.srvname');
    if (!opts || opts.length < 2) { if (c) c.remove(); return; }
    if (!c) { c = document.createElement('button'); c.type = 'button'; c.className = 'srvname'; c.style.cssText = 'background:none;font:inherit;font-size:.5em;font-weight:700;cursor:pointer'; b.appendChild(c); }
    const cur = opts.find((x) => x.id === user.srv) || opts[0];
    c.textContent = cur.name + ' ▾'; c.setAttribute('aria-label', `You are on ${cur.name}. Switch server`);
    c.onclick = (e) => { e.preventDefault(); e.stopPropagation(); srvSheet(opts); };
  });
}
function srvSheet(opts) {
  openSheet('Switch server', `<div class="muted" style="font-weight:600;margin-bottom:8px">Each server has its own players, games and chat.</div>${opts.map((x) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 0;border-top:1px solid var(--line,#8883)"><b>${esc(x.name)}</b>${x.id === user.srv ? '<span class="badge gold">you are here</span>' : `<button class="primary small" data-to="${esc(x.id)}">Switch</button>`}</div>`).join('')}<div id="sheetErr" class="muted" style="color:var(--bad,#c0392b)"></div>`, (o) => {
    o.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-to]'); if (!b) return;
      b.disabled = true; b.textContent = 'Switching…';
      const r = await api(user.admin ? 'admin_move' : 'server_switch', { to: b.dataset.to });
      if (!r.ok) { b.disabled = false; b.textContent = 'Switch'; $('#sheetErr').textContent = r.error || 'Could not switch.'; return; }
      location.reload();
    });
  });
}
// for admins: which server they are on, next to the logo (only once there is more than one server)
function paintServerName(name) {
  document.querySelectorAll('.brand').forEach((b) => {
    let t = b.querySelector('.srvname');
    if (!name) { if (t) t.remove(); return; }
    if (!t) { t = document.createElement('small'); t.className = 'srvname'; b.appendChild(t); }
    t.textContent = name;
  });
}
// Live updates (SSE): ONE EventSource for the whole session; topics are added/removed on it without reconnecting. The stream itself
// is empty: topics are added by signed-in requests, and the server answers which ones this account may listen to.
const SSE = { es: null, open: false, topics: new Map() };
const sseTopics = (op, list) => fetch(`/api/events?conn=${RTC.conn}&${op}=${encodeURIComponent(list.join(','))}`, { method: 'POST', headers: { 'x-name': user.name, 'x-token': user.token } })
  .then((r) => (r.ok ? r.json() : r.status < 500 ? { ok: [] } : null)).catch(() => null);
async function sseJoin(list) {
  if (!list.length || !user) return;
  const r = await sseTopics('add', list);
  if (!r) return setTimeout(() => { if (SSE.open) sseJoin(list.filter((t) => SSE.topics.has(t))); }, 3000);   // no answer: try again
  for (const t of list) {
    const x = SSE.topics.get(t), yes = r.ok.includes(t);
    if (!x) { if (yes) sseTopics('remove', [t]); }                          // left while it was being added
    else if (x.onState) x.onState(yes && SSE.open);
  }
}
function sseEnsure() {
  if (SSE.es && SSE.es.readyState !== 2) return;
  const es = SSE.es = new EventSource(`/api/events?conn=${RTC.conn}`);
  es.onopen = () => { SSE.open = true; sseJoin([...SSE.topics.keys()]); };   // after a reconnect too: make sure the server has every topic
  es.onerror = () => {
    SSE.open = false;
    for (const t of SSE.topics.values()) t.onState && t.onState(false);
    if (es.readyState === 2) setTimeout(sseEnsure, 1000);               // closed for good: reopen
  };
  for (const ev of ['m', 's', 'c', 'cd', 'r', 'ping', 'chat', 'chatdel', 'tbl', 'mem', 'sbreak', 'tune', 'kingfall', 'king', 'showdown', 'record', 'mmwait', 'wc', 'race']) es.addEventListener(ev, (e) => {
    let d; try { d = JSON.parse(e.data); } catch { return; }
    for (const t of SSE.topics.values()) if (t.handlers[ev]) t.handlers[ev](d);
  });
}
// subscribe to a topic; handlers = { event: fn(payload) }; onState(connected) fires on every (re)connect/disconnect
function rtSubscribe(topic0, handlers, onState) {
  let closed = false, topic = topic0;
  rtInit().then(() => {
    if (closed) return;
    topic = ((user && user.ns) || '') + topic0;                       // every server has its own topics
    if (RTC.mode === 'sse') {
      SSE.topics.set(topic, { handlers, onState });
      if (!SSE.es) sseEnsure(); else if (SSE.open) sseJoin([topic]);
    } else if (onState) onState(false);
  });
  return () => {
    closed = true;
    if (RTC.mode === 'sse') { if (SSE.topics.has(topic)) { SSE.topics.delete(topic); if (user) sseTopics('remove', [topic]); } }
  };
}
let rtRoomOff = null, rtRoomLive = false, rtSession = false, rtLobbyLive = false;
function paintRtDot() {
  const d = $('#rtDot'), n = $('#rtNote'); if (!d) return;
  d.classList.toggle('on', rtLobbyLive);
  const why = RTC.mode === 'none' ? 'not available on this server' : 'connecting…';
  d.title = rtLobbyLive ? 'Live updates on' : 'Live updates off: ' + why;
  n.textContent = '';   // no red "live updates off" text; the dot's tooltip still says why
}
// session-wide subscriptions: made once after sign-in, kept while navigating
function ensureSessionSubs() {
  rtInit().then(paintRtDot);
  startMentions(); startPresence();
  if (rtSession || !user || !user.topic) return;
  rtSession = true;
  rtSubscribe(user.topic, { ping: onUserPing }, (ok) => { rtLobbyLive = ok; paintRtDot(); if (ok && view === 'lobby') pollLobby(false); });
  rtSubscribe('lobby', { chat: onRtChat, chatdel: onRtChatDel, sbreak: onStreakBreak, tune: (e) => onTune(e), kingfall: onKingFall, king: onKing, showdown: onShowdown, record: onRecord, mmwait: onMmWait, wc: onWc }, (ok) => { if (ok) loadKing(); });
  loadKing();
}
function onUserPing(d) {
  if (d.why === 'cd' && d.ev && d.code === gameCode) return onGameChatDel(d.ev);
  if (d.why === 'c' && d.ev && d.code === gameCode && roomH.c) return roomH.c(d.ev);               // a game chat message, sent privately to the players
  if (d.why === 'm' && d.ev && (d.code === gameCode || (awayGame && d.code === awayGame.code)) && roomH.m) return roomH.m(d.ev);                // a move for my own game, sent privately
  if (d.why === 'cam') return camOnSignal(d);
  if (d.why === 'mm' && d.code) { if (window.Anon) Anon.matched(d.code); return; }   // an anonymous game is ready (this tab was searching)                         // the opponent's video handshake, sent privately
  if (d.why === 'loungeinv' && ROOMS_ARCHIVED) return;
  if (d.why === 'loungeinv') { sfx('challenge'); showToast('🏠', `${esc(d.from)} invited you to ${esc(d.name)}`, 'See it under Rooms'); loungeBadge(); if (view === 'lounge' && window.Lounge && !Lounge.id) Lounge.loadHome(); return; }
  if (d.why === 'loungegone') { loungeBadge(); if (window.Lounge && Lounge.id === d.id && (view === 'lounge' || (view === 'sandbox' && window.Sandbox && Sandbox.room === d.id))) { if (window.Sandbox) Sandbox.leaveRoom(); showToast('🏠', 'You were removed from a room', ''); Lounge.enter(null); } return; }
  if (d.why === 'moved') return location.reload();                    // an admin moved this player to another server
  if (d.why === 'rematch' && d.code) { if (view === 'game' && gameCode === d.code) return; sfx('challenge'); return showToast('♟', `<span class="ct-n">${esc(d.from)}</span> <span class="ct-t">wants a ${d.bo3 ? 'best of 3' : 'rematch'}</span>`, 'Tap to answer', d.code); }
  if (d.why === 'race' && d.code) { if (view === 'puzzles' && new URLSearchParams(location.search).get('race') === d.code) return; sfx('challenge'); showToast('🏁', `<span class="ct-n">${esc(d.from)}</span> <span class="ct-t">wants to race you in puzzles</span>`, `${esc(d.label)}, ${+d.mins} min. Click to join`); $('#chatToast').dataset.race = d.code; clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 15000); return; }
  if (d.why === 'result' && view === 'lobby') return pollLobby(true);
  if (d.why === 'mention' && d.m) return onMention([d.m]);
  if (d.why === 'showdown' && d.sd) return showdownMine(d);
  if (d.why === 'note') { showToast('⚖', esc(d.text || ''), esc(d.more || '')); clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 15000); loadPlace(true); return; }
  if (d.why === 'cycle') { showToast('🗓️', esc(d.text || 'Competitive cycle'), esc(d.more || '')); if (view === 'lobby') loadCycles(true); return; }
  if (d.why === 'tourdue') {                                            // a tournament match deadline (tourDeadlines in lib/app.js)
    sfx('challenge');
    showToast('⏰', `${d.first ? 'Your tournament match is ready' : 'Your tournament match is still unplayed'}: <b>vs ${esc(d.opp)}</b> · ${esc(d.name)} (${esc(d.stage)})`, `Play it by ${esc(fmtDue(d.due))}, or press I'll play on the main page, or you get a strike`);
    clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 30000);
    if (document.hidden && window.Notification && Notification.permission === 'granted') { try { new Notification(`Tournament match vs ${d.opp}`, { body: `Play it by ${fmtDue(d.due)} or you get a strike`, tag: 'chess-tourdue-' + d.fx }); } catch {} }
    if (view === 'lobby') pollLobby(true);
    return;
  }
  if (d.why === 'tourstrike') {
    showToast('⚠', `You got a strike for missing a match in <b>${esc(d.name)}</b>`, d.ban ? `That's 3: you can't join tournaments until ${esc(fmtDue(d.ban))}` : `${esc(d.left)} more and you can't join tournaments for a week`);
    clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 30000);
    if (view === 'lobby') pollLobby(true);
    return;
  }
  if (d.why === 'tourwait' && d.code) {                                 // a tournament opponent is in the room, waiting for me
    if (view === 'game' && gameCode === d.code) return;
    sfx('challenge');
    showToast('🏆', `<b>${esc(d.from)}</b> is ${d.remind ? 'still ' : ''}waiting for you · ${esc(d.name)} (${esc(d.stage)})`, 'Tap to join the game', d.code);
    clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 30000);   // longer than a chat pop-up: it's a game waiting
    if (document.hidden && window.Notification && Notification.permission === 'granted') {
      try { new Notification(`${d.from} is waiting for you`, { body: `${d.name} · ${d.stage}`, tag: 'chess-tour-' + d.code }); } catch {}
    }
    if (view === 'lobby') pollLobby(true); else if (view === 'tours') loadTours();
    return;
  }
  if (d.why === 'clone' && d.c) {
    if (view === 'lobby') pollLobby(true);
    else if (view !== 'game') { showToast('♞', cloneLine(d.c), 'Click to open the lobby'); $('#chatToast').dataset.lobby = '1'; }   // never mid-game: it waits in the lobby
    if (document.hidden && window.Notification && Notification.permission === 'granted') {
      try { new Notification(`${d.c.from} played your clone`, { body: cloneLine(d.c, true), tag: 'chess-clone-' + d.c.id }); } catch {}
    }
    return;
  }
  if (d.why === 'challenge' && d.ch && !curInbox.some((c) => c.id === d.ch.id)) syncChallenges(curInbox.concat([d.ch]), curOut);   // banner straight from the push
  if (d.why === 'accepted' && d.code && curOut && curOut.status === 'pending' && view !== 'game') {
    answerAlert('accepted', curOut.to, d.code);
    localOut = null; curOut = null; api('cancel');
    return enterGame(d.code, d.g ? seedSnap(d.code, d.g) : null);                // the push carries everything needed to draw the game
  }
  if (view === 'lobby') pollLobby(false);
}
function seedSnap(code, g) {
  const you = g.players.w && g.players.w.name === user.name ? 'w' : g.players.b && g.players.b.name === user.name ? 'b' : 's';
  return { code, you, state: Chess.initial(), moves: [], last: null, status: { over: false, result: null, reason: null, check: false },
    players: g.players, present: { w: true, b: true }, tc: g.tc, clock: g.tc ? { w: g.tc.base * 1000, b: g.tc.base * 1000, running: null } : null,
    delta: null, rematch: [], hist: [], drawOffer: null, watching: 0, cat: g.cat, ratings: null, unrated: false, startedAt: null, endedAt: null, v: g.v, match: g.match || null, arma: false };
}

// A move pushed by the server, e.g. {m:"e2e4", v:42, k:[wMs,bMs]}: validate with the local engine and draw it.
const sqIdx = (q) => 'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8;
// "the game changed" (to version e.v). A player whose opponent just moved also gets that move privately (onRtMove),
// on my own channel (rtLobbyLive), which already brings it up to date: the full state is only fetched if the move
// didn't arrive (it can come a moment after this). After my own move, and for spectators, fetch it as before.
function onRtState(e) {
  const have = () => !pending && snap && e && e.v > 0 && e.v <= (snap.v || 0);
  if (have()) return;
  const player = snap && (snap.you === 'w' || snap.you === 'b') && !snap.status.over;
  if (player && rtLobbyLive && !pending && e && e.v === (snap.v || 0) + 1 && snap.state.turn !== snap.you) { const g = pollGen; return setTimeout(() => { if (g === pollGen && !have()) kick(); }, 400); }
  // my own move's version, announced before the move's answer reached me: that answer acknowledges it in a moment, so
  // no need for the whole game state again (which a sync with a move in flight would fetch); check later in case it doesn't
  if (player && pending && e && e.v === (snap.v || 0) + 1) { const g = pollGen; return setTimeout(() => { if (g === pollGen && !have()) kick(); }, 1500); }
  kick();
}
function onRtMove(ev) {
  if (window.__perf) window.__perf.recv = performance.now();         // measurement hook (off unless a test enables it)
  if (view !== 'game' || isBot() || !snap || !ev.m) return;
  const myV = snap.v || 0;
  if (ev.v <= myV) return;                                            // already applied (or a duplicate)
  const from = sqIdx(ev.m.slice(0, 2)), to = sqIdx(ev.m.slice(2, 4)), promo = ev.m[4] ? ev.m[4].toUpperCase() : undefined;
  if (pending) {
    const mine = snap.hist[snap.hist.length - 1];
    if (ev.v === myV + 1 && mine && mine.from === from && mine.to === to) {   // the echo of my own move = its acknowledgement
      snap.v = ev.v; pending = null; paintPendingMove(); if (ev.k && snap.clock) { snap.clock = { ...snap.clock, w: ev.k[0], b: ev.k[1] }; snapAt = Date.now(); }
      return;
    }
    if (ev.v !== myV + 2) return kick();                              // opponent replied before my ack: my move was v+1
  } else if (ev.v !== myV + 1) return kick();                         // we missed something: resync once
  const m = Chess.legalMoves(snap.state).find((x) => x.from === from && x.to === to && (x.promo || undefined) === promo);
  if (!m) return kick();
  const s0 = snap, mover = s0.state.turn, ns = Chess.apply(s0.state, m), st = Chess.status(ns), n = s0.moves.length + 1;
  pending = null;
  applySnapshot({
    ...s0, v: ev.v, state: ns, moves: [...s0.moves, Chess.notate(s0.state, m)],
    hist: [...(s0.hist || []), m.promo ? { from: m.from, to: m.to, promo: m.promo } : { from: m.from, to: m.to }],
    last: { from: m.from, to: m.to }, status: st,
    clock: s0.clock && ev.k ? { w: ev.k[0], b: ev.k[1], running: s0.tc && n >= 2 && !st.over ? ns.turn : null } : s0.clock,
    drawOffer: s0.drawOffer && s0.drawOffer !== mover ? null : s0.drawOffer, pauseReq: s0.pauseReq && s0.pauseReq !== mover ? null : s0.pauseReq,
  });
  if (ev.e || st.over) kick();                                        // game over: fetch the final state (ratings follow)
  else if (document.hidden && ns.turn === s0.you) turnAlert((s0.players[mover] || {}).name || 'Your opponent');   // tab in the background
}

// ---------- sign in ----------
const soloMe = () => { try { const s = JSON.parse(localStorage.getItem('chess:solo')); return s && user && s.n === user.name ? s : null; } catch { return null; } };   // signed up with only a name (public/solo.js)
function finishAuth(r) {
  document.body.classList.remove('visitor');
  const adm = !!(user && user.name === r.name && user.admin);         // the check beside a page opened straight away: still the same admin (the server checks every call anyway)
  user = { name: r.name, token: r.token, topic: r.topic, srv: r.srv, ns: r.ns || '', ...(r.guest ? { guest: true } : {}), ...(adm ? { admin: true } : {}) };
  if (r.ratings) myRatings = r.ratings;
  localStorage.setItem('chess:user', JSON.stringify(user));
  visitSoon();
  // the sidebar account card: filled here too, so it isn't left as placeholders when a game link opens straight into a game
  $('#meName').textContent = r.name; paintMyRating();
  if (r.w != null) $('#meRec').textContent = `${r.w}W ${r.l}L ${r.d}D`;
}
// ----- visitor log (lib/visits.js): tells the server this page is open, for the admin page's Visitors panel -----
// When it opens, after signing in, every 3 seconds in a visitor's first half minute, every 15 until two minutes, and every 2 minutes after that while it is on screen. The browser id is random and says nothing about the person.
// With it goes what was used since the last one: seconds on each page, how often each kind of thing was done, what went wrong, and
// where they are now. Only the fixed words below are sent, and the browser's own message when the page broke: never what anyone typed, a chat, a move or a name.
const VISIT = { at: 0, as: null, timer: 0, input: Date.now(), pg: {}, did: {},
  land: (() => { const p = location.pathname, q = new URLSearchParams(location.search); return /^\/(p\d+|puzzle)$/.test(p) ? 'puzzle' : /^\/(learn-|7days$)/.test(p) || q.has('learn') ? 'lesson' : q.has('play') ? 'invite' : q.has('join') ? 'join' : q.has('game') ? 'game' : 'home'; })() };
const track = (k, n = 1) => { VISIT.did[k] = (VISIT.did[k] || 0) + n; };
const TRACK = { guest_start: 'guest', guest_join: 'gjoin', guest_club_create: 'club', guest_club_join: 'club', signup: 'signup', login: 'login', signin_link: 'login', signup_name: 'signup', signup_email: 'kept', access_request: 'asked', create: 'newgame', join: 'joingame', challenge: 'challenge', accept: 'accept',
  move: 'move', resign: 'resign', rematch: 'rematch', chat_send: 'chat', game_chat_send: 'chat', lounge_chat: 'chat', tour_chat_send: 'chat', puzzle_move: 'puzzle', reel_puzzle_try: 'puzzle', reel_puzzle_play: 'puzzle', study_ask: 'study', tour_join: 'tour', tour_create: 'tour', mm_join: 'anon', reel_react: 'react', poll_vote: 'vote', feat_vote: 'vote', feat_add: 'idea' };
function trackApi(route, r, opts) {
  if (route === 'visit' || !r) return;
  if (r.ok) { if (TRACK[route]) track(TRACK[route]); return; }
  if (!r.status) { if (!document.hidden && !(opts && opts.signal && opts.signal.aborted)) track('f_net'); return; }
  const e = String(r.error || '');
  if (r.status >= 500) track('f_busy');
  else if (route === 'signup' || route === 'signup_name') track(/server code|enter the/i.test(e) ? 'f_code' : /taken|already/i.test(e) ? 'f_taken' : 'f_signup');
  else if (route === 'login') track('f_login');
  else if (route.startsWith('guest_') && TRACK[route]) track('f_guest');
}
// the page someone is on, in one word
function visitPage() {
  const v = document.body.dataset.view;
  if (v === 'welcome') return !$('#reqBox').classList.contains('hidden') ? 'ask' : $('#authPanel').classList.contains('hidden') ? 'welcome' : authMode === 'up' ? 'signup' : 'login';
  if (v !== 'game') return v;
  if (isArchive()) return 'replay';
  if (isBot()) return botGame.local ? 'local' : 'bot';
  return !snap || !snap.players ? 'game' : !(snap.players.w && snap.players.b) ? 'waiting' : snap.you === 'w' || snap.you === 'b' ? 'game' : 'watch';
}
// ...and how their game ended, when they are looking at a finished one
function visitState() {
  const p = visitPage(), st = (p === 'game' || p === 'bot') && snap && snap.status;
  return st && st.over ? (st.result === snap.you ? 'won' : st.result === 'w' || st.result === 'b' ? 'lost' : 'drew') : p;
}
['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'].forEach((ev) => addEventListener(ev, () => { VISIT.input = Date.now(); }, { passive: true, capture: true }));
setInterval(() => { try { if (document.hidden) return; const p = visitPage(); if (p === 'waiting' || Date.now() - VISIT.input < (/^(game|bot|local|watch|analysis|puzzles)$/.test(p) ? 180e3 : 60e3)) VISIT.pg[p] = (VISIT.pg[p] || 0) + 1; } catch {} }, 1000);   // a minute without a touch is not using it (three at a board: thinking)
// only errors of the site's own files: an extension, or the scripts that Instagram's and Facebook's browser adds to every page ("Java object is gone"), break without the page noticing
const ourFile = (f) => [location.origin + '/', self.CDN].some((x) => x && f.startsWith(x)) && !/navigation_performance_logger/.test(f);
addEventListener('error', (e) => { if (e.message && e.filename && ourFile(e.filename) && !/Java object is gone/.test(e.message)) { track('f_js'); VISIT.err = `${e.message} (${e.filename.split(/[?#]/)[0].split('/').pop() || 'page'}:${e.lineno})`.slice(0, 160); } });
addEventListener('load', () => { if (performance.now() > 6000) track('f_slow'); });
$('#authForm').addEventListener('input', () => { if (!VISIT.typed) { VISIT.typed = true; track('typed'); } });
const visitId = () => { try { let v = localStorage.getItem('chess:vid'); if (!v) localStorage.setItem('chess:vid', (v = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => (x % 36).toString(36)).join(''))); return v; } catch { return ''; } };
function visitPing(leaving) {
  const as = user ? user.name : '', gap = leaving ? 0 : as !== VISIT.as ? 0 : (!user || user.guest) && performance.now() < 120e3 ? (performance.now() < 32e3 ? 2900 : 14e3) * SLOW : 110e3 * SLOW;   // a visitor's first two minutes are told often: most leave in them, and phones often close a page without letting it say so
  if (leaving && VISIT.at && !Object.keys(VISIT.pg).length && !Object.keys(VISIT.did).length && !VISIT.got) return;   // nothing new to tell
  if ((document.hidden && !leaving) || (!VISIT.at && !leaving && performance.now() < 1200) || Date.now() - VISIT.at < gap) return;
  const v = visitId(); if (!v) return;
  VISIT.at = Date.now(); VISIT.as = as;
  const from = (() => { try { const u = new URL(document.referrer); return u.host === location.host ? '' : u.hostname; } catch { return ''; } })();
  const pg = VISIT.pg, did = VISIT.did, got = VISIT.got, err = VISIT.err; VISIT.pg = {}; VISIT.did = {}; VISIT.got = null; VISIT.err = '';
  let st = ''; try { st = visitState(); } catch {}
  api('visit', { v, pg, did, st, land: VISIT.land, ...(got ? { got } : {}), ...(err ? { err } : {}), ...(from ? { from } : {}), ...(navigator.webdriver ? { auto: 1 } : {}) }, { keepalive: true }).then((r) => {
    if (!r.ok) for (const [to, was] of [[VISIT.pg, pg], [VISIT.did, did]]) for (const k in was) to[k] = (to[k] || 0) + was[k];   // not received: sent with the next one
    if (!r.ok) { VISIT.got = VISIT.got || got; VISIT.err = VISIT.err || err; }
    else if (r.msg && r.msg.i > (VISIT.msgAt || 0)) { VISIT.msg = r.msg; vnote(); }
  });
}
// a message an admin sent to this visitor (admin page, Visitors): a card in the corner, once, and never over a game being played
const VNOTE_GO = { friend: ['Play a friend', '/'], puzzle: ['Try a puzzle', '/puzzle'], learn: ['See the lessons', '/?learn'], signup: ['Sign up', '/?want=signup'], login: ['Log in', '/?want=login'], access: ['Request access', '/?want=access'], server: ['Request a server', '/?want=server'] };
function visitWant(w) { if (w === 'login') return showAuth('in'); showAuth('up'); if (w === 'access') reqOpen('join'); if (w === 'server') reqOpen('server'); }
function vnote() {
  const m = VISIT.msg; if (!m || document.hidden || $('#vnote') || (user && !user.guest)) return;
  if (/^(waiting|game|watch|bot|local)$/.test(visitPage()) && !(snap && snap.status && snap.status.over)) return;   // tried again every second, below
  VISIT.msg = null; VISIT.msgAt = m.i;
  const tell = (s) => { VISIT.got = { i: m.i, s }; VISIT.at = 0; visitPing(); }, go = user && !/^(puzzle|learn)$/.test(m.b) ? null : VNOTE_GO[m.b];   // a guest's own game is what those pages would open
  document.body.insertAdjacentHTML('beforeend', `<div id="vnote" role="status"><div class="vnh"><b>Message from the site</b><button type="button" id="vnX" aria-label="Close">✕</button></div><p>${esc(m.t)}</p>${go ? `<button type="button" class="primary" id="vnGo">${go[0]}</button>` : ''}</div>`);
  $('#vnX').onclick = () => { $('#vnote').remove(); tell(2); };
  if (go) $('#vnGo').onclick = () => { $('#vnote').remove(); tell(3); const w = go[1].split('want=')[1]; if (document.body.dataset.view === 'welcome' && w) visitWant(w); else if (document.body.dataset.view === 'welcome' && go[1] === '/') $('#gName').focus(); else location.href = go[1]; };
  tell(1);
}
setInterval(() => { if (VISIT.msg) vnote(); }, 1000);
function visitSoon() { clearTimeout(VISIT.timer); VISIT.timer = setTimeout(visitPing, 1200); }
setInterval(() => visitPing(), 1e3);   // visitPing decides when one is due
addEventListener('pagehide', () => visitPing(true));
document.addEventListener('visibilitychange', () => { if (!document.hidden) visitPing(); else visitPing(true); });
async function login(name, token) {
  const r = await api('resume', { name, token });
  if (r.ok) finishAuth(r);
  return r;
}
// modes: 'up' sign up · 'in' log in · 'forgot' recovery code + new password · 'mail' email a reset link · 'reset' from a reset link
let authMode = 'up', resetToken = null, mailReset = null;
let wantAdmin = false;
const AUTH_GO = { up: 'Sign up', in: 'Log in', forgot: 'Set new password', mail: 'Email me a link', reset: 'Set new password' };
const AUTH_INTRO = {
  forgot: 'Enter your email and the recovery code you saved when you signed up, then choose a new password.',
  mail: "We'll email you a link to choose a new password.",
  reset: 'Choose a new password for your account.',
};
function setMode(m) {
  authMode = m;
  if ($('#gooBox')) return;                              // finishing a Google sign-in: that form stays
  const recovering = m === 'forgot' || m === 'mail' || m === 'reset';
  $('#authTabs').classList.toggle('hidden', m === 'reset');
  $('#tabUp').classList.toggle('on', m === 'up'); $('#tabIn').classList.toggle('on', m !== 'up');
  $('#authIntro').classList.toggle('hidden', !recovering); $('#authIntro').textContent = AUTH_INTRO[m] || '';
  $('#nameRow').classList.toggle('hidden', m !== 'up');
  $('#srvRow').classList.toggle('hidden', m !== 'up'); $('#reqLinks').classList.toggle('hidden', m !== 'up');
  $('#emailRow').classList.toggle('hidden', m === 'reset');
  $('#codeRow').classList.toggle('hidden', m !== 'forgot');
  $('#passRow').classList.toggle('hidden', m === 'mail');
  $('#passLbl').textContent = recovering ? 'New password' : 'Password';
  $('#passIn').autocomplete = m === 'in' ? 'current-password' : 'new-password';
  $('#passIn').placeholder = m === 'in' ? '' : 'At least 8 characters';
  $('#go').textContent = AUTH_GO[m];
  $('#forgotLink').classList.toggle('hidden', m !== 'in');
  $('#backLink').classList.toggle('hidden', !recovering);
  $('#mailLink').classList.toggle('hidden', m !== 'forgot' || !mailReset);
  $('#mailLink').textContent = 'Email me a reset link instead';
  $('#werr').textContent = ''; $('#wok').textContent = ''; if (window.Goo) Goo.visible();
}
setMode('up');                                                    // the first paint matches the Sign up tab
// the landing page: one name box and "Play a friend now"; the account forms open from the two small links
const showAuth = (m) => { $('#authPanel').classList.remove('hidden'); setMode(m); $('#authPanel').scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => $(m === 'up' ? '#nameIn' : '#emailIn').focus({ preventScroll: true }), 300); };
$('#ctaUp').onclick = () => showAuth('up'); $('#ctaIn').onclick = () => showAuth('in');
(() => {   // the first front-page puzzle, still, until public/landing.js makes it playable
  const el = $('#gBoard'); if (!el) return;
  '2r1r2k/1b1n3q/p3pNp1/1p1pP1P1/2pP1P2/2P1B3/P1P3K1/3B3R'.split('/').forEach((row, r) => { let f = 0; for (const ch of row) { if (/\d/.test(ch)) { for (let k = 0; k < +ch; k++, f++) el.insertAdjacentHTML('beforeend', `<i class="${(r + f) % 2 ? 'd' : ''}"></i>`); } else { const p = (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase(); el.insertAdjacentHTML('beforeend', `<i class="${(r + f) % 2 ? 'd' : ''}"><img alt="" src="${PIECE_HOME}${p}.svg" ${pieceFallback(p)}></i>`); f++; } } });
})();
let guestLoad = null, gooLoad = null, clubInv;
const gooJs = () => gooLoad || (gooLoad = loadScript('/google.js').catch((e) => { gooLoad = null; throw e; }));   // once: it remembers the sign-in being finished
const guestJs = () => guestLoad || (guestLoad = loadScript('/guest.js').catch((e) => { guestLoad = null; throw e; }));
$('#gForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await guestJs(); } catch { $('#gErr').textContent = 'Could not load. Check your connection.'; return; }
  Guest.start($('#gName').value);
});
api('guest_status').then((r) => { if (r.ok && r.google && !(user && !user.guest)) gooJs().then(() => Goo.mount(r.google)).catch(() => {}); if (r.ok && r.on === false) { $('#gForm').classList.add('hidden'); $('#gForm').insertAdjacentHTML('afterend', '<p class="muted" id="gOff">Playing without an account is switched off right now. Log in or sign up to play.</p>'); } });
$('#tabUp').onclick = () => setMode('up');
$('#tabIn').onclick = () => setMode('in');
$('#backLink').onclick = () => { resetToken = null; history.replaceState(null, '', '/'); setMode('in'); };
$('#mailLink').onclick = () => setMode('mail');
$('#forgotLink').onclick = async () => {
  setMode('forgot');
  if (mailReset === null) {                              // is email reset available on this server?
    const c = await api('config');
    mailReset = !!(c.ok && c.mail);
    if (authMode === 'forgot') $('#mailLink').classList.toggle('hidden', !mailReset);
  }
};
$('#authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const m = authMode;
  if (m === 'in') { const miss = ['#emailIn', '#passIn'].find((x) => !$(x).value.trim()); if (miss) { $('#werr').textContent = miss === '#emailIn' ? 'Type your email first.' : 'Type your password first.'; return $(miss).focus(); } }
  const body = { email: $('#emailIn').value, password: $('#passIn').value };
  if (m === 'up') { body.username = $('#nameIn').value; body.server = $('#srvIn').value; }
  if (m === 'forgot') body.code = $('#recIn').value;
  if (m === 'reset') body.token = resetToken;
  $('#go').disabled = true; $('#werr').textContent = ''; $('#wok').textContent = '';
  const r = await api({ up: 'signup', in: 'login', forgot: 'recover', mail: 'forgot', reset: 'reset_password' }[m], body);
  $('#go').disabled = false;
  if (!r.ok) return ($('#werr').textContent = r.error);
  if (m === 'mail') return ($('#wok').textContent = r.msg);
  $('#passIn').value = ''; $('#recIn').value = '';
  finishAuth(r);
  if (m === 'reset') { resetToken = null; history.replaceState(null, '', '/'); }
  if (r.recovery) return showRecovery(r.recovery);       // new account, or the old code was just used up
  start();
});
// Show a freshly made recovery code once, then carry on into the app.
function showRecovery(code) {
  $('#authPanel').classList.remove('hidden'); $('#authForm').classList.add('hidden'); $('#authTabs').classList.add('hidden');
  $('#recCode').textContent = code; try { sessionStorage.setItem('chess:newrec', JSON.stringify([user && user.name, code])); } catch {}   // this tab only, until "I've saved it": a refresh must not lose it
  $('#recCopy').textContent = 'Copy';
  $('#recoverBox').classList.remove('hidden'); $('#recoverBox').scrollIntoView({ block: 'center' });
}
$('#recCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#recCode').textContent); $('#recCopy').textContent = 'Copied'; } catch { $('#recCopy').textContent = 'Select and copy it'; } };
$('#recDone').onclick = () => {
  try { sessionStorage.removeItem('chess:newrec'); } catch {}
  $('#recoverBox').classList.add('hidden'); $('#authForm').classList.remove('hidden'); $('#recCode').textContent = '';
  setMode('in');
  start();
};
// ---- request access / request a server (no code needed): an admin decides which server ----
function reqOpen(kind) {
  $('#authForm').classList.add('hidden'); if (window.Goo) Goo.visible(); $('#authTabs').classList.add('hidden'); $('#reqBox').classList.remove('hidden');
  $('#reqBox').dataset.kind = kind; $('#reqErr').textContent = ''; $('#reqOk').textContent = ''; $('#reqGo').disabled = false;
  $('#reqTitle').textContent = kind === 'server' ? 'Request a server' : 'Request access';
  $('#reqIntro').textContent = kind === 'server' ? 'Want a space for your own group? Tell us who you are and what to call it. When it is approved you get an invite link to share.' : 'No server code? Ask to be let in. An admin picks the server for you; once approved, just sign up with this email address (no code needed).';
  $('#reqSrvRow').classList.toggle('hidden', kind !== 'server');
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-req]'); if (b) reqOpen(b.dataset.req); });
$('#reqBack').onclick = () => { $('#reqBox').classList.add('hidden'); $('#authForm').classList.remove('hidden'); $('#authTabs').classList.remove('hidden'); if (window.Goo) Goo.visible(); };
$('#reqBox').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#reqErr').textContent = ''; $('#reqOk').textContent = ''; $('#reqGo').disabled = true;
  const r = await api('access_request', { kind: $('#reqBox').dataset.kind, name: $('#reqName').value, email: $('#reqEmail').value, serverName: $('#reqSrv').value, note: $('#reqNote').value, website: $('#reqWeb').value });
  if (!r.ok) { $('#reqErr').textContent = r.error || 'Could not send that.'; $('#reqGo').disabled = false; return; }
  $('#reqOk').textContent = r.approved ? 'You are already approved: go back and sign up with this email.' : 'Request sent. When an admin approves it, come back and sign up with this email address.';
});
(() => { const b = $('#userMenuBtn'), m = $('#userMenu');
  const set = (o) => { m.classList.toggle('hidden', !o); b.setAttribute('aria-expanded', o); };
  b.onclick = (e) => { e.stopPropagation(); set(m.classList.contains('hidden')); };
  m.addEventListener('click', () => set(false));
  document.addEventListener('click', (e) => { if (!m.contains(e.target) && e.target !== b) set(false); });
  document.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || m.classList.contains('hidden')) return; const back = m.contains(document.activeElement); set(false); if (back) b.focus(); });
})();
// phones: the pages are one row that slides sideways; Menu opens it as a full list
(() => { const b = $('#navMenu'), s = document.querySelector('.side'), n = s.querySelector('.nav');
  const set = (o) => { s.classList.toggle('open', o); b.setAttribute('aria-expanded', o); };
  b.onclick = (e) => { set(!s.classList.contains('open')); if (!e.detail && s.classList.contains('open')) n.querySelector('button:not(.hidden)').focus(); };   // by keyboard: into the list, which comes before this button
  document.addEventListener('click', (e) => { if (!b.contains(e.target) && (!n.contains(e.target) || e.target.closest('button'))) set(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && s.classList.contains('open')) { set(false); b.focus(); } });
})();
$('#signout').onclick = () => { if (soloMe()) { if (!confirm('This account has no email, so if you sign out you can never get back in. Your streak and progress will be gone. Sign out anyway?')) return; localStorage.removeItem('chess:solo'); } localStorage.removeItem('chess:user'); localStorage.removeItem('chess:me'); location.href = '/'; };

const HANDOFF_FROM = ['https://chess-30.netlify.app'];   // old addresses whose sign-in is taken along (public/moving.html)
async function boot() {
  const rt = new URLSearchParams(location.search).get('reset');
  if (rt) { resetToken = rt; $('#authPanel').classList.remove('hidden'); setMode('reset'); return show('welcome'); }
  // arriving from the old address (public/moving.html): it brings the sign-in from there after #, so nobody has to log
  // in again after a move. Taken only from the old address, only when nobody is signed in here, and checked by the server.
  const hand = /^#handoff=(.+)$/.exec(location.hash);
  if (hand) {
    history.replaceState(null, '', location.pathname + location.search);   // out of the address bar and history
    const from = (() => { try { return new URL(document.referrer).origin; } catch { return ''; } })();
    if (HANDOFF_FROM.includes(from) && !localStorage.getItem('chess:user')) {
      try { const h = JSON.parse(decodeURIComponent(hand[1])); if (h && h.name && h.token) await login(String(h.name), String(h.token)); } catch {}
    }
  }
  // back from "Continue with Google" (public/google.js): signed in, or one more question on the front page
  const goo = /^#(?=.*\bstate=)(?=.*\b(?:id_token|error)=)(.+)$/.exec(location.hash);
  if (goo) { if (localStorage.getItem('chess:user') && !JSON.parse(localStorage.getItem('chess:user')).guest) history.replaceState(null, '', '/'); else try { await gooJs(); await Goo.back(new URLSearchParams(goo[1])); } catch { history.replaceState(null, '', '/'); $('#werr').textContent = 'Could not load. Check your connection and try again.'; } }
  // a personal sign-in link from an email to everyone (?signin=…, works once): signs you in, unless you already are
  const sl = new URLSearchParams(location.search).get('signin');
  if (sl) {
    const q = new URLSearchParams(location.search); q.delete('signin');
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));   // out of the address bar and history
    if (!localStorage.getItem('chess:user')) { const r = await api('signin_link', { code: sl }); if (r.ok) finishAuth(r); else $('#werr').textContent = r.error || ''; }
  }
  const saved = (() => { try { return JSON.parse(localStorage.getItem('chess:user')); } catch { return null; } })();
  if (reelPath() !== null && !(saved && saved.token && !saved.guest)) {             // the link in a reel's caption (/p12): its puzzle, for everyone, on the site's puzzle page
    document.body.classList.add('visitor');
    return enterPuzzles({ reel: reelPath(), guest: saved && saved.guest });
  }
  if (lessonPath() !== null && !(saved && saved.token && !saved.guest)) {            // a tip reel's lesson (/learn-fork): the lessons need no account either
    try { await loadScript('/gate.js'); Gate.shell(); } catch {}
    return enterLearn(null, lessonPath());
  }
  const play = new URLSearchParams(location.search).get('play');                  // a guest invite link: ?play=<invite>
  if (saved && saved.guest) { try { await guestJs(); return Guest.resume(saved); } catch { $('#werr').textContent = 'Could not load. Check your connection, then reload the page.'; return show('welcome'); } }
  if (play && !(saved && saved.token)) { try { await guestJs(); return Guest.invite(play); } catch { $('#werr').textContent = 'Could not load. Check your connection, then reload the page.'; return show('welcome'); } }
  // signed in before: start straight away with the saved sign-in (and the last home page, see paintLobby) instead of
  // waiting for a round trip first. The check runs alongside; every call refuses a bad token anyway (401: sign in again).
  if (saved && saved.token && saved.topic) {
    user = saved; $('#meName').textContent = saved.name; paintMyRating();
    login(saved.name, saved.token).then((r) => { if (r.status === 401) { localStorage.removeItem('chess:user'); localStorage.removeItem(ME_KEY); location.reload(); } });
    return start();
  }
  if (saved) {
    const r = await patient(() => login(saved.name, saved.token));   // no answer: the server is waking up (the page says so), not the account
    if (r.ok) return start();
    if (noAnswer(r) || r.status >= 500) $('#werr').textContent = "Couldn't reach the server. Check your connection, then reload the page.";
  }
  const join = new URLSearchParams(location.search).get('join');      // an invite link: ?join=<server code>
  if (join) { $('#srvIn').value = join.toUpperCase().slice(0, 12); history.replaceState(null, '', '/'); $('#authPanel').classList.remove('hidden'); }
  show('welcome');
  Promise.all([loadScript('/boardkit.js'), loadScript('/landing.js')]).then(() => Landing.mount()).catch(() => {});   // without it the page is the form and a still board
  if (goo && window.Goo) Goo.finish();
  const want = new URLSearchParams(location.search).get('want');      // the button of a message to a visitor
  if (want) { history.replaceState(null, '', '/'); visitWant(want); }
  if (new URLSearchParams(location.search).has('game')) { showAuth('in'); $('#authIntro').textContent = 'A friend sent you a game. Log in or sign up and you go straight to it.'; $('#authIntro').classList.remove('hidden'); }
  if (new URLSearchParams(location.search).has('race')) { showAuth('in'); $('#authIntro').textContent = 'You are invited to a puzzle race. Log in or sign up and you go straight to it.'; $('#authIntro').classList.remove('hidden'); }
  if (new URLSearchParams(location.search).has('tour')) { showAuth('in'); $('#authIntro').textContent = 'You are invited to a tournament. Log in or sign up and you go straight to it.'; $('#authIntro').classList.remove('hidden'); }
}
const lessonPath = () => { const m = /^\/(?:learn-([a-z]+)|(7days))$/.exec(location.pathname); return m ? m[1] || m[2] : new URLSearchParams(location.search).has('learn') ? '' : null; };   // the lesson a tip reel links to; '' is the list, null: neither
const reelPath = () => { const m = /^\/(?:puzzle|p(\d{1,6}))$/.exec(location.pathname); return m ? +(m[1] || new URLSearchParams(location.search).get('n')) || 0 : null; };   // null: not a reel puzzle's address
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
window.addEventListener('popstate', () => { if (user && !user.guest && !document.body.classList.contains('visitor')) start(); });
async function start() { resumeMoves(); const my = routing = {}; addrSeq++; try { await openAddress(); } finally { if (routing === my) routing = null; } }
async function openAddress() {   // the page this address stands for
  try { const n = JSON.parse(sessionStorage.getItem('chess:newrec')); if (n && n[1] && n[0] === user.name) { show('welcome'); return showRecovery(n[1]); } } catch {}
  ensureSessionSubs();
  const params = new URLSearchParams(location.search);
  if (reelPath() !== null) return enterPuzzles({ reel: reelPath() });
  if (params.has('daily')) return enterPuzzles({ daily: true });
  if (params.get('race')) return enterPuzzles({ race: params.get('race') });
  if (params.has('puzzles')) return enterPuzzles();
  if (params.has('records')) return enterRecords();
  if (params.has('wc')) return enterWc();
  if (params.has('anon')) return enterAnon();
  if (params.has('analysis')) return enterAnalysis();
  if (params.has('study')) return enterStudy();
  if (lessonPath() !== null) return enterLearn(null, lessonPath());
  if (!COACH_ARCHIVED && params.get('coach') === 'game') { const b = botLoad('chess:coachgame'); if (b) return enterBot(b); }
  if (!COACH_ARCHIVED && params.has('coach')) return enterCoach();
  if (params.has('tour')) return enterTours(params.get('tour'));
  if (params.has('tours')) return enterTours();
  if (!ROOMS_ARCHIVED && params.has('lounge')) return enterLounge(params.get('lounge'));
  if (!ROOMS_ARCHIVED && params.has('lounges')) return enterLounge();
  if (params.has('rival')) return enterRivals(params.get('rival'));
  if (params.has('rivalry')) { const [a, b] = String(params.get('rivalry')).split('~'); if (a && b) return enterRivals(null, { a, b }); }
  if (params.has('rivals')) return enterRivals();
  if (params.has('reel')) return enterReels({ id: params.get('reel') });
  if (params.has('reels')) return enterReels();
  if (params.has('live')) return enterTune();
  if (params.has('profile')) return enterProfile(params.get('profile') || user.name);
  if (params.has('owner')) return enterOwner();
  if (params.has('admin')) { if (user.admin) return enterAdmin(params.get('admin')); wantAdmin = true; }
  const q = params.get('game'), aid = params.get('archive');
  if (aid) return enterArchive(aid);
  if (params.has('bot')) { const b = botLoad(); if (b) return enterBot(b); }
  if (params.has('local')) { const b = botLoad('chess:local'); if (b) return enterBot(b); }
  if (q) { const s = showSeq, a = addrSeq, r = await patient(() => (s === showSeq && a === addrSeq ? api('join', { code: q }) : { status: 0, ok: false, error: 'left' })); if (s !== showSeq || a !== addrSeq) return; if (r.ok) return enterGame(r.code, r.snap); }
  enterLobby();
}

// ---------- lobby ----------
// the Play card remembers the last mode, time control and colour on this device
const PLAY = (() => { try { return JSON.parse(localStorage.getItem('chess:play')) || {}; } catch { return {}; } })();
const playKeep = (o) => { Object.assign(PLAY, o); try { localStorage.setItem('chess:play', JSON.stringify(PLAY)); } catch {} };
document.querySelectorAll('#colorRow .colorpick button').forEach((b) => b.onclick = () => {
  document.querySelectorAll('#colorRow .colorpick button').forEach((x) => x.classList.toggle('on', x === b));
  pickColor = b.dataset.c; playKeep({ color: pickColor });
});
{ const b = document.querySelector(`#colorRow [data-c="${PLAY.color === 'w' || PLAY.color === 'b' ? PLAY.color : 'r'}"]`); if (b && !b.classList.contains('on')) b.onclick(); }
// what screen readers are told about the picked mode, time, colour and format
{ const G = '#modeTabs button, #tcgrid button, #colorRow button, #fmtPick button, #levels button', say = () => document.querySelectorAll(G).forEach((b) => { const v = String(b.classList.contains('on')); if (b.getAttribute('aria-pressed') !== v) b.setAttribute('aria-pressed', v); });
  say(); new MutationObserver(say).observe($('#playcard'), { subtree: true, attributes: true, attributeFilter: ['class'] }); }
// an error on the Play card: under it, and as a pop-up when that is below the edge of the screen
const playErr = (msg) => { $('#err').textContent = msg || 'Something went wrong.'; if (!onScreen('#err')) showToast('⚠', esc(msg || 'Something went wrong.'), ''); };
$('#create').onclick = async () => {
  if ($('#create').disabled) return;                       // a double click makes one game
  $('#create').disabled = true; $('#err').textContent = '';
  const r = await api('create', { color: pickColor === 'r' ? null : pickColor, tc: tcOf(), match: fmtOf() });
  $('#create').disabled = false;
  r.ok ? enterGame(r.code, r.snap) : playErr(r.error);
};
$('#join').onclick = async () => {
  if (!$('#code').value.trim()) { playErr('Type the game code first.'); return $('#code').focus(); }
  $('#err').textContent = '';
  const r = await api('join', { code: $('#code').value.trim().toUpperCase() });
  r.ok ? enterGame(r.code, r.snap) : playErr(r.error);
};
$('#code').addEventListener('keydown', (e) => e.key === 'Enter' && $('#join').click());
// ----- head-to-head match format: applies to Create game and to challenges -----
let pickFmt = '';
try { pickFmt = localStorage.getItem('chess:fmt') || ''; } catch {}
const fmtOf = (k = pickFmt) => { const m = /^(bo|ft|mar)(\d*)$/.exec(k); return m ? Match.clean({ fmt: m[1], n: +m[2] || 0 }) : null; };
const FMT_DESC = {
  bo: (n) => `Up to ${n} games, colours alternate. A win is 1 point, a draw ½: first past ${n / 2} takes the match. Level at the end? One Armageddon decider.`,
  ft: (n) => `Keep playing until one of you has ${n} wins. Draws don't count. Colours alternate.`,
  mar: () => 'Back to back for as long as you like, with a running score and streaks. Either of you can stop it between games.',
};
function paintFmt() {
  const f = fmtOf();
  if (!f) pickFmt = '';
  document.querySelectorAll('#fmtPick button').forEach((b) => b.classList.toggle('on', b.dataset.f === pickFmt));
  setText($('#fmtDesc'), f ? FMT_DESC[f.fmt](f.n) : '');
  setText($('#create'), f ? 'Create match' : 'Create game');
  setText($('#localStart'), f ? 'Start pass & play match' : 'Start pass & play');
}
$('#fmtPick').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-f]'); if (!b) return;
  pickFmt = b.dataset.f;
  try { localStorage.setItem('chess:fmt', pickFmt); } catch {}
  paintFmt();
});
paintFmt();
// ----- challenges: instant feedback, one at a time, no duplicate requests -----
let curInbox = [], curOut = null, localOut = null, challengeSending = false, bannerSig = '';
const busyIds = new Set(), goneIds = new Set(), hiddenOut = new Set();
const baseTitle = 'Chess With Friends';

const onScreen = (s) => { const b = $(s).getBoundingClientRect(); return b.width > 0 && b.bottom > 0 && b.top < innerHeight; };
async function challenge(name) {
  name = String(name || '').trim();
  if (challengeSending) return;                            // ignore repeat clicks
  if (!name) return playErr('Type a username first.');
  if (curOut && curOut.status === 'pending') { if (curOut.to.toLowerCase() !== name.toLowerCase()) showToast('⚔', `You are already waiting for <span class="ct-n">${esc(curOut.to)}</span>`, 'Cancel that challenge at the top of the main page first'); return; }
  if (!$('#chatToast').classList.contains('chmid')) hideChatToast();   // an earlier "no player with that name"
  challengeSending = true;
  localOut = { to: name, ts: Date.now() };
  $('#err').textContent = '';
  syncChallenges(curInbox, null);                                                       // banner + disabled buttons right now
  const r = await api('challenge', { to: name, tc: tcOf(), match: fmtOf() });
  challengeSending = false;
  if (!r.ok) { localOut = null; $('#err').textContent = r.error; if (!onScreen('#err')) showToast('⚔', esc(r.error || 'Could not send the challenge.'), ''); syncChallenges(curInbox, null); return; }
  if (!onScreen('#banners')) showToast('⚔', `Challenge sent to <span class="ct-n">${esc(name)}</span>`, 'You can cancel it at the top of the main page');
  if (localOut) localOut.id = r.id;
  if (r.tour) tourStakes(r.tour);
  pollLobby(false);
}
// You challenged someone you have a tournament match with: offer to play that instead (more is at stake, and it moves the tournament on)
function tourStakes(t) {
  sfx('challenge');
  showToast('🏆', `<span class="ct-n">${esc(t.opp)}</span> <span class="ct-t">is your opponent in ${esc(t.name)} (${esc(t.stage)}) too. Raise the stakes and play the tournament match instead?</span>
    <div class="ct-acts"><button class="small primary" data-tst="play">Play the tournament match</button><button class="small" data-tst="keep">Keep it friendly</button></div>`, 'Your friendly challenge is still sent until you choose');
  const el = $('#chatToast'); el.dataset.tst = JSON.stringify({ id: t.id, fx: t.fx });
  clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 30000);
}
$('#chBtn').onclick = () => challenge($('#chName').value);
$('#chName').addEventListener('keydown', (e) => e.key === 'Enter' && $('#chBtn').click());
$('#lb').addEventListener('click', (e) => { const b = e.target.closest('[data-ch]'); if (b && !b.disabled) challenge(b.dataset.ch); });

function syncChallenges(inbox, outbox) {
  curInbox = inbox.filter((c) => !goneIds.has(c.id));
  let o = outbox;
  if (o && o.status === 'accepted' && view !== 'game') { answerAlert('accepted', o.to, o.code); localOut = null; api('cancel'); return enterGame(o.code); }  // jump straight in
  if (o && o.status === 'declined' && !(o.id && hiddenOut.has(o.id))) answerAlert('declined', o.to, o.id);
  if (o && o.id && hiddenOut.has(o.id)) o = null;
  if (o) { if (o.status !== 'pending' || !localOut || o.id === localOut.id || !localOut.id) localOut = null; }
  if (!o && localOut) { if (Date.now() - localOut.ts < 6000) o = { status: 'pending', to: localOut.to, local: true }; else localOut = null; }
  if (curOut && curOut.status === 'pending' && !curOut.place && !o && Date.now() - (curOut.ts || Date.now()) > 9.5 * 60e3) { chExpired = curOut.to; bannerSig = ''; }   // gone by itself after 10 minutes
  if (o) chExpired = '';
  curOut = o;
  const fresh = curInbox.filter((c) => !seenChIds.has(c.id));
  fresh.forEach((c) => seenChIds.add(c.id));
  if (fresh.length) alertChallenge(fresh[fresh.length - 1]);
  { const t = $('#chatToast'); if (t.dataset.ch && !curInbox.some((c) => c.id === t.dataset.ch) && !busyIds.has(t.dataset.ch)) hideChatToast(); }   // cancelled, answered elsewhere or expired
  document.title = curInbox.length ? `(${curInbox.length}) Challenge · Chess` : viewTitle();
  renderBanners();
  paintChallengeButtons();
}
// my challenge was answered: a sound, plus a system notification when the tab is in the background (once per answer)
const answeredSeen = new Set();
function answerAlert(kind, who, key) {
  const k = kind + ':' + (key || who);
  if (answeredSeen.has(k)) return;
  answeredSeen.add(k);
  sfx(kind === 'accepted' ? 'chAccepted' : 'chDeclined');
  if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const n = kind === 'accepted'
      ? new Notification(`${who} accepted your challenge`, { body: 'The game has started — your clock may be running!', tag: 'chess-answer' })
      : new Notification(`${who} declined your challenge`, { body: 'Challenge someone else from the lobby.', tag: 'chess-answer' });
    n.onclick = () => { window.focus(); n.close(); };
  } catch {}
}
// a new incoming challenge: chime (unless sound is off) and, if the tab is in the background, a system notification
const seenChIds = new Set();
function alertChallenge(c) {
  sfx('challenge');
  // the same pop-up as a chat ping in a game, wherever you are (lobby included). Mid-game you can only decline:
  // accepting would start a second game while your clock runs, so it waits in the lobby until you've finished.
  const playing = view === 'game' && snap && !snap.status.over && (snap.you === 'w' || snap.you === 'b');
  if (!crunch()) {
    if (playing) {                                                        // mid-game: a small ping at the top, like a chat message, off the board
      showToast('⚔', `<span class="ct-n">${esc(c.from)}</span>${c.fromElo ? ` <span class="muted">(${esc(String(c.fromElo))})</span>` : ''}: <span class="ct-t">challenges you · ${esc(tcLabel(c.tc))}</span>
        <div class="ct-acts"><button class="small" data-tca="decline" data-id="${esc(c.id)}">Decline</button></div>`, 'Finish your game first: it waits in the lobby');
      const t = $('#chatToast'); t.dataset.ch = c.id;
      clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 8000);
    } else {
      const cat = catOfTc(c.tc), catName = cat[0].toUpperCase() + cat.slice(1);
      showToast('', '', '');
      const t = $('#chatToast'); t.dataset.ch = c.id; t.dataset.lobby = '1'; t.classList.add('chmid');
      t.setAttribute('role', 'alertdialog'); t.setAttribute('aria-label', `${c.from} challenges you`);
      t.innerHTML = `<div class="chp-av" aria-hidden="true">${esc(c.from[0].toUpperCase())}${avImg(c.from, 64)}<span class="chp-sw"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M9.5 6.5 14 2h3v3l-4.5 4.5M5 14l4 4M7 17l-3 3M3 19l2 2"/></svg></span></div>
        <div class="chp-k">${c.place ? 'Placement game' : 'Challenge'}</div>
        <div class="chp-n">${esc(c.from)}</div>
        <div class="chp-m">${c.place ? `New player · game ${esc(c.place.k)} of ${esc(c.place.of)} · ` : c.fromElo ? `<b>${esc(String(c.fromElo))}</b> · ` : ''}${esc(catName)} <b>${esc(tcLabel(c.tc))}</b></div>
        ${c.place ? '<span class="chp-x">Your rating can\'t drop in this game · sent to a few players, first to accept plays</span>' : ''}
        ${c.match ? `<span class="chp-x">${esc(Match.label(c.match))} match</span>` : ''}
        <div class="chp-a"><button data-tca="decline" data-id="${esc(c.id)}">Decline</button><button class="primary" data-tca="accept" data-id="${esc(c.id)}">Accept</button></div>
        <div class="chp-f">Expires in 10 minutes · Esc to close</div>`;
      clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 30000);   // someone is waiting
      const a = document.activeElement; if (!openDialog() && (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) t.querySelector('[data-tca="accept"]').focus({ preventScroll: true });
    }
  }
  if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(`${c.from} challenges you`, { body: `${c.fromElo} · ${tcLabel(c.tc)} — open Chess With Friends to accept`, tag: 'chess-challenge-' + c.id });
    n.onclick = () => { window.focus(); if (view !== 'lobby' && view !== 'game') enterLobby(); n.close(); };
  } catch {}
}
// "Enable challenge alerts": browsers only show the permission prompt from a click, so it lives on a button
function paintNotify() {
  const has = 'Notification' in window, perm = has ? Notification.permission : 'unsupported';
  $('#notifyRow').classList.toggle('hidden', perm === 'granted' || perm === 'unsupported');
  $('#notifyBtn').disabled = perm === 'denied';
  $('#notifyNote').textContent = perm === 'denied' ? 'Blocked — allow notifications for this site in your browser settings.' : 'Know when someone challenges you or it is your move.';
}
$('#notifyBtn').onclick = async () => {
  if (!('Notification' in window)) return;
  try { await Notification.requestPermission(); } catch {}
  paintNotify();
  if (Notification.permission === 'granted') { try { new Notification('Alerts are on', { body: "You'll get a pop-up when someone challenges you or it's your move." }); } catch {} }
};
paintNotify();
let chExpired = '', onlineNow = [];
function renderBanners() {
  const o = curOut, them = o && o.status === 'pending' && onlineNow.find((p) => p.name.toLowerCase() === o.to.toLowerCase()), st = them ? them.st : '';
  const sig = JSON.stringify([chExpired, st, curInbox.map((c) => c.id), o && [o.status, o.to], [...busyIds]]);
  if (sig === bannerSig) return;
  bannerSig = sig;
  let html = '';
  for (const c of curInbox) {
    const busy = busyIds.has(c.id);
    html += `<div class="banner"><span class="bpal">${Pals.svg('poke', 46)}<span>${c.place ? `<b>${esc(c.from)}</b> is new and needs placement game ${esc(c.place.k)} of ${esc(c.place.of)} — ${esc(tcLabel(c.tc))}. Your rating can't drop in it; first to accept plays.`
      : `<b>${esc(c.from)}</b> (${esc(c.fromElo)}) challenges you — ${esc(tcLabel(c.tc))}${c.match ? ` · <b>${Match.label(c.match)}</b> match` : ''}`}</span></span>
      <span><button class="primary small" data-a="accept" data-id="${esc(c.id)}" ${busy ? 'disabled' : ''}>${busy ? 'Joining…' : 'Accept'}</button>
      <button class="small" data-a="decline" data-id="${esc(c.id)}" ${busy ? 'disabled' : ''}>Decline</button></span></div>`;
  }
  if (o && o.status === 'pending')
    html += `<div class="banner"><span class="bpal">${Pals.svg('wait', 46)}<span>Challenge sent — waiting for <b>${esc(o.to)}</b> to accept…${st === 'offline' ? ` <span class="muted">${esc(o.to)} is offline and may not see it. It expires after 10 minutes.</span>` : st === 'playing' ? ` <span class="muted">${esc(o.to)} is in a game right now.</span>` : ''}</span></span><button class="small" data-a="cancel">Cancel</button></div>`;
  if (chExpired && !o)
    html += `<div class="banner warn"><span class="bpal">${Pals.svg('asleep', 46)}<span>No answer from <b>${esc(chExpired)}</b>: your challenge expired after 10 minutes.</span></span><span><button class="small" data-a="again">Challenge again</button> <button class="small" data-a="expired">OK</button></span></div>`;
  if (o && o.status === 'declined')
    html += `<div class="banner warn"><span class="bpal">${Pals.svg('oops', 46)}<span><b>${esc(o.to)}</b> declined your challenge.</span></span><button class="small" data-a="dismiss">OK</button></div>`;
  $('#banners').innerHTML = html;
  paintPlace();                                                     // its button turns into "waiting" while a placement request is out
}
let resultSig = '';
const resultBusy = new Set();
// someone played my clone
const cloneLine = (x, plain) => {
  const e = plain ? String : esc, them = e(x.from), mine = other(x.color), lvl = (Style.DIFF[x.diff] || Style.DIFF.true).label;
  const how = x.result === 'draw' ? `drew with it (${e(x.reason)})` : x.result === mine ? `lost to it by ${e(x.reason)}` : `beat it by ${e(x.reason)}`;
  return `${plain ? them : `<b>${them}</b>`} ${x.games > 1 ? `played your clone ${+x.games} times. Latest game (${lvl}): they` : `played your clone (${lvl}) and`} ${how} · ${Math.ceil(x.moves / 2)} moves`;
};
const cloneGone = new Set();                                             // dismissed here (a poll already in flight may still list them)
function renderClones(list) {
  setHTML($('#cloneBanners'), list.filter((x) => !cloneGone.has(x.id + ':' + x.ts)).map((x) => `<div class="banner clone"><span>${cloneLine(x)}</span>
    <span><button class="small" data-c="challenge" data-name="${esc(x.from)}">Challenge ${esc(x.from)}</button> <button class="small" data-c="dismiss" data-id="${esc(x.id)}" data-ts="${x.ts}">OK</button></span></div>`).join(''));
}
$('#cloneBanners').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-c]');
  if (!b) return;
  if (b.dataset.c === 'challenge') return challenge(b.dataset.name);
  cloneGone.add(b.dataset.id + ':' + b.dataset.ts);
  b.closest('.banner').remove(); $('#cloneBanners')._h = null;
  await api('clone_dismiss', { id: b.dataset.id });
});
function renderResults(inc, out) {
  const sig = JSON.stringify([inc.map((x) => x.id), out.map((x) => x.id + x.status), [...resultBusy]]);
  if (sig === resultSig) return;
  resultSig = sig;
  const side = (c) => (c === 'w' ? 'White' : 'Black');
  let html = '';
  for (const x of inc) {
    const them = esc(x.from), mine = other(x.color), busy = resultBusy.has(x.id);
    const what = x.result === 'draw' ? `drew with you (${esc(x.reason)})` : x.result === x.color ? `beat you by ${esc(x.reason)}` : `lost to you by ${esc(x.reason)}`;
    html += `<div class="banner"><span>Pass &amp; play result from <b>${them}</b>: you played ${side(mine)}, and ${them} ${what} · ${Math.ceil(x.n / 2)} moves · ${tcLabel(x.tc)}. Count it for both your ratings?</span>
      <span><button class="primary small" data-r="accept" data-id="${x.id}" ${busy ? 'disabled' : ''}>Accept</button> <button class="small" data-r="decline" data-id="${x.id}" ${busy ? 'disabled' : ''}>Decline</button></span></div>`;
  }
  for (const x of out) {
    const d = x.rating ? ` Your ${CAT_NAME[x.cat] || ''} rating: ${x.rating.before} → ${x.rating.after} (${x.rating.delta >= 0 ? '+' : ''}${x.rating.delta}).` : '';
    html += x.status === 'accepted'
      ? `<div class="banner"><span><b>${esc(x.to)}</b> accepted your pass &amp; play result.${d}</span><button class="small" data-r="dismiss" data-id="${x.id}">OK</button></div>`
      : `<div class="banner warn"><span><b>${esc(x.to)}</b> declined your pass &amp; play result. No ratings changed.</span><button class="small" data-r="dismiss" data-id="${x.id}">OK</button></div>`;
  }
  $('#resultBanners').innerHTML = html;
}
$('#resultBanners').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-r]');
  if (!b || b.disabled) return;
  const id = b.dataset.id, a = b.dataset.r;
  if (a === 'dismiss') { b.closest('.banner').remove(); await api('result_dismiss', { id }); return; }
  resultBusy.add(id); resultSig = ''; b.closest('.banner').querySelectorAll('button').forEach((x) => x.disabled = true);
  const r = await api('result_answer', { id, accept: a === 'accept' });
  resultBusy.delete(id);
  if (!r.ok) $('#err').textContent = r.error || 'Something went wrong.';
  else if (r.rating) $('#err').textContent = '';
  resultSig = ''; pollLobby(true);
});
function paintChallengeButtons() {
  const pending = !!(curOut && curOut.status === 'pending');
  $('#chBtn').disabled = pending;
  document.querySelectorAll('#lb [data-ch], #onlinelist [data-ch], #shLb [data-ch]').forEach((b) => {
    const mine = pending && b.dataset.ch.toLowerCase() === curOut.to.toLowerCase();
    b.disabled = pending; b.textContent = mine ? 'Sent' : 'Challenge';
  });
  if (view === 'profile') $('#pfChallenge').textContent = pending && $('#pfName').textContent.toLowerCase() === curOut.to.toLowerCase() ? 'Challenge sent' : 'Challenge';
}
async function acceptChallenge(id) {
  if (busyIds.has(id)) return;
  busyIds.add(id); renderBanners();                                    // instant "Joining…"
  const res = await api('accept', { id });
  busyIds.delete(id);
  if (res.ok) { hideChatToast(); return enterGame(res.code, res.snap); }
  if (res.status && res.status < 500) goneIds.add(id);                // really gone; a dropped connection keeps it to try again
  else if ($('#chatToast').dataset.ch === id) hideChatToast();         // ...and its pop-up doesn't stay on "Joining…"
  syncChallenges(curInbox, curOut);
  if (view === 'lobby') { $('#err').textContent = res.error; pollLobby(true); } else showToast('♟', `<span class="ct-t">${esc(res.error || 'That challenge is gone.')}</span>`, '');
}
function declineChallenge(id) {
  goneIds.add(id); syncChallenges(curInbox, curOut);                   // vanishes instantly
  if ($('#chatToast').dataset.ch === id) hideChatToast();
  api('decline', { id });
}
$('#banners').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-a]');
  if (!b || b.disabled) return;
  const a = b.dataset.a, id = b.dataset.id;
  if (a === 'accept') return acceptChallenge(id);
  else if (a === 'decline') return declineChallenge(id);
  else if (a === 'again' || a === 'expired') { const who = chExpired; chExpired = ''; bannerSig = ''; renderBanners(); if (a === 'again') challenge(who); return; }
  else {                                                             // cancel (my pending challenge) or dismiss (declined notice)
    if (curOut && curOut.id) hiddenOut.add(curOut.id);
    const wasPlace = curOut && curOut.place;
    localOut = null; curOut = null; bannerSig = ''; renderBanners(); paintChallengeButtons();
    api(wasPlace ? 'place_cancel' : 'cancel').then(() => { if (wasPlace) loadPlace(true); });
  }
});

// ----- lobby polling: a 1s cheap "ping" for challenges, a full refresh every 3s, never overlapping -----
let lobbyBusy = false, lobbyRerun = false, lobbyTick = 0;
let lobbyMode0 = false;
function enterLobby() {
  stopGame(); stopAdmin(); stopLobby(); gameCode = null; view = 'lobby';
  setUrl('/');
  show('lobby'); if (!lobbyMode0) { lobbyMode0 = true; if (['bot', 'local', 'clone'].includes(PLAY.mode) && $('#modeFriends').classList.contains('on')) setLobbyMode(PLAY.mode); }   // the mode used last time
  $('#err').textContent = ''; drawPreview(); paintBotResume(); paintLocalResume(); paintNotify(); resendResults();
  if (!lobbyPainted) { const k = meKept(); if (k) try { paintLobby(k, true); } catch {} }
  lobbyTick = 0; pollLobby(true); ensureSessionSubs(); paintRtDot(); loungeBadge(); loadStreaks(); loadHunt(); loadSitePoll(); loadSiteStats(); loadDaily(); maybeWrapped().then((on) => { if (!on) maybeWhatsNew(); });
  // with live updates on, polling is only a safety net
  lobbyTimer = setInterval(() => {
    if (document.hidden) return;
    lobbyTick++;
    const fullEvery = (rtLobbyLive ? 60 : 10) * SLOW, pingEvery = (rtLobbyLive ? 30 : 5) * SLOW;   // live updates on: polling is only a safety net; SLOW: the host's monthly data cap is near (lib/bw.js)
    if (lobbyTick % fullEvery === 0) pollLobby(true); else if (lobbyTick % pingEvery === 0) pollLobby(false);
  }, 1000);
}
function setSkin(part, value) {
  SKIN[part] = value;
  try { localStorage.setItem('chess:skin', JSON.stringify(SKIN)); } catch {}
  if (part === 'board') applyBoardColors();
  if (part === 'pieces') {                       // redraw every place that shows pieces
    PIECE_CDN = pieceDir(SKIN.pieces);
    $('#preview').innerHTML = ''; drawPreview();
    if (snap && view === 'game') { boardFlip = null; paintBoard(); $('#top')._h = $('#bottom')._h = $('#cbIcon')._h = null; sig = ''; render(); }
    if (LS && view === 'learn') paintLesson();
  }
  paintSkinModal();
}
function paintSkinModal() {
  if ($('#skinModal').classList.contains('hidden')) return;
  setHTML($('#boardSwatches'), Object.entries(BOARDS).map(([k, [name, l, d]]) => `<button class="${k === SKIN.board ? 'on' : ''}" data-board="${k}"><span class="mini"><i style="background:${l}"></i><i style="background:${d}"></i><i style="background:${d}"></i><i style="background:${l}"></i></span>${name}</button>`).join(''));
  setHTML($('#pieceSwatches'), Object.entries(PIECE_SETS).map(([k, name]) => `<button class="${k === SKIN.pieces ? 'on' : ''}" data-pieces="${k}"><span class="pieceset"><img src="${pieceDir(k)}wN.svg" alt="" loading="lazy"><img src="${pieceDir(k)}bQ.svg" alt="" loading="lazy"></span>${name}</button>`).join(''));
  // preview: the opening position of the Italian Game
  const st = Chess.initial();
  for (const [f, t] of [[52, 36], [12, 28], [62, 45], [1, 18], [61, 34]]) st.board[t] = st.board[f], st.board[f] = null;
  let h = '';
  for (let sq = 0; sq < 64; sq++) h += `<div class="sq ${((sq >> 3) + (sq & 7)) % 2 ? 'd' : 'l'}">${st.board[sq] ? pieceHTML(st.board[sq]) : ''}</div>`;
  setHTML($('#skinPreview'), h);
}
function openSkins() { $('#skinModal').classList.remove('hidden'); $('#badgeToggle').checked = SKIN.badges !== false; $('#evalToggle').checked = SKIN.evalbar !== false; $('#presToggle').checked = SKIN.presence !== false; $('#coronToggle').checked = SKIN.coron !== false; $('#dmgShowToggle').checked = !DMG.hide; $('#dmgOutToggle').checked = !DMG.out; paintSkinModal(); paintSounds(); paintEngPick(); paintLowTime(); }
// ----- analysis engine: ours (bot.js) or Stockfish (sfengine.js); both answer the same "analyze" messages -----
const ENGINES = { ours: 'Ours', stockfish: 'Stockfish' };
const useStockfish = () => SKIN.engine === 'stockfish' && window.Stockfish && Stockfish.available;
// bot.js imports chess.js, style.js and engine.js from the CDN when there is one (the worker itself must be same-origin)
const botJs = () => 'bot.js' + (self.CDN ? '#' + encodeURIComponent(self.CDN) : '');
const anaWorker = () => (useStockfish() ? new StockfishWorker() : new Worker(botJs()));
function engPickHTML() {
  return Object.entries(ENGINES).map(([k, name]) => `<button class="${(useStockfish() ? 'stockfish' : 'ours') === k ? 'on' : ''}" data-engine="${k}"${k === 'stockfish' && !(window.Stockfish && Stockfish.available) ? ' disabled title="Not supported in this browser"' : ''}>${name}</button>`).join('');
}
function paintEngPick() { setHTML($('#engPick'), engPickHTML()); setHTML($('#anEngPick'), engPickHTML()); }
function setEngine(k) {
  if ((useStockfish() ? 'stockfish' : 'ours') === k) return;
  SKIN.engine = k;
  try { localStorage.setItem('chess:skin', JSON.stringify(SKIN)); } catch {}
  // searches already running were asked of the old engine: drop them, and their results, so the next ones use the new one
  for (const o of [EV, LB, CO]) if (o.worker) { o.worker.terminate(); o.worker = null; }
  EV.cache.clear(); EV.key = null; EV.busy = false; CO.ply = -1;
  if (LB.cur) { LB.queue.unshift(LB.cur); LB.cur = null; nextBadgeJob(); }   // the badge it was working on, again
  // a game review on screen is redone with the new engine
  if (AN.key) { const wasOpen = !$('#anpanel').classList.contains('hidden'); resetAnalysis(); if (wasOpen) startAnalysis(false); }
  if (snap && view === 'game') render();
  paintEngPick();
}
for (const id of ['#engPick', '#anEngPick']) $(id).addEventListener('click', (e) => {
  const b = e.target.closest('[data-engine]'); if (!b || b.disabled) return;
  setEngine(b.dataset.engine);
});
$('#navSkin').onclick = openSkins;
$('#skinBtn').onclick = openSkins;
$('#skinDone').onclick = () => $('#skinModal').classList.add('hidden');
$('#skinModal').addEventListener('click', (e) => {
  if (e.target.id === 'skinModal') return $('#skinModal').classList.add('hidden');
  const b = e.target.closest('[data-board]'), q = e.target.closest('[data-pieces]');
  if (b) setSkin('board', b.dataset.board); else if (q) setSkin('pieces', q.dataset.pieces);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#skinModal').classList.contains('hidden')) $('#skinModal').classList.add('hidden'); });

function drawPreview() {
  const st = Chess.initial(), pv = $('#preview');
  if (pv.childElementCount) return;
  for (let sq = 0; sq < 64; sq++) {
    const el = document.createElement('div');
    el.className = 'sq ' + (((sq >> 3) + (sq & 7)) % 2 ? 'd' : 'l');
    if (st.board[sq]) el.innerHTML = pieceHTML(st.board[sq]);
    pv.appendChild(el);
  }
}
function stopLobby() {
  clearInterval(lobbyTimer); lobbyTimer = null; lobbyRerun = false;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// the home page from a `me` answer. The last one is kept (ME_KEY) so a reload paints it at once, before the server answers;
// a kept one paints only what it shows (no challenge pop-ups or other calls), and the fresh answer replaces it.
const ME_KEY = 'chess:me', ME_MAX = 864e5;
let SLOW = 1;                                                    // 2 or 4 when the host's monthly data cap is near (server: lib/bw.js)
let lobbyPainted = false;
function meSave(r) { try { localStorage.setItem(ME_KEY, JSON.stringify({ n: user.name.toLowerCase(), at: Date.now(), r })); } catch {} }
function meKept() { try { const k = JSON.parse(localStorage.getItem(ME_KEY)); return k && user && k.n === user.name.toLowerCase() && Date.now() - k.at < ME_MAX ? k.r : null; } catch { return null; } }
function paintLobby(r, cached) {
  if (soloMe()) Promise.all([loadScript('/solo.js'), loadDaily()]).then(() => Solo.paint($('#soloBox'), true)).catch(() => {});
  lobbyPainted = true;
  paintServerSwitch(r.user.srvOpts);
  $('#meName').textContent = r.user.name; user.avAt = r.user.avAt || 0; { const src = avSrc(user.name); if ($('#meAv').getAttribute('src') !== src) $('#meAv').src = src; }   // the same picture again would be fetched again
  myElo = r.user.elo; myRatings = r.user.ratings || myRatings; paintMyRating();
  $('#meRec').textContent = `${r.user.w}W ${r.user.l}L ${r.user.d}D`;
  $('#navAdmin').classList.toggle('hidden', !r.user.admin);
  $('#navOwner').classList.toggle('hidden', !r.user.owner && !r.user.helper); user.owner = !!r.user.owner;
  if (r.user.crown && !cached) crownShow(r.user.crown);
  mcHelper(!!r.user.boost);
  dmgPrefs(r.user);
  const outNote = r.user.outUntil ? `The server owner suspended you on this server until ${r.user.outUntil > 8e15 ? 'they lift it' : new Date(r.user.outUntil).toLocaleString()}. You can still finish your game, watch and do puzzles.` : '';
  const banNote = r.user.banUntil ? `You are banned from playing ${r.user.banUntil > 8e15 ? 'for good' : 'until ' + new Date(r.user.banUntil).toLocaleString()}. You can still appeal in the Fair play tribunal.` : '';
  if (!!user.admin !== !!r.user.admin) { user.admin = !!r.user.admin; try { localStorage.setItem('chess:user', JSON.stringify(user)); } catch {} }   // remembered, so a refresh on Admin stays there
  $('#claimForm').classList.toggle('hidden', !(wantAdmin && !r.user.admin));
  if (!cached) SLOW = r.slow || 1;
  applyOff(r.off || []);
  const bwNote = r.bw ? `Admins: this month the site has sent ${(r.bw.used / 1e9).toFixed(1)} GB of its ${(r.bw.limit / 1e9).toFixed(0)} GB free data${r.bw.level > 1 ? `, so pages now check in ${r.bw.level}x less often` : ''}. At the limit the host stops the site until next month.` : '';
  const pauseNote = r.user.srvPaused ? 'This server is paused: tournaments and the World Championship are on hold, and no deadlines run out. You can still play games.' : '';
  $('#announce').textContent = [banNote, outNote, pauseNote, r.announce, bwNote].filter(Boolean).join(' · ');
  $('#announce').classList.toggle('hidden', !banNote && !outNote && !pauseNote && !r.announce && !bwNote);
  if (r.wc) setWcs(r.wc);
  if (r.gold && JSON.stringify(r.gold) !== JSON.stringify(GOLD)) { GOLD = r.gold; paintKing(); }
  renderLive(r.live, r.user.name); renderMyGames(r.mine || []); if (!cached) { loadPlace(); loadCycles(); }
  lastBoards = r.leaderboards || lastBoards;
  renderChat(r.chat, r.user.admin || r.user.owner || r.user.helper, r.user.muted || (r.user.chatLock && 'lock'));
  renderOnline(r.online || []);
  renderBoardTable();
}
let lbSig = '', liveSig = '';
async function pollLobby(full = true) {
  if (view !== 'lobby') return;
  if (lobbyBusy) { if (full) lobbyRerun = true; return; }
  lobbyBusy = true;
  try {
    const r = await api(full ? 'me' : 'ping');
    if (view !== 'lobby') return;
    if (r.status === 401) { localStorage.removeItem('chess:user'); localStorage.removeItem(ME_KEY); return location.reload(); }
    if (!r.ok) return;
    if (full) {
      if (r.user.srv !== user.srv) { finishAuth({ ...user, ...r.user, token: user.token }); return location.reload(); }   // moved to another server
      paintLobby(r); meSave(r);
    }
    syncChallenges(r.inbox, r.outbox);
    if (full) { renderResults(r.results || [], r.resultsOut || []); renderClones(r.clones || []); TSTRIKE.n = r.strikes || 0; TSTRIKE.ban = r.banUntil || 0; renderTourNext(r.tourNext || [], r.tourOpen || []); renderTourMini(r.tours || [], true); loadRvWatch(); loadDamage(); loadFair(); }
  } finally {
    lobbyBusy = false;
    if (lobbyRerun) { lobbyRerun = false; pollLobby(true); }
  }
}


// ----- leaderboard per time control, sidebar rating, chat push -----
let lastBoards = null;
const CAT_NAME = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', classical: 'Classical' };
const catOfTc = (tc) => { if (!tc) return 'classical'; const e = tc.base + 40 * tc.inc; return e < 180 ? 'bullet' : e < 480 ? 'blitz' : e < 1500 ? 'rapid' : 'classical'; };
const ratingTxt = (r, prov) => `${r}${prov ? '<span class="prov">?</span>' : ''}`;
function renderBoardTable() {
  if (!lastBoards) return;
  const rows = lastBoards[lbCat] || [];
  const ls = JSON.stringify([rows, lbCat, user.name]);
  if (ls === lbSig) return;
  lbSig = ls;
  // inactive players (no rated game here for 14 days), then provisional ones (rating not settled yet) come after everyone
  // ranked, unnumbered, each under their own heading
  const firstIdle = rows.findIndex((p) => p.idle && !p.prov && !p.banned), firstProv = rows.findIndex((p) => p.prov && !p.banned);
  const head = (t) => `<tr class="lbprov"><td colspan="5" class="muted">${t}</td></tr>`;
  $('#lb').innerHTML = rows.length ? rows.map((p, i) => `${i === firstIdle ? head('Inactive · no rated game in 14 days. One game puts you back in your place.') : ''}${i === firstProv ? head('Provisional · not ranked until their rating settles (about 10 games)') : ''}<tr class="${p.name === user.name ? 'you' : ''}">
      <td${p.prov || p.idle || p.banned || i > 2 ? '' : ` class="m${i + 1}"`}>${p.prov || p.idle || p.banned ? '–' : i + 1}</td><td><span class="who">${avImg(p.name, 28)}<span class="plink" tabindex="0" role="link" data-name="${esc(p.name)}">${esc(p.name)}</span>${p.banned ? ' <span class="badge red">Banned</span>' : ''}</span></td><td class="r">${ratingTxt(p.r, p.prov)}</td><td class="r muted">${p.n}</td>
      <td class="r">${p.name === user.name ? '' : `<button class="small" data-ch="${esc(p.name)}">Challenge</button>`}</td></tr>`).join('')
    : `<tr><td colspan="5" style="padding:16px 10px">${Pals.empty('look', `No rated ${CAT_NAME[lbCat].toLowerCase()} games yet.`)}</td></tr>`;
  paintChallengeButtons();
}
$('#lbtabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cat]'); if (!b) return;
  lbCat = b.dataset.cat;
  document.querySelectorAll('#lbtabs button').forEach((x) => x.classList.toggle('on', x === b));
  renderBoardTable();
});
$('#lb').addEventListener('click', (e) => { const n = e.target.closest('.plink'); if (n) enterProfile(n.dataset.name); });
function paintMyRating() {
  if (!myRatings) return;
  const cat = catOfTc(tcOf()), x = myRatings[cat];
  $('#meElo').innerHTML = PLACE && PLACE.placing ? `Placement ${PLACE.placing.n}/${PLACE.placing.of}` : `${CAT_NAME[cat]} ${ratingTxt(x.r, x.prov)}`;
}
function onRtChat(m) {
  if (!m || !m.id || curChat.some((x) => x.id === m.id)) return;
  renderChat(curChat.concat([m]).slice(-50), curAdmin, curMuted);
}
function onRtChatDel(d) {
  if (!d) return;
  if (d.id) chatGone.add(d.id);
  renderChat(d.all ? [] : curChat.filter((m) => m.id !== d.id), curAdmin, curMuted);
}

// ----- who is online -----
let onlineSig = '';
const ONLINE_ST = { lobby: 'in the lobby', playing: 'playing', watching: 'watching a game' };
const ago = (ts) => { const m = Math.floor((Date.now() - ts) / 60e3); return m < 60 ? `${Math.max(1, m)}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`; };
function renderOnline(list) {
  list.forEach((p) => knownName(p.name, p.st !== 'offline'));
  presenceFeed(list.filter((p) => p.st !== 'offline').map((p) => p.name));
  const sig = JSON.stringify([list, Math.floor(Date.now() / 60e3)]);   // redraw each minute so "seen … ago" stays right
  if (sig === onlineSig) return;
  onlineSig = sig; onlineNow = list; renderBanners();
  $('#onlineN').textContent = '· ' + list.filter((p) => p.st !== 'offline').length + ' online';
  $('#onlinelist').innerHTML = list.length ? list.map((p) => `<div class="orow ${p.st === 'offline' ? 'off' : ''}"><span class="odot ${esc(p.st)}" title="${p.st === 'offline' ? 'offline' : 'online'}"></span>
      <span class="onm">${avImg(p.name, 28)}<span class="plink" tabindex="0" role="link" data-name="${esc(p.name)}">${esc(p.name)}</span>${p.name === user.name ? '<span class="muted">&nbsp;(you)</span>' : ''}</span>
      <span class="os">${p.st === 'offline' ? (p.seen ? 'offline · seen ' + ago(p.seen) : 'offline') : ONLINE_ST[p.st] || ''}</span>
      ${p.name === user.name || p.st === 'offline' ? '' : `<button class="small" data-ch="${esc(p.name)}">Challenge</button>`}</div>`).join('')
    : Pals.empty('wait', 'Nobody else is around yet.');
  paintChallengeButtons();
}
$('#onlinelist').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ch]'); if (b) { if (!b.disabled) challenge(b.dataset.ch); return; }
  const n = e.target.closest('.plink'); if (n) enterProfile(n.dataset.name);
});

// ---------- live games, chat, admin ----------
function renderLive(list, me) {
  const sig = JSON.stringify([list, me]);
  if (sig === liveSig) return;
  liveSig = sig;
  const el = $('#livelist');
  if (!list.length) { el.innerHTML = Pals.empty('asleep', 'No games in progress right now.'); return; }
  el.innerHTML = list.map((g) => {
    const mine = g.w.name === me || g.b.name === me;
    const side = (c) => { const p = g[c], st = !g.turn ? '' : g.turn === c ? ' turn' : ' wait';
      return `<span class="lp${st}"${st === ' turn' ? ` title="${c === 'w' ? 'White' : 'Black'} to move"` : ''}><span class="pc ${c}"></span><b>${esc(p.name)}</b> <i>(${p.elo})</i></span>`; };
    return `<div class="liverow"><span class="lv">${side('w')} <i>vs</i> ${side('b')}</span>
      <span class="muted lm">${g.mx ? `<span class="mtag" title="Head-to-head match: game ${g.mx.g}${g.mx.a ? ', Armageddon' : ''}">${esc(g.mx.t)} · ${half(g.mx.w)}–${half(g.mx.b)}</span> · ` : ''}${tcLabel(g.tc)} · move ${g.full || Math.floor(g.moves / 2) + 1}</span>
      <button class="small ${mine ? 'primary' : ''}" data-watch="${g.code}">${mine ? 'Rejoin' : 'Watch'}</button></div>`;
  }).join('');
}
// "Your games": online games you left that are still going, each with Rejoin and the time until it expires.
let myGames = [];
const expIn = (t) => { const ms = Math.max(0, t - Date.now()), h = Math.floor(ms / 36e5), m = Math.floor(ms / 6e4) % 60, sec = Math.floor(ms / 1e3) % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(sec).padStart(2, '0')}s`; };
// rating-gap lock (lib/gaplock.js): shown only when you are locked or close to it
// ---------- placement: a new player's first 3 rated games (lib/placement.js) ----------
// The card on the home page while you are placing: the three slots (top, middle, lower rated), who can be asked for each,
// a time control and one button that asks them all; the first to accept plays you.
let PLACE = null, placeAt = 0;
const PLACE_TCS = [{ base: 180, inc: 2 }, { base: 300, inc: 0 }, { base: 300, inc: 3 }, { base: 600, inc: 0 }];
const placeTc = () => { try { const k = localStorage.getItem('chess:placetc'); return PLACE_TCS.find((t) => `${t.base}+${t.inc}` === k) || PLACE_TCS[1]; } catch { return PLACE_TCS[1]; } };
async function loadPlace(force) {
  if (!user || (!force && Date.now() - placeAt < 15000)) return;
  placeAt = Date.now();
  const r = await api('place_get');
  if (r.ok) { PLACE = r; paintPlace(); paintMyRating(); }
}
function paintPlace() {
  const el = $('#placecard'), p = PLACE && PLACE.placing;
  if (!el) return;
  el.classList.toggle('hidden', !p);
  if (!p) return;
  const SL = { top: 'Top rated', mid: 'Middle', low: 'Lower rated' }, played = new Map(p.games.map((g) => [g.slot, g])), c = PLACE.cands || {}, tc = placeTc();
  const rows = ['top', 'mid', 'low'].map((s) => { const g = played.get(s); return `<div class="plrow${g ? ' done' : ''}"><b>${SL[s]}</b><span>${g ? `${g.s === 1 ? 'Won' : g.s === 0 ? 'Lost' : 'Drew'} vs ${esc(g.opp)}` : (c[s] || []).length ? `Asks ${c[s].map(esc).join(', ')}` : '<span class="muted">nobody available yet</span>'}</span></div>`; }).join('');
  const waiting = curOut && curOut.place && curOut.status === 'pending';
  setHTML(el, `<h2 class="ph"><span>Placement · ${p.n} of ${p.of}</span></h2>
    <div class="muted plsub">${p.again ? `<b>${p.again.votes} players reported you for farming lower rated players,</b> so you play placement again. These ${p.of} games set your rating again:` : `Your first ${p.of} rated games set your rating:`} one against a top rated player, one against a middle one, one against a lower rated one. Until then your other games aren't rated.</div>
    <div class="plrows">${rows}</div>
    <div class="placts">${waiting ? `<span class="muted">Asked ${PLACE.open ? PLACE.open.to : 'several'} players · the first to accept plays you</span><button class="small" data-place="cancel">Cancel</button>`
      : `<select id="placeTc" aria-label="Time control">${PLACE_TCS.map((t) => `<option value="${t.base}+${t.inc}" ${t === tc ? 'selected' : ''}>${esc(tcLabel(t))}</option>`).join('')}</select><button class="primary" data-place="ask">Find a placement game</button>`}</div>`);
}
$('#placecard').addEventListener('change', (e) => { if (e.target.id === 'placeTc') try { localStorage.setItem('chess:placetc', e.target.value); } catch {} });
$('#placecard').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-place]'); if (!b) return;
  b.disabled = true;
  if (b.dataset.place === 'ask') {
    const r = await api('place_ask', { tc: placeTc() });
    if (!r.ok) { showToast('', esc(r.error || 'Could not ask for a game.'), ''); clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 5000); }
  } else { await api('place_cancel'); curOut = null; localOut = null; bannerSig = ''; renderBanners(); }
  const pg = await api('ping'); if (pg.ok) syncChallenges(pg.inbox, pg.outbox);   // the "waiting" state comes from the outbox
  await loadPlace(true);
});

// ---------- competitive cycle card: 3 rated games every 48 hours against players close to your rating (lib/cycles.js) ----------
const cycLeft = (ms) => { const h = Math.floor(ms / 3600e3), m = Math.floor((ms % 3600e3) / 60e3); return h >= 1 ? `${h}h ${m}m` : `${Math.max(1, m)}m`; };
let CYC = null, cycAt = 0;
let CYC_OFF = 0;
async function loadCycles(force) {
  if (!force && Date.now() - cycAt < 20000) return;
  if (!force && CYC_OFF && Date.now() - CYC_OFF < 600e3) return;   // switched off: ask again every 10 minutes, not every poll
  cycAt = Date.now();
  const r = await api('cycle_get');
  CYC_OFF = r.ok && r.off ? Date.now() : 0;
  if (r.ok && !r.off) { CYC = r; $('#cyclecard').classList.remove('hidden'); paintCycles(); cycRemind(); }   // off: cycles are switched off on the server
}
// ----- cycle reminders: a banner on the home page while you still have games to play, and a pop-up on any page when the
// deadline gets close (under 24 h, 6 h, 1 h: once each per cycle, remembered in this browser) -----
const CYR_BUCKETS = [1, 6, 24];
const cycOwed = () => { const c = CYC && CYC.cur; return c && c.inIt && !CYC.paused ? c.fx.filter((f) => !f.res) : []; };
const cycBucket = (left) => CYR_BUCKETS.find((h) => left <= h * 3600e3) || 0;
const cycRemSeen = () => { try { return JSON.parse(localStorage.getItem('chess:cycrem')) || {}; } catch { return {}; } };
const cycRemSave = (o) => { try { localStorage.setItem('chess:cycrem', JSON.stringify(o)); } catch {} };
function cycRemindText(owed, left) {
  const next = owed.find((f) => f.oppReady && !f.iReady) || owed.find((f) => !f.iReady) || owed[0];
  const waiting = owed.filter((f) => f.oppReady && !f.iReady).map((f) => f.opp);
  const title = `Competitive cycle: ${owed.length} game${owed.length > 1 ? 's' : ''} to play · ${cycLeft(left)} left`;
  const sub = waiting.length ? `${waiting.join(' and ')} ${waiting.length > 1 ? 'have' : 'has'} already shown up. Press Play to show up too.`
    : left <= 3600e3 ? 'Press Play now: a game nobody shows up for counts as a no-show.' : 'Press Play to show up, or propose a time on the cycle card.';
  return { next, title, sub };
}
function cycRemind() {
  const owed = cycOwed(), bar = $('#cycRemind'), c = CYC && CYC.cur;
  if (!owed.length || !c) { if (bar) bar.classList.add('hidden'); return; }
  const left = c.left, b = cycBucket(left), seen = cycRemSeen(), key = c.n + ':' + (b || 'x');
  const { next, title, sub } = cycRemindText(owed, left);
  // the home-page banner (Later hides it until the next step: 24 h, 6 h, 1 h left)
  if (bar) {
    const hide = seen.bar === key;
    bar.classList.toggle('hidden', hide); bar.classList.toggle('urgent', left <= 6 * 3600e3);
    if (!hide) setHTML(bar, `<span aria-hidden="true">⏰</span><div class="cyremt"><b>${esc(title)}</b><span>${esc(sub)}</span></div><button class="small primary" data-cyplay="${esc(next.id)}">${next.room ? 'Join' : 'Play'} vs ${esc(next.opp)}</button><button class="small cyremx" data-cyrlater title="Hide until the deadline is closer">Later</button>`);
  }
  // the pop-up, on any page: once per step, never in the middle of your own game
  if (b && seen.pop !== key && !helpPlaying()) {
    seen.pop = key; cycRemSave(seen);
    sfx('turn');
    showToast('⏰', `<span class="ct-n">${esc(title)}</span> <span class="ct-t">${esc(sub)}</span><div class="ct-acts"><button class="small primary" data-cyplay="${esc(next.id)}">${next.room ? 'Join' : 'Play'} vs ${esc(next.opp)}</button></div>`, '');
    clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 30000);
  }
}
async function cycPlay(id) {
  hideChatToast();
  const r = await api('cycle_play', { fx: id });
  if (r.ok) enterGame(r.code); else showToast('⚠', `<span class="ct-t">${esc(r.error || 'Could not start the game.')}</span>`, '');
  loadCycles(true);
}
document.addEventListener('click', (e) => {
  const p = e.target.closest('#cycRemind [data-cyplay]'); if (p) return cycPlay(p.dataset.cyplay);
  if (e.target.closest('#cycRemind [data-cyrlater]')) { const c = CYC && CYC.cur, s = cycRemSeen(); if (c) { s.bar = c.n + ':' + (cycBucket(c.left) || 'x'); cycRemSave(s); } $('#cycRemind').classList.add('hidden'); }
});
// ----- play reminders: a pop-up on any page that keeps nudging you to play the games waiting for you (tournament and
// Candidates matches, your title match, cycle games). The most pressing one first; every 15 minutes (5 while an opponent is
// waiting in the room). "Later" waits 30 minutes. Shown while watching a game too; never in your own game, in crunch
// time, nor over another pop-up. -----
const NG = { every: 15 * 60e3, waiting: 5 * 60e3, later: 30 * 60e3, first: 90e3 };
const ngState = () => { try { return JSON.parse(localStorage.getItem('chess:nudge')) || {}; } catch { return {}; } };
const ngSave = (o) => { try { localStorage.setItem('chess:nudge', JSON.stringify(o)); } catch {} };
const ngLoadedAt = Date.now();
const ICON_SWORDS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M9.5 6.5 14 2h3v3l-4.5 4.5M5 14l4 4M7 17l-3 3M3 19l2 2"/></svg>';
const ICON_TROPHY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>';
const ICON_CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/></svg>';
// everything waiting, most pressing first; each with words that change from one reminder to the next (n = times shown)
function ngItems(d) {
  const out = [], pick = (arr, n) => arr[n % arr.length];
  for (const t of (d && d.tours) || []) {
    const kind = t.wc ? 'Candidates' : t.ko ? 'Knockout' : 'Tournament', key = 't:' + t.id + ':' + t.fx;
    out.push({ key, who: t.opp, icon: t.wc ? ICON_TROPHY : ICON_SWORDS, rank: t.wait ? 0 : t.wc ? 2 : 3, wait: !!t.wait, play: { tour: t.id, fx: t.fx }, act: t.room ? 'Join the game' : 'Play now',
      words: (n) => t.wait ? { k: 'Your opponent is here', h: `${t.opp} is waiting for you`, m: `In the game room for your ${t.stage} match (${agoText(t.wait)}). Don't leave them hanging.` }
        : pick([
          { k: kind, h: `${t.stage}: you vs ${t.opp}`, m: t.wc ? 'Win the Candidates and you play for the World Championship.' : t.ko ? 'Win it and you go through to the next round.' : 'Every point counts in the table.' },
          { k: kind, h: `Your match vs ${t.opp} is ready`, m: `${t.name} is waiting on this one. Play it now and keep the tournament moving.` },
          { k: kind, h: `${t.opp} is next`, m: t.ko ? 'One match between you and the next round. Go and take it.' : 'Take the points while you\'re here.' },
          { k: kind, h: 'Your opponent is ready when you are', m: `${t.stage} of ${t.name}. It only takes one click to start.` },
        ], n) });
  }
  const T = d && d.title;
  if (T && !T.live) out.push({ key: 't:wc:' + T.no, who: T.opp, icon: ICON_TROPHY, rank: 1, play: { code: T.code }, act: 'Play the next game',
    words: (n) => pick([
      { k: `Title Race #${T.no} · title match`, h: T.champ ? `Defend your title against ${T.opp}` : `The title is within reach`, m: `Score ${T.mine}-${T.theirs} after ${T.games} game${T.games === 1 ? '' : 's'}. The next game is ready.` },
      { k: `Title Race #${T.no} · title match`, h: 'The whole site is watching', m: `${T.opp} is waiting for the next game of the World Championship.` },
      { k: `Title Race #${T.no} · title match`, h: T.mine >= T.theirs ? 'Keep the lead' : 'Time to strike back', m: `It's ${T.mine}-${T.theirs}. Every game counts.` },
    ], n) });
  const owed = cycOwed(), c = CYC && CYC.cur;
  if (owed.length && c) {
    const next = owed.find((f) => f.oppReady && !f.iReady) || owed.find((f) => !f.iReady) || owed[0];
    out.push({ key: 'c:' + c.n, who: next.opp, icon: ICON_CLOCK, rank: next.oppReady ? 0 : c.left <= 6 * 3600e3 ? 1 : 4, wait: !!next.oppReady, play: { cycle: next.id }, act: `${next.room ? 'Join' : 'Play'} vs ${next.opp}`,
      words: (n) => next.oppReady ? { k: 'Competitive cycle', h: `${next.opp} has shown up`, m: 'They pressed Play and are waiting. Press Play to show up too.' } : pick([
        { k: 'Competitive cycle', h: `${owed.length} game${owed.length > 1 ? 's' : ''} to play · ${cycLeft(c.left)} left`, m: 'A game nobody shows up for counts as a no-show.' },
        { k: 'Competitive cycle', h: `Your cycle game vs ${next.opp}`, m: 'Players close to your rating: the best way to climb.' },
        { k: 'Competitive cycle', h: `${cycLeft(c.left)} left in this cycle`, m: `Play ${next.opp} now and don't let the games pile up.` },
      ], n) });
  }
  return out.sort((a, b) => a.rank - b.rank);
}
// on a game page: only while watching someone else's game (spectating, or a replay); never in your own game or a bot game
const ngOwnGame = () => view === 'game' && (isBot() || (!isArchive() && !!snap && snap.you !== 's'));
async function nudgeTick(force) {
  if (!user || document.hidden || helpPlaying() || crunch() || isLocal() || ngOwnGame() || view === 'auth') return;
  if ($('#chatToast').classList.contains('show')) return;
  const st = ngState(), now = Date.now();
  if (!force && (now - ngLoadedAt < NG.first || now < (st.until || 0))) return;
  const d = await api('nudge_get'); if (!d.ok) return;
  const items = ngItems(d); if (!items.length) return;
  const it = items[0], gap = it.wait ? NG.waiting : NG.every;
  if (!force && now - (st.last || 0) < gap) return;
  if (helpPlaying() || ngOwnGame() || $('#chatToast').classList.contains('show')) return;   // something started while it loaded
  const n = (st.n && st.n[it.key]) || 0, w = it.words(n);
  st.last = now; st.until = 0; st.n = { ...(st.n || {}), [it.key]: n + 1 }; ngSave(st);
  sfx('turn');
  showToast('', '', '');
  const t = $('#chatToast'); t.classList.add('chmid'); t.dataset.nudge = JSON.stringify(it.play);
  t.setAttribute('role', 'alertdialog'); t.setAttribute('aria-label', w.h);
  t.innerHTML = `<div class="chp-av" aria-hidden="true">${esc(it.who[0].toUpperCase())}${avImg(it.who, 64)}<span class="chp-sw">${it.icon}</span></div>
    <div class="chp-k">${esc(w.k)}</div><div class="chp-n">${esc(w.h)}</div><div class="chp-m">${esc(w.m)}</div>
    ${items.length > 1 ? `<div class="chp-f">${items.length - 1} more game${items.length > 2 ? 's' : ''} waiting after this one</div>` : ''}
    <div class="chp-a"><button data-ngo="later">Later</button><button class="primary" data-ngo="play">${esc(it.act)}</button></div>`;
  clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 45000);
  const a = document.activeElement; if (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) t.querySelector('[data-ngo="play"]').focus({ preventScroll: true });
}
function nudgeAct(what) {
  const t = $('#chatToast'), p = JSON.parse(t.dataset.nudge || 'null'); hideChatToast();
  if (what === 'later') { const st = ngState(); st.until = Date.now() + NG.later; ngSave(st); return; }
  if (!p) return;
  if (p.tour) return tourPlay(p.tour, p.fx);
  if (p.cycle) return cycPlay(p.cycle);
  if (p.code) return enterGame(p.code);
}
setInterval(() => nudgeTick().catch(() => {}), 60e3);
// checked on every page, not only the home page: every 5 minutes while signed in
setInterval(() => { if (user && !document.hidden && !helpPlaying()) loadCycles(); }, 5 * 60e3);
setTimeout(() => { if (user && !helpPlaying()) loadCycles(); }, 4000);                // and once soon after the page opens, on whatever page that is
const cycHrs = (p) => { if (!p) return ''; const off = -new Date().getTimezoneOffset() / 60, f = (h) => String(((Math.round(h + off) % 24) + 24) % 24).padStart(2, '0') + ':00'; return `${f(p[0])}–${f(p[1])}`; };   // UTC hours → my local time
const cycWhen = (t) => new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const CYRES = { win: ['Won', 'cwin'], loss: ['Lost', 'closs'], draw: ['Draw', 'cdraw'], noshow: ['No-show', 'closs'], fwin: ['Completed (no-show)', 'cwin'], forfeit: ['Forfeited', 'closs'], sched: ['Not scheduled', 'cnone'], unplayed: ['Not played', 'cnone'] };
let cycOpen = null;                                                     // the fixture whose options are open
function paintCycles() {
  const c = CYC, body = $('#cycBody'); if (!c || !body) return;
  const tcs = (t) => `${t.base / 60}+${t.inc}`, tc = tcs(c.tc), cur = c.cur, rel = c.rel || {}, mine = cur && cur.inIt;
  const ends = (t) => new Date(t).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  // header: the big number is the time that matters now
  let sub, big, small;
  if (mine) { sub = `Draw ${cur.n}${c.seed && c.seed.g ? ` · your cycle is seeded <b class="cyseedme">#${c.seed.g}</b> of ${c.seed.of}` : ''} · ${c.games} rated ${tc} games vs players near your rating`; big = cycLeft(cur.left); small = c.paused ? 'left · frozen by an admin' : `left · ends ${ends(Date.now() + cur.left)}`; }
  else if (cur) { sub = `Cycle ${cur.n} is running · ${cur.played} of ${cur.count} games played`; big = c.nextLeft != null ? cycLeft(c.nextLeft) : '—'; small = 'until the next cycle'; }
  else { sub = `Every 48 hours · ${c.games} rated ${tc} games for every rated player`; big = c.nextLeft ? cycLeft(c.nextLeft) : `${c.entrants}/${c.min}`; small = c.nextLeft ? 'until the next cycle' : 'active players needed'; }
  let h = `<div class="cyhead"><div class="cywho">Competitive cycle<span>${sub}</span></div><div class="cyte"><b>${big}</b><small>${small}</small></div></div>`;
  if (c.paused) h += '<div class="cynote">Paused by an admin. Your games are kept and the deadline is frozen.</div>';
  if (rel.sitUntil) h += `<div class="cynote">Two no-show strikes: you sit out until cycle ${rel.sitUntil} is over. No further penalty.</div>`;
  const ia = c.inactive;
  if (ia && ia.why === 'admin') h += `<div class="cynote cyinact"><b>Marked inactive by an admin.</b> You're out of competitive cycles until an admin marks you active again. Normal games work as usual.</div>`;
  else if (ia) h += `<div class="cynote cyinact"><b>Marked inactive.</b> ${ia.why === 'ns' ? 'You missed every game of a cycle' : `No rated game for ${c.idleDays} days`}, so you're out of competitive cycles for now. Normal games work as usual. Play <b>${ia.need - ia.done}</b> more rated game${ia.need - ia.done === 1 ? '' : 's'} (${ia.done}/${ia.need}) to get back in from the next draw.</div>`;
  else if (!c.entered) h += `<div class="cynote ok">Competitive cycles are compulsory for every rated player. Play a rated game and you're in from the next cycle.</div>`;
  const BIG = { win: ['Won', 'cwin'], loss: ['Lost', 'closs'], draw: ['Draw', 'cnone'], fwin: ['Completed', 'cwin', 'opponent no-show'], forfeit: ['Forfeited', 'closs', 'counts as a loss'], noshow: ['No-show', 'camb', 'counts against your record'], sched: ['Not played', 'cnone', 'never ready together'], unplayed: ['Not played', 'cnone'] };
  // "showed up": pressing Play once for this game (decides who the no-show is if it never gets played)
  const rrow = (who, ok, me) => `<div class="cyrr${ok ? ' ok' : ''}${me ? ' me' : ''}"><span>${who}</span><span class="cyst">${ok ? '✓ Showed up' : 'Not yet'}</span></div>`;
  const column = (f, live) => {
    const head = `<div class="cyopp">${f.oppSeed ? `<span class="cyseed" title="Seed #${f.oppSeed} in this cycle">#${f.oppSeed}</span>` : ''}<b title="${esc(f.opp)}">${esc(f.opp)}</b><i>${f.oppElo}</i></div><div class="cymeta"><span class="cychip ${f.color}"></span>You play ${f.color === 'w' ? 'White' : 'Black'}${!f.res && f.oppHours ? ` · they play ${cycHrs(f.oppHours)}` : ''}</div>`;
    if (f.res) { const [t, cls, why0] = BIG[f.res] || ['Not played', 'cnone'], why = f.res === 'fwin' && f.gone ? 'opponent forfeited' : why0; return `<div class="cycol done">${head}<div class="cybig ${cls}">${t}${why ? `<small>${why}</small>` : ''}</div></div>`; }
    if (!live) return `<div class="cycol">${head}<div class="cybig cnone">In progress</div></div>`;
    const ready = `<div class="cyready">${rrow('You', f.iReady, true)}${rrow(esc(f.opp), f.oppReady)}</div>`;
    const note = f.prop ? `${f.prop.ok ? 'Agreed' : f.prop.by === user.name ? 'You proposed' : `${esc(f.opp)} proposes`} <b>${cycWhen(f.prop.at)}</b>${!f.prop.ok && f.prop.by !== user.name ? ` · <button class="cylink" data-cyacc="${esc(f.id)}">Accept</button>` : ''}` : f.aborts ? '<span class="warn">Aborted once: a second abort is a no-show</span>' : '';
    return `<div class="cycol">${head}${ready}<div class="cynext">${note}</div><div class="cyspace"></div><button class="small primary" data-cyc="${esc(f.id)}" ${c.paused && !f.room ? 'disabled' : ''}>${f.room ? 'Join game' : 'Play'}</button><button class="cyopts" data-cymore="${esc(f.id)}">Propose a time · Report</button></div>`;
  };
  if (mine) {
    h += `<div class="cygrille">${cur.fx.map((f) => column(f, true)).join('')}</div>`;
    const o = cycOpen && cur.fx.find((f) => f.id === cycOpen && !f.res);
    if (o) h += `<div class="cymore"><span>Propose a time to <b>${esc(o.opp)}</b></span><input type="datetime-local" id="cyAt" aria-label="Proposed time"><button class="small" data-cyprop="${esc(o.id)}">Propose</button><span style="margin-left:auto;display:inline-flex;gap:14px"><button class="cylink" data-cyrep="${esc(o.id)}">${o.rep ? 'Problem reported ✓' : 'Report a technical problem'}</button><button class="cylink" data-cymore="${esc(o.id)}">Close</button></span></div>`;
    h += `<div class="cyfoot">Press <b>Play</b> to show up for a game. If a game never gets played, whoever didn't show up gets the no-show.</div>`;
  } else if (c.last && c.last.fx.length) {
    h += `<div class="cywho" style="font-size:.85rem;margin:2px 0 10px;opacity:.75">Last cycle (${c.last.n})</div><div class="cygrille">${c.last.fx.map((f) => column(f, false)).join('')}</div>`;
  } else if (c.entered && !rel.sitUntil) {
    h += `<div class="cyidle">${cur ? `Cycle ${cur.n} started before you were active: your games come with the next one.` : c.eligible ? `The first cycle starts when ${c.min} players are active (${c.entrants} now). You'll get ${c.games} opponents close to your rating.` : 'Your games come with the cycle after next.'}</div>`;
  }
  if (c.entered) {
    h += `<div class="cyrow"><span class="cyrec">Record <b>${rel.played} of ${rel.owed}</b> played${rel.strikes ? ` · <b>${rel.strikes}</b> strike` : ''}  · ${!rel.graceUsed ? `Missed games: a warning first${c.penalty ? ', then rating drops that grow each time' : ''}` : rel.nextDrop ? `<span class="cywarn">Warned · next missed game <b>−${rel.nextDrop}</b> rating</span>` : '<span class="cywarn">Warned · next missed game is a strike</span>'}${c.nextTc && tcs(c.nextTc) !== tc ? ` · next cycle ${tcs(c.nextTc)}` : ''}</span></div>`;
    h += `<div class="cyrow"><span>My hours <select id="cyFrom">${[...Array(24)].map((_, i) => `<option>${i}</option>`).join('')}</select> – <select id="cyTo">${[...Array(24)].map((_, i) => `<option>${i}</option>`).join('')}</select> <button class="cylink" id="cyHrs">${c.pref ? 'Update' : 'Save'}</button>${c.pref ? ` (${cycHrs(c.pref)})` : ''}</span></div>`;
  }
  h += cycRanksHTML(c);
  setHTML(body, h);
  if (c.pref && $('#cyFrom')) { const off = -new Date().getTimezoneOffset() / 60, l = (x) => ((Math.round(x + off) % 24) + 24) % 24; $('#cyFrom').value = l(c.pref[0]); $('#cyTo').value = l(c.pref[1]); }
  else if ($('#cyFrom')) { $('#cyFrom').value = 18; $('#cyTo').value = 22; }
}
// ----- ranked cycles: standings for this cycle (live), the last finished one, and the all-time table -----
let cycRankTab = null, cycRankOpen = false;
const MEDAL = ['🥇', '🥈', '🥉'];
const half2 = (x) => (x % 1 ? `${Math.floor(x) || ''}½` : String(x));
function cycRanksHTML(c) {
  const R = c.ranks; if (!R) return '';
  const tabs = [R.cur && R.cur.rows.length ? ['cur', `Cycle #${R.cur.g}`] : null, R.last && R.last.rows.length ? ['last', `Last cycle (#${R.last.g})`] : null, R.all.rows.length ? ['all', 'All time'] : null].filter(Boolean);
  if (!tabs.length) return '';
  if (!tabs.some((t) => t[0] === cycRankTab)) cycRankTab = tabs[0][0];
  const me = (r) => (r.name === user.name ? ' class="me"' : '');
  const who = (r) => `<span class="plink" tabindex="0" role="link" data-name="${esc(r.name)}">${esc(r.name)}</span>`;
  const place = (r, medals) => (medals && r.rank <= 3 && r.pts > 0 ? `<span class="cymedal" title="#${r.rank}">${MEDAL[r.rank - 1]}</span>` : `#${r.rank}`);
  const mine = R.cur && R.cur.rows.some((r) => r.pts > 0) && R.cur.rows.find((r) => r.name === user.name),   // nobody has a point yet: no places to speak of
    head = (x) => `<div class="cyrhead"><b>Standings${mine ? ` <span class="muted">you are #${mine.rank} of ${R.cur.rows.length}</span>` : ''}</b>${x}<button class="small" data-cyrshow aria-expanded="${cycRankOpen}">${cycRankOpen ? 'Hide' : 'Show'}</button></div>`;
  if (!cycRankOpen) return `<div class="cyranks">${head('')}</div>`;
  let table;
  if (cycRankTab === 'all') {
    table = `<table class="cyrank"><thead><tr><th>#</th><th>Player</th><th class="r" title="Gold, silver, bronze">Medals</th><th class="r">Points</th><th class="r">W–D–L</th><th class="r">Cycles</th><th class="r" title="Best finish in a cycle">Best</th><th class="r" title="Highest seeded cycle played in">Top cycle</th></tr></thead><tbody>${R.all.rows.map((r) => `<tr${me(r)}><td>${r.rank}</td><td>${who(r)}</td><td class="r">${r.gold || r.silver || r.bronze ? `${r.gold ? `🥇${r.gold} ` : ''}${r.silver ? `🥈${r.silver} ` : ''}${r.bronze ? `🥉${r.bronze}` : ''}` : '<span class="muted">—</span>'}</td><td class="r"><b>${half2(r.pts)}</b></td><td class="r">${r.w}–${r.d}–${r.l}</td><td class="r">${r.cycles}</td><td class="r">#${r.best}</td><td class="r muted">${r.top ? `#${r.top}` : '—'}</td></tr>`).join('')}</tbody></table>`;
  } else {
    const t = cycRankTab === 'cur' ? R.cur : R.last, live = cycRankTab === 'cur';
    const strip = live && t.groups && t.groups.length > 1 ? `<div class="cygroups" aria-label="Every cycle in this draw, seeded by average rating">${t.groups.map((x) => `<div class="cygrp${x.g === t.g ? ' me' : ''}"><b>#${x.g}</b><span>${x.size} players · avg ${x.avg}</span><span class="muted">${x.lead ? `Leader: ${esc(x.lead.name)} (${half2(x.lead.pts)})` : 'No points yet'}</span></div>`).join('')}</div>` : '';
    table = strip + `<table class="cyrank"><thead><tr><th>#</th><th>Player</th><th class="r" title="Seed in this cycle when it was drawn">Seed</th><th class="r">Points</th><th class="r">W–D–L</th>${live ? '<th class="r">To play</th>' : ''}</tr></thead><tbody>${t.rows.map((r) => `<tr${me(r)}><td>${place(r, !live)}</td><td>${who(r)}</td><td class="r muted">#${r.seed}</td><td class="r"><b>${half2(r.pts)}</b></td><td class="r">${r.w}–${r.d}–${r.l}</td>${live ? `<td class="r">${r.left || '<span class="muted">—</span>'}</td>` : ''}</tr>`).join('')}</tbody></table>`;
  }
  const note = cycRankTab === 'cur' ? `${R.cur.of > 1 ? `Each draw splits players into ${R.cur.of} cycles by rating; #1 has the highest rated. You play only inside yours. ` : ''}Live standings. Win or opponent no-show = 1 point, draw = ½. Ties: more wins, then fewer losses, then the better seed.`
    : cycRankTab === 'last' ? 'Final standings. The top three of every cycle take gold, silver and bronze.' : 'Every finished cycle counts. Ranked by golds, then silvers, then bronzes, then points.';
  return `<div class="cyranks">${head(`<div class="lbtabs">${tabs.map(([k, l]) => `<button data-cyrt="${k}"${k === cycRankTab ? ' class="on"' : ''}>${l}</button>`).join('')}</div>`)}${table}<div class="cyfoot">${note}</div></div>`;
}
$('#cyclecard').addEventListener('click', async (e) => {
  const q = (sel) => e.target.closest(sel), set = (r) => { if (r.ok) { CYC = r; cycAt = Date.now(); paintCycles(); } else $('#err').textContent = r.error; };
  if (q('[data-cyrshow]')) { cycRankOpen = !cycRankOpen; return paintCycles(); }
  if (q('[data-cyrt]')) { cycRankTab = q('[data-cyrt]').dataset.cyrt; return paintCycles(); }
  const b = q('[data-cyc]');
  if (b) { const r = await api('cycle_play', { fx: b.dataset.cyc }); if (r.ok) enterGame(r.code); else $('#err').textContent = r.error; loadCycles(true); return; }
  if (q('[data-cymore]')) { cycOpen = cycOpen === q('[data-cymore]').dataset.cymore ? null : q('[data-cymore]').dataset.cymore; return paintCycles(); }
  if (q('[data-cyprop]')) { const v = $('#cyAt').value; if (!v) return; return set(await api('cycle_propose', { fx: q('[data-cyprop]').dataset.cyprop, at: new Date(v).getTime() })); }
  if (q('[data-cyacc]')) return set(await api('cycle_propose', { fx: q('[data-cyacc]').dataset.cyacc, accept: true }));
  if (q('[data-cyrep]')) { const why = prompt('What went wrong? An admin can void the game so it can be played again.'); if (why == null) return; return set(await api('cycle_report', { fx: q('[data-cyrep]').dataset.cyrep, why })); }
  if (q('#cyHrs')) { const off = -new Date().getTimezoneOffset() / 60, u = (x) => ((Math.round(+x - off) % 24) + 24) % 24; return set(await api('cycle_pref', { hours: [u($('#cyFrom').value), u($('#cyTo').value)] })); }
});
function renderMyGames(list) {
  myGames = list;
  $('#mygames').classList.remove('hidden');
  setHTML($('#mygamelist'), !list.length ? '<div class="muted empty">No unfinished games. If you leave a game before it ends, it waits here so you can rejoin.</div>' : list.map((g) => `<div class="liverow"><span class="lv"><span class="pc ${g.color}"></span> vs <b>${esc(g.opp)}</b> <i>(${g.elo})</i></span>
    <span class="muted lm">${g.mx ? `${esc(g.mx.t)} game ${g.mx.g} · ` : ''}${tcLabel(g.tc)} · move ${Math.floor(g.moves / 2) + 1}${g.myTurn && g.moves >= 2 ? ' · <b>your move</b>' : ''}${g.exp ? ` · expires in <span class="expin" data-exp="${g.exp}">${expIn(g.exp)}</span>` : ''}</span>
    <button class="primary small" data-rejoin="${esc(g.code)}">Rejoin</button></div>`).join(''));
}
setInterval(() => {                                                        // the expiry timers count down; an expired game leaves the card
  if (!myGames.length) return;
  if (myGames.some((g) => g.exp && g.exp <= Date.now())) return renderMyGames(myGames.filter((g) => !g.exp || g.exp > Date.now()));
  document.querySelectorAll('#mygamelist .expin').forEach((el) => { el.textContent = expIn(+el.dataset.exp); });
}, 1000);
$('#mygamelist').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-rejoin]');
  if (!b || b.disabled) return;
  b.disabled = true;
  const r = await api('join', { code: b.dataset.rejoin });
  if (r.ok) enterGame(r.code, r.snap); else { b.disabled = false; $('#err').textContent = r.error; }
});
// ----- customize the home screen: show/hide and reorder the main page's cards (saved on this device) -----
const HOME_CARDS = {
  left: [['dailycard', 'Daily puzzle'], ['previewwrap', 'Board preview'], ['dmgcard', 'The Damage Report'], ['cyclecard', 'Competitive cycle'], ['rvwatch', 'Rivalries to watch'], ['tourcard', 'Tournaments'], ['livecard', 'Live games'], ['chatcard', 'Lobby chat']],
  right: [['mygames', 'Your games'], ['onlinecard', 'Players'], ['srvstats', 'Server stats']],
  bottom: [['lbcard', 'Leaderboard'], ['shcard', 'Streak hunt'], ['strkcard', 'Win streaks']],
};
const HOME_COLS = { left: 'Left column', right: 'Under Play Chess', bottom: 'Tables below (tabs)' };
const homeHide = () => HOME.hide || [];
let homeShow = '';   // a hidden table opened from the sidebar: shown for this visit only
let homeTab = null;                                                    // which table below is open
let HOME = (() => { try { return JSON.parse(localStorage.getItem('chess:home')) || {}; } catch { return {}; } })();
const homeOrder = (col) => { const ids = HOME_CARDS[col].map((x) => x[0]), saved = ((HOME.order || {})[col] || []).filter((id) => ids.includes(id));
  return [...saved, ...ids.filter((id) => !saved.includes(id))]; };
const homeName = (id) => Object.values(HOME_CARDS).flat().find((x) => x[0] === id)[1];
function homeSave() { try { localStorage.setItem('chess:home', JSON.stringify(HOME)); } catch {} }
function applyHome() {
  const hide = homeHide().filter((id) => id !== homeShow), tabs = homeOrder('bottom').filter((id) => !hide.includes(id));
  if (!tabs.includes(homeTab)) homeTab = tabs[0] || null;
  setHTML($('#homeTabs'), tabs.map((id) => `<button data-hb="${id}" class="${id === homeTab ? 'on' : ''}" aria-pressed="${id === homeTab}">${esc(homeName(id))}</button>`).join(''));
  HOME_CARDS.bottom.forEach(([id]) => $('#' + id).classList.toggle('tabhide', id !== homeTab));
  for (const col of Object.keys(HOME_CARDS)) homeOrder(col).forEach((id, i) => { const el = $('#' + id); if (!el) return; el.style.order = 10 + i; el.classList.toggle('hhide', hide.includes(id)); });
}
$('#homeTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-hb]'); if (b) { homeTab = b.dataset.hb; applyHome(); $(`#homeTabs [data-hb="${homeTab}"]`).focus(); } });
// The notices at the top (cycle games, tournaments, the title race): one row each, the first two shown and the rest behind "more"
const TODO_ROWS = 2; let todoOpen = false;
function paintTodo() {
  const rows = [...document.querySelectorAll('#todo > .cyrem:not(.hidden), #tourBanners > .banner, #todo > .wcbanner:not(.hidden)')], more = rows.length - TODO_ROWS, b = $('#todoMore');
  rows.forEach((r, i) => { const x = !todoOpen && i >= TODO_ROWS; if (r.classList.contains('tdx') !== x) r.classList.toggle('tdx', x); });
  b.classList.toggle('hidden', more <= 0); b.setAttribute('aria-expanded', String(todoOpen));
  setText(b, todoOpen ? 'Show less' : `Show ${more} more`);
}
new MutationObserver(paintTodo).observe($('#todo'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
$('#todoMore').onclick = () => { todoOpen = !todoOpen; paintTodo(); };
function paintHome() {
  const hide = homeHide();
  $('#homeLists').innerHTML = Object.keys(HOME_CARDS).map((col) => { const ord = homeOrder(col);
    return `<div class="label">${HOME_COLS[col]}</div>` + ord.map((id, i) => `<div class="hmrow ${hide.includes(id) ? 'off' : ''}">
      <label><input type="checkbox" data-hshow="${id}" ${hide.includes(id) ? '' : 'checked'}> ${esc(homeName(id))}</label>
      ${ord.length > 1 ? `<button class="small" data-hmove="${col}:${id}:-1" ${i ? '' : 'disabled'} aria-label="Move ${esc(homeName(id))} up">↑</button><button class="small" data-hmove="${col}:${id}:1" ${i < ord.length - 1 ? '' : 'disabled'} aria-label="Move ${esc(homeName(id))} down">↓</button>` : ''}</div>`).join(''); }).join('');
}
$('#homeLists').addEventListener('change', (e) => {
  const id = e.target.dataset.hshow; if (!id) return;
  const hide = new Set(homeHide()); e.target.checked ? hide.delete(id) : hide.add(id);
  HOME.hide = [...hide]; homeSave(); applyHome(); paintHome();
});
$('#homeLists').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-hmove]'); if (!b) return;
  const [col, id, d] = b.dataset.hmove.split(':'), ord = homeOrder(col), i = ord.indexOf(id), j = i + +d;
  if (j < 0 || j >= ord.length) return;
  [ord[i], ord[j]] = [ord[j], ord[i]];
  HOME.order = { ...(HOME.order || {}), [col]: ord }; homeSave(); applyHome(); paintHome();
  const nb = $(`#homeLists button[data-hmove="${col}:${id}:${d}"]`); if (nb && !nb.disabled) nb.focus();
});
$('#homeEdit').onclick = () => { paintHome(); $('#homeModal').classList.remove('hidden'); };
$('#homeDone').onclick = () => $('#homeModal').classList.add('hidden');
$('#homeReset').onclick = () => { HOME = {}; homeSave(); applyHome(); paintHome(); };
$('#homeModal').addEventListener('click', (e) => { if (e.target.id === 'homeModal') $('#homeModal').classList.add('hidden'); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#homeModal').classList.contains('hidden')) $('#homeModal').classList.add('hidden'); });
applyHome();

$('#livelist').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-watch]');
  if (!b || b.disabled) return;
  b.disabled = true;
  const r = await api('join', { code: b.dataset.watch });
  if (r.ok) enterGame(r.code, r.snap); else { b.disabled = false; showToast('♟', esc(r.error || 'Could not open the game.'), ''); }
});

const hhmm = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
// curChat = what the server has; chatPending = my messages still on their way (shown faded at the end)
let curChat = [], curAdmin = false, chatPending = [], chatDrawn = false, chatGone = new Set();
function renderChat(msgs, isAdmin, muted) {
  // a poll can be older than a message pushed a moment ago: keep pushed messages newer than the poll's last one
  if (msgs !== curChat && curChat.length && msgs.length) {
    const lastTs = msgs[msgs.length - 1].ts, have = new Set(msgs.map((m) => m.id));
    const extra = curChat.filter((m) => !have.has(m.id) && !chatGone.has(m.id) && m.ts > lastTs && Date.now() - m.ts < 15000);
    if (extra.length) msgs = msgs.concat(extra).slice(-50);
  }
  curChat = msgs; curAdmin = isAdmin; curMuted = muted || false;                       // 'lock': only the owner and helpers can write
  msgs.forEach((m) => knownName(m.name));
  $('#chatIn').placeholder = muted === 'lock' ? 'The owner has locked this chat' : muted ? 'You are muted' : 'Say something…';
  $('#chatIn').disabled = !!muted;
  drawChat();
}
function drawChat() {
  const log = $('#chatlog');
  const near = !chatDrawn || log.scrollHeight - log.scrollTop - log.clientHeight < 50;
  const all = curChat.concat(chatPending.filter((p) => !curChat.some((m) => m.id === p.realId)));
  const today = new Date().toDateString(), yest = new Date(Date.now() - 864e5).toDateString();
  const dayOf = (ts) => { const d = new Date(ts).toDateString(); return d === today ? '' : d === yest ? 'Yesterday' : new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' }); };
  const html = (m) => `<span class="mt" title="${esc(fmtWhen(m.ts))}">${dayOf(m.ts) || hhmm(m.ts)}</span>${avImg(m.name, 20)}<b class="mn ${m.admin ? 'adm' : ''}">${esc(m.name)}</b>${m.admin ? '<span class="admtag">admin</span>' : ''} <span class="mx">${chatBody(m.text)}</span>${(curAdmin || m.name === user.name) && !m.pending ? `<button class="x" data-del="${esc(m.id)}" title="Delete message">×</button>` : ''}`;
  // reuse the rows already on screen so nothing flickers; only new rows are built
  const old = new Map();
  for (const el of log.children) if (el.dataset.id) old.set(el.dataset.id, el);
  let lostAbove = 0, seenKept = false;
  const keep = new Set(all.map((m) => m.id));
  for (const [id, el] of old) { if (keep.has(id)) seenKept = true; else if (!seenKept) lostAbove += el.offsetHeight; }
  const nodes = all.map((m) => {
    const key = m.id + (curAdmin ? ':a' : '') + (m.pending ? ':p' : '') + dayOf(m.ts);
    let el = old.get(m.id);
    if (!el || el.dataset.key !== key) {
      el = document.createElement('div'); el.className = 'msg' + (m.pending ? ' pending' : '');
      el.dataset.id = m.id; el.dataset.key = key; el.innerHTML = html(m);
    }
    return el;
  });
  if (!nodes.length) log.innerHTML = Pals.empty('hello', 'No messages yet. Say hi!');
  else if (nodes.length !== log.children.length || nodes.some((n, i) => log.children[i] !== n)) {
    const top = log.scrollTop;
    log.replaceChildren(...nodes);
    if (!near) log.scrollTop = Math.max(0, top - lostAbove);           // reading older messages: stay put
  }
  if (near) log.scrollTop = log.scrollHeight;
  chatDrawn = true;
}
$('#chatlog').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  const id = b.dataset.del;
  chatGone.add(id);
  curChat = curChat.filter((m) => m.id !== id); drawChat();
  const r = await api('chat_delete', { id });
  if (!r.ok) $('#chatErr').textContent = r.error || 'Could not delete.';
  pollLobby(true);
});
// ---------- rivalries: head-to-head records with the people you play (the numbers come from the server's game archive) ----------
const RV = { filter: 'active', data: null, detail: null, name: null, timer: null, tick: 0, inbox: [], outbox: null, sending: null, notice: {}, encShown: 15, tlAll: false };
try { const f = localStorage.getItem('chess:rvFilter'); if (['active', 'all', 'arch'].includes(f)) RV.filter = f; } catch {}
const rvKey = (n) => String(n || '').toLowerCase();
const rvAgo = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : s < 2 * 86400 ? 'yesterday' : s < 30 * 86400 ? `${Math.floor(s / 86400)} days ago` : new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }); };
const rvDate = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
const rvRating = (x) => (x ? `${x.r}${x.prov ? '?' : ''}` : '');
const RES = { win: ['w', 'W', 'Win'], loss: ['l', 'L', 'Loss'], draw: ['d', 'D', 'Draw'] };
function stopRivals() { clearInterval(RV.timer); RV.timer = null; }
function enterRivals(name, pub) {
  stopLobby(); stopGame(); stopAdmin(); stopTour(); stopRivals();
  view = 'rivals'; gameCode = null; RV.name = name || null; RV.pub = name ? null : pub || null;
  setUrl(name ? '/?rival=' + encodeURIComponent(name) : RV.pub ? '/?rivalry=' + encodeURIComponent(RV.pub.a + '~' + RV.pub.b) : '/?rivals');
  show('rivals');
  const inner = !!(name || RV.pub);
  $('#rvHome').classList.toggle('hidden', inner); $('#rvDetail').classList.toggle('hidden', !inner);
  if (inner) { RV.detail = null; RV.pubData = null; RV.encShown = 15; RV.tlAll = false; setHTML($('#rvDetail'), rvDetailSkeleton()); }
  else {
    if (!RV.data) {
      setHTML($('#rvFeat'), '<div class="rvsk" style="height:196px"></div><div class="rvminis"><div class="rvsk" style="height:128px"></div><div class="rvsk" style="height:128px"></div><div class="rvsk" style="height:128px"></div></div>');
      setHTML($('#rvList'), '<div class="rvsk" style="height:58px;border-radius:0"></div>'.repeat(4)); setHTML($('#rvInsights'), '');
    }
    if (!RV.comm) setHTML($('#rvComm'), '<div class="rvsk" style="height:250px"></div>');
  }
  paintRvFilter();
  window.scrollTo(0, 0);
  rvLoad(); rvPing();
  RV.timer = setInterval(() => {
    if (view !== 'rivals') return stopRivals();
    if (document.hidden) return;
    RV.tick++; rvPing();
    if (RV.tick % 360 === 0) rvLoad();                                  // the records: every 30 minutes (the server rebuilds them as often)
  }, 5000);
}
$('#navRivals').onclick = () => enterRivals();
$('#navTune').onclick = () => enterTune();
$('#navReels').onclick = () => enterReels();
async function rvLoad() {
  const name = RV.name, pub = RV.pub;
  if (pub) {                                                                 // someone else's rivalry
    if (user && [pub.a, pub.b].some((x) => rvKey(x) === rvKey(user.name))) return enterRivals(rvKey(pub.a) === rvKey(user.name) ? pub.b : pub.a);   // it's yours
    const r = await api('rivalry_public', pub);
    if (view !== 'rivals' || RV.pub !== pub) return;
    if (!r.ok) return setHTML($('#rvDetail'), `<button class="small rvback" data-rvhome>← Rivalries</button><div class="rvempty">${Pals.svg('look', 92)}<h2>This rivalry isn't available</h2><p>${esc(r.error || 'Try again in a moment.')}</p></div>`);
    RV.pubData = r; return paintPublicRivalry();
  }
  if (!name) api('rivalry_community').then((c) => { if (c.ok && view === 'rivals' && !RV.name && !RV.pub) { RV.comm = c; paintCommunity(); } });
  const r = name ? await api('rivalry', { name }) : await api('rivalries');
  if (view !== 'rivals' || RV.name !== name || RV.pub) return;
  if (!r.ok) {
    if (name) setHTML($('#rvDetail'), `<button class="small rvback" data-rvhome>← Rivalries</button><div class="rvempty">${Pals.svg(r.status === 404 ? 'wait' : 'oops', 92)}<h2>${r.status === 404 ? 'No games yet' : 'Could not load this rivalry'}</h2><p>${esc(r.error || 'Try again in a moment.')}</p></div>`);
    else if (!RV.data) setHTML($('#rvFeat'), `<div class="rvempty">${Pals.svg('oops', 92)}<h2>Could not load your rivalries</h2><p>${esc(r.error || 'Try again in a moment.')}</p><div class="row"><button class="primary" data-rvretry>Try again</button></div></div>`);
    return;
  }
  if (name) { RV.detail = r; paintRivalDetail(); } else { RV.data = r; paintRivals(); }
}
// challenges: what the server says is pending, accepted, declined or gone
async function rvPing() {
  const r = await api('ping');
  if (!r.ok || view !== 'rivals') return;
  const prev = RV.outbox, out = r.outbox;
  if (out && out.status === 'accepted' && out.code) { RV.outbox = null; api('cancel'); return enterGame(out.code); }
  if (prev && prev.status === 'pending' && !RV.cancelling && !out && Date.now() - (prev.ts || 0) > 9.5 * 60e3) RV.notice[rvKey(prev.to)] = { kind: 'expired', at: Date.now() };   // gone after 10 minutes: no answer (otherwise it was withdrawn)
  if (out && out.status === 'declined' && !(prev && prev.status === 'declined' && prev.id === out.id)) RV.notice[rvKey(out.to)] = { kind: 'declined', at: Date.now() };
  RV.cancelling = false;
  RV.outbox = out && out.status !== 'accepted' ? out : null;
  const inSig = (r.inbox || []).map((c) => c.id).join();
  RV.inbox = r.inbox || [];
  if (inSig !== RV.inSig && RV.data && !RV.name) { RV.inSig = inSig; paintRivals(); }   // a challenge from a rival puts their card first
  RV.inSig = inSig;
  rvRepaintActions();
}
const rvLabel = (s) => (s.last.result === 'loss' ? 'Settle the score' : s.lead > 0 ? 'Defend your lead' : 'Run it back');
function rvActions(s, mode) {
  const big = mode === true, row = mode === 'row';
  const k = rvKey(s.name), out = RV.outbox, inc = RV.inbox.find((c) => rvKey(c.from) === k), note = RV.notice[k];
  if (row) {                                                                 // one button, and short states
    if (!s.available) return '<div class="rvact"></div>';
    if (inc) return `<div class="rvact"><span class="rvstate sm">Challenged you</span><button class="small" data-rva="decline" data-id="${esc(inc.id)}" aria-label="Decline">✕</button><button class="small primary" data-rva="accept" data-id="${esc(inc.id)}">Accept</button></div>`;
    if (RV.sending === k) return '<div class="rvact"><span class="rvstate sm"><i class="spin"></i>Sending…</span></div>';
    if (out && out.status === 'pending' && rvKey(out.to) === k) return '<div class="rvact"><span class="rvstate sm"><i class="spin"></i>Waiting…</span><button class="small" data-rva="cancel">Cancel</button></div>';
    const msg = note && Date.now() - note.at < 90e3 ? `<span class="rvstate sm bad">${note.kind === 'declined' ? 'Declined' : note.kind === 'error' ? esc(note.text) : 'Expired'}</span>` : '';
    const busy = !!(out && out.status === 'pending');
    return `<div class="rvact">${msg}<button class="small primary" data-rva="run" ${busy ? `disabled title="You already have a challenge waiting for ${esc(out.to)}"` : ''}>${rvLabel(s)}</button></div>`;
  }
  if (!s.available) return `<div class="rvact"><span class="rvwhen">${s.away ? 'This player is on another server right now' : 'This account is no longer available'}</span></div>`;
  if (inc) return `<div class="rvact"><span class="rvstate">${esc(s.name)} challenged you${inc.match ? ` · ${esc(Match.label(inc.match))}` : ''} · ${tcLabel(inc.tc)}</span><button class="small" data-rva="decline" data-id="${esc(inc.id)}">Decline</button><button class="small primary" data-rva="accept" data-id="${esc(inc.id)}">Accept</button></div>`;
  if (RV.sending === k) return `<div class="rvact"><span class="rvstate"><i class="spin"></i>Sending…</span></div>`;
  if (out && out.status === 'pending' && rvKey(out.to) === k) {
    return `<div class="rvact"><span class="rvstate"><i class="spin"></i>Challenge sent · waiting for ${esc(s.name)}</span><button class="small" data-rva="cancel">Cancel</button>${!s.online ? `<span class="rvnote">${esc(s.name)} is offline. The challenge stays open for 10 minutes.</span>` : s.playing ? `<span class="rvnote">${esc(s.name)} is in a game; they'll see it when they're back.</span>` : ''}</div>`;
  }
  const busy = !!(out && out.status === 'pending'), dis = busy ? `disabled title="You already have a challenge waiting for ${esc(out.to)}"` : '';
  const msg = note && Date.now() - note.at < 90e3 ? `<span class="rvstate bad">${note.kind === 'declined' ? `${esc(s.name)} declined` : note.kind === 'error' ? esc(note.text) : 'No answer: the challenge expired'}</span>` : '';
  return `<div class="rvact">${msg}<button class="small" data-rva="bo3" ${dis}>Best of 3</button><button class="small primary" data-rva="run" ${dis}>${rvLabel(s)}</button>${big && !msg && !busy ? `<span class="rvnote">${s.playing ? `${esc(s.name)} is playing a game right now` : s.online ? `${esc(s.name)} is online` : `${esc(s.name)} is offline; a challenge stays open for 10 minutes`} · ${tcLabel(s.last.tc)}</span>` : ''}</div>`;
}
function rvFind(k) {
  if (RV.detail && rvKey(RV.detail.rival.name) === k) return RV.detail.rival;
  return RV.data && RV.data.list.find((s) => rvKey(s.name) === k);
}
function rvRepaintActions() {
  document.querySelectorAll('#rivals [data-actfor]').forEach((el) => { const s = rvFind(el.dataset.actfor); if (s) setHTML(el, rvActions(s, el.dataset.big === '1' ? true : el.dataset.mode)); });
}
// live = during a game: also re-asked every 2 minutes, so a picture someone changes (or removes) shows up while you play
// a picture's URL is stable (the browser keeps it and re-asks with its ETag: a 304), plus the version once it is known
// (mine from avAt; others' once avRefresh has seen it), which the server caches for good
const AVE = new Map();   // name -> ETag last seen by avRefresh
const avSrc = (name) => `/api?r=avatar&n=${encodeURIComponent(name)}${user && name === user.name && user.avAt ? '&v=' + user.avAt : AVE.get(name) ? '&e=' + encodeURIComponent(AVE.get(name)) : ''}`;
// a picture, or nothing when the player has none (the 404 removes it, leaving whatever was there before)
// players with no picture: remembered for 10 minutes, because browsers don't keep a "no picture" answer and every redraw
// (the online list after each poll) would ask again
const AVNONE = new Map(), AVNONE_MS = 600e3;
const avNone = (name) => { if (user && name === user.name && user.avAt) return false; const t = AVNONE.get(name); return !!t && Date.now() - t < AVNONE_MS; };
function avGone(el) { if (el.dataset.avn) AVNONE.set(el.dataset.avn, Date.now()); el.remove(); }
const avImg = (name, px = 20, live) => (avNone(name) || OFF.has('pics') ? '' : `<img class="avi s${px}" src="${avSrc(name, live)}" alt="" width="${px}" height="${px}" loading="lazy" decoding="async" data-avn="${esc(name)}" onerror="avGone(this)">`);
// a chat message body: a GIF link from a known GIF site shows as the picture, anything else is text with @mentions
const GIF_RE = /^https:\/\/(?:media\d*\.giphy\.com|i\.giphy\.com|media\.tenor\.com|c\.tenor\.com|media\d\.tenor\.com|i\.imgur\.com)\/[\w\-.\/%@~]+\.(?:gif|webp)$/i;
const chatBody = (text) => (GIF_RE.test(String(text).trim()) ? `<img class="chatgif" src="${esc(String(text).trim())}" alt="GIF" loading="lazy" referrerpolicy="no-referrer">` : mentionify(esc(text)));
function rvAvatar(name, cls, online) { return `<span class="rav ${cls || ''}">${esc((name || '?')[0].toUpperCase())}${avImg(name, 40)}${online != null ? `<span class="dot ${online ? 'on' : ''}" title="${online ? 'online' : 'offline'}"></span>` : ''}</span>`; }
const rvStrip = (strip) => `<span class="rstrip" aria-label="Recent results, oldest first: ${strip.map((x) => RES[{ w: 'win', l: 'loss', d: 'draw' }[x]][2]).join(', ')}">${strip.map((x) => `<i class="${x}" title="${{ w: 'You won', l: 'You lost', d: 'Draw' }[x]}">${x.toUpperCase()}</i>`).join('')}</span>`;
function rvLeadText(s) {
  const chg = s.leadChange === 'them' ? `<span class="chg">${esc(s.name)} just took the lead</span>` : s.leadChange === 'me' ? '<span class="chg">You just took the lead</span>' : '';
  const t = s.lead > 0 ? `You lead by <b>${s.lead}</b>` : s.lead < 0 ? `<b>${esc(s.name)}</b> leads by <b>${-s.lead}</b>` : s.games === 1 && s.d ? 'One game, drawn' : 'Level';
  return chg || t;
}
function rvMatchup(s, me, big) {
  const cat = CAT_NAME[s.cat] || '';
  const theirs = s.available ? `${rvRating(s.rating)}${s.rating && cat ? ' · ' + cat : ''}` : (s.away ? 'on another server' : 'account unavailable');
  return `<div class="rvm">
    <div class="rvp me">${rvAvatar(me.name, 'me')}<span class="rpn"><b>You</b><span>${rvRating(s.myRating)}${s.myRating && cat ? ' · ' + cat : ''}</span></span></div>
    <div class="rvscore" aria-label="Head to head: you ${s.w}, ${esc(s.name)} ${s.l}, ${s.d} drawn"><span class="n"><span class="${s.w > s.l ? 'lead' : s.w === s.l ? 'lead' : ''}">${s.w}</span><i>–</i><span class="${s.l > s.w ? 'lead' : s.w === s.l ? 'lead' : ''}">${s.l}</span></span><small>${s.d ? `${s.d} draw${s.d > 1 ? 's' : ''}` : big ? 'no draws' : '&nbsp;'}</small></div>
    <div class="rvp them"><span class="rpn"><b>${esc(s.name)}</b><span>${theirs}</span></span>${rvAvatar(s.name, s.available ? '' : 'gone', s.available ? s.online : null)}</div>
  </div>`;
}
// ---- the home page: insights, your featured rivalries, around the community, all rivalries ----
const RV_SORTS = {
  recent: ['Recently played', (a, b) => b.last.at - a.last.at],
  most: ['Most played', (a, b) => b.games - a.games || b.last.at - a.last.at],
  close: ['Closest', (a, b) => (b.games >= 3) - (a.games >= 3) || Math.abs(a.w - a.l) / a.games - Math.abs(b.w - b.l) / b.games || b.games - a.games],
  lead: ['Biggest lead', (a, b) => b.lead - a.lead || b.games - a.games],
  losing: ['Longest losing streak', (a, b) => ((b.streak && b.streak.who === 'them' ? b.streak.n : 0) - (a.streak && a.streak.who === 'them' ? a.streak.n : 0)) || a.lead - b.lead],
};
try { const v = localStorage.getItem('chess:rvSort'); if (RV_SORTS[v]) RV.sort = v; } catch {}
RV.sort = RV.sort || 'recent';
const rvScoreSpans = (w, l) => `<span class="${w >= l ? 'lead' : ''}">${w}</span><i>–</i><span class="${l >= w ? 'lead' : ''}">${l}</span>`;
const rvLeadShort = (s) => (s.lead > 0 ? `You lead by ${s.lead}` : s.lead < 0 ? `${esc(s.name)} leads by ${-s.lead}` : 'Level');
function rvForm(strip, n) {
  const list = strip.slice(-n);
  return list.length ? rvStrip(list) : '';
}
function rvStreakText(s) {
  if (!s.streak || s.streak.n < 2) return '';
  return `<span class="rvstk ${s.streak.who === 'me' ? 'w' : 'l'}" title="${s.streak.who === 'me' ? 'Your' : esc(s.name) + "'s"} winning streak">${s.streak.who === 'me' ? 'W' : 'L'}${s.streak.n}</span>`;
}
// the top featured rivalry: the full matchup
function rvFeatHero(s, me, f) {
  const cat = CAT_NAME[s.cat] || '';
  return `<article class="rvfh" tabindex="0" data-rvgo="${esc(s.name)}" data-rv="${esc(s.name)}" aria-label="Rivalry with ${esc(s.name)}: you ${s.w}, ${esc(s.name)} ${s.l}">
    <div class="rvk"><span class="rvwhy">${esc(f.why)}</span><span class="rvtiert ${s.tier.key}">${esc(s.tier.label)}</span></div>
    <div class="rvfm">
      <div class="rvside">${rvAvatar(me.name, 'me')}<div><b>You</b><span>${rvRating(s.myRating)}${cat ? `<span class="cat"> · ${cat}</span>` : ''}</span></div></div>
      <div class="rvbig"><div class="n">${rvScoreSpans(s.w, s.l)}</div></div>
      <div class="rvside them"><div><b>${esc(s.name)}</b><span>${s.playing ? 'in a game now' : s.online ? 'online' : rvRating(s.rating) + (cat ? `<span class="cat"> · ${cat}</span>` : '')}</span></div>${rvAvatar(s.name, '', s.online)}</div>
    </div>
    <div class="rvcap">${rvLeadShort(s)}${s.d ? ` · ${s.d} draw${s.d > 1 ? 's' : ''}` : ''} · ${s.games} games</div>
    <div class="rvff"><div class="rvform"><small>Form</small>${rvForm(s.strip, 8)}${rvStreakText(s)}</div><div data-actfor="${esc(rvKey(s.name))}" data-mode="card">${rvActions(s)}</div></div>
  </article>`;
}
// the other featured ones: compact, the score on the right
function rvFeatMini(s, f) {
  return `<article class="rvfmn" tabindex="0" data-rvgo="${esc(s.name)}" data-rv="${esc(s.name)}" aria-label="Rivalry with ${esc(s.name)}: you ${s.w}, ${esc(s.name)} ${s.l}">
    <div class="rvmw">${rvAvatar(s.name, '', s.online)}<div class="rvmn"><span class="rvwhy">${esc(f.why)}</span><b>${esc(s.name)}</b><span>${rvRating(s.rating)} · ${rvLeadShort(s)}</span></div></div>
    <div class="rvms"><div class="n">${rvScoreSpans(s.w, s.l)}</div>${s.d ? `<small>${s.d} draw${s.d > 1 ? 's' : ''}</small>` : ''}</div>
    <div class="rvmf">${rvForm(s.strip, 6)}${rvStreakText(s)}</div>
    <div class="rvma" data-actfor="${esc(rvKey(s.name))}" data-mode="row">${rvActions(s, 'row')}</div>
  </article>`;
}
// all rivalries: one line each
function rvRow(s) {
  return `<div class="rvr" role="link" tabindex="0" data-rvgo="${esc(s.name)}" data-rv="${esc(s.name)}" aria-label="Rivalry with ${esc(s.name)}">
    ${rvAvatar(s.name, s.available ? '' : 'gone', s.available ? s.online : null)}
    <div class="rvrn"><b>${esc(s.name)}</b><span>${s.available ? rvRating(s.rating) : s.away ? 'on another server' : 'account removed'} · ${rvAgo(s.last.at)}</span></div>
    <div class="rvrs"><span class="n">${rvScoreSpans(s.w, s.l)}</span>${s.d ? `<small>${s.d}D</small>` : ''}</div>
    <div class="rvrf">${rvForm(s.strip, 5)}</div>
    <div class="rvra" data-actfor="${esc(rvKey(s.name))}" data-mode="row">${rvActions(s, 'row')}</div>
  </div>`;
}
// someone else's rivalry: circular avatars, both names, a neutral light/dark record (no "you")
const rvCircle = (name, side, big) => `<span class="rvcir ${side}${big ? ' big' : ''}">${esc((name || '?')[0].toUpperCase())}</span>`;
const rvPairStrip = (strip, a, b) => `<span class="rvpst" aria-label="Recent games, oldest first">${strip.map((x) => `<i class="${x}" title="${x === 'a' ? esc(a) + ' won' : x === 'b' ? esc(b) + ' won' : 'Draw'}">${x === 'd' ? '½' : esc((x === 'a' ? a : b)[0].toUpperCase())}</i>`).join('')}</span>`;
const RV_KIND = { competitive: 'Most competitive', favourite: 'Community favourite', rising: 'Rising rivalry' };
function rvCommFeature(p) {
  const since = new Date(p.first).toLocaleDateString([], { month: 'short', year: 'numeric' });
  return `<article class="cmf" tabindex="0" data-rvpub="${esc(p.a)}~${esc(p.b)}" aria-label="${esc(p.a)} against ${esc(p.b)}: ${p.aw} to ${p.bw}">
    <div><span class="cmk k-${esc(p.kind)}">${RV_KIND[p.kind] || 'Featured'}</span></div>
    <div class="cmm">
      <div class="cmp">${rvCircle(p.a, 'a', true)}<button class="cmname" data-rvprof="${esc(p.a)}">${esc(p.a)}</button><span>${rvRating(p.ra)}</span></div>
      <div class="cms"><div class="n">${rvScoreSpans(p.aw, p.bw)}</div></div>
      <div class="cmp">${rvCircle(p.b, 'b', true)}<button class="cmname" data-rvprof="${esc(p.b)}">${esc(p.b)}</button><span>${rvRating(p.rb)}</span></div>
    </div>
    <div class="cmcap">${[p.d ? `${p.d} draw${p.d > 1 ? 's' : ''}` : '', /games since/.test(p.why) ? '' : `${p.n} games since ${since}`].filter(Boolean).join(' · ')}</div>
    <p class="cmwhy">${esc(p.why)}${p.aw !== p.bw ? `. ${esc(p.aw > p.bw ? p.a : p.b)} leads.` : '.'}</p>
    <div class="cmf2">${rvPairStrip(p.strip, p.a, p.b)}<button class="small" data-rvpubgo="${esc(p.a)}~${esc(p.b)}">View rivalry</button></div>
  </article>`;
}
function rvCommCard(p) {
  return `<article class="cmc" tabindex="0" data-rvpub="${esc(p.a)}~${esc(p.b)}" aria-label="${esc(p.a)} against ${esc(p.b)}: ${p.aw} to ${p.bw}">
    <div><span class="cmk k-${esc(p.kind)}">${RV_KIND[p.kind] || ''}</span></div>
    <div class="cmcm"><div class="cmcp">${rvCircle(p.a, 'a')}<b>${esc(p.a)}</b></div><div class="n">${rvScoreSpans(p.aw, p.bw)}</div><div class="cmcp r"><b>${esc(p.b)}</b>${rvCircle(p.b, 'b')}</div></div>
    <p class="cmwhy">${esc(p.why)}</p>
    ${rvPairStrip(p.strip.slice(-8), p.a, p.b)}
  </article>`;
}
function paintRvFilter() {
  const d = RV.data, n = d ? { active: d.list.filter((s) => s.active && !s.archived).length, all: d.list.length, arch: d.list.filter((s) => s.archived || !s.active).length } : {};
  document.querySelectorAll('#rvFilter button').forEach((b) => { b.classList.toggle('on', b.dataset.f === RV.filter); b.setAttribute('aria-selected', b.dataset.f === RV.filter); setText(b, b.dataset.l + (d ? ` ${n[b.dataset.f]}` : '')); });
  const sel = $('#rvSort'); if (sel && sel.value !== RV.sort) sel.value = RV.sort;
}
function paintRivals() {
  const d = RV.data, me = d.me, f = RV.filter;
  paintRvFilter();
  const none = !d.list.length;
  // insights: one quiet line of facts
  setHTML($('#rvInsights'), d.insights.length ? d.insights.slice(0, 4).map((x) => `<button class="rvi" data-rvopen="${esc(x.name)}"><small>${esc(x.label)}</small><b>${esc(x.name)}</b><span>${esc(x.text)}</span></button>`).join('') : '');
  // featured: the curated few (the server picks them from the records)
  const byName = new Map(d.list.map((s) => [s.name, s]));
  const feat = (d.featured || []).map((f) => ({ f, s: byName.get(f.name) })).filter((x) => x.s);
  $('#rvFeatSec').classList.toggle('hidden', none);
  setHTML($('#rvFeat'), feat.length ? `${rvFeatHero(feat[0].s, me, feat[0].f)}${feat.length > 1 ? `<div class="rvminis">${feat.slice(1).map((x) => rvFeatMini(x.s, x.f)).join('')}</div>` : ''}`
    : '<p class="rvquiet">Play the same people a few more times and your closest matchups will show up here.</p>');
  // all rivalries
  $('#rvAllSec').classList.toggle('hidden', none);
  $('#rvEmpty').classList.toggle('hidden', !none);
  const list = d.list.filter((s) => (f === 'all' ? true : f === 'arch' ? s.archived || !s.active : s.active && !s.archived));
  const waiting = (s) => (RV.inbox.some((c) => rvKey(c.from) === rvKey(s.name)) ? 0 : 1);
  list.sort((a, b) => waiting(a) - waiting(b) || RV_SORTS[RV.sort][1](a, b));
  let html;
  if (!list.length) html = f === 'arch'
    ? '<p class="rvquiet">Nothing archived. Rivalries you haven\'t played for 45 days move here, and so do ones you archive yourself; a new game brings them back.</p>'
    : `<p class="rvquiet">No games in the last 45 days. <button class="linkbtn" data-rvfilter="all">Show all ${d.list.length}</button></p>`;
  else html = list.map(rvRow).join('');
  const el = $('#rvList'), key = f + '|' + RV.sort;
  if (el._h === html) return;
  const token = (RV.paintTok = (RV.paintTok || 0) + 1);
  if (el.dataset.key && el.dataset.key !== key) {                       // a quick cross-fade when the filter or order changes (not on the first paint)
    el.classList.add('fade');
    setTimeout(() => { if (token !== RV.paintTok) return; setHTML(el, html); el.dataset.key = key; el.classList.remove('fade'); }, 140);
  } else { setHTML(el, html); el.dataset.key = key; el.classList.remove('fade'); }
}
function paintCommunity() {
  const c = RV.comm;
  if (!c) return;
  const picks = c.picks || [];
  $('#rvCommSec').classList.remove('hidden');
  setHTML($('#rvComm'), c.featured
    ? `${rvCommFeature(c.featured)}${picks.length ? `<div class="cmrow">${picks.slice(0, 6).map(rvCommCard).join('')}</div>` : ''}`
    : '<p class="rvquiet">Community rivalries appear once players start meeting the same opponents regularly. Every game you finish helps.</p>');
}
$('#rvFilter').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-f]'); if (!b) return;
  RV.filter = b.dataset.f;
  try { localStorage.setItem('chess:rvFilter', RV.filter); } catch {}
  if (RV.data) paintRivals(); else paintRvFilter();
});
$('#rvSort').addEventListener('change', (e) => {
  RV.sort = RV_SORTS[e.target.value] ? e.target.value : 'recent';
  try { localStorage.setItem('chess:rvSort', RV.sort); } catch {}
  if (RV.data) paintRivals();
});
// someone else's rivalry
function paintPublicRivalry() {
  const d = RV.pubData, a = d.a, b = d.b, st = d.stats, N = st.games || 1, pc = (x) => Math.round((x / N) * 1000) / 10;
  const since = new Date(d.rival.first).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const who = (w) => (w === 'me' ? a.name : b.name);
  const cell = (label, big, sub) => `<div class="rvst"><small>${label}</small><b>${big}</b><span>${sub || '&nbsp;'}</span></div>`;
  const enc = d.encounters.slice(0, RV.encShown).map((g) => {
    const winner = g.result === 'win' ? a.name : g.result === 'loss' ? b.name : null;
    return `<div class="rve"><span class="rvcir ${g.result === 'win' ? 'a' : g.result === 'loss' ? 'b' : 'dr'} sm" title="${winner ? esc(winner) + ' won' : 'Draw'}">${winner ? esc(winner[0].toUpperCase()) : '½'}</span>
      <span class="rinfo"><b>${winner ? `${esc(winner)} won` : 'Draw'}${g.reason ? ` · ${esc(g.reason)}` : ''}</b><span>${new Date(g.at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })} · ${g.tc !== undefined ? tcLabel(g.tc) : '—'} · ${esc(a.name)} had ${g.color === 'w' ? 'White' : 'Black'}${g.op ? ` · ${esc(g.op)}` : ''}</span></span>
      <span></span>${g.id ? `<button class="small" data-rvgame="${esc(g.id)}">Replay</button>` : '<span class="rvwhen">no replay</span>'}</div>`;
  }).join('');
  const ms = d.moments, shown = RV.tlAll ? ms : ms.slice(-8);
  setHTML($('#rvDetail'), `<button class="small rvback" data-rvhome>← Rivalries</button>
    <section class="rvhero cmhero">
      <div class="cmk">Community rivalry</div>
      <div class="cmm">
        <div class="cmp">${rvCircle(a.name, 'a', true)}<button class="cmname" data-rvprof="${esc(a.name)}">${esc(a.name)}</button><span>${rvRating(a.rating)}${a.online ? ' · online' : ''}</span></div>
        <div class="cms"><div class="n">${rvScoreSpans(st.w, st.l)}</div></div>
        <div class="cmp">${rvCircle(b.name, 'b', true)}<button class="cmname" data-rvprof="${esc(b.name)}">${esc(b.name)}</button><span>${rvRating(b.rating)}${b.online ? ' · online' : ''}</span></div>
      </div>
      <div class="cmcap">${st.d ? `${st.d} draw${st.d > 1 ? 's' : ''} · ` : ''}${st.games} games since ${since}</div>
      <div><div class="rvbar neutral" role="img" aria-label="${esc(a.name)} ${st.w} wins, ${st.d} draws, ${esc(b.name)} ${st.l} wins">${st.w ? `<i class="a" style="width:${pc(st.w)}%"></i>` : ''}${st.d ? `<i class="d" style="width:${pc(st.d)}%"></i>` : ''}${st.l ? `<i class="b" style="width:${pc(st.l)}%"></i>` : ''}</div>
        <div class="rvbarl"><span>${esc(a.name)} ${st.w}</span><span>${st.d} drawn</span><span>${esc(b.name)} ${st.l}</span></div></div>
      <div class="rvtierrow"><span class="rvtiert ${d.rival.tier.key}">${esc(d.rival.tier.label)}</span><span>${st.w === st.l ? 'Level' : `${esc(st.w > st.l ? a.name : b.name)} leads by ${Math.abs(st.w - st.l)}`}</span></div>
    </section>
    <section class="rvstats" aria-label="Head-to-head statistics">
      ${cell('Games', st.games, `since ${rvDate(d.rival.first)}`)}
      ${cell(`${esc(a.name)}'s score`, `${st.pct}%`, 'a draw counts half')}
      ${cell('Current streak', st.streak ? `${st.streak.n} · ${esc(who(st.streak.who))}` : '—', st.streak ? 'wins in a row' : 'the last game was drawn')}
      ${cell('Longest winning run', `${st.longest.me} · ${st.longest.them}`, `${esc(a.name)} · ${esc(b.name)}`)}
      ${cell('Average game', st.avgDur ? fmtDur(st.avgDur) : '—', st.avgDur ? 'from start to finish' : 'not recorded')}
      ${cell('Biggest upset', st.upset ? `${st.upset.gap} pts` : '—', st.upset ? `by ${esc(who(st.upset.who))} · ${rvDate(st.upset.at)}` : 'none yet')}
      ${cell('Most played opening', st.opening ? esc(st.opening.name) : '—', st.opening ? `${st.opening.n} of ${st.openingsKnown} games` : 'not enough data')}
      ${cell('Last played', rvAgo(d.rival.last.at), new Date(d.rival.last.at).toLocaleDateString())}
    </section>
    <div class="rvcols"><div><section class="rvsec"><h2>Encounters<small>${d.encounters.length} game${d.encounters.length === 1 ? '' : 's'}, newest first</small></h2>${enc}${d.encounters.length > RV.encShown ? `<button class="small rvmore" data-rvmore>Show ${Math.min(30, d.encounters.length - RV.encShown)} more</button>` : ''}</section></div>
      <div><section class="rvsec"><h2>Their history<small>${ms.length} moment${ms.length === 1 ? '' : 's'}</small></h2>${ms.length > shown.length ? `<button class="small rvmore" style="margin:0 0 10px" data-rvtl>Show ${ms.length - shown.length} earlier</button>` : ''}
        <ol class="rtl">${shown.map((m) => `<li class="${m.accent ? 'acc' : ''}"><div class="t">${esc(m.text)}</div><div class="m"><span>${new Date(m.at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}</span>${m.id ? `<button data-rvgame="${esc(m.id)}">View game</button>` : ''}</div></li>`).join('')}</ol></section></div></div>`);
}
function rvDetailSkeleton() {
  return `<button class="small rvback" data-rvhome>← Rivalries</button><div class="rvhero"><div class="rvsk" style="height:120px;background:none"></div></div><div class="rvsk" style="height:150px"></div><div class="rvsk" style="height:260px"></div>`;
}
function paintRivalDetail() {
  const d = RV.detail, s = d.rival, me = d.me, st = d.stats, k = rvKey(s.name), N = st.games || 1;
  const pc = (x) => Math.round((x / N) * 1000) / 10;
  const tier = s.tier, next = tier.next;
  const hero = `<section class="rvhero" data-rv="${esc(s.name)}">
    ${rvMatchup(s, me, true)}
    <div><div class="rvbar" role="img" aria-label="${st.w} wins, ${st.d} draws, ${st.l} losses">${st.w ? `<i class="w" style="width:${pc(st.w)}%"></i>` : ''}${st.d ? `<i class="d" style="width:${pc(st.d)}%"></i>` : ''}${st.l ? `<i class="l" style="width:${pc(st.l)}%"></i>` : ''}</div>
      <div class="rvbarl"><span>${st.w} win${st.w === 1 ? '' : 's'}</span><span>${st.d} draw${st.d === 1 ? '' : 's'}</span><span>${st.l} loss${st.l === 1 ? '' : 'es'}</span></div></div>
    <div class="rvtierrow"><span class="rtier ${tier.key}">${esc(tier.label)}</span><span>${rvLeadText(s)}</span>${next ? `<span class="rvprog" title="${tier.meaningful} of ${Math.round(tier.meaningful / Math.max(next.progress, 0.01))} full games"><i style="width:${Math.round(next.progress * 100)}%"></i></span><span>${esc(next.label)}: ${esc(next.text)}</span>` : '<span>The highest tier there is.</span>'}</div>
    <div class="rvheroact"><div data-actfor="${esc(k)}" data-big="1">${rvActions(s, true)}</div><button class="ghost" data-rva="archive">${s.archived ? 'Unarchive' : 'Archive'}</button></div>
  </section>`;
  const streak = st.streak ? `${st.streak.n} ${st.streak.who === 'me' ? 'win' : 'loss'}${st.streak.n > 1 ? (st.streak.who === 'me' ? 's' : 'es') : ''}` : '—';
  const colN = st.colors.w + st.colors.b, wp = colN ? Math.round((st.colors.w / colN) * 100) : 0;
  const cell = (label, big, sub) => `<div class="rvst"><small>${label}</small><b>${big}</b><span>${sub || '&nbsp;'}</span></div>`;
  const stats = `<section class="rvstats" aria-label="Head-to-head statistics">
    ${cell('Games', st.games, `since ${rvDate(s.first)}`)}
    ${cell('Your score', `${st.pct}%`, 'a draw counts half')}
    ${cell('Current streak', streak, st.streak ? (st.streak.who === 'me' ? 'yours' : esc(s.name) + "'s") : 'the last game was drawn')}
    ${cell('Longest winning run', `${st.longest.me} · ${st.longest.them}`, `you · ${esc(s.name)}`)}
    ${cell('Average game', st.avgDur ? fmtDur(st.avgDur) : '—', st.avgDur ? 'from start to finish' : 'not recorded for these games')}
    ${cell('Your colour', colN ? (wp === 50 ? 'Even' : wp > 50 ? 'White' : 'Black') : '—', colN ? `White in ${st.colors.w} of ${colN} games` : '')}
    ${cell('Biggest upset', st.upset ? `${st.upset.gap} pts` : '—', st.upset ? `${st.upset.who === 'me' ? 'by you' : 'by ' + esc(s.name)} · ${rvDate(st.upset.at)}${st.upset.id ? ` · <button data-rvgame="${esc(st.upset.id)}">view</button>` : ''}` : 'no win against the odds yet')}
    ${cell('Most played opening', st.opening ? esc(st.opening.name) : '—', st.opening ? `${st.opening.n} of ${st.openingsKnown} games with a known opening` : 'not enough data')}
  </section>`;
  const enc = d.encounters.slice(0, RV.encShown).map((g) => {
    const [c, L, word] = RES[g.result] || RES.draw;
    const delta = g.delta != null ? `<span class="rdelta ${g.delta > 0 ? 'pos' : g.delta < 0 ? 'neg' : ''}" title="Your rating change">${g.delta > 0 ? '+' : g.delta < 0 ? '−' : '±'}${Math.abs(g.delta)}</span>` : '<span class="rdelta" title="Not rated">—</span>';
    return `<div class="rve"><span class="rpill ${c}" title="${word}">${L}</span>
      <span class="rinfo"><b>${word}${g.reason ? ` · ${esc(g.reason)}` : ''}</b><span>${new Date(g.at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })} · ${g.tc !== undefined ? tcLabel(g.tc) : '—'} · ${g.color === 'w' ? 'White' : g.color === 'b' ? 'Black' : ''}${g.op ? ` · ${esc(g.op)}` : ''}</span></span>
      ${delta}${g.id ? `<button class="small" data-rvgame="${esc(g.id)}">Replay</button>` : '<span class="rvwhen" title="Played before games were saved">no replay</span>'}</div>`;
  }).join('');
  const encMore = d.encounters.length > RV.encShown ? `<button class="small rvmore" data-rvmore>Show ${Math.min(30, d.encounters.length - RV.encShown)} more of ${d.encounters.length - RV.encShown}</button>` : '';
  const ss = d.season, now = Date.now();
  const days = (ms) => { const n = Math.max(0, Math.ceil(ms / 86400e3)); return n === 1 ? '1 day' : `${n} days`; };
  const season = `<section class="rvsec rvseason"><h2>Season${ss ? ` ${ss.no}` : 's'}<small>${ss ? `${days(ss.end - now)} left` : ''}</small></h2>
    ${ss ? `<div class="sc"><div><div class="big">${ss.w} – ${ss.l}</div><div class="sub">You · ${esc(s.name)} · ${ss.games} game${ss.games === 1 ? '' : 's'}${ss.d ? `, ${ss.d} drawn` : ''} since ${rvDate(ss.start)}</div></div>${ss.strip.length ? rvStrip(ss.strip) : '<span class="sub">No games yet this season</span>'}</div>
      <div class="start"><button class="small" data-rva="season-end">End season now</button></div>`
    : `<div class="sub">A season is a fresh score over a set time; it ends by itself and your lifetime record stays as it is.</div>
      <div class="start"><select id="rvSeasonLen" aria-label="Season length">${d.seasonDays.map((n) => `<option value="${n}"${n === 14 ? ' selected' : ''}>${n === 7 ? '1 week' : n === 14 ? '2 weeks' : '1 month'}</option>`).join('')}</select><button class="small primary" data-rva="season-start" ${s.available ? '' : 'disabled'}>Start a season</button></div>`}
    ${d.seasons.filter((x) => x.done).length ? `<div class="rvpast">${d.seasons.filter((x) => x.done).map((x) => `<div><span>Season ${x.no} · ${rvDate(x.start)}–${rvDate(x.end)}</span><span>${!x.games ? 'no games' : x.winner === 'me' ? `You won ${x.w}–${x.l}` : x.winner === 'them' ? `${esc(s.name)} won ${x.l}–${x.w}` : `Level ${x.w}–${x.l}`}${x.d ? `, ${x.d} drawn` : ''}</span></div>`).join('')}</div>` : ''}
  </section>`;
  const ms = d.moments, shown = RV.tlAll ? ms : ms.slice(-8);
  const timeline = `<section class="rvsec"><h2>Your history<small>${ms.length} moment${ms.length === 1 ? '' : 's'}</small></h2>
    ${ms.length > shown.length ? `<button class="small rvmore" style="margin:0 0 10px" data-rvtl>Show ${ms.length - shown.length} earlier</button>` : ''}
    <ol class="rtl">${shown.map((m) => `<li class="${m.accent ? 'acc' : m.who || ''}"><div class="t">${esc(m.text)}</div><div class="m"><span>${new Date(m.at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}</span>${m.id ? `<button data-rvgame="${esc(m.id)}">View game</button>` : ''}</div></li>`).join('')}</ol></section>`;
  setHTML($('#rvDetail'), `<button class="small rvback" data-rvhome>← Rivalries</button>${hero}${stats}
    <div class="rvcols"><div><section class="rvsec"><h2>Encounters<small>${d.encounters.length} game${d.encounters.length === 1 ? '' : 's'}, newest first</small></h2>${enc}${encMore}</section></div><div>${season}${timeline}</div></div>`);
}
// every control on the page
$('#rivals').addEventListener('click', async (e) => {
  const t = e.target;
  if (t.closest('[data-rvhome]')) return enterRivals();
  if (t.closest('[data-rvretry]')) return rvLoad();
  if (t.closest('[data-rvlobby]')) return enterLobby();
  const fb = t.closest('[data-rvfilter]'); if (fb) { RV.filter = fb.dataset.rvfilter; return paintRivals(); }
  const op = t.closest('[data-rvopen]'); if (op) return enterRivals(op.dataset.rvopen);
  const pf = t.closest('[data-rvprof]'); if (pf) return enterProfile(pf.dataset.rvprof);
  const gm = t.closest('[data-rvgame]'); if (gm) return enterArchive(gm.dataset.rvgame, { back: RV.pub ? 'rivalry:' + RV.pub.a + '~' + RV.pub.b : 'rival:' + (RV.detail ? RV.detail.rival.name : '') });
  const pg = t.closest('[data-rvpubgo]') || (!t.closest('button') && t.closest('[data-rvpub]'));
  if (pg) { const [a, b] = (pg.dataset.rvpubgo || pg.dataset.rvpub).split('~'); return enterRivals(null, { a, b }); }
  if (t.closest('[data-rvmore]')) { RV.encShown += 30; return RV.pub ? paintPublicRivalry() : paintRivalDetail(); }
  if (t.closest('[data-rvtl]')) { RV.tlAll = true; return RV.pub ? paintPublicRivalry() : paintRivalDetail(); }
  const b = t.closest('button[data-rva]');
  const holder = t.closest('[data-rv]');
  if (!b) { const go = t.closest('[data-rvgo]'); if (go) enterRivals(go.dataset.rvgo); return; }
  if (b.disabled) return;
  const name = holder ? holder.dataset.rv : RV.detail && RV.detail.rival.name, s = rvFind(rvKey(name)), a = b.dataset.rva;
  if (a === 'run' || a === 'bo3') return rvChallenge(s, a === 'bo3');
  if (a === 'cancel') { RV.cancelling = true; RV.outbox = null; rvRepaintActions(); await api('cancel'); return rvPing(); }
  if (a === 'accept' || a === 'decline') {
    b.disabled = true;
    if (a === 'decline') { await api('decline', { id: b.dataset.id }); return rvPing(); }
    const r = await api('accept', { id: b.dataset.id });
    if (r.ok) return enterGame(r.code, r.snap);
    RV.notice[rvKey(name)] = { kind: 'error', text: r.error || 'That challenge expired.', at: Date.now() }; return rvPing();
  }
  if (a === 'archive') { b.disabled = true; await api('rivalry_archive', { name, on: !s.archived }); RV.data = null; return rvLoad(); }
  if (a === 'season-start' || a === 'season-end') {
    if (a === 'season-end' && !confirm('End this season now? Its result is kept.')) return;
    b.disabled = true;
    const r = await api('rivalry_season', { name, action: a === 'season-start' ? 'start' : 'end', days: +($('#rvSeasonLen') || {}).value || 14 });
    if (!r.ok) alert(r.error || 'Could not change the season.');
    return rvLoad();
  }
});
$('#rivals').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const el = e.target;
  if (el.dataset && el.dataset.rvgo) { e.preventDefault(); enterRivals(el.dataset.rvgo); }
  else if (el.dataset && el.dataset.rvpub) { e.preventDefault(); const [a, b] = el.dataset.rvpub.split('~'); enterRivals(null, { a, b }); }
});
async function rvChallenge(s, series) {
  if (!s) return;
  const k = rvKey(s.name);
  RV.sending = k; delete RV.notice[k]; rvRepaintActions();
  const r = await api('challenge', { to: s.name, tc: s.last.tc === undefined ? { base: 300, inc: 0 } : s.last.tc, match: series ? { fmt: 'bo', n: 3 } : null });   // an old game with no time control recorded: 5 + 0
  RV.sending = null;
  if (!r.ok) { RV.notice[k] = { kind: 'error', text: r.error || 'Could not send the challenge.', at: Date.now() }; rvRepaintActions(); return; }
  if (r.tour) tourStakes(r.tour);
  await rvPing();                                                          // shown as sent only once the server has it
}

// the result card: the head-to-head with this opponent, and the rematch framed by it
const RVB = { name: null, data: null, gid: null, tries: 0 };
const rvEligible = (r) => !!(r && (r.you === 'w' || r.you === 'b') && !isBot() && !isArchive() && !r.local && !r.tour && r.players.w && r.players.b);
function rvBriefFor(r) {
  if (!rvEligible(r)) { RVB.name = null; return; }
  const opp = r.players[r.you === 'w' ? 'b' : 'w'].name, gid = r.startedAt ? `${r.code}-${r.startedAt.toString(36)}` : null;
  if (RVB.name === opp && RVB.gid === gid) return;
  Object.assign(RVB, { name: opp, data: null, gid, tries: 0 });
  const load = async () => {
    const res = await api('rivalry_brief', { name: opp });
    if (RVB.name !== opp || RVB.gid !== gid) return;
    RVB.data = res.ok ? res.rival : null;
    if (gid && (!RVB.data || RVB.data.last.id !== gid) && RVB.tries++ < 4) setTimeout(load, 1500);   // the game is saved a moment after it ends
    updateOver();
    if (snap && snap.status.over && !$('#rematch').disabled) setText($('#rematch'), nextLabel(snap));
  };
  load();
}
function rvContextLabel(r) {
  if (!rvEligible(r) || !RVB.data || RVB.name !== r.players[r.you === 'w' ? 'b' : 'w'].name) return null;
  const lost = r.status && r.status.result && r.status.result !== 'draw' && r.status.result !== r.you;
  return lost ? 'Settle the score' : RVB.data.lead > 0 ? 'Defend your lead' : 'Run it back';
}
function paintORival(r) {
  const el = $('#orival'), d = RVB.data, show = rvEligible(r) && r.status.over && !r.match && d && RVB.name === r.players[r.you === 'w' ? 'b' : 'w'].name;
  el.classList.toggle('hidden', !show);
  $('#oBo3').classList.toggle('hidden', !(rvEligible(r) && r.status.over && !r.match && !r.rematchSeries && !r.rematch.length));
  if (!show) return;
  setHTML(el, `<div class="rvrow"><span class="rvlead">Rivalry with <b>${esc(d.name)}</b><span class="rtier ${d.tier.key}">${esc(d.tier.label)}</span></span><span class="os">You ${d.w} – ${d.l} ${esc(d.name)}</span></div>
    <div class="rvrow">${rvStrip(d.strip)}<span class="rvlead">${rvLeadText(d)}${d.d ? ` · ${d.d} drawn` : ''}</span></div>`);
}
$('#oBo3').onclick = async () => { if (!snap) return; $('#oBo3').disabled = true; await api('rematch', { code: gameCode, series: 'bo3' }); $('#oBo3').disabled = false; kick(); };

// ---------- quiet online / offline notes ----------
// The lobby's player list (or, on other pages, a light check every 20 s) says who is online. Changes become one small
// note in the corner: grouped, no sound, gone after a few seconds, never shown during a game you're in. A short
// absence (a reload, a flaky connection) doesn't count as going offline, and nobody is announced twice in 3 minutes.
const PRES = { on: new Set(), offSince: new Map(), last: new Map(), fed: 0, queue: { on: [], off: [] }, flushT: null, hideT: null, timer: null };
const PRES_OFF_AFTER = 45e3, PRES_COOLDOWN = 3 * 60e3;
function presenceFeed(names) {
  const now = Date.now(), set = new Set(names.filter((n) => user && n !== user.name));
  const fresh = now - PRES.fed > 75e3;                                    // first look, or back after a while: no notes for that
  PRES.fed = now;
  if (fresh) { PRES.on = set; PRES.offSince.clear(); return; }
  for (const n of set) {
    if (PRES.offSince.has(n)) { PRES.offSince.delete(n); continue; }      // back before we said they'd gone: nothing to say
    if (!PRES.on.has(n)) presenceEvent(n, 'on', now);
  }
  for (const n of PRES.on) {
    if (set.has(n)) continue;
    if (!PRES.offSince.has(n)) { PRES.offSince.set(n, now); set.add(n); continue; }   // missing once: wait and see
    if (now - PRES.offSince.get(n) < PRES_OFF_AFTER) { set.add(n); continue; }
    PRES.offSince.delete(n); presenceEvent(n, 'off', now);
  }
  PRES.on = set;
}
function presenceEvent(n, kind, now) {
  const k = n + ':' + kind;
  if (now - (PRES.last.get(k) || 0) < PRES_COOLDOWN) return;
  PRES.last.set(k, now);
  const q = PRES.queue;
  q.on = q.on.filter((x) => x !== n); q.off = q.off.filter((x) => x !== n);
  q[kind].push(n);
  clearTimeout(PRES.flushT); PRES.flushT = setTimeout(presenceFlush, 1500);   // gather what happens at about the same time
}
function presenceFlush() {
  const { on, off } = PRES.queue; PRES.queue = { on: [], off: [] };
  if (SKIN.presence === false || view === 'game' || view === 'welcome' || document.hidden) return;
  const who = (list) => (list.length === 1 ? `<b>${esc(list[0])}</b>` : list.length === 2 ? `<b>${esc(list[0])}</b> and <b>${esc(list[1])}</b>` : `<b>${esc(list[0])}</b>, <b>${esc(list[1])}</b> and ${list.length - 2} other${list.length > 3 ? 's' : ''}`);
  if (!on.length && !off.length) return;
  const html = on.length ? `<span class="pd"></span><span>${who(on)} ${on.length === 1 ? 'is' : 'are'} online${off.length ? ` · ${who(off)} went offline` : ''}</span>`
    : `<span class="pd off"></span><span>${who(off)} went offline</span>`;
  const el = $('#presNote');
  el.innerHTML = html;
  el.classList.add('show');
  clearTimeout(PRES.hideT); PRES.hideT = setTimeout(hidePresence, 4500);
}
function hidePresence() { clearTimeout(PRES.hideT); $('#presNote').classList.remove('show'); }
// pages other than the lobby (and not a game): a light check every 30 seconds
function presenceTick() {
  if (!user || !user.token || document.hidden || view === 'lobby' || view === 'game' || view === 'welcome') return;
  api('presence').then((r) => { if (r.ok && Array.isArray(r.on)) presenceFeed(r.on); });
}
function startPresence() { if (!PRES.timer) PRES.timer = setInterval(presenceTick, 30000); }

// ---------- @mentions: highlight, the picker, and the notification when you're mentioned somewhere else ----------
const MENT_RE = /(^|[^A-Za-z0-9_-])@([A-Za-z0-9_-]{2,16})(?![A-Za-z0-9_-])/g;
// text is already escaped; names can't contain anything that escaping changes
const mentionify = (h) => h.replace(MENT_RE, (all, pre, n) => `${pre}<span class="ment${user && n.toLowerCase() === user.name.toLowerCase() ? ' me' : ''}">@${n}</span>`);
const knownNames = new Map();                                            // name -> last time seen online (0 = just known)
function knownName(n, online) { if (!n || !/^[A-Za-z0-9_-]{2,16}$/.test(n)) return; const prev = knownNames.get(n) || 0; knownNames.set(n, online ? Date.now() : prev); }
const mentSeen = new Set();
function mentionLooking(m) {
  if (document.hidden) return false;
  return (m.kind === 'lobby' && view === 'lobby') || (m.kind === 'game' && view === 'game' && gameCode === m.code) || (m.kind === 'tour' && view === 'tours' && tourId === m.tid);
}
function onMention(list) {
  const fresh = list.filter((m) => m && m.id && !mentSeen.has(m.id));
  if (!fresh.length) return;
  fresh.forEach((m) => mentSeen.add(m.id));
  api('mention_seen', { ids: fresh.map((m) => m.id) });
  const away = fresh.filter((m) => !mentionLooking(m));
  if (!away.length) { sfx('move'); return; }                            // you're looking at that chat: the highlight is enough
  const m = away[away.length - 1], more = away.length - 1;
  const where = m.kind === 'lobby' ? 'the lobby chat' : m.kind === 'tour' ? `${esc(m.title || 'a tournament')} chat` : m.title ? `the ${esc(m.title)} game chat` : 'a game chat';
  sfx('challenge');
  showToast('@', `<span class="ct-n">${esc(m.from)}</span> mentioned you in ${where}: <span class="ct-t">${mentionify(esc(m.text))}</span>${more ? ` <span class="muted">(+${more} more)</span>` : ''}`, 'Tap to open the chat', m.kind === 'game' ? m.code : '');
  const t = $('#chatToast').dataset;
  if (m.kind === 'lobby') { t.lobby = '1'; t.chat = '1'; }
  if (m.kind === 'tour') { t.tour = m.tid; t.chat = '1'; }
  clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 15000);
  if (document.hidden && window.Notification && Notification.permission === 'granted') {
    try { new Notification(`${m.from} mentioned you`, { body: m.text, tag: 'chess-mention-' + m.id }); } catch {}
  }
}
// the push is best-effort: ask for mentions when the page opens, and every 12 seconds while live updates are down
let mentTimer = null;
async function checkMentions() { if (!user || !user.token) return; const r = await api('mentions'); if (r.ok && r.mentions.length) onMention(r.mentions); }
function startMentions() { if (mentTimer) return; checkMentions(); mentTimer = setInterval(() => { if (!document.hidden && !rtLobbyLive) checkMentions(); }, 30000); }   // only without live updates (they push mentions)
// the picker: type @ in a chat box and pick a name (arrows + Enter/Tab, or click)
function attachMentions(input) {
  const box = document.createElement('div');
  box.className = 'mentbox hidden';
  input.parentElement.style.position = 'relative';
  input.parentElement.appendChild(box);
  let items = [], sel = 0;
  const word = () => { const m = /(^|\s)@([A-Za-z0-9_-]{0,16})$/.exec(input.value.slice(0, input.selectionStart || 0)); return m ? m[2] : null; };
  const hide = () => { box.classList.add('hidden'); items = []; };
  const paint = () => { box.innerHTML = '<div class="mh">Mention</div>' + items.map((n, i) => `<button type="button" class="${i === sel ? 'on' : ''}" data-n="${esc(n)}">@${esc(n)}</button>`).join(''); box.classList.remove('hidden'); };
  const update = () => {
    const w = word();
    if (w == null) return hide();
    const lw = w.toLowerCase(), now = Date.now();
    items = [...knownNames.keys()].filter((n) => n !== user.name && n.toLowerCase().startsWith(lw))
      .sort((a, b) => (now - knownNames.get(a) < 120e3 ? 0 : 1) - (now - knownNames.get(b) < 120e3 ? 0 : 1) || a.localeCompare(b)).slice(0, 6);   // online first
    if (!items.length) return hide();
    sel = Math.min(sel, items.length - 1); paint();
  };
  const pick = (n) => {
    const pos = input.selectionStart || 0, before = input.value.slice(0, pos).replace(/@([A-Za-z0-9_-]{0,16})$/, '@' + n + ' ');
    input.value = before + input.value.slice(pos);
    input.setSelectionRange(before.length, before.length);
    hide(); input.focus();
  };
  input.addEventListener('input', () => { sel = 0; update(); });
  input.addEventListener('keydown', (e) => {
    if (!items.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; paint(); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); pick(items[sel]); }
    else if (e.key === 'Escape') hide();
  });
  input.addEventListener('blur', () => setTimeout(hide, 150));
  box.addEventListener('mousedown', (e) => { const b = e.target.closest('[data-n]'); if (b) { e.preventDefault(); pick(b.dataset.n); } });
}
['#chatIn', '#gcIn', '#tcIn'].forEach((id) => attachMentions($(id)));

$('#chatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#chatIn'), text = input.value;
  if (!text.trim() || input.disabled) return;
  input.value = ''; $('#chatErr').textContent = '';
  const tmp = { id: 'tmp' + Date.now() + Math.random().toString(36).slice(2, 6), name: user.name, text: text.replace(/\s+/g, ' ').trim().slice(0, 200), ts: Date.now(), admin: curAdmin, pending: true };
  chatPending.push(tmp); drawChat();                                  // show my message immediately
  const r = await api('chat_send', { text });
  chatPending = chatPending.filter((p) => p !== tmp);
  if (r.ok && r.msg) { if (!curChat.some((m) => m.id === r.msg.id)) curChat = curChat.concat([r.msg]).slice(-50); }
  else {
    $('#chatErr').textContent = r.error || 'Message not sent.';
    if (r.status === 403) { curMuted = true; renderChat(curChat, curAdmin, true); }
    if (!input.value) input.value = text;                              // give the text back to retry
  }
  drawChat();
});

$('#claimForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await api('admin_claim', { key: $('#claimKey').value });
  $('#claimKey').value = '';
  if (!r.ok) return ($('#claimErr').textContent = r.error);
  wantAdmin = false; $('#claimErr').textContent = '';
  pollLobby();
});

// The admin page in tabs (?admin=players opens one); a number on a tab is how many things wait there for an answer
const AD_TABS = [...document.querySelectorAll('[data-adtab]')].map((b) => b.dataset.adtab);
let adTab = 'home';
function adOpen(t) {
  adTab = AD_TABS.includes(t) ? t : 'home'; setUrl(adTab === 'home' ? '/?admin' : '/?admin=' + adTab);
  for (const k of AD_TABS) { const b = $('#adt-' + k), on = k === adTab; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $('#ads-' + k).classList.toggle('hidden', !on); }
}
function adCounts() {
  const n = (q) => document.querySelectorAll(q).length;
  for (const [k, v] of [['home', n('#areqList [data-aact="approve"]')], ['fair', n('#finvList [data-inv]') + n('#adPrep [data-prclose]')]]) {
    const b = $('#adt-' + k), old = b.querySelector('.adn'); if (!v) { if (old) old.remove(); continue; }
    if (old) setText(old, String(v)); else b.insertAdjacentHTML('beforeend', `<span class="adn">${v}</span>`);
    b.querySelector('.adn').setAttribute('aria-label', `${v} waiting`);
  }
}
$('#adTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-adtab]'); if (b) { adOpen(b.dataset.adtab); scrollTo(0, 0); } });
$('#adTabs').addEventListener('keydown', (e) => {
  const i = AD_TABS.indexOf(adTab), n = AD_TABS.length, to = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
  if (to === undefined) return; e.preventDefault(); adOpen(AD_TABS[to]); $('#adt-' + adTab).focus();
});
function enterAdmin(tab) {
  stopGame(); stopLobby(); view = 'admin'; gameCode = null;
  adOpen(typeof tab === 'string' ? tab : 'home');
  show('admin');
  loadAdmin();
  clearInterval(adminTimer); adminTimer = setInterval(() => { if (!document.hidden) loadAdmin(); }, 60e3);   // about 17 requests each time, and they count towards the host's monthly data: once a minute, and not while the tab is hidden
}
// Admin: emergency pauses an opponent reported as used for an advantage
function paintAdPrep(list) {
  const dur = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s'; };
  setHTML($('#adPrep'), `<h2 class="ph">Emergency pause reports <span class="muted" style="font-size:.85rem;font-weight:600">${list.length}</span></h2>` + (list.length
    ? list.map((r) => `<div class="prow"><div><b>${esc(r.by)}</b> paused for ${dur(r.dur)}${r.own ? ' on their own move' : ''}, at move ${Math.floor(r.ply / 2) + 1}. Reported by <b>${esc(r.from)}</b> ${esc(new Date(r.at).toLocaleString())}.${r.note ? `<div class="muted">“${esc(r.note)}”</div>` : ''}</div>
      <div class="acts">${r.game && r.done ? `<button class="small" data-prgame="${esc(r.game)}">Open game</button>` : `<span class="muted" style="font-size:.8rem">${r.game ? 'Game still on' : ''}</span>`}<button class="small" data-prclose="${esc(r.id)}">Close</button></div></div>`).join('')
    : '<div class="muted">No reports.</div>'));
  adCounts();
}
$('#adPrep').addEventListener('click', async (e) => {
  const g = e.target.closest('[data-prgame]'), c = e.target.closest('[data-prclose]');
  if (g) return enterArchive(g.dataset.prgame, {});
  if (c) { const r = await api('admin_pause_report_close', { id: c.dataset.prclose }); if (r.ok) paintAdPrep(r.reports); }
});
function stopAdmin() { clearInterval(adminTimer); adminTimer = null; }
$('#navAdmin').onclick = enterAdmin;

// SERVER OWNER: their own server only (name, join code, muting players); tournaments are run from the tournament pages
function enterOwner() {
  stopGame(); stopLobby(); stopAdmin(); view = 'owner'; gameCode = null;
  setUrl('/?owner');
  show('owner');
  loadOwner();
}
async function loadOwner() {
  const r = await api('owner_server');
  if (view !== 'owner') return;
  if (!r.ok) { if (r.status === 403 || r.status === 401) enterLobby(); else if (!$('#owSrv').childElementCount || $('#owSrv [data-owretry]')) { setHTML($('#owSrv'), `<div class="muted">${esc(r.error || 'Could not load your server.')} <button class="small" data-owretry>Try again</button></div>`); $('#owSrv [data-owretry]').onclick = loadOwner; } return; }
  const s = r.server, link = s.code ? location.origin + '/?join=' + s.code : '';
  setHTML($('#owSrv'), `<h2 class="ph">${esc(s.name)}${r.helper ? '' : ` <button class="small" data-ow="rename" data-v="${esc(s.name)}">Rename</button>`}</h2>
    <div class="muted" style="font-size:.9rem;font-weight:600;margin-bottom:10px">${user.admin ? `This is the page ${s.owner ? `${esc(s.owner)}, the owner,` : 'an owner'} gets for this server. As an admin you can use it too.`  : r.helper ? 'You are a helper on this server. You can mute players, delete chat messages and end stuck games.' : 'You own this server. You also run every tournament on it (start them, add players, set or reverse results, delete them) and can delete chat messages. Site-wide bans, passwords and emails stay with the admins.'}</div>
    <div class="acts">${r.helper ? '' : s.code ? `<span>Join code <code class="srvcode">${esc(s.code)}</code></span> <button class="small" data-ow="link" data-v="${esc(link)}">Copy invite link</button> <button class="small" data-ow="code">New code</button> <button class="small" data-ow="off">Turn off code</button>`
      : `<span class="muted">${s.id === '1' ? 'This server is closed to new players.' : 'No join code: nobody new can join.'}</span>${s.id === '1' ? '' : ' <button class="small" data-ow="code">Turn on code</button>'}`}</div>`);
  document.querySelectorAll('#owner .owboss').forEach((e) => e.classList.toggle('hidden', !!r.helper));
  owPl = r.players; owHelper = !!r.helper; paintOwPlayers();
  if (!r.helper) loadOwFair();
  Promise.all([api('owner_week'), loadScript('/srvweek.js')]).then(([w]) => {
    if (view !== 'owner') return; if (!w.ok) { $('#owWeek').textContent = w.error || 'Could not load this week.'; return; }
    owWeek = w.players; paintOwPlayers(); const key = JSON.stringify([w, s.name, s.code]); if (owKey !== key || !$('#owWeek').querySelector('canvas')) { owKey = key; SrvWeek.paint($('#owWeek'), w, s.name, s.code, link); }
  }).catch(() => { $('#owWeek').textContent = 'Could not load this week. Open the page again.'; });
  setHTML($('#owLive'), r.live.length ? `<table><thead><tr><th>White</th><th>Black</th><th>Time</th><th class="r">Moves</th><th></th></tr></thead><tbody>${r.live.map((g) => `<tr><td><b>${esc(g.w)}</b></td><td><b>${esc(g.b)}</b></td><td>${tcLabel(g.tc)}</td><td class="r">${Math.ceil(g.moves / 2)}</td>
    <td><div class="acts"><button class="small" data-ow="watch" data-v="${esc(g.code)}">${g.mine ? 'Open' : 'Watch'}</button>${g.mine ? '' : `<button class="small danger" data-ow="abort" data-v="${esc(g.code)}">End game</button>`}</div></td></tr>`).join('')}</tbody></table>` : '<div class="muted">No games in progress.</div>');
  if (document.activeElement !== $('#owAnnIn')) $('#owAnnIn').value = r.announce;
  const row = (t, d, b) => `<div class="owset"><div><b>${t}</b><div class="muted">${d}</div></div>${b}</div>`;
  setHTML($('#owSet'), row(s.paused ? 'Competitions are paused' : 'Pause the competitions', s.paused ? (s.paused.own || user.admin ? 'Tournaments and the World Championship are on hold. No deadline runs out until you resume.' : 'An admin paused them, so only an admin can resume.') : 'For holidays or exams: tournament deadlines stop until you resume. Games can still be played.', s.paused ? (s.paused.own || user.admin ? '<button class="small primary" data-ow="resume">Resume</button>' : '') : '<button class="small" data-ow="pause">Pause</button>')
    + row('The Damage Report', s.dmgOff ? 'Off: no new cards on this server.' : 'On: it makes fun of the worst losses on this server.', `<button class="small${s.dmgOff ? ' primary' : ''}" data-ow="dmg" data-v="${s.dmgOff ? 0 : 1}">Turn ${s.dmgOff ? 'on' : 'off'}</button>`)
    + row('Who can write in the lobby chat', s.chatLock ? 'Only you and your helpers.' : 'Everyone on the server.', `<button class="small${s.chatLock ? ' primary' : ''}" data-ow="chatlock" data-v="${s.chatLock ? 0 : 1}">${s.chatLock ? 'Open it to everyone' : 'Lock the chat'}</button>`)
    + row('Who can start tournaments', s.tourLock ? 'Only you.' : 'Everyone on the server.', `<button class="small${s.tourLock ? ' primary' : ''}" data-ow="tourlock" data-v="${s.tourLock ? 0 : 1}">${s.tourLock ? 'Let everyone' : 'Only me'}</button>`)
    + (s.id === '1' ? '' : row('Hand over the server', 'Someone else here becomes the owner. You can\'t undo this yourself.', '<button class="small danger" data-ow="hand">Hand it over</button>'))
    + row('Lobby chat', 'Delete every message in it.', '<button class="small danger" data-ow="chat">Clear the chat</button>'));
  setHTML($('#owLog'), r.log.length ? r.log.map((x) => `<div class="owlog"><span class="muted">${esc(new Date(x.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}</span><span><b>${esc(x.by)}</b> ${esc(x.text)}</span></div>`).join('') : '<div class="muted">Nothing yet.</div>');
}
// fair play for the owner: who stands out first, the rest counted
let owFair = null, owFairOpen = null;
async function loadOwFair() { const r = await api('owner_fair'); if (view !== 'owner') return; if (!r.ok) { $('#owFair').textContent = r.error || 'Could not load fair play.'; return; } owFair = r.players; paintOwFair(); }
function paintOwFair() {
  const odd = owFair.filter((p) => p.level >= 2 || p.reports || (owFairOpen && p.name === owFairOpen.name)), rest = owFair.filter((p) => !odd.includes(p)), when = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const detail = (d) => `<tr><td colspan="3"><div class="owfair">${d.recent.length ? d.recent.map((g) => `<div>${esc(when(g.at))}: ${g.result} against ${esc(g.opp)}${g.match == null ? ' <span class="muted">not checked yet</span>' : `, <b>${g.match}%</b> engine moves`}</div>`).join('') : '<div class="muted">No long games to check yet.</div>'}
    <div class="acts"><button class="small" data-ow="fairask" data-v="${esc(d.name)}">Ask the admins to look</button></div></div></td></tr>`;
  setHTML($('#owFair'), (odd.length ? `<table><thead><tr><th>Player</th><th>Looks</th><th></th></tr></thead><tbody>${odd.map((p) => { const on = owFairOpen && owFairOpen.name === p.name; return `<tr><td><b>${esc(p.name)}</b>${p.out ? '<span class="badge red">suspended</span>' : ''}</td><td>${fairLvBadge(p) || '<span class="badge">Normal</span> '}<span class="muted">${p.games} game${p.games === 1 ? '' : 's'} checked${p.reports ? `, ${p.reports} possible helper program report${p.reports === 1 ? '' : 's'}` : ''}</span></td><td><button class="small" data-ow="fair" data-v="${esc(p.name)}">${on ? 'Hide' : 'See games'}</button></td></tr>${on ? detail(owFairOpen) : ''}`; }).join('')}</tbody></table>` : '')
    + (rest.length ? `<div class="acts" style="margin-top:10px"><span class="muted">${odd.length ? `${rest.length} more: nothing unusual.` : 'Nothing unusual.'}</span> <select class="small" data-owfair aria-label="Look at a player"><option value="">Look at a player…</option>${rest.map((p) => `<option>${esc(p.name)}</option>`).join('')}</select></div>` : odd.length ? '' : '<div class="muted">Nobody else here yet.</div>'));
}
async function openOwFair(n) { if (owFairOpen && owFairOpen.name === n) { owFairOpen = null; return paintOwFair(); } const r = await api('owner_fair', { name: n }); if (!r.ok) return alert(r.error); owFairOpen = r; paintOwFair(); }
let owPl = [], owWeek = {}, owHelper = false, owKey = '';
const owActive = (n) => { const w = owWeek[n]; if (!w) return ''; const d = Math.floor((Date.now() - w.last) / 864e5); return `<span class="muted owact">${!w.last ? 'No games yet' : w.n ? `${w.n} game${w.n === 1 ? '' : 's'} this week` : `Last played ${d} days ago`}</span>`; };
function paintOwPlayers() {
  const q = $('#owFind').value.trim().toLowerCase(), l = owPl.filter((p) => p.name.toLowerCase().includes(q));
  setHTML($('#owPlayers'), l.length ? `<table><thead><tr><th>Player</th><th></th></tr></thead><tbody>${l.map((p) => `<tr><td><b>${esc(p.name)}</b>${p.admin ? '<span class="badge gold">admin</span>' : ''}${p.boss ? '<span class="badge gold">owner</span>' : ''}${p.helper ? '<span class="badge">helper</span>' : ''}${p.muted ? '<span class="badge red">muted</span>' : ''}${p.out ? `<span class="badge red">suspended ${p.out > 8e15 ? 'until lifted' : 'until ' + esc(new Date(p.out).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}</span>` : ''}${owActive(p.name)}</td>
    <td>${p.admin || (owHelper && (p.boss || p.helper)) ? '' : `<div class="acts"><button class="small" data-owmute="${esc(p.name)}" data-v="${p.muted ? 0 : 1}">${p.muted ? 'Unmute' : 'Mute'}</button>${owHelper ? '' : `${p.boss ? '' : `<button class="small" data-ow="helper" data-v="${esc(p.name)}" data-on="${p.helper ? 0 : 1}">${p.helper ? 'Remove helper' : 'Make helper'}</button>`}${p.out ? `<button class="small primary" data-ow="back" data-v="${esc(p.name)}">Lift suspension</button>`
      : `<select class="small" data-owout="${esc(p.name)}" aria-label="Suspend ${esc(p.name)}"><option value="">Suspend…</option><option value="1">1 hour</option><option value="24">1 day</option><option value="168">7 days</option><option value="720">30 days</option><option value="-1">Until I lift it</option></select>`}${p.pic ? `<button class="small" data-ow="pic" data-v="${esc(p.name)}">Remove picture</button>` : ''}`}</div>`}</td></tr>`).join('')}</tbody></table>` : `<div class="muted">${q ? 'Nobody matches.' : 'Nobody else here yet.'}</div>`);
}
$('#owFind').addEventListener('input', paintOwPlayers);
$('#owAnn').addEventListener('submit', async (e) => { e.preventDefault(); const r = await api('owner_announce', { text: $('#owAnnIn').value }); if (!r.ok) return alert(r.error); $('#owAnnIn').blur(); loadOwner(); });
$('#owner').addEventListener('change', async (e) => {
  if (e.target.matches('[data-owfair]')) return e.target.value && openOwFair(e.target.value);
  const x = e.target.closest('[data-owout]'); if (!x || !x.value) return;
  if (!confirm(`Suspend ${x.dataset.owout} on this server ${x.value === '-1' ? 'until you lift it' : 'for ' + x.selectedOptions[0].textContent}?`)) { x.value = ''; return; }
  const r = await api('owner_suspend', { name: x.dataset.owout, hours: +x.value }); if (!r.ok) alert(r.error); loadOwner();
});
$('#owner').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-ow], button[data-owmute]');
  if (!b) return;
  if (b.dataset.owmute) { const r = await api('owner_mute', { name: b.dataset.owmute, muted: b.dataset.v === '1' }); if (!r.ok) alert(r.error); return loadOwner(); }
  const act = b.dataset.ow, v = b.dataset.v;
  if (act === 'link') { try { await navigator.clipboard.writeText(v); b.textContent = 'Copied!'; setTimeout(() => (b.textContent = 'Copy invite link'), 1500); } catch { prompt('Invite link (anyone with it can join this server):', v); } return; }
  if (act === 'watch') { const r = await api('join', { code: v }); if (r.ok) enterGame(r.code, r.snap); else alert(r.error); return; }
  if (act === 'fair') return openOwFair(v);
  let body = null, route = 'owner_server_edit';
  if (act === 'fairask') { const n = prompt(`What looked wrong about ${v}? Only the admins see this.`); if (!n) return; route = 'owner_fair_ask'; body = { name: v, note: n }; }
  if (act === 'rename') { const n = prompt('New name:', v); if (!n) return; body = { name: n }; }
  if (act === 'code') { if (b.textContent === 'New code' && !confirm('Make a new code? The old one stops working.')) return; body = { code: 'new' }; }
  if (act === 'off') { if (!confirm('Turn off the code? Nobody new can join until you make a new one.')) return; body = { code: 'off' }; }
  if (act === 'pause') { if (!confirm('Pause the competitions? Tournament deadlines, forfeits and the World Championship stop until you resume.')) return; body = { pause: true }; }
  if (act === 'resume') body = { pause: false };
  if (act === 'chatlock') body = { chatLock: v === '1' };
  if (act === 'tourlock') body = { tourLock: v === '1' };
  if (act === 'helper') body = { helper: v, on: b.dataset.on === '1' };
  if (act === 'hand') {
    const n = (prompt('Who gets the server? Type their name.') || '').trim(); if (!n || !confirm(`Hand the server to ${n}? You stop being the owner at once.`)) return;
    const r = await api(route, { owner: n }); if (!r.ok) return alert(r.error); return user.admin ? loadOwner() : enterLobby();
  }
  if (act === 'dmg') { route = 'owner_damage'; body = { off: v === '1' }; }
  if (act === 'chat') { if (!confirm('Delete every message in the lobby chat?')) return; route = 'owner_clear_chat'; body = {}; }
  if (act === 'back') { route = 'owner_suspend'; body = { name: v, hours: 0 }; }
  if (act === 'pic') { if (!confirm(`Remove ${v}'s profile picture?`)) return; route = 'owner_avatar_clear'; body = { name: v }; }
  if (act === 'abort') { if (!confirm('End this game? It gets no result and no rating change.')) return; route = 'owner_abort'; body = { code: v }; }
  if (!body) return;
  const r = await api(route, body); if (!r.ok) alert(r.error); loadOwner();
});
$('#navOwner').onclick = enterOwner;

// Admin: how far the analysis has got (finished games, Reels, live games), refreshed with the rest of the panel
function paintAdAnalysis(a) {
  const ago = (t) => { if (!t) return 'never'; const m = Math.round((a.now - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  const bar = (done, total) => { const pct = total ? Math.round((100 * done) / total) : 100; return `<div class="stprogbar"><i style="width:${pct}%"></i></div><b>${pct}%</b>`; };
  const s = a.stats, b = a.reels.backfill, K = { brilliant: ['brilliant move', 'brilliant moves'], mate: ['forced mate', 'forced mates'], comeback: ['comeback', 'comebacks'], tactic: ['tactic', 'tactics'], upset: ['upset', 'upsets'], streak: ['streak breaker', 'streak breakers'], scramble: ['time scramble', 'time scrambles'] };
  const row = (title, done, total, lines, noBar) => `<div class="adana"><div class="adanh"><b>${title}</b><span class="muted">${noBar ? '' : `${done} of ${total}`}</span></div>${noBar ? '' : `<div class="adanb">${bar(done, total)}</div>`}${lines.filter(Boolean).map((x) => `<div class="muted adanl">${x}</div>`).join('')}</div>`;
  setHTML($('#adAna'), `<h2 class="ph">Game analysis <span class="muted" style="font-size:.85rem;font-weight:600">${a.browsers} browser${a.browsers === 1 ? '' : 's'} working now${a.server ? ' · the server also counts move stats' : ''}</span></h2>
    ${row('Finished games (Stockfish evaluations)', Math.max(0, s.total - s.pending), s.total, [
      s.pending ? `${s.pending} waiting${s.working ? `, ${s.working} being analysed now` : ''}.` : 'Every finished game has been analysed.',
      s.current ? `Current game: position ${esc(String(s.current.done))} of ${esc(String(s.current.total))}.` : '',
      s.last && s.last.at ? `Last finished ${ago(s.last.at)}.` : '',
      s.error && s.error.at && a.now - s.error.at < 86400e3 ? `<span style="color:var(--bad)">Last error ${ago(s.error.at)}: ${esc(s.error.msg || '')}</span>` : '',
    ])}
    ${b ? row('Reels: older games', b.done, b.total, [b.left ? `${b.left} still to analyse${b.working ? `, ${b.working} in progress now` : ''}. Started ${ago(b.at)}.` : 'All older games analysed.']) : row('Reels: older games', 0, 0, ['Not started yet: it starts the first time someone opens Reels.'], true)}
    <div class="adana"><div class="adanh"><b>Reels: highlights</b><span class="muted">${a.reels.published} published</span></div>
      <div class="muted adanl">${a.reels.checking ? `${a.reels.checking} waiting for a second browser to confirm. ` : ''}${Object.entries(a.reels.kinds).map(([k, n]) => `${n} ${K[k] ? K[k][n === 1 ? 0 : 1] : k}`).join(' · ') || 'None yet.'}</div></div>
    <div class="adana"><div class="adanh"><b>Helper computer (Windows)</b><a class="dlbtn" href="/helpers/chess-helpers.bat" download="chess-helpers.bat">Download Windows helper</a></div>
      <div class="muted adanl">Keeps headless browsers on the site doing this analysis. Install <a href="https://nodejs.org" target="_blank" rel="noopener">Node.js</a> (LTS) on the laptop, then double-click the file. It asks once for 2 or more helper accounts (saved only on that laptop). If Windows says it protected your PC: More info → Run anyway.</div></div>
    <div class="adana"><div class="adanh"><b>Live games</b><span class="muted">${a.live.observed} of ${a.live.games} being analysed</span></div>
      <div class="muted adanl">${a.live.games ? `${a.live.scored} with a fresh score${a.live.motm ? `. Match of the moment: ${esc(a.live.motm)}` : ''}.` : 'No public games right now.'}</div></div>`);
}
// ----- the site poll (main page): vote once, then see how everyone answered; tap another answer to change it -----
let sitePoll = null;
// ----- server stats card: a split-flap board of totals over every game on this server, refreshed every 10 s -----
// Each digit is a tile; when a number changes, its tiles flip through the digits in between, like a station board.
const FLAP = { rows: null, timer: 0, steps: new WeakMap() };
const flapCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function flapSet(el, text) {
  const w = Math.max(text.length, el.children.length);                     // never shrinks, so the board doesn't jump
  text = text.padStart(w, ' ');
  while (el.children.length < w) el.prepend(Object.assign(document.createElement('i'), { textContent: ' ' }));
  [...el.children].forEach((t, i) => {
    const to = text[i], sep = !/[0-9 ]/.test(to);
    t.className = sep ? 'sep' : '';
    if (t.textContent === to) return;
    clearTimeout(FLAP.steps.get(t));
    if (sep || flapCalm() || !/[0-9 ]/.test(t.textContent)) { t.textContent = to; return; }
    const digits = ' 0123456789', path = [];                               // flip through each character in between
    for (let k = digits.indexOf(t.textContent); digits[k] !== to && path.length < 11; ) { k = (k + 1) % digits.length; path.push(digits[k]); }
    const step = (n) => {
      t.textContent = path[n]; t.classList.remove('flip'); void t.offsetWidth; t.classList.add('flip');
      if (n + 1 < path.length) FLAP.steps.set(t, setTimeout(() => step(n + 1), 70));
    };
    FLAP.steps.set(t, setTimeout(() => step(0), (w - i) * 35));            // right to left, a little apart
  });
}
async function loadSiteStats() {
  if (offFeat('stats')) return applyOff();
  clearTimeout(FLAP.timer);
  FLAP.timer = setTimeout(() => { if (view === 'lobby') loadSiteStats(); }, (document.hidden ? 120e3 : 60e3) * SLOW);   // site-wide totals: once a minute is plenty
  const r = await api('site_stats');
  if (!r.ok || !r.totals) { if (!r.ok && !FLAP.rows) $('#ssBody').innerHTML = '<div class="muted">Couldn\'t load the stats.</div>'; return; }
  const t = r.totals, now = r.now || { games: 0, moves: 0 }, e = r.elo || {}, n = (x) => Number(x || 0).toLocaleString(), cat = (c) => (e.cats && e.cats[c] != null ? String(e.cats[c]) : '–');
  const big = [['Games played', n(t.games)], ['Moves played', n(t.moves + now.moves)], ['Checkmates', n(t.checkmates)], ['Draws', n(t.draws)]];
  const small = [['Playing now', n(now.games)], ['Games today', n(t.today)], ['Resignations', n(t.resignations)], ['Wins on time', n(t.timeouts)],
    ['Stalemates', n(t.stalemates)], ['Players', n(t.players)], ['Average game', (t.games ? Math.round(t.moves / t.games / 2) : 0) + ' mv'],
    ['Longest game', Math.ceil(t.longest / 2) + ' mv'], ['Checkmate rate', (t.games ? Math.round(100 * t.checkmates / t.games) : 0) + '%'],
    ['Bullet avg.', cat('bullet')], ['Blitz avg.', cat('blitz')], ['Rapid avg.', cat('rapid')], ['Classical avg.', cat('classical')]];
  if (!FLAP.rows) {
    $('#ssBody').innerHTML = `<div class="sselo"><div><div class="sslab">Server Elo</div><div class="sslvl" id="ssLvl"></div></div><span class="flap" data-fl="elo"></span></div>
      <div class="ssbig">${big.map(([k], i) => `<div><span class="flap" data-fl="b${i}"></span><span class="sslab">${esc(k)}</span></div>`).join('')}</div>
      <div class="sssmall">${small.map(([k], i) => `<div><span>${esc(k)}</span><span class="flap" data-fl="s${i}"></span></div>`).join('')}</div>`;
    FLAP.rows = true;
  }
  const put = (id, v) => { const el = $(`#ssBody [data-fl="${id}"]`); if (el) flapSet(el, v); };
  put('elo', e.elo != null ? String(e.elo) : '–');
  big.forEach(([, v], i) => put('b' + i, v)); small.forEach(([, v], i) => put('s' + i, v));
  $('#ssLvl').textContent = e.level ? `${e.level} · ${n(e.rated)} rated player${e.rated === 1 ? '' : 's'}` : 'No rated games yet';
  $('#ssAt').innerHTML = '<span class="ssdot"></span>live';
}
async function loadSitePoll() { if (offFeat('poll')) return applyOff(); const r = await api('poll_get'); if (r.ok) { sitePoll = r.poll; paintSitePoll(); } }
function paintSitePoll() {
  const el = $('#sitePoll'), p = sitePoll; if (!el) return;
  if (!p) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const total = p.counts ? p.counts.reduce((a, b) => a + b, 0) : 0;
  const body = p.mine == null
    ? `<div class="spo">${p.opts.map((o, i) => `<button data-spv="${i}">${esc(o)}</button>`).join('')}</div>`
    : `<div class="spr">${p.opts.map((o, i) => { const n = p.counts[i], pct = total ? Math.round((100 * n) / total) : 0; return `<div class="spbar${p.mine === i ? ' me' : ''}" data-spv="${i}" title="Change my answer"><i style="width:${pct}%"></i><span>${esc(o)}</span><span>${pct}% · ${n}</span></div>`; }).join('')}</div><div class="spnote">Thanks for answering. ${total} vote${total === 1 ? '' : 's'} so far. Tap another answer to change yours.</div>`;
  const idea = !p.idea ? '' : p.myIdea && !SPI.edit
    ? `<div class="spidea"><div class="spil">Your idea</div><div class="spmine">${esc(p.myIdea)}</div><div class="spiact"><span class="spnote">Sent. Thanks!</span><button class="small" data-spi="edit">Edit</button></div></div>`
    : `<form class="spidea" data-spi="form"><label class="spil" for="spIdea">${esc(p.idea)}</label><textarea id="spIdea" maxlength="500" rows="2" placeholder="How would you stop players pausing and never coming back?">${esc(SPI.draft != null ? SPI.draft : p.myIdea || '')}</textarea>
        <div class="spiact"><span class="spnote spierr" role="status">${esc(SPI.err || '')}</span>${p.myIdea ? '<button type="button" class="small" data-spi="cancel">Cancel</button>' : ''}<button class="small primary" type="submit">Send idea</button></div></form>`;
  if (document.activeElement && document.activeElement.id === 'spIdea' && el.querySelector('#spIdea')) return;   // never repaint under someone typing
  const all = p.ideas || [], shown = SPI.all ? all : all.slice(0, 6);
  const ideas = !all.length ? '' : `<div class="spideas"><div class="spil">Players' ideas <span class="spnote">Back any you like</span></div>
    ${shown.map((x) => `<div class="spirow${x.own ? ' own' : ''}"><div class="spit"><span>${esc(x.t)}</span><span class="spby">${x.own ? 'Your idea' : esc(x.name)}</span></div>
      <button class="small spup${x.mine ? ' on' : ''}" ${x.own ? 'disabled title="Your own idea"' : `data-spup="${esc(x.k)}" aria-pressed="${x.mine}" title="${x.mine ? 'Stop backing this idea' : 'Back this idea'}"`}><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 5 4 15h16z"/></svg>${x.n}</button></div>`).join('')}
    ${all.length > 6 ? `<button class="small spmore" data-spall="1">${SPI.all ? 'Show fewer' : `Show all ${all.length} ideas`}</button>` : ''}</div>`;
  setHTML(el, `<div class="spq">📊 ${esc(p.q)}</div><div class="sps">${esc(p.sub)}</div>${body}${idea}${ideas}`);
}
const SPI = { edit: false, draft: null, err: '', all: false };
$('#sitePoll').addEventListener('input', (e) => { if (e.target.id === 'spIdea') SPI.draft = e.target.value; });
$('#sitePoll').addEventListener('submit', async (e) => {
  e.preventDefault(); if (!sitePoll) return;
  const t = $('#spIdea').value.trim(), btn = e.target.querySelector('[type="submit"]'); btn.disabled = true;
  const r = await api('poll_idea', { id: sitePoll.id, t });
  btn.disabled = false;
  if (!r.ok) { SPI.err = r.error || 'Could not send it.'; $('#spIdea').blur(); return paintSitePoll(); }
  sitePoll.myIdea = r.myIdea; Object.assign(SPI, { edit: false, draft: null, err: '' }); $('#spIdea').blur(); paintSitePoll(); loadSitePoll();   // the ideas list, with mine in it
});
$('#sitePoll').addEventListener('click', async (e) => {
  if (e.target.closest('[data-spall]')) { SPI.all = !SPI.all; return paintSitePoll(); }
  const up = e.target.closest('button[data-spup]');
  if (up) {
    const x = (sitePoll.ideas || []).find((i) => i.k === up.dataset.spup); if (!x) return;
    x.mine = !x.mine; x.n += x.mine ? 1 : -1; paintSitePoll();                                    // straight away; put back if it fails
    const r = await api('poll_idea_vote', { id: sitePoll.id, k: x.k });
    if (!r.ok) { x.mine = !x.mine; x.n += x.mine ? 1 : -1; paintSitePoll(); }
    return;
  }
  const sp = e.target.closest('button[data-spi]');
  if (sp) { SPI.edit = sp.dataset.spi === 'edit'; SPI.draft = null; SPI.err = ''; paintSitePoll(); if (SPI.edit) { const ta = $('#spIdea'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } } return; }
  const b = e.target.closest('[data-spv]'); if (!b || !sitePoll || +b.dataset.spv === sitePoll.mine) return;
  const r = await api('poll_vote', { id: sitePoll.id, opt: +b.dataset.spv });
  if (r.ok) { sitePoll.mine = r.mine; sitePoll.counts = r.counts; paintSitePoll(); }
});
// competitive cycles (lib/cycles.js): pause / resume for admins, with who did it and when
function paintAdCycles(c) {
  const st = c.paused ? `<b style="color:#f0b50f">Paused</b> by ${esc(c.paused.by)} · ${new Date(c.paused.at).toLocaleString()}` : '<b style="color:#81b64c">Running</b>';
  const cur = c.cur ? `Cycle ${c.cur.n}: ${c.cur.played} of ${c.cur.fx} games played · ${cycLeft(c.cur.left)} left${c.paused ? ' (frozen)' : ''}` : `No cycle running · ${c.entrants} player${c.entrants === 1 ? '' : 's'} entered`;
  const tcn = (t) => `${t.base / 60}+${t.inc}`, when = (t) => new Date(t).toLocaleString();
  const act = (x) => (x.act === 'inactive' ? `Marked ${esc(x.name)} inactive` : x.act === 'active' ? `Marked ${esc(x.name)} active` : x.act === 'pause' ? 'Paused' : x.act === 'resume' ? `Resumed (after ${cycLeft(x.ms || 0)})` : `Settings: ${tcn(x.tc)}, penalties ${x.penalty ? 'on' : 'off'}`);
  const log = c.log.length ? `<table class="adcyclog"><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>${c.log.map((x) => `<tr><td>${when(x.at)}</td><td>${esc(x.by)}</td><td>${act(x)}</td></tr>`).join('')}</tbody></table>` : '<div class="muted">Never paused.</div>';
  const reps = c.reports.length ? `<h3 class="adcyh">Reported problems</h3>${c.reports.map((r) => `<div class="adcyrow"><span><b>${esc(r.a)}</b> vs <b>${esc(r.b)}</b> · ${esc(r.by)}: “${esc(r.why)}” · ${when(r.at)}</span><span>${r.open && r.room && !r.res ? `<button class="small primary" data-adcyv="${esc(r.fx)}">Void &amp; reopen</button>` : ''} <button class="small" data-adcyd="${esc(r.fx)}">Dismiss</button></span></div>`).join('')}` : '';
  const adj = c.adj.length ? `<h3 class="adcyh">No-show rating deductions</h3>${c.adj.map((x) => `<div class="adcyrow"><span><b>${esc(x.name)}</b> ${x.applied ? (x.delta || 0) : `−${x.pts} (pending)`} · cycle ${x.n} · ${when(x.at)}${x.reversed ? ` · reversed by ${esc(x.reversed.by)}` : ''}</span>${x.applied && !x.reversed ? `<button class="small" data-adcyu="${esc(x.id)}">Reverse</button>` : ''}</div>`).join('')}` : '';
  const rel = c.rel.length ? `<h3 class="adcyh">Strikes and sit-outs</h3><div class="muted" style="font-weight:600">${[...c.rel.map((r) => `${esc(r.name)}: ${r.played}/${r.owed} played${r.strikes ? `, ${r.strikes} strike` : ''}${r.sitUntil ? `, sits out to cycle ${r.sitUntil}` : ''}`)].join(' · ')}</div>` : '';
  const WHY = { admin: (x) => `by ${esc(x.by || 'an admin')}`, ns: () => 'missed every game of a cycle', idle: () => 'no rated game for 14 days' };
  const ina = `<h3 class="adcyh">Inactive accounts</h3><div class="muted" style="font-weight:600;margin-bottom:8px">Inactive accounts are left out of the draws but can play normal games. Marking an account inactive also gives its unplayed games in the running cycle to the opponents. Your mark stays until an admin marks the account active again; automatic marks lift after 3 rated games.</div>
    <div class="adcyrow"><span><input id="adCyInName" placeholder="Username" autocomplete="off" aria-label="Username to mark inactive"></span><button class="small" id="adCyIn">Mark inactive</button></div>
    ${c.inactive.length ? c.inactive.map((x) => `<div class="adcyrow"><span><b>${esc(x.name)}</b> · ${(WHY[x.why] || WHY.idle)(x)} · since ${when(x.at)}</span><button class="small" data-adcyact="${esc(x.name)}">Mark active</button></div>`).join('') : '<div class="muted">No inactive accounts.</div>'}`;
  setHTML($('#adCyc'), `<h2 class="ph">Competitive cycles <button class="small ${c.paused ? 'primary' : ''}" id="adCycBtn">${c.paused ? 'Resume' : 'Pause'}</button></h2>
    <div style="font-weight:600">${st}</div><div class="muted" style="font-weight:600;margin:4px 0 10px">${cur}. While paused no cycle opens, no new game can be started and deadlines are frozen; games already being played finish normally.</div>
    <div class="adcyrow"><span>From the next cycle: time control <select id="adCyTc">${c.tcs.map((t) => `<option value="${t.base},${t.inc}" ${t.base === c.set.tc.base && t.inc === c.set.tc.inc ? 'selected' : ''}>${tcn(t)}</option>`).join('')}</select>
      <label><input type="checkbox" id="adCyPen" ${c.set.penalty ? 'checked' : ''}> No-shows cost rating after a warning (−5, −10, −15… each time, up to −50; a clean cycle resets)</label></span><button class="small" id="adCySave">Save</button></div>
    ${reps}${adj}${rel}${ina}<h3 class="adcyh">Log</h3>${log}`);
  const go = async (route, body) => { const r = await api(route, body); if (r.ok) paintAdCycles(r); else alert(r.error); };
  $('#adCycBtn').onclick = () => go(c.paused ? 'admin_cycle_resume' : 'admin_cycle_pause');
  $('#adCyIn').onclick = () => { const n = $('#adCyInName').value.trim(); if (n && confirm(`Mark ${n} inactive? Their unplayed games in the running cycle go to their opponents.`)) go('admin_cycle_inactive', { name: n, on: true }); };
  $('#adCySave').onclick = () => { const [base, inc] = $('#adCyTc').value.split(',').map(Number); go('admin_cycle_settings', { tc: { base, inc }, penalty: $('#adCyPen').checked }); };
  $('#adCyc').onclick = (e) => {
    const b = e.target.closest('[data-adcyv],[data-adcyd],[data-adcyu],[data-adcyact]'); if (!b) return;
    if (b.dataset.adcyact) return go('admin_cycle_inactive', { name: b.dataset.adcyact, on: false });
    if (b.dataset.adcyv) { if (confirm('Void this game (no rating change) so it can be played again?')) go('admin_cycle_void', { fx: b.dataset.adcyv }); }
    else if (b.dataset.adcyd) go('admin_cycle_void', { fx: b.dataset.adcyd, dismiss: true });
    else if (confirm('Give these rating points back?')) go('admin_cycle_unpen', { id: b.dataset.adcyu });
  };
}
// a panel being filled in is left alone by the refresh: a box with the cursor in it, or one changed and not saved yet
const adBusy = (sel) => { const el = $(sel); return !!el && (el.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)
  || [...el.querySelectorAll('input, select, textarea')].some((x) => x.type === 'checkbox' ? x.checked !== x.defaultChecked : x.tagName === 'SELECT' ? [...x.options].some((o) => o.selected !== o.defaultSelected) : x.value !== x.defaultValue)); };
// copies of the database (lib/backup.js)
async function loadBackups(ask) {
  const r = await api('admin_backup', ask || {}), box = $('#bakBox'); if (view !== 'admin') return;
  if (!r.ok) { setHTML(box, `<div class="muted">${esc(r.error || 'Could not load.')}</div>`); return; }
  if (r.off) { setHTML(box, `<div class="muted">${r.off === 'host' ? 'Copies are only made where the site runs all the time (Render). This host stops it after every answer.' : 'There is no database here, so there is nothing to copy.'}</div>`); return; }
  const mb = (n) => (n < 1e5 ? Math.max(1, Math.round(n / 1e3)) + ' KB' : (n / 1e6).toFixed(1) + ' MB'), day = (d) => new Date(d + 'T12:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  if (r.busy != null) { setHTML(box, `<b>Making a copy…</b> <span class="muted">${r.busy.toLocaleString()} records so far</span>`); clearTimeout(loadBackups.t); loadBackups.t = setTimeout(() => { if (view === 'admin') loadBackups(); }, 1500); return; }
  const old = r.last && Date.now() - r.last.at > (r.weekly ? 9 : 3) * 86400e3;
  setHTML(box, `<b>${r.err || old ? '⚠️ ' : ''}${r.last ? `Last copy: ${new Date(r.last.at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : 'No copy yet'}</b>${r.last ? ` <span class="muted">${r.last.rows.toLocaleString()} records, ${mb(r.last.size)}</span>` : ''}
    ${r.err ? `<div style="margin-top:6px">The last try failed: ${esc(r.err)}. It tries again by itself.</div>` : ''}${r.shrunk ? '<div style="margin-top:6px">⚠️ This copy is much smaller than the one before. If you did not delete a lot, download an older one now. No old copies were removed.</div>' : ''}
    <div class="muted" style="font-size:.85rem;font-weight:600;margin:6px 0 8px">Everything on the site (accounts, games, ratings, chat) is copied by itself ${r.weekly ? 'once a week' : 'once a day'} while the site is awake. The last 7 days are kept, then one a week for 4 weeks. Copies sit with your database at Supabase, so download one now and then too. A copy has everyone's email address and sign-in data in it: never share it.</div>
    <button type="button" class="small" id="bakNow">Make a copy now</button>
    <div style="display:grid;gap:6px;margin-top:8px">${r.list.map((f) => `<div style="display:grid;grid-template-columns:230px auto;justify-content:start;align-items:center;gap:8px"><span>${day(f.day)}${`, ${f.id.slice(11, 13)}:${f.id.slice(13, 15)} UTC`}${/\.1\.gz$/.test(f.name) ? '' : `, part ${f.name.split('.')[1]}`} <span class="muted">${mb(f.size)}</span></span><button type="button" class="small" data-bak="${esc(f.name)}" aria-label="Download the copy of ${esc(f.name.slice(0, 10))}">Download</button></div>`).join('')}</div><div id="bakMsg" class="muted" role="status"></div>`);
  $('#bakNow').onclick = () => { $('#bakNow').disabled = true; loadBackups({ now: 1 }); };
  box.querySelectorAll('[data-bak]').forEach((b) => { b.onclick = async () => { b.disabled = true; const l = await api('admin_backup', { link: b.dataset.bak }); b.disabled = false; if (l.ok && l.url) location.href = l.url; else $('#bakMsg').textContent = l.error || 'Could not get that copy.'; }; });
}
async function loadAdmin() {
  loadDmgTargets(); loadFpPhrases(); loadFpExempt(); loadFairInv(); loadAccess();
  if (view !== 'admin') return;
  (self.Visits ? Promise.resolve() : loadScript('/visits.js')).then(() => Visits.load()).catch(() => {});
  const [r, sv] = await Promise.all([api('admin_overview'), api('admin_servers')]);
  api('admin_features').then(paintFeats);
  if (!CLIP.rows.length) { loadClipPicks(); loadReelPz(); }
  if (!loadBackups.at || Date.now() - loadBackups.at > 60e3) { loadBackups.at = Date.now(); loadBackups(); }
  if (!self.Auto) loadScript('/autopost.js').then(() => Auto.panel()).catch(() => {});
  if (!self.Slides) loadScript('/slides.js').then(() => Slides.panel()).catch(() => {});
  if (!self.Promo) loadScript('/promo.js').then(() => Promo.panel()).catch(() => {}); else if (!$('#pmForm')) Promo.panel();   // it could not load last time
  if (!self.Crowd) loadScript('/crowd.js').then(() => Crowd.load()).catch(() => {});
  paintAdBoost();                                                     // the Count faster button has its own panel: it never waits on the analysis panel
  api('admin_analysis').then((a) => {
    if (a.ok) { MC.pend = a.stats.pending; MC.helpers = a.boost || []; paintAdBoost(); paintAdBoostAcc(); if (view === 'admin') paintAdAnalysis(a); }
    else api('stats_board').then((b) => { if (b.ok) { MC.pend = b.pending; paintAdBoost(); } }).catch(() => {});
  }).catch(() => {});
  api('admin_farm').then((f) => { if (!f.ok || view !== 'admin') return;
    setHTML($('#adFarm'), f.log.length ? f.log.map((x) => `<div class="row" style="justify-content:space-between;padding:4px 0"><span><b>${esc(x.name)}</b> · reported by ${x.votes.map(esc).join(', ')} · ${new Date(x.at).toLocaleDateString()}${x.undone ? ` · <span class="muted">undone by ${esc(x.undone.by)}</span>` : ''}</span>${x.undone ? '' : `<button class="small" data-farmundo="${esc(x.name)}">Undo</button>`}</div>`).join('') : '<div class="muted">None yet.</div>'); });
  api('admin_cycles').then((c) => { if (c.ok && view === 'admin' && !c.off && !adBusy('#adCyc')) { $('#adCyc').classList.remove('hidden'); paintAdCycles(c); } });
  api('admin_pause_reports').then((x) => { if (x.ok && view === 'admin') paintAdPrep(x.reports); });
  api('poll_get').then((r) => {
    if (!r.ok || view !== 'admin') return; const p = r.poll;
    $('#adPoll').onclick = async (e) => { const b = e.target.closest('[data-adpi]'); if (!b || !confirm('Remove this idea from the poll?')) return; const x = await api('poll_idea_vote', { id: p.id, k: b.dataset.adpi, del: true }); if (x.ok) loadAdmin(); else alert(x.error); };
    if (!p) return setHTML($('#adPoll'), '<h2 class="ph">Site poll</h2><div class="muted">No poll right now (set SITE_POLL in lib/app.js).</div>');
    const total = p.counts.reduce((a, b) => a + b, 0);
    setHTML($('#adPoll'), `<h2 class="ph">Site poll <span class="muted" style="font-size:.85rem;font-weight:600">${total} vote${total === 1 ? '' : 's'}</span></h2><div style="font-weight:800">${esc(p.q)}</div><div class="muted" style="font-weight:600;margin-bottom:8px">${esc(p.sub)}</div>${p.opts.map((o, i) => `<div class="adana"><div class="adanh"><b>${esc(o)}</b><span class="muted">${p.counts[i]} · ${total ? Math.round((100 * p.counts[i]) / total) : 0}%</span></div><div class="adanb"><div class="stprogbar"><i style="width:${total ? Math.round((100 * p.counts[i]) / total) : 0}%"></i></div></div></div>`).join('')}${p.ideas ? `<h3 class="adcyh">Players' ideas (${p.ideas.length}), most backed first</h3>${p.ideas.length ? p.ideas.map((x) => `<div class="adcyrow"><span><b>▲ ${x.n}</b> · <b>${esc(x.name)}</b>${x.opt != null ? ` <span class="muted">(voted: ${esc(p.opts[x.opt])})</span>` : ''}: ${esc(x.t)} <span class="muted">· ${new Date(x.at).toLocaleString()}</span></span><button class="small" data-adpi="${esc(x.k)}">Remove</button></div>`).join('') : '<div class="muted">None yet.</div>'}` : ''}`);
  });
  if (view !== 'admin') return;
  if (!r.ok) { if (r.status === 403 || r.status === 401) enterLobby(); return; }
  if (sv.ok) {
    if (sv.current !== user.srv) { finishAuth({ ...user, srv: sv.current, ns: sv.current === '1' ? '' : 'srv' + sv.current + ':' }); return location.reload(); }
    adServers = sv.servers;
    $('#adsrv').innerHTML = sv.servers.map((x) => `<tr><td><b>${esc(x.name)}</b>${x.id === sv.current ? '<span class="badge gold">you are here</span>' : ''}</td>
      <td>${x.paused ? '<span class="badge red">paused</span> ' : ''}${x.code ? `<code class="srvcode">${esc(x.code)}</code>` : `<span class="muted">${x.id === '1' ? 'closed to new players' : 'off'}</span>`}</td>
      <td class="r">${x.players}</td>
      <td><div class="acts">${x.id === sv.current ? '<button class="small" data-act="srvpage">Owner\'s page</button>' : `<button class="small primary" data-act="srvswitch" data-id="${x.id}">Switch here</button>`}
      <button class="small" data-act="srvrename" data-id="${x.id}" data-v="${esc(x.name)}">Rename</button>
      <button class="small" data-act="srvowner" data-id="${x.id}" data-v="${esc(x.owner || '')}">${x.owner ? 'Owner: ' + esc(x.owner) : 'Set owner'}</button>
      ${x.id === '1' ? '' : x.hand ? `<span class="badge" style="align-self:center">${x.owner ? 'handed over' : 'first to sign up owns it'}</span>` : `<button class="small" data-act="srvhand" data-id="${x.id}">Hand over</button>`}
      <button class="small${x.paused ? ' primary' : ''}" data-act="srvpause" data-id="${x.id}" data-v="${x.paused ? 0 : 1}">${x.paused ? 'Paused: resume' : 'Pause'}</button>
      <button class="small" data-act="srvdmg" data-id="${x.id}" data-off="${x.dmgOff ? 0 : 1}">Damage Report: ${x.dmgOff ? 'off (turn on)' : 'on (turn off)'}</button>
      ${x.code ? `<button class="small" data-act="srvlink" data-code="${esc(x.code)}">Copy invite link</button>` : ''}
      ${x.code && x.hand && !x.owner ? `<button class="small primary" data-act="srvmsg" data-code="${esc(x.code)}" data-v="${esc(x.name)}">Copy message</button>` : ''}
      ${x.id === '1' ? '' : `<button class="small" data-act="srvcode" data-id="${x.id}">${x.code ? 'New code' : 'Turn on code'}</button>${x.code ? `<button class="small" data-act="srvoff" data-id="${x.id}">Turn off code</button>` : ''}`}</div></td></tr>`).join('');
  }
  const bwGb = (n) => (n / 1e9).toFixed(n < 1e9 ? 2 : 1) + ' GB';
  $('#adstats').innerHTML = [['Players', r.stats.users], ['Live games', r.stats.live], ['Chat messages', r.stats.chat], ...(r.bw && r.bw.on ? [[`Data this month, of ${bwGb(r.bw.limit)}${r.bw.level > 1 ? ` · pages check in ${r.bw.level}x less often` : ''}`, bwGb(r.bw.used)]] : [])]
    .map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
  if (document.activeElement !== $('#annIn') && !$('#annIn').dataset.dirty) $('#annIn').value = r.announce;
  $('#adlive').innerHTML = r.live.length ? r.live.map((g) => `<tr><td>${esc(g.w.name)} <span class="muted">(${g.w.elo})</span></td><td>${esc(g.b.name)} <span class="muted">(${g.b.elo})</span></td>
      <td>${tcLabel(g.tc)}</td><td class="r">${Math.ceil(g.moves / 2)}</td>
      <td><div class="acts"><button class="small" data-act="watch" data-code="${g.code}">Watch</button><button class="small danger" data-act="abort" data-code="${g.code}">End game</button></div></td></tr>`).join('')
    : '<tr><td colspan="5" class="muted">No games in progress.</td></tr>';
  adUsers = r.users; paintFair(r.users); fairTick(r.users);
  if (!adBusy('#adusers')) $('#adusers').innerHTML = r.users.map((u) => `<tr><td><b>${esc(u.name)}</b>${u.admin ? '<span class="badge gold">admin</span>' : ''}${u.muted ? '<span class="badge red">muted</span>' : ''}${u.banUntil ? `<span class="badge red" title="${u.banUntil > 8e15 ? 'permanent' : 'until ' + esc(new Date(u.banUntil).toLocaleString())}">banned</span>` : ''}</td>
      <td class="muted">${esc(u.email || '—')}</td><td class="r">${u.elo}</td><td class="r muted">${u.w}-${u.l}-${u.d}</td>
      <td>${u.name === user.name ? '' : `<select class="small" data-act="move" data-name="${esc(u.name)}" aria-label="Move ${esc(u.name)} to another server">${adServers.map((x) => `<option value="${x.id}"${x.id === user.srv ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`}</td>
      <td><div class="acts">${u.admin ? '' : `<button class="small" data-act="mute" data-name="${esc(u.name)}" data-v="${u.muted ? 0 : 1}">${u.muted ? 'Unmute' : 'Mute'}</button>${u.banUntil ? `<button class="small primary" data-act="unban" data-name="${esc(u.name)}">Unban</button>` : ''}
      <button class="small" data-act="reset" data-name="${esc(u.name)}">Reset rating</button>
      <button class="small" data-act="resetlink" data-name="${esc(u.name)}">Password link</button>
      <button class="small" data-act="avclear" data-name="${esc(u.name)}" title="Remove their profile picture">Clear photo</button>
      ${adServers.length > 1 ? `<button class="small" data-act="access" data-name="${esc(u.name)}" title="Which servers they may switch to">Servers${(u.srvAccess || []).length ? ' (' + u.srvAccess.length + ')' : ''}</button>` : ''}
      <button class="small danger" data-act="delete" data-name="${esc(u.name)}">Delete</button>`}</div></td></tr>`).join('');
}
let adServers = [], adUsers = [];
// ----- fair play -----
let adFairBusy = false, adFairOpen = null, adFairDetail = null;
const FAIR_LV = { 1: ['Normal', ''], 2: ['Unusual', 'gold'], 3: ['Suspicious', 'red'], 4: ['High confidence', 'red'], 5: ['Confirmed', 'red'] };
const fairLvBadge = (d) => (d && d.level >= 2 ? `<span class="badge ${FAIR_LV[d.level][1]}" title="${esc(d.label || '')}">${FAIR_LV[d.level][0]}</span> ` : '');
function fairCheckTxt(f) {
  const v = f && f.verdict;
  if (f && f.det && f.det.level >= 2) return fairLvBadge(f.det) + `<span class="muted">${f.det.games} games analysed${f.det.p < 1 ? ' · p = ' + f.det.p.toExponential(1) : ''}</span>`;
  if (!v || !v.games) return f && f.pending ? '<span class="muted">checking…</span>' : '<span class="muted">no long games yet</span>';
  const s = `${v.match}% top move · ${v.acpl} avg loss · ${v.games} game${v.games > 1 ? 's' : ''}`;
  return v.flag ? `<span class="badge red">possible engine</span> ${esc(v.flag)}` : `<span class="muted">${s}</span>`;
}
function paintFair(users) {
  const rows = users.filter((u) => u.fair).sort((a, b) => (!!(b.fair.verdict && b.fair.verdict.flag) - !!(a.fair.verdict && a.fair.verdict.flag)) || (b.fair.ext - a.fair.ext));
  $('#adfair').innerHTML = rows.map((u) => {
    const open = adFairOpen === u.name && adFairDetail && adFairDetail.name === u.name;
    return `<tr><td><b>${esc(u.name)}</b></td><td>${fairCheckTxt(u.fair)}</td>
      <td class="r">${u.fair.ext ? `<span class="badge red">${u.fair.ext}</span>` : '<span class="muted">0</span>'}</td>
      <td><div class="acts"><button class="small" data-act="fair" data-name="${esc(u.name)}">${open ? 'Hide' : 'Details'}</button></div></td></tr>` + (open ? `<tr><td colspan="4">${fairDetailHTML(adFairDetail)}</td></tr>` : '');
  }).join('') || '<tr><td colspan="4" class="muted">No players yet.</td></tr>';
}
function fairDetailHTML(d) {
  const day = (ts) => new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const ext = d.ext.length ? d.ext.map((x) => `<div>${day(x.ts)} · game ${esc(x.game || '?')} · ${esc(x.what)}</div>`).join('') : '<div class="muted">No board reports.</div>';
  const games = d.games.length ? d.games.map((g) => `<div>${day(g.at)} · vs ${esc(g.opp)} (${g.color === 'w' ? 'White' : 'Black'}, ${g.result}) · ${g.scan ? `${g.scan.match}% top move, ${g.scan.acpl} avg loss over ${g.scan.n} moves${g.scan.cv !== null ? `, move-time spread ${g.scan.cv}` : ''}` : 'too short to judge'}</div>`).join('') : '<div class="muted">No games checked yet.</div>';
  const det = d.det ? `<b>Detector</b><div>${fairLvBadge(d.det) || '<span class="badge">Normal</span> '}${d.det.games} analysed game${d.det.games === 1 ? '' : 's'}${d.det.shift && d.det.shift.enough ? ` · earlier ${d.det.shift.earlier}, recent ${d.det.shift.recent} (standard units)${d.det.shift.significant ? ' · significant jump' : ''}` : ''}${d.det.confirmed ? ` · ${d.det.confirmed} confirmed by review` : ''}</div>${d.det.last ? `<div class="muted">Latest game: ${esc(d.det.last.label)}</div>${(d.det.last.evidence || []).map((x) => `<div>${esc(x)}</div>`).join('')}` : ''}${(d.det.history || []).length ? `<div class="muted">Recent: ${d.det.history.slice(-12).map((e) => `${e.level}`).join(' ')} (level per game)</div>` : ''}` : '';
  return `<div style="font-size:.88rem;line-height:1.6"><b>Board reports</b>${ext}${det}<b>Engine check</b>${games}</div>`;
}
// one player's unchecked games per tick, while the panel is open
function fairTick(users) {
  if (adFairBusy) return;
  const u = users.find((x) => x.fair && x.fair.pending);
  if (!u) return;
  adFairBusy = true;
  api('admin_fair', { name: u.name, scan: true }).finally(() => { adFairBusy = false; });
}
$('#admin').addEventListener('change', async (e) => {
  const sel = e.target.closest('select[data-act="move"]');
  if (!sel) return;
  const to = adServers.find((x) => x.id === sel.value);
  if (!confirm(`Move ${sel.dataset.name} to ${to.name}? They'll only see players, games and chat on ${to.name}.`)) { sel.value = user.srv; return; }
  const r = await api('admin_move', { name: sel.dataset.name, to: sel.value });
  if (!r.ok) alert(r.error || 'Could not move them.');
  sel.value = user.srv; if (document.activeElement === sel) sel.blur();   // done: let the table refresh
  loadAdmin();
});
$('#adNewSrv').onclick = async () => {
  const name = prompt('Name for the new server:', 'Server ' + (adServers.length + 1));
  if (!name) return;
  const hand = confirm(`Is "${name}" for someone else?\n\nOK: yes. The first person to sign up with its link becomes the owner, and you are never on its player list.\nCancel: no, it is mine.`);
  const r = await api('admin_server_new', { name, ...(hand ? { hand: true } : {}) });
  if (!r.ok) alert(r.error || 'Could not create it.');
  loadAdmin();
};
$('#admin').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const { act, name, code } = b.dataset;
  if (act === 'srvlink' || act === 'srvmsg') {                        // srvmsg: the whole DM for the person the server is for
    const link = location.origin + '/?join=' + code, was = b.textContent;
    const text = act === 'srvlink' ? link : `done 🔥 ${b.dataset.v} is ready. sign up with this link FIRST, before u share it, bc the first person in becomes the owner 👑\n\n${link}\n\nonce ur in, send the link to ur friends and see who's actually the best`;
    if (was === 'Copied!') return;
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied!'; setTimeout(() => (b.textContent = was), 1500); }
    catch { prompt(act === 'srvlink' ? 'Invite link (anyone with it can join this server):' : 'Copy this message:', text); }
    return;
  }
  if (act === 'srvpage') return enterOwner();
  if (act === 'srvswitch') { const r = await api('admin_move', { to: b.dataset.id }); if (!r.ok) return alert(r.error || 'Could not switch.'); return location.reload(); }
  if (act === 'srvrename') { const n = prompt('New name:', b.dataset.v); if (!n) return; const r = await api('admin_server_edit', { id: b.dataset.id, name: n }); if (!r.ok) alert(r.error); return loadAdmin(); }
  if (act === 'srvhand') {
    if (!confirm('Hand this server over? You come off its player list and stay off it. If nobody owns it yet, the player already there, or else the first person to sign up with its link, becomes the owner.')) return;
    const r = await api('admin_server_edit', { id: b.dataset.id, hand: true }); if (!r.ok) alert(r.error); return loadAdmin();
  }
  if (act === 'srvowner') {
    const n = prompt('Owner of this server (a player on it). They can rename it, manage its code, mute or suspend players, end games, post its announcement, pause it and run its tournaments. Leave empty for no owner.', b.dataset.v);
    if (n === null) return;
    const r = await api('admin_server_edit', { id: b.dataset.id, owner: n.trim() }); if (!r.ok) alert(r.error); return loadAdmin();
  }
  if (act === 'srvpause') {
    const on = b.dataset.v === '1';
    if (on && !confirm('Pause this server? Tournament deadlines, forfeits, scheduled starts and the World Championship stop until you resume. Games can still be played.')) return;
    const r = await api('admin_server_edit', { id: b.dataset.id, pause: on }); if (!r.ok) alert(r.error); return loadAdmin();
  }
  if (act === 'srvdmg') { const r = await api('admin_dmg_server', { id: b.dataset.id, off: b.dataset.off === '1' }); if (!r.ok) alert(r.error); return loadAdmin(); }
  if (act === 'srvcode' || act === 'srvoff') {
    if (act === 'srvoff' && !confirm('Turn off this code? Nobody new can join this server until you make a new one.')) return;
    if (act === 'srvcode' && b.textContent === 'New code' && !confirm('Make a new code? The old one stops working.')) return;
    const r = await api('admin_server_edit', { id: b.dataset.id, code: act === 'srvcode' ? 'new' : 'off' }); if (!r.ok) alert(r.error); return loadAdmin();
  }
  if (act === 'watch') { const r = await api('join', { code }); if (r.ok) enterGame(r.code, r.snap); return; }
  if (act === 'fair') {
    if (adFairOpen === name) { adFairOpen = adFairDetail = null; return loadAdmin(); }
    adFairOpen = name;
    const r = await api('admin_fair', { name });
    if (!r.ok) return alert(r.error || 'Could not load it.');
    adFairDetail = r; return loadAdmin();
  }
  if (act === 'access') {
    const cur = new Set((adUsers.find((x) => x.name === name) || {}).srvAccess || []);
    const mine = (adUsers.find((x) => x.name === name) || {}).srv;
    openSheet(`${name}: servers`, `<div class="muted" style="font-weight:600;margin-bottom:8px">Tick the servers ${esc(name)} can switch to. They stay on their own server unless they switch.</div>${adServers.map((x) => `<label style="display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--line,#8883);font-weight:700"><input type="checkbox" value="${esc(x.id)}" ${x.id === mine ? 'checked disabled' : cur.has(x.id) ? 'checked' : ''} style="width:20px;height:20px"> ${esc(x.name)}${x.id === mine ? ' <span class="badge gold">their server</span>' : ''}</label>`).join('')}<button class="primary" id="sheetSave" style="width:100%;margin-top:12px">Save</button><div id="sheetErr" style="color:var(--bad,#c0392b)"></div>`, (o) => {
      o.querySelector('#sheetSave').onclick = async () => {
        const ids = [...o.querySelectorAll('input[type=checkbox]:checked:not(:disabled)')].map((x) => x.value);
        const r = await api('admin_server_access', { name, servers: ids });
        if (!r.ok) { $('#sheetErr').textContent = r.error || 'Could not save.'; return; }
        closeSheet(); loadAdmin();
      };
    });
    return;
  }
  if (act === 'avclear') { if (!confirm(`Remove ${name}'s profile picture?`)) return; const r = await api('admin_avatar_clear', { name }); if (!r.ok) alert(r.error || 'Could not clear it.'); }
  if (act === 'unban') { if (!confirm(`Lift ${name}'s ban now?`)) return; const r = await api('admin_unban', { name }); if (!r.ok) alert(r.error || 'Could not unban.'); }
  const did = (r) => { if (!r.ok) alert(r.error || 'That did not work. Try again.'); };
  if (act === 'mute') did(await api('admin_mute', { name, muted: b.dataset.v === '1' }));
  if (act === 'reset') { if (!confirm(`Reset ${name}'s rating and record to 1200?`)) return; did(await api('admin_reset', { name })); }
  if (act === 'delete') { if (!confirm(`Permanently delete ${name}'s account?`)) return; did(await api('admin_delete', { name })); }
  if (act === 'abort') { if (!confirm('End this game with no rating change?')) return; did(await api('admin_abort', { code })); }
  if (act === 'resetlink') {
    if (!confirm(`Create a one-time password reset link for ${name}? Only give it to them once you're sure it's really them.`)) return;
    const r = await api('admin_reset_link', { name });
    if (r.ok) prompt(`Password reset link for ${name} (works once, for 24 hours):`, location.origin + r.path);
    else alert(r.error || 'Could not create a link.');
    return;
  }
  loadAdmin();
});
$('#adClearChat').onclick = async () => { if (confirm('Delete every message in the lobby chat?')) { const r = await api('admin_clear_chat'); if (!r.ok) alert(r.error || 'Could not clear the chat.'); loadAdmin(); } };
$('#ffForm').addEventListener('submit', async (e) => { e.preventDefault(); const r = await api('admin_fair_flag', { name: $('#ffName').value, game: $('#ffGame').value, note: $('#ffNote').value }); $('#ffMsg').textContent = r.ok ? 'Flagged. The vote is open in the Fair play tribunal.' : r.error || 'Failed.'; if (r.ok) { $('#ffName').value = $('#ffGame').value = $('#ffNote').value = ''; fpAt = 0; } });
async function loadAccess() {
  const r = await api('admin_access_list'); if (!r.ok) return;
  const sv = ((await api('admin_servers')).servers) || [];
  setHTML($('#areqList'), r.items.length ? r.items.map((x) => `<div class="fpc" data-areq="${esc(x.id)}"><h3>${esc(x.name)} <span class="badge ${x.kind === 'server' ? 'gold' : ''}">${x.kind === 'server' ? 'wants a server' : 'wants to join'}</span>${x.status !== 'open' ? ` <span class="badge">${esc(x.status)}</span>` : ''}</h3>
    <div class="fpm">${esc(x.email)} · ${new Date(x.at).toLocaleDateString()}${x.kind === 'server' ? ` · "${esc(x.serverName)}"` : ''}</div>${x.note ? `<div style="font-size:.85rem">${esc(x.note)}</div>` : ''}
    ${x.status === 'open' ? `<div class="acts" style="margin-top:6px">${x.kind === 'server' ? `<input data-asn value="${esc(x.serverName)}" maxlength="30" aria-label="Server name" style="max-width:200px">` : `<select data-asv aria-label="Server">${sv.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select>`}<button class="small primary" data-aact="approve">Approve</button><button class="small" data-aact="deny">Deny</button></div>` : x.status === 'approved' ? `<div class="muted" style="font-size:.85rem">Server: ${esc(x.serverName || x.server)}</div>` : ''}</div>`).join('') : '<span class="muted">No requests.</span>');
  adCounts();
}
$('#areqList').addEventListener('click', async (e) => {
  const c = e.target.closest('[data-areq]'), b = e.target.closest('[data-aact]'); if (!c || !b) return;
  const body = { id: c.dataset.areq, act: b.dataset.aact }, sel = c.querySelector('[data-asv]'), nm = c.querySelector('[data-asn]');
  if (sel) body.server = sel.value; if (nm) body.serverName = nm.value;
  const r = await api('admin_access_decide', body); if (!r.ok) return alert(r.error || 'Failed.');
  if (r.link && b.dataset.aact === 'approve' && !r.mailed) prompt(`Approved. Send them this link${r.server && r.server.code ? ' (it also holds the server code ' + r.server.code + ')' : ''}:`, r.link);
  loadAccess(); loadAdmin();
});
async function loadFairInv() {
  const r = await api('admin_fair_inv'); if (!r.ok) return;
  setHTML($('#finvList'), r.items.length ? r.items.map((x) => `<div class="fpc" data-inv="${esc(x.id)}"><h3>${esc(x.name)} · ${esc(FAIR_LV[x.level][0])}</h3><div class="fpm">p = ${x.p.toExponential(1)} · game ${esc(x.gid)}${x.src === 'browser' ? ' · analysed in players\' browsers (re-checked by a second one)' : ''}</div>${x.evidence.map((e) => `<div style="font-size:.85rem">${esc(e)}</div>`).join('')}${x.corroboration.length ? `<div style="font-size:.85rem">Supporting: ${x.corroboration.map(esc).join('; ')}</div>` : ''}<div class="acts" style="margin-top:6px"><button class="small primary" data-invact="vote">Open community vote</button><button class="small" data-invact="dismiss">Dismiss</button><button class="small" data-invgame="${esc(x.gid)}">View game</button></div></div>`).join('') : '<span class="muted">Nothing waiting.</span>');
  adCounts();
}
$('#finvList').addEventListener('click', async (e) => {
  const c = e.target.closest('[data-inv]'), b = e.target.closest('[data-invact]'), g = e.target.closest('[data-invgame]');
  if (g) return enterArchive(g.dataset.invgame);
  if (!c || !b) return;
  const r = await api('admin_fair_inv_act', { id: c.dataset.inv, act: b.dataset.invact }); if (!r.ok) alert(r.error || 'Failed.'); loadFairInv(); fpAt = 0;
});
async function loadFpPhrases() { const r = await api('admin_fair_phrases'); if (r.ok) $('#fpPhrases').value = r.phrases.join('\n'); }
$('#fpPhrasesSave').onclick = async () => { const r = await api('admin_fair_phrases', { phrases: $('#fpPhrases').value.split('\n') }); $('#fpPhrasesMsg').textContent = r.ok ? 'Saved.' : r.error; };
async function loadFpExempt(r) { r = r || await api('admin_fair_exempt'); if (r.ok) setHTML($('#feList'), r.exempt.length ? r.exempt.map((n) => `<span class="cmk" style="margin-right:6px">${esc(n)} <button class="small" data-feoff="${esc(n)}" aria-label="Remove ${esc(n)}">×</button></span>`).join('') : '<span class="muted">Nobody exempt.</span>'); }
$('#feForm').addEventListener('submit', async (e) => { e.preventDefault(); const r = await api('admin_fair_exempt', { name: $('#feIn').value, on: true }); $('#feErr').textContent = r.ok ? '' : r.error || 'Failed.'; if (r.ok) $('#feIn').value = ''; loadFpExempt(r.ok ? r : null); });
$('#feList').addEventListener('click', async (e) => { const b = e.target.closest('[data-feoff]'); if (!b) return; loadFpExempt(await api('admin_fair_exempt', { name: b.dataset.feoff, on: false })); });
async function loadDmgTargets() { const r = await api('admin_dmg_targets'); if (r.ok) setHTML($('#dtList'), r.targets.length ? r.targets.map((n) => `<span class="cmk" style="margin-right:6px">${esc(n)} <button class="small" data-dtoff="${esc(n)}" aria-label="Unmark ${esc(n)}">×</button></span>`).join('') : '<span class="muted">Nobody marked.</span>'); }
$('#dtForm').addEventListener('submit', async (e) => { e.preventDefault(); const r = await api('admin_dmg_target', { name: $('#dtIn').value, on: true }); $('#dtErr').textContent = r.ok ? '' : r.error || 'Failed.'; if (r.ok) $('#dtIn').value = ''; loadDmgTargets(); });
$('#dtList').addEventListener('click', async (e) => { const b = e.target.closest('[data-dtoff]'); if (!b) return; await api('admin_dmg_target', { name: b.dataset.dtoff, on: false }); loadDmgTargets(); });
// Email everyone: a test to yourself, then the real send (asks first; the server allows one every 10 minutes)
async function mailAll(test) {
  const out = $('#mailOut'), text = $('#mailText').value, scope = $('#mailScope').value;
  if (/NEW LINK HERE/.test(text)) { out.textContent = 'Put the new link in the message first.'; return; }
  if (!test && !confirm(`Email ${scope === 'all' ? 'every player on every server' : 'every player on this server'}?`)) return;
  out.textContent = test ? 'Sending the test…' : 'Sending… (this can take a minute)';
  const r = await api('admin_email_all', { subject: $('#mailSubj').value, text, scope, test });
  out.textContent = !r.ok ? r.error || 'Could not send.' : r.test ? `Test sent to ${r.to}.` : `Sent to ${r.sent} of ${r.total} players.${r.failed.length ? ` Failed: ${r.failed.join(', ')}.` : ''}${r.noEmail ? ` ${r.noEmail} without a usable email.` : ''}`;
}
$('#mailTest').onclick = () => mailAll(true);
// Sign-in links without email: one per player, each with a ready message to paste into a chat
let SL = [];
const slMsg = (x) => `Hi ${x.name}! Chess With Friends has a new home so it stops going down. Tap this to open it already signed in (it's just for you and works once): ${x.link}`;
async function slCopy(text, btn) { try { await navigator.clipboard.writeText(text); if (btn) { const t = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = t; }, 1500); } } catch { prompt('Copy this:', text); } }
// ---------- clip maker (public/clips.js, loaded on first use): a Damage Report game as a portrait video ----------
const CLIP = { rows: [], url: null, busy: false };
// copies a puzzle's solution, as a comment to paste under its reel the day after
async function rpzAnswer(n, btn) {
  const a = await api('reel_puzzle_show', { n }); if (!a.ok) { $('#clipMsg').textContent = a.error || 'Could not get the answer.'; return; }
  slCopy(`answer to puzzle #${n}: ${a.pick ? a.pick + ', ' : ''}${a.facts ? a.facts.line.filter((m) => !m.setup).map((m) => m.san).join(' ') : a.san}`, btn);
}
// a post's caption with the offer of a free server above its hashtags, when that is switched on
async function capOffer(cap) {
  const r = await api('admin_reel_puzzle'); if (!r.ok || !r.offer) return cap;
  return cap.replace('\n\n#', () => '\n\nwant a free private server to play your friends? comment or message me “server” and i’ll set one up\n\n#');
}
$('#capOffer').onchange = async (e) => {
  const c = e.target, on = c.checked; c.disabled = true; const r = await api('admin_reel_puzzle', { offer: on }); c.disabled = false;
  if (!r.ok) c.checked = !on; $('#clipMsg').textContent = r.ok ? `New posts ${on ? 'offer a free server' : 'no longer offer a server'}. The ones already made stay as they are.` : r.error || 'Could not save that.';
};
// the puzzles behind the cliffhanger reels: the one link that opens the newest, and how each is doing
async function loadReelPz(pin) {
  if (pin !== undefined) await api('admin_reel_puzzle', { pin });
  const r = await api('admin_reel_puzzle'), box = $('#reelPz'); if (!r.ok || !box) return;
  $('#capOffer').checked = r.offer; $('#capOffer').disabled = false;
  box.classList.toggle('hidden', !r.list.length); if (!r.list.length) return;
  setHTML(box, `<b>Each puzzle reel's caption has its own link.</b> One link for your profile, if you want it too: <code>${esc(location.origin)}/puzzle</code> <button type="button" class="small" id="rpzCopy">Copy</button>
    <div style="margin-top:6px"><label>It opens <select id="rpzPin" style="width:auto"><option value="0">the newest puzzle</option>${r.list.map((p) => `<option value="${p.n}"${p.n === r.pin ? ' selected' : ''}>puzzle #${p.n}</option>`).join('')}</select></label> <span class="muted" style="font-size:.8rem;font-weight:600">Set it to the number in the video you posted last, so nobody sees a puzzle early.</span></div>
    <table style="margin-top:8px;font-size:.85rem;width:100%"><thead><tr><th style="text-align:left">Puzzle</th><th>Opened</th><th>Tried</th><th>Solved</th><th>Started a game</th><th></th></tr></thead><tbody>${r.list.slice(0, 10).map((p) => `<tr style="text-align:center"><td style="text-align:left">#${p.n}${p.lv ? ` <span class="muted">${p.lv === 'abc' ? 'A, B or C' : p.lv}</span>` : ''}</td><td>${p.o}</td><td>${p.t}</td><td>${p.s}</td><td>${p.p}</td><td><button type="button" class="small" data-rpzans="${p.n}">Copy answer</button></td></tr>`).join('')}</tbody></table>`);
  for (const b of box.querySelectorAll('[data-rpzans]')) b.onclick = () => rpzAnswer(b.dataset.rpzans, b);
  $('#rpzPin').onchange = (e) => loadReelPz(+e.target.value);
  $('#rpzCopy').onclick = (e) => navigator.clipboard.writeText(location.origin + '/puzzle').then(() => { e.target.textContent = 'Copied ✓'; }).catch(() => {});
}
async function loadClipPicks() {
  const r = await api('damage_feed');
  const sel = $('#clipPick');
  if (!r.ok || r.off || r.hide) { setHTML(sel, '<option value="">No Damage Report games to use</option>'); $('#clipMsg').textContent = r.off ? 'The Damage Report is switched off (Features).' : r.hide ? 'You hid the Damage Report on your account: show it again on the main page to use its games.' : ''; return; }
  CLIP.rows = [r.headline, ...(r.strip || [])].filter(Boolean);
  setHTML(sel, CLIP.rows.length ? CLIP.rows.map((c, i) => `<option value="${i}">${i === 0 ? '★ Best: ' : ''}${esc(c.label || '')} ${Math.round(c.score || 0)} · ${esc(c.w)} vs ${esc(c.b)} · ${esc(timeAgo(c.at || Date.now()))}</option>`).join('') : '<option value="">No games yet: play some!</option>');
}
// a big moment (admin_clip_moments) as a card for the clip maker: the game's facts plus what happened
function clipMomentCard(m, game) {
  const P = game.players || {}, win = game.result === 'w' || game.result === 'b' ? game.result : null;
  const winner = win ? P[win].name : P.w.name, loser = win ? P[win === 'w' ? 'b' : 'w'].name : P.b.name;
  return { id: m.mid, w: P.w.name, b: P.b.name, result: game.result, reason: game.reason, plies: (game.hist || []).length, label: m.cat, headline: m.head, line: m.text,
    moment: { k: m.k, cat: m.cat, head: m.head, big: m.big, unit: m.unit, ply: m.ply || 0, len: m.len, gap: m.gap, secs: m.secs, victim: loser, breaker: winner, tourName: m.tour ? m.tour.name : '', stage: m.tour ? m.tour.stage : '' } };
}
// the clip's format (the setting under the clip maker): mixed picks one this game can be made in, puzzles and cold
// opens most often (they hook in the first second); a format the game can't be made in falls back to the mix
const NO_GAME = (f) => ['cliff', 'tip', 'vs', 'levels', 'feat', 'elo', 'send', 'blink', 'ask'].includes(f);                                // made from a Lichess puzzle or a lesson: they need no game
function clipFormat(card, game) {
  const can = Clips.formats(card, game), want = $('#clipFmt') ? $('#clipFmt').value : 'mix';
  if (NO_GAME(want) || (want !== 'mix' && can.includes(want))) return want;
  // out of 100 (22 Dec 2026: the teacher got the most views, then the cold open; brag clips the most shares); what this game can't be is left out
  const pool = Object.entries({ cold: 24, pause: 20, crown: 12, rival: 8, watch: 8, cliff: 9, rate: 8, tip: 5, clone: 3, puzzle: 1, full: 2 }).filter(([f]) => (NO_GAME(f) ? want === 'mix' : can.includes(f)) && !(CLIP.skip || []).includes(f));
  let r = Math.random() * pool.reduce((s, x) => s + x[1], 0);
  for (const [f, w] of pool) if ((r -= w) < 0) return f;
  return 'full';
}
// one clip from a Damage Report row: the game, fresh AI captions, the recording; the game is then marked as clipped
const CLIP_WHY = { rate: 'needs a rated game', crown: 'needs a longer game with a winner', rival: 'needs two players with 3 or more games', cold: 'needs a blunder or a big moment', puzzle: 'has no clean puzzle in it' };
// again (automatic posting): { part } makes only that part; with { card, seed } it is part 2 of an earlier reel
async function clipOne(row, say, only, again = {}) {
  if (!self.Clips) await loadScript('clips.js');
  if (!self.Mp4Muxer) await loadScript('mp4-muxer.js').catch(() => {});   // the fast way, that also works in a background tab
  if (!Clips.canRecord()) throw new Error('This browser cannot record video. Use Chrome or Edge on a computer.');
  if (!row) return clipNoGame($('#clipFmt').value, say);
  const g = await api('game_get', { id: row.mid ? row.g : row.id });
  if (!g.ok) throw new Error(g.error || 'Could not load that game.');
  const card = again.card || Clips.alias(row.mid ? clipMomentCard(row, g.game) : row);   // made-up first names, not usernames, in a public video
  const rv = await api('rivalry_public', { a: g.game.players.w.name, b: g.game.players.b.name }).catch(() => null);   // the pair's record: the rivalry story and the Rivalries card
  card.record = rv && rv.ok ? Clips.recordOf(rv, g.game.id, g.game.result) : null;
  const fmt = clipFormat(card, g.game), want = $('#clipFmt') ? $('#clipFmt').value : 'mix';
  if (only && want !== 'mix' && fmt !== want) { const e = new Error('not this one'); e.skip = true; throw e; }   // a batch of one format: on to the next game
  if (NO_GAME(fmt)) return clipNoGame(fmt, say);                                // the mix's turn for a puzzle or a tip: the game stays unused
  const staged = /^(chat|shutup|watch|pause)$/.test(fmt), own = staged && fmt !== 'pause' && $('#clipChat') ? $('#clipChat').value.trim() : '';
  const story = /^(rate|rival|clone|crown)$/.test(fmt), scene = fmt === 'pause' ? Clips.sceneOf(card, g.game) : '';   // which story in class
  let ai = null, by = want !== 'mix' && fmt !== want ? `this game can't be a ${FMT_NAME[want] || want} clip (${CLIP_WHY[want] || 'too short'})` : '';
  if (own) by = 'your own chat';
  else if (staged) {                                                       // the AI writes the chat (or the class scene) for this game
    say(fmt === 'pause' ? 'The AI is writing the scene…' : 'The AI is writing the chat…');
    const r = await api('admin_clip_social', { fmt, card, story: Clips.storyOf(card, fmt, scene), moves: Clips.lastMoves(card, g.game) }).catch(() => null) || {};
    ai = r.lines || null; const what = fmt === 'pause' ? 'text' : 'chat';
    by = (by ? by + ', ' : '') + (ai ? `${what} by the AI` : `ready-made ${what} (${r.why === 'nokey' ? 'no AI key on the server' : 'the AI did not answer'})`);
  } else if (story) {
    say('Writing the captions…');
    ai = (await api('admin_clip_social', { fmt, card, story: Clips.storyOf(card, fmt), moves: Clips.lastMoves(card, g.game) }).catch(() => null) || {}).lines || null;
  } else {
    say('Writing the captions…');
    ai = (await api('admin_clip_lines', { card }).catch(() => null) || {}).lines || null;
  }
  // guess the rating is two reels: part 1 ends on the question (the guesses go in the comments), part 2 has the answer
  const made = [], parts = fmt !== 'rate' ? [0] : again.part ? [again.part] : [1, 2]; let seed = again.seed;
  for (const part of parts) {
    const tell = (t) => say(part ? `Part ${part} of 2: ${t}` : t);
    const out = await Clips.make({ card, game: g.game, url: location.origin, pieces: PIECE_HOME, lines: ai, format: fmt, part, seed, chat: own, story: scene, ac: CLIP.ac, rival: rv && rv.ok ? rv.rival : null, onProgress: (f) => tell(`Making the video… ${Math.round(f * 100)}%${self.VideoEncoder && self.Mp4Muxer ? '' : ' (keep this tab in front)'}`) });
    seed = out.seed;                                                          // both parts: the same three answers
    // the fast way already checked its mix was not silent; a live recording is played back to check it
    if (out.sound) { if (out.live) tell('Checking the sound…'); out.heard = out.live ? await clipHeard(out.blob) : out.heard || 'unknown'; }
    made.push({ ...out, by, url: URL.createObjectURL(out.blob), name: `chess-clip-${String(card.id).replace(/[^\w-]+/g, '-')}${part ? '-part-' + part : ''}.${out.ext}`, cap: await capOffer(Clips.caption(card, location.origin, ai, out)) });
  }
  api('admin_clip_games', { done: card.id }).catch(() => {});
  return { ...made[0], part2: made[1] || null, card, gid: g.game.id };
}
// a puzzle cliffhanger: a real Lichess puzzle, numbered on the site (lib/reelpuz.js) and solved at /p<number>. No game is used
// or a chess tip: the next one in public/tips.js, linking to its lesson (/learn-<name>)
async function clipNoGame(fmt, say) {
  let card, num = 0, name;
  if (fmt === 'vs') {                                                          // us against "the big chess app": the next of its three stories
    if (!window.Versus) await loadScript('versus.js');
    const r = await api('admin_reel_puzzle', { vs: true }); if (!r.ok) throw new Error(r.error || 'Could not pick a comparison.');
    if (r.puzzle) loadReelPz();
    const out = await Versus.make({ ...r, num: r.puzzle ? r.num : 0, n: r.vs, url: location.origin, pieces: PIECE_HOME, ac: CLIP.ac, onProgress: (f) => say(`Making the video… ${Math.round(f * 100)}%${self.VideoEncoder && self.Mp4Muxer ? '' : ' (keep this tab in front)'}`) });
    if (out.sound) out.heard = out.live ? await clipHeard(out.blob) : out.heard || 'unknown';
    return { ...out, by: '', url: URL.createObjectURL(out.blob), name: `chess-vs-${out.story}-${r.vs}.${out.ext}`, cap: await capOffer(Versus.caption(out, location.origin)), part2: null, card: { id: 'vs-' + r.vs } };
  }
  const made = async (out, id, name, cap) => { if (out.sound) out.heard = out.live ? await clipHeard(out.blob) : out.heard || 'unknown'; return { ...out, by: '', url: URL.createObjectURL(out.blob), name: `${name}.${out.ext}`, cap: await capOffer(cap), part2: null, card: { id } }; };
  const show = { url: location.origin, pieces: PIECE_HOME, ac: CLIP.ac, onProgress: (f) => say(`Making the video… ${Math.round(f * 100)}%${self.VideoEncoder && self.Mp4Muxer ? '' : ' (keep this tab in front)'}`) };
  if (fmt === 'levels') {                                                      // three puzzles, each harder: the third is a new numbered one
    if (!window.Versus) await loadScript('versus.js'); if (!window.Levels) await loadScript('levels.js');
    say('Picking 3 puzzles…'); const r = await api('admin_reel_puzzle', { levels: true }); if (!r.ok) throw new Error(r.error || 'Could not pick the puzzles.');
    loadReelPz(); const out = await Levels.make({ ...r, ...show }); return made(out, 'levels-' + r.num, 'chess-levels-' + r.num, Levels.caption(out, location.origin));
  }
  if (/^(elo|send|blink|ask)$/.test(fmt)) {
    if (!window.Versus) await loadScript('versus.js'); if (!window.Beats) await loadScript('beats.js');
    const r = await api('admin_reel_puzzle', { beat: fmt }); if (!r.ok) throw new Error(r.error || 'Could not pick a position.');
    if (r.num) loadReelPz(); const out = await Beats.make({ ...r, ...show }); return made(out, `${fmt}-${r.num || r.turn}`, `chess-${fmt}-${r.num || r.turn}`, Beats.caption(out, location.origin));
  }
  if (fmt === 'feat') {                                                        // the next feature of the site, from the swipe posts' pictures
    if (!window.Slides) await loadScript('slides.js'); const out = await Slides.movie(show); return made(out, 'feat-' + out.story, 'chess-feature-' + out.story, out.cap);
  }
  if (fmt === 'tip') {
    if (!window.COURSES) await loadScript('lessons.js'); if (!window.ChessTips) await loadScript('tips.js');
    const r = await api('admin_reel_puzzle', { tip: true }); if (!r.ok) throw new Error(r.error || 'Could not pick a tip.');
    const x = ChessTips.tip(COURSES, r.tip); card = { id: 'tip-' + x.n, tip: x }; name = `chess-tip-${x.n}-${x.slug}`;
  } else {
    say('Picking a puzzle…');
    const r = await api('admin_reel_puzzle', { make: true, level: $('#clipPzKind').value }); if (!r.ok) throw new Error(r.error || 'Could not put the puzzle on the site.');
    loadReelPz(); num = r.n; card = { id: 'puzzle-' + num, puzzle: r.puzzle, offer: r.offer }; name = `chess-puzzle-${num}`;
  }
  Object.assign(card, { w: 'White', b: 'Black', result: null, reason: '' });
  const out = await Clips.make({ card, game: { hist: [], players: {} }, url: location.origin, pieces: PIECE_HOME, format: fmt, num, ac: CLIP.ac, onProgress: (f) => say(`Making the video… ${Math.round(f * 100)}%${self.VideoEncoder && self.Mp4Muxer ? '' : ' (keep this tab in front)'}`) });
  if (out.sound) out.heard = out.live ? await clipHeard(out.blob) : out.heard || 'unknown';
  return { ...out, by: '', url: URL.createObjectURL(out.blob), name: `${name}.${out.ext}`, cap: await capOffer(Clips.caption(card, location.origin, null, out)), part2: null, card };
}
// the sound is turned on during the click itself: many browsers keep it off when it starts later (live recording uses it)
function clipAudioOn() {
  try { if (!CLIP.ac) CLIP.ac = new (window.AudioContext || window.webkitAudioContext)(); if (CLIP.ac.state !== 'running') CLIP.ac.resume().catch(() => {}); } catch { CLIP.ac = null; }
}
// plays the finished file's sound back in this browser: 'yes' (it has sound), 'silent', or 'unknown' (can't decode it)
async function clipHeard(blob) {
  try {
    const C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const d = (await new C(1, 1, 48000).decodeAudioData(await blob.arrayBuffer())).getChannelData(0);
    let e = 0, n = 0; for (let i = 0; i < d.length; i += 97) { e += d[i] * d[i]; n++; }
    return n && Math.sqrt(e / n) > 1e-4 ? 'yes' : 'silent';
  } catch { return 'unknown'; }
}
const FMT_NAME = { full: 'Full game', cold: 'Cold open', puzzle: 'Puzzle', chat: 'Game chat', shutup: 'SHUT UP', watch: 'Friends watching live', pause: 'Teacher in class', crown: 'I took the crown', rate: 'Guess the rating', rival: 'Rivalry story', clone: 'Clone', cliff: 'Puzzle cliffhanger', tip: 'Chess tip', vs: 'Us vs the big chess app', levels: '3 levels', feat: 'A feature of the site', elo: 'What elo are they', send: 'Send this to a friend', blink: '3 second puzzle', ask: 'Beginner question', crowd: 'Comments vs the computer' };
if ($('#clipFmt')) $('#clipFmt').onchange = () => $('#clipChatBox').classList.toggle('hidden', !/^(chat|shutup|watch)$/.test($('#clipFmt').value));
const clipInfo = (o) => `${FMT_NAME[o.format] || 'Full game'}${o.part ? ` part ${o.part}` : ''}, ${o.by ? o.by + ', ' : ''}${o.seconds} s, ${(o.blob.size / 1048576).toFixed(1)} MB, ${o.ext.toUpperCase()}, ${o.sound && o.heard === 'silent' ? '⚠️ NO SOUND (the sound track came out silent: try Chrome)' : o.sound ? `🔊 music${o.heard === 'yes' ? ' (sound checked)' : ` (could not check the sound here${o.heard && o.heard !== 'unknown' ? ': ' + o.heard : ''})`}${o.sound === 'opus' ? ' (Opus sound: if a player is silent, make it in Chrome or Edge on Windows or Mac)' : ''}` : `⚠️ NO SOUND (${o.soundWhy || 'unknown'})`}${o.ext === 'webm' ? ' (Instagram needs MP4: make it in Chrome or Edge)' : ''}${o.note ? ` (${o.note})` : ''}`;
$('#clipMake').onclick = async () => {
  clipAudioOn();
  const row = NO_GAME($('#clipFmt').value) ? null : CLIP.rows[+$('#clipPick').value];
  if ((!row && !NO_GAME($('#clipFmt').value)) || CLIP.busy) return;
  const msg = $('#clipMsg'), btn = $('#clipMake');
  CLIP.busy = true; btn.disabled = true; $('#clipBatch').disabled = true; msg.textContent = 'Getting the game…';
  try {
    const out = await clipOne(row, (t) => { msg.textContent = t; });
    if (CLIP.url) URL.revokeObjectURL(CLIP.url);
    CLIP.url = out.url;
    $('#clipVid').src = out.url;
    const dl = $('#clipDl'); dl.href = out.url; dl.download = out.name;
    $('#clipCap').value = out.cap;
    $('#clipOut').classList.remove('hidden');
    if (out.part2) clipAdd(out.part2);
    msg.textContent = `Done: ${clipInfo(out)}.${out.part2 ? ' This is part 1. Part 2, with the answer, is in the list below: post it next.' : ''}`;
  } catch (e) { msg.textContent = e.message || 'Could not make the clip.'; }
  CLIP.busy = false; btn.disabled = false; $('#clipBatch').disabled = false;
};
// a finished clip in the list under the maker
function clipAdd(o) {
  const el = document.createElement('div');
  el.className = 'clipItem'; el.style.cssText = 'display:grid;grid-template-columns:auto 1fr;gap:10px;align-items:start';
  setHTML(el, `<video controls playsinline src="${o.url}" style="width:120px;border-radius:8px;background:#000"></video><div style="display:grid;gap:6px"><a data-clipdl href="${o.url}" download="${esc(o.name)}" style="text-align:center;padding:8px;border-radius:8px;background:#81b64c;color:#fff;font-weight:700;text-decoration:none">Download (${esc(clipInfo(o))})</a><textarea rows="4" style="width:100%">${esc(o.cap)}</textarea><button type="button" data-clipcopy>Copy the caption</button>${/^(cliff|levels|blink)$/.test(o.format) ? `<button type="button" data-clipans="${o.num}">Copy the answer</button>` : ''}</div>`);
  $('#clipList').prepend(el);
  $('#clipAll').classList.remove('hidden');
}
// choosing a game means a clip of that game, not a puzzle
$('#clipPick').onchange = $('#clipKind').onchange = () => { if (NO_GAME($('#clipFmt').value)) $('#clipFmt').value = 'mix'; };
$('#clipPz').onclick = () => { if (CLIP.busy) return; $('#clipFmt').value = 'cliff'; $('#clipFmt').onchange(); $('#clipN').value = 10; $('#clipBatch').click(); };
// a batch: the site picks the best games not clipped yet and makes that many, one after another
$('#clipBatch').onclick = async () => {
  clipAudioOn();
  if (CLIP.busy) return;
  const n = Math.max(1, Math.min(20, Math.floor(+$('#clipN').value) || 5)), msg = $('#clipMsg');
  CLIP.busy = true; $('#clipBatch').disabled = true; $('#clipMake').disabled = true;
  try {
    msg.textContent = 'Finding the best games…';
    const moments = $('#clipKind') && $('#clipKind').value === 'moments';
    const one = $('#clipFmt').value !== 'mix', ask = one ? 20 : n;     // one format: more games to look through, as not every game fits it
    const r = NO_GAME($('#clipFmt').value) ? { ok: true, games: Array(n).fill(null) } : moments ? await api('admin_clip_moments', { n: ask }) : await api('admin_clip_games', { n: ask });
    if (!r.ok) throw new Error(r.error || 'Could not get the games.');
    if (moments && r.moments) r.games = r.moments;
    if (!r.games.length) throw new Error(moments ? 'No new big moments to clip: no streak breaks, upsets or tournament games left. Play some more!' : r.off ? 'The Damage Report is switched off (Features).' : 'No new games to clip: every good game is done. Play some more!');
    let made = 0;
    for (const [i, row] of r.games.entries()) {
      if (made >= n) break;
      const head = one ? `Clip ${made + 1} of ${n}: ` : `Clip ${i + 1} of ${r.games.length}: `;
      try {
        const o = await clipOne(row, (t) => { msg.textContent = head + t; }, one);
        made++;
        if (o.part2) clipAdd(o.part2);
        clipAdd(o);
      } catch (e) { if (e.skip) continue; msg.textContent = head + (e.message || 'failed'); await new Promise((ok) => setTimeout(ok, 1500)); }
    }
    msg.textContent = `Made ${made} of ${n} clip${n === 1 ? '' : 's'}${made < n && one ? ` (no more new games fit this format${CLIP_WHY[$('#clipFmt').value] ? ': it ' + CLIP_WHY[$('#clipFmt').value] : ''})` : made < n ? ` (only ${r.games.length} new game${r.games.length === 1 ? '' : 's'} left to clip)` : ''}. Download them below.`;
  } catch (e) { msg.textContent = e.message || 'Could not make the clips.'; }
  CLIP.busy = false; $('#clipBatch').disabled = false; $('#clipMake').disabled = false;
};
$('#clipList').addEventListener('click', (e) => {
  const a = e.target.closest('[data-clipans]'); if (a) { rpzAnswer(a.dataset.clipans, a); return; }
  const b = e.target.closest('[data-clipcopy]'); if (!b) return;
  const t = b.parentElement.querySelector('textarea');
  navigator.clipboard.writeText(t.value).then(() => { b.textContent = 'Copied ✓'; setTimeout(() => { b.textContent = 'Copy the caption'; }, 1500); }).catch(() => { t.select(); });
});
$('#clipAll').onclick = () => { [...document.querySelectorAll('#clipList [data-clipdl]')].forEach((a, i) => setTimeout(() => a.click(), i * 600)); };
$('#clipCopy').onclick = () => { const t = $('#clipCap'); t.select(); navigator.clipboard.writeText(t.value).then(() => { $('#clipCopy').textContent = 'Copied ✓'; setTimeout(() => { $('#clipCopy').textContent = 'Copy the caption'; }, 1500); }).catch(() => {}); };
function paintFeats(r) {
  if (!r || !r.ok) return;
  setHTML($('#featList'), r.feats.map((f) => `<label class="row" style="gap:8px;align-items:center;font-weight:600"><input type="checkbox" data-feat="${f.id}" ${f.off ? '' : 'checked'}> ${esc(f.label)} <span class="muted" style="font-size:.8rem">${f.off ? 'off' : 'on'}</span></label>`).join(''));
  applyOff(r.feats.filter((f) => f.off).map((f) => f.id));
}
$('#featList').addEventListener('change', async (e) => {
  const c = e.target.closest('[data-feat]'); if (!c) return;
  c.disabled = true; paintFeats(await api('admin_features', { id: c.dataset.feat, off: !c.checked }));
});
$('#slMake').onclick = async () => {
  if (SL.length && !confirm('Make new links? The ones made before still work until used.')) return;
  $('#slOut').textContent = 'Making links…';
  const r = await api('admin_signin_links', { scope: $('#slScope').value });
  if (!r.ok) { $('#slOut').textContent = r.error || 'Could not make the links.'; return; }
  SL = r.links; $('#slOut').textContent = `${SL.length} links. Copy each one into a message to that player.`; $('#slCopyAll').classList.toggle('hidden', !SL.length);
  setHTML($('#slList'), SL.map((x, i) => `<div class="row" style="gap:8px;align-items:center"><b style="min-width:110px">${esc(x.name)}</b><input readonly value="${esc(x.link)}" style="flex:1;min-width:0;text-align:left;font-size:.8rem"><button type="button" class="small" data-slcopy="${i}">Copy message</button></div>`).join(''));
};
$('#slList').addEventListener('click', (e) => { const b = e.target.closest('[data-slcopy]'); if (b) slCopy(slMsg(SL[+b.dataset.slcopy]), b); });
$('#slCopyAll').onclick = (e) => slCopy(SL.map((x) => `${x.name}: ${x.link}`).join('\n'), e.target);
$('#adFarm').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-farmundo]'); if (!b || !confirm(`Undo ${b.dataset.farmundo}'s re-placement? They keep their old rating.`)) return;
  const r = await api('admin_farm_undo', { name: b.dataset.farmundo });
  if (!r.ok) alert(r.error || 'Could not undo.'); loadAdmin();
});
$('#mailForm').addEventListener('submit', (e) => { e.preventDefault(); mailAll(false); });
$('#annIn').addEventListener('input', (e) => { e.target.dataset.dirty = '1'; });   // written but not posted yet: the refresh leaves it alone
$('#annForm').addEventListener('submit', async (e) => { e.preventDefault(); const r = await api('admin_announce', { text: $('#annIn').value }); if (!r.ok) return alert(r.error || 'Could not post it. Your text is still in the box.'); delete $('#annIn').dataset.dirty; loadAdmin(); });

// ---------- game ----------
function enterGame(code, seed) {
  NET.since = Date.now(); NET.fails = 0; NET.rtt = [];
  stopLobby(); stopAdmin(); botLeave(); leaveArchive(); view = 'game'; gameCode = code; snap = null; sig = ''; selected = null; legal = [];
  viewPly = null; prevMoves = null; prevOver = false; prevCode = code; pending = null; sending = false; sendSeq++; premoves = []; arrows = []; marks = []; $('#over').classList.add('hidden'); moveWait(false); resumeMoves(); document.title = 'Chess With Friends';
  document.body.classList.toggle('guest', !!(user && user.guest));
  if (!(user && user.guest)) setUrl('/?game=' + code);   // a guest's address never shows the game code
  show('game');
  $('#gcode').textContent = user && user.guest ? '' : code;      // a guest is never shown the game code
  if (user && user.guest && window.Guest) Guest.inGame(code);
  if (!(user && user.guest) && clubInv === undefined) { clubInv = null; api('club_invite').then((r) => { clubInv = r.ok; $('#copyClub').classList.toggle('hidden', !r.ok); }); } else if (clubInv) $('#copyClub').classList.remove('hidden');
  gameSkeleton();
  if (seed) applySnapshot(seed);                       // board and players straight from the response/push
  openGameChat(code);
  awayGame = null; hideChatToast();
  rtRoomLive = false;
  const st = (ok) => { const was = rtRoomLive; rtRoomLive = ok; if (ok && !was) { vcSend('who'); camHello(); if (Date.now() - lastKick > 400) kick(); if (Date.now() - gchatLoad > 1500) loadGameChat(code); } };
  roomH = { m: onRtMove, s: onRtState, c: onGameChat, cd: onGameChatDel, r: onSignal, st };
  if (!roomSubscribe(code) && roomConn) st(true);           // came back to a game we kept listening to while away
  kick();
  clearInterval(clockTimer); clockTimer = setInterval(drawClocks, 200);   // straight from another game (a rematch, a pop-up): its timer goes
}

// The board shows immediately; only the player/game details wait for the server.
function gameSkeleton() {
  const barSk = '<span class="avatar w" style="background:#3a3835"></span><span class="pcol"><span class="pinfo"><span class="pname"><span class="sk" style="width:120px;height:.9em;vertical-align:-1px"></span></span></span><span class="capt"></span></span><span class="clock skbg">0:00</span>';
  setHTML($('#top'), barSk); setHTML($('#bottom'), barSk); $('#colorbar').className = ''; setHTML($('#cbIcon'), ''); setHTML($('#cbText'), '&nbsp;'); setText($('#cbTurn'), '');   // through setHTML: the same bar as last time must still replace this
  $('#status').innerHTML = '<span class="sk" style="width:150px;height:1.1em"></span>';
  $('#sub').innerHTML = '<span class="sk" style="width:110px;height:.8em"></span>';
  $('#moves').innerHTML = ''; mvShown = []; ovSig = '';
  ['#invite', '#drawBtn', '#resign', '#rematch', '#drawbox'].forEach((x) => $(x).classList.add('hidden'));
  boardFlip = null; buildBoard(false);                  // empty squares right away
  $('#arrows').innerHTML = ''; ovSig = '';
}
function stopGame() {
  camLeave();
  const live = gameCode && !isBot() && !isArchive() && view === 'game' && snap && snap.code === gameCode && snap.status && !snap.status.over && (snap.you === 'w' || snap.you === 'b');
  vcLeave(); resetAnalysis(); leaveArchive(); hideChatToast(); $('#over').classList.add('hidden'); $('#promo').classList.add('hidden');   // leaving the game: its result panel goes too
  pollGen++; clearTimeout(gameTimer); clearInterval(clockTimer); gameTimer = null; clockTimer = null; botLeave();
  rtRoomLive = false;
  if (live && rtRoomOff) watchAway(gameCode, (snap.players[snap.you === 'w' ? 'b' : 'w'] || {}).name); else roomUnsubscribe();
}
// ----- the room's live channel. Handlers are swappable so that leaving a game still in progress keeps listening for its chat -----
let roomH = {}, roomSubCode = null, roomConn = false, awayGame = null;
function roomSubscribe(code) {
  if (rtRoomOff && roomSubCode === code) return false;      // already subscribed (kept while away)
  const h = roomH; roomUnsubscribe(); roomH = h;             // keep the handlers the caller just set (enterGame): wiping them dropped every pushed move
  roomSubCode = code;
  const call = (k) => (p) => roomH[k] && roomH[k](p);
  rtRoomOff = rtSubscribe('room:' + code, { m: call('m'), s: call('s'), c: call('c'), r: call('r') }, (ok) => { roomConn = ok; if (roomH.st) roomH.st(ok); });
  return true;
}
function roomUnsubscribe() { if (rtRoomOff) rtRoomOff(); rtRoomOff = null; roomSubCode = null; roomConn = false; roomH = {}; awayGame = null; }
// away from a live game (lobby, coach, profile…): a pop-up when the opponent chats or moves; stop once the game is over
function watchAway(code, name) {
  const opp = name || 'Your opponent';
  awayGame = { code, opp, t: null, wait: !name };   // wait: nobody has joined it yet
  roomH = {
    c: (m) => { if (awayGame && m && m.n !== user.name && !m.sys) { sfx('move'); chatToast(m, code); } },
    m: (ev) => { if (!awayGame) return; if (ev.e) return checkAway(code); turnAlert(awayGame.opp, code); },   // you're away, so the move is theirs
    s: () => { clearTimeout(awayGame && awayGame.t); if (awayGame) awayGame.t = setTimeout(() => checkAway(code), 1500); },
  };
}
async function checkAway(code) {
  const r = await api('sync', { code, v: null });
  if (!awayGame || awayGame.code !== code || view === 'game') return;
  const f = r.full, o = f && f.players && (f.players[f.you === 'w' ? 'b' : 'w'] || {}).name;
  if (awayGame.wait && o && !f.status.over) { awayGame.wait = false; awayGame.opp = o; sfx('challenge'); return showToast('♟', `<span class="ct-n">${esc(o)}</span> <span class="ct-t">joined your game</span>`, 'Tap to go to your game', code); }
  if (f && f.status && f.status.over) {
    roomUnsubscribe();
    const st = f.status, won = st.result === f.you, by = esc(st.reason);
    if (f.you === 'w' || f.you === 'b') { sfx('end'); showToast(st.result === 'draw' ? '½' : won ? '🏆' : '♟', `<span class="ct-n">${st.result === 'draw' ? 'Draw' : won ? 'You won' : 'You lost'}</span> <span class="ct-t">against ${esc(o || 'your opponent')} (${by})</span>`, 'Tap to see the result', code); }
    return;
  }
  if (r.status === 404) return roomUnsubscribe();                        // a network blip keeps watching
  const them = f && (f.you === 'w' ? 'b' : 'w'), ask = !f || f.status.over ? '' : f.drawOffer === them ? 'offers a draw' : f.pauseReq === them && !f.paused ? 'wants to pause the game' : '';
  if (ask && awayGame.ask !== ask) { sfx('challenge'); showToast(ask === 'offers a draw' ? '½' : '⏸', `<span class="ct-n">${esc(o)}</span> <span class="ct-t">${ask}</span>`, 'Tap to answer in your game', code); }
  if (f) awayGame.ask = ask;
}
$('#leave').onclick = () => (isArchive() && archive.back === 'records' ? enterRecords() : isArchive() && archive.back && archive.back.startsWith('match:') ? enterGame(archive.back.slice(6)) : isArchive() && archive.back && archive.back.startsWith('lounge:') ? enterLounge(archive.back.slice(7)) : isArchive() && archive.back && archive.back.startsWith('rivalry:') ? enterRivals(null, { a: archive.back.slice(8).split('~')[0], b: archive.back.slice(8).split('~')[1] }) : isArchive() && archive.back && archive.back.startsWith('rival:') ? enterRivals(archive.back.slice(6) || null) : isArchive() ? enterProfile(archive.back || user.name, { archive: true }) : isCoach() ? enterCoach() : isBot() && botGame.local && botGame.local.back && botGame.local.back.startsWith('lounge:') ? enterLounge(botGame.local.back.slice(7)) : enterLobby());
['#top', '#bottom'].forEach((id) => $(id).addEventListener('click', (e) => { const n = e.target.closest('.plink'); if (n && n.dataset.name) enterProfile(n.dataset.name); }));
$('#copyCode').onclick = () => copy(gameCode, '#copyCode');
$('#copyLink').onclick = () => copy(location.origin + '/?game=' + gameCode, '#copyLink');
$('#copyClub').onclick = async () => { const r = await api('club_invite'); if (r.ok) copy(`Join ${r.name} on Chess. Sign up with the club code ${r.code}: ${location.origin}/?join=${r.code}`, '#copyClub'); };
$('#cancelGame').onclick = async () => { const r = await api('game_cancel', { code: gameCode }); if (r.ok) enterLobby(); else alert(r.error || 'Could not cancel the game.'); };
$('#copyGuest').onclick = async () => { const r = await api('guest_link', { code: gameCode }); if (!r.ok) return alert(r.error || 'Could not make a guest link.'); copy(location.origin + '/?play=' + r.invite, '#copyGuest'); };
function copy(t, sel) { navigator.clipboard.writeText(t).then(() => { const b = $(sel); if (b.dataset.was) return; b.dataset.was = b.innerHTML; b.textContent = 'Copied!'; setTimeout(() => { b.innerHTML = b.dataset.was; delete b.dataset.was; }, 1200); }); }
$('#resign').onclick = async () => { if (!confirm(isLocal() ? `Resign for ${snap.players[snap.state.turn].name}?` : 'Resign this game?')) return; if (isBot()) return botEnd(botGame.you === 'w' ? 'b' : 'w', 'resignation'); await api('resign', { code: gameCode }); kick(); };
$('#rematch').onclick = async () => {
  if (snap && snap.tour && snap.match && snap.match.done) return enterTours(snap.tour.id);
  if (isBot()) return botRematch(); return rematchPress(); };

const sigOf = (r) => [r.moves.length, r.you, r.status.over, r.present.w, r.present.b, r.rematch.join(), r.players.w && r.players.w.name, r.players.b && r.players.b.name, r.delta && r.delta.w, r.watching, JSON.stringify(r.shut), (r.spec || []).join(), r.drawOffer, !!r.paused, r.pauseReq, (r.resumeReady || []).join(), r.pauseKind, r.pauseBy, JSON.stringify(r.emerg || {}), r.emergAsk ? r.emergAsk.at : 0, r.match ? [r.match.no, r.match.games.length, r.match.done].join(':') : ''].join('|');

// kick() starts a fresh poll right now and retires any older loop, so loops never pile up.
let lastKick = 0, syncNoDelta = false;
let clockOld = false;                                       // the server was out of reach: its clocks may have been corrected since (lib/outage.js), so ask for the whole game
// Connection health, shown only when something is wrong: the heartbeat is slow or failing, or live push is down
const NET = { rtt: [], fails: 0, since: 0 };
function netNote(ok, ms) {
  if (ok) { NET.fails = 0; NET.rtt.push(ms); if (NET.rtt.length > 5) NET.rtt.shift(); } else NET.fails++;
  netPaint();
}
function netPaint() {
  const quiet = $('#netPill'); if (quiet) quiet.style.display = 'none';   // the red connection badge is switched off (the numbers are still tracked)
  return;
  let el = $('#netPill');
  if (!el) { el = document.createElement('div'); el.id = 'netPill'; el.setAttribute('role', 'status'); el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:12px;z-index:60;padding:7px 12px;border-radius:999px;font:700 .8rem system-ui,sans-serif;background:#7a2a1f;color:#fff;box-shadow:0 2px 10px #0006;max-width:92vw;text-align:center'; document.body.appendChild(el); }
  const avg = NET.rtt.length ? Math.round(NET.rtt.reduce((a, b) => a + b, 0) / NET.rtt.length) : 0;
  const pushDown = view === 'game' && !rtRoomLive && snap && !snap.status.over && !isBot() && !isArchive() && Date.now() - NET.since > 6000 && avg > 700;   // push being down alone is not worth a warning: only when it is actually slow
  let msg = '';
  if (view !== 'game') msg = '';
  else if (!navigator.onLine || NET.fails >= 2) msg = '⚠ Connection problem: your device can\'t reach the server. Moves may not go through.';
  else if (avg > 1200) msg = `⚠ Slow connection (${avg} ms to the server). Moves will show up late.`;
  else if (pushDown) msg = `⚠ Live updates are off (${RTC.mode === 'none' ? 'not set up on the server' : 'reconnecting'}): the board refreshes slower, ${avg} ms to the server.`;
  // shown when the problem starts, then tucked away after 8s (tap to dismiss); it comes back if the problem changes
  if (msg !== NET.msg) { NET.msg = msg; NET.hideAt = msg ? Date.now() + 8000 : 0; clearTimeout(NET.hideT); if (msg) NET.hideT = setTimeout(netPaint, 8100); }
  el.onclick = () => { NET.hideAt = 1; el.style.display = 'none'; };
  el.textContent = msg; el.style.display = msg && Date.now() < NET.hideAt ? '' : 'none';
}
window.addEventListener('online', netPaint); window.addEventListener('offline', netPaint);
// a move update leaves out fields at their usual empty value and the ones fixed for the game (tailOf in lib/app.js); same list there
const LEAN = '{"delayed":0,"fw":null,"fp":null,"delta":null,"rematch":[],"rematchSeries":null,"drawOffer":null,"watching":0,"shut":null,"spec":[],"ratings":null,"unrated":false,"endedAt":null,"paused":false,"pauseReq":null,"resumeReady":[],"resumeAge":{},"pauseKind":null,"pauseBy":null,"pausedFor":0,"emerg":{},"emergAsk":null,"match":null,"arma":false,"tour":null,"ck":null}';
const LP = { ok: null, ctl: null };                         // long-poll heartbeats (see pollGame)
function kick() { if (isBot() || isArchive()) return; lastKick = Date.now(); pollGen++; clearTimeout(gameTimer); pollGame(pollGen); }
async function pollGame(gen) {
  if (view !== 'game' || gen !== pollGen) return;
  // heartbeat: send the version we have; the server answers with ~30 bytes unless something changed
  const t0 = performance.now();
  const have = snap && !pending && snap.code === gameCode && !syncNoDelta && snap.hist && snap.hist.length === snap.moves.length && snap.hist.length ? snap : null;
  const lh = have && have.hist[have.hist.length - 1];
  // no live updates: the server can hold an up-to-date heartbeat open until something changes (w, at most 5 s), which
  // replaces asking every 0.5-1 s. It says so (lp); a server that can't wait answers at once and we poll as before.
  const v = snap && !pending && !clockOld ? snap.v || 0 : null, wait = !rtRoomLive && v != null && LP.ok !== false && !document.hidden;
  if (LP.ctl) LP.ctl.abort();                              // a newer heartbeat replaces one still waiting
  const ctl = LP.ctl = wait ? new AbortController() : null;
  const r = await api('sync', { code: gameCode, v, ...(have ? { n: have.hist.length, lm: `${lh.from},${lh.to},${lh.promo || ''}`, sa: have.startedAt || 0, ns: 1, ld: 1 } : {}), ...(wait ? { w: 1 } : {}) }, wait ? { timeout: 9000, signal: ctl.signal } : null);
  if (LP.ctl === ctl) LP.ctl = null;
  if (view !== 'game' || gen !== pollGen) return;
  if (wait && r.ok && !r.full) LP.ok = !!r.lp;                 // learnt once: this server waits (or doesn't)
  if (r.ok && r.full && r.full.from) {                // only the moves after the ones we have (see tailOf in lib/app.js)
    const f = r.full, base = snap && snap.code === f.code && snap.hist && snap.hist.length >= f.from ? snap : null;
    const state = base && !f.state ? playOn(base.state, base.hist.length === f.from ? f.hist : null, f.sk) : f.state;   // no position sent: play the new moves on mine
    if (!base || !state) { syncNoDelta = true; gameTimer = setTimeout(() => pollGame(gen), 0); return; }   // can't rebuild it: ask for everything
    r.full = { ...(f.ld ? { ...JSON.parse(LEAN), you: base.you, tc: base.tc, cat: base.cat, startedAt: base.startedAt } : {}), ...f, state, moves: base.moves.slice(0, f.from).concat(f.moves), hist: base.hist.slice(0, f.from).concat(f.hist) };
    delete r.full.from; delete r.full.sk; delete r.full.ld;
  }
  syncNoDelta = false;
  if (noAnswer(r)) clockOld = true; else if (r.ok && r.full && !pending) clockOld = false;
  if (!r.lp) netNote(r.ok || (r.status && r.status < 500), Math.round(performance.now() - t0));   // a held heartbeat's time is not the network's
  let delay = 1500;
  if (r.ok) {
    if (r.full) {
      const f = r.full;
      if (pending && !sending && Date.now() - pending.t > 5000) pending = null;   // while it is still being sent, my move stays on the board
      if (pending && (f.moves.length >= pending.expect || f.status.over)) pending = null;
      const stale = snap && snap.code === f.code && (f.v || 0) < (snap.v || 0);   // a live update already brought something newer
      if (!stale && !(pending && f.moves.length < pending.expect)) applySnapshot(f);   // ignore a state that predates my move
      paintPendingMove();
    } else if (snap) patchSnap({ present: { w: !!r.p[0], b: !!r.p[1] }, watching: r.n, ...(r.spec ? { spec: r.spec } : {}) });
    const s0 = r.full || snap, mine = s0 && (s0.you === 'w' || s0.you === 'b');
    delay = rtRoomLive ? (s0 && s0.status.over ? 8000 : 4000)                   // push is healthy: light heartbeat only
      : !s0 || s0.status.over ? 2500 : mine && s0.state.turn !== s0.you ? (premoves.length ? 250 : 500) : 1000;   // push is down: recover fast
    if (r.lp && !rtRoomLive) delay = 30;                       // the server already waited: ask again right away
    if (document.hidden) delay = Math.max(delay, 2500);
    if (r.c && Date.now() - gchatLoad > 1500 && gchatMissing(r.c)) loadGameChat(gameCode);   // a chat message never arrived: fetch it
  } else if ((r.status === 404 || r.status === 401) && !noAnswer(r)) { return enterLobby(); }   // not the host's own "not found" page while the server restarts
  gameTimer = setTimeout(() => pollGame(gen), delay);
}
// the position after playing these moves on st, if it matches the server's fingerprint sk (stateKey in lib/app.js); else null
function playOn(st, hist, sk) {
  if (!st || !hist || !sk) return null;
  try {
    for (const h of hist) { const m = Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || null) === (h.promo || null)); if (!m) return null; st = Chess.apply(st, m); }
  } catch { return null; }
  return stateKey(st) === sk ? st : null;
}
function stateKey(st) {
  const c = st.castle || {}, t = st.board.map((p) => p || '-').join(',') + '|' + st.turn + '|' + ['wK', 'wQ', 'bK', 'bQ'].map((k) => (c[k] ? 1 : 0)).join('') + '|' + (st.ep == null ? '' : st.ep) + '|' + (st.half || 0) + '|' + (st.full || 1);
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
// small changes (presence, spectators) without touching clocks or the board
function patchSnap(p) { snap = { ...snap, ...p }; const s = sigOf(snap); if (s !== sig) { sig = s; render(); } }
function applySnapshot(r) {
  if (r && r.players && !r.local && r.anon !== true) ['w', 'b'].forEach((c) => r.players[c] && !r.players[c].bot && r.players[c].name !== 'Computer' && knownName(r.players[c].name, true));
  snap = r; snapAt = Date.now();
  const s = sigOf(r);
  if (s === sig) return;
  if (!sig || sig.split('|')[1] !== r.you) { selected = null; legal = []; }
  else if (selected !== null && sig.split('|')[0] !== String(r.moves.length)) {
    // a piece picked up while waiting (usually for a premove) stays picked when the opponent's move lands: its targets
    // are worked out again for the new position, so the next click plays it instead of being ignored
    const p = !r.status.over && (r.you === 'w' || r.you === 'b') ? actBoard()[selected] : null;
    if (p && p[0] === r.you) legal = movesFor(r, selected); else { selected = null; legal = []; }
  }
  sig = s; afterSnapshot(r);
  if (r.status.over) { premoves = []; if (CAM.on) { camStop(); camNote('The game is over: your camera was turned off.'); } }
  paintCamTab();
  // online, a queued premove that can go now is sent before this position is drawn: its own move redraws the board
  if (!isBot() && premoveReady() && runPremove()) return;
  render();
  queueMicrotask(runPremove);   // after the caller has finished reacting to this position
}
function fmt(ms) {
  if (ms == null) return '';
  if (ms < 10000) return (ms / 1000).toFixed(1);
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
// ----- clock reminder: a sound and a flash when your clock drops below the time you chose (Board & pieces) -----
const LT_OPTS = [[5, '5 s'], [10, '10 s'], [20, '20 s'], [30, '30 s'], [60, '1 min'], [120, '2 min'], [300, '5 min']];
const LT = { key: null, armed: {} };
// the reminders you picked, largest first (older saves kept one number in SKIN.lowTime)
const ltMarks = () => (Array.isArray(SKIN.lowTimes) ? SKIN.lowTimes : SKIN.lowTime ? [SKIN.lowTime] : []).filter((x) => x > 0).sort((a, b) => b - a);
const ltLabel = (secs) => (secs < 60 ? secs + ' seconds' : secs === 60 ? '1 minute' : secs / 60 + ' minutes');
function paintLowTime() {
  const on = ltMarks();
  setHTML($('#ltPick'), `<button class="${on.length ? '' : 'on'}" data-lt="0">Off</button>` + LT_OPTS.map(([v, l]) => `<button class="${on.includes(v) ? 'on' : ''}" data-lt="${v}" aria-pressed="${on.includes(v)}">${l}</button>`).join(''));
}
$('#ltPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-lt]'); if (!b) return;
  const v = +b.dataset.lt, on = new Set(ltMarks());
  if (!v) on.clear(); else if (on.has(v)) on.delete(v); else on.add(v);
  SKIN.lowTimes = [...on].sort((a, c) => c - a); delete SKIN.lowTime;
  try { localStorage.setItem('chess:skin', JSON.stringify(SKIN)); } catch {}
  paintLowTime(); if (v && on.has(v)) preview('lowtime');
});
function lowTimeCheck(age) {
  const marks = ltMarks(), you = snap.you;
  if (!marks.length || (you !== 'w' && you !== 'b') || snap.status.over || isArchive() || isLocal()) return;
  const key = gameCode + '|' + (snap.startedAt || '');
  if (LT.key !== key) { LT.key = key; LT.armed = {}; }
  const ms = Math.max(0, snap.clock[you] - (snap.clock.running === you ? age : 0));
  for (const m of marks) if (ms > m * 1000) LT.armed[m] = true;            // above a mark: ready (again, after an increment)
  if (snap.clock.running !== you || ms <= 0) return;
  const hit = marks.filter((m) => ms <= m * 1000 && LT.armed[m]);          // marks crossed since the last check
  if (!hit.length) return;
  hit.forEach((m) => { LT.armed[m] = false; });                            // several at once (a long think): one reminder, for the lowest
  const secs = hit[hit.length - 1];
  sfx('lowtime');
  const el = document.querySelector(`.clock[data-c="${you}"]`);
  if (el) { el.classList.remove('remind'); void el.offsetWidth; el.classList.add('remind'); setTimeout(() => el.classList.remove('remind'), 1600); }
  if (document.hidden && window.Notification && Notification.permission === 'granted') {
    try { new Notification(`${ltLabel(secs)} left on your clock`, { body: "It's your move.", tag: 'chess-lowtime-' + gameCode }); } catch {}
  }
}
let playBeat = 0;
// replaying a finished game: both clocks as they stood after `ply` moves (from the clock recorded after each move)
let pauseAsked = null;   // the game I asked to pause, to say so if the answer is no
function clockAt(ply) {
  const ck = snap && snap.ck, tc = snap && snap.tc;
  if (!ck || !tc || ply == null || ply > ck.length) return null;
  const at = (c) => { for (let i = ply - 1; i >= 0; i--) if ((i % 2 === 0) === (c === 'w')) return ck[i]; return tc.base * 1000; };
  return { w: at('w'), b: at('b'), running: null };
}
function drawClocks() {
  if (!snap || !snap.clock) return;
  const rc = !snap.status.over ? null : viewPly === null ? { w: snap.clock.w, b: snap.clock.b } : clockAt(viewPly);   // the end shows what was really left
  if (rc && playBeat && !isArchive()) { playBeat = 0; try { localStorage.removeItem('chess:playing'); } catch {} }   // over: the engines may start at once
  if (rc) {                                                                 // a finished game: the clock replays with the moves
    for (const c of ['w', 'b']) { const el = document.querySelector(`.clock[data-c="${c}"]`); if (!el) continue; setText(el, fmt(rc[c])); if (el.className !== 'clock') el.className = 'clock'; }
    return;
  }
  const age = Date.now() - snapAt;
  lowTimeCheck(age);
  if ((snap.you === 'w' || snap.you === 'b') && !snap.status.over && !isArchive() && !isLocal() && Date.now() - playBeat > 3000) {   // tell engine tabs (study chat, analysis) to pause
    playBeat = Date.now(); try { localStorage.setItem('chess:playing', JSON.stringify({ at: playBeat })); } catch {}
  }
  for (const c of ['w', 'b']) {
    const el = document.querySelector(`.clock[data-c="${c}"]`);
    if (!el || (document.hidden && el.textContent)) continue;           // hidden tab: nothing to paint (time is recomputed on return)
    const running = snap.clock.running === c;
    const ms = Math.max(0, snap.clock[c] - (running ? age : 0));
    setText(el, fmt(ms));
    const cls = 'clock' + (running ? ' active' : '') + (running && ms < 10000 ? ' low' : '');
    if (el.className !== cls) el.className = cls;
  }
}

function viewInfo() {
  const hist = snap.hist || [];
  const H = buildStates(hist);
  if (H.states.length !== hist.length + 1 || (viewPly !== null && viewPly >= hist.length)) viewPly = null;
  const live = viewPly === null;
  return { H, live, state: live ? snap.state : H.states[viewPly], last: live ? snap.last : viewPly > 0 ? hist[viewPly - 1] : null, upto: live ? hist.length : viewPly };
}

// the notice laid over the board when the fair-play check noticed something in this game (shown to both players)
const FW_SEEN = new Set();
function paintFw() {
  const old = $('#fwSheet'), fw = snap && snap.fw && gameCode !== 'BOT' && gameCode !== 'ARCHIVE' ? snap.fw : null, key = fw ? gameCode + '|' + fw.at : '';
  if (!fw || FW_SEEN.has(key)) { if (old) old.remove(); return; }
  if (old && old.dataset.k === key) return;
  if (old) old.remove();
  const me = fw.by === (user && user.name), side = snap.you === 'w' || snap.you === 'b';
  const title = me ? 'Fair-play check' : 'Fair-play notice';
  const text = me ? 'Our fair-play check noticed something unusual on your screen during this game. It has been recorded for the admins to review. The game goes on. If you are using an engine or any outside help, stop now.'
    : `Our fair-play check noticed something unusual on ${esc(fw.by)}'s screen. The admins will take a look. The game goes on${side ? ', and you can keep playing' : ''}.`;
  const o = document.createElement('div'); o.id = 'fwSheet'; o.dataset.k = key; o.setAttribute('role', 'alertdialog'); o.setAttribute('aria-label', title);
  o.style.cssText = 'position:absolute;inset:0;z-index:6;background:#000b;display:flex;align-items:center;justify-content:center;padding:14px;text-align:center';
  o.innerHTML = `<div style="max-width:340px"><div style="font-size:1.25rem;font-weight:800;margin-bottom:8px">⚠ ${title}</div><div style="font-weight:600;line-height:1.4">${text}</div><button class="primary" id="fwOk" style="margin-top:14px;min-width:120px">OK</button></div>`;
  $('#boardwrap').appendChild(o);
  o.querySelector('#fwOk').onclick = () => { FW_SEEN.add(key); o.remove(); };
}
function render() {
  const { status, present, moves, players, you } = snap;
  const { H, live, state, upto } = viewInfo();
  const flip = (snap.pov || you) === 'b';
  const mine = you === 'w' || you === 'b';
  paintWcGame();
  paintBoard();
  paintFw();
  paintShut();
  drawOverlay();

  const VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9 };
  const takenBy = { w: [], b: [] };
  for (let i = 1; i <= upto; i++) { const cp = H.caps[i]; if (cp) takenBy[cp[0] === 'b' ? 'w' : 'b'].push(cp); }
  for (const c of ['w', 'b']) takenBy[c].sort((a, b) => VAL[b[1]] - VAL[a[1]]);
  const mat = { w: 0, b: 0 };
  for (const pc of state.board) if (pc && pc[1] !== 'K') mat[pc[0]] += VAL[pc[1]];
  const anonBar = (c) => {
    const clock = snap.clock ? `<span class="clock" data-c="${c}"></span>` : '';
    const lead = mat[c] - mat[c === 'w' ? 'b' : 'w'];
    const capt = takenBy[c].map((pc) => `<img src="${PIECE_CDN}${pc}.svg" alt="" ${pieceFallback(pc)}>`).join('') + (lead > 0 ? `<span class="adv">+${lead}</span>` : '');
    return `<span class="avatar ${c} anon" aria-hidden="true"><span class="dot ${present[c] ? 'on' : ''}"></span></span>
      <span class="pcol"><span class="pinfo"><span class="pname">${c === 'w' ? 'White' : 'Black'}</span>${snap.you === c ? '<span class="youtag">you</span>' : '<span class="anontag">Anonymous</span>'}</span><span class="capt">${capt}</span></span>${clock}`;
  };
  const bar = (c) => {
    if (snap.anon === true) return anonBar(c);
    const p = players[c];
    const d = snap.delta ? snap.delta[c] : null;
    const dtxt = d == null ? '' : ` <span class="delta ${d >= 0 ? 'pos' : 'neg'}">${d >= 0 ? '+' : ''}${d}</span>`;
    const clock = snap.clock ? `<span class="clock" data-c="${c}"></span>` : '';
    const name = p ? esc(p.name) : '<span class="muted">Waiting for opponent…</span>';
    const you = p && !p.local && p.name === user.name ? '<span class="youtag">you</span>' : '';
    const lead = mat[c] - mat[c === 'w' ? 'b' : 'w'];
    const capt = takenBy[c].map((pc) => `<img src="${PIECE_CDN}${pc}.svg" alt="" ${pieceFallback(pc)}>`).join('') + (lead > 0 ? `<span class="adv">+${lead}</span>` : '');
    return `<span class="avatar ${c}"${p && !p.bot && p.name !== 'Computer' && !p.local ? ` data-avn="${esc(p.name)}" data-avp="52"` : ''}>${p ? esc(p.name[0].toUpperCase()) : '?'}${p && !p.bot && p.name !== 'Computer' && !p.local ? avImg(p.name, 52, true) : ''}<span class="dot ${present[c] ? 'on' : ''}" title="${present[c] ? 'online' : 'offline'}"></span></span>
      <span class="pcol"><span class="pinfo"><span class="pname ${p && p.name !== 'Computer' && !p.local && !p.bot ? 'plink' : ''}" data-name="${p ? esc(p.name) : ''}">${name}</span>${p ? ` <span class="prating">(${p.elo}${p.prov ? '?' : ''})</span>` : ''}${you}${dtxt}</span><span class="capt">${capt}</span></span>${clock}`;
  };
  if (snap.anon === true && !$('#gchat').classList.contains('hidden')) { camLeave(); hideGameChat(); }               // no chat or camera until the reveal
  else if (snap.anon === 'revealed' && !isArchive() && $('#gchat').classList.contains('hidden')) openGameChat(gameCode);
  setHTML($('#top'), bar(flip ? 'w' : 'b'));
  setHTML($('#bottom'), bar(flip ? 'b' : 'w'));
  drawClocks();

  let t, s = '';
  if (status.over) {
    const winner = status.result;
    t = winner === 'draw' ? `Draw — ${status.reason}` : `${winner === 'w' ? 'White' : 'Black'} wins by ${status.reason}`;
    if (mine && winner !== 'draw') t = winner === you ? `You win! (${status.reason})` : `You lose (${status.reason})`;
    if (snap.delta && mine) s = !snap.delta[you] ? 'Rating unchanged' : `Rating ${snap.delta[you] >= 0 ? '+' : ''}${snap.delta[you]}`;
  } else if (!players.w || !players.b) {
    t = 'Waiting for your friend…'; s = user && user.guest ? 'Send them the link' : `Share the code ${gameCode} · ${tcLabel(snap.tc)}`;
  } else if (!mine) {
    t = `${state.turn === 'w' ? 'White' : 'Black'} to move`; s = 'You are spectating';
  } else {
    t = state.turn === you ? 'Your move' : (isBot() ? (botGame.coach ? (botGame.coach.wait ? 'Paused · read the coach\'s tip' : 'Coach is thinking…') : botGame.clone ? `${cloneLabel(botGame.clone.name)} is thinking…` : 'Computer is thinking…') : "Opponent's move");
    s = status.check ? 'Check!' : (isBot() ? (botGame.coach ? 'Coach game · ' : botGame.clone ? Style.DIFF[botGame.clone.diff].label + ' · ' : BOT_LEVELS[botGame.level].name + ' · ') : '') + tcLabel(snap.tc);
  }
  if (isLocal()) {
    const nm = (c) => players[c].name;
    if (status.over) t = status.result === 'draw' ? `Draw · ${status.reason}` : `${nm(status.result)} wins by ${status.reason}`;
    else { const c = state.turn === 'w' ? 'White' : 'Black'; t = nm(state.turn) === c ? `${c} to move` : `${nm(state.turn)} to move (${c})`; s = (status.check ? 'Check! · ' : '') + 'Pass & play · ' + tcLabel(snap.tc); }
  }
  const oppC = you === 'w' ? 'b' : 'w';
  const oppMoved = moves.length >= (oppC === 'w' ? 1 : 2);
  if (snap.tour && mine && !status.over && !oppMoved && players.w && players.b && !present[oppC]) {   // tournament waiting room
    t = `Waiting for ${players[oppC].name}…`;
    s = `They've been sent a notification. ${you === 'w' ? (moves.length ? 'Your move is in; the clocks start once they reply.' : 'You play White: you can move now or wait for them.') : 'They play White and will move first.'}`;
  }
  const specWait = !mine && !isArchive() && !isLocal() && !status.over && moves.length < 2 && players.w && players.b && !(present.w && present.b) ? ['w', 'b'].filter((c) => !present[c]).map((c) => players[c].name) : null;
  if (specWait) {   // spectating a game that hasn't really started (e.g. a tournament match whose players haven't both arrived)
    t = `Waiting for ${specWait.join(' and ')} to join…`;
    s = "They haven't opened the game yet; it starts once both players have moved · You are spectating";
  }
  if (snap.paused && !status.over) { t = 'Game paused'; s = snap.pauseKind === 'emerg' ? (snap.pauseBy === snap.you ? 'Emergency pause: press I\'m back to continue' : `Emergency pause: the game goes on when ${mine ? 'your opponent' : (players[snap.pauseBy] || {}).name || 'the player'} is back`) : 'Both players must press Resume to continue'; }
  if (!live) { t = (mine && !status.over && !snap.paused && state.turn === you ? 'Your move · ' : '') + `Looking back at ${viewPly ? moveNo(viewPly).toLowerCase() : 'the start'}`; s = `${mine && !status.over ? 'Click the board' : 'Use the arrows below'}, or press End, to return to the ${status.over ? 'final position' : 'game'}`; }
  if (isArchive()) {
    const n = (snap.hist || []).length;
    if (!live) t = viewPly ? moveNo(viewPly) : 'Starting position';
    const res = status.result === 'draw' ? `Draw by ${status.reason}` : `${players[status.result].name} won by ${status.reason}`;
    s = `${live ? '' : res + ' · '}${CAT_NAME[snap.cat] || ''} · ${tcLabel(snap.tc)} · ${snap.unrated ? 'unrated · ' : ''}${fmtWhen(snap.endedAt)}`;
  }
  if (snap.watching) s += (s ? ' · ' : '') + snap.watching + ' watching';
  setText($('#status'), t); setText($('#sub'), s);

  $('#invite').classList.toggle('hidden', !!(players.w && players.b));
  $('#resign').classList.toggle('hidden', !mine || status.over || !players.w || !players.b);
  const rm = $('#rematch');
  rm.classList.toggle('hidden', !mine || !status.over || isArchive());
  const asked = snap.rematch.includes(you);
  setText(rm, nextLabel(snap));
  { const off = asked && !canUnask(snap); if (rm.disabled !== off) rm.disabled = off; }

  const bothIn = !!(players.w && players.b);
  const canDraw = mine && !status.over && bothIn && moves.length >= 2 && (!isBot() || isLocal());
  const db = $('#drawBtn');
  db.classList.toggle('hidden', !canDraw);
  const offered = snap.drawOffer === you;
  if (drawAsked && drawAsked.code === gameCode && moves.length >= drawAsked.n && !offered && !status.over && !isBot() && mine) showToast('½', 'Your draw offer was declined', '');
  drawAsked = offered ? { code: gameCode, n: moves.length } : null;
  if (db.disabled !== (snap.drawOffer === you)) db.disabled = snap.drawOffer === you;
  setText(db, isLocal() ? 'Draw' : snap.drawOffer === you ? 'Draw offered' : 'Offer draw');
  // mutual pause
  const canPause = mine && !status.over && bothIn && !isBot();
  const pb = $('#pauseBtn'), reqMine = snap.pauseReq === you;
  pb.classList.toggle('hidden', !canPause || !!snap.paused);
  setText(pb, reqMine ? 'Cancel pause request' : 'Pause');
  if (pauseAsked === gameCode && !reqMine && !snap.paused && canPause) showToast('⏸', 'Your pause request was declined', '');
  pauseAsked = reqMine ? gameCode : null;
  $('#pausebox').classList.toggle('hidden', !(canPause && !snap.paused && snap.pauseReq && snap.pauseReq !== you));
  $('#pausedOv').classList.toggle('hidden', !snap.paused);
  $('#boardwrap').classList.toggle('paused', !!snap.paused);
  $('#game').classList.toggle('epaused', !!snap.paused && snap.pauseKind === 'emerg' && !status.over);
  const eb = $('#emergBtn'), emergUsed = !!(snap.emerg || {})[you];
  eb.classList.toggle('hidden', !canPause || !!snap.paused || emergUsed);
  if (snap.paused && snap.pauseKind === 'emerg') {                      // an emergency pause: only the player who took it ends it
    const mineP = snap.pauseBy === you, rb = $('#resumeBtn'), who = snap.players[snap.pauseBy];
    rb.classList.toggle('hidden', !mine || !mineP);
    if (rb.disabled) rb.disabled = false;
    setText(rb, "I'm back");
    setText($('#pausedTxt'), mineP ? 'Emergency pause. Clocks are stopped for up to 10 minutes.' : `${who && !snap.anon ? who.name : 'Your opponent'} took an emergency pause. Clocks are stopped until they are back, 10 minutes at most.`);
    EP.awayAt = snapAt - (snap.pausedFor || 0);
    let aw = $('#pausedAway');
    if (!mineP && !aw) { aw = Object.assign(document.createElement('span'), { id: 'pausedAway', className: 'away' }); $('#pausedTxt').after(aw); }
    if (aw) aw.classList.toggle('hidden', mineP);   // (10 minutes: EMERG_MAX in lib/app.js)
  } else if (snap.paused) {
    $('#resumeBtn').classList.toggle('hidden', !mine);
    paintResume();
  }
  { const aw = $('#pausedAway'); if (aw && !(snap.paused && snap.pauseKind === 'emerg')) aw.classList.add('hidden'); }
  const ask = mine && snap.emergAsk;                                    // after their emergency pause: was it a real need?
  $('#emergRev').classList.toggle('hidden', !ask);
  if (ask && EP.ask !== ask.at) { EP.ask = ask.at; $('#emergRepForm').classList.add('hidden'); $('#emergRevAsk').classList.remove('hidden'); $('#emergNote').value = ''; }
  if (ask) {
    const sec = Math.round(ask.dur / 1000), d = sec < 60 ? `${sec} s` : `${Math.floor(sec / 60)} min ${sec % 60} s`;
    setText($('#emergRevTxt'), `${ask.name} took an emergency pause for ${d}${ask.turn === ask.by ? ', on their own move' : ''}. Was it a real need?`);
  }
  $('#anBtn').classList.toggle('hidden', !status.over || !(snap.hist || []).length);
  const incoming = canDraw && snap.drawOffer && snap.drawOffer !== you;
  $('#drawbox').classList.toggle('hidden', !incoming);
  if (incoming) { const o = snap.players[you === 'w' ? 'b' : 'w']; setText($('#drawtxt'), `${o ? o.name : 'Your opponent'} offers a draw.`); }
  updateOver();
  paintMatch();

  // the side I play, beside the status. The status already says whose move it is, so only a replay adds where it is.
  const cb = $('#colorbar'), side = you === 'w' ? 'White' : 'Black';
  const cbCls = (mine ? you : 's') + (mine && !isArchive() && !status.over && bothIn && snap.state.turn === you ? ' myturn' : '');
  if (cb.className !== cbCls) cb.className = cbCls;
  setHTML($('#cbIcon'), mine ? `<img src="${PIECE_CDN}${you}K.svg" alt="" ${pieceFallback(you + 'K')}>` : '');
  setHTML($('#cbText'), isLocal() ? '' : isArchive() && !mine ? 'Replay' : mine ? `${status.over || isArchive() ? 'You played' : 'You are playing'} <b>${side}</b>` : '');
  setText($('#cbTurn'), !isArchive() ? '' : archive.note && archive.noteAt != null && upto === Math.min(archive.noteAt, (snap.hist || []).length) ? archive.note : live ? 'Final position' : `Move ${Math.ceil(upto / 2)} of ${Math.ceil((snap.hist || []).length / 2)}`);

  renderMoves(moves, upto, live);
  paintOpening(H, upto);
  paintPendingMove();
  paintAnnotations(); paintReviewComment(upto);
  if (AN.key && AN.n) paintAnalysis();
  paintBadge(false); paintEval(state, flip);
  if (!isBot() && !isArchive()) paintCall();
  setText($('#leave').lastChild, isArchive() ? (archive.study ? ' Back to room' : archive.back === 'records' ? ' Back to Hall of Fame' : archive.match ? (archive.match.live ? ' Back to live game' : ' Back to the match') : ' Back to games') : ' Lobby');
  paintReplay();
}
function paintPendingMove() {
  const ml = $('#moves'), cells = ml.querySelectorAll('.mv:not(.ph)'), lastCell = cells[cells.length - 1];
  const p = ml.querySelector('.mv.pending'); if (p && p !== lastCell) p.classList.remove('pending');
  if (lastCell) lastCell.classList.toggle('pending', !!pending);
}

// DOM helpers: only write when the content actually changes
function setText(el, t) { if (el.textContent !== t) el.textContent = t; }
function setHTML(el, h) { if (el._h !== h) { el._h = h; el.innerHTML = h; } }
// move list: append the new move instead of rebuilding the whole list
let mvShown = [];
function renderMoves(moves, upto, live) {
  const ml = $('#moves');
  let same = mvShown.length <= moves.length;
  for (let i = 0; same && i < mvShown.length; i++) if (mvShown[i] !== moves[i]) same = false;
  if (!same) { ml.innerHTML = ''; mvShown = []; }
  const added = moves.length > mvShown.length;
  for (let i = mvShown.length; i < moves.length; i++) {
    if (i % 2 === 0) ml.insertAdjacentHTML('beforeend', `<span class="n">${i / 2 + 1}.</span><span class="mv" data-ply="${i + 1}">${moves[i]}</span><span class="mv ph" data-ply="${i + 2}"></span>`);
    else { const ph = ml.lastElementChild; ph.textContent = moves[i]; ph.classList.remove('ph'); }
    mvShown.push(moves[i]);
  }
  const prev = ml.querySelector('.cur'), want = upto ? ml.querySelector(`.mv[data-ply="${upto}"]:not(.ph)`) : null;
  if (prev !== want) { if (prev) prev.classList.remove('cur'); if (want) want.classList.add('cur'); }
  if (live) { if (added || prev !== want) ml.scrollTop = ml.scrollHeight; } else if (want) want.scrollIntoView({ block: 'nearest' });
}

// Premoves: on the opponent's turn moves are queued (chess.com style) and played one per turn when it comes back to me.
// Queued moves are shown already made on a "premove board"; each is checked for legality only when it is played.
let premoves = [], arrows = [], marks = [], rdrag = null;
const MAX_PREMOVES = 10;                                   // how far ahead a player can plan
const premoveTurn = () => !!snap && snap.state.turn !== snap.you;
// the board as it will look once every queued premove has been played (opponent replies unknown)
function premoveBoard() {
  const board = snap.state.board.slice();
  for (const m of premoves) {
    const p = board[m.from];
    if (!p || p[0] !== snap.you) break;                    // the piece was captured: the rest of the queue will be dropped
    board[m.to] = m.promo ? p[0] + m.promo : p; board[m.from] = null;
    if (m.castle === 'K') { board[m.to - 1] = board[m.to + 1]; board[m.to + 1] = null; }
    if (m.castle === 'Q') { board[m.to + 1] = board[m.to - 2]; board[m.to - 2] = null; }
  }
  return board;
}
// squares a piece could go to once the opponent has moved. Opponent pieces may move or be traded off, so a slider
// sees through them and a pawn may capture on either diagonal. Own pieces (on the premove board) stay put and block,
// except one the opponent can capture right now: that square is offered as a recapture (marked `re`).
function premoveTargets(board, sq) {
  const p = board[sq], you = snap.you, out = [];
  if (!p || p[0] !== you) return out;
  const r = sq >> 3, c = sq & 7, t = p[1], ok = (rr, cc) => rr >= 0 && rr < 8 && cc >= 0 && cc < 8;
  const own = (rr, cc) => { const q = board[rr * 8 + cc]; return !!q && q[0] === you; };
  const opp = you === 'w' ? 'b' : 'w';
  const hit = new Set(Chess.legalMoves({ ...snap.state, board, turn: opp, ep: null }).map((m) => m.to));   // squares the opponent can take on
  const add = (rr, cc, x) => {
    if (!ok(rr, cc)) return;
    const to = rr * 8 + cc;
    if (!own(rr, cc)) out.push({ from: sq, to, ...x });
    else if (hit.has(to) && !(x && x.castle) && !(t === 'P' && cc === c)) out.push({ from: sq, to, re: true, ...x });   // pawns only recapture diagonally
  };
  if (t === 'P') {
    const dir = you === 'w' ? -1 : 1, promo = r + dir === (you === 'w' ? 0 : 7) ? { promo: 'Q' } : {};
    add(r + dir, c, promo); add(r + dir, c - 1, promo); add(r + dir, c + 1, promo);
    if (r === (you === 'w' ? 6 : 1) && !own(r + dir, c)) add(r + 2 * dir, c);
  } else if (t === 'N') {
    for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) add(r + dr, c + dc);
  } else if (t === 'K') {
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (dr || dc) add(r + dr, c + dc);
    const home = you === 'w' ? 60 : 4, moved = (q) => premoves.some((m) => m.from === q), free = (a, z) => { for (let q = a; q <= z; q++) if (board[q] && board[q][0] === you) return false; return true; };
    if (sq === home && !moved(home)) {
      if (snap.state.castle[you + 'K'] && board[home + 3] === you + 'R' && !moved(home + 3) && free(home + 1, home + 2)) add(r, c + 2, { castle: 'K' });
      if (snap.state.castle[you + 'Q'] && board[home - 4] === you + 'R' && !moved(home - 4) && free(home - 3, home - 1)) add(r, c - 2, { castle: 'Q' });
    }
  } else {
    const dirs = t === 'B' ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] : t === 'R' ? [[-1, 0], [1, 0], [0, -1], [0, 1]]
      : [[-1, -1], [-1, 1], [1, -1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of dirs) for (let k = 1; ok(r + dr * k, c + dc * k); k++) { add(r + dr * k, c + dc * k); if (own(r + dr * k, c + dc * k)) break; }
  }
  return out;
}
// moves to offer for a picked-up piece: real legal moves on my turn, premove shapes otherwise
const movesFor = (sn, sq) => (sn.state.turn === sn.you ? Chess.legalMoves(sn.state) : premoves.length >= MAX_PREMOVES ? [] : premoveTargets(premoveBoard(), sq));
// the board the player is acting on: the real one on my turn, the premove board otherwise
const actBoard = () => (premoveTurn() && premoves.length ? premoveBoard() : snap.state.board);

// a half-move as the move list numbers it
const moveNo = (ply) => `Move ${Math.ceil(ply / 2)} (${ply % 2 ? 'White' : 'Black'})`;
function clickSquare(sq, dragged) {
  if (snap && viewPly !== null && !snap.status.over && (snap.you === 'w' || snap.you === 'b')) return navTo(null);   // looking back in a game still going: a click returns to it
  if (!snap || snap.status.over || snap.paused || !snap.players.w || !snap.players.b || viewPly !== null) return;
  const { you } = snap;
  if (you !== 'w' && you !== 'b') return;
  const myTurn = !premoveTurn();
  if (selected !== null) {
    const cand = legal.filter((m) => m.from === selected && m.to === sq && (dragged || !m.re));   // a click on my own piece selects it; recaptures are dragged
    if (cand.length) {
      if (!myTurn) {                                             // queue a premove (promotes to a queen)
        const m = cand[0];
        premoves.push({ from: m.from, to: m.to, promo: m.promo, castle: m.castle });
        selected = null; legal = []; drawOverlay(); paintBoard(); return;
      }
      return cand[0].promo ? askPromo(selected, sq) : send(selected, sq);
    }
  }
  const p = actBoard()[sq];
  if (p && p[0] === you && sq !== selected) { selected = sq; legal = movesFor(snap, sq); }
  else {                                                      // a click away first drops the pick, then the queue
    const had = selected;
    selected = null; legal = [];
    if (!myTurn && had === null) clearPremoves();
    paintBoard();
    if (had !== null && myTurn && kingBlocks(had, sq)) rejectMove(had, sq);   // a move the king forbids: say why
    return;
  }
  paintBoard();
}
// Is from→to a move the piece could make, if it didn't leave my king in check? Castling counts when the rights and
// an empty path allow it but the king is in check or would cross an attacked square (pseudoMoves leaves those out).
function kingBlocks(from, to) {
  const st = snap.state, b = st.board, me = snap.you, home = me === 'w' ? 60 : 4;
  if (from === home && b[from] === me + 'K' && Math.abs(to - from) === 2) {
    const k = to > from, path = k ? [home + 1, home + 2] : [home - 1, home - 2, home - 3];
    return !!st.castle[me + (k ? 'K' : 'Q')] && b[k ? home + 3 : home - 4] === me + 'R' && path.every((x) => !b[x]);
  }
  return Chess.pseudoMoves(st).some((m) => m.from === from && m.to === to);
}
// The chess.com "nope": the piece shakes on its square, and when the king is the reason (in check, or pinned) the king
// shakes and its square flashes red.
function shakeSq(sq, flash) {
  const el = sqEls[sq]; if (!el) return;
  const pc = el.querySelector('.piece, .glyph');
  // cleared on a timer, not animationend: with reduced motion the animations never run
  if (pc) { pc.classList.remove('shake'); void pc.offsetWidth; pc.classList.add('shake'); clearTimeout(pc._shk); pc._shk = setTimeout(() => pc.classList.remove('shake'), 400); }
  if (flash) { el.querySelectorAll('.kflash').forEach((x) => x.remove()); const f = document.createElement('span'); f.className = 'kflash'; el.appendChild(f); setTimeout(() => f.remove(), 750); }
}
function rejectMove(from, to) {
  if (!snap) return;
  const king = !premoveTurn() && kingBlocks(from, to);
  shakeSq(from);
  if (king) shakeSq(snap.state.board.indexOf(snap.you + 'K'), true);
  sfx('illegal');
}
function clearPremoves() { if (premoves.length) { premoves = []; drawOverlay(); } }
// Called after every new position: if premoves are queued and it is now my turn, play the first (if still legal).
// An illegal one cancels the whole queue, since the moves after it were planned on top of it.
const premoveReady = () => !!(premoves.length && snap && !snap.status.over && !premoveTurn() && !snap.paused && !(sending && pending));
function runPremove() {
  if (!premoves.length || !snap) return false;
  if (snap.status.over) { clearPremoves(); paintBoard(); return false; }
  if (premoveTurn() || snap.paused) return false;
  if (sending && pending) { setTimeout(runPremove, 20); return false; }
  const pm = premoves.shift();
  const m = Chess.legalMoves(snap.state).find((x) => x.from === pm.from && x.to === pm.to && (x.promo || undefined) === pm.promo);
  if (!m) {                                                // no longer legal: the queue goes, and the piece shakes so it is clear why
    premoves = []; drawOverlay(); paintBoard();
    const p = snap.state.board[pm.from];
    if (p && p[0] === snap.you) shakeSq(pm.from);
    if (Chess.inCheck(snap.state, snap.you)) shakeSq(snap.state.board.indexOf(snap.you + 'K'), true);   // their check is why
    sfx('illegal');
    return false;
  }
  if (!premoves.length) drawOverlay();
  const keep = selected;                                   // a piece picked for the next premove stays picked
  send(pm.from, pm.to, pm.promo);
  if (keep !== null && keep !== pm.from && snap && selected === null && (actBoard()[keep] || '')[0] === snap.you) { selected = keep; legal = movesFor(snap, keep); paintBoard(); }
  return true;
}

// ----- persistent board: squares are built once; a paint only touches what changed -----
const sqEls = new Array(64);
let boardFlip = null;
function buildBoard(flip) {
  const bd = $('#board');
  bd.innerHTML = '';
  boardFlip = flip;
  for (let i = 0; i < 64; i++) {
    const sq = flip ? 63 - i : i, r = sq >> 3, c = sq & 7;
    const el = document.createElement('div');
    el._base = 'sq ' + ((r + c) % 2 ? 'd' : 'l');
    el.className = el._base; el.dataset.sq = sq; el._p = ''; el._f = '';
    if (i % 8 === 0) el.insertAdjacentHTML('beforeend', `<span class="coord r">${8 - (flip ? 7 - (i >> 3) : (i >> 3))}</span>`);
    if (i >= 56) el.insertAdjacentHTML('beforeend', `<span class="coord f">${'abcdefgh'[flip ? 7 - (i & 7) : (i & 7)]}</span>`);
    sqEls[sq] = el; bd.appendChild(el);
  }
}
function paintBoard() {
  if (!snap) return;
  const flip = (snap.pov || snap.you) === 'b';
  if (boardFlip !== flip || !sqEls[0]) buildBoard(flip);
  const { state, last, live } = viewInfo();
  const you = snap.you, status = snap.status;
  const pre = live && premoves.length ? new Set(premoves.flatMap((m) => [m.from, m.to])) : null;
  const shown = pre ? premoveBoard() : state.board;      // queued premoves are shown as already made
  const inChk = live ? status.check : Chess.inCheck(state, state.turn);
  const kingSq = inChk ? state.board.indexOf(state.turn + 'K') : -1;
  const active = live && !status.over && !!(snap.players.w && snap.players.b) && (you === 'w' || you === 'b');
  const myTurn = active && snap.state.turn === you;
  const targets = live && selected !== null ? new Map(legal.filter((m) => m.from === selected).map((m) => [m.to, m])) : new Map();
  const dragFrom = drag && drag.moved ? drag.from : -1;
  for (let sq = 0; sq < 64; sq++) {
    const el = sqEls[sq], p = shown[sq] || '';
    if (el._p !== p) {
      const old = el.querySelector('.piece, .glyph');
      if (old) old.remove();
      if (p) el.insertAdjacentHTML('afterbegin', pieceHTML(p));
      el._p = p;
    }
    let f = '';
    if (last && (sq === last.from || sq === last.to)) f += ' last';
    if (live && sq === selected) f += ' sel';
    if (sq === kingSq) f += ' check';
    const t = targets.get(sq);
    if (t) f += ' hint' + (p || t.enPassant ? ' cap' : '') + (myTurn ? '' : ' pre');
    if (active && p && p[0] === you) f += ' mine';
    if (pre && pre.has(sq)) f += ' premove';
    if (sq === dragFrom) f += ' dragging';
    if (dragFrom >= 0 && sq === drag.over) f += ' dragover';
    if (el._f !== f) { el.className = el._base + f; el._f = f; }
  }
}
const paintSelection = paintBoard;
$('#board').addEventListener('click', (e) => {
  const el = e.target.closest('.sq');
  if (!el || Date.now() - lastDragEnd < 80) return;
  clickSquare(+el.dataset.sq);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || view !== 'game' || drag) return;
  if (selected !== null) { selected = null; legal = []; paintBoard(); }
  else if (premoves.length) clearPremoves(), paintBoard();
  else if (arrows.length || marks.length) { arrows = []; marks = []; drawOverlay(); }
});

// ----- planning arrows (right-click drag) and square marks (right-click) -----
const ARROW = { green: '#15781b', red: '#b02020', blue: '#1e56c8', yellow: '#d98a00' };
function sqXY(sq) { const i = snap && (snap.pov || snap.you) === 'b' ? 63 - sq : sq; return [(i & 7) + 0.5, (i >> 3) + 0.5]; }
// An arrow between two squares. A knight's jump (one square across, two along) is drawn L-shaped, bending the way the knight moves:
// two squares along the long side, then one across, with the head on the last bit.
function arrowSVG(from, to, color, op) {
  const [x1, y1] = sqXY(from), [x2, y2] = sqXY(to), dx = x2 - x1, dy = y2 - y1, a = Math.abs(dx), b = Math.abs(dy);
  const knight = (Math.abs(a - 1) < 0.01 && Math.abs(b - 2) < 0.01) || (Math.abs(a - 2) < 0.01 && Math.abs(b - 1) < 0.01);
  const [cx, cy] = knight ? (b > a ? [x1, y2] : [x2, y1]) : [x1, y1];            // where the L bends
  const sx = knight ? cx : x1, sy = knight ? cy : y1, len = Math.hypot(x2 - sx, y2 - sy), ux = (x2 - sx) / len, uy = (y2 - sy) / len;
  const tx = x2 - ux * 0.12, ty = y2 - uy * 0.12, bx = tx - ux * 0.36, by = ty - uy * 0.36, hw = 0.22;
  const l0 = Math.hypot((knight ? cx : x2) - x1, (knight ? cy : y2) - y1), fx = ((knight ? cx : x2) - x1) / l0, fy = ((knight ? cy : y2) - y1) / l0;   // direction of the first leg
  const pts = [`${x1 + fx * 0.15},${y1 + fy * 0.15}`, ...(knight ? [`${cx},${cy}`] : []), `${bx},${by}`].join(' ');
  return `<g opacity="${op}"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width=".17" stroke-linecap="round" stroke-linejoin="round"/><polygon points="${tx},${ty} ${bx - uy * hw},${by + ux * hw} ${bx + uy * hw},${by - ux * hw}" fill="${color}"/></g>`;
}
function circleSVG(sq, color, op) { const [x, y] = sqXY(sq); return `<circle cx="${x}" cy="${y}" r=".44" fill="none" stroke="${color}" stroke-width=".07" opacity="${op}"/>`; }
function drawOverlay() {
  const svg = $('#arrows');
  if (!svg || !snap) return;
  let h = '';
  for (const m of marks) h += circleSVG(m.sq, ARROW[m.color], 0.8);
  for (const a of arrows) h += arrowSVG(a.from, a.to, ARROW[a.color], 0.8);
  if (anArrow && AN.key) h += arrowSVG(anArrow.from, anArrow.to, '#5fb030', 0.85);
  if (isCoach() && viewPly === null) { if (CO.mark != null) h += circleSVG(CO.mark, '#5fb030', 0.9); if (CO.arrow) h += arrowSVG(CO.arrow.from, CO.arrow.to, '#5fb030', 0.85); }
  if (rdrag) h += rdrag.from === rdrag.to ? circleSVG(rdrag.from, ARROW[rdrag.color], 0.55) : arrowSVG(rdrag.from, rdrag.to, ARROW[rdrag.color], 0.55);
  if (h !== ovSig) { ovSig = h; svg.innerHTML = h; }
}
let ovSig = '';
function finishArrow() {
  const d = rdrag; rdrag = null;
  if (!d) return;
  if (d.from === d.to) {
    const i = marks.findIndex((m) => m.sq === d.from), had = i >= 0 ? marks[i] : null;
    if (had) marks.splice(i, 1);
    if (!had || had.color !== d.color) marks.push({ sq: d.from, color: d.color });
  } else {
    const i = arrows.findIndex((a) => a.from === d.from && a.to === d.to), had = i >= 0 ? arrows[i] : null;
    if (had) arrows.splice(i, 1);
    if (!had || had.color !== d.color) arrows.push({ from: d.from, to: d.to, color: d.color });
  }
  drawOverlay();
}

// Play the move on screen immediately, confirm with the server in the background, roll back if it is refused.
async function send(from, to, promo) {
  if (isBot()) return botHumanMove(from, to, promo);
  if (snap && snap.paused) return;
  // A request still in flight only blocks a new move while that move is unconfirmed. Once the opponent has replied,
  // the server clearly has it, so the next move (usually a premove) goes out now instead of waiting for the old reply.
  if ((sending && pending) || !snap) return;
  const m = Chess.legalMoves(snap.state).find((x) => x.from === from && x.to === to && (x.promo || undefined) === promo);
  selected = null; legal = [];
  if (!m) { paintBoard(); return; }
  sending = true;
  const id = ++sendSeq;
  const base = snap, baseAt = snapAt, baseSig = sig;
  // what our clock showed as the move was made: the server gives back the time the network took (up to a second)
  const cl = base.clock && base.clock.running === base.you ? Math.max(0, Math.round(base.clock[base.you] - (Date.now() - baseAt))) : undefined;
  // the request goes out before the board repaints (a premove reaches the server a render sooner), then the board moves.
  // Network blips are retried (the server's ply check makes retries safe).
  const body = { code: gameCode, from, to, promo, ply: base.moves.length, cl };
  const first = api('move', body);
  applyOptimistic(m);
  keepMove(body, stateKey(base.state));
  const { r, tries } = await deliverMove(body, first, () => id === sendSeq && view === 'game' && gameCode === body.code);
  if (id !== sendSeq || view !== 'game' || gameCode !== body.code) { if ((!r.ok || !pending) && view === 'game' && gameCode === body.code) kick(); return; }   // a newer move has been sent since, or another page is open: it owns the board now
  sending = false;
  if (!r.ok) {
    if (tries && r.status !== undefined) { pending = null; return kick(); }   // an earlier attempt may have landed: let the server decide
    pending = null; snap = base; snapAt = baseAt; sig = baseSig; prevMoves = base.moves.length;
    render(); $('#sub').textContent = r.error || 'Move failed.';
    return kick();                              // reconcile with the server
  }
  if (pending && snap && r.v > (snap.v || 0)) { snap.v = r.v; pending = null; paintPendingMove(); }   // acknowledged
  if (tries) clockOld = true;
  if (!rtRoomLive || tries) kick();                      // no push: poll quickly for the reply
}
// ---------- a move is never lost ----------
// It is tried until the server gives a real answer (yes or no), also while the server restarts, on another page of the
// site, and after a reload: until then it is kept in this browser, with a fingerprint of the position it was made in.
const MOVE_KEEP = 10 * 60e3, moveKey = (code) => 'chess:move:' + code, DELIVERING = new Set();
function keepMove(body, k) { try { localStorage.setItem(moveKey(body.code), JSON.stringify({ n: user.name, at: Date.now(), k, body })); } catch {} }
function dropMove(body) {
  try { const x = JSON.parse(localStorage.getItem(moveKey(body.code)) || 'null'); if (x && x.body.ply === body.ply && x.n === (user && user.name)) localStorage.removeItem(moveKey(body.code)); } catch {}
}
// no answer: nothing came back, or a page from the host in place of the server's own answer
const noAnswer = (r) => r.status === undefined || r.status >= 502 || r.error === 'Bad response.';
let wakeMove = null;
window.addEventListener('online', () => { if (wakeMove) wakeMove(); });
async function deliverMove(body, first, shown) {
  const who = user, t0 = Date.now(), id = body.code + '|' + body.ply;
  let r, tries = 0;
  DELIVERING.add(id);
  try {
    for (;;) {
      r = await (first || api('move', body)); first = null;
      if (user !== who && (!user || user.name !== who.name)) break;               // signed out: not this player's move any more
      if (!noAnswer(r) && !(r.status === 500 && tries < 8)) { dropMove(body); break; }
      if (Date.now() - t0 > MOVE_KEEP) break;
      if (shown()) moveWait(true);
      await new Promise((ok) => { wakeMove = ok; setTimeout(ok, Math.min(250 * 2 ** tries, Date.now() - t0 > 60e3 ? 5000 : 2000)); });
      tries++;
    }
  } finally { DELIVERING.delete(id); if (shown()) moveWait(false); }
  return { r, tries };
}
let moveWaitT = null;
function moveWait(on) {
  if (on) { if (!moveWaitT) moveWaitT = setTimeout(() => $('#moveWait').classList.remove('hidden'), 1500); return; }
  clearTimeout(moveWaitT); moveWaitT = null; $('#moveWait').classList.add('hidden');
}
// after a reload: moves still waiting are sent, if the game is still in the very position they were made in
let resuming = false;
async function resumeMoves() { if (resuming) return; resuming = true; try { await resumeKept(); } finally { resuming = false; } }
async function resumeKept() {
  let keys = []; try { keys = Object.keys(localStorage).filter((k) => k.startsWith('chess:move:')); } catch {}
  for (const k of keys) {
    let x = null; try { x = JSON.parse(localStorage.getItem(k)); } catch {}
    if (!x || !x.body || Date.now() - x.at > MOVE_KEEP) { localStorage.removeItem(k); continue; }
    if (!user || x.n !== user.name || DELIVERING.has(x.body.code + '|' + x.body.ply)) continue;
    const g = await api('sync', { code: x.body.code, v: null });
    if (noAnswer(g)) { setTimeout(resumeMoves, 3000); return; }
    const f = g.full;
    if (!g.ok || !f || f.status.over || f.you !== f.state.turn || f.moves.length !== x.body.ply || stateKey(f.state) !== x.k) { dropMove(x.body); continue; }
    await deliverMove(x.body, null, () => false);
    if (view === 'game' && gameCode === x.body.code) kick();
  }
}
function applyOptimistic(m) {
  const s0 = snap, you = s0.you, opp = you === 'w' ? 'b' : 'w';
  const note = Chess.notate(s0.state, m), ns = Chess.apply(s0.state, m), st = Chess.status(ns);
  let clock = s0.clock;
  if (clock) {
    clock = { ...clock };
    if (clock.running) clock[clock.running] = Math.max(0, clock[clock.running] - (Date.now() - snapAt));
    if (s0.tc && s0.moves.length >= 2) clock[you] += s0.tc.inc * 1000;
    clock.running = s0.tc && s0.moves.length + 1 >= 2 && !st.over ? opp : null;
  }
  const hm = m.promo ? { from: m.from, to: m.to, promo: m.promo } : { from: m.from, to: m.to };
  snap = { ...s0, state: ns, moves: [...s0.moves, note], hist: [...(s0.hist || []), hm], last: { from: m.from, to: m.to }, status: st, clock, drawOffer: s0.drawOffer === opp ? null : s0.drawOffer };
  snapAt = Date.now();
  pending = { expect: snap.moves.length, t: Date.now() };
  prevMoves = snap.moves.length;
  viewPly = null; arrows = []; marks = [];
  sfx(/[+#]$/.test(note) ? 'check' : note.includes('x') ? 'capture' : 'move');
  sig = sigOf(snap);
  render();
}

function askPromo(from, to) {
  const box = $('#promo .box'); box.innerHTML = '';
  for (const k of 'QRBN') {
    const b = document.createElement('button');
    b.innerHTML = pieceHTML(snap.you + k).replace('class="piece"', 'class="piece" style="width:64px;height:64px"');
    b.type = 'button'; b.setAttribute('aria-label', { Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' }[k]); b.title = b.getAttribute('aria-label');
    b.onclick = () => { $('#promo').classList.add('hidden'); send(from, to, k); };
    box.appendChild(b);
  }
  $('#promo').classList.remove('hidden'); box.firstChild.focus({ preventScroll: true });
}
const promoCancel = () => { if ($('#promo').classList.contains('hidden')) return; $('#promo').classList.add('hidden'); if (view === 'game' && snap) paintBoard(); };
$('#promo').addEventListener('click', (e) => { if (e.target.id === 'promo') promoCancel(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') promoCancel(); });



// ---------- in-game chat ----------
let gchatIds = new Set(), gchatKs = new Set(), gchatLoad = 0, gchatSending = false;
// true when one of the latest chat messages (numbered 1, 2, 3…) never reached this screen
const gchatMissing = (c) => { for (let k = c; k > 0 && k > c - 30; k--) if (!gchatKs.has(k)) return true; return false; };
function openGameChat(code) {
  camLeave(); camReset(); paintCamTab();
  gchatIds = new Set(); gchatKs = new Set(); VC.roster.clear(); VC.early.clear();
  $('#gclog').innerHTML = ''; $('#gcIn').disabled = false; document.querySelectorAll('#gcForm button').forEach((b) => { b.disabled = false; });
  $('#gchat').classList.remove('hidden');
  paintCall();
  loadGameChat(code);
  suSig = ''; if (snap) paintShut();                   // a restriction survives reopening the chat
}
// fetch the saved messages; also used to catch up when live updates are off or just came back
function loadGameChat(code) {
  gchatLoad = Date.now();
  api('game_chat', { code }).then((r) => {
    if (gameCode !== code || view !== 'game') return;
    if (r.ok) return r.msgs.forEach(addGameMsg);
    if (r.status === 403) { $('#gclog').innerHTML = '<div class="muted" style="font-weight:600">Chat is for the two players while the game is in progress.</div>'; $('#gcIn').disabled = true; document.querySelectorAll('#gcForm button').forEach((b) => { b.disabled = true; }); }
  });
}
function addGameMsg(m) {
  if (!m || !m.id || gchatIds.has(m.id)) return false;
  gchatIds.add(m.id); if (m.k) gchatKs.add(m.k);
  if (CAM.tab === 'cam' && m.n !== user.name) $('#chatDot').classList.remove('hidden');
  const log = $('#gclog'), near = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  const el = document.createElement('div');
  el.className = m.sys ? 'gm sys su' : 'gm'; el.dataset.ts = m.ts || 0; el.dataset.id = m.id; el.dataset.n = m.n || ''; el.dataset.s = m.s || '';
  if (m.sys) { el.innerHTML = `<b>${/^DOUBLE SHUT UP/.test(m.t) ? '🤐🤐' : /SHUT UP\./.test(m.t) && /told/.test(m.t) ? '🤐' : '🔊'}</b> ${esc(m.t)}`; }
  else el.innerHTML = `${avImg(m.n, 20)}<b class="${esc(m.s)}">${esc(m.n)}</b>${m.s === 's' ? ' <span class="spec">spectator</span>' : ''} ${chatBody(m.t)}${m.n === user.name ? ` <button class="delx" data-gdel="${esc(m.id)}" title="Delete your message" aria-label="Delete your message">×</button>` : ''}`;
  knownName(m.n);
  // keep time order even when the saved history arrives after a live message
  const after = [...log.children].find((x) => x.dataset.ts && +x.dataset.ts > +el.dataset.ts);   // notices have no time: never reordered
  log.insertBefore(el, after || null);
  if (near) log.scrollTop = log.scrollHeight;
  suDecorate(el);
  return true;
}
function sysGameMsg(text) {
  const log = $('#gclog'), el = document.createElement('div');
  el.className = 'gm sys'; el.textContent = text;
  log.appendChild(el); log.scrollTop = log.scrollHeight;
}

// ---------- SHUT UP: a player silences a spectator in this game's chat ----------
// The server decides (only the two players, only a spectator, a cooldown, restrictions live in the game and end with it); this is the
// full-screen moment, the markers in the chat, and the buttons. snap.shut = { list: [{ n, by: [players] }], last: { id, k: 'su'|'double'|'revoke', by, target, ago } }.
const SU_SEEN = new Set(); let suSig = '', suErrT = null;
const suEntry = (n) => (snap && snap.shut ? snap.shut.list.find((x) => x.n === n) : null);
function suLive() { return !!snap && !isBot() && !isArchive() && gameCode && gameCode !== 'BOT' && !snap.status.over; }
const suPlayer = () => suLive() && (snap.you === 'w' || snap.you === 'b');
function suDecorate(row) {
  if (!row || row.dataset.s !== 's') return;
  const n = row.dataset.n, e = suLive() ? suEntry(n) : null;                 // earlier messages stay for everybody; only new ones are refused
  const b = row.querySelector('.subadge');
  if (e && !b) row.querySelector('b').insertAdjacentHTML('afterend', ' <span class="subadge" title="Told to SHUT UP in this game">SHUT UP</span>');
  else if (!e && b) b.remove();
  const a = row.querySelector('.suact');
  if (suPlayer() && n !== user.name && !e) { if (!a) row.insertAdjacentHTML('beforeend', ` <button type="button" class="suact" data-su="${esc(n)}" title="Tell ${esc(n)} to SHUT UP">SHUT UP</button>`); }
  else if (a) a.remove();
}
function paintShut() {
  const sh = snap && suLive() ? snap.shut : null;
  // the full-screen moment: once per event, and not for old ones (a reconnect long after sees only the state)
  if (snap && snap.shut && snap.shut.last) {
    const k = gameCode + '|' + snap.shut.last.id, l = snap.shut.last;
    if (!SU_SEEN.has(k)) { SU_SEEN.add(k); if (l.k !== 'revoke' && l.ago < 6000 && suLive() && snap.you === 's') suPlay(l); }   // the takeover is for the spectators; the players just see the chat and the bar
  }
  const sig = JSON.stringify([gameCode, sh && sh.list, snap && snap.spec, suPlayer(), snap && snap.you]);
  if (sig === suSig) return;
  suSig = sig;
  document.querySelectorAll('#gclog .gm').forEach(suDecorate);
  // the bar above the chat: the spectators (players only), or the notice for the one who was silenced
  const bar = $('#specbar'); if (!bar) return;
  const me = suEntry(user.name), mine = snap && snap.you === 's' && me;
  const inp = $('#gcIn'), lockable = snap && snap.you === 's';
  if (mine) {
    bar.className = 'silenced'; bar.innerHTML = `<b>🤐 You were told to SHUT UP.</b> ${me.by.length > 1 ? 'By both players. ' : `By ${esc(me.by[0] || 'a player')}. `}You can keep watching, but you cannot chat in this game.`;
    inp.disabled = true; inp.placeholder = 'You were told to SHUT UP'; inp.dataset.suLock = '1'; document.querySelectorAll('#gcForm button').forEach((b) => { b.disabled = true; });
    return;
  }
  if (inp.dataset.suLock) { delete inp.dataset.suLock; inp.disabled = false; inp.placeholder = 'Message everyone in this game…'; document.querySelectorAll('#gcForm button').forEach((b) => { b.disabled = false; }); }
  const names = suPlayer() ? [...new Set([...(snap.spec || []), ...(sh ? sh.list.map((x) => x.n) : [])])].filter((n) => n !== user.name) : [];
  if (!names.length) { bar.className = 'hidden'; bar.innerHTML = ''; return; }
  bar.className = 'specbar';
  bar.innerHTML = `<span class="muted spl">Watching</span>${names.map((n) => { const e = suEntry(n), mineOn = e && e.by.includes(user.name); return `<span class="spchip${e ? ' on' : ''}"><span class="spn plink" data-name="${esc(n)}">${esc(n)}</span>${e ? '<span class="subadge">SHUT UP</span>' : ''}${mineOn ? `<button type="button" class="suact rev" data-surev="${esc(n)}">Let them talk</button>` : `<button type="button" class="suact" data-su="${esc(n)}">${e ? 'DOUBLE' : 'SHUT UP'}</button>`}</span>`; }).join('')}<span class="suerr" id="suErr" role="alert"></span>`;
}
function suError(t) { const e = $('#suErr') || $('#specbar'); if (!e) return; e.dataset.err = t; const x = $('#suErr'); if (x) { x.textContent = t; clearTimeout(suErrT); suErrT = setTimeout(() => { const y = $('#suErr'); if (y) y.textContent = ''; }, 3500); } }
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-su], [data-surev]'); if (!b || b.disabled || !suPlayer()) return;
  const rev = b.dataset.surev != null, n = rev ? b.dataset.surev : b.dataset.su;
  document.querySelectorAll('[data-su], [data-surev]').forEach((x) => { x.disabled = true; });          // one request at a time
  const r = await api(rev ? 'game_shutup_revoke' : 'game_shutup', { code: gameCode, target: n });
  document.querySelectorAll('[data-su], [data-surev]').forEach((x) => { x.disabled = false; });
  if (!r.ok) { suError(r.error || 'That did not work.'); return; }
  if (snap && r.shut) { snap.shut = r.shut; suSig = ''; paintShut(); }
  kick();
});
// the takeover: about two seconds (a double one a little longer), then back to the board. Sound follows the sound setting; reduced motion gets a calm version.
function suSound(double) {
  if (!audible()) return;
  tone(70, 0.5, { type: 'sine', vol: 0.5, slide: -40 }); click(1.2, 0.35, 240, 0, 1);
  tone(98, 0.25, { type: 'sawtooth', vol: 0.12, delay: 0.5, slide: -30 });
  tone(196, 0.5, { type: 'square', vol: 0.1, delay: 1.35, slide: -120 }); click(1.6, 0.25, 180, 1.4, 1);           // the verdict
  if (double) { tone(55, 0.8, { type: 'sine', vol: 0.55, delay: 1.9, slide: -25 }); click(1.8, 0.4, 150, 1.9, 1); tone(147, 0.3, { type: 'sawtooth', vol: 0.12, delay: 2.2, slide: -80 }); }
}
function suPlay(l) {
  const old = $('#suOverlay'); if (old) { clearTimeout(old._t); old.remove(); }
  const double = l.k === 'double', calm = matchMedia('(prefers-reduced-motion: reduce)').matches, ms = calm ? 2200 : double ? 3500 : 2400;
  const o = document.createElement('div'); o.id = 'suOverlay'; o.className = (double ? 'double ' : '') + (calm ? 'calm' : '');
  o.setAttribute('role', 'alert'); o.setAttribute('aria-live', 'assertive');
  o.innerHTML = `<span class="sr">${esc(l.target)} was told to shut up${double ? ' by both players' : ''}.</span><div class="su-flash"></div>${calm ? '' : '<i class="su-ring r1"></i><i class="su-ring r2"></i><i class="su-ring r3"></i>'}
    <div class="su-in" aria-hidden="true"><div class="su-title">${double ? 'DOUBLE<br>SHUT UP.' : 'SHUT UP.'}</div>
      <div class="su-l1">YOU'VE BEEN TOLD TO SHUT UP.</div><div class="su-name">${esc(l.target)}</div><div class="su-l2">${double ? 'ABSOLUTE SILENCE.' : 'THE PLAYERS HAVE HAD ENOUGH.'}</div>
      <div class="su-stamp">${double ? 'DOUBLE<br>SHUT UP.' : 'SHUT UP.'}</div>${double ? '<div class="su-mouths">🤐 🤐 🤐</div>' : ''}</div>`;
  o.style.setProperty('--su-ms', ms + 'ms');
  document.body.appendChild(o); document.body.classList.add('su-on');
  suSound(double);
  o._t = setTimeout(() => { o.classList.add('out'); o._t = setTimeout(() => { o.remove(); document.body.classList.remove('su-on'); }, 450); }, ms - 450);
}
function onGameChatDel(d) { if (d && d.id) { gchatIds.delete(d.id); const el = document.querySelector(`#gclog .gm[data-id="${CSS.escape(String(d.id))}"]`); if (el) el.remove(); } }
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-gdel]'); if (!b) return;
  const id = b.dataset.gdel, row = b.closest('.gm'); if (row) row.remove(); onGameChatDel({ id });
  const r = await api('game_chat_delete', { code: gameCode, id }); if (!r.ok) loadGameChat(gameCode);
});
function onGameChat(m) {
  if (view !== 'game' || isBot()) return;
  if (addGameMsg(m) && snap && m.n !== user.name && !m.sys) { sfx('move'); chatToast(m); }
}
// on-page pop-up for a new chat message, only during a live game you're playing (and not while typing in the chat); click it to jump to the chat
let chatToastTimer = null;
function chatToast(m, awayCode) {
  if (!awayCode) {
    const live = snap && snap.status && !snap.status.over && (snap.you === 'w' || snap.you === 'b');   // only while you're playing a game in progress
    const log = $('#gclog').getBoundingClientRect();
    if (!live || document.activeElement === $('#gcIn') || (CAM.tab !== 'cam' && log.height && log.top >= 0 && log.bottom <= innerHeight)) return;   // the chat is on screen: the message is already there to read
  }
  showToast('💬', `<span class="ct-n">${esc(m.n)}</span>${m.s === 's' ? ' <span class="muted">(spectator)</span>' : ''}${GIF_RE.test(String(m.t).trim()) ? ' <span class="ct-t">sent a GIF</span>' : `: <span class="ct-t">${esc(m.t)}</span>`}`, awayCode ? 'Tap to go back to your game' : 'Tap to reply', awayCode);
}
// Crunch time: you're playing and your clock is low (15 s or less up to 3-minute games, 30 s in longer ones). Nothing pops up
// over the board then: toasts (records, challenges, anonymous games, ...) and their chimes wait until it's over (CRUNCH.q).
const CRUNCH = { q: [] };
function crunch() {
  if (!helpPlaying() || !snap.clock || !snap.tc) return false;
  const c = snap.you, left = snap.clock[c] - (snap.clock.running === c ? Date.now() - snapAt : 0);
  return left <= (snap.tc.base <= 180 ? 15e3 : 30e3);
}
setInterval(() => {                                                    // over (time added, game ended, or you left): the held ones, one at a time
  if (!CRUNCH.q.length || crunch() || $('#chatToast').classList.contains('show')) return;
  showToast(...CRUNCH.q.shift());
}, 1000);
function showToast(icon, html, more, awayCode) {
  if (crunch()) { CRUNCH.q = [...CRUNCH.q, [icon, html, more, awayCode]].slice(-5); return; }   // the latest few, shown after
  const t = $('#chatToast');
  t.dataset.say = icon === '💬' ? '1' : '';
  t.dataset.code = awayCode || ''; t.dataset.lobby = ''; t.dataset.tour = ''; t.dataset.chat = ''; t.dataset.profile = ''; t.dataset.game = ''; t.dataset.watch = ''; t.dataset.streaks = ''; t.dataset.ch = ''; t.dataset.tst = ''; t.dataset.nudge = ''; t.dataset.mmcall = ''; t.dataset.race = ''; t.classList.remove('shbig', 'chmid'); t.removeAttribute('role'); t.removeAttribute('aria-label');
  t.innerHTML = `<span class="ct-i">${icon}</span><div>${html}<div class="ct-more">${more}</div></div>`;
  t.classList.add('show');
  clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 5000);
}
// it's your move in a live game you're not looking at: on-page pop-up when you're elsewhere on the site, system notification when the tab is hidden
function turnAlert(opp, awayCode) {
  sfx('turn');
  if (awayCode) showToast('♟', `<span class="ct-n">${esc(opp)}</span> moved — <span class="ct-t">it's your turn</span>`, 'Tap to go back to your game', awayCode);
  if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const code = awayCode || gameCode;
    const n = new Notification(`Your move vs ${opp}`, { body: `${opp} made a move. It's your turn.`, tag: 'chess-turn-' + code });
    n.onclick = () => { window.focus(); n.close(); if (view !== 'game' || gameCode !== code) enterGame(code); };
  } catch {}
}
function hideChatToast() { clearTimeout(chatToastTimer); $('#chatToast').classList.remove('show'); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#chatToast').classList.contains('chmid') && $('#chatToast').classList.contains('show')) { e.stopImmediatePropagation(); hideChatToast(); } }, true);   // only the pop-up: a dialog under it stays
$('#chatToast').onclick = (e) => {
  { const rc = $('#chatToast').dataset.race; if (rc) { hideChatToast(); return enterPuzzles({ race: rc }); } }
  const mc = e && e.target.closest('button[data-mmcall]');
  if (mc) return mmCallAct(mc.dataset.mmcall);
  const cyp = e && e.target.closest('button[data-cyplay]');
  if (cyp) return cycPlay(cyp.dataset.cyplay);
  const sdy = e && e.target.closest('button[data-sdyes], button[data-sdno]');
  if (sdy) return sdAnswer(sdy.dataset.sdyes || sdy.dataset.sdno, !!sdy.dataset.sdyes);
  const ts = e && e.target.closest('button[data-tst]');
  if (ts) {
    const t = JSON.parse($('#chatToast').dataset.tst || 'null'); hideChatToast();
    if (ts.dataset.tst === 'play' && t) { if (curOut && curOut.id) hiddenOut.add(curOut.id); localOut = null; curOut = null; bannerSig = ''; renderBanners(); paintChallengeButtons(); api('cancel'); tourPlay(t.id, t.fx); }
    return;
  }
  const ca = e && e.target.closest('button[data-tca]');
  if (ca) { const id = ca.dataset.id; if (ca.dataset.tca === 'accept') { ca.disabled = true; ca.textContent = 'Joining…'; acceptChallenge(id); } else declineChallenge(id); return; }
  const ng = e && e.target.closest('button[data-ngo]');
  if (ng) return nudgeAct(ng.dataset.ngo);
  if ($('#chatToast').classList.contains('chmid')) return;                       // the challenge pop-up: only its buttons (or Esc) do anything
  hideChatToast();
  const code = $('#chatToast').dataset.code;
  const tt = $('#chatToast').dataset;
  if (tt.ch) return;                                                             // a challenge ping: tapping it (not its buttons) just closes it
  if (tt.profile) { tt.profile = ''; return enterProfile(user.name); }
  if (tt.game) { const g = tt.game; tt.game = ''; return enterArchive(g); }
  if (tt.watch) { const c = tt.watch; tt.watch = ''; return watchLive(c); }
  if (tt.streaks) { tt.streaks = ''; enterLobby(); homeTab = 'shcard'; applyHome(); return setTimeout(() => { const el = $('#shcard'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 300); }
  if (tt.tour) { enterTours(tt.tour); if (tt.chat) setTimeout(() => $('#tcIn').focus({ preventScroll: false }), 400); return; }
  if (tt.lobby) { enterLobby(); if (tt.chat) setTimeout(() => { $('#chatcard').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('#chatIn').focus({ preventScroll: true }); }, 300); return; }
  if (code) { enterGame(code); setTimeout(() => $('#gcIn').focus({ preventScroll: true }), 300); return; }
  if (!tt.say) return;                                                           // only a chat message leads to the chat box
  $('#gchat').scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('#gcIn').focus({ preventScroll: true });
};
$('#gcForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#gcIn'), text = input.value.trim(), code = gameCode;
  if (!text || !code || gchatSending) return;
  gchatSending = true; input.value = '';
  try {
    const r = await api('game_chat_send', { code, text });
    if (gameCode !== code) return;
    if (r.ok) addGameMsg(r.msg);
    else { sysGameMsg(r.error || 'Message not sent.'); if (!input.value) input.value = text; }
  } finally { gchatSending = false; }
});

// ---------- voice chat room: players and spectators. Audio goes browser-to-browser; the server only relays the handshake. ----------
const isPlayer = () => snap && (snap.you === 'w' || snap.you === 'b');
const VC = { on: false, joining: false, stream: null, muted: false, needTap: false, peers: new Map(), roster: new Map(), early: new Map() };
// The game page's Camera tab and voice chat are switched off: no Camera tab, no Start voice button. The code stays
// so they can come back by setting this to true.
const CALLS_ON = false;
const MAX_VOICE = 6;
const vcSend = (t, d, to) => api('rtc_signal', { code: gameCode, t, d, to });
const HEADSET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>';
const specTag = (s) => (s === 's' ? ' <span class="spec">spectator</span>' : '');
function ringOnce() { tone(880, 0.18, { vol: 0.12 }); tone(660, 0.18, { vol: 0.12, delay: 0.22 }); }
function unlockAudio() { const a = document.createElement('audio'); const p = a.play(); if (p) p.catch(() => {}); }   // inside the click, so later audio may play
const micError = (e) => {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Microphone blocked. Click the lock icon next to the address bar, allow the microphone, and try again.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No microphone was found on this device.';
  if (n === 'NotReadableError') return 'Your microphone is being used by another app. Close it and try again.';
  return 'Could not use the microphone' + (n ? ` (${n})` : '') + '.';
};
function paintCall() {
  const el = $('#callctl'), ppl = $('#vcpeople'); if (!el || !snap) return;
  if (!CALLS_ON) { setHTML(el, ''); ppl.classList.add('hidden'); return; }
  const n = VC.roster.size;
  const html = !VC.on
    ? `${n ? `<span class="cstate live">${n} in voice</span>` : ''}<button data-c="join" ${VC.joining || n >= MAX_VOICE ? 'disabled' : ''} title="${n >= MAX_VOICE ? 'Voice chat is full' : 'Talk with everyone in this game'}">${HEADSET} ${VC.joining ? 'Joining…' : n ? 'Join voice' : 'Start voice'}</button>`
    : `${VC.needTap ? '<button class="primary" data-c="hear">Tap to hear</button>' : ''}<button data-c="mute">${VC.muted ? 'Unmute' : 'Mute'}</button><button class="decline" data-c="leave">Leave</button>`;
  setHTML(el, html);
  const chip = (name, seat, st) => `<span class="vchip ${st}"><i></i>${esc(name)}${specTag(seat)}</span>`;
  let p = VC.on ? chip(user.name + ' (you)', snap.you, VC.muted ? 'muted' : 'ok') : '';
  for (const [name, r] of VC.roster) { const peer = VC.peers.get(name); p += chip(name, r.s, !VC.on ? 'ok' : peer ? peer.st : 'wait'); }
  setHTML(ppl, p);
  ppl.classList.toggle('hidden', !p);
}
async function vcJoin() {
  if (VC.on || VC.joining || !gameCode || isBot()) return;
  if (!navigator.mediaDevices || !window.RTCPeerConnection || !window.isSecureContext) return sysGameMsg('Voice chat is not supported in this browser.');
  unlockAudio();
  VC.joining = true; paintCall();
  try { VC.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }); }
  catch (e) { VC.joining = false; paintCall(); return sysGameMsg(micError(e)); }
  VC.joining = false; VC.on = true; VC.muted = false;
  paintCall();
  vcSend('join');                                   // everyone already in voice will connect to us
  sysGameMsg(VC.roster.size ? 'You joined voice chat. Connecting…' : 'Voice chat started. Everyone in this game can join.');
}
function vcLeave(silent) {
  if (!VC.on) return;
  for (const name of [...VC.peers.keys()]) closePeer(name);
  if (VC.stream) VC.stream.getTracks().forEach((t) => t.stop());
  Object.assign(VC, { on: false, stream: null, muted: false, needTap: false });
  if (!silent && gameCode && !isBot()) vcSend('leave');
  paintCall();
}
function closePeer(name) {
  const p = VC.peers.get(name); if (!p) return;
  clearTimeout(p.failT); try { p.pc.close(); } catch {}
  p.audio.srcObject = null; p.audio.remove();
  VC.peers.delete(name);
}
function makePeer(name) {
  closePeer(name);
  const pc = new RTCPeerConnection({ iceServers: RTC.ice || [{ urls: 'stun:stun.l.google.com:19302' }] });
  const audio = document.createElement('audio'); audio.autoplay = true; audio.setAttribute('playsinline', ''); document.body.appendChild(audio);
  const p = { pc, audio, q: [], st: 'wait', mine: new Set(), theirs: new Set() };
  VC.peers.set(name, p);
  VC.stream.getTracks().forEach((t) => pc.addTrack(t, VC.stream));
  pc.onicecandidate = (e) => {
    if (!e.candidate) return;
    const t = e.candidate.type || (e.candidate.candidate.match(/typ (\w+)/) || [])[1]; if (t) p.mine.add(t);
    vcSend('ice', e.candidate.toJSON(), name);
  };
  pc.ontrack = (e) => {
    audio.srcObject = e.streams[0];
    audio.play().then(() => { if (VC.needTap) { VC.needTap = false; paintCall(); } }).catch(() => { VC.needTap = true; paintCall(); });
  };
  const fail = () => {
    if (p.st === 'bad' || VC.peers.get(name) !== p) return;
    p.st = 'bad'; paintCall();
    const relay = p.mine.has('relay') || p.theirs.has('relay');
    sysGameMsg(`Couldn't connect voice with ${name} (your routes: ${[...p.mine].join(', ') || 'none'}; theirs: ${[...p.theirs].join(', ') || 'none'}). ${relay ? 'Even the relay could not get through: try another network.' : 'No relay route was found: one of your networks blocks direct calls.'}`);
  };
  const onState = () => {
    const st = pc.connectionState || ({ connected: 'connected', completed: 'connected', failed: 'failed' }[pc.iceConnectionState] || pc.iceConnectionState);
    if (st === 'connected' && p.st !== 'ok') { p.st = 'ok'; clearTimeout(p.failT); paintCall(); sysGameMsg(`Voice connected with ${name}`); }
    else if (st === 'failed') fail();
  };
  pc.onconnectionstatechange = onState; pc.oniceconnectionstatechange = onState;
  p.failT = setTimeout(() => { if (p.st === 'wait') fail(); }, 25000);
  const early = VC.early.get(name) || []; VC.early.delete(name); p.q.push(...early);   // candidates that arrived first
  return p;
}
async function flushPeer(p) { const q = p.q; p.q = []; for (const c of q) await p.pc.addIceCandidate(c).catch(() => {}); }
async function onSignal(ev) {
  if (view !== 'game' || !snap || isBot() || ev.f === user.name) return;
  if (ev.to && ev.to !== user.name) return;
  const name = ev.f;
  try {
    switch (ev.t) {
      case 'who': if (VC.on) vcSend('here', null, name); break;              // someone asks who is in voice
      case 'here': VC.roster.set(name, { s: ev.s }); paintCall(); break;
      case 'join':
        VC.roster.set(name, { s: ev.s });
        if (VC.on) {                                                          // people already in voice call the newcomer
          const p = makePeer(name), o = await p.pc.createOffer();
          await p.pc.setLocalDescription(o);
          vcSend('offer', { type: o.type, sdp: o.sdp }, name);
        } else { sysGameMsg(`${name}${ev.s === 's' ? ' (spectator)' : ''} is in voice chat. Press Join voice to talk.`); ringOnce(); }
        paintCall(); break;
      case 'leave': VC.roster.delete(name); closePeer(name); paintCall(); sysGameMsg(`${name} left voice chat`); break;
      case 'offer': {
        if (!VC.on) return;
        const ex = VC.peers.get(name);
        if (ex && ex.pc.signalingState === 'have-local-offer' && user.name < name) return;   // both offered at once: one side wins
        VC.roster.set(name, { s: ev.s });
        const p = makePeer(name);
        await p.pc.setRemoteDescription(ev.d); await flushPeer(p);
        const a = await p.pc.createAnswer(); await p.pc.setLocalDescription(a);
        vcSend('answer', { type: a.type, sdp: a.sdp }, name);
        paintCall(); break;
      }
      case 'answer': { const p = VC.peers.get(name); if (p && p.pc.signalingState === 'have-local-offer') { await p.pc.setRemoteDescription(ev.d); await flushPeer(p); } break; }
      case 'ice': {
        const t = ev.d && ev.d.candidate && (ev.d.candidate.match(/typ (\w+)/) || [])[1];
        const p = VC.peers.get(name);
        if (p) { if (t) p.theirs.add(t); if (p.pc.remoteDescription) await p.pc.addIceCandidate(ev.d).catch(() => {}); else p.q.push(ev.d); }
        else { if (!VC.early.has(name)) VC.early.set(name, []); VC.early.get(name).push(ev.d); }
        break;
      }
    }
  } catch (e) { sysGameMsg('Voice error: ' + (e.message || e)); }
}
$('#callctl').addEventListener('click', (e) => {
  const b = e.target.closest('[data-c]'); if (!b || b.disabled) return;
  const c = b.dataset.c;
  if (c === 'join') vcJoin();
  else if (c === 'leave') { vcLeave(); sysGameMsg('You left voice chat'); }
  else if (c === 'hear') { for (const p of VC.peers.values()) p.audio.play().catch(() => {}); VC.needTap = false; paintCall(); }
  else if (c === 'mute') { VC.muted = !VC.muted; if (VC.stream) VC.stream.getAudioTracks().forEach((t) => (t.enabled = !VC.muted)); paintCall(); }
});
window.addEventListener('beforeunload', () => { if (VC.on && gameCode) vcSend('leave'); });

// ---------- camera: video only, between the two players of a live game ----------
// Video only: getUserMedia is asked for video and never audio, no audio track is ever added, nothing is recorded or stored.
// The server relays only the handshake, privately to the opponent (cam_signal); the video itself goes browser to browser.
// The player with the alphabetically smaller name makes the call; every change of either camera is a fresh, numbered negotiation.
const camAvail = () => CALLS_ON && view === 'game' && !!gameCode && !isBot() && !isArchive() && isPlayer() && !!snap && !snap.status.over;
const camSpecAvail = () => CALLS_ON && view === 'game' && !!gameCode && !isBot() && !isArchive() && !!snap && snap.you === 's' && !snap.status.over && !!snap.players.w && !!snap.players.b && !snap.players.w.bot && !snap.players.b.bot;
const CAM_MAX_VIEWERS = 3;                                                      // spectators one player sends video to at once (each costs a little upload)
const camOpp = () => { const p = snap && snap.anon !== true && snap.players && snap.players[snap.you === 'w' ? 'b' : 'w']; return p && !p.bot ? p.name : null; };
const camOfferer = () => { const o = camOpp(); return !!o && user.name.toLowerCase() < o.toLowerCase(); };
const camSend = (t, d, x) => api('cam_signal', { code: gameCode, t, d, fc: RTC.conn, ...(x || {}) });
function camReset() { camViewersClose(); camSpecStop(true); Object.assign(CAM, { watchers: new Map(), hiFor: null, peerOn: false, peerSeq: 0, peerConn: null, nid: 0, lastN: 0, state: 'idle', failN: 0, remote: null, early: [] }); }
function camNote(t) { const n = $('#camNote'); if (n) { n.textContent = t || ''; n.dataset.msg = t ? '1' : ''; } }
const camError = (e) => {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Camera blocked. Allow it with the lock icon next to the address bar, then try again. Chat still works.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No camera was found on this device. Chat still works.';
  if (n === 'NotReadableError') return 'Your camera is being used by another app.';
  return 'Could not start the camera' + (n ? ` (${n})` : '') + '. Chat still works.';
};
function camSetTab(t) {
  if (t === 'cam' && !camAvail() && !camSpecAvail()) t = 'chat';
  const was = CAM.tab; CAM.tab = t;
  if (camSpecAvail()) { if (t === 'cam') camSpecWatch(); else if (was === 'cam') camSpecStop(); }
  $('#camPane').classList.toggle('hidden', t !== 'cam'); $('#chatPane').classList.toggle('hidden', t === 'cam');
  $('#callctl').classList.toggle('hidden', t === 'cam');                       // the voice buttons belong to the chat; the camera tab has no sound at all
  $('#tabCam').setAttribute('aria-selected', String(t === 'cam')); $('#tabChat').setAttribute('aria-selected', String(t !== 'cam'));
  if (t !== 'cam') { $('#chatDot').classList.add('hidden'); const l = $('#gclog'); l.scrollTop = l.scrollHeight; }
  paintCam();
}
function paintCamTab() {
  const ok = camAvail(), sp = camSpecAvail();
  $('#tabCam').classList.toggle('hidden', !ok && !sp);
  if (!ok && !sp && CAM.tab === 'cam') camSetTab('chat');
  $('#camToggle').parentElement.classList.toggle('hidden', sp);
  if (ok && camOpp() && CAM.hiFor !== gameCode + '|' + camOpp()) { CAM.hiFor = gameCode + '|' + camOpp(); camHello(); }   // first time both players are here: where is their camera?
  if (ok || sp) paintCam();
}
function camTile(el, vid, stream, cls, text, sub, name) {
  const v = el.querySelector('video'), ph = el.querySelector('.camph');
  if (stream) { if (v.srcObject !== stream) v.srcObject = stream; v.classList.remove('off'); ph.classList.add('hide'); el.classList.add('live'); }
  else { if (v.srcObject) v.srcObject = null; v.classList.add('off'); ph.classList.remove('hide'); el.classList.remove('live'); ph.querySelector('b').textContent = (name || '?')[0].toUpperCase(); ph.querySelector('span').textContent = text; }
}
function paintCam() {
  if (!$('#camPane') || !snap) return;
  if (camSpecAvail()) {                                                          // a spectator: both players' cameras, receive only
    [['#camOpp', 'w'], ['#camMe', 'b']].forEach(([sel, c]) => {
      const p = snap.players[c], v = CAM.sv.get(p.name), live = v && v.stream && v.state === 'ok';
      $(sel).classList.remove('me'); $(sel + ' figcaption').textContent = `${p.name} · ${c === 'w' ? 'White' : 'Black'}`;
      camTile($(sel), null, live ? v.stream : null, '', v && v.state === 'bad' ? 'Disconnected' : v && v.on ? 'Connecting…' : 'Camera off', '', p.name);
    });
    $('#camNote').textContent = ''; return;
  }
  $('#camMe').classList.add('me');
  const opp = camOpp();
  $('#camOpp figcaption').textContent = opp || 'Opponent';
  const mineState = CAM.starting ? 'Waiting for permission…' : CAM.on ? '' : 'Camera off';
  camTile($('#camMe'), null, CAM.on ? CAM.stream : null, '', mineState, '', user.name);
  let t = 'Camera off';
  const showing = CAM.remote && CAM.peerOn && CAM.state === 'ok';
  if (!opp) t = 'Waiting for opponent'; else if (CAM.state === 'bad') t = 'Disconnected'; else if (CAM.peerOn && !showing) t = CAM.state === 'retry' ? 'Reconnecting…' : 'Connecting…';
  camTile($('#camOpp'), null, showing ? CAM.remote : null, '', t, '', opp || '?');
  const watching = [...CAM.watchers.keys()].length; $('#camNote').textContent = CAM.on && watching && !$('#camNote').dataset.msg ? `${watching} spectator${watching === 1 ? '' : 's'} watching` : $('#camNote').textContent;
  const b = $('#camToggle'); b.textContent = CAM.starting ? 'Starting…' : CAM.on ? 'Turn camera off' : 'Turn camera on'; b.classList.toggle('on', CAM.on); b.disabled = CAM.starting || !opp;
}
async function camStart() {
  if (CAM.on || CAM.starting || !camAvail()) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.RTCPeerConnection || !window.isSecureContext) return camNote('Camera is not supported in this browser. Chat still works.');
  CAM.starting = true; camNote(''); paintCam();
  let s;
  try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 320, max: 640 }, height: { ideal: 240, max: 480 }, frameRate: { ideal: 15, max: 20 }, facingMode: 'user' } }); }   // the browser asks the player
  catch (e) { CAM.starting = false; paintCam(); return camNote(camError(e)); }
  s.getAudioTracks().forEach((t) => { t.stop(); s.removeTrack(t); });          // never any audio, whatever the browser hands back
  if (!camAvail() || !s.getVideoTracks().length) { s.getTracks().forEach((t) => t.stop()); CAM.starting = false; return paintCam(); }
  CAM.stream = s; CAM.on = true; CAM.starting = false;
  s.getVideoTracks()[0].addEventListener('ended', () => camStop());             // unplugged, or permission taken back
  paintCam(); camChanged();
}
function camStop() {
  if (!CAM.on) return;
  if (CAM.stream) CAM.stream.getTracks().forEach((t) => t.stop());
  CAM.stream = null; CAM.on = false; paintCam(); camChanged();
}
function camClosePC() {
  clearTimeout(CAM.retryT);
  if (CAM.pc) { const pc = CAM.pc; CAM.pc = null; pc.onicecandidate = pc.ontrack = pc.onconnectionstatechange = null; try { pc.close(); } catch {} }
  CAM.remote = null; CAM.early = []; if (CAM.state !== 'bad') CAM.state = 'idle';
}
function camLeave() { camViewersClose(); camSpecStop(true); if (CAM.stream) CAM.stream.getTracks().forEach((t) => t.stop()); CAM.stream = null; CAM.on = false; CAM.starting = false; camClosePC(); camSetTab('chat'); }
// my camera changed: tell the other side, then (if I am the caller) call again
function camChanged() {
  camViewersRefresh();
  camClosePC(); CAM.failN = 0; CAM.state = 'idle'; CAM.seq++;
  if (!camAvail()) return paintCam();
  camSend('poke', null, { on: CAM.on, q: CAM.seq });
  if (camOfferer()) camOffer();
  paintCam();
}
function camTune(sender) {
  try { const p = sender.getParameters(); if (!p.encodings || !p.encodings.length) p.encodings = [{}]; Object.assign(p.encodings[0], { maxBitrate: 140000, maxFramerate: 15 }); p.degradationPreference = 'maintain-framerate'; sender.setParameters(p).catch(() => {}); } catch {}
}
function camMakePC(n) {
  camClosePC();
  const pc = new RTCPeerConnection({ iceServers: RTC.ice || [{ urls: 'stun:stun.l.google.com:19302' }] });
  CAM.pc = pc; CAM.nid = n; CAM.state = 'wait';
  pc.onicecandidate = (e) => { if (e.candidate && CAM.pc === pc) camSend('ice', e.candidate.toJSON(), { n, tc: CAM.peerConn }); };
  pc.ontrack = (e) => { if (CAM.pc !== pc) return; CAM.remote = e.streams[0] || new MediaStream([e.track]); paintCam(); };
  pc.onconnectionstatechange = () => {
    if (CAM.pc !== pc) return;
    const st = pc.connectionState;
    if (st === 'connected') { CAM.state = 'ok'; CAM.failN = 0; camNote(''); clearTimeout(CAM.retryT); paintCam(); }
    else if (st === 'failed' || st === 'disconnected') camRetry();
  };
  CAM.retryT = setTimeout(() => { if (CAM.pc === pc && CAM.state === 'wait') camRetry(); }, 20000);
  setTimeout(() => {                                                          // still not connected after 10s: say why
    if (CAM.pc !== pc || CAM.state === 'ok') return;
    const ice = pc.iceConnectionState;
    camNote(!rtLobbyLive ? 'Connecting is slow: live updates are off, using the slower fallback.' : ice === 'checking' || ice === 'failed' ? 'Your network is blocking direct video. Try the same Wi-Fi, or ask the host to set up a TURN relay (TURN_URL).' : '');
  }, 10000);
  return pc;
}
// a connection that dropped: try again a few times (the caller calls, the other side asks), then show Disconnected
function camRetry() {
  camClosePC();
  if (!camAvail() || !(CAM.on || CAM.peerOn)) return paintCam();
  if (++CAM.failN > 4) { CAM.state = 'bad'; return paintCam(); }
  CAM.state = 'retry'; paintCam();
  CAM.retryT = setTimeout(() => { if (!camAvail() || CAM.pc) return; if (camOfferer()) camOffer(); else camSend('poke', null, { on: CAM.on, q: CAM.seq }); }, 1500 * CAM.failN);
}
async function camOffer() {
  if (!camAvail() || !(CAM.on || CAM.peerOn)) return;
  const n = ++CAM.oid, pc = camMakePC(n);
  try {
    const tr = pc.addTransceiver('video', { direction: CAM.on ? 'sendrecv' : 'recvonly' });
    if (CAM.on) { await tr.sender.replaceTrack(CAM.stream.getVideoTracks()[0]); camTune(tr.sender); }
    const o = await pc.createOffer(); await pc.setLocalDescription(o);
    if (CAM.pc === pc) camSend('offer', { type: o.type, sdp: o.sdp }, { n, on: CAM.on, q: CAM.seq });
  } catch (e) { if (CAM.pc === pc) camRetry(); }
}
// handshake messages can arrive by push and by polling: apply each once. Polling runs only while push is down.
const CAMSEEN = new Set();
function camPollTick() {
  if (view !== 'game' || !snap || !(camAvail() || camSpecAvail())) return;
  if (rtLobbyLive || document.hidden) return;
  // no push (polling fallback): every 1.5 s while a camera is in use here, every 4.5 s otherwise (someone starting one)
  if (++CAM.pollN % 3 && !(CAM.on || CAM.peerOn || CAM.starting || CAM.state !== 'idle' || CAM.tab === 'cam' || CAM.watchT || (CAM.watchers && CAM.watchers.size))) return;
  const from = [...new Set([camOpp(), ...CAM.watchers.keys(), ...(snap.players ? ['w', 'b'].map((c) => snap.players[c] && snap.players[c].name) : [])].filter((x) => x && x !== user.name)), ...(camAvail() ? ['_w'] : [])];
  api('cam_poll', { from }).then(async (r) => { if (r.ok) for (const x of r.sigs) await camOnSignal(x); });
}
setInterval(camPollTick, 1500);
async function camOnSignal(ev) {
  if (ev.id) { if (CAMSEEN.has(ev.id)) return; CAMSEEN.add(ev.id); if (CAMSEEN.size > 200) CAMSEEN.delete(CAMSEEN.values().next().value); }
  if (view !== 'game' || !snap || ev.code !== gameCode) return;
  if (camSpecAvail()) return camSpecSignal(ev);
  if (camAvail() && ev.f !== camOpp()) return camViewerSignal(ev);              // a spectator asking to watch
  if (!camAvail() || ev.f !== camOpp()) return;
  if (ev.tc && ev.tc !== RTC.conn) return;                                    // meant for another tab of mine
  try {
    switch (ev.t) {
      case 'who': camSend('here', null, { on: CAM.on, q: CAM.seq, tc: ev.fc }); if (CAM.on && camOfferer()) camOffer(); break;   // they (re)joined: say where I am; call them if my camera is on
      case 'here': if (ev.on !== CAM.peerOn || ev.fc !== CAM.peerConn) { CAM.peerOn = ev.on; CAM.peerConn = ev.fc; paintCam(); if (camOfferer() && (CAM.on || CAM.peerOn) && !CAM.pc) camOffer(); else if (!camOfferer() && CAM.on && !CAM.pc) camSend('poke', null, { on: true, q: CAM.seq }); } break;
      case 'poke':
        if (ev.q <= CAM.peerSeq && ev.fc === CAM.peerConn) return;            // old news: that negotiation is already under way
        CAM.peerSeq = ev.q; CAM.peerConn = ev.fc; CAM.peerOn = ev.on; CAM.lastN = 0; camClosePC(); CAM.failN = 0; CAM.state = 'idle'; paintCam();
        if (camOfferer() && (CAM.on || CAM.peerOn)) camOffer();
        break;
      case 'offer': {
        if (camOfferer() || ev.q < CAM.peerSeq || (ev.fc === CAM.peerConn && ev.q === CAM.peerSeq && ev.n <= CAM.lastN)) return;
        CAM.peerSeq = ev.q; CAM.peerConn = ev.fc; CAM.peerOn = ev.on; CAM.lastN = ev.n;
        const pc = camMakePC(ev.n);
        await pc.setRemoteDescription(ev.d);
        const tr = pc.getTransceivers().find((x) => x.receiver && x.receiver.track && x.receiver.track.kind === 'video');
        if (tr) { if (CAM.on) { tr.direction = 'sendrecv'; await tr.sender.replaceTrack(CAM.stream.getVideoTracks()[0]); camTune(tr.sender); } else tr.direction = 'recvonly'; }
        for (const c of CAM.early.filter((x) => x.n === ev.n)) await pc.addIceCandidate(c.d).catch(() => {});
        CAM.early = [];
        const a = await pc.createAnswer(); await pc.setLocalDescription(a);
        if (CAM.pc === pc) camSend('answer', { type: a.type, sdp: a.sdp }, { n: ev.n, tc: ev.fc, on: CAM.on });
        paintCam(); break;
      }
      case 'answer':
        if (!CAM.pc || ev.n !== CAM.nid || CAM.pc.signalingState !== 'have-local-offer') return;
        CAM.peerConn = ev.fc; CAM.peerOn = ev.on;
        await CAM.pc.setRemoteDescription(ev.d); paintCam(); break;
      case 'ice':
        if (CAM.pc && ev.n === CAM.nid && CAM.pc.remoteDescription) await CAM.pc.addIceCandidate(ev.d).catch(() => {});
        else if (!CAM.pc || ev.n >= CAM.lastN) CAM.early.push({ n: ev.n, d: ev.d });   // arrived before the offer: keep it for a moment
        if (CAM.early.length > 40) CAM.early.shift();
        break;
    }
  } catch (e) { camRetry(); }
}
// ---- players: send my video to spectators who asked (at most CAM_MAX_VIEWERS) ----
CAM.vpc = new Map(); CAM.sv = new Map(); CAM.watchers = new Map();
function camViewerClose(name) { const v = CAM.vpc.get(name); if (v) { v.pc.onicecandidate = v.pc.onconnectionstatechange = null; try { v.pc.close(); } catch {} CAM.vpc.delete(name); } }
function camViewersClose() { for (const n of [...CAM.vpc.keys()]) camViewerClose(n); }
function camViewersRefresh() {                                                  // my camera started or stopped: re-send, or tell them it is off
  camViewersClose();
  for (const [n, at] of [...CAM.watchers]) if (Date.now() - at > 75000) CAM.watchers.delete(n);
  [...CAM.watchers.keys()].slice(0, CAM_MAX_VIEWERS).forEach((n) => (CAM.on ? camViewerOffer(n) : camSend('poke', null, { to: n, on: false })));
}
async function camViewerOffer(name) {
  camViewerClose(name);
  if (!CAM.on || !camAvail() || CAM.vpc.size >= CAM_MAX_VIEWERS) return;
  const pc = new RTCPeerConnection({ iceServers: RTC.ice || [{ urls: 'stun:stun.l.google.com:19302' }] }), n = ++CAM.oid;
  CAM.vpc.set(name, { pc, n });
  pc.onicecandidate = (e) => { const v = CAM.vpc.get(name); if (e.candidate && v && v.pc === pc) camSend('ice', e.candidate.toJSON(), { to: name, n }); };
  pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) { const v = CAM.vpc.get(name); if (v && v.pc === pc) camViewerClose(name); } };
  try {
    const tr = pc.addTransceiver('video', { direction: 'sendonly' });
    await tr.sender.replaceTrack(CAM.stream.getVideoTracks()[0]); camTune(tr.sender);
    const o = await pc.createOffer(); await pc.setLocalDescription(o);
    camSend('offer', { type: o.type, sdp: o.sdp }, { to: name, n });
  } catch (e) { camViewerClose(name); }
}
async function camViewerSignal(ev) {
  try {
    if (ev.t === 'watch') {
      CAM.watchers.set(ev.f, Date.now());
      for (const [k, at] of [...CAM.watchers]) if (Date.now() - at > 75000) { CAM.watchers.delete(k); camViewerClose(k); }
      { const old = CAM.vpc.get(ev.f); if (CAM.on && (!old || old.pc.connectionState !== 'connected')) camViewerOffer(ev.f); }   // asking again means they have no video yet
      paintCam();
    } else if (ev.t === 'unwatch') { CAM.watchers.delete(ev.f); camViewerClose(ev.f); paintCam(); }
    else if (ev.t === 'answer') { const v = CAM.vpc.get(ev.f); if (v && v.n === ev.n && v.pc.signalingState === 'have-local-offer') await v.pc.setRemoteDescription(ev.d); }
    else if (ev.t === 'ice') { const v = CAM.vpc.get(ev.f); if (v && v.n === ev.n && v.pc.remoteDescription) await v.pc.addIceCandidate(ev.d).catch(() => {}); }
  } catch (e) { camViewerClose(ev.f); }
}
// ---- spectators: ask both players for their video (only while the camera tab is open), receive only ----
function camSpecWatch() {
  clearInterval(CAM.watchT);
  let n = 0;
  const ask = () => { n++; ['w', 'b'].forEach((c) => { const v = CAM.sv.get(snap.players[c].name); if (!(v && v.state === 'ok') || n % 3 === 0) camSend('watch', null, { to: snap.players[c].name }); }); };   // keep-alive every 30s, and again soon for anyone I have no video from
  ask(); CAM.watchT = setInterval(() => { if (!camSpecAvail() || CAM.tab !== 'cam') return camSpecStop(); ask(); }, 10000);
  paintCam();
}
function camSpecStop(silent) {
  clearInterval(CAM.watchT);
  if (!silent && snap && snap.players && snap.players.w && snap.players.b && camSpecAvail()) ['w', 'b'].forEach((c) => camSend('unwatch', null, { to: snap.players[c].name }));
  for (const v of CAM.sv.values()) { try { v.pc.close(); } catch {} }
  CAM.sv.clear();
}
async function camSpecSignal(ev) {
  const p = ['w', 'b'].map((c) => snap.players[c]).find((x) => x && x.name === ev.f);
  if (!p || CAM.tab !== 'cam') return;
  try {
    if (ev.t === 'poke') { if (!ev.on) { const v = CAM.sv.get(p.name); if (v) { try { v.pc.close(); } catch {} } CAM.sv.set(p.name, { on: false, state: 'idle' }); paintCam(); } }
    else if (ev.t === 'offer') {
      const old = CAM.sv.get(p.name); if (old && old.pc) { try { old.pc.close(); } catch {} }
      const pc = new RTCPeerConnection({ iceServers: RTC.ice || [{ urls: 'stun:stun.l.google.com:19302' }] }), v = { pc, on: true, state: 'wait', stream: null, n: ev.n, early: [] };
      CAM.sv.set(p.name, v);
      pc.onicecandidate = (e) => { if (e.candidate && CAM.sv.get(p.name) === v) camSend('ice', e.candidate.toJSON(), { to: p.name, n: ev.n }); };
      pc.ontrack = (e) => { v.stream = e.streams[0] || new MediaStream([e.track]); paintCam(); };
      pc.onconnectionstatechange = () => { if (CAM.sv.get(p.name) !== v) return; if (pc.connectionState === 'connected') v.state = 'ok'; else if (['failed', 'disconnected'].includes(pc.connectionState)) v.state = 'bad'; paintCam(); };
      await pc.setRemoteDescription(ev.d);
      for (const c of v.early) await pc.addIceCandidate(c).catch(() => {});
      v.early = [];
      const a = await pc.createAnswer(); await pc.setLocalDescription(a);
      camSend('answer', { type: a.type, sdp: a.sdp }, { to: p.name, n: ev.n }); paintCam();
    } else if (ev.t === 'ice') {
      const v = CAM.sv.get(p.name);
      if (v && v.pc && v.n === ev.n && v.pc.remoteDescription) await v.pc.addIceCandidate(ev.d).catch(() => {});
      else if (v && v.early) v.early.push(ev.d);
    }
  } catch (e) { /* the next offer starts over */ }
}
// a game page that just opened (or came back after a reconnect) asks where the other camera is
function camHello() { if (camAvail() && camOpp()) camSend('who', null, { q: CAM.seq }); else if (camSpecAvail() && CAM.tab === 'cam') camSpecWatch(); }
$('#tabCam').onclick = () => camSetTab('cam');
$('#tabChat').onclick = () => camSetTab('chat');
$('#camToggle').onclick = () => (CAM.on ? camStop() : camStart());
document.addEventListener('visibilitychange', () => { if (CAM.stream) CAM.stream.getVideoTracks().forEach((t) => { t.enabled = !document.hidden; }); });   // a hidden tab sends black frames: almost no bandwidth or CPU


// ---------- Learn: interactive courses (content in lessons.js, checked by scripts/check-lessons.js) ----------
let LS = null, learnCourse = 'openings';
const learnDone = () => { try { return JSON.parse(localStorage.getItem('chess:learn')) || {}; } catch { return {}; } };
function markLessonDone(id) { const d = learnDone(); d[id] = Date.now(); try { localStorage.setItem('chess:learn', JSON.stringify(d)); } catch {} }
const uciOf = (m) => Chess.sqName(m.from) + Chess.sqName(m.to) + (m.promo ? m.promo.toLowerCase() : '');
async function enterLearn(courseId, slug) {   // slug: straight to that lesson (/learn-fork), or '7days': the 7-day course
  stopLobby(); stopGame(); stopAdmin();
  view = 'learn'; gameCode = null; LS = null;
  inWeek = slug === '7days'; setUrl(inWeek ? '/7days' : '/?learn');
  show('learn');
  $('#lessonView').classList.add('hidden'); $('#learnHome').classList.toggle('hidden', inWeek); $('#weekHome').classList.toggle('hidden', !inWeek);
  if (inWeek) { if (!user) document.title = 'Beat Your Friend at Chess in 7 Days: Free Course'; paintWeek(); }
  if (courseId) learnCourse = courseId;
  if (!window.COURSES) {
    $('#ccards').innerHTML = [0, 1, 2].map(() => '<div class="ccard"><h3><span class="sk" style="width:110px"></span></h3><p><span class="sk" style="width:90%"></span></p><div class="pbar"></div></div>').join('');
    $('#lessonList').innerHTML = '<div class="lrow"><span class="sk" style="width:30px;height:30px;border-radius:50%"></span><span><span class="sk" style="width:180px"></span></span><span></span></div>';
    try { await loadScript('lessons.js'); } catch { $('#lessonList').innerHTML = '<div class="muted empty">Could not load the lessons. Check your connection.</div>'; return; }
  }
  if (slug) for (const [cid, c] of Object.entries(COURSES)) { const i = c.lessons.findIndex((l) => l.id.replace(/^\w+-/, '') === slug); if (i >= 0) { learnCourse = cid; paintCourses(); return openLesson(cid, i); } }
  paintCourses();
}
function paintCourses() {
  const done = learnDone();
  $('#ccards').innerHTML = Object.entries(COURSES).map(([id, c]) => {
    const n = c.lessons.length, k = c.lessons.filter((l) => done[l.id]).length;
    return `<div class="ccard ${id === learnCourse ? 'on' : ''}" data-course="${id}" tabindex="0" role="button" aria-pressed="${id === learnCourse}"><h3>${c.title}</h3><p>${c.blurb}</p><div class="pbar"><i style="width:${Math.round((100 * k) / n)}%"></i></div><div class="pnum">${k} / ${n} lessons</div></div>`;
  }).join('');
  const c = COURSES[learnCourse];
  $('#lessonList').innerHTML = c.lessons.map((l, i) => `<div class="lrow ${done[l.id] ? 'done' : ''}" data-lesson="${i}" tabindex="0" role="button"><span class="lnum">${done[l.id] ? '✓' : i + 1}</span><span><b><a href="/learn-${l.id.replace(/^\w+-/, '')}" tabindex="-1" style="color:inherit;text-decoration:none">${l.title}</a></b><span class="muted">${l.summary}</span></span><button class="small ${done[l.id] ? '' : 'primary'}">${done[l.id] ? 'Review' : 'Start'}</button></div>`).join('');
}
$('#ccards').addEventListener('click', (e) => { const c = e.target.closest('[data-course]'); if (c) { learnCourse = c.dataset.course; paintCourses(); } });
$('#lessonList').addEventListener('click', (e) => { if (e.target.closest('a')) { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); } const r = e.target.closest('[data-lesson]'); if (r) openLesson(learnCourse, +r.dataset.lesson); });

// ----- the 7-day course (/7days, the link in the Instagram bio): six of the lessons, then a game with a friend -----
// The clock is each visitor's own: seven days from the first day they open, kept in this browser
let inWeek = false, weekTimer = 0;
const WEEK_MS = 7 * 864e5, WEEK = [['scholar', 'op-scholar', 'Survive the opening', 'Stop getting checkmated early'], ['fork', 'mg-fork', 'Hit two pieces at once', 'They can only save one'], ['pin', 'mg-pin', 'Freeze their pieces', 'Make a piece that can’t run'],
  ['discovered', 'mg-discovered', 'The move that flipped the board', 'Move one piece, a different one attacks'], ['backrank', 'mg-backrank', 'Trap their king', 'Use their own pawns against them'], ['queen', 'eg-queen', 'Finish them', 'Checkmate with just a queen and king']];
const weekStart = () => { try { return +localStorage.getItem('chess:week') || 0; } catch { return 0; } };
const weekSet = () => { try { localStorage.setItem('chess:week', Date.now()); } catch {} };
function paintWeek() {
  const done = learnDone(), days = [...WEEK.map(([s, id, t, d]) => ({ href: '/learn-' + s, t, d, ok: !!done[id] })), { href: '/', t: 'Play them', d: 'Send your friend one link and start' }], next = days.findIndex((x) => !x.ok);
  $('#weekHome').innerHTML = `${new Date().getMonth() === 0 ? '<div class="wktag">New Year challenge</div>' : ''}<h1>Beat your friend in 7 days</h1><div class="muted" style="font-weight:600">One trick a day, played on a real board. Free, no account needed.</div>
    <div class="wkclock" id="wkClock"></div><a class="wkgo" href="${days[next].href}">${next === 6 ? 'Day 7: play your friend' : `${next || weekStart() ? 'Go to' : 'Start'} day ${next + 1}`}</a>
    <ol class="wkdays">${days.map((x, i) => `<li class="${x.ok ? 'done' : i === 3 ? 'star' : ''}"><a href="${x.href}"><i>${x.ok ? '✓' : i + 1}</i><span><b>${x.t}</b><span>${x.d}</span></span></a></li>`).join('')}</ol>`;
  const tick = () => {
    const box = $('#wkClock'); if (!box || $('#weekHome').classList.contains('hidden') || view !== 'learn') return clearInterval(weekTimer);
    const at = weekStart(), left = at ? Math.min(WEEK_MS, at + WEEK_MS - Date.now()) : WEEK_MS;
    if (next === 6 || left <= 0) { clearInterval(weekTimer); box.innerHTML = next === 6 ? '<p>All six tricks done. Now go and win.</p>' : `<p>Your 7 days are up, with ${days.filter((x) => x.ok).length} of 6 tricks done. <button type="button" class="pzlink" id="wkAgain">Give me 7 more</button></p>`; return; }
    const s = Math.floor(left / 1000), two = (n) => String(n).padStart(2, '0');
    box.innerHTML = `<div class="wktime" role="timer">${[[Math.floor(s / 86400), 'days'], [two(Math.floor(s / 3600) % 24), 'hours'], [two(Math.floor(s / 60) % 60), 'minutes'], [two(s % 60), 'seconds']].map(([n, w]) => `<div><b>${n}</b><span>${w}</span></div>`).join('')}</div><p>${at ? 'left to learn all six tricks' : 'Your clock starts when you open day 1'}</p>`;
  };
  clearInterval(weekTimer); weekTimer = setInterval(tick, 1000); tick();
}
$('#weekHome').addEventListener('click', (e) => {
  if (e.target.closest('#wkAgain')) { weekSet(); return paintWeek(); }
  const a = e.target.closest('a'), w = a && WEEK.find((x) => '/learn-' + x[0] === a.getAttribute('href')); if (!w) return;
  if (!weekStart()) weekSet();
  if (e.metaKey || e.ctrlKey || e.shiftKey || !window.COURSES) return;   // the lessons are still loading: the link opens the lesson's own page
  e.preventDefault(); for (const [cid, c] of Object.entries(COURSES)) { const i = c.lessons.findIndex((l) => l.id === w[1]); if (i >= 0) { learnCourse = cid; window.scrollTo(0, 0); return openLesson(cid, i); } }
});
$('#wkCard').onclick = (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); window.scrollTo(0, 0); enterLearn(null, '7days'); };

function openLesson(cid, idx, L0) {   // cid 'ask': an opening trainer from Ask the coach, passed in as L0
  const L = L0 || COURSES[cid].lessons[idx];
  LS = { cid, idx, L, part: 0, step: 0, st: null, sel: null, legal: [], last: null, tries: 0, busy: false, mark: [], flip: L.side === 'b' };
  if (cid === 'ask') inWeek = false;
  $('#learnHome').classList.add('hidden'); $('#weekHome').classList.add('hidden'); $('#lessonView').classList.remove('hidden');
  $('#lcrumb').textContent = cid === 'ask' ? `Coach · opening trainer${L.trainer.memory ? ' · from memory' : ''}` : `${COURSES[cid].title} · lesson ${idx + 1} of ${COURSES[cid].lessons.length}`;
  $('#ltitle').textContent = L.title;
  $('#lBack').textContent = cid === 'ask' ? (trainFrom === 'study' ? 'Back to Study' : 'Back to coach') : inWeek ? 'Back to your 7 days' : 'Back to course';
  if (cid !== 'ask') { setUrl('/learn-' + L.id.replace(/^\w+-/, '')); if (!user) document.title = `${L.title}: Free Interactive Chess Lesson`; }
  const k = cid === 'ask' ? null : lessonKept(), P = k && k.id === L.id && L.parts[k.part];
  if (!P || !(k.step < P.steps.length) || !(k.part || k.step)) return startPart(0);
  startPart(k.part);                                                    // back where they left off: play the finished steps on the board
  for (; LS.step < k.step; LS.step++) { const m = lessonSolution(), S = lstep(); LS.st = Chess.apply(LS.st, m); LS.last = m; if (S.reply) { const r = Chess.findUci(LS.st, S.reply); LS.st = Chess.apply(LS.st, r); LS.last = r; } }
  $('#lmsgs').innerHTML = ''; lsay('You are back where you left off. Press Restart to begin again.', ''); lsay(lstep().say, 'task'); paintLesson();
}
const lessonKept = () => { try { return JSON.parse(localStorage.getItem('chess:lstep')); } catch { return null; } };
const lessonKeep = (part, step) => { if (LS.cid !== 'ask') try { part || step ? localStorage.setItem('chess:lstep', JSON.stringify({ id: LS.L.id, part, step })) : localStorage.removeItem('chess:lstep'); } catch {} };
function startPart(pi) {
  const P = LS.L.parts[pi];
  Object.assign(LS, { part: pi, step: 0, sel: null, legal: [], last: null, tries: 0, busy: false, mark: [] });
  LS.st = P.fen ? Chess.fromFEN(P.fen) : Chess.initial();
  for (const u of P.pre || []) { const m = Chess.findUci(LS.st, u); LS.last = m; LS.st = Chess.apply(LS.st, m); }
  $('#lmsgs').innerHTML = '';
  $('#lNext').classList.add('hidden');
  if (pi === 0 || P.intro) lsay(P.intro, '');
  lsay(lstep().say, 'task');
  paintLesson();
}
const lstep = () => LS.L.parts[LS.part].steps[LS.step];
function lsay(text, cls) {
  if (!text) return;
  const box = $('#lmsgs');
  if (/bad|tip/.test(cls)) box.querySelectorAll('.lm.bad, .lm.tip').forEach((x) => x.remove());   // one hint at a time, not a pile
  box.insertAdjacentHTML('beforeend', `<div class="lm ${cls}">${esc(text)}</div>`);
  box.scrollTop = box.scrollHeight;
}
function paintLesson() {
  if (!LS) return;
  const bd = $('#lboard'), st = LS.st;
  const targets = new Map(LS.legal.filter((m) => m.from === LS.sel).map((m) => [m.to, m]));
  let h = '';
  for (let i = 0; i < 64; i++) {
    const sq = LS.flip ? 63 - i : i, r = sq >> 3, c = sq & 7, p = st.board[sq], t = targets.get(sq);
    let cls = 'sq ' + ((r + c) % 2 ? 'd' : 'l');
    if (LS.last && (sq === LS.last.from || sq === LS.last.to)) cls += ' last';
    if (sq === LS.sel) cls += ' sel';
    if (t) cls += ' hint' + (p || t.enPassant ? ' cap' : '');
    if (LS.mark.includes(sq)) cls += ' hintsq';
    if (p && p[0] === LS.L.side && !LS.busy) cls += ' mine';
    h += `<div class="${cls}" data-sq="${sq}">${p ? pieceHTML(p) : ''}${i % 8 === 0 ? `<span class="coord r">${8 - (LS.flip ? 7 - (i >> 3) : i >> 3)}</span>` : ''}${i >= 56 ? `<span class="coord f">${'abcdefgh'[LS.flip ? 7 - (i & 7) : i & 7]}</span>` : ''}</div>`;
  }
  bd.innerHTML = h;
  // progress dots across the whole lesson
  let dots = '';
  LS.L.parts.forEach((P, pi) => P.steps.forEach((_, si) => {
    const doneDot = pi < LS.part || (pi === LS.part && si < LS.step), cur = pi === LS.part && si === LS.step;
    dots += `<i class="${doneDot ? 'on' : cur ? 'cur' : ''}"></i>`;
  }));
  $('#ldots').innerHTML = dots;
}
$('#lboard').addEventListener('click', (e) => {
  const el = e.target.closest('.sq'); if (!el || !LS || LS.busy || !lstep() || LS.st.turn !== LS.L.side) return;
  const sq = +el.dataset.sq, p = LS.st.board[sq];
  if (LS.sel !== null) {
    const cand = LS.legal.filter((m) => m.from === LS.sel && m.to === sq);
    if (cand.length) return lessonMove(cand.find((m) => !m.promo || m.promo === 'Q') || cand[0]);
  }
  if (p && p[0] === LS.L.side && sq !== LS.sel) { LS.sel = sq; LS.legal = Chess.legalMoves(LS.st); }
  else { LS.sel = null; LS.legal = []; }
  paintLesson();
});
// drag a piece too, as on the other boards
let ldrag = null;
$('#lboard').addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.sq'); if (e.button || !el || !LS || LS.busy || !lstep() || LS.st.turn !== LS.L.side) return;
  const p = LS.st.board[+el.dataset.sq]; if (p && p[0] === LS.L.side) ldrag = { sq: +el.dataset.sq, p, x: e.clientX, y: e.clientY, w: el.offsetWidth, g: null };
});
document.addEventListener('pointermove', (e) => {
  const d = ldrag; if (!d) return;
  if (!d.g) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6 || !LS) return;
    LS.sel = d.sq; LS.legal = Chess.legalMoves(LS.st); paintLesson();
    const from = $(`#lboard .sq[data-sq="${d.sq}"]`); if (from) from.classList.add('dragging');
    d.g = document.createElement('div'); d.g.className = 'dragghost'; d.g.style.width = d.g.style.height = d.w * 1.1 + 'px'; d.g.innerHTML = pieceHTML(d.p); document.body.appendChild(d.g); document.body.classList.add('grabbing');
  }
  d.g.style.left = e.clientX + 'px'; d.g.style.top = e.clientY + 'px'; d.g.style.transform = 'translate(-50%, -30%)';
});
const ldragEnd = (e) => {
  const d = ldrag; ldrag = null; if (!d || !d.g) return;
  d.g.remove(); document.body.classList.remove('grabbing');
  if (!LS || view !== 'learn') return;
  const at = e.type === 'pointerup' && document.elementFromPoint(e.clientX, e.clientY), el = at && at.closest('#lboard .sq'), to = el ? +el.dataset.sq : null;
  const c = LS.legal.filter((m) => m.from === d.sq && m.to === to);
  if (c.length) return lessonMove(c.find((m) => !m.promo || m.promo === 'Q') || c[0]);
  if (to !== d.sq) { LS.sel = null; LS.legal = []; }
  paintLesson();
};
document.addEventListener('pointerup', ldragEnd); document.addEventListener('pointercancel', ldragEnd);
function lessonMove(m) {
  const S = lstep(), u = uciOf(m), after = Chess.apply(LS.st, m);
  const ok = S.accept === 'mate' ? Chess.status(after).reason === 'checkmate' : (S.move || []).includes(u);
  LS.sel = null; LS.legal = [];
  if (!ok) {
    LS.tries++;
    sfx('check');
    lsay(LS.tries >= 2 ? 'Not quite. Stuck? Press Hint.' : 'Not quite. Try again.', 'bad');
    paintLesson();
    const el = $(`#lboard .sq[data-sq="${m.to}"]`); if (el) el.classList.add('wrong');
    return;
  }
  const capture = !!(LS.st.board[m.to] || m.enPassant);
  LS.st = after; LS.last = m; LS.mark = []; LS.tries = 0;
  sfx(Chess.status(after).check ? 'check' : capture ? 'capture' : 'move');
  lsay(S.why || 'Correct!', 'good');
  if (S.reply) {
    LS.busy = true; paintLesson();
    setTimeout(() => {
      if (!LS) return;
      const r = Chess.findUci(LS.st, S.reply), cap = !!(LS.st.board[r.to] || r.enPassant);
      LS.st = Chess.apply(LS.st, r); LS.last = r; LS.busy = false;
      sfx(Chess.status(LS.st).check ? 'check' : cap ? 'capture' : 'move');
      nextLessonStep();
    }, 550);
  } else nextLessonStep();
}
function nextLessonStep() {
  LS.step++;
  const P = LS.L.parts[LS.part];
  if (LS.step < P.steps.length) { lessonKeep(LS.part, LS.step); lsay(lstep().say, 'task'); return paintLesson(); }
  if (LS.part + 1 < LS.L.parts.length) {
    lessonKeep(LS.part + 1, 0);
    $('#lNext').textContent = 'Next position'; $('#lNext').classList.remove('hidden'); $('#lNext').dataset.go = 'part';
    return paintLesson();
  }
  sfx('end');
  if (LS.cid === 'ask') {
    lsay((LS.L.trainer.memory ? 'Perfect, all from memory! ' : 'Line complete! ') + LS.L.outro, 'done');
    $('#lNext').textContent = LS.L.trainer.memory ? 'Again from memory' : 'Now play it from memory'; $('#lNext').classList.remove('hidden'); $('#lNext').dataset.go = 'memory';
    return paintLesson();
  }
  markLessonDone(LS.L.id); lessonKeep(0, 0);
  lsay('Lesson complete! ' + (LS.L.outro || ''), 'done');
  if (document.body.classList.contains('visitor')) $('#lmsgs').insertAdjacentHTML('beforeend', `<div class="lm lmgo">${offFeat('guest') ? '' : 'Try it on a friend: <a class="pzlink" href="/">play one now, no account needed</a>. '}Or do a real puzzle: <button type="button" class="pzlink" data-vpz>open one</button></div>`), $('#lmsgs').scrollTop = 1e6;
  const more = LS.idx + 1 < COURSES[LS.cid].lessons.length;
  $('#lNext').textContent = inWeek ? 'Back to your 7 days' : more ? 'Next lesson' : 'Back to course'; $('#lNext').classList.remove('hidden'); $('#lNext').dataset.go = more && !inWeek ? 'lesson' : 'home';
  paintLesson();
}
function lessonSolution() {
  const S = lstep(); if (!S) return null;
  for (const u of S.move || []) { const m = Chess.findUci(LS.st, u); if (m) return m; }
  return Chess.legalMoves(LS.st).find((m) => Chess.status(Chess.apply(LS.st, m)).reason === 'checkmate');
}
$('#lHint').onclick = () => { if (!LS || LS.busy) return; const m = lessonSolution(); if (!m) return; LS.mark = [m.from]; lsay('Hint: move the highlighted piece.', 'tip'); paintLesson(); };
$('#lShow').onclick = () => { if (!LS || LS.busy) return; const m = lessonSolution(); if (!m) return; LS.mark = [m.from, m.to]; lsay('Play the highlighted move: from the first square to the second.', 'tip'); paintLesson(); };
$('#lRestart').onclick = () => { if (LS) { lessonKeep(0, 0); startPart(0); } };
$('#lBack').onclick = () => (LS && LS.cid === 'ask' ? (trainFrom === 'study' ? enterStudy() : enterCoach()) : enterLearn(LS ? LS.cid : learnCourse, inWeek ? '7days' : undefined));
$('#lNext').onclick = () => {
  const go = $('#lNext').dataset.go;
  if (go === 'part') startPart(LS.part + 1);
  else if (go === 'memory') openLesson('ask', 0, CoachAsk.trainer(LS.L.trainer.name, LS.L.trainer.side, true));
  else if (go === 'lesson') openLesson(LS.cid, LS.idx + 1);
  else enterLearn(LS.cid, inWeek ? '7days' : undefined);
};
$('#navLearn').onclick = () => enterLearn();
let puzzlesP = null, dailyP = null;
const dailyJs = () => dailyP || (dailyP = loadScript('/daily.js').catch((e) => { dailyP = null; throw e; }));
const loadDaily = () => offFeat('daily') ? ($('#dailycard').classList.add('hidden'), $('#navPuzzles').classList.remove('dlydue')) : dailyJs().then(() => DailyPz.load()).catch(() => {});   // the daily puzzle's streak card (public/daily.js)
// A page whose script loads the first time it's opened: open it once loaded, unless the player went to another screen
// meanwhile (a slow connection must not pull them back). If it can't load, say so rather than doing nothing.
async function lazyOpen(load, open) {
  const s = showSeq;
  try { await load(); } catch {
    if (s !== showSeq) return;
    if (view === 'welcome' && user) enterLobby();                     // opened straight from a link: somewhere to be
    if (!user) { $('#werr').textContent = 'Could not load. Check your connection, then reload the page.'; return show('welcome'); }
    return showToast('⚠', '<span class="ct-t">Could not load that page. Check your connection and try again.</span>', '');
  }
  if (s === showSeq) return open();
}
// everything the page needs is asked for at once, and already when the mouse reaches the button
const puzzlesJs = () => puzzlesP || (puzzlesP = Promise.all([dailyJs(), loadScript('/boardkit.js'), loadScript('/puzzles.js')]).catch((e) => { puzzlesP = null; throw e; }));
let pzMetaP = null;                                                    // { who, p }: puzzle_meta on its way, for Puzzles.enter
const pzMetaSoon = () => { if (user && !(self.Puzzles && Puzzles.meta) && !(pzMetaP && pzMetaP.who === user.name)) pzMetaP = { who: user.name, p: api('puzzle_meta') }; };
const pzMetaTake = () => { const x = pzMetaP; pzMetaP = null; return x && user && x.who === user.name ? x.p.then((r) => (r.ok ? r : api('puzzle_meta'))) : api('puzzle_meta'); };
const enterPuzzles = (opts) => { if (!opts || opts.reel == null) pzMetaSoon(); return lazyOpen(puzzlesJs, () => Puzzles.enter(opts)); };
$('#navPuzzles').addEventListener('pointerenter', () => { puzzlesJs().catch(() => {}); pzMetaSoon(); });
$('#navPuzzles').onclick = () => enterPuzzles();
// ----- server records: the Hall of Fame and the announcements (public/records.js, loaded when first needed) -----
let recordsP = null;
const recordsJs = () => recordsP || (recordsP = loadScript('/records.js').catch((e) => { recordsP = null; throw e; }));
const enterRecords = () => lazyOpen(recordsJs, () => Records.enter());
$('#navRecords').onclick = () => enterRecords();
// ----- World Championship (public/wc.js, loaded when first needed): the page, the main page banner, the news -----
let wcP = null;
const wcJs = () => wcP || (wcP = loadScript('/wc.js').catch((e) => { wcP = null; throw e; }));
const enterWc = () => lazyOpen(wcJs, () => WcPage.enter());
$('#navWc').onclick = () => enterWc();
// ----- World Championship on the board: the Champion's board and drawn king in their games; during a coronation the king
// is on every game (players can switch that off in Board, pieces & sounds) -----
let wckSig = '';
// The Champion's king: the board's own king, in the same flat line art, picked out in the site's gold (crest, cap and
// top band), with a crown (the site's crown mark) or a cross on top, and optionally a monogram (up to 2 letters or digits)
// set in gold on the base in place of its lower bands, in the site's font. Returns the SVG markup (see wcKingTag).
const WC_FIN = { gold: ['Gold', '#f7c631'] };
const WC_CREST = { crown: 'Crown', cross: 'Cross' };
const wcKingCache = new Map();
function wcKingSvg(k, side) {
  k = k || {}; const c = WC_CREST[k.crest] ? k.crest : 'crown', mono = String(k.mono || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 2), key = `${c}|${mono}|${side}`;
  if (wcKingCache.has(key)) return wcKingCache.get(key);
  const gold = WC_FIN.gold[1], w = side !== 'b', body = 'M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z';
  const crest = c === 'crown'
    ? `<path d="M16.6 11.2l-1.2-6.4 3.9 3.3 3.2-5.4 3.2 5.4 3.9-3.3-1.2 6.4z" fill="${gold}" stroke-width="1.3"/>`
    : `<path d="M21.2 2.6h2.6v2.9h2.9v2.6h-2.9v3.6h-2.6V8.1h-2.9V5.5h2.9z" fill="${gold}" stroke-width="1.2"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${crest}
<path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="${gold}" stroke-linecap="butt" stroke-linejoin="miter"/><path d="${body}" fill="${w ? '#fff' : '#000'}"/>
${w ? '' : '<path d="M32 29.5s8.5-4 6.03-9.65C34.15 14 25 18 22.5 24.5l.01 2.1-.01-2.1C20 18 9.906 14 6.997 19.85c-2.497 5.65 4.853 9 4.853 9" stroke="#ececec"/>'}
<path d="M11.5 30c5.5-3 15.5-3 21 0" stroke="${gold}" stroke-width="2.2"/>${mono ? '' : `<path d="M11.5 33.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0" stroke="${w ? '#000' : '#ececec'}"/>`}<path d="${body}"/></g>
${mono ? `<text x="22.5" y="37.8" text-anchor="middle" style="font-family: var(--font)" font-weight="800" font-size="${mono.length > 1 ? 7.6 : 9}" letter-spacing="${mono.length > 1 ? -0.3 : 0}" fill="${gold}" stroke="#000" stroke-width="${w ? 1.5 : 1}" stroke-linejoin="round" paint-order="stroke">${mono}</text>` : ''}</svg>`;
  wcKingCache.set(key, svg); return svg;
}
// as an inline picture (it can then use the site's font for the monogram, which a picture file can't)
const wcKingTag = (k, side, cls = '', label = '') => wcKingSvg(k, side).replace('<svg ', `<svg class="${cls}" role="img" aria-label="${esc(label || (side === 'b' ? 'Black king' : 'White king'))}" `);
// the title at a glance (WCS): from the main page's check-in, or fetched here when a game or profile is opened straight from a link
let wcsAt = 0, wcsBusy = false;
function setWcs(w) {
  const was = WCS && WCS.champ, sig0 = WCS && JSON.stringify([WCS.board, WCS.king, WCS.coron]);
  WCS = w; wcsAt = Date.now();
  if (was !== WCS.champ) paintKing();
  paintWcBanner();
  if (sig0 !== JSON.stringify([WCS.board, WCS.king, WCS.coron]) && view === 'game' && snap) render();
  if (view === 'profile' && pfData) paintPfWc(pfData.name);
}
function ensureWcs() {
  if (wcsBusy || !user || Date.now() - wcsAt < 60e3) return;
  wcsBusy = true; wcsAt = Date.now();
  api('wc_brief').then((r) => { if (r.ok) setWcs(r.wc); }).catch(() => {}).finally(() => { wcsBusy = false; });
}
function paintWcGame() {
  ensureWcs();
  const P = (snap && snap.players) || {}, names = [P.w, P.b].filter(Boolean).map((x) => x.name.toLowerCase());
  const champ = WCS && WCS.champ && names.includes(WCS.champ.toLowerCase());
  const co = WCS && WCS.coron && WCS.coron.until > Date.now() ? WCS.coron : null;
  let king = null, tag = '', board = champ && WCS.board;
  if (champ) { king = WCS.king; tag = `<b>${esc(board ? board.name : 'World Champion')}</b>: a game of the World Champion, <span class="plink" tabindex="0" role="link" data-name="${esc(WCS.champ)}">${esc(WCS.champ)}</span>`; }
  else if (co && SKIN.coron !== false) { king = co.king; tag = `<b>${co.defence ? 'Title defended' : 'Coronation'}</b>: <span class="plink" tabindex="0" role="link" data-name="${esc(co.name)}">${esc(co.name)}</span>'s king is on every board for ${fmtLeft(co.until - Date.now())} more`; }
  const el = $('#board');
  if (board) { el.style.setProperty('--light', board.l); el.style.setProperty('--dark', board.d); } else { el.style.removeProperty('--light'); el.style.removeProperty('--dark'); }
  const src = king || null, sig = src ? JSON.stringify(src) : '';
  if (sig !== wckSig) { wckSig = sig; for (const e of sqEls) if (e) e._p = null; }
  WCK_SRC = src;
  const t = $('#wcTag'); t.innerHTML = tag ? `<span class="wctro"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg></span><span>${tag}</span>` : ''; t.classList.toggle('hidden', !tag);
}
const fmtLeft = (ms) => { const d = Math.floor(ms / 86400e3), h = Math.floor((ms % 86400e3) / 3600e3), m = Math.max(1, Math.ceil((ms % 3600e3) / 60e3)); return d ? `${d} d ${h} h` : h ? `${h} h` : `${m} min`; };
$('#wcTag').addEventListener('click', (e) => { if (!e.target.closest('.plink')) enterWc(); });
function paintWcBanner() {
  const el = $('#wcBanner'), c = WCS && WCS.cycle; if (!el) return;
  let h = '';
  if (c && c.phase === 'qualify' && c.signupEnd > Date.now()) {
    const d = Math.max(1, Math.ceil((c.signupEnd - Date.now()) / 86400e3));
    h = `<b>Title Race #${c.no}</b><span>The Candidates are open: win them to ${WCS.champ ? `challenge <span class="plink" tabindex="0" role="link" data-name="${esc(WCS.champ)}">${esc(WCS.champ)}</span>` : 'play for the vacant title'}. Sign-ups close in ${d} day${d === 1 ? '' : 's'}.</span>`;
  } else if (c && c.phase === 'qualify') h = `<b>Title Race #${c.no}</b><span>The Candidates are being played.</span>`;
  else if (c && c.phase === 'match' && c.match) h = `<b>Title Race #${c.no}: title match</b><span><span class="plink" tabindex="0" role="link" data-name="${esc(c.match.champ)}">${esc(c.match.champ)}</span> vs <span class="plink" tabindex="0" role="link" data-name="${esc(c.match.challenger)}">${esc(c.match.challenger)}</span>, best of 8.</span>`;
  el.innerHTML = h ? `<div class="wcb-t">${h}</div><button class="small primary" type="button" data-wcopen="1">${c.phase === 'match' ? 'Watch' : 'Open'}</button>` : '';
  el.classList.toggle('hidden', !h);
  tourBanSig = ''; renderTourNext(tourLastNext, tourLastOpen);        // the Candidates invitation gives way to this row
}
$('#wcBanner').addEventListener('click', (e) => { if (e.target.closest('[data-wcopen]')) enterWc(); });
function onWc(d) {
  if (!d) return;
  if (d.champ !== undefined && WCS) { WCS.champ = d.champ ? d.champ.name : null; paintKing(); }
  if (d.text) showToast('🏆', esc(d.text), '<button class="small primary" type="button" data-wcopen="1">Open</button>');
  if (view === 'wcpage' && window.WcPage) WcPage.load();
}
document.addEventListener('click', (e) => { if (e.target.closest('#chatToast [data-wcopen]')) enterWc(); });
// ----- anonymous matchmaking (public/matchmaking.js, loaded when first needed) -----
let anonP = null;
const anonJs = () => anonP || (anonP = loadScript('/matchmaking.js').catch((e) => { anonP = null; throw e; }));
const enterAnon = () => lazyOpen(anonJs, () => Anon.enter());
// someone is waiting for an anonymous game (the server never says who): "up for the challenge?" to everyone online, unless
// you're playing, searching or still placing. Not now (or letting it run out while you're looking) counts as a skip:
// 3 a week and your next rated game has to be an anonymous one (server: mm_skip).
let mmCall = null;
function onMmWait(d) {
  if (!user || !d || !d.call) return;
  if (window.Anon) { Anon.wait(d); if (Anon.st && Anon.st.state !== 'idle') return; }
  if (view === 'mm' || helpPlaying() || (PLACE && PLACE.placing)) return;
  if (view === 'game' && snap && !snap.status.over && (snap.you === 'w' || snap.you === 'b')) return;
  if ($('#chatToast').classList.contains('chmid') && $('#chatToast').classList.contains('show')) return;   // another pop-up is up
  mmCall = d.call;
  api('mm_get').then((r) => {
    if (mmCall !== d.call) return;
    const du = (r.ok && r.duty) || { skips: 0, of: 3 }, left = Math.max(0, du.of - du.skips), boost = +d.boost || 1.5;
    sfx('turn');
    showToast('', '', '');
    const t = $('#chatToast'); t.classList.add('chmid'); t.dataset.mmcall = d.call;
    t.setAttribute('role', 'alertdialog'); t.setAttribute('aria-label', 'Someone wants an anonymous game');
    t.innerHTML = `<div class="chp-av" aria-hidden="true">?<span class="chp-sw">♞</span></div>
      <div class="chp-k">Anonymous game</div><div class="chp-n">Up for the challenge?</div>
      <div class="chp-m">Someone is waiting for an opponent. No names until the game ends.</div>
      <span class="chp-x mmboostx">Boosted: rated ×${esc(String(boost))}, wins and losses count ${esc(String(boost))} times</span>
      <div class="chp-m">You pick the time control together once you're paired.</div>
      <div class="chp-a"><button data-mmcall="skip">Not now</button><button class="primary" data-mmcall="play">Play</button></div>
      <div class="chp-f">${du.on ? 'Your next rated game has to be an anonymous one' : left === 1 ? 'Not now 1 more time this week and your next rated game has to be anonymous' : `${left} Not nows left this week`}</div>`;
    clearTimeout(chatToastTimer);
    chatToastTimer = setTimeout(() => { if (!document.hidden) mmCallAct('skip'); else hideChatToast(); }, 30000);
    const a = document.activeElement; if (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) t.querySelector('[data-mmcall="play"]').focus({ preventScroll: true });
  });
}
function mmCallAct(what) {
  const call = $('#chatToast').dataset.mmcall; hideChatToast(); $('#chatToast').dataset.mmcall = ''; mmCall = null;
  if (!call) return;
  if (what === 'play') return anonJs().then(() => Anon.joinCall());
  api('mm_skip', { call });
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#chatToast').dataset.mmcall && $('#chatToast').classList.contains('show')) mmCallAct('skip'); });
$('#anonBtn').onclick = () => enterAnon();
// a record falls: a big moment everywhere, except over a game (yours or one you watch), where it is a toast
async function onRecord(e) {
  if (!e || !e.cat || !user) return;
  if (view === 'records' && window.Records && Records.data) api('records_get').then((r) => { if (r.ok && view === 'records') { Records.data = r; Records.paint(); } });
  if (view === 'game' && !isArchive()) {
    if (!e._wait || ($('#chatToast').classList.contains('show') && e._wait < 4)) { setTimeout(() => onRecord({ ...e, _wait: (e._wait || 0) + 1 }), e._wait ? 5500 : 3000); return; }   // a moment later, and never over another toast (a milestone, a move)
    showToast(e.fx === 'fire' ? '🔥' : e.fx === 'blunder' ? '🚨' : '🏆', `<span class="ct-n">${esc(e.head)}</span> <span class="ct-t">${esc(e.text)}</span>`, helpPlaying() || !e.game ? '' : 'Tap to see the game');
    if (!helpPlaying() && e.game) $('#chatToast').dataset.game = e.game;
    return;
  }
  try { await recordsJs(); Records.announce(e); } catch {}
}
// Analysis board (public/anboard.js, with the rules in public/analysis.js): loaded the first time it is opened. Runs in the browser only.
let anboardP = null;
const enterAnalysis = (opts) => lazyOpen(() => anboardP || (anboardP = loadScript('/boardkit.js').then(() => loadScript('/analysis.js')).then(() => loadScript('/anboard.js')).catch((e) => { anboardP = null; throw e; })), () => AnBoard.enter(opts));
$('#navAnalysis').onclick = () => enterAnalysis();
// study chat: ask about openings and endgames; board, engine and fallback answers run in the browser (public/study.js)
let studyP = null;
const enterStudy = () => lazyOpen(() => studyP || (studyP = loadScript('/boardkit.js').then(() => loadScript('/studysan.js')).then(() => loadScript('/study.js')).catch((e) => { studyP = null; throw e; })), () => Study.enter());
$('#navStudy').onclick = () => enterStudy();


// ---------- game review: rate every move (runs the engine in a background worker) ----------
const CLS = {
  brilliant: { label: 'Brilliant', sym: '!!', c: '#1baca6' }, great: { label: 'Great', sym: '!', c: '#5c8bb0' },
  best: { label: 'Best', sym: '★', c: '#81b64c' }, excellent: { label: 'Excellent', sym: '✓', c: '#96bc4b' },
  good: { label: 'Good', sym: '✓', c: '#7f9b6b' }, inaccuracy: { label: 'Inaccuracy', sym: '?!', c: '#f0b50f' },
  mistake: { label: 'Mistake', sym: '?', c: '#ff8c3a' }, blunder: { label: 'Blunder', sym: '??', c: '#fa412d' },
  forced: { label: 'Forced', sym: '□', c: '#8b8987' },
};
const CLS_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'];
const WP = (cp) => (cp > 90000 ? 1 : cp < -90000 ? 0 : 1 / (1 + Math.exp(-0.00368208 * cp)));
const AN = { worker: null, id: 0, key: null, res: [], cls: [], n: 0, done: false, states: null, hist: null };
let anArrow = null;
const gameKey = () => `${gameCode}:${(snap.hist || []).length}:${snap.startedAt || ''}`;
function resetAnalysis() {
  if (AN.worker) AN.worker.terminate();
  clearTimeout(AN.retarget);
  Object.assign(AN, { worker: null, key: null, res: [], cls: [], n: 0, done: false, states: null, hist: null, queue: [], got: 0, exact: false, off: null, offBusy: false });
  anArrow = null;
  $('#anpanel').classList.add('hidden');
  document.querySelectorAll('#moves .mv[data-sym]').forEach((c) => { c.removeAttribute('data-sym'); c.style.removeProperty('--symc'); });
}
// The engine starts with the move on the board (the one that led to it), then works through the rest of the game,
// so analysis can begin from any move. Jumping to a move it hasn't reached yet moves that move to the front.
function startAnalysis(scroll = true) {
  if (!snap || !snap.status.over) return;
  const hist = snap.hist || [];
  if (!hist.length) return;
  paintEngPick();
  if (AN.key === gameKey()) { $('#anpanel').classList.remove('hidden'); anFocus(); return; }
  resetAnalysis();
  const H = buildStates(hist);
  if (H.states.length !== hist.length + 1) return;
  Object.assign(AN, { key: gameKey(), states: H.states.slice(), hist: hist.slice(), n: hist.length });
  $('#anpanel').classList.remove('hidden');
  anRun(Math.max(0, curPly() - 1));
  paintAnalysis();
  if (scroll) $('#anpanel').scrollIntoView({ block: 'nearest' });
}
function anRun(from) {
  if (AN.worker) AN.worker.terminate();
  AN.worker = null;
  const order = [];
  for (let k = 0; k <= AN.n; k++) { const i = (from + k) % (AN.n + 1); if (!AN.res[i]) order.push(i); }
  if (!order.length) { AN.done = true; return; }
  AN.id++; AN.queue = order; AN.got = 0;
  try { AN.worker = anaWorker(); } catch { setText($('#anStatus'), 'Not supported in this browser'); return; }
  AN.worker.onmessage = onAnalysis;
  AN.worker.onerror = () => setText($('#anStatus'), 'The review stopped unexpectedly.');
  // Stockfish: a fixed depth on a fresh hash, exactly like the move stats, so the review's brilliant moves are the ones that count
  AN.exact = useStockfish() && !!window.MSRules;
  AN.worker.postMessage(AN.exact ? { type: 'analyze', id: AN.id, states: AN.states, hist: AN.hist, order, depth: MSRules.DEPTH, fresh: true, ms: 2500 }
    : { type: 'analyze', id: AN.id, states: AN.states, hist: AN.hist, ms: AN.n > 80 ? 120 : 180, order });
}
// the position on screen still needs the engine: analyze it next (unless it is already up next)
function anFocus() {
  if (!AN.key || AN.done || AN.key !== gameKey()) return;
  clearTimeout(AN.retarget);
  AN.retarget = setTimeout(() => {
    if (!AN.key || AN.done) return;
    const i = Math.max(0, curPly() - 1), need = [i, i + 1].filter((x) => x <= AN.n && !AN.res[x]);
    if (need.length && !need.every((x) => AN.queue.slice(AN.got, AN.got + 3).includes(x))) anRun(need[0]);
  }, 250);
}
function onAnalysis(e) {
  const d = e.data;
  if (d.id !== AN.id) return;
  if (d.done) { AN.done = AN.res.filter(Boolean).length === AN.n + 1; if (AN.done) anOfficial(); return paintAnalysis(); }
  AN.got++;
  AN.res[d.i] = d;
  if (d.i < AN.n) AN.cls[d.i] = classify(d.i);
  paintAnalysis();
  paintAnnotations();
  if (snap) paintReviewComment(viewPly === null ? (snap.hist || []).length : viewPly);
}
// Did the move give up material on purpose? (moved piece can be taken by something cheaper)
function isSacrifice(st, m) {
  const V = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
  const piece = st.board[m.from][1];
  if (piece === 'P' || piece === 'K') return false;
  const got = st.board[m.to] ? V[st.board[m.to][1]] : 0;
  const after = Chess.apply(st, m);
  const takers = Chess.legalMoves(after).filter((x) => x.to === m.to).map((x) => V[after.board[x.from][1]]);
  return takers.length > 0 && Math.min(...takers) < V[piece] && V[piece] - got >= 2;
}
function classify(i) { const c = classifyMove(AN.res[i], AN.states[i], AN.hist[i]); return AN.off ? (AN.off[i] ? 'brilliant' : c === 'brilliant' ? classifyMove(AN.res[i], AN.states[i], AN.hist[i], true) : c) : c; }
// The brilliant moves the Hall of Fame and the move stats count (public/msrules.js): every position at a fixed depth on a fresh
// hash, the worst mistakes searched again deeper, then the shared rule. Once it is in, the review shows exactly those brilliant
// moves (its other badges stay its own). Needs Stockfish; with the built-in engine the review keeps its own.
async function anOfficial() {
  if (!window.MSRules || !window.StockfishWorker || !(window.Stockfish && Stockfish.available) || AN.off || AN.offBusy) return;
  const key = AN.key, n = AN.n, states = AN.states, hist = AN.hist;
  AN.offBusy = true;
  try {
    const ev = MSRules.evFixed(states), ref = [];
    if (AN.exact) for (let i = 0; i <= n; i++) if (ev[i] == null && AN.res[i] && !AN.res[i].terminal) ev[i] = (i % 2 ? -1 : 1) * AN.res[i].bestScore;
    const search = (order, depth) => new Promise((resolve, reject) => {
      const w = new StockfishWorker(), id = 'off' + Math.random().toString(36).slice(2), got = {};
      w.onmessage = (e) => { const d = e.data; if (d.id !== id) return; if (d.done) { w.terminate(); resolve(got); } else got[d.i] = d.bestScore; if (AN.key !== key) { w.terminate(); reject(new Error('gone')); } };
      w.onerror = (e) => { w.terminate(); reject(new Error(e.message || 'engine error')); };
      w.postMessage({ type: 'analyze', id, states, hist, order, depth, fresh: true, ms: depth >= MSRules.VERIFY_DEPTH ? 4000 : 2500 });
    });
    const fill = (got) => { for (const [i, sc] of Object.entries(got)) ev[+i] = (+i % 2 ? -1 : 1) * sc; };
    const need = []; for (let i = 0; i <= n; i++) if (ev[i] == null) need.push(i);
    if (need.length) fill(await search(need, MSRules.DEPTH));
    const rep = { n, states, plies: hist.map((h, k) => ({ color: states[k].turn, from: h.from, to: h.to, promo: h.promo || null })) };
    for (let r = 0; r < MSRules.VERIFY_MAX; r++) { const nx = MSRules.verifyNext(rep, ev, ref); if (!nx) break; if (nx.length) fill(await search(nx, MSRules.VERIFY_DEPTH)); ref.push(...nx); }
    if (AN.key !== key) return;
    AN.off = {}; for (const x of MSRules.moveStats(rep, ev).list) if (x.kind === 'brilliant') AN.off[x.i - 1] = true;
    for (let i = 0; i < n; i++) if (AN.res[i]) AN.cls[i] = classify(i);
    paintAnalysis(); paintAnnotations();
  } catch (e) { if (e.message !== 'gone') console.warn('review brilliant check:', e && e.message); }
  finally { if (AN.key === key) AN.offBusy = false; }
}
function classifyMove(r, st, h, noSac) {
  if (r.legal <= 1) return 'forced';
  if (r.played == null) return 'good';
  const wb = WP(r.bestScore), wp = WP(r.played), loss = Math.max(0, wb - wp);
  const m = Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || undefined) === (h.promo || undefined));
  const sac = !noSac && m && isSacrifice(st, m) && wp >= 0.5;
  if (loss <= 0.02 && sac) return 'brilliant';
  if (loss < 0.005) return r.second != null && wb - WP(r.second) >= 0.2 && wb < 0.97 ? 'great' : 'best';
  if (loss <= 0.02) return 'excellent';
  if (loss <= 0.05) return 'good';
  if (loss <= 0.10) return 'inaccuracy';
  if (loss <= 0.20) return 'mistake';
  return 'blunder';
}
const moveAcc = (i) => { const r = AN.res[i]; if (!r || r.played == null || AN.cls[i] === 'forced') return null; const d = Math.max(0, WP(r.bestScore) - WP(r.played)) * 100; return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * d) - 3.1669)); };
const evalWhite = (i) => { const r = AN.res[i]; if (!r) return null; return AN.states[i].turn === 'w' ? r.bestScore : -r.bestScore; };
function paintAnalysis() {
  const got = AN.res.filter(Boolean).length, total = AN.n + 1;
  $('#anProg').querySelector('i').style.width = Math.round((100 * got) / total) + '%';
  $('#anProg').classList.toggle('hidden', AN.done);
  setText($('#anStatus'), AN.done ? 'Done' : `Analyzing… ${Math.round((100 * got) / total)}%`);
  const sides = { w: { acc: [], n: {} }, b: { acc: [], n: {} } };
  for (let i = 0; i < AN.n; i++) {
    const c = AN.cls[i]; if (!c) continue;
    const side = AN.states[i].turn;
    sides[side].n[c] = (sides[side].n[c] || 0) + 1;
    const a = moveAcc(i); if (a != null) sides[side].acc.push(a);
  }
  const avg = (a) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '–');
  const pw = snap && snap.players.w ? snap.players.w.name : 'White', pb = snap && snap.players.b ? snap.players.b.name : 'Black';
  let h = `<div class="ansum"><span></span><span class="h" title="${esc(pw)}">White</span><span class="h" title="${esc(pb)}">Black</span>
    <span class="lbl">Accuracy</span><span class="acc">${avg(sides.w.acc)}</span><span class="acc">${avg(sides.b.acc)}</span>`;
  for (const k of CLS_ORDER) h += `<span class="lbl"><span class="sym" style="background:${CLS[k].c}">${CLS[k].sym}</span>${CLS[k].label}</span><span class="c" style="color:${CLS[k].c}">${sides.w.n[k] || 0}</span><span class="c" style="color:${CLS[k].c}">${sides.b.n[k] || 0}</span>`;
  setHTML($('#anSummary'), h + '</div>');
  // evaluation graph (White's winning chances, like chess.com)
  const pts = [];                                   // positions can finish out of order: draw the ones that are done
  for (let i = 0; i <= AN.n; i++) { const e = evalWhite(i); if (e != null) pts.push([i, 100 - WP(e) * 100]); }
  if (pts.length > 1) {
    const W = Math.max(1, AN.n), cur = curPly();
    const line = pts.map(([x, y]) => `${x},${y.toFixed(1)}`).join(' ');
    const marks = pts.filter(([x]) => x > 0).map(([x, y]) => { const c = AN.cls[x - 1]; return c === 'blunder' || c === 'mistake' || c === 'brilliant' || c === 'great' ? `<circle cx="${x}" cy="${y.toFixed(1)}" r="2.2" fill="${CLS[c].c}" vector-effect="non-scaling-stroke"/>` : ''; }).join('');
    setHTML($('#anGraph'), `<svg viewBox="0 0 ${W} 100" preserveAspectRatio="none"><polygon points="${pts[0][0]},100 ${line} ${pts[pts.length - 1][0]},100" fill="#ebecd0"/><line x1="0" x2="${W}" y1="50" y2="50" stroke="#00000040" stroke-width="1" vector-effect="non-scaling-stroke"/>${marks}<line x1="${cur}" x2="${cur}" y1="0" y2="100" stroke="#81b64c" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`);
  }
}
function paintAnnotations() {
  if (!AN.key) return;
  for (let i = 0; i < AN.n; i++) {
    const c = AN.cls[i]; if (!c || c === 'best' || c === 'excellent' || c === 'good' || c === 'forced') continue;   // badge only the notable moves
    const cell = document.querySelector(`#moves .mv[data-ply="${i + 1}"]:not(.ph)`);
    if (cell && cell.dataset.sym !== CLS[c].sym) { cell.dataset.sym = CLS[c].sym; cell.style.setProperty('--symc', CLS[c].c); }
  }
}
const fmtEval = (cp) => (cp > 90000 ? '#' + Math.max(1, Math.ceil((100000 - cp) / 2)) : cp < -90000 ? '#-' + Math.max(1, Math.ceil((100000 + cp) / 2)) : (cp >= 0 ? '+' : '') + (cp / 100).toFixed(1));
function paintReviewComment(upto) {
  const box = $('#anComment'); if (!box || !AN.key) return;
  const i = upto - 1, r = AN.res[i], c = AN.cls[i];
  let html = '', arrow = null;
  if (i < 0) html = 'Starting position. Use the arrows or click a move to step through the review.';
  else if (!r || !c) html = 'Still analyzing this move…';
  else {
    const st = AN.states[i], h = AN.hist[i];
    const m = Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || undefined) === (h.promo || undefined));
    const num = `${Math.floor(i / 2) + 1}${i % 2 ? '…' : '.'}`;
    const phrase = { best: 'the best move', excellent: 'an excellent move', good: 'a good move', great: 'a great move (the only good one!)', brilliant: 'a brilliant sacrifice',
      inaccuracy: 'an inaccuracy', mistake: 'a mistake', blunder: 'a blunder', forced: 'forced (the only legal move)' }[c];
    html = `<span class="sym" style="background:${CLS[c].c}">${CLS[c].sym}</span> ${num}${m ? Chess.notate(st, m) : ''} is <b style="color:${CLS[c].c}">${phrase}</b>.`;
    if (r.best && !(r.best.from === h.from && r.best.to === h.to) && ['inaccuracy', 'mistake', 'blunder', 'good'].includes(c)) {
      const bm = Chess.legalMoves(st).find((x) => x.from === r.best.from && x.to === r.best.to && (x.promo || undefined) === (r.best.promo || undefined));
      if (bm) {
        const { why } = explainMove(st, m, bm, c, i, st.turn);
        if (why) html += ` ${why}`;
        html += ` Better was <b>${Chess.notate(st, bm)}</b> (green arrow).`; arrow = { from: bm.from, to: bm.to };
      }
    }
    const after = evalWhite(i + 1);
    if (after != null) html += ` <span class="muted">Eval ${fmtEval(after)}</span>`;
  }
  if (box._h !== html) { box._h = html; box.innerHTML = html; }
  const changed = JSON.stringify(arrow) !== JSON.stringify(anArrow);
  anArrow = arrow;
  if (changed) { ovSig = ''; drawOverlay(); }
}
$('#anGraph').addEventListener('click', (e) => {
  if (!AN.n) return;
  const rc = e.currentTarget.getBoundingClientRect();
  navTo(Math.round(((e.clientX - rc.left) / rc.width) * AN.n));
});
$('#anBtn').onclick = startAnalysis;
// the finished game on the Analysis board, at the move being looked at and from the same side
function gamePgn() {
  const nm = (c) => String((snap.players[c] || {}).name || '?').replace(/["\\]/g, ''), res = { w: '1-0', b: '0-1', draw: '1/2-1/2' }[snap.status.result] || '*';
  const d = snap.startedAt ? new Date(snap.startedAt) : null, two = (n) => String(n).padStart(2, '0');
  const tags = [['White', nm('w')], ['Black', nm('b')], ...(d ? [['Date', `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`]] : []), ['Result', res]];
  return tags.map(([k, v]) => `[${k} "${v}"]`).join('\n') + '\n\n' + snap.moves.map((m, i) => (i % 2 ? '' : i / 2 + 1 + '. ') + m).join(' ') + ' ' + res;
}
$('#anOpen').onclick = () => { if (snap && snap.status.over) enterAnalysis({ pgn: gamePgn(), start: snap.start ? startState(snap.start) : null, ply: curPly(), black: snap.you === 'b' }); };
$('#oAnalyze').onclick = () => { $('#over').classList.add('hidden'); if (snap && snap.status.over) { goPly(0); startAnalysis(); } };


// ---------- live move badges: each move is checked in a background worker right after it is played ----------
// Only in games against the computer: nothing grades your moves while a game against a person is still going.
if (SKIN.badges === undefined) SKIN.badges = true;
const LB = { worker: null, id: 0, cur: null, queue: [], shown: null };
function liveBadge(before, move, ply, mine) {
  if (!SKIN.badges || !window.Worker || !isBot()) return;
  const h = move.promo ? { from: move.from, to: move.to, promo: move.promo } : { from: move.from, to: move.to };
  LB.queue.push({ before, h, ply, mine, game: gameCode });
  if (!LB.cur) nextBadgeJob();
}
function nextBadgeJob() {
  LB.cur = LB.queue.shift() || null;
  if (!LB.cur) return;
  if (!LB.worker) { try { LB.worker = anaWorker(); LB.worker.onmessage = onBadge; LB.worker.onerror = (ev) => { ev.preventDefault(); LB.worker = null; nextBadgeJob(); }; } catch { LB.cur = null; return; } }
  LB.worker.postMessage({ type: 'analyze', id: ++LB.id, states: [LB.cur.before], hist: [LB.cur.h], ms: 220, skipFinal: true });
}
function onBadge(e) {
  const d = e.data;
  if (d.id !== LB.id || d.done || d.i !== 0 || !LB.cur) { if (d.done) nextBadgeJob(); return; }
  const job = LB.cur;
  const c = classifyMove(d, job.before, job.h);
  const allow = isBot() && c !== 'forced';
  if (allow && job.game === gameCode && snap && snap.moves.length === job.ply + 1) {
    LB.shown = { ply: job.ply, sq: job.h.to, c };
    paintBadge(true);
  }
}
function paintBadge(fresh) {
  const wrap = $('#boardwrap');
  wrap.querySelectorAll('.mbadge' + (fresh ? ', .mtoast' : '')).forEach((x) => x.remove());
  const b = LB.shown;
  if (!b || !snap || viewPly !== null || snap.moves.length !== b.ply + 1) return;   // only on the move it belongs to
  const i = (snap.pov || snap.you) === 'b' ? 63 - b.sq : b.sq, col = i & 7, row = i >> 3, k = CLS[b.c];
  wrap.insertAdjacentHTML('beforeend', `<div class="mbadge" style="left:${(col + 1) * 12.5}%;top:${row * 12.5}%;background:${k.c}" title="${k.label}">${k.sym}</div>`);
  if (fresh) wrap.insertAdjacentHTML('beforeend', `<div class="mtoast" style="background:${k.c}">${k.sym} ${k.label}${b.c === 'brilliant' ? '!' : ''}</div>`);
  if (fresh && (b.c === 'brilliant' || b.c === 'great')) { tone(784, 0.12, { vol: 0.08 }); tone(1046, 0.18, { vol: 0.08, delay: 0.1 }); }
}
$('#badgeToggle').addEventListener('change', (e) => {
  SKIN.badges = e.target.checked;
  try { localStorage.setItem('chess:skin', JSON.stringify(SKIN)); } catch {}
  if (!SKIN.badges) { LB.shown = null; paintBadge(true); }
});

// ---------- evaluation bar: the engine scores the position on the board (games against the computer, pass & play) ----------
// Scores come from bot.js in its own worker, from the side to move's point of view, and are shown from White's.
const EV = { worker: null, id: 0, key: null, cache: new Map(), busy: false };
const evShown = () => SKIN.evalbar !== false && !!window.Worker && isBot() && !!snap;
function evWorker() {
  if (EV.worker) return EV.worker;
  try {
    EV.worker = anaWorker();
    EV.worker.onmessage = (e) => {
      const d = e.data;
      if (d.done || d.id !== EV.id) return;
      EV.busy = false;
      const cp = d.terminal ? (d.bestScore ? (EV.turn === 'w' ? -100000 : 100000) : 0) : EV.turn === 'w' ? d.bestScore : -d.bestScore;
      EV.cache.set(EV.key, { cp, end: d.terminal });
      if (EV.cache.size > 400) EV.cache.delete(EV.cache.keys().next().value);
      drawEval(EV.cache.get(EV.key));
    };
    EV.worker.onerror = (ev) => { ev.preventDefault(); EV.worker = null; EV.busy = false; };
  } catch { EV.worker = null; }
  return EV.worker;
}
function paintEval(state, flip) {
  const bar = $('#evalbar'), on = evShown();
  bar.classList.toggle('hidden', !on);
  if (!on) return;
  bar.classList.toggle('flip', flip);
  const key = Chess.key(state);
  if (key === EV.key) return;
  EV.key = key; EV.turn = state.turn;
  const hit = EV.cache.get(key);
  if (hit) { EV.id++; return drawEval(hit); }            // any answer still on its way is for another position
  bar.classList.add('busy');                              // keeps the old value on screen until the new one is in
  // the worker answers in order, so a search for a position already left behind would delay this one: drop it
  if (EV.busy && EV.worker) { EV.worker.terminate(); EV.worker = null; }
  const w = evWorker();
  if (w) { EV.busy = true; w.postMessage({ type: 'analyze', id: ++EV.id, states: [state], hist: [], ms: 350 }); }
}
function drawEval(v) {
  const bar = $('#evalbar'), t = $('#evtxt');
  bar.classList.remove('busy');
  const { cp, end } = v, mate = Math.abs(cp) > 90000;
  // White's share: a smooth curve, so +1 is a visible lead and +5 is nearly all of it; mates fill the bar
  const pct = mate ? (cp > 0 ? 100 : 0) : Math.min(95, Math.max(5, 100 / (1 + Math.exp(-cp / 250))));
  $('#evfill').style.height = pct + '%';
  const txt = end ? (cp > 0 ? '1-0' : cp < 0 ? '0-1' : '½-½') : mate ? 'M' + fmtEval(Math.abs(cp)).slice(1) : (Math.abs(cp) / 100).toFixed(1);
  setText(t, txt);
  t.className = cp >= 0 ? 'w' : 'b';
  bar.title = end ? 'Game over' : `Evaluation ${fmtEval(cp)} (White's view)`;
}
$('#coronToggle').addEventListener('change', (e) => {
  SKIN.coron = e.target.checked;
  try { localStorage.setItem('chess:skin', JSON.stringify(SKIN)); } catch {}
  if (view === 'game' && snap) render();
});
$('#presToggle').addEventListener('change', (e) => {
  SKIN.presence = e.target.checked;
  try { localStorage.setItem('chess:skin', JSON.stringify(SKIN)); } catch {}
  if (!e.target.checked) hidePresence();
});
$('#evalToggle').addEventListener('change', (e) => {
  SKIN.evalbar = e.target.checked;
  try { localStorage.setItem('chess:skin', JSON.stringify(SKIN)); } catch {}
  EV.key = null;
  if (snap && view === 'game') { const { state } = viewInfo(); paintEval(state, (snap.pov || snap.you) === 'b'); }
});

// ---------- opening recognition (Lichess opening list, see scripts/build-openings.js; matching lives in opening.js) ----------
const OP = { open: false };
const openingAt = (states, upto) => (Opening.index(self.OPENINGS_TSV), Opening.at(states, upto));
function paintOpening(H, upto) {
  const o = openingAt(H.states, upto), btn = $('#opening');
  const [fam, vari] = o ? [o.name.split(': ')[0], o.name.split(': ').slice(1).join(': ')] : [];
  setHTML($('#opName'), o ? `<span class="eco">${esc(o.eco)}</span>${esc(o.name)}` : !self.OPENINGS_TSV ? '—' : upto ? 'Unclassified' : '—');
  btn.title = o ? `${o.eco} ${o.name}. Click for details` : 'The opening is named once the moves match a known line';
  if (btn.disabled !== !o) btn.disabled = !o;
  const shown = OP.open && !!o;
  btn.setAttribute('aria-expanded', String(shown));
  $('#opPanel').classList.toggle('hidden', !shown);
  if (!shown) return;
  let st = Chess.initial(), line = '';
  o.moves.forEach((u, i) => {
    const m = Chess.findUci(st, u);
    line += (i % 2 ? '' : `<i>${i / 2 + 1}.</i> `) + esc(Chess.notate(st, m)) + ' ';
    st = Chess.apply(st, m);
  });
  const same = o.moves.length === o.ply && (snap.hist || []).slice(0, o.ply).every((h, i) => Chess.sqName(h.from) + Chess.sqName(h.to) === o.moves[i].slice(0, 4));
  const n = Math.ceil(o.ply / 2);
  setHTML($('#opPanel'), `<div class="opfam">${esc(fam)}</div>${vari ? `<div class="opvar">${esc(vari)}</div>` : ''}
    <div class="opline">${line.trim()}</div>
    <div class="opnote">ECO ${esc(o.eco)} · reached on move ${n}${same ? '' : ' by a different move order (transposition)'}</div>`);
}
$('#opening').onclick = () => { OP.open = !OP.open; if (snap) render(); };
// the opening list is ~400 KB (50 KB gzipped) and only names openings in a game: fetch it the first time a game is shown, not on the lobby
let openingsReq = false;
function ensureOpenings() {
  if (openingsReq || self.OPENINGS_TSV) return;
  openingsReq = true;
  loadScript('openings.js').then(() => { if (view === 'game' && snap) render(); }, () => { openingsReq = false; });
}

// ---------- move history / review ----------
function buildStates(hist) {
  const c = stCache, want = (snap && snap.start) || null;
  if (c.start !== want) { c.start = want; c.hist = []; c.states = [startState(want)]; c.caps = [null]; }
  let n = 0;
  while (n < hist.length && n < c.hist.length && hist[n].from === c.hist[n].from && hist[n].to === c.hist[n].to && hist[n].promo === c.hist[n].promo) n++;
  c.states.length = n + 1; c.caps.length = n + 1; c.hist = hist.slice(0, n);
  for (let i = n; i < hist.length; i++) {
    const st = c.states[i];
    const m = Chess.legalMoves(st).find((x) => x.from === hist[i].from && x.to === hist[i].to && (x.promo || undefined) === hist[i].promo);
    if (!m) break;
    const nx = Chess.apply(st, m);
    c.states.push(nx); c.caps.push(nx._captured || null); c.hist.push(hist[i]);
  }
  return c;
}
function goPly(p) {
  if (!snap) return;
  const n = (snap.hist || []).length;
  if (p >= n) p = null; else if (p < 0) p = 0;
  viewPly = p; selected = null; legal = [];
  render();
  anFocus();
}
const curPly = () => (viewPly === null ? (snap ? (snap.hist || []).length : 0) : viewPly);
$('#mvFirst').onclick = () => navTo(0);
$('#mvPrev').onclick = () => navTo(curPly() - 1);
$('#mvNext').onclick = () => navTo(curPly() + 1);
$('#mvLast').onclick = () => navTo(null);
$('#moves').addEventListener('click', (e) => { const el = e.target.closest('.mv'); if (el && !el.classList.contains('ph')) navTo(+el.dataset.ply); });
document.addEventListener('keydown', (e) => {
  if (view !== 'game' || !snap || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
  const k = e.key;
  if (k === 'ArrowLeft') navTo(curPly() - 1);
  else if (k === 'ArrowRight') navTo(curPly() + 1);
  else if (k === 'Home') navTo(0);
  else if (k === 'End') navTo(null);
  else if (k === ' ' && snap.status.over && !document.activeElement.closest('button')) toggleReplay();
  else return;
  e.preventDefault();
});

// ---------- drag and drop (left) and arrows (right) ----------
const board = $('#board');
board.addEventListener('contextmenu', (e) => e.preventDefault());
const sqAt = (x, y) => { const el = document.elementFromPoint(x, y), q = el && el.closest ? el.closest('#board .sq') : null; return q ? +q.dataset.sq : null; };
board.addEventListener('pointerdown', (e) => {
  if (e.button === 2) {
    if (premoves.length || (selected !== null && premoveTurn())) {   // right-click cancels premoves (and a premove being picked)
      selected = null; legal = []; clearPremoves(); paintBoard(); return;
    }
    const sq = sqAt(e.clientX, e.clientY);
    if (sq === null) return;
    rdrag = { from: sq, to: sq, color: e.shiftKey ? 'red' : e.ctrlKey || e.metaKey ? 'blue' : e.altKey ? 'yellow' : 'green' };
    drawOverlay();
    return;
  }
  if (e.button !== 0 || drag) return;                 // one drag at a time: a second finger can't start or end it
  if (arrows.length || marks.length) { arrows = []; marks = []; drawOverlay(); }
  if (!snap || viewPly !== null || snap.status.over || snap.paused || !snap.players.w || !snap.players.b) return;
  const sqEl = e.target.closest('.sq');
  if (!sqEl) return;
  const sq = +sqEl.dataset.sq, p = actBoard()[sq];
  if (!p || p[0] !== snap.you) return;                // my pieces only (on the opponent's turn this drags a premove)
  drag = { id: e.pointerId, from: sq, x: e.clientX, y: e.clientY, moved: false, ghost: null, size: sqEl.getBoundingClientRect().width, piece: p };
});
let dragKilled = false;                                // a right-click cancelled the drag: the left release that follows is not a click
window.addEventListener('pointermove', (e) => {
  // a right-click during a drag arrives as a pointermove (the left button is still held): it puts the piece back
  if (drag && drag.moved && e.button === 2 && (e.buttons & 2)) { endDrag(null, true); dragKilled = true; return; }
  if (rdrag) { const sq = sqAt(e.clientX, e.clientY); if (sq !== null && sq !== rdrag.to) { rdrag.to = sq; drawOverlay(); } return; }
  if (!drag || e.pointerId !== drag.id) return;
  if (e.pointerType === 'mouse' && !(e.buttons & 1)) return endDrag(e, true);   // released outside the window: drop it, don't carry it on
  if (!drag.moved) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    drag.moved = true;
    try { board.setPointerCapture(e.pointerId); } catch {}   // only once it's a real drag, so a tap's click still lands on its square
    selected = drag.from; legal = movesFor(snap, drag.from);
    const g = document.createElement('div');
    g.className = 'dragghost'; g.style.width = g.style.height = drag.size * 1.1 + 'px';
    g.innerHTML = pieceHTML(drag.piece);
    document.body.appendChild(g); drag.ghost = g;
    document.body.classList.add('grabbing');
    drag.px = e.clientX; swing(drag);
    paintBoard();
  }
  drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px'; drag.px = e.clientX;
  const over = sqAt(e.clientX, e.clientY);
  if (over !== drag.over) { drag.over = over; paintBoard(); }
});
// A picked-up piece dangles from the pointer: it hangs a little below it and swings like a pendulum when the
// pointer speeds up or slows down sideways, trails behind while it moves, then settles upright. Off with reduced motion.
const SWING = { G: 60, D: 4.5, K: 0.002, V: 0.014, MAX: 0.6 };   // gravity, damping, push per px/s² and per px/s (air), max angle (rad)
const calm = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
function swing(d) {
  if (calm.matches) return;
  let a = 0, w = 0, last = performance.now(), lx = d.px, vx = 0;
  const step = (t) => {
    if (drag !== d || !d.ghost) return;
    const dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000)); last = t;
    const v = (d.px - lx) / dt; lx = d.px;
    const nv = vx + (v - vx) * Math.min(1, dt * 20), ax = (nv - vx) / dt; vx = nv;   // smoothed sideways speed, and its change
    w += (SWING.K * ax + SWING.V * vx - SWING.G * Math.sin(a) - SWING.D * w) * dt;
    a = Math.max(-SWING.MAX, Math.min(SWING.MAX, a + w * dt));
    d.angle = a;
    d.ghost.style.transform = `translate(-50%, -30%) rotate(${a.toFixed(4)}rad)`;
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function endDrag(e, cancel) {
  if (!drag || (e && e.pointerId !== drag.id)) return;
  const d = drag; drag = null;
  if (!d.moved) return;
  lastDragEnd = Date.now();
  if (d.ghost) d.ghost.remove();
  document.body.classList.remove('grabbing');
  const to = cancel ? null : sqAt(e.clientX, e.clientY);
  // the position may have changed while dragging (a server update clears the pick), so check the drop against it now
  const mine = snap && to !== null && to !== d.from && (actBoard()[d.from] || '')[0] === snap.you;
  if (mine) { selected = d.from; legal = movesFor(snap, d.from); }
  if (mine && legal.some((m) => m.from === d.from && m.to === to)) clickSquare(to, true);
  else { selected = null; legal = []; paintBoard(); if (mine && (actBoard()[to] || '')[0] !== snap.you) rejectMove(d.from, to); }   // dropped on my own piece: just put it back
}
window.addEventListener('pointerup', (e) => {
  if (dragKilled && e.button === 0 && !(e.buttons & 1)) { dragKilled = false; lastDragEnd = Date.now(); return; }
  if (e.button === 2 && rdrag) finishArrow(); else endDrag(e, false);
});
window.addEventListener('pointercancel', (e) => { if (rdrag) { rdrag = null; drawOverlay(); } endDrag(e, true); });
window.addEventListener('blur', () => endDrag(null, true));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (view === 'game' && !isBot()) kick();
  else if (view === 'lobby') pollLobby(true);
  else if (view === 'tours') loadTours();
});

// ---------- fair play: signs of an engine helper on the board ----------
// Extensions that show engine moves draw on the board: arrows or highlights added inside it, or a layer of their own
// laid over it. During an online game this looks for anything the app didn't make there, and for the names such
// tools use, and tells the server once per game. That only flags the player for an admin to look at; play goes on.
// It can't see a phone or a second screen; the admin panel's engine check of finished games covers those.
const FP = { roots: new Set(document.body.children), sent: new Set() };
const FP_NAMES = /stockfish|bettermint|chess[-_ ]?(helper|bot|cheat|assist|hack)|best[-_ ]?move|engine[-_ ]?(line|eval|arrow|move|hint)|\bmoveHint|lc0|leela/i;
const FP_SQ_KIDS = new Set(['coord', 'piece', 'glyph', 'kflash']);
const fpName = (el) => (el.tagName || '').toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '');
function fpFindings() {
  const out = [], wrap = $('#boardwrap'), bd = $('#board');
  if (!wrap || !bd) return out;
  // 1. inside the board: only our squares, and in them only our pieces and labels
  for (const el of wrap.children) if (!['board', 'arrows', 'pausedOv', 'fwSheet'].includes(el.id) && !el.matches('.mbadge, .mtoast')) out.push('added to the board: ' + fpName(el));
  for (const el of bd.children) {
    if (!el.classList.contains('sq')) { out.push('added to the board: ' + fpName(el)); continue; }
    for (const k of el.children) if (![...k.classList].some((c) => FP_SQ_KIDS.has(c))) out.push('added to a square: ' + fpName(k));
  }
  const arrows = $('#arrows');
  if (arrows) for (const k of arrows.children) if (!k.matches('line, polygon, circle, path, g')) out.push('added to the arrows layer: ' + fpName(k));
  // 2. layers the app didn't make (at the top of the page) lying over the board
  const b = bd.getBoundingClientRect();
  for (const el of [...document.body.children, ...document.documentElement.children]) {
    if (FP.roots.has(el) || el.id === 'sheet' || el.id === 'suOverlay' || el === document.body || el === document.head || el.matches('script, style, link, audio, .dragghost')) continue;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    const over = r.width > 0 && r.height > 0 && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
    if (over && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05) out.push('a layer over the board: ' + fpName(el));
    else if (FP_NAMES.test(fpName(el))) out.push('engine helper on the page: ' + fpName(el));
  }
  // 3. the names engine helpers go by, anywhere in the board
  if (FP_NAMES.test(wrap.innerHTML)) out.push('engine helper markup in the board');
  return out;
}
function fpCheck() {
  if (view !== 'game' || !snap || gameCode === 'BOT' || gameCode === 'ARCHIVE' || !gameCode) return;
  if ((snap.you !== 'w' && snap.you !== 'b') || snap.status.over) return;
  for (const what of fpFindings()) {
    const k = gameCode + '|' + what;
    if (FP.sent.has(k)) continue;
    FP.sent.add(k);
    api('fair_report', { code: gameCode, what });
  }
}
setInterval(fpCheck, 3000);
// Engine extensions sit in the browser toolbar, top right, outside the page. The page can't see the cursor there, but it
// can see it leave through the top-right edge. Doing that on many of your own turns is reported like the other traces,
// once per game, for the fair-play check and the admins. Only during your turn in a live online game.
const FPC = { game: null, turns: new Set(), mine: new Set() };
const FPC_MIN = 5, FPC_SHARE = 0.35, FPC_MIN_TURNS = 8;
function fpcLive() {
  return view === 'game' && snap && gameCode && gameCode !== 'BOT' && gameCode !== 'ARCHIVE' && (snap.you === 'w' || snap.you === 'b') && !snap.status.over;
}
function fpcPly() { if (FPC.game !== gameCode) { FPC.game = gameCode; FPC.turns.clear(); FPC.mine.clear(); } return (snap.hist || snap.moves || []).length; }
// Two places the cursor can leave for: the toolbar's right end (extensions) and the top-left quadrant (tabs, a second
// window with an engine). Each is counted per turn on its own and reported once per game when it keeps happening.
FPC.tl = new Set();
function fpcCount(set, what) {
  set.add(fpcPly());
  const n = set.size, of = FPC.mine.size;
  if (n >= FPC_MIN && of >= FPC_MIN_TURNS && n / of >= FPC_SHARE) {
    const k = gameCode + '|' + what;
    if (!FP.sent.has(k)) { FP.sent.add(k); api('fair_report', { code: gameCode, what: `${what}: ${n} of ${of}` }); }
  }
}
document.addEventListener('mouseout', (e) => {
  if (e.relatedTarget || !fpcLive() || snap.state.turn !== snap.you) return;          // only leaving the window, on my turn
  if (FPC.gameTl !== gameCode) { FPC.gameTl = gameCode; FPC.tl.clear(); }
  if (e.clientY <= 8 && e.clientX >= window.innerWidth * 0.6) return fpcCount(FPC.turns, 'cursor went to the browser toolbar (top right, where extensions are) on many of their turns');
  if (e.clientX < window.innerWidth * 0.5 && e.clientY < window.innerHeight * 0.5 && (e.clientY <= 8 || e.clientX <= 8)) fpcCount(FPC.tl, 'cursor left through the top-left quadrant (tabs, another window) on many of their turns');
});
setInterval(() => { if (fpcLive() && snap.state.turn === snap.you) FPC.mine.add(fpcPly()); }, 1000);   // which of my turns there were

// ---------- sound ----------
// Sound packs are synthesized in the browser, so there are no audio files to load.
let actx = null, master = null, sndForce = false, soundOn = (() => { try { return localStorage.getItem('chess:sound') !== '0'; } catch { return true; } })();
let SND = (() => { try { return { pack: 'classic', vol: 1, ...(JSON.parse(localStorage.getItem('chess:sounds')) || {}) }; } catch { return { pack: 'classic', vol: 1 }; } })();
const saveSnd = () => { try { localStorage.setItem('chess:sounds', JSON.stringify(SND)); } catch {} };
const SPK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>';
const SPK_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/></svg>';
function paintSound() { $('#sndBtn').innerHTML = soundOn ? SPK : SPK_OFF; $('#sndBtn').title = soundOn ? 'Sound on' : 'Sound off'; $('#sndToggle').checked = soundOn; }
paintSound();
const flipSound = () => { soundOn = !soundOn; try { localStorage.setItem('chess:sound', soundOn ? '1' : '0'); } catch {} paintSound(); if (soundOn) sfx('move'); };
$('#sndBtn').onclick = flipSound; $('#sndToggle').onchange = flipSound;
function ac() {
  if (!actx) {
    try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
    master = actx.createGain(); master.gain.value = SND.vol; master.connect(actx.destination);
  }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
const audible = () => soundOn || sndForce;
function tone(freq, dur, { type = 'sine', vol = 0.15, delay = 0, slide = 0 } = {}) {
  const c = ac(); if (!c || !audible()) return;
  const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function click(vol, dur, freq = 1400, delay = 0, q = 1) {
  const c = ac(); if (!c || !audible()) return;
  const n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = vol;
  src.buffer = buf; src.connect(f); f.connect(g); g.connect(master); src.start(c.currentTime + delay);
}
const PACKS = {
  classic: ['Classic', {
    move: () => { click(0.5, 0.06); tone(190, 0.08, { type: 'triangle', vol: 0.18, slide: -70 }); },
    capture: () => { click(0.9, 0.1); tone(140, 0.14, { type: 'triangle', vol: 0.28, slide: -60 }); },
    check: () => { click(0.5, 0.06); tone(740, 0.14, { vol: 0.1, delay: 0.07 }); tone(988, 0.18, { vol: 0.1, delay: 0.16 }); },
    end: () => [392, 494, 587, 784].forEach((f, i) => tone(f, 0.4, { vol: 0.12, delay: i * 0.11 })),
  }],
  // hard stone pieces on a stone board: a bright, ringing knock over a short low thud
  marble: ['Marble', {
    move: () => { click(1.6, 0.035, 2600, 0, 6); tone(2350, 0.09, { vol: 0.05 }); tone(3700, 0.05, { vol: 0.025 }); tone(230, 0.05, { type: 'triangle', vol: 0.14, slide: -80 }); },
    capture: () => { click(1.8, 0.035, 2400, 0, 6); tone(2100, 0.1, { vol: 0.06 }); click(1.7, 0.04, 2900, 0.07, 6); tone(2650, 0.12, { vol: 0.05, delay: 0.07 }); tone(180, 0.08, { type: 'triangle', vol: 0.18, slide: -60, delay: 0.07 }); },
    check: () => { click(1.6, 0.035, 2600, 0, 6); tone(2350, 0.09, { vol: 0.05 }); tone(1319, 0.22, { vol: 0.06, delay: 0.08 }); tone(1760, 0.3, { vol: 0.06, delay: 0.17 }); },
    end: () => [1047, 1319, 1568, 2093].forEach((f, i) => { tone(f, 0.55, { vol: 0.05, delay: i * 0.12 }); click(0.8, 0.03, 2600, i * 0.12, 6); }),
  }],
  wood: ['Wooden', {
    move: () => { click(1.1, 0.05, 700); tone(120, 0.06, { type: 'triangle', vol: 0.25, slide: -40 }); },
    capture: () => { click(1.3, 0.05, 650); click(1.1, 0.07, 500, 0.06); tone(95, 0.12, { type: 'triangle', vol: 0.3, slide: -30, delay: 0.06 }); },
    check: () => { click(1.1, 0.05, 700); tone(523, 0.2, { type: 'triangle', vol: 0.14, delay: 0.06 }); },
    end: () => [262, 330, 392].forEach((f, i) => tone(f, 0.5, { type: 'triangle', vol: 0.16, delay: i * 0.14 })),
  }],
  soft: ['Soft', {
    move: () => tone(330, 0.12, { vol: 0.12, slide: -40 }),
    capture: () => { tone(262, 0.16, { vol: 0.16, slide: -60 }); tone(196, 0.18, { vol: 0.1, delay: 0.05 }); },
    check: () => { tone(587, 0.2, { vol: 0.08 }); tone(784, 0.26, { vol: 0.08, delay: 0.12 }); },
    end: () => [523, 659, 784].forEach((f, i) => tone(f, 0.6, { vol: 0.08, delay: i * 0.16 })),
  }],
  retro: ['Retro', {
    move: () => tone(440, 0.05, { type: 'square', vol: 0.06 }),
    capture: () => { tone(220, 0.06, { type: 'square', vol: 0.08 }); tone(165, 0.08, { type: 'square', vol: 0.08, delay: 0.06 }); },
    check: () => { tone(880, 0.06, { type: 'square', vol: 0.06 }); tone(880, 0.06, { type: 'square', vol: 0.06, delay: 0.1 }); },
    end: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.12, { type: 'square', vol: 0.06, delay: i * 0.09 })),
  }],
  glass: ['Glass', {
    move: () => tone(1568, 0.25, { vol: 0.06 }),
    capture: () => { tone(1175, 0.3, { vol: 0.07 }); tone(1760, 0.3, { vol: 0.05, delay: 0.04 }); },
    check: () => { tone(2093, 0.3, { vol: 0.06 }); tone(2637, 0.4, { vol: 0.05, delay: 0.1 }); },
    end: () => [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.7, { vol: 0.05, delay: i * 0.12 })),
  }],
  silent: ['No move sounds', { move() {}, capture() {}, check() {}, end() {} }],
};
if (!PACKS[SND.pack]) SND.pack = 'classic';
try { if (window.indexedDB) indexedDB.deleteDatabase('chess-sounds'); } catch {}   // uploaded clips from an earlier version

// challenge chime: the same in every pack (even Silent), so it stands out from move sounds; the speaker button still mutes it
function challengeChime() { [659, 880, 1175].forEach((f, i) => tone(f, 0.35, { vol: 0.13, delay: i * 0.12 })); tone(1175, 0.5, { vol: 0.09, delay: 0.5 }); }
function sfx(kind) {
  if (!audible()) return;
  if ((kind === 'challenge' || kind === 'chAccepted') && crunch()) return;   // a toast's chime: not in crunch time
  if (kind === 'challenge') return challengeChime();
  if (kind === 'shutup' || kind === 'shutup2') return suSound(kind === 'shutup2');
  if (kind === 'chAccepted') return [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, { vol: 0.12, delay: i * 0.09 }));
  if (kind === 'turn') { tone(784, 0.18, { vol: 0.1 }); tone(1047, 0.3, { vol: 0.1, delay: 0.12 }); return; }
  if (kind === 'lowtime') { [0, 0.16, 0.32].forEach((d) => tone(1175, 0.1, { type: 'square', vol: 0.07, delay: d })); return; }   // three short ticks: clock reminder
  if (kind === 'illegal') { tone(220, 0.09, { type: 'triangle', vol: 0.12 }); tone(165, 0.14, { type: 'triangle', vol: 0.12, delay: 0.08 }); return; }
  if (kind === 'chDeclined') { tone(523, 0.25, { vol: 0.1 }); tone(392, 0.4, { vol: 0.1, delay: 0.16 }); return; }
  const fn = PACKS[SND.pack][1][kind];
  if (fn) fn();
}
function preview(kind) { sndForce = true; try { sfx(kind); } finally { sndForce = false; } }
document.addEventListener('pointerdown', () => ac(), { once: true });

// sounds panel (inside the Board & pieces modal)
function paintSounds() {
  setHTML($('#sndPacks'), Object.entries(PACKS).map(([k, [name]]) => `<button class="${k === SND.pack ? 'on' : ''}" data-pack="${k}">${name}</button>`).join(''));
  $('#sndVol').value = Math.round(SND.vol * 100);
}
$('#sndPacks').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pack]'); if (!b) return;
  SND.pack = b.dataset.pack; saveSnd(); paintSounds(); preview('move'); setTimeout(() => preview('capture'), 350);
});
$('#sndVol').addEventListener('input', (e) => { SND.vol = e.target.value / 100; if (master) master.gain.value = SND.vol; saveSnd(); });
$('#sndVol').addEventListener('change', () => preview('move'));
document.querySelector('.sndtest').addEventListener('click', (e) => { const b = e.target.closest('[data-play]'); if (b) preview(b.dataset.play); });
paintSounds();

// ---------- per-snapshot effects: sounds, title, game-over card ----------
function afterSnapshot(r) {
  const n = r.moves.length;
  if (n !== prevMoves) { arrows = []; marks = []; }
  if (prevMoves !== null && n < prevMoves) { viewPly = null; $('#over').classList.add('hidden'); resetAnalysis(); if (window.Guest) Guest.hide(); } // rematch started
  if (prevMoves !== null) {
    if (r.status.over && !prevOver) { sfx('end'); showOver(r); }
    else if (n > prevMoves) {
      const m = r.moves[n - 1];
      sfx(/[+#]$/.test(m) ? 'check' : m.includes('x') ? 'capture' : 'move');
    }
  }
  if (!r.status.over) { $('#over').classList.add('hidden'); if (window.Guest) Guest.hide(); }
  prevMoves = n; prevOver = r.status.over;
  if (window.Guest && user && user.guest) Guest.snap(r);
  const myTurn = (r.you === 'w' || r.you === 'b') && !r.status.over && r.players.w && r.players.b && r.state.turn === r.you;
  document.title = isArchive() ? 'Game replay · Chess' : isLocal() && !snap.status.over ? 'Pass & play · Chess' : myTurn ? '● Your move · Chess' : 'Chess With Friends';
}
function showOver(r) {
  $('#promo').classList.add('hidden');
  if (user && user.guest && window.Guest) return Guest.over(r);   // a guest sees the rivalry card instead
  $('#over').classList.remove('hidden');
  streakToast(r);
  rvBriefFor(r);
  overAnimated = false;
  paintOver(r);
  updateOver();
}
let overAnimated = false;
const fmtDur = (ms) => { if (!ms || ms < 0) return '—'; const s = Math.round(ms / 1000); return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
let anonRevKey = '';
function paintOver(r) {
  const mine = r.you === 'w' || r.you === 'b', res = r.status.result, me = mine && !r.local ? r.you : 'w', opp = me === 'w' ? 'b' : 'w';
  const kind = res === 'draw' ? 'draw' : r.local ? 'win' : mine ? (res === r.you ? 'win' : 'loss') : '';
  $('#otitle').textContent = res === 'draw' ? 'Draw' : r.local ? `${r.players[res].name} won` : mine ? (kind === 'win' ? 'You won' : 'You lost') : `${res === 'w' ? 'White' : 'Black'} won`;
  $('#otitle').className = kind;
  $('#opals').classList.toggle('hidden', !mine || !!r.local); if (mine && !r.local) setHTML($('#opals'), Pals.svg(r.rematch.length && !r.rematch.includes(r.you) && (!r.match || r.match.done) ? 'poke' : { win: 'won', loss: 'lost' }[kind] || 'draw', 92));   // poke: they want another game
  $('#osub').textContent = r.fp ? `${r.fp.name} was forfeited for engine assistance (${Math.round(r.fp.conf * 100)}% sure)` : 'by ' + r.status.reason;
  $('#osub').style.textTransform = '';
  const M = r.match;
  const lastG = M && M.games[M.games.length - 1];
  const gid = r.local ? r.gid : r.startedAt && `${r.code}-${r.startedAt.toString(36)}`;
  if (M && M.done && lastG && gid && lastG.id === gid && mine && isMatch()) {   // this game decided the match
    const me1 = meN() || M.p[0], pts = Match.score(M).pts, opn = M.p.find((x) => x !== me1), sc = `${half(pts[me1])}–${half(pts[opn])}`;
    $('#otitle').textContent = !M.winner ? 'Match drawn' : !meN() ? `${M.winner} wins the match!` : M.winner === meN() ? 'You won the match!' : 'You lost the match';
    $('#otitle').className = !M.winner ? 'draw' : !meN() || M.winner === meN() ? 'win' : 'loss';
    $('#osub').textContent = `${sc} · game ${M.games.length} ${res === 'draw' ? 'drawn' : 'by ' + r.status.reason}`;
    $('#osub').style.textTransform = 'none';
  }
  const side = (c) => {
    const p = r.players[c] || { name: '?' };
    return `<span class="avatar ${c}">${esc(p.name[0].toUpperCase())}</span><span class="on ${p.name !== 'Computer' && p.name !== user.name && !p.local && !p.bot ? 'plink' : ''}" data-name="${esc(p.name)}">${esc(p.name)}</span><span class="or">${p.elo}${p.prov ? '?' : ''}</span>`;
  };
  $('#oMe').innerHTML = side(me); $('#oOpp').innerHTML = side(opp);
  { const n = Math.ceil(r.moves.length / 2); $('#oMoves').textContent = n; $('#oMoves').nextElementSibling.textContent = n === 1 ? 'Move' : 'Moves'; $('#oAnalyze').classList.toggle('hidden', !n); $('#oClose').textContent = n ? 'Review moves' : 'Close'; }
  $('#oDur').textContent = fmtDur(r.endedAt && r.startedAt ? Math.max(0, r.endedAt - r.startedAt - (r.pms || 0)) : 0);
  $('#oCat').textContent = (isBot() ? (botGame.coach ? 'Coach' : botGame.local ? 'Pass & play' : botGame.clone ? 'Style clone' : 'Practice') : CAT_NAME[r.cat || catOfTc(r.tc)] || '') + ' · ' + tcLabel(r.tc).replace(/ \+ /, '\u00a0+\u00a0');
  $('#oRematch').classList.toggle('hidden', !mine || !!r.anon);
  const oa = $('#oanon'), reveal = r.anon === 'revealed' && mine && r.players[opp];
  oa.classList.toggle('hidden', !reveal);
  if (reveal) {
    const o = r.players[opp], rt = r.ratings && r.ratings[opp];
    oa.innerHTML = `<div class="oak">Anonymous match · the reveal</div><div class="oaw">You played <b class="plink" tabindex="0" role="link" data-name="${esc(o.name)}">${esc(o.name)}</b>, rated ${rt ? rt.before : o.elo}${o.prov ? '?' : ''}.</div><div class="oan muted">Accuracy, brilliant moves, mistakes and blunders are in the game review next to the board.</div><button class="small" id="oAnonAgain" type="button">Play another anonymous game</button>`;
    $('#oAnonAgain').onclick = () => { $('#over').classList.add('hidden'); enterAnon(); };
    if (anonRevKey !== r.code + r.startedAt) { anonRevKey = r.code + r.startedAt; setTimeout(() => { try { startAnalysis(false); } catch {} }, 600); }   // the summary: the engine review starts by itself
  }
  // rating line: before -> after (+X), counted up once; skeleton while the server is still settling
  const el = $('#orating');
  if (isBot() && botGame.local && botGame.local.rate) {
    const L = botGame.local, opp = esc(L.rate.opp);
    el.innerHTML = r.moves.length < 2 ? '<div class="onote">Not rated · the game ended before both players moved</div>'
      : L.sent === 'sent' ? `<div class="onote">Sent to <b>${opp}</b>. Ratings change when they accept it.</div>`
      : L.sent === 'failed' ? `<div class="onote">${esc(L.err)} <button class="small" id="oResend">Try again</button><br>It is also retried when you go back to the lobby.</div>`
      : `<div class="onote">Sending the result to <b>${opp}</b>…</div>`;
    const rs = $('#oResend'); if (rs) rs.onclick = () => sendLocalResult(botGame);
  } else if (isBot()) el.innerHTML = `<div class="onote">${botGame.coach ? 'Coach game · your coach\'s summary is next to the board' : botGame.local ? 'Pass & play · not rated' : botGame.clone ? (cloneTells(botGame) ? `Not rated · ${esc(botGame.clone.name)} gets a note that you played their clone` : 'Not rated · the comparison with the style is next to the board') : 'Practice game · not rated'}</div>`;
  else if (!mine) el.innerHTML = '';
  else if (r.unrated && r.placeBlock) el.innerHTML = `<div class="onote">Not rated · ${r.placeBlock === user.name ? 'play your placement games first: they set your rating' : `${esc(r.placeBlock)} is still playing placement games`}</div>`;
  else if (r.unrated) el.innerHTML = '<div class="onote">Not rated · the game ended before both players moved</div>';
  else if (r.ratings && r.ratings[me] && r.ratings[me].place) { const p = r.ratings[me].place; el.innerHTML = p.done ? `<div class="ornum"><span class="oa">${p.r}</span></div><div class="olbl">Placement done · your rating in every time control</div>` : `<div class="onote">Placement game ${p.k} of ${p.of} done · your rating comes after game ${p.of}</div>`; if (p.done) loadPlace(true); }
  else if (r.status.reason === 'ended by an admin') el.innerHTML = '<div class="onote">Ended by an admin · not rated</div>';
  else if (!r.ratings) el.innerHTML = '<div class="ornum"><span class="sk" style="width:190px;height:1.2em"></span></div><div class="olbl"><span class="sk" style="width:90px;height:.8em"></span></div>';
  else if (!overAnimated) {
    overAnimated = true;
    const x = r.ratings[me], d = x.delta;
    el.innerHTML = `<div class="ornum"><span class="ob">${x.before}</span><span class="ob">→</span><span class="oa">${x.before}</span><span class="od ${d > 0 ? 'pos' : d < 0 ? 'neg' : 'muted'}">(${d >= 0 ? '+' : '−'}${Math.abs(d)})</span></div><div class="olbl">${CAT_NAME[r.cat] || ''} rating${x.prov ? ' · provisional' : ''}${r.farm != null ? ` · same opponent again: ${Math.round(r.farm * 100)}% of the usual change` : ''}${r.place && r.place.who !== user.name ? ' · placement game: your rating can\'t drop' : ''}</div>${r.boost ? `<div class="oboost">Anonymous game · boosted ×${r.boost}: this change is ${r.boost} times the usual</div>` : r.boostOff ? `<div class="onote">Anonymous game · not boosted: ${r.boostOff === 'short' ? 'it ended before 10 moves each' : 'you already played each other anonymously twice this week'}</div>` : ''}`;
    const oa = el.querySelector('.oa'), t0 = performance.now(), dur = 700;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); oa.textContent = Math.round(x.before + (x.after - x.before) * e) + (x.prov ? '?' : ''); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
    setTimeout(() => { oa.textContent = x.after + (x.prov ? '?' : ''); }, dur + 80);   // final value even if animation frames are paused (background tab)
  }
}
$('#over').addEventListener('click', (e) => { const n = e.target.closest('.plink'); if (n) { $('#over').classList.add('hidden'); enterProfile(n.dataset.name); } });
function updateOver() {
  if (user && user.guest) return;
  if (!snap || $('#over').classList.contains('hidden')) return;
  if (snap.status.over) paintOver(snap);
  const b = $('#oRematch'), asked = snap.rematch.includes(snap.you);
  b.textContent = nextLabel(snap);
  b.disabled = asked && !canUnask(snap);
  paintOverMatch(snap);
  paintORival(snap);
}
setHTML($('#invPals'), Pals.svg('wait', 92));
$('#oRematch').onclick = async () => {
  if (snap && snap.tour && snap.match && snap.match.done) { $('#over').classList.add('hidden'); return enterTours(snap.tour.id); }
  if (isBot()) { $('#over').classList.add('hidden'); return botRematch(); } return rematchPress(); };
$('#oClose').onclick = () => $('#over').classList.add('hidden');
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (!openDialog() || openDialog().id === 'over')) $('#over').classList.add('hidden'); });
$('#oLobby').onclick = () => { $('#over').classList.add('hidden'); enterLobby(); };

// ---------- head-to-head match: scoreboard, next game countdown ----------
const half = (x) => { x = +x || 0; const w = Math.floor(x); return x - w ? (w ? w + '½' : '½') : String(w); };
const AUTO_NEXT = 10000;                                       // ms before you're marked ready for the next game
let mAuto = { key: '', at: 0, held: false, sent: false }, mTimer = null;
const isMatch = () => !!(snap && snap.match && (!isBot() || isLocal()) && !isArchive());
const meN = () => (isLocal() && !(botGame.local && botGame.local.rate) ? null : user.name);   // pass & play: both players are at this screen
const canUnask = (r) => !(r.match && isMatch() && !r.match.done);   // between the games of a match there is nothing to take back
async function rematchPress() {
  if (snap && snap.rematch.includes(snap.you) && canUnask(snap)) { await api('rematch', { code: gameCode, cancel: true }); return kick(); }
  mAuto.sent = true; await api('rematch', { code: gameCode }); kick();
}
function nextLabel(r) {
  const asked = r.rematch.includes(r.you), m = r.match;
  if (m && isMatch()) {
    if (m.done && r.tour) return 'Back to the tournament';
    if (asked && !m.done) return 'Waiting for opponent…';
    if (m.done && !asked) return r.tour ? 'Back to the tournament' : r.rematch.length ? 'Accept new match' : 'New match';
    if (!m.done) return r.rematch.length ? 'Next game · they\'re ready' : 'Next game';
  }
  if (asked && isBot()) return 'Waiting for opponent…';
  if (asked) { const o = r.players[r.you === 'w' ? 'b' : 'w']; return `${r.present && !r.present[r.you === 'w' ? 'b' : 'w'] ? `${o ? o.name : 'Opponent'} left` : r.rematchSeries ? 'Best of 3 offered' : 'Rematch offered'} · Cancel`; }
  if (r.rematchSeries) return 'Accept best of 3';
  return asked ? 'Waiting for opponent…' : r.rematch.length ? 'Accept rematch' : rvContextLabel(r) || 'Rematch';
}
// names in display order (you first) and each one's colour in the current game
function matchSides(r) {
  const m = r.match, names = m.p || [r.players.w && r.players.w.name, r.players.b && r.players.b.name].filter(Boolean);
  const mine = r.you === 'w' || r.you === 'b';
  const order = mine && names.includes(meN()) ? [meN(), ...names.filter((x) => x !== meN())] : names;
  const col = (n) => (r.players.w && r.players.w.name === n ? 'w' : 'b');
  return order.map((n) => ({ name: n, c: col(n) }));
}
// the line under the scoreboard: winner, Armageddon, match point, streak
function matchNote(r) {
  const m = r.match, s = Match.score(m), nm = (x) => (x === meN() ? 'You' : `<b>${esc(x)}</b>`);
  if (m.done) {
    const sides = matchSides(r), sc = sides.map((x) => half(s.pts[x.name])).join('–');
    const stopped = m.why !== 'stopped' ? '' : !m.by ? ' (stopped early)' : ` (stopped by ${m.by === meN() ? 'you' : esc(m.by)})`;
    if (!m.winner) return `Match ended level, ${sc}${stopped}.`;
    const how = m.why === 'armageddon' ? ' on the Armageddon decider' : stopped;
    return `<span class="mpwin">🏆 ${nm(m.winner)} ${m.winner === meN() ? 'win' : 'wins'} the match ${sc}${how}.</span>`;
  }
  const tc = r.tc, armaTxt = tc ? `Black gets ${fmt(Math.round(tc.base * Match.ARMA_BLACK) * 1000)} to White's ${fmt(tc.base * 1000)}, but` : 'Black has';
  if (r.arma && !r.status.over) return `<b>Armageddon decider.</b> ${armaTxt} a draw counts as a win for Black.`;
  if (m.arma) return `<b>Level!</b> Next game is an Armageddon decider: ${tc ? 'Black has less time, but ' : ''}a draw counts as a win for Black.`;
  const bits = [], mp = Match.matchPoint(m), st = Match.streak(m);
  if (mp.length === 2) bits.push('Match point for both of you');
  else if (mp.length) bits.push(`Match point for ${mp[0] === meN() ? 'you' : `<b>${esc(mp[0])}</b>`}`);
  if (st.n >= 2) bits.push(`${nm(st.name)} ${st.name === meN() ? 'have' : 'has'} won ${st.n} in a row`);
  if (m.fmt === 'ft') bits.push(`First to ${m.n} wins`);
  if (s.draws) bits.push(`${s.draws} draw${s.draws > 1 ? 's' : ''}`);
  return bits.join(' · ');
}
// countdown to the next game, shared by the sidebar and the result card
function matchCountdown(r) {
  const m = r.match, mine = (r.you === 'w' || r.you === 'b') && !(user && user.guest);   // a guest's card has its own Rematch button: nothing starts by itself
  if (!mine || !r.status.over || m.done || !r.players.w || !r.players.b) return null;
  const opp = r.players[r.you === 'w' ? 'b' : 'w'].name, theyReady = r.rematch.length && !r.rematch.includes(r.you);
  if (r.rematch.includes(r.you)) return { txt: `Ready · waiting for ${esc(opp)}…` };
  const key = r.local ? `local:${r.gid}` : `${r.code}:${m.no}:${m.games.length}`;   // every pass & play game has the code BOT
  if (mAuto.key !== key) mAuto = { key, at: Date.now() + AUTO_NEXT, held: false, sent: false };
  if (mAuto.held) return { txt: theyReady ? `${esc(opp)} is ready.` : 'Start the next game when you\'re ready.', held: true };
  const left = Math.max(0, Math.ceil((mAuto.at - Date.now()) / 1000));
  return { txt: `Next game in ${left}s${theyReady ? ` · ${esc(opp)} is ready` : ''}`, hold: true };
}
function matchTick() {
  if (!isMatch() || (user && user.guest) || !snap.status.over || snap.match.done || mAuto.held || mAuto.sent || snap.rematch.includes(snap.you)) { clearInterval(mTimer); mTimer = null; return; }
  if (document.hidden) { mAuto.at = Math.max(mAuto.at, Date.now() + 3000); return; }   // never start a game for someone who isn't looking
  if (Date.now() >= mAuto.at && (snap.you === 'w' || snap.you === 'b')) {
    mAuto.sent = true;
    if (isLocal()) return botRematch();
    api('rematch', { code: gameCode }).then((r) => { if (!r.ok) { mAuto.sent = false; mAuto.at = Date.now() + 3000; paintMatch(); } kick(); });   // failed: try again shortly
  }
  paintCount();
}
function paintCount() {
  const c = isMatch() ? matchCountdown(snap) : null;
  const html = c ? `<span>${c.txt}</span>${c.hold ? '<button class="small" data-mhold>Wait</button>' : ''}` : '';
  const el = $('#omatch .omcount'); if (el) setHTML(el, html);
  $('#mpHold').classList.toggle('hidden', !(c && c.hold));
  return c;
}
function paintMatch() {
  const on = isMatch() && !!snap.match;
  $('#matchpanel').classList.toggle('hidden', !on);
  if (!on) return;
  const m = snap.match, s = Match.score(m), sides = matchSides(snap), lead = Match.leader(m, s);
  const gameNo = m.done ? m.games.length : snap.status.over ? m.games.length : m.games.length + 1;
  setText($('#mpTitle'), snap.tour ? `🏆 ${snap.tour.name} · ${snap.tour.stage}` : `${Match.label(m)}${m.no > 1 ? ` · match ${m.no}` : ''}`);
  setText($('#mpSub'), m.done ? 'Finished' : snap.arma && !snap.status.over ? 'Armageddon' : m.fmt === 'bo' && m.n === 1 ? 'One game' : `Game ${gameNo}${m.fmt === 'bo' ? ` of ${m.n}` : ''}`);
  setHTML($('#mpScore'), sides.map((x) => `<div class="mprow${x.name === lead ? ' lead' : ''}"><span class="avatar ${x.c}" data-avn="${esc(x.name)}" data-avp="26">${esc(x.name[0].toUpperCase())}${avImg(x.name, 26, true)}</span><span class="mpn">${esc(x.name)}${x.name === meN() ? ' <span class="youtag">you</span>' : ''}</span><span class="mps">${half(s.pts[x.name])}</span></div>`).join(''));
  // one square per game: green = the first-listed player won, red = the other, grey = draw; empty squares still to play
  const a = sides[0] && sides[0].name;
  let dots = m.games.map((g, i) => {
    const k = !g.win ? 'd' : g.win === a ? 'a' : 'b', who = g.win ? `${g.win} won` : 'Draw';
    const go = g.id && !isLocal() ? ` data-mg="${i}" tabindex="0" role="button"` : '';   // a saved game opens its replay
    return `<i class="${k}${g.arma ? ' x' : ''}"${go} title="Game ${i + 1}${g.arma ? ' (Armageddon)' : ''}: ${esc(who)}, ${esc(g.why)} · ${esc(g.w)} had White${go ? ' · click to go through it' : ''}">${g.win ? esc(g.win[0].toUpperCase()) : '½'}</i>`;
  }).join('');
  if (!m.done && m.fmt === 'bo' && m.n > 1) for (let i = m.games.length; i < m.n; i++) dots += '<i></i>';   // one game: nothing to track
  if (!m.done && m.arma) dots += '<i class="x" title="Armageddon decider">A</i>';
  setHTML($('#mpDots'), dots);
  const past = (m.past || []).filter((x) => x.winner), wonBy = (n) => past.filter((x) => x.winner === n).length;
  const series = past.length && sides.length === 2 ? ` · Matches: ${sides.map((x) => `${esc(x.name)} ${wonBy(x.name)}`).join(', ')}` : '';
  setHTML($('#mpNote'), (matchNote(snap) || '') + series);
  const mine = snap.you === 'w' || snap.you === 'b';
  $('#mpActs').classList.toggle('hidden', !mine || m.done || !(snap.status.over || snap.moves.length < (snap.tour ? 2 : 1)));
  $('#mpEnd').classList.toggle('hidden', !!snap.tour);
  const oc = snap.you === 'w' ? 'b' : 'w';
  const waitingOpp = !!(snap.tour && mine && !snap.status.over && snap.moves.length < (oc === 'w' ? 1 : 2) && snap.players[oc] && !snap.present[oc] && !(snap.match && snap.match.games.length));
  $('#mpRemind').classList.toggle('hidden', !waitingOpp);                     // tournament matches are played to the end
  const c = paintCount();
  if (c && c.hold && !mTimer) mTimer = setInterval(matchTick, 250);
}
function paintOverMatch(r) {
  const el = $('#omatch'), on = isMatch() && !!r.match && r.status.over;
  el.classList.toggle('hidden', !on);
  if (!on) return;
  const s = Match.score(r.match), sides = matchSides(r);
  setHTML(el, `<div class="olbl">${r.tour ? `${esc(r.tour.name)} · ${esc(r.tour.stage)} · ` : ''}${Match.label(r.match)}</div>
    <div class="omscore">${sides.map((x) => `<span>${esc(x.name)}</span><b>${half(s.pts[x.name])}</b>`).join('<span class="muted">–</span>')}</div>
    <div class="mpnote" style="margin-top:6px">${matchNote(r)}</div><div class="omcount"></div>`);
  paintCount();
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-mhold], #mpHold')) { mAuto.held = true; paintMatch(); updateOver(); } });
$('#mpRemind').onclick = async () => {
  const b = $('#mpRemind'); if (!snap || !snap.tour) return;
  b.disabled = true;
  const r = await api('tour_remind', { id: snap.tour.id, fx: snap.tour.fx });
  b.textContent = r.ok ? 'Reminded ✓' : r.status === 429 ? 'Just reminded them' : 'Could not remind';
  setTimeout(() => { b.disabled = false; b.textContent = 'Remind them'; }, 30000);
};
$('#mpEnd').onclick = async () => {
  const s = Match.score(snap.match), lead = Match.leader(snap.match, s);
  if (!confirm(`End the match now?${lead ? ` ${lead === meN() ? 'You lead, so you take it' : lead + ' leads, so they take it'}.` : ' It is level, so nobody wins it.'}`)) return;
  if (isLocal()) { localMatchEnd(); return; }
  const r = await api('match_end', { code: gameCode });
  if (!r.ok) setText($('#sub'), r.error || 'Something went wrong.');
  kick();
};

// ---------- pause ----------
const pauseCall = async (route, body) => { const r = await api(route, { code: gameCode, ...(body || {}) }); if (!r.ok) setText($('#sub'), r.error || 'Something went wrong.'); kick(); return r; };
$('#pauseBtn').onclick = () => { if (snap && snap.pauseReq === snap.you) { pauseAsked = null; return pauseCall('pause_respond', { cancel: true }); } return pauseCall('pause_request'); };
$('#pauseYes').onclick = () => pauseCall('pause_respond', { accept: true });
$('#pauseNo').onclick = () => pauseCall('pause_respond', { accept: false });
$('#resumeBtn').onclick = () => pauseCall('unpause');
// an agreed pause: a "Resume" lasts a minute (RESUME_TTL on the server), counted down here; once it runs out it has to be pressed again
const RESUME_MS = 60e3;
function resumeLeft(c) { const a = snap && snap.resumeAge && snap.resumeAge[c]; return a == null ? 0 : Math.max(0, RESUME_MS - a - (Date.now() - snapAt)); }
function paintResume() {
  if (!snap || !snap.paused || snap.pauseKind === 'emerg' || view !== 'game') return;
  const you = snap.you, them = you === 'w' ? 'b' : 'w', rb = $('#resumeBtn');
  const mineL = resumeLeft(you), theirL = resumeLeft(them), ready = mineL > 0, s = (ms) => `0:${String(Math.ceil(ms / 1000)).padStart(2, '0')}`;
  if (rb.disabled !== ready) rb.disabled = ready;
  setText(rb, ready ? `Waiting for opponent… ${s(mineL)}` : 'Resume');
  setText($('#pausedTxt'), theirL > 0 && !ready ? `Your opponent is ready to continue. Press Resume within ${s(theirL)}` : ready ? 'Your Resume lasts a minute. If they miss it, press again.' : 'Clocks are stopped');
}
setInterval(paintResume, 500);
const EP = { busy: false, ask: 0, awayAt: 0 };
$('#emergBtn').onclick = async () => {
  if (EP.busy || !confirm('Use your one emergency pause for this game?\n\nThe clocks stop straight away. Only you can continue the game, and after 10 minutes the clocks start again by themselves. Your opponent can report it if it looks like it was used for an advantage.')) return;
  EP.busy = true; $('#emergBtn').disabled = true;
  try { await pauseCall('pause_emergency'); } finally { EP.busy = false; $('#emergBtn').disabled = false; }
};
const emergSent = (txt) => { const d = $('#emergDone'); setText(d, txt); d.classList.remove('hidden'); clearTimeout(EP.doneT); EP.doneT = setTimeout(() => d.classList.add('hidden'), 6000); };
$('#emergOk').onclick = async () => { $('#emergOk').disabled = true; const r = await pauseCall('pause_review', { report: false }); $('#emergOk').disabled = false; if (r.ok) emergSent('Thanks. Nothing was reported.'); };
$('#emergRep').onclick = () => { $('#emergRevAsk').classList.add('hidden'); $('#emergRepForm').classList.remove('hidden'); $('#emergNote').focus(); };
$('#emergRepCancel').onclick = () => { $('#emergRepForm').classList.add('hidden'); $('#emergRevAsk').classList.remove('hidden'); $('#emergRep').focus(); };
$('#emergRepForm').onsubmit = async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
  const r = await pauseCall('pause_review', { report: true, note: $('#emergNote').value });
  btn.disabled = false; if (r.ok) emergSent('Report sent to the admins. Thanks.');
};
// while the opponent is away on an emergency pause: how long, counted every second
setInterval(() => {
  if (!snap || !snap.paused || snap.pauseKind !== 'emerg' || snap.pauseBy === snap.you) return;
  const el = $('#pausedAway'); if (!el) return;
  const s = Math.max(0, Math.floor((Date.now() - EP.awayAt) / 1000));
  setText(el, `Away for ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
}, 1000);

// ---------- draw offers ----------
$('#drawBtn').onclick = async () => {
  if (isLocal()) { if (confirm('Do both players agree to a draw?')) botEnd('draw', 'agreement'); return; } const r = await api('draw_offer', { code: gameCode }); if (!r.ok) $('#sub').textContent = r.error; kick(); };
$('#drawYes').onclick = async () => { await api('draw_accept', { code: gameCode }); kick(); };
$('#drawNo').onclick = async () => { await api('draw_decline', { code: gameCode }); kick(); };

// warn before closing the tab in the middle of a game
window.addEventListener('beforeunload', (e) => {
  if (view === 'game' && !isBot() && snap && (snap.you === 'w' || snap.you === 'b') && !snap.status.over && snap.players.w && snap.players.b) { e.preventDefault(); e.returnValue = ''; }
});


// ---------- play the computer (runs entirely in your browser) ----------
const BOT_LEVELS = {
  1: { name: 'Easy', desc: 'Makes plenty of mistakes. A gentle warm-up.' },
  2: { name: 'Medium', desc: 'Plays sensible chess but misses deeper tactics.' },
  3: { name: 'Hard', desc: 'Calculates several moves ahead and punishes blunders.' },
  4: { name: 'Expert', desc: 'Thinks the longest. Tough to beat.' },
};
let botGame = null, botWorker = null, botReq = 0, botCb = null, botTimer = null, lobbyMode = 'friends';
let botLevel = (() => { try { return +localStorage.getItem('chess:botLevel') || 2; } catch { return 2; } })();
const isBot = () => botGame !== null && gameCode === 'BOT';
// pass & play: two people on one device. A bot game with no computer, where "you" is always the side to move.
const isLocal = () => isBot() && !!botGame.local;
const other = (c) => (c === 'w' ? 'b' : 'w');
function makeLocal(names, flip, tc, start, back) { const b = makeBot(2, 'w', tc, start); b.local = { w: names.w, b: names.b, flip, gid: newGid(), ...(start ? { start } : {}), ...(back ? { back } : {}) }; b.you = b.state.turn; return b; }
// the next pass & play game: colours swap; in a match the score carries over (or a new match starts after a finished one)
function nextLocal(L, tc) {
  const n = makeLocal({ w: L.b, b: L.w }, L.flip, tc, L.start, L.back);
  if (L.rate) n.local.rate = { me: other(L.rate.me), opp: L.rate.opp };
  if (L.match) {
    n.local.match = L.match.done ? Match.again(L.match) : L.match;
    if (!L.match.done && L.match.arma) {                                // the decider: Black has less time but draw odds
      n.local.arma = true;
      if (n.clock) n.clock.b = Math.round(tc.base * Match.ARMA_BLACK) * 1000;
    }
  }
  return n;
}
// a pass & play match between games lives here, so a reload doesn't lose it (games in progress are saved as usual)
function localMatchSave(L, tc) { try { if (L && L.match) localStorage.setItem('chess:localMatch', JSON.stringify({ v: 1, local: { ...L, sent: undefined, payload: undefined, err: undefined }, tc })); else localStorage.removeItem('chess:localMatch'); } catch {} }
function localMatchLoad() { try { const d = JSON.parse(localStorage.getItem('chess:localMatch')); return d && d.v === 1 && d.local && d.local.match ? d : null; } catch { return null; } }
function localMatchEnd() {
  const b = botGame; if (!b || !b.local || !b.local.match) return;
  Match.stop(b.local.match, meN());                                    // rated: the account holder; otherwise nobody in particular
  if (!botStatusOf(b).over && !b.hist.length && b.local.arma) { b.local.arma = false; if (b.clock) b.clock.b = b.clock.w; }   // stopped before a decider began
  if (botStatusOf(b).over || !b.hist.length) localMatchSave(b.local, b.tc); else botSave();
  sig = ''; pushBot();
}

const newGid = () => Math.random().toString(36).slice(2, 12);             // a client-made game id
function makeBot(level, you, tc, start) {
  const st = startState(start);
  return { level, you, tc, ...(start ? { start } : {}), state: st, moves: [], hist: [], last: null, positions: { [Chess.key(st)]: 1 }, rep: false, override: null, thinking: false,
    clock: tc ? { w: tc.base * 1000, b: tc.base * 1000, ts: Date.now() } : null };
}
function botStatusOf(b) {
  if (b.override) return { over: true, result: b.override.result, reason: b.override.reason, check: false };
  const st = Chess.status(b.state);
  if (!st.over && b.rep) return { over: true, result: 'draw', reason: 'threefold repetition', check: false };
  return st;
}
function applyBotMove(b, m, timed) {
  const mover = b.state.turn, now = Date.now();
  if (b.tc && timed) { if (b.moves.length >= 2) b.clock[mover] += b.tc.inc * 1000 - (now - b.clock.ts); b.clock.ts = now; }
  if (!b.startedAt) b.startedAt = now;
  b.moves.push(Chess.notate(b.state, m));
  b.hist.push(m.promo ? { from: m.from, to: m.to, promo: m.promo } : { from: m.from, to: m.to });
  b.state = Chess.apply(b.state, m);
  b.last = { from: m.from, to: m.to };
  if (b.local) b.you = b.state.turn;
  const k = Chess.key(b.state);
  b.positions[k] = (b.positions[k] || 0) + 1;
  if (b.positions[k] >= 3) b.rep = true;
}
function botSnap() {
  const b = botGame, now = Date.now(), st = botStatusOf(b);
  const run = b.tc && b.moves.length >= 2 && !st.over ? b.state.turn : null;
  const left = (c) => (b.clock ? Math.max(0, b.clock[c] - (run === c ? now - b.clock.ts : 0)) : null);
  const me = { name: user.name, elo: myElo }, cpu = b.coach ? { name: 'Coach', elo: coachRating(b.coach.s) } : b.clone ? { name: cloneLabel(b.clone.name), elo: b.clone.P.rating, bot: true } : { name: 'Computer', elo: BOT_LEVELS[b.level].name };
  const players = b.local ? { w: { name: b.local.w, elo: 'White', local: true }, b: { name: b.local.b, elo: 'Black', local: true } } : b.you === 'w' ? { w: me, b: cpu } : { w: cpu, b: me };
  return {
    code: 'BOT', start: b.start || null, you: b.you, state: b.state, moves: b.moves, last: b.last, status: st, local: !!b.local,
    pov: b.local ? (!b.local.flip ? 'w' : st.over && !b.override ? other(b.state.turn) : b.state.turn) : undefined,   // the board stays put after the final move
    players, present: { w: true, b: true },
    tc: b.tc, clock: b.clock ? { w: left('w'), b: left('b'), running: run } : null,
    delta: null, rematch: [], hist: b.hist, drawOffer: null, watching: 0,
    match: b.local && b.local.match ? b.local.match : null, arma: !!(b.local && b.local.arma), gid: b.local ? b.local.gid : null,
    startedAt: b.startedAt || null, endedAt: st.over ? (b.endedAt = b.endedAt || now) : null, cat: null, ratings: null,
  };
}
function pushBot() {
  const b = botGame;
  if (b.local && b.local.match && !b.local.scored && botStatusOf(b).over) {   // pass & play match: score the game that just ended
    const o = botStatusOf(b);
    b.local.scored = true;
    if (!b.local.match.done) Match.record(b.local.match, { id: b.local.gid, w: b.local.w, b: b.local.b, result: o.result, reason: o.reason, moves: b.moves.length, arma: !!b.local.arma });
    localMatchSave(b.local, b.tc);
  }
  const sn = botSnap();
  if (sn.status.over && b.local && b.local.rate && !b.local.sent) sendLocalResult(b);   // before painting, so the result card shows "sending"
  applySnapshot(sn); if (sn.status.over) botClear(); if (botGame && botGame.coach) coachAfterPush();
  if (botGame && botGame.clone) { if (sn.status.over) { cloneTell(botGame); if (window.Worker) cloneCompare(botGame); } paintClone(); }
}
// a rated pass & play game: the result goes to the opponent, who accepts or declines it from their lobby
async function sendLocalResult(b) {
  const L = b.local;
  if (b.hist.length < 2) { L.sent = 'skipped'; return; }               // not rated: the card says so
  if (!L.payload) {
    L.payload = {
      opp: L.rate.opp, color: L.rate.me, gid: L.gid, tc: b.tc, startedAt: b.startedAt, endedAt: b.endedAt || Date.now(),
      moves: b.hist.map((h) => Chess.sqName(h.from) + Chess.sqName(h.to) + (h.promo ? h.promo.toLowerCase() : '')),
      end: b.override ? { result: b.override.result, reason: b.override.reason } : null,
    };
    unsentResults((list) => [...list.filter((x) => x.gid !== L.gid), L.payload]);
  }
  L.sent = 'sending'; L.err = '';
  const r = await postResult(L.payload);
  L.sent = r.ok ? 'sent' : 'failed'; L.err = r.ok ? '' : r.error || 'Could not send the result.';
  if (botGame === b && snap) updateOver();
}
// results that haven't reached the server yet, kept per device and retried from the lobby
function unsentResults(fn) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('chess:unsentResults')) || []; } catch {}
  if (!fn) return list;
  list = fn(list);
  try { if (list.length) localStorage.setItem('chess:unsentResults', JSON.stringify(list)); else localStorage.removeItem('chess:unsentResults'); } catch {}
  return list;
}
async function postResult(p) {
  const r = await api('result_send', p);
  // kept for another try only when it may still go through (offline, server busy, too many waiting)
  if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 401)) unsentResults((list) => list.filter((x) => x.gid !== p.gid));
  return r;
}
let resendBusy = false;
async function resendResults() {
  if (resendBusy) return;
  resendBusy = true;
  try {
    for (const c of unsentClones()) await postClone(c);
    for (const p of unsentResults()) {
      const r = await postResult(p);
      if (!r.ok && r.status >= 400 && r.status < 500 && r.status !== 429) $('#err').textContent = `Your pass & play result for ${p.opp} could not be sent: ${r.error}`;
    }
  } finally { resendBusy = false; }
}

function botWorkerGet() {
  if (botWorker) return botWorker;
  try {
    botWorker = new Worker(botJs());
    botWorker.onmessage = (e) => { if (e.data.id === botReq && botCb) { const cb = botCb; botCb = null; cb(e.data.move && { ...e.data.move, why: e.data.why, think: e.data.think }); } };
    botWorker.onerror = () => { botWorker = null; if (botCb) { const cb = botCb; botCb = null; cb(null); } };
  } catch { botWorker = null; }
  return botWorker;
}
function botThink() {
  const b = botGame;
  if (!b || b.local || b.thinking || botStatusOf(b).over || b.state.turn === b.you || (b.coach && b.coach.wait)) return;
  b.thinking = true;
  const id = ++botReq, t0 = Date.now();
  const finish = (mv) => {
    const play = () => {
      if (id !== botReq || botGame !== b) return;
      b.thinking = false;
      if (botStatusOf(b).over) return;
      const all = Chess.legalMoves(b.state);
      const m = (mv && all.find((x) => x.from === mv.from && x.to === mv.to && (x.promo || undefined) === mv.promo)) || all[Math.floor(Math.random() * all.length)];
      const before = b.state, ply = b.moves.length;
      if (b.clone) b.clone.why = mv && mv.why;
      applyBotMove(b, m, true); botSave(); pushBot();
      if (!b.coach) liveBadge(before, m, ply, false);
    };
    // never answer instantly: it feels like a person (a clone takes about as long as its player, unless set to instant)
    botReplyLater(b, play, Math.max(0, (b.clone ? cloneThink(b, mv && mv.think) : 350) - (Date.now() - t0)));
  };
  const w = botWorkerGet();
  if (!w) return finish(null);
  botCb = finish;
  w.postMessage(b.clone ? cloneMsg(b) : { id, state: b.state, level: b.coach ? coachCfg(b.coach.s) : b.level, seen: b.positions });
}
function botHumanMove(from, to, promo) {
  const b = botGame;
  if (!b || b.thinking || b.state.turn !== b.you || botStatusOf(b).over) return;
  const m = Chess.legalMoves(b.state).find((x) => x.from === from && x.to === to && (x.promo || undefined) === promo);
  selected = null; legal = [];
  if (!m) { paintBoard(); return; }
  viewPly = null;
  const before = b.state, ply = b.moves.length;
  applyBotMove(b, m, true); botSave(); pushBot();
  if (b.coach) coachUserMove(before, m, ply); else liveBadge(before, m, ply, true);
  botThink();
}
// the bot's reply, waiting out its think time: one per game, so it can be played early (instant speed) or dropped
function botReplyLater(b, fn, ms) {
  botReplyDrop(b);
  const r = { fn, timer: setTimeout(() => botReplyNow(b, r), ms) };
  b.reply = r;
}
function botReplyNow(b, r = b.reply) { if (!r || b.reply !== r) return; botReplyDrop(b); r.fn(); }
function botReplyDrop(b) { if (b && b.reply) { clearTimeout(b.reply.timer); b.reply = null; } }
function botEnd(result, reason) {
  const b = botGame; if (!b) return;
  botReplyDrop(b);
  if (b.clock && b.moves.length >= 2) { b.clock[b.state.turn] = Math.max(0, b.clock[b.state.turn] - (Date.now() - b.clock.ts)); b.clock.ts = Date.now(); }   // the clocks stop where they stood
  b.override = { result, reason }; botReq++; botCb = null; b.thinking = false;
  pushBot();
}
function botTick() {
  const b = botGame;
  if (!b || !b.tc || b.override) return;
  const st = botStatusOf(b);
  if (st.over || b.moves.length < 2) return;
  const t = b.state.turn;
  if (b.clock[t] - (Date.now() - b.clock.ts) <= 0) { const f = Chess.flagged(b.state, t); botEnd(f.result, f.reason); }
}
const botKey = (b) => (b && b.coach ? 'chess:coachgame' : b && b.local ? 'chess:local' : b && b.clone ? 'chess:clone' : 'chess:bot');
function botSave() {
  const b = botGame; if (!b || !b.hist.length || botStatusOf(b).over) return;
  let clock = null;
  if (b.clock) { clock = { w: b.clock.w, b: b.clock.b }; if (b.moves.length >= 2) clock[b.state.turn] -= Date.now() - b.clock.ts; }
  try { localStorage.setItem(botKey(b), JSON.stringify({ v: 1, level: b.level, you: b.you, tc: b.tc, start: b.start || undefined, hist: b.hist, clock, coach: b.coach || undefined, local: b.local || undefined, clone: b.clone ? { name: b.clone.name, diff: b.clone.diff, speed: b.clone.speed, gid: b.clone.gid } : undefined, startedAt: b.startedAt })); } catch { return; }
  if (b.local && b.local.match && b.hist.length === 1) localMatchSave(null);   // saved with the game now: drop the between-games copy
}
function botClear(key = botKey(botGame)) { try { localStorage.removeItem(key); } catch {} }
function botLoad(key = 'chess:bot') {
  try {
    const d = JSON.parse(localStorage.getItem(key));
    if (!d || d.v !== 1 || !BOT_LEVELS[d.level]) return null;
    const b = makeBot(d.level, d.you, d.tc, d.start);
    if (d.coach) { b.coach = d.coach; b.coach.wait = false; }
    if (d.local) { b.local = d.local; b.you = b.state.turn; }
    if (d.clone) { const P = cloneCached(d.clone.name); if (!P) return null; b.clone = { name: d.clone.name, diff: Style.DIFF[d.clone.diff] ? d.clone.diff : 'true', P, gid: d.clone.gid || newGid(), speed: CLONE_SPEEDS.includes(d.clone.speed) ? d.clone.speed : 'real' }; }
    for (const h of d.hist) {
      const m = Chess.legalMoves(b.state).find((x) => x.from === h.from && x.to === h.to && (x.promo || undefined) === h.promo);
      if (!m) return null;
      applyBotMove(b, m, false);
    }
    if (b.tc && d.clock) b.clock = { w: d.clock.w, b: d.clock.b, ts: Date.now() };   // time spent away is not counted
    if (d.startedAt) b.startedAt = d.startedAt;
    return botStatusOf(b).over ? null : b;
  } catch { return null; }
}
function botLeave() {            // leaving the game screen: stop thinking, keep the saved game
  botReq++; botCb = null; clearInterval(botTimer); botTimer = null; coachReset();
  if (botWorker) { botWorker.terminate(); botWorker = null; }
  if (botGame) { botReplyDrop(botGame); if (botGame.clone && botGame.clone.cmp && botGame.clone.cmp.worker) botGame.clone.cmp.worker.terminate(); botGame.thinking = false; botGame = null; }
}
function enterBot(b) {
  stopLobby(); stopAdmin(); stopGame(); resetAnalysis();
  botGame = b; view = 'game'; gameCode = 'BOT'; track(b.local ? 'local' : 'bot');
  snap = null; sig = ''; selected = null; legal = []; premoves = []; arrows = []; marks = [];
  viewPly = null; prevMoves = null; prevOver = false; prevCode = 'BOT'; pending = null; sending = false;
  $('#over').classList.add('hidden'); document.title = baseTitle;
  setUrl(b.coach ? '/?coach=game' : b.local ? '/?local=1' : '/?bot=1');
  show('game'); hideGameChat();
  clearInterval(clockTimer); clockTimer = setInterval(drawClocks, 200);
  clearInterval(botTimer); botTimer = setInterval(botTick, 250);
  if (b.clone && !b.clone.P) b.clone.P = cloneCached(b.clone.name);
  botSave(); pushBot(); paintCoach(); paintClone(); botThink();
}
function hideGameChat() { $('#gchat').classList.add('hidden'); hideChatToast(); }
function botRematch() { const b = botGame; if (!b) return; if (b.local) return enterBot(nextLocal(b.local, b.tc)); if (b.coach) return startCoachGame(b.you === 'w' ? 'b' : 'w'); const n = makeBot(b.level, b.you === 'w' ? 'b' : 'w', b.tc); if (b.clone) n.clone = { name: b.clone.name, diff: b.clone.diff, speed: b.clone.speed, P: b.clone.P, gid: newGid() }; enterBot(n); }

// ---------- play against a style: a bot built from a player's archived games (style.js; the engine side is in bot.js) ----------
// The profile is built in a worker from the "style_games" API and cached per player on this device until they play
// a new game. A clone game is a computer game whose moves come from Style.choose; afterwards the whole game is
// scored again and compared with the profile ("You vs your bot").
// a saved choice: one of `allowed`, else the fallback
const prefGet = (key, allowed, fallback) => { try { const v = localStorage.getItem(key); return allowed.includes(v) ? v : fallback; } catch { return fallback; } };
const prefSet = (key, v) => { try { localStorage.setItem(key, v); } catch {} };
const CLONE_SPEEDS = ['real', 'instant'];
const CL = { speed: prefGet('chess:cloneSpeed', CLONE_SPEEDS, 'real'), name: '', P: null, games: null, req: 0, worker: null, busy: false, diff: prefGet('chess:cloneDiff', Object.keys(Style.DIFF), 'true'), cmp: null };
const isClone = () => isBot() && !!botGame.clone;
const cloneLabel = (name) => (name === user.name ? 'Your bot' : `${name}'s bot`);
const cloneKey = (name) => 'chess:style:' + name.toLowerCase();
// v1 profiles (before the learned models) still resume a saved game; Analyze rebuilds them
function cloneCached(name, v = 1) { try { const P = JSON.parse(localStorage.getItem(cloneKey(name))); return P && P.v >= v ? P : null; } catch { return null; } }
function cloneStore(P) {
  try { localStorage.setItem(cloneKey(P.name), JSON.stringify(P)); }
  catch {                                                    // full: keep only this one
    try { Object.keys(localStorage).filter((k) => k.startsWith('chess:style:')).forEach((k) => localStorage.removeItem(k)); localStorage.setItem(cloneKey(P.name), JSON.stringify(P)); } catch {}
  }
}
function cloneWorker() {
  if (CL.worker) return CL.worker;
  try {
    CL.worker = new Worker(botJs());
    CL.worker.onerror = (ev) => { ev.preventDefault(); CL.worker = null; CL.busy = false; $('#clProg').classList.add('hidden'); setText($('#clStatus'), 'Something went wrong while studying the games. Try again.'); };
  } catch { CL.worker = null; }
  return CL.worker;
}
const pct = (x) => Math.round(100 * x) + '%';
const perGame = (x) => (x >= 10 ? Math.round(x) : x.toFixed(1).replace(/\.0$/, ''));

async function cloneAnalyze(name, { force = false } = {}) {
  name = String(name || '').trim();
  if (!name) return;
  if (CL.busy && CL.worker) { CL.worker.terminate(); CL.worker = null; }   // a new request replaces the one still building
  const id = ++CL.req;
  CL.busy = true; CL.P = null;
  $('#clPlay').classList.add('hidden'); setHTML($('#clProfile'), '');
  setText($('#clStatus'), `Loading ${name}'s games…`);
  const r = await api('style_games', { name });
  if (id !== CL.req) return;
  if (!r.ok) { CL.busy = false; setText($('#clStatus'), r.status === 404 ? `There's no player called ${name}.` : r.error || 'Could not load their games.'); return; }
  CL.name = r.name;
  if (r.games.length < 3) {
    CL.busy = false;
    setText($('#clStatus'), r.games.length ? `${r.name} has only ${r.games.length} archived game${r.games.length === 1 ? '' : 's'}. A style needs at least 3 — play a few more online games first.` : `${r.name} has no archived games yet. Online games are archived when they finish.`);
    return;
  }
  const cached = cloneCached(r.name, 2);
  if (!force && cached && cached.last === r.games[0].id && cached.src === r.games.length) return cloneReady(cached, id);
  const w = cloneWorker();
  if (!w) { CL.busy = false; setText($('#clStatus'), 'This browser cannot run the engine (Web Workers are off).'); return; }
  setText($('#clStatus'), `Studying ${r.games.length} games by ${r.name}… (a minute or two, once)`);
  $('#clProg').classList.remove('hidden'); $('#clProg').querySelector('i').style.width = '0%';
  w.onmessage = (e) => {
    const d = e.data;
    if (d.id !== id || id !== CL.req) return;
    if (d.progress) { $('#clProg').querySelector('i').style.width = Math.round((100 * d.progress[0]) / d.progress[1]) + '%'; setText($('#clStatus'), `Studying ${r.name}'s games… ${d.progress[0]} of ${d.progress[1]}`); return; }
    if (d.profile) { cloneStore(d.profile); cloneReady(d.profile, id); }
  };
  w.postMessage({ type: 'profile', id, name: r.name, games: r.games, ms: Style.PROFILE_MS });
}
function cloneReady(P, id) {
  if (id !== CL.req) return;
  CL.busy = false; CL.P = P;
  $('#clProg').classList.add('hidden');
  setText($('#clStatus'), `Built from ${P.games} game${P.games === 1 ? '' : 's'} · ${new Date(P.built).toLocaleDateString()}`);
  setHTML($('#clProfile'), profileHTML(P));
  $('#clPlay').classList.remove('hidden');
  paintCloneSpeed();
  $('#clStart').textContent = `Play ${P.name === user.name ? 'your own' : P.name + "'s"} clone`;
  const re = $('#clRebuild'); if (re) re.onclick = () => cloneAnalyze(P.name, { force: true });
}

// Weak spots (mistakes, time trouble, results by opening and endgame) are shown only to the player themselves.
// Others can still play the bot, which plays with those weaknesses, but don't get them spelled out.
const WEAK_TAGS = ['Blunder-prone', 'Gets into time trouble'];
const ownStyle = (P) => P.name === user.name;
const shownTags = (P) => (ownStyle(P) ? P.tags : P.tags.filter((t) => !WEAK_TAGS.includes(t)));
// how well the bot copies them, measured on games it didn't learn from
function modelHTML(P) {
  const B = P.backtest, T = P.timeModel;
  if (!P.model) return '<div class="clnote">Not enough analysed moves to learn their choices yet: the bot uses a generic player model.</div>';
  const t = B && B.time ? ` Think times typically within ×${B.time.toFixed(1)} of theirs.` : T ? ' Think times copied from their games.' : ' No move times yet, so it uses their average pace.';
  return B ? `<div class="clfit"><b>${Math.round(100 * B.top1)}%</b><span>of ${ownStyle(P) ? 'your' : esc(P.name) + "'s"} moves predicted exactly in ${B.games} game${B.games === 1 ? '' : 's'} it didn't learn from (${Math.round(100 * B.top3)}% in its top 3; the engine alone, with the same opening book: ${Math.round(100 * B.engine)}%).${t}</span></div>`
    : `<div class="clnote">Learned from ${P.model.n} of their moves. Play 5+ games for an accuracy test.${t}</div>`;
}
// the profile card: summary tags and bars up front, the details folded away
function profileHTML(P) {
  const own = ownStyle(P), hidden = `<div class="clnote">Only ${esc(P.name)} can see this.</div>`;
  const bar = (label, v, lo, hi) => `<div class="clbar" title="${lo} ← → ${hi}"><span>${label}</span><i><b style="width:${v}%"></b></i><em>${v}</em></div>`;
  const list = (rows, empty) => (rows.length ? `<div class="cllist">${rows.map(([a, b]) => `<div><span>${a}</span><span>${b}</span></div>`).join('')}</div>` : `<div class="clnote">${empty}</div>`);
  const opn = (c) => list(P.openings[c].map((o) => [`<span class="eco">${esc(o.eco || '')}</span> ${esc(o.name)}`, own ? `${o.n}× · ${o.score}%` : `${o.n}×`]), 'No named openings yet.');
  const moveName = (u) => { const st = Chess.initial(), m = Chess.findUci(st, u); return m ? Chess.notate(st, m) : u; };
  const firsts = Object.entries(P.first.w).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([u, n]) => `1.${moveName(u)} (${n})`).join(', ');
  const reply = (k, label) => { const e = Object.entries(P.first[k]).sort((a, b) => b[1] - a[1])[0]; if (!e) return null; const st = Chess.apply(Chess.initial(), Chess.findUci(Chess.initial(), k === 'e4' ? 'e2e4' : 'd2d4')), m = Chess.findUci(st, e[0]); return `${label} 1…${m ? Chess.notate(st, m) : e[0]}`; };
  const replies = [reply('e4', 'vs 1.e4:'), reply('d4', 'vs 1.d4:')].filter(Boolean).join(' · ');
  const E = P.err, T = P.time;
  const phaseName = { o: 'opening', m: 'middlegame', e: 'endgame' };
  const worst = E ? Object.entries(E.phase).filter(([, v]) => v.n >= 5).sort((a, b) => (b[1].blunder + b[1].mistake) - (a[1].blunder + a[1].mistake))[0] : null;
  return `<div class="cltags">${shownTags(P).map((t) => `<span>${esc(t)}</span>`).join('')}</div>
  <div class="clbars">${bar('Aggression', P.aggr, 'defensive', 'aggressive')}${bar('Tactical', P.tact, 'positional', 'tactical')}${bar('Risk-taking', P.risk, 'safe', 'risky')}</div>
  ${modelHTML(P)}
  <div class="clnote">Plays at about ${P.rating} · ${P.results.win}W ${P.results.loss}L ${P.results.draw}D in these games${E && own ? ` · accuracy ${E.acc}%` : ''}</div>
  <details><summary>Full playstyle profile</summary>
    ${own ? '' : `<div class="clnote">${esc(P.name)}'s weak spots (mistakes, time trouble, results by opening and endgame) are only shown to them. The bot still plays with them.</div>`}
    <div class="clsec"><h3>Openings as White</h3>${firsts ? `<div class="clnote" style="margin:0 0 4px">${firsts}</div>` : ''}${opn('w')}</div>
    <div class="clsec"><h3>Openings as Black</h3>${replies ? `<div class="clnote" style="margin:0 0 4px">${replies}</div>` : ''}${opn('b')}</div>
    <div class="clsec"><h3>Tactics they use</h3>${list(P.tactics.map((t) => [t.name, `${perGame(t.perGame)} per game`]), 'No tactics spotted yet.')}</div>
    <div class="clsec"><h3>Endgames they reach</h3>${list(P.endgames.slice(0, 5).map((e) => [e.name, own ? `${e.n}× · scores ${e.score}%${e.acc != null ? ` · ${e.acc}% acc.` : ''}` : `${e.n}×`]), 'Their games rarely reach an endgame.')}${P.endgames.length ? `<div class="clnote">${pct(Math.min(1, P.reachedEnd))} of their games reach an endgame.</div>` : ''}</div>
    <div class="clsec"><h3>Habits</h3>${list([
      ['Castles', P.castle.none >= 0.99 ? 'rarely' : `${pct(P.castle.K)} kingside · ${pct(P.castle.Q)} queenside${P.castle.at ? ` · around move ${P.castle.at}` : ''}`],
      ['Checks', `${pct(P.rates.check)} of moves`], ['Captures', `${pct(P.rates.capture)} of moves`],
      ['Trades when they can', pct(P.rates.trade)], ['Sacrifices', `${perGame(P.sacs)} per game`],
      ['Pawn storms', `${pct(P.rates.storm)} of moves`], ['Retreats', `${pct(P.rates.retreat)} of moves`],
      ['Early queen moves', `${perGame(P.rates.queenEarly)} per game`],
    ], '')}</div>
    <div class="clsec"><h3>Mistakes</h3>${!own ? hidden : E ? list([
      ['Blunders', `${perGame(E.perGame.blunder)} per game`], ['Mistakes', `${perGame(E.perGame.mistake)} per game`], ['Inaccuracies', `${perGame(E.perGame.inaccuracy)} per game`],
      ...(worst ? [['Most errors in the', phaseName[worst[0]]]] : []),
      ['Usual kind', E.hung >= 0.5 ? 'leaving pieces hanging' : 'missing a tactic'],
    ], '') : '<div class="clnote">Not analyzed.</div>'}</div>
    <div class="clsec"><h3>Time management</h3>${!own ? (T ? list([['Average per move', `${T.avgSec}s`]], '') : '') + hidden : T ? list([
      ['Average per move', `${T.avgSec}s`], ['Quick moves (under 2s)', pct(T.fast)], ['Moves in time trouble', pct(T.trouble)], ['Lost on time', `${T.timeouts}×`],
      ...(T.share.o != null ? [['Clock used per move', ['o', 'm', 'e'].filter((k) => T.share[k] != null).map((k) => `${phaseName[k]} ${(100 * T.share[k]).toFixed(1)}%`).join(' · ')]] : []),
    ], '') : '<div class="clnote">No clock data yet: move times are recorded for games played from now on.</div>'}</div>
    <div class="row" style="margin-top:12px"><button class="small" id="clRebuild" type="button">Rebuild from latest games</button></div>
  </details>`;
}
const speedDesc = (sp, P) => (sp === 'instant' ? 'Replies as soon as it has picked its move.'
  : P && P.timeModel ? 'Takes about as long as they would: quick on obvious moves, slower on hard ones (from their own move times).'
  : 'Takes about as long as they usually do per move.');
function paintCloneSpeed() {
  document.querySelectorAll('#clSpeed button').forEach((x) => x.classList.toggle('on', x.dataset.s === CL.speed));
  $('#clSpeedDesc').textContent = speedDesc(CL.speed, CL.P);
}
document.querySelectorAll('#clSpeed button').forEach((x) => x.onclick = () => { CL.speed = x.dataset.s; prefSet('chess:cloneSpeed', CL.speed); paintCloneSpeed(); });
function paintCloneDiff() {
  document.querySelectorAll('#clDiff button').forEach((b) => b.classList.toggle('on', b.dataset.d === CL.diff));
  $('#clDiffDesc').textContent = Style.DIFF[CL.diff].desc;
}
document.querySelectorAll('#clDiff button').forEach((b) => b.onclick = () => { CL.diff = b.dataset.d; prefSet('chess:cloneDiff', CL.diff); paintCloneDiff(); });
$('#clForm').onsubmit = (e) => { e.preventDefault(); cloneAnalyze($('#clName').value); };
$('#modeClone').onclick = () => { playKeep({ mode: 'clone' }); setLobbyMode('clone'); };
$('#clStart').onclick = () => {
  if (!CL.P || !dropSaved('chess:clone')) return;
  const you = pickColor === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : pickColor;
  const b = makeBot(2, you, tcOf());
  b.clone = { name: CL.P.name, diff: CL.diff, speed: CL.speed, P: CL.P, gid: newGid() };      // in memory: works even if the cache couldn't be saved
  enterBot(b);
};
function paintCloneResume() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem('chess:clone')); } catch {}
  const ok = d && d.v === 1 && d.clone && Array.isArray(d.hist);
  $('#clResume').classList.toggle('hidden', !ok);
  if (ok) $('#clResumeText').textContent = `Game vs ${cloneLabel(d.clone.name)} in progress · move ${Math.floor(d.hist.length / 2) + 1}`;
}
$('#clResumeBtn').onclick = () => { const b = botLoad('chess:clone'); if (b) enterBot(b); else { botClear('chess:clone'); paintCloneResume(); } };
$('#clDiscardBtn').onclick = () => { botClear('chess:clone'); paintCloneResume(); };
function enterCloneLobby(name) {
  enterLobby(); setLobbyMode('clone');
  $('#clName').value = name;
  cloneAnalyze(name);
}
$('#pfClone').onclick = () => enterCloneLobby(pfData ? pfData.name : $('#pfName').textContent);
paintCloneDiff(); paintCloneSpeed();

// how long the clone thinks: the share of its clock the player usually spends in this phase
// ms left on the clock of the side to move (the clocks start after both sides' first moves)
const botClockLeft = (b) => (b.tc ? b.clock[b.state.turn] - (b.moves.length >= 2 ? Date.now() - b.clock.ts : 0) : null);
function cloneDelay(b) {
  const P = b.clone.P, T = P.time, ph = Style.phase(b.state, b.moves.length);
  if (b.tc && T && T.share[ph] != null) {
    const left = botClockLeft(b);
    return Math.max(400, Math.min(T.share[ph] * left * (0.6 + 0.8 * Math.random()), left * 0.2, 20000));
  }
  return T ? Math.max(400, Math.min(T.avgSec * 250, 2500)) : 500;
}
function cloneMsg(b) {
  const n = b.hist.length, left = botClockLeft(b);
  return { type: 'styled', id: botReq, state: b.state, profile: b.clone.P, opts: { ply: n, diff: b.clone.diff, seen: b.positions, instant: b.clone.speed === 'instant',
    ctx: { lastTo: n ? b.hist[n - 1].to : null, ownTo: n > 1 ? b.hist[n - 2].to : null }, clock: b.tc ? { left, base: b.tc.base } : null } };
}
// the think time the player's timing model drew for this move, kept well short of flagging (a clone never loses on
// time on purpose): at most a fifth of the clock left, and never the last few seconds
function cloneThink(b, ms) {
  if (b.clone.speed === 'instant') return 0;
  if (ms == null) return cloneDelay(b);
  const left = botClockLeft(b);
  if (left == null) return Math.max(300, Math.min(ms, 20000));
  return Math.max(0, Math.min(ms, left * 0.2, left - 3000, 60000));
}

// ----- the side panel: who you're playing during the game, the comparison after it -----
function paintClone() {
  const box = $('#clonepanel');
  if (!isClone()) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const b = botGame, P = b.clone.P, C = b.clone.cmp;
  setText($('#clpTitle'), `${cloneLabel(P.name)} · ${Style.DIFF[b.clone.diff].label}`);
  setText($('#clpLvl'), `about ${P.rating}`);
  setText($('#clpSpeed'), `Instant moves: ${b.clone.speed === 'instant' ? 'on' : 'off'}`);
  $('#clpSpeed').setAttribute('aria-pressed', b.clone.speed === 'instant');
  $('#clpSpeed').classList.toggle('hidden', botStatusOf(b).over);
  if (!botStatusOf(b).over) {
    const why = b.clone.why === 'book' ? `<div class="clnote">Last move came from ${P.name === user.name ? 'your' : esc(P.name) + "'s"} own opening repertoire.</div>` : '';
    return setHTML($('#clpBody'), `<div class="cltags">${shownTags(P).slice(0, 4).map((t) => `<span>${esc(t)}</span>`).join('')}</div><div class="clnote">Plays the way ${P.name === user.name ? 'you play' : esc(P.name) + ' plays'}, from ${P.games} archived games. After the game you'll see how it compared.</div>${why}`);
  }
  if (!C || !C.report) {
    const k = C ? Math.round((100 * C.an.filter(Boolean).length) / Math.max(1, C.n)) : 0;
    return setHTML($('#clpBody'), `<div class="clnote">Comparing your game with ${P.name === user.name ? 'your' : esc(P.name) + "'s"} style… ${k}%</div><div class="pbar"><i style="width:${k}%"></i></div>`);
  }
  setHTML($('#clpBody'), C.report);
}
// switch mid-game; going instant also ends a wait that is already running
$('#clpSpeed').onclick = () => {
  const b = botGame; if (!isClone()) return;
  b.clone.speed = b.clone.speed === 'instant' ? 'real' : 'instant';
  CL.speed = b.clone.speed; prefSet('chess:cloneSpeed', CL.speed);
  botSave(); paintClone(); paintCloneSpeed();
  if (b.clone.speed === 'instant') botReplyNow(b);
};
$('#clpBody').addEventListener('click', (e) => { const m = e.target.closest('[data-ply]'); if (m && snap) { goPly(+m.dataset.ply); } });

// a finished game against a friend's clone: they get an alert (the server replays the moves for the real result)
// (kept on the device until it goes through: retried from the lobby, like pass & play results)
const cloneTells = (b) => b.clone.name !== user.name && b.hist.length >= 2;
async function cloneTell(b) {
  const c = b.clone;
  if (c.told || !cloneTells(b)) return;
  c.told = true;
  const body = { name: c.name, gid: c.gid, diff: c.diff, color: b.you,
    moves: b.hist.map((h) => Chess.sqName(h.from) + Chess.sqName(h.to) + (h.promo ? h.promo.toLowerCase() : '')),
    end: b.override ? { result: b.override.result, reason: b.override.reason } : null };
  unsentClones((list) => [...list.filter((x) => x.gid !== body.gid), body]);
  await postClone(body);
}
function unsentClones(fn) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('chess:unsentClones')) || []; } catch {}
  if (!fn) return list;
  list = fn(list).slice(-20);
  try { if (list.length) localStorage.setItem('chess:unsentClones', JSON.stringify(list)); else localStorage.removeItem('chess:unsentClones'); } catch {}
  return list;
}
async function postClone(body) {
  const r = await api('clone_played', body);
  // kept for another try only when it may still go through (offline, server busy, rate limit)
  if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 401)) unsentClones((list) => list.filter((x) => x.gid !== body.gid));
}
function cloneCompare(b) {
  if (b.clone.cmp) return;
  const hist = b.hist.slice(), states = [Chess.initial()];
  for (const h of hist) { const st = states[states.length - 1]; states.push(Chess.apply(st, Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || undefined) === h.promo))); }
  const C = (b.clone.cmp = { n: hist.length, an: new Array(hist.length).fill(null), report: null, states, hist });
  const w = new Worker(botJs()), id = 1;
  C.worker = w;
  w.onmessage = (e) => {
    const d = e.data;
    if (d.ply) { C.an[d.ply.i] = d.ply; if (botGame === b && (d.ply.i % 4 === 0)) paintClone(); return; }
    if (d.done) { w.terminate(); C.worker = null; C.report = cloneReport(b); if (botGame === b) paintClone(); }
  };
  w.onerror = (ev) => { ev.preventDefault(); C.report = '<div class="clnote">The comparison could not run in this browser.</div>'; if (botGame === b) paintClone(); };
  w.postMessage({ type: 'compare', id, states: states.slice(0, -1), hist, side: b.you, profile: b.clone.P, ms: hist.length > 100 ? 70 : 110 });
  paintClone();
}

function cloneReport(b) {
  const P = b.clone.P, C = b.clone.cmp, an = C.an, hist = C.hist, states = C.states, you = b.you, bot = other(you);
  const self = P.name === user.name, who = self ? 'your' : `${esc(P.name)}'s`, botName = self ? 'Your bot' : `${esc(P.name)}'s bot`;
  const yr = Style.sideRecords(hist, you, an), br = Style.sideRecords(hist, bot, an);
  const ys = Style.sideStats(yr), bs = Style.sideStats(br);
  const castleOf = (recs) => (recs.find((r) => r.f.castle) || { f: {} }).f.castle || 'none';
  const usual = P.castle.K >= P.castle.Q && P.castle.K >= P.castle.none ? 'K' : P.castle.Q >= P.castle.none ? 'Q' : 'none';
  const botBook = Style.bookShare(hist, bot, P), youBook = Style.bookShare(hist, you, P);
  const botSim = Style.similarity(bs, P, { book: botBook, castle: castleOf(br) === usual ? 1 : 0 });
  const youSim = Style.similarity(ys, P, { book: youBook, castle: castleOf(yr) === usual ? 1 : 0 });
  const san = (i, u) => { const m = u && Chess.findUci(states[i], u); return m ? Chess.notate(states[i], m) : u || '?'; };
  const num = (i) => `${Math.floor(i / 2) + 1}${i % 2 ? '…' : '.'}`;
  // predictions over your moves
  const mine = an.filter((a) => a && a.pred), playedU = (i) => Style.uci(hist[i]);
  const hits = mine.filter((a) => a.pred === playedU(a.i)), top3 = mine.filter((a) => a.top.includes(playedU(a.i)));
  const moments = hits.filter((a) => a.legal >= 8 && a.pred !== a.best).concat(hits.filter((a) => a.legal >= 8 && a.pred === a.best)).slice(0, 3).sort((x, y) => x.i - y.i);
  const differ = mine.filter((a) => a.pred !== playedU(a.i) && a.played != null && a.predScore != null)
    .map((a) => ({ ...a, d: a.played - a.predScore })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).slice(0, 4).sort((x, y) => x.i - y.i);
  const cp = (d) => (Math.abs(d) >= 90000 ? 'a forced mate' : (Math.abs(d) / 100).toFixed(1) + ' pawns');
  const op = openingAt(states, hist.length);
  const tacList = (s) => Object.entries(s.tac).map(([k, n]) => `${Style.TACTICS[k]}${n > 1 ? ' ×' + n : ''}`).join(', ') || '—';
  const more = (a, b2, high) => (a === b2 ? '' : (a > b2) === high ? 'win' : '');
  const row = (label, a, b2, p, cmp) => `<tr><td>${label}</td><td class="${cmp ? cmp[0] : ''}">${a}</td><td class="${cmp ? cmp[1] : ''}">${b2}</td><td>${p}</td></tr>`;
  const E = self ? P.err : null;                         // someone else's mistake rates stay hidden here too
  const aggrLine = Math.abs(ys.aggr - bs.aggr) < 6 ? `You and ${botName.toLowerCase().startsWith('your') ? 'your bot' : botName} were about equally aggressive.`
    : ys.aggr > bs.aggr ? `You played more aggressively than ${self ? 'your bot' : botName} (${ys.aggr} vs ${bs.aggr}).` : `${botName} played more aggressively than you (${bs.aggr} vs ${ys.aggr}).`;
  const forcing = (recs) => recs.filter((r) => r.f.forcing).length / Math.max(1, recs.length);
  const fmtAcc = (s) => (s.acc == null ? '—' : s.acc + '%');
  return `<div class="clscore"><b>${botSim}%</b><span>style match: how closely ${self ? 'your bot' : botName} played like ${self ? 'you' : esc(P.name)} usually do${self ? '' : 'es'}</span></div>
  ${mine.length ? `<div class="clnote">${self ? 'Your bot' : botName} predicted <b>${hits.length} of ${mine.length}</b> of your moves (${pct(hits.length / mine.length)}), and had ${pct(top3.length / mine.length)} in its top three. ${self ? `You played ${youSim}% like your usual self.` : `Your own play was a ${youSim}% match for ${esc(P.name)}'s style.`}</div>` : ''}
  <div class="clsec"><h3>You vs ${self ? 'your bot' : botName}</h3>
  <table class="cltable"><thead><tr><th></th><th>You</th><th>Bot</th><th>${self ? 'You usually' : esc(P.name) + ' usually'}</th></tr></thead><tbody>
    ${row('Aggression', ys.aggr, bs.aggr, P.aggr, [more(ys.aggr, bs.aggr, true), more(bs.aggr, ys.aggr, true)])}
    ${row('Tactical', ys.tact, bs.tact, P.tact)}
    ${row('Risk-taking', ys.risk, bs.risk, P.risk)}
    ${row('Sacrifices', ys.sacs, bs.sacs, perGame(P.sacs))}
    ${row('Accuracy', fmtAcc(ys), fmtAcc(bs), E ? E.acc + '%' : self ? '—' : 'hidden', [more(ys.acc || 0, bs.acc || 0, true), more(bs.acc || 0, ys.acc || 0, true)])}
    ${row('Blunders', ys.blunders, bs.blunders, E ? perGame(E.perGame.blunder) : self ? '—' : 'hidden')}
    ${row('Mistakes', ys.mistakes, bs.mistakes, E ? perGame(E.perGame.mistake) : self ? '—' : 'hidden')}
  </tbody></table>
  <div class="clnote">${aggrLine}</div></div>
  <div class="clsec"><h3>Openings</h3><div class="cllist">
    <div><span>This game</span><span>${op ? `<span class="eco">${esc(op.eco)}</span> ${esc(op.name)}` : 'Unclassified'}</span></div>
    ${botBook != null ? `<div><span>Bot followed ${who} repertoire</span><span>${pct(botBook)} of its book moves</span></div>` : `<div><span>Bot's opening</span><span>left ${who} usual lines early</span></div>`}
    ${youBook != null ? `<div><span>You played ${who} usual moves</span><span>${pct(youBook)}</span></div>` : ''}
  </div></div>
  <div class="clsec"><h3>Tactical tendencies</h3><div class="cllist">
    <div><span>You</span><span>${tacList(ys)}</span></div><div><span>Bot</span><span>${tacList(bs)}</span></div>
    <div><span>Forcing moves (checks, captures, threats)</span><span>you ${pct(forcing(yr))} · bot ${pct(forcing(br))}</span></div>
  </div></div>
  ${moments.length ? `<div class="clsec"><h3>${self ? 'Your bot predicted you would…' : `${esc(P.name)} would have played that too`}</h3><div class="cllist">${moments.map((a) => `<div class="clmoment" data-ply="${a.i + 1}" title="Show this position">${num(a.i)} <b>${san(a.i, a.pred)}</b> — ${self ? 'predicted, and you played it' : `${esc(P.name)}'s pick, and yours`}${a.pred !== a.best ? ` (the engine preferred ${san(a.i, a.best)})` : ''}</div>`).join('')}</div></div>` : ''}
  ${differ.length ? `<div class="clsec"><h3>Where your decisions differed</h3><div class="cllist">${differ.map((a) => `<div class="clmoment" data-ply="${a.i + 1}" title="Show this position">${num(a.i)} you played <b>${san(a.i, playedU(a.i))}</b>, ${self ? 'your bot expected' : esc(P.name) + ' would play'} <b>${san(a.i, a.pred)}</b>${Math.abs(a.d) >= 30 ? ` · ${a.d > 0 ? 'yours was better' : 'theirs was better'} by ${cp(a.d)}` : ' · about equal'}</div>`).join('')}</div></div>` : ''}
  <div class="clnote">One game is a small sample, so take the scores as a rough guide. Click a move to see the position.</div>`;
}

// ---------- archived games: replayed in the normal game screen from the saved record (read-only, no polling) ----------
let archive = null;                                     // { id, back, game } while an archived game is open
const isArchive = () => archive !== null && gameCode === 'ARCHIVE';
function leaveArchive() {
  stopReplay(); document.body.classList.remove('nogame');
  if (!archive) return;
  archive = null; document.body.classList.remove('archive'); resetAnalysis();
  setText($('#leave').lastChild, ' Lobby');
}
// The saved game becomes an ordinary finished-game snapshot, so the board, move list, opening panel and review all
// work exactly as they do at the end of a live game. The position is rebuilt from the saved moves with the engine.
// what each clock showed when the game ended (older games: after each player's last move, and nothing for whoever ran out)
function endClock(g, turn) {
  if (g.ek) return { w: g.ek[0], b: g.ek[1], running: null };
  const last = (i) => { for (let k = g.ck.length - 1; k >= 0; k--) if (k % 2 === i) return g.ck[k]; return g.tc.base * 1000; }, c = { w: last(0), b: last(1), running: null };
  if (/^timeout/.test(g.reason)) c[turn] = 0;
  return c;
}
function archiveSnap(g) {
  const you = g.players.w.name === user.name ? 'w' : g.players.b.name === user.name ? 'b' : 's';
  const H = buildStates(g.hist), n = H.states.length - 1, state = H.states[n];
  return {
    code: 'ARCHIVE', you, state, moves: g.moves.slice(0, n), last: n ? g.hist[n - 1] : null,
    status: { over: true, result: g.result, reason: g.reason, check: Chess.inCheck(state, state.turn) },
    players: g.players, present: { w: false, b: false }, tc: g.tc, ck: g.tc && g.ck && g.ck.length === g.hist.length ? g.ck : null,
    clock: g.tc && g.ck && g.ck.length === g.hist.length ? endClock(g, state.turn) : null,
    delta: g.ratings ? { w: g.ratings.w.delta, b: g.ratings.b.delta } : null, rematch: [], hist: g.hist.slice(0, n), drawOffer: null, watching: 0,
    cat: g.cat, ratings: g.ratings, unrated: !g.rated, startedAt: g.startedAt, endedAt: g.endedAt, v: 0, paused: false, pauseReq: null, resumeReady: [],
  };
}
// a finished game of the match in room `code` opens like any finished game; Back returns to the match
function onMatchTile(e) {
  const d = e.target.closest('#mpDots [data-mg]'); if (!d || !snap || !snap.match || isArchive()) return;
  if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
  const g = snap.match.games[+d.dataset.mg]; if (!g || !g.id) return;
  e.preventDefault(); mAuto.held = true;                           // don't start the next game while they look back
  $('#over').classList.add('hidden');
  enterArchive(g.id, { back: 'match:' + gameCode, match: { live: !snap.match.done } });
}
$('#mpDots').addEventListener('click', onMatchTile); $('#mpDots').addEventListener('keydown', onMatchTile);
// the result card's backdrop covers the match panel: let a click there still reach a tile
const tileAt = (e) => document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.matches && x.matches('#mpDots [data-mg]'));
$('#over').addEventListener('click', (e) => { if (e.target === $('#over')) { const t = tileAt(e); if (t) t.click(); } });
$('#over').addEventListener('mousemove', (e) => $('#over').classList.toggle('mgpeek', e.target === $('#over') && !!tileAt(e)));
async function enterArchive(id, { analyze = false, back = null, at = 0, note = '', study = null, match = null } = {}) {
  stopLobby(); stopAdmin(); stopGame(); if (window.Lounge) { Lounge.stop(); if (!study) Lounge.studyEnd(); }
  archive = { id, back, game: null, note, noteAt: note ? at : null, study, match }; view = 'game'; gameCode = 'ARCHIVE';
  snap = null; sig = ''; selected = null; legal = []; premoves = []; arrows = []; marks = [];
  viewPly = null; prevMoves = null; prevOver = false; prevCode = 'ARCHIVE'; pending = null; sending = false;
  $('#over').classList.add('hidden'); document.title = 'Game replay · Chess';
  setUrl('/?archive=' + encodeURIComponent(id));
  document.body.classList.add('archive'); document.body.classList.remove('nogame');
  show('game'); hideGameChat(); gameSkeleton();
  $('#leave').lastChild.textContent = study ? ' Back to room' : back === 'records' ? ' Back to Hall of Fame' : match ? (match.live ? ' Back to live game' : ' Back to the match') : ' Back to games';
  let r = await gaFetch(id);
  // a match game that only just ended may still be being saved: wait for it a little
  for (let k = 0; match && !r.ok && r.status === 404 && k < 8 && isArchive() && archive.id === id; k++) { setText($('#status'), 'Saving the game…'); await new Promise((ok) => setTimeout(ok, 1000)); r = await gaFetch(id); }
  if (!isArchive() || archive.id !== id) return;          // the player moved on while it loaded
  if (!r.ok) { setText($('#status'), r.status === 404 ? 'Game not found' : 'Could not load the game'); setText($('#sub'), r.error || ''); setHTML($('#top'), ''); setHTML($('#bottom'), ''); document.body.classList.add('nogame'); return; }
  archive.game = r.game;
  applySnapshot(archiveSnap(r.game));
  goPly(at == null ? null : Math.min(at, r.game.hist.length));
  if (analyze) startAnalysis(false);
  if (study && window.Lounge) Lounge.studyStart(study);
}

// ---------- replay: play through a finished game (archived or just ended) at a chosen speed ----------
const RP = { timer: null, speed: (() => { try { return +localStorage.getItem('chess:replaySpeed') || 1; } catch { return 1; } })() };
const RP_SPEEDS = [0.5, 1, 2, 4];                         // moves per second
const PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
const replayable = () => !!(snap && snap.status.over && (snap.hist || []).length);
// move to ply p as the player asked (buttons, keys, move list, graph); keeps a running replay going from there
function navTo(p) {
  const from = curPly();
  goPly(p);
  const to = curPly();
  if (to === from + 1 && snap) moveSound(to);
  if (RP.timer) { clearTimeout(RP.timer); RP.timer = to >= (snap.hist || []).length ? null : setTimeout(stepReplay, 1000 / RP.speed); paintReplay(); }
}
function moveSound(ply) { const m = snap.moves[ply - 1]; if (m) sfx(/[+#]$/.test(m) ? 'check' : m.includes('x') ? 'capture' : 'move'); }
function stepReplay() {
  RP.timer = null;
  if (!replayable() || view !== 'game') return paintReplay();
  const n = snap.hist.length, p = curPly() + 1;
  goPly(p); moveSound(p);
  if (p < n) RP.timer = setTimeout(stepReplay, 1000 / RP.speed);
  paintReplay();
}
function toggleReplay() {
  if (RP.timer) return stopReplay();
  if (!replayable()) return;
  if (curPly() >= snap.hist.length) goPly(0);            // at the end: start over
  RP.timer = setTimeout(stepReplay, Math.min(400, 1000 / RP.speed));
  paintReplay();
}
function stopReplay() { clearTimeout(RP.timer); RP.timer = null; paintReplay(); }
function paintReplay() {
  const on = replayable(), b = $('#mvPlay'), sp = $('#mvSpeed'), playing = !!RP.timer;
  b.classList.toggle('hidden', !on); sp.classList.toggle('hidden', !on);
  if (!on) return;
  setHTML(b, playing ? PAUSE_ICON : PLAY_ICON);
  b.classList.toggle('on', playing);
  b.setAttribute('aria-pressed', String(playing)); b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  b.title = playing ? 'Pause (Space)' : 'Play through the game (Space)';
  setText(sp, RP.speed + '×'); sp.title = `Replay speed: ${RP.speed} move${RP.speed === 1 ? '' : 's'} per second`;
}
$('#mvPlay').onclick = toggleReplay;
$('#mvSpeed').onclick = () => {
  RP.speed = RP_SPEEDS[(RP_SPEEDS.indexOf(RP.speed) + 1) % RP_SPEEDS.length];
  try { localStorage.setItem('chess:replaySpeed', RP.speed); } catch {}
  if (RP.timer) { clearTimeout(RP.timer); RP.timer = setTimeout(stepReplay, 1000 / RP.speed); }
  paintReplay();
};

// ----- lobby: mode switch, difficulty, resume -----
function setLobbyMode(m) {
  lobbyMode = m;
  $('#modeFriends').classList.toggle('on', m === 'friends'); $('#modeBot').classList.toggle('on', m === 'bot'); $('#modeLocal').classList.toggle('on', m === 'local'); $('#modeClone').classList.toggle('on', m === 'clone');
  $('#friendOnly').classList.toggle('hidden', m !== 'friends'); $('#botOnly').classList.toggle('hidden', m !== 'bot'); $('#localOnly').classList.toggle('hidden', m !== 'local'); $('#cloneOnly').classList.toggle('hidden', m !== 'clone');
  $('#colorRow').classList.toggle('hidden', m === 'local');
  $('#fmtRow').classList.toggle('hidden', m !== 'friends' && m !== 'local');
  if (m === 'bot') paintBotResume();
  if (m === 'clone') { paintCloneResume(); if (!$('#clName').value && user) $('#clName').value = user.name; }
  if (m === 'local') paintLocalResume();
}
function paintLevels() {
  document.querySelectorAll('#levels button').forEach((b) => b.classList.toggle('on', +b.dataset.l === botLevel));
  $('#levelDesc').textContent = BOT_LEVELS[botLevel].desc;
}
document.querySelectorAll('#levels button').forEach((b) => b.onclick = () => {
  botLevel = +b.dataset.l; try { localStorage.setItem('chess:botLevel', botLevel); } catch {} paintLevels();
});
$('#modeFriends').onclick = () => { playKeep({ mode: '' }); setLobbyMode('friends'); };
$('#modeBot').onclick = () => { playKeep({ mode: 'bot' }); setLobbyMode('bot'); };
// one unfinished game is kept per kind: ask before a new one takes its place
function dropSaved(key) {
  let d = null; try { d = JSON.parse(localStorage.getItem(key)); } catch {}
  return !(d && Array.isArray(d.hist) && d.hist.length > 1) || confirm('You have an unfinished game here. Start a new one and lose it?');
}
$('#botStart').onclick = () => {
  if (!dropSaved('chess:bot')) return;
  const you = pickColor === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : pickColor;
  enterBot(makeBot(botLevel, you, tcOf()));
};
function paintBotResume() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem('chess:bot')); } catch {}
  const ok = d && d.v === 1 && BOT_LEVELS[d.level] && Array.isArray(d.hist);
  $('#botResume').classList.toggle('hidden', !ok);
  if (ok) $('#botResumeText').textContent = `Game vs ${BOT_LEVELS[d.level].name} in progress · move ${Math.floor(d.hist.length / 2) + 1}`;
}
$('#botResumeBtn').onclick = () => { const b = botLoad(); if (b) enterBot(b); else { botClear(); paintBotResume(); } };
$('#botDiscardBtn').onclick = () => { botClear(); paintBotResume(); };
$('#modeLocal').onclick = () => { playKeep({ mode: 'local' }); setLobbyMode('local'); };
let localSide = 'w';
const paintLocalRated = () => { const on = $('#localRated').checked; $('#localRatedBox').classList.toggle('hidden', !on); $('#localNames').classList.toggle('hidden', on); };
$('#localRated').onchange = paintLocalRated;
document.querySelectorAll('#localSide button').forEach((b) => b.onclick = () => {
  localSide = b.dataset.s; document.querySelectorAll('#localSide button').forEach((x) => x.classList.toggle('on', x === b));
});
$('#localStart').onclick = async () => {
  const flip = $('#localFlip').checked, rated = $('#localRated').checked;
  let names = { w: $('#localW').value.trim() || 'White', b: $('#localB').value.trim() || 'Black' }, rate = null;
  if (rated) {
    const opp = $('#localOpp').value.trim();
    if (!opp) { $('#err').textContent = "Type your opponent's username."; return; }
    const r = await api('profile', { name: opp });
    if (!r.ok) { $('#err').textContent = r.status === 404 ? `There's no player called ${opp}.` : r.error || 'Could not check that player.'; return; }
    if (r.name === user.name) { $('#err').textContent = "Your opponent can't be you."; return; }
    rate = { me: localSide, opp: r.name };
    names = localSide === 'w' ? { w: user.name, b: r.name } : { w: r.name, b: user.name };
  } else if (names.w === names.b) { names.w += ' (W)'; names.b += ' (B)'; }
  $('#err').textContent = '';
  const lm = localMatchLoad();
  if (lm && !lm.local.match.done) {
    if (!confirm(`Start over? Your unfinished match (${Match.label(lm.local.match)}, ${lm.local.match.p.join(' vs ')}) will be discarded.`)) return;
    localMatchSave(null);
  }
  try { localStorage.setItem('chess:localNames', JSON.stringify({ w: $('#localW').value.trim(), b: $('#localB').value.trim(), flip, rated, opp: $('#localOpp').value.trim(), side: localSide })); } catch {}
  const b = makeLocal(names, flip, tcOf());
  if (rate) b.local.rate = rate;
  const f = fmtOf();
  if (f) { b.local.match = Match.start(f); b.local.match.p = [names.w, names.b]; }
  enterBot(b);
};
function paintLocalResume() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem('chess:local')); } catch {}
  const ok = d && d.v === 1 && d.local && Array.isArray(d.hist);
  const lm = !ok && localMatchLoad();
  $('#localResume').classList.toggle('hidden', !ok && !lm);
  if (ok) $('#localResumeText').textContent = `${d.local.w} vs ${d.local.b} in progress · move ${Math.floor(d.hist.length / 2) + 1}`;
  else if (lm) {
    const M = lm.local.match, pts = Match.score(M).pts;
    $('#localResumeText').textContent = `${Match.label(M)}: ${M.p.map((x) => `${x} ${half(pts[x])}`).join(' – ')}${M.done ? ' · finished' : ''}`;
  }
}
$('#localResumeBtn').onclick = () => {
  const b = botLoad('chess:local'); if (b) return enterBot(b);
  botClear('chess:local');
  const lm = localMatchLoad(); if (lm) return enterBot(nextLocal(lm.local, lm.tc));   // a match between games: start its next game
  paintLocalResume();
};
$('#localDiscardBtn').onclick = () => { botClear('chess:local'); localMatchSave(null); paintLocalResume(); };
(() => {
  try {
    const d = JSON.parse(localStorage.getItem('chess:localNames')) || {};
    $('#localW').value = d.w || ''; $('#localB').value = d.b || ''; $('#localFlip').checked = d.flip !== false;
    $('#localRated').checked = !!d.rated; $('#localOpp').value = d.opp || '';
    if (d.side === 'b') $('#localSide [data-s="b"]').click();
  } catch {}
  paintLocalRated();
})();
paintLevels();


// ---------- Coach: an adaptive opponent that comments on every move you make ----------
// The coach's strength (s, 0..1) moves up when you win and down when you lose, so games stay close.
// While you play, a background engine scores every legal move in your position, so each move is graded the moment you make it.
const COACH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10 12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 2 9 2 12 0v-5"/><path d="M22 10v6"/></svg>';
const COACH_MS = 700;
const PV = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
const PNAME = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
const coachRating = (s) => Math.round((400 + s * 1600) / 25) * 25;
function coachData() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem('chess:coach')); } catch {}
  if (!d || typeof d.s !== 'number') d = { s: Math.max(0.05, Math.min(0.9, ((myElo || 1200) - 500) / 1600)), games: [], help: true };
  if (!Array.isArray(d.games)) d.games = [];
  if (d.help === undefined) d.help = true;
  return d;
}
function saveCoach(d) { try { localStorage.setItem('chess:coach', JSON.stringify(d)); } catch {} }
// engine settings for a strength between 0 (gives pieces away) and 1 (the full engine)
function coachCfg(s) {
  if (s < 0.5) return { depth: s < 0.22 ? 1 : 2, ms: 900, full: true, margin: Math.max(25, Math.round(300 - 550 * s)), random: Math.max(0, 0.2 - 0.38 * s) };
  return { depth: s < 0.65 ? 3 : s < 0.8 ? 4 : s < 0.92 ? 5 : 6, ms: Math.round(900 + 2200 * (s - 0.5)), full: false, margin: 0, random: Math.max(0, 0.05 - 0.1 * (s - 0.5)) };
}
const isCoach = () => isBot() && !!botGame.coach;
const CO = { worker: null, id: 0, ply: -1, res: null, waiting: null, prevWP: null, last: null, msg: null, hint: 0, arrow: null, mark: null };
function coachReset() {
  if (CO.worker) CO.worker.terminate();
  Object.assign(CO, { worker: null, ply: -1, res: null, waiting: null, prevWP: null, last: null, msg: null, hint: 0, arrow: null, mark: null });
}
function coachWorker() {
  if (CO.worker) return CO.worker;
  try {
    CO.worker = anaWorker();
    CO.worker.onmessage = onCoachResult;
    CO.worker.onerror = (ev) => { ev.preventDefault(); CO.worker = null; CO.ply = -1; };
  } catch { CO.worker = null; }
  return CO.worker;
}
// analyze the position whenever it is your turn (the result answers both "hint" and "how good was my move")
function coachAnalyze() {
  const b = botGame;
  if (!isCoach() || botStatusOf(b).over || b.state.turn !== b.you) return;
  const ply = b.moves.length;
  if (CO.ply === ply || CO.waiting) return;   // a move still waiting for its grade needs this analysis first
  const w = coachWorker(); if (!w) return;
  CO.ply = ply; CO.res = null; CO.hint = 0;
  w.postMessage({ type: 'analyze', id: ++CO.id, states: [b.state], hist: [], ms: COACH_MS, scores: true });
}
function onCoachResult(e) {
  const d = e.data;
  if (d.id !== CO.id || d.done || d.i !== 0) return;
  CO.res = d;
  if (CO.waiting) { const w = CO.waiting; CO.waiting = null; coachGrade(w); coachAnalyze(); return paintCoach(); }
  // did the opponent's last move hand you something?
  const b = botGame;
  if (b && CO.prevWP != null && !d.terminal && b.moves.length === CO.ply && WP(d.bestScore) - CO.prevWP >= 0.15 && b.coach.help)
    coachSay('chance', 'Your opponent just slipped up! There\'s a strong move in this position. Can you find it?', { hintFirst: true });
  if (CO.hint) coachHint(true);
  paintCoach();
}
const moveOf = (st, h) => Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || undefined) === (h.promo || undefined));
// What does the opponent get after this move? Mate, or the most valuable piece they can win.
function coachThreat(after) {
  let mate = null, win = null;
  for (const x of Chess.legalMoves(after)) {
    const nx = Chess.apply(after, x), st = Chess.status(nx);
    if (st.over && st.reason === 'checkmate') { mate = Chess.notate(after, x); break; }
    const victim = after.board[x.to]; if (!victim) continue;
    const back = Chess.legalMoves(nx).some((y) => y.to === x.to);
    const gain = PV[victim[1]] - (back ? PV[after.board[x.from][1]] : 0);
    if (gain >= 2 && (!win || gain > win.gain)) win = { gain, piece: victim[1], sq: x.to, free: !back, san: Chess.notate(after, x) };
  }
  return { mate, win };
}
// Why was this move bad? Used live by the coach and in the post-game review.
// side: null speaks to you ("Your knight…"); 'w'/'b' names the player ("White's knight…") for reviewing either side.
function explainMove(before, m, bm, c, ply, side = null) {
  if (!['inaccuracy', 'mistake', 'blunder'].includes(c) || !m) return { tag: null, why: '' };
  const me = side ? (side === 'w' ? 'White' : 'Black') : 'You', my = side ? me + '\'s' : 'Your', opp = side ? (side === 'w' ? 'Black' : 'White') : 'your opponent';
  const t = coachThreat(Chess.apply(before, m));
  const bAfter = bm ? Chess.apply(before, bm) : null, bMate = bAfter && Chess.status(bAfter).reason === 'checkmate', bsan = bm ? Chess.notate(before, bm) : '';
  if (t.mate) return { tag: 'hung', why: `This lets ${opp} checkmate with <b>${t.mate}</b>.` };
  if (bMate) return { tag: 'missed', why: `${me} had checkmate: <b>${bsan}</b>!` };
  if (t.win && c !== 'inaccuracy') return { tag: 'hung', why: t.win.free ? `${my} ${PNAME[t.win.piece]} on ${Chess.sqName(t.win.sq)} is left undefended, so <b>${t.win.san}</b> wins it for free.` : `It lets ${opp} win material with <b>${t.win.san}</b>.` };
  if (bm && before.board[bm.to] && PV[before.board[bm.to][1]] >= 3 && c !== 'inaccuracy') return { tag: 'missed', why: `${me} missed <b>${bsan}</b>, which wins a ${PNAME[before.board[bm.to][1]]}.` };
  return { tag: ply < 20 ? 'opening' : 'position', why: '' };
}
function coachGrade({ before, h, ply }) {
  const b = botGame, r = CO.res;
  if (!b || !r || !r.scores) return;
  const p = r.scores.find((x) => x.from === h.from && x.to === h.to && (x.promo || undefined) === (h.promo || undefined));
  const rr = { legal: r.legal, bestScore: r.bestScore, second: r.second, played: p ? p.s : null };
  const c = classifyMove(rr, before, h);
  const m = moveOf(before, h), san = m ? Chess.notate(before, m) : '';
  const bm = r.best && moveOf(before, r.best), bsan = bm ? Chess.notate(before, bm) : '';
  const isBest = r.best && r.best.from === h.from && r.best.to === h.to;
  const loss = rr.played == null ? 0 : Math.max(0, WP(rr.bestScore) - WP(rr.played));
  const acc = c === 'forced' ? null : Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss * 100) - 3.1669));
  const { tag, why } = explainMove(before, m, bm, c, ply);
  b.coach.log.push({ ply, c, acc, tag });
  CO.prevWP = rr.played == null ? null : WP(rr.played);
  CO.last = { ply, c };
  CO.arrow = null; CO.mark = null;
  // what the coach says
  const pick = (a) => a[ply % a.length];
  let text;
  if (c === 'brilliant') text = `Brilliant! <b>${san}</b> gives up material, and it works.`;
  else if (c === 'great') text = `Great find! <b>${san}</b> was the only really good move here.`;
  else if (c === 'best') text = pick([`<b>${san}</b> is the best move. Nice!`, `Spot on, <b>${san}</b> is exactly what I'd play.`, `Perfect. <b>${san}</b> is the top engine move.`]);
  else if (c === 'excellent') text = pick([`Excellent, <b>${san}</b> is nearly as good as the best move.`, `<b>${san}</b>, very solid. Keep it up.`]);
  else if (c === 'good') text = `<b>${san}</b> is a good move.${bsan && !isBest ? ` <b>${bsan}</b> was a little stronger.` : ''}`;
  else if (c === 'forced') text = `<b>${san}</b> was your only legal move.`;
  else {
    const head = { inaccuracy: 'Not quite.', mistake: 'That\'s a mistake.', blunder: 'Oops, that\'s a blunder.' }[c];
    text = `${head} ${why || ''} ${bsan ? `Better was <b>${bsan}</b> (green arrow).` : ''}`;
    if (bm) CO.arrow = { from: bm.from, to: bm.to };
  }
  const pause = (c === 'mistake' || c === 'blunder') && b.coach.help;
  if (pause && b.state.turn !== b.you) { b.coach.wait = true; botReq++; botCb = null; b.thinking = false; }   // hold the reply so you can read this
  if (b.coach.wait) pushBot();
  coachSay(c, text + (b.coach.wait ? ' <span class="muted">Take it back, or continue the game.</span>' : ''), { takeback: ['inaccuracy', 'mistake', 'blunder'].includes(c) && b.coach.help });
  if (c !== 'forced') { LB.shown = { ply, sq: h.to, c }; paintBadge(true); }
  botSave();
}
function coachSay(kind, html, opts = {}) { CO.msg = { kind, html, ...opts }; paintCoach(); }
function coachHint(auto) {
  const b = botGame; if (!isCoach() || b.state.turn !== b.you || botStatusOf(b).over) return;
  if (!CO.res) { CO.hint = 1; coachSay('hint', 'Let me look at the position…'); return; }
  const bm = CO.res.best && moveOf(b.state, CO.res.best);
  if (!bm) return;
  if (!auto) { CO.hint = Math.min(2, CO.hint + 1); b.coach.hints++; } else if (!CO.hint) CO.hint = 1;
  const pc = PNAME[b.state.board[bm.from][1]];
  if (CO.hint === 1) { CO.mark = bm.from; CO.arrow = null; coachSay('hint', `Hint: look at your <b>${pc}</b> on ${Chess.sqName(bm.from)}. Press Hint again to see the move.`); }
  else { CO.mark = null; CO.arrow = { from: bm.from, to: bm.to }; coachSay('hint', `The best move here is <b>${Chess.notate(b.state, bm)}</b>.`); }
  ovSig = ''; drawOverlay();
}
function coachTakeback() {
  const b = botGame; if (!isCoach() || !CO.last) return;
  const keep = CO.last.ply;
  botReq++; botCb = null;
  const nb = makeBot(b.level, b.you, null);
  nb.coach = b.coach; nb.startedAt = b.startedAt;
  for (const h of b.hist.slice(0, keep)) applyBotMove(nb, moveOf(nb.state, h), false);
  nb.coach.takebacks++; nb.coach.wait = false;
  const i = nb.coach.log.findIndex((x) => x.ply === keep); if (i >= 0) nb.coach.log.splice(i);
  botGame = nb; CO.last = null; CO.arrow = null; CO.mark = null; LB.shown = null;
  CO.prevWP = null;
  coachSay('info', 'Move taken back. Have another look. What is your opponent threatening?');
  botSave(); pushBot();
}
function paintCoach() {
  const box = $('#coachpanel');
  if (!isCoach()) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const b = botGame, st = botStatusOf(b), myTurn = b.state.turn === b.you && !st.over;
  let msg = CO.msg;
  if (!msg) msg = { kind: 'info', html: b.moves.length ? 'Your move. Take your time.' : 'Let\'s play! I\'ll tell you after every move how it went. Ask for a hint any time.' };
  const k = CLS[msg.kind];
  setHTML($('#coMsg'), `${k ? `<span class="sym" style="background:${k.c}">${k.sym}</span>` : ''}<span>${msg.html}</span>`);
  $('#coachpanel').dataset.kind = msg.kind;
  $('#coHint').classList.toggle('hidden', !myTurn || !b.coach.help);
  $('#coTake').classList.toggle('hidden', !msg.takeback || st.over || !CO.last);
  $('#coGo').classList.toggle('hidden', !b.coach.wait || st.over);
  setText($('#coLvl'), `Coach plays at about ${coachRating(b.coach.s)}`);
  ovSig = ''; drawOverlay();
}
// called after every position change in a coach game
function coachAfterPush() {
  const b = botGame;
  if (!isCoach()) return paintCoach();
  if (botStatusOf(b).over) { coachFinish(); return paintCoach(); }
  if (b.state.turn === b.you) { if (CO.ply !== b.moves.length) { CO.arrow = null; CO.mark = null; } coachAnalyze(); if (CO.msg && CO.msg.kind === 'hint') CO.msg = null; }
  paintCoach();
}
function coachUserMove(before, m, ply) {
  const h = m.promo ? { from: m.from, to: m.to, promo: m.promo } : { from: m.from, to: m.to };
  CO.arrow = null; CO.mark = null; CO.hint = 0;
  if (CO.ply !== ply) { CO.msg = null; return; }   // no analysis for this position (no worker support)
  if (CO.res) coachGrade({ before, h, ply });
  else { CO.waiting = { before, h, ply }; coachSay('info', 'Let me see…'); }
}
// game over: grade the game, adapt the strength, remember it
function coachFinish() {
  const b = botGame; if (!b || b.coach.done) return;
  b.coach.done = true; b.coach.wait = false;
  const st = botStatusOf(b), mine = b.coach.log.filter((x) => x.acc != null);
  const score = st.result === 'draw' ? 0.5 : st.result === b.you ? 1 : 0;
  const acc = mine.length ? mine.reduce((x, y) => x + y.acc, 0) / mine.length : null;
  const n = {}; for (const x of b.coach.log) n[x.c] = (n[x.c] || 0) + 1;
  const tags = {}; for (const x of b.coach.log) if (x.tag) tags[x.tag] = (tags[x.tag] || 0) + 1;
  const d = coachData(), before = d.s;
  if (b.coach.log.length >= 5) {
    // results move the level most; accuracy nudges it; heavy use of takebacks and hints counts as help
    let delta = 0.08 * (score - 0.5) * 2 + (acc != null ? (acc - 72) / 900 : 0);
    if (score === 1 && b.coach.takebacks + b.coach.hints > 4) delta *= 0.5;
    d.s = Math.max(0.02, Math.min(1, d.s + delta));
  }
  d.games.unshift({ t: Date.now(), res: score === 1 ? 'win' : score === 0 ? 'loss' : 'draw', reason: st.reason, acc: acc == null ? null : Math.round(acc * 10) / 10, n, tags, you: b.you, lvl: coachRating(b.coach.s), moves: Math.ceil(b.moves.length / 2), tb: b.coach.takebacks, hints: b.coach.hints });
  d.games = d.games.slice(0, 50);
  saveCoach(d);
  const head = score === 1 ? 'You won, well played!' : score === 0 ? 'I won this one, but you\'ll get me next time.' : 'A draw. Hard fought!';
  const parts = [];
  if (acc != null) parts.push(`Your accuracy: <b>${acc.toFixed(1)}%</b>.`);
  const bad = ['blunder', 'mistake'].filter((k) => n[k]).map((k) => `${n[k]} ${CLS[k].label.toLowerCase()}${n[k] > 1 ? 's' : ''}`);
  parts.push(bad.length ? `You made ${bad.join(' and ')}.` : 'No mistakes or blunders. Excellent!');
  const top = Object.entries(tags).sort((x, y) => y[1] - x[1])[0];
  if (top) parts.push(`Work on: <b>${FOCUS[top[0]].title.toLowerCase()}</b>. ${FOCUS[top[0]].tip}`);
  if (d.s > before + 0.005) parts.push(`Next game I'll play a bit stronger (about ${coachRating(d.s)}).`);
  else if (d.s < before - 0.005) parts.push(`Next game I'll go a bit easier (about ${coachRating(d.s)}).`);
  CO.arrow = null; CO.mark = null;
  coachSay('end', `${head} ${parts.join(' ')}`);
}
const FOCUS = {
  hung: { title: 'Hanging pieces', tip: 'Before every move, ask: "What can my opponent capture or check after this?"' },
  missed: { title: 'Missed tactics', tip: 'On each turn, look at every check, capture and threat you have before anything else.' },
  opening: { title: 'Opening play', tip: 'Control the center, develop knights and bishops, castle early, and avoid moving the same piece twice.' },
  position: { title: 'Planning', tip: 'When nothing is attacked, improve your worst piece and look for weak squares in your opponent\'s camp.' },
};

// ----- coach home page -----
let coColor = 'r';
function enterCoach() {
  stopLobby(); stopGame(); stopAdmin();
  view = 'coach'; gameCode = null;
  setUrl('/?coach');
  show('coach');
  paintCoachHome();
  paintAsk();
}
function paintCoachHome() {
  const d = coachData(), g = d.games, last = g.slice(0, 10);
  const scored = last.filter((x) => x.acc != null);
  const avgAcc = scored.length ? (scored.reduce((x, y) => x + y.acc, 0) / scored.length).toFixed(1) : '–';
  const bpg = last.length ? (last.reduce((x, y) => x + (y.n.blunder || 0), 0) / last.length).toFixed(1) : '–';
  const w = g.filter((x) => x.res === 'win').length, l = g.filter((x) => x.res === 'loss').length, dr = g.length - w - l;
  // greeting adapts to how the last games went
  let greet;
  if (!g.length) greet = `Hi ${esc(user.name)}! I'm your coach. We'll play a game, I'll tell you what was good and what wasn't after every move, and I'll adjust my strength to match yours.`;
  else {
    const prev = g.slice(10, 20).filter((x) => x.acc != null), pa = prev.length ? prev.reduce((x, y) => x + y.acc, 0) / prev.length : null;
    if (pa != null && avgAcc !== '–' && +avgAcc > pa + 3) greet = `Welcome back! Your accuracy is up from ${pa.toFixed(0)}% to ${avgAcc}% recently. That's real progress.`;
    else if (g[0].res === 'win') greet = 'Welcome back! You won our last game, so I\'ve turned up the difficulty a little.';
    else if (g[0].res === 'loss') greet = 'Welcome back! I took it a bit easier after last game. Let\'s go again.';
    else greet = 'Welcome back! Ready for another game?';
  }
  $('#coGreet').innerHTML = greet;
  setHTML($('#coCards'), [
    ['Coach level', coachRating(d.s), 'adapts after every game'],
    ['Games', g.length, `${w} W · ${l} L · ${dr} D`],
    ['Accuracy', avgAcc === '–' ? '–' : avgAcc + '%', 'last 10 games'],
    ['Blunders', bpg, 'per game, last 10'],
  ].map(([a, b2, c]) => `<div class="rcard" style="cursor:default"><div class="rc-l">${a}</div><div class="rc-r">${b2}</div><div class="rc-s">${c}</div></div>`).join(''));
  // focus areas from recent games
  const tags = {}; for (const x of last) for (const [k, v] of Object.entries(x.tags || {})) tags[k] = (tags[k] || 0) + v;
  const focus = Object.entries(tags).filter(([, v]) => v / Math.max(1, last.length) >= 0.4).sort((x, y) => y[1] - x[1]);
  let fh;
  if (g.length < 2) fh = '<div class="muted">Play a couple of games with me and I\'ll show you patterns in your mistakes here.</div>';
  else if (!focus.length) fh = '<div class="cofocus good"><b>Clean play</b><span>No repeating weakness in your recent games. I\'ll keep raising the level.</span></div>';
  else fh = focus.slice(0, 3).map(([k, v]) => `<div class="cofocus"><b>${FOCUS[k].title}</b> <span class="muted">${(v / last.length).toFixed(1)} per game</span><span>${FOCUS[k].tip}</span></div>`).join('');
  setHTML($('#coFocus'), fh);
  setHTML($('#coGames'), g.length ? `<table><thead><tr><th>Result</th><th>Color</th><th class="r">Accuracy</th><th class="r">Blunders</th><th class="r">Mistakes</th><th class="r">Coach</th><th class="r">Moves</th></tr></thead><tbody>${g.slice(0, 15).map((x) => `<tr><td><b class="cores ${x.res}">${x.res === 'win' ? 'Won' : x.res === 'loss' ? 'Lost' : 'Draw'}</b> <span class="muted">${esc(x.reason || '')}</span></td><td>${x.you === 'w' ? 'White' : 'Black'}</td><td class="r">${x.acc == null ? '–' : x.acc.toFixed(1) + '%'}</td><td class="r">${x.n.blunder || 0}</td><td class="r">${x.n.mistake || 0}</td><td class="r">${x.lvl}</td><td class="r">${x.moves}</td></tr>`).join('')}</tbody></table>` : '<div class="muted">No coach games yet.</div>');
  $('#coHelp').checked = d.help;
  document.querySelectorAll('#coColor button').forEach((x) => x.classList.toggle('on', x.dataset.c === coColor));
  let sv = null; try { sv = JSON.parse(localStorage.getItem('chess:coachgame')); } catch {}
  $('#coResume').classList.toggle('hidden', !(sv && Array.isArray(sv.hist)));
  if (sv && Array.isArray(sv.hist)) $('#coResumeText').textContent = `Game in progress · move ${Math.floor(sv.hist.length / 2) + 1}`;
}
function startCoachGame(you) {
  const d = coachData();
  const b = makeBot(2, you || (coColor === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : coColor), null);
  b.coach = { s: d.s, help: d.help, log: [], takebacks: 0, hints: 0, done: false };
  enterBot(b);
}
document.querySelectorAll('#coColor button').forEach((x) => x.onclick = () => { coColor = x.dataset.c; paintCoachHome(); });
$('#coHelp').addEventListener('change', (e) => { const d = coachData(); d.help = e.target.checked; saveCoach(d); });
$('#coStart').onclick = () => startCoachGame();
$('#coResumeBtn').onclick = () => { const b = botLoad('chess:coachgame'); if (b) enterBot(b); else { botClear('chess:coachgame'); paintCoachHome(); } };
$('#coDiscardBtn').onclick = () => { botClear('chess:coachgame'); paintCoachHome(); };
$('#coHint').onclick = () => coachHint(false);
$('#coTake').onclick = coachTakeback;
$('#coGo').onclick = () => { const b = botGame; if (!isCoach() || !b.coach.wait) return; b.coach.wait = false; CO.arrow = null; CO.msg = null; paintCoach(); botThink(); };
$('#navCoach').onclick = enterCoach;
if (!COACH_ARCHIVED) $('#navCoach').classList.remove('hidden');

// ----- Ask the coach: questions -> an explanation plus lessons and opening trainers (answers come from coachask.js) -----
const ASK = { log: [], busy: false };   // kept while the page is open, so coming back to the coach keeps the conversation
async function askCoach(q) {
  q = String(q || '').trim().slice(0, 200);
  if (!q || ASK.busy) return;
  ASK.busy = true;
  ASK.log.push({ q });
  paintAsk();
  let a;
  try {
    if (!window.COURSES) await loadScript('lessons.js');
    if (!self.OPENINGS_TSV) await loadScript('openings.js');
    CoachAsk.loadBook(self.OPENINGS_TSV);
    const d = coachData(), tags = {};
    for (const x of d.games.slice(0, 10)) for (const [k, v] of Object.entries(x.tags || {})) tags[k] = (tags[k] || 0) + v;
    const focus = Object.entries(tags).sort((x, y) => y[1] - x[1]).filter(([k, v]) => FOCUS[k] && v >= 2).map(([k]) => FOCUS[k].title);
    a = CoachAsk.answer(q, { courses: COURSES, done: learnDone(), focus });
  } catch { a = { html: 'I couldn\'t load my notes. Check your connection and ask again.', actions: [], ask: [] }; }
  ASK.busy = false;
  ASK.log[ASK.log.length - 1].a = a;
  if (ASK.log.length > 20) ASK.log.splice(0, ASK.log.length - 20);
  paintAsk();
}
function paintAsk() {
  const box = $('#coAskLog'), last = ASK.log.length - 1;
  box.innerHTML = ASK.log.map((t, i) => `<div class="ask-q">${esc(t.q)}</div>` + (!t.a ? '<div class="ask-a muted">Thinking…</div>'
    : `<div class="ask-a">${t.a.html}${t.a.actions.length ? `<div class="row">${t.a.actions.map((x, j) => `<button class="small ${x.minor ? 'minor' : j === 0 ? 'primary' : ''}" data-act="${i}:${j}">${esc(x.label)}</button>`).join('')}</div>` : ''}
      ${i === last && (t.a.ask || []).length ? `<div class="askchips">${t.a.ask.map((x) => `<button data-ask="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}</div>`)).join('');
  if (!ASK.log.length) box.innerHTML = `<div class="askchips">${['Teach me the Sicilian', 'Which opening should I learn?', 'The London System as White', 'What is a pin?', 'How do I improve?'].map((x) => `<button data-ask="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
  box.scrollTop = box.scrollHeight;
}
let drawAsked = null;                                      // my draw offer still on the table: { code, n: moves when seen }
let trainFrom = 'coach';
function askAction(x) {
  if (x.kind === 'lesson') { learnCourse = x.cid; enterLearn(x.cid).then(() => { const i = COURSES[x.cid].lessons.findIndex((l) => l.id === x.id); if (i >= 0) openLesson(x.cid, i); }); }
  else if (x.kind === 'course') enterLearn(x.cid);
  else if (x.kind === 'coach') startCoachGame();
  else if (x.kind === 'train') {
    const L = CoachAsk.trainer(x.name, x.side); if (!L) return;
    stopLobby(); stopGame(); stopAdmin();
    view = 'learn'; gameCode = null;
    trainFrom = document.body.dataset.view === 'coach' ? 'coach' : 'study'; setUrl('/?' + trainFrom);
    show('learn');
    openLesson('ask', 0, L);
  }
}
$('#coAskLog').addEventListener('click', (e) => {
  const c = e.target.closest('[data-ask]'); if (c) return askCoach(c.dataset.ask);
  const b = e.target.closest('[data-act]'); if (!b) return;
  const [i, j] = b.dataset.act.split(':').map(Number), t = ASK.log[i];
  if (t && t.a && t.a.actions[j]) askAction(t.a.actions[j]);
});
$('#coAskForm').addEventListener('submit', (e) => { e.preventDefault(); const q = $('#coAskQ').value; $('#coAskQ').value = ''; askCoach(q); });


// ---------- player profile: ratings per time control, history graph, recent games ----------
let pfData = null, pfCat = 'blitz', pfReq = 0;
function enterProfile(name, opts = {}) {
  stopLobby(); stopGame(); stopAdmin();
  view = 'profile'; gameCode = null;
  setUrl('/?profile=' + encodeURIComponent(name));
  show('profile');
  pfData = null; $('#profile').classList.remove('nouser');
  const id = ++pfReq;
  // skeleton that matches the final layout
  $('#pfAvatar').innerHTML = esc((name[0] || '?').toUpperCase()) + avImg(name, 64);
  $('#pfName').textContent = name;
  $('#pfSub').innerHTML = '<span class="sk" style="width:160px;height:.85em"></span>';
  $('#pfChallenge').classList.toggle('hidden', name === user.name); ['#pfGamesBtn', '#pfClone'].forEach((x) => { const b = $(x); if (b) b.classList.remove('hidden'); });
  paintPfFarm(null);                                                // hidden until the profile has loaded
  $('#pfChallenge').disabled = false; paintChallengeButtons();
  $('#pfClone').textContent = name === user.name ? 'Play my style' : 'Play their style'; $('#pfClone').title = name === user.name ? 'Play a bot that plays like you' : 'Play a bot that plays like this player';
  $('#pfAccount').classList.add('hidden'); $('#pfPhotoBox').classList.add('hidden'); $('#pfRecCode').classList.add('hidden');
  $('#pfCards').innerHTML = ['Bullet', 'Blitz', 'Rapid', 'Classical'].map((c) => `<div class="rcard"><div class="rc-l">${c}</div><div class="rc-r"><span class="sk" style="width:70px;height:.9em"></span></div><div class="rc-s"><span class="sk" style="width:90px;height:.8em"></span></div></div>`).join('');
  $('#pfCatName').textContent = CAT_NAME[pfCat];
  $('#pfGraph').innerHTML = '<span class="sk block" style="height:100%;border-radius:8px"></span>';
  $('#pfGamesBtn').textContent = name === user.name ? 'My games' : 'Games';
  gaLoad(name, id);
  if (opts.archive) requestAnimationFrame(() => $('#pfArchive').scrollIntoView({ block: 'start' }));
  api('profile', { name }).then((r) => {
    if (id !== pfReq || view !== 'profile') return;
    if (!r.ok) { $('#profile').classList.toggle('nouser', /^No player/.test(r.error || '')); $('#pfSub').textContent = r.error || 'Could not load this profile.'; $('#pfCards').innerHTML = ''; $('#pfStreakCards').innerHTML = ''; $('#pfStreakCards')._h = ''; $('#pfGraph').innerHTML = '<div class="muted empty">Nothing to show.</div>'; ['#pfChallenge', '#pfGamesBtn', '#pfClone'].forEach((x) => { const b = $(x); if (b) b.classList.add('hidden'); }); return; }
    pfData = r; paintPfFarm(r);
    if (r.recovery !== undefined) {                          // my own profile: recovery code status
      $('#pfAccount').classList.remove('hidden'); $('#pfPhotoBox').classList.remove('hidden'); setHTML($('#pfPhotoPrev'), esc((user.name[0] || '?').toUpperCase()) + avImg(user.name, 64));
      $('#pfRecTxt').textContent = r.recovery
        ? 'You have a recovery code. With your email it lets you set a new password if you forget yours. Lost it? Make a new one; the old one stops working.'
        : "You don't have a recovery code yet. Make one now so you can get back in if you forget your password.";
    }
    const most = Object.entries(r.ratings).sort((a, b) => b[1].n - a[1].n)[0];
    if (most && most[1].n) pfCat = most[0];
    paintProfile();
  });
}
function paintProfile() {
  const r = pfData; if (!r) return;
  paintPfStreak(r);
  $('#pfName').textContent = r.name;
  const total = r.w + r.l + r.d;
  $('#pfSub').textContent = `${total} game${total === 1 ? '' : 's'} · ${r.w}W ${r.l}L ${r.d}D` + (r.joined ? ` · joined ${new Date(r.joined).toLocaleDateString()}` : '') + (r.placing ? ` · placement ${r.placing.n} of ${r.placing.of}` : '') + (r.placeGiven ? ` · ${r.placeGiven} placement game${r.placeGiven === 1 ? '' : 's'} given` : '');
  paintPfWc(r.name);
  $('#pfCards').innerHTML = ['bullet', 'blitz', 'rapid', 'classical'].map((c) => {
    const x = r.ratings[c];
    return `<div class="rcard ${c === pfCat ? 'on' : ''}" data-cat="${c}" tabindex="0" role="button" aria-pressed="${c === pfCat}"><div class="rc-l">${CAT_NAME[c]}</div><div class="rc-r">${ratingTxt(x.r, x.prov)}</div><div class="rc-s">${x.n ? `${x.n} game${x.n === 1 ? '' : 's'} · best ${x.peak}` : 'No rated games'}</div></div>`;
  }).join('');
  $('#pfCatName').textContent = CAT_NAME[pfCat];
  drawGraph(r.ratings[pfCat].hist || []);
}

// World Championship honours on a profile: the title, a former title, Championship points, Beat the Champion
function paintPfWc(name) {
  ensureWcs();
  const el = $('#pfWc'); if (!el) return;
  const W = WCS || {}, n = String(name).toLowerCase(), find = (m) => { const k = Object.keys(m || {}).find((x) => x.toLowerCase() === n); return k ? m[k] : 0; };
  const chips = [];
  if (W.champ && W.champ.toLowerCase() === n) chips.push('<span class="pfchip gold">🏆 World Champion</span>');
  else if ((W.formers || []).some((x) => x.toLowerCase() === n)) chips.push('<span class="pfchip">Former World Champion</span>');
  const b = find(W.beats); if (b) chips.push(`<span class="pfchip gold">Beat the Champion${b > 1 ? ` ×${b}` : ''}</span>`);
  const p = find(W.points); if (p) chips.push(`<span class="pfchip">${p} Championship point${p === 1 ? '' : 's'}</span>`);
  el.innerHTML = chips.join(''); el.classList.toggle('hidden', !chips.length);
}
// ---------- game archive: every finished game, listed from the server's index; filtered and sorted in the browser ----------
const GA = { name: null, rows: null, shown: 25, lists: new Map(), full: new Map(), loading: new Map(),
  f: { q: '', res: '', cat: '', when: '', op: '', sort: 'new' } };
const GA_PAGE = 25, CAT_ORDER = { bullet: 0, blitz: 1, rapid: 2, classical: 3 }, RES_ORDER = { win: 0, draw: 1, loss: 2 };
const opFamily = (op) => (op ? op.split(': ')[0] : '');
const fmtWhen = (t) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
function gaSkeleton() {
  $('#gaCount').textContent = '';
  setHTML($('#pfGames'), [0, 1, 2, 3].map(() => '<div class="grow"><span class="sk" style="width:30px;height:30px"></span><span><span class="sk" style="width:140px"></span><br><span class="sk" style="width:200px;height:.75em;margin-top:6px"></span><br><span class="sk" style="width:110px;height:.7em;margin-top:6px"></span></span><span class="sk" style="width:60px"></span><span></span></div>').join(''));
  $('#gaMore').classList.add('hidden');
}
function gaLoad(name, id) {
  const key = name.toLowerCase();
  if (GA.name && GA.name.toLowerCase() !== key) Object.assign(GA.f, { q: '', res: '', cat: '', when: '', op: '' });   // another player: their own list, unfiltered
  GA.name = name; GA.shown = GA_PAGE;
  GA.rows = GA.lists.get(key) || null;              // show what we had straight away, refresh behind it
  if (GA.rows) paintArchive(); else gaSkeleton();
  api('games', { name }).then((r) => {
    if (id !== pfReq || view !== 'profile') return;
    if (!r.ok) { if (!GA.rows) setHTML($('#pfGames'), `<div class="muted gempty">${esc(r.error || 'Could not load the games.')}</div>`); return; }
    GA.lists.set(key, r.games);
    if (GA.rows && JSON.stringify(GA.rows) === JSON.stringify(r.games)) return;
    GA.rows = r.games; paintArchive();
  });
}
function gaFiltered() {
  const f = GA.f, q = f.q.trim().toLowerCase(), now = Date.now();
  const rows = GA.rows.filter((g) => (!f.res || g.result === f.res) && (!f.cat || g.cat === f.cat) && (!f.when || now - g.at <= f.when * 86400e3)
    && (!f.op || opFamily(g.op) === f.op)
    && (!q || g.opp.toLowerCase().includes(q) || (g.op || '').toLowerCase().includes(q) || (g.eco || '').toLowerCase() === q));
  const by = {
    new: (a, b) => b.at - a.at, old: (a, b) => a.at - b.at,
    opp: (a, b) => a.opp.localeCompare(b.opp, undefined, { sensitivity: 'base' }), res: (a, b) => RES_ORDER[a.result] - RES_ORDER[b.result],
    tc: (a, b) => CAT_ORDER[a.cat] - CAT_ORDER[b.cat] || (a.tc ? a.tc.base + 40 * a.tc.inc : 1e9) - (b.tc ? b.tc.base + 40 * b.tc.inc : 1e9),
    op: (a, b) => (!a.op) - (!b.op) || (a.op || '').localeCompare(b.op || ''), len: (a, b) => b.moves - a.moves,
  }[f.sort] || ((a, b) => b.at - a.at);
  return rows.sort((a, b) => by(a, b) || b.at - a.at);
}
function gaRow(g) {
  const res = g.result, mine = GA.name === user.name;
  const rating = g.delta != null ? `${g.after}${g.prov ? '?' : ''} <span class="${g.delta >= 0 ? 'pos' : 'neg'}">${g.delta >= 0 ? '+' : '−'}${Math.abs(g.delta)}</span>` : '<span class="unr">Unrated</span>';
  const opening = g.op ? `<div class="gop" title="${esc(g.eco + ' ' + g.op)}"><span class="eco">${esc(g.eco)}</span>${esc(g.op)}</div>` : g.id ? '<div class="gop muted">Unclassified opening</div>' : '';
  const acts = g.id ? `<button class="small" data-act="replay">Replay</button><button class="small" data-act="analyze">Analyze</button>` : '<span class="muted" title="Played before the archive saved moves">No replay</span>';
  return `<div class="grow ga ${g.id ? '' : 'old'}" ${g.id ? `data-id="${esc(g.id)}" tabindex="0" role="link" aria-label="Replay ${esc(res)} against ${esc(g.opp)}"` : ''}>
    <span class="gres ${res}" title="${mine ? (res === 'win' ? 'Won' : res === 'loss' ? 'Lost' : 'Draw') : res}">${res === 'win' ? 'W' : res === 'loss' ? 'L' : 'D'}</span>
    <span style="min-width:0"><div class="gopp"><i class="gcol ${g.color}" title="Played ${g.color === 'w' ? 'White' : 'Black'}"></i>vs <span class="plink" tabindex="0" role="link" data-name="${esc(g.opp)}">${esc(g.opp)}</span> <span class="muted">(${g.oppRating})</span></div>
    ${opening}<div class="gmeta">${CAT_NAME[g.cat] || ''} · ${tcLabel(g.tc)} · ${esc(g.reason)} · ${Math.ceil(g.moves / 2)} move${g.moves > 2 ? 's' : ''} · <span title="${timeAgo(g.at)}">${fmtWhen(g.at)}</span></div></span>
    <span class="grat">${rating}</span><span class="gact">${acts}</span></div>`;
}
function paintArchive() {
  const all = GA.rows || [], f = GA.f;
  // the opening menu lists the openings that occur in this player's games
  const fams = [...new Set(all.map((g) => opFamily(g.op)).filter(Boolean))].sort();
  if (f.op && !fams.includes(f.op)) fams.unshift(f.op);
  setHTML($('#gaOp'), '<option value="">All openings</option>' + fams.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join(''));
  for (const [k, sel] of [['res', '#gaRes'], ['cat', '#gaCat'], ['when', '#gaWhen'], ['op', '#gaOp'], ['sort', '#gaSort']]) { $(sel).value = f[k]; $(sel).classList.toggle('on', k !== 'sort' && !!f[k]); }
  if ($('#gaQ').value !== f.q) $('#gaQ').value = f.q;
  const rows = gaFiltered(), filtered = rows.length !== all.length;
  $('#gaCount').textContent = all.length ? `· ${filtered ? `${rows.length} of ` : ''}${all.length} game${all.length === 1 ? '' : 's'}` : '';
  if (!all.length) {
    setHTML($('#pfGames'), `<div class="muted gempty">${GA.name === user.name ? 'No finished games yet. Every game you finish from now on is saved here, ready to replay and analyze.' : 'No finished games yet.'}</div>`);
  } else if (!rows.length) {
    setHTML($('#pfGames'), Pals.empty('look', 'No games match these filters.<br><button class="small" id="gaClear">Clear filters</button>'));
  } else setHTML($('#pfGames'), rows.slice(0, GA.shown).map(gaRow).join(''));
  const left = rows.length - GA.shown;
  $('#gaMore').classList.toggle('hidden', left <= 0);
  if (left > 0) $('#gaMore').textContent = `Show more (${left} more)`;
}
for (const [k, sel] of [['res', '#gaRes'], ['cat', '#gaCat'], ['when', '#gaWhen'], ['op', '#gaOp'], ['sort', '#gaSort']])
  $(sel).addEventListener('change', (e) => { GA.f[k] = e.target.value; GA.shown = GA_PAGE; if (GA.rows) paintArchive(); });
let gaQTimer = null;
$('#gaQ').addEventListener('input', (e) => { clearTimeout(gaQTimer); gaQTimer = setTimeout(() => { GA.f.q = e.target.value; GA.shown = GA_PAGE; if (GA.rows) paintArchive(); }, 120); });
$('#gaMore').onclick = () => { GA.shown += GA_PAGE * 2; paintArchive(); };
$('#pfGamesBtn').onclick = () => $('#pfArchive').scrollIntoView({ behavior: 'smooth', block: 'start' });
// fetch a game the moment a row is pointed at, so opening it is instant
function gaFetch(id) {
  if (GA.full.has(id)) return Promise.resolve({ ok: true, game: GA.full.get(id) });
  if (GA.loading.has(id)) return GA.loading.get(id);
  const p = api('game_get', { id }).then((r) => {
    GA.loading.delete(id);
    if (r.ok) { GA.full.set(id, r.game); if (GA.full.size > 60) GA.full.delete(GA.full.keys().next().value); }
    return r;
  });
  GA.loading.set(id, p);
  return p;
}
$('#pfGames').addEventListener('pointerover', (e) => { const row = e.target.closest('[data-id]'); if (row) gaFetch(row.dataset.id); });
$('#pfGames').addEventListener('focusin', (e) => { const row = e.target.closest('[data-id]'); if (row) gaFetch(row.dataset.id); });
$('#pfGames').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-id]')) enterArchive(e.target.dataset.id, { back: GA.name }); });
const timeAgo = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; };
let graphAt = null;
window.addEventListener('resize', () => { if (view === 'profile' && graphAt && Math.abs($('#pfGraph').clientWidth - graphAt.W) > 4 && $('#pfGraph svg')) drawGraph(graphAt.hist); });
function drawGraph(hist) {
  const box = $('#pfGraph');
  if (hist.length < 2) { box.innerHTML = '<div class="muted empty">Play a couple of rated games in this time control to see a graph.</div>'; return; }
  const W = Math.max(300, box.clientWidth || 640), H = box.clientHeight || 220, P = { l: 44, r: 14, t: 14, b: 24 };   // drawn at its real size, so nothing is stretched
  graphAt = { hist, W };
  const gday = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  const ys = hist.map((h) => h[1]), lo = Math.min(...ys), hi = Math.max(...ys), pad = Math.max(20, (hi - lo) * 0.15);
  const y0 = Math.floor((lo - pad) / 10) * 10, y1 = Math.ceil((hi + pad) / 10) * 10;
  const X = (i) => P.l + (i / (hist.length - 1)) * (W - P.l - P.r), Y = (v) => P.t + (1 - (v - y0) / (y1 - y0)) * (H - P.t - P.b);
  const pts = hist.map((h, i) => `${X(i).toFixed(1)},${Y(h[1]).toFixed(1)}`).join(' ');
  const ticks = [y0, Math.round((y0 + y1) / 2), y1];
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}">
    <text x="${P.l}" y="${H - 6}" fill="#a09f9d" font-size="11">${gday(hist[0][0])}</text><text x="${W - P.r}" y="${H - 6}" fill="#a09f9d" font-size="11" text-anchor="end">${gday(hist[hist.length - 1][0])}</text>
    ${ticks.map((t) => `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="#ffffff14"/><text x="${P.l - 8}" y="${Y(t) + 4}" fill="#a09f9d" font-size="11" text-anchor="end">${t}</text>`).join('')}
    <polygon points="${X(0)},${H - P.b} ${pts} ${X(hist.length - 1)},${H - P.b}" fill="#81b64c22"/>
    <polyline points="${pts}" fill="none" stroke="#81b64c" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
    <circle id="gdot" r="4.5" fill="#81b64c" cx="${X(hist.length - 1)}" cy="${Y(ys[ys.length - 1])}"/>
  </svg><div class="gtip hidden" id="gtip"></div>`;
  const svg = box.querySelector('svg'), dot = box.querySelector('#gdot'), tip = box.querySelector('#gtip');
  svg.addEventListener('mousemove', (e) => {
    const rc = svg.getBoundingClientRect(), fx = ((e.clientX - rc.left) / rc.width) * W;
    const i = Math.max(0, Math.min(hist.length - 1, Math.round(((fx - P.l) / (W - P.l - P.r)) * (hist.length - 1))));
    dot.setAttribute('cx', X(i)); dot.setAttribute('cy', Y(hist[i][1]));
    tip.classList.remove('hidden');
    tip.style.left = (X(i) / W) * rc.width + 'px'; tip.style.top = (Y(hist[i][1]) / H) * rc.height + 'px';
    tip.textContent = `${hist[i][1]} · ${new Date(hist[i][0]).toLocaleDateString()}`;
  });
  svg.addEventListener('mouseleave', () => tip.classList.add('hidden'));
}
$('#pfCards').addEventListener('click', (e) => { const c = e.target.closest('[data-cat]'); if (c && pfData) { pfCat = c.dataset.cat; paintProfile(); } });
$('#pfGames').addEventListener('click', (e) => {
  if (e.target.closest('#gaClear')) { Object.assign(GA.f, { q: '', res: '', cat: '', when: '', op: '' }); GA.shown = GA_PAGE; return paintArchive(); }
  const n = e.target.closest('.plink'); if (n) return enterProfile(n.dataset.name);
  const row = e.target.closest('[data-id]'); if (!row) return;
  const act = e.target.closest('[data-act]');
  enterArchive(row.dataset.id, { analyze: !!act && act.dataset.act === 'analyze', back: GA.name });
});
// report a player for farming lower rated players: FARM_VOTES different reporters send them through placement again
function paintPfFarm(r) {
  const b = $('#pfFarm'), f = r && r.farmRep;
  b.classList.toggle('hidden', !f || !!(r.placing && r.placing.again));
  if (!f) return;
  b.disabled = f.mine; b.textContent = f.mine ? `Reported (${f.n} of ${f.need})` : 'Report farming';
}
$('#pfFarm').onclick = async () => {
  const name = pfData ? pfData.name : $('#pfName').textContent;
  if (!confirm(`Report ${name} for farming (beating much lower rated players over and over to pump their rating)?\n\nIf 3 different players report them within 30 days, they play their 3 placement games again and their rating is set again from those games.`)) return;
  const r = await api('farm_report', { name });
  if (!r.ok) { alert(r.error || 'Could not report.'); return; }
  paintPfFarm({ farmRep: { mine: true, n: r.votes, need: r.need }, placing: r.replaced ? { again: true } : null });
  showToast('⚖', r.replaced ? `${esc(name)} plays their placement games again` : `Reported · ${r.votes} of ${r.need}`, r.replaced ? 'Enough players reported them.' : 'Nobody is told who reported.');
  clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 6000);
};
$('#pfChallenge').onclick = () => { const name = pfData ? pfData.name : $('#pfName').textContent; enterLobby(); challenge(name); };
$('#navProfile').onclick = () => enterProfile(user.name);
$('#pfRecNew').onclick = async () => {
  if (pfData && pfData.recovery && !confirm('Make a new recovery code? Your old one will stop working.')) return;
  const r = await api('recovery_new');
  if (!r.ok) return ($('#pfRecTxt').textContent = r.error || 'Could not make a new code.');
  if (pfData) pfData.recovery = true;
  $('#pfRecTxt').textContent = "Your new recovery code. It's shown only now, so write it down or keep it in a password manager.";
  $('#pfRecCode').textContent = r.recovery; $('#pfRecCode').classList.remove('hidden');
};
$('#meName').onclick = () => enterProfile(user.name);
$('#meName').tabIndex = 0; $('#meName').setAttribute('role', 'link');
// names and rating cards are not real buttons: Enter (or Space on a card) does what a click does
document.addEventListener('keydown', (e) => {
  const el = e.target; if (!el.matches || !(e.key === 'Enter' || (e.key === ' ' && el.matches('[role=button]')))) return;
  if (!el.matches('.plink, #meName, #pfCards [data-cat], .ccard, .lrow')) return;
  e.preventDefault(); e.stopPropagation(); const again0 = el.dataset.cat ? `#pfCards [data-cat="${el.dataset.cat}"]` : el.dataset.course ? `[data-course="${el.dataset.course}"]` : ''; el.click();
  if (again0) { const again = document.querySelector(again0); if (again) again.focus(); }
}, true);
document.querySelectorAll('#tcgrid button').forEach((b) => b.onclick = () => {
  $('#tc').value = b.dataset.v; paintMyRating(); playKeep({ tc: b.dataset.v });
  document.querySelectorAll('#tcgrid button').forEach((x) => x.classList.toggle('on', x === b));
});
$('#navPlay').onclick = () => (view === 'lobby' ? window.scrollTo({ top: 0, behavior: 'smooth' }) : enterLobby());
// ---------- tournaments (tournament.js holds the rules; the server stores them and plays fixtures in rooms) ----------
let tourPainted = '', tourDues = {};
let tourTimer = null, tourId = null, tourAdmin = false, tourBusy = false;
const PHASE = { signup: 'Sign-ups open', groups: 'Group stage', ko: 'Knockout', done: 'Finished' };
function stopTour() { clearInterval(tourTimer); tourTimer = null; }
function enterTours(id) {
  stopLobby(); stopGame(); stopAdmin(); stopTour();
  view = 'tours'; gameCode = null; if (tourId !== (id || null)) tourEdit = false;
  if (tourId !== (id || null)) window.scrollTo(0, 0);
  tourId = id || null; $('#tvChat').classList.remove('hidden');
  setUrl(id ? '/?tour=' + id : '/?tours');
  show('tours');
  $('#tourHome').classList.toggle('hidden', !!id); $('#tourView').classList.toggle('hidden', !id);
  tourPainted = '';
  if (id) { setHTML($('#tvHead'), '<span class="sk" style="width:240px;height:1.4em"></span>'); setHTML($('#tvMine'), ''); setHTML($('#tvBody'), ''); }
  else paintTourForm();
  loadTours();
  let busy = false;                                                   // a slow answer: don't stack another request on it
  tourTimer = setInterval(() => { if (!document.hidden && !busy) { busy = true; loadTours().finally(() => { busy = false; }); } }, id ? 5000 : 30000);   // an open tournament: sign-ups and chat show within seconds
  if (!id || (PAGE_NAME.tours && tourPainted !== id)) { PAGE_NAME.tours = ''; document.title = viewTitle(); }
  tcSig = ''; setHTML($('#tcLog'), ''); setText($('#tcErr'), '');
}
async function loadTours() {
  if (view !== 'tours') return stopTour();
  const id = tourId;
  const r = id ? await api('tour_get', { id }) : await api('tour_list');
  if (view !== 'tours' || tourId !== id) return;
  if (!r.ok) {
    if (id && r.status === 404) { stopTour(); setHTML($('#tvHead'), Pals.empty('look', 'This tournament no longer exists.')); setHTML($('#tvBody'), ''); $('#tvChat').classList.add('hidden'); }
    else if (tourPainted !== (id || 'list')) setHTML($(id ? '#tvHead' : '#tourList'), `<div class="muted">${esc(r.error || (id ? 'Could not load this tournament.' : 'Could not load the tournaments.'))} <button class="small" data-tretry>Try again</button></div>`);
    return;
  }
  tourAdmin = !!r.admin; tourPainted = id || 'list';
  if (id) { tourDues = r.dues || {}; if (PAGE_NAME.tours !== r.tour.name) { PAGE_NAME.tours = r.tour.name; if (!curInbox.length) document.title = viewTitle(); } }
  if (id) { paintTour(r.tour); paintTourChat(r.chat || []); } else { $('#tourNew').classList.remove('hidden'); $('#tourAdminNote').classList.add('hidden'); paintTourList(r.tours); }
}
const tourVoting = (x) => (x.cfg ? !!(x.poll && x.poll.chosen == null) : !!x.poll);
const tourKindLine = (x) => `${Tour.KINDS[x.kind || x.cfg.kind]} · ${tourVoting(x) ? 'time control by vote' : tcLabel(x.tc)}`;
// "in 2h 05m": a countdown that the 1-second ticker keeps fresh
const untilText = (at) => { const s = Math.max(0, Math.round((at - Date.now()) / 1000)); if (!s) return 'any moment now'; const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return 'in ' + (d ? `${d}d ${h}h` : h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(s % 60).padStart(2, '0')}`); };
// the time itself is never part of the HTML: with it, every refresh would look new and redraw the page (closing an open menu)
const countdownHTML = (at) => `<span class="tcount" data-at="${+at}"></span>`;
function tickCountdowns() {
  document.querySelectorAll('.tcount').forEach((el) => { const t = untilText(+el.dataset.at); if (!el.firstChild) el.textContent = t; else if (el.firstChild.data !== t) el.firstChild.data = t; });
}
setInterval(() => { if (!document.hidden) tickCountdowns(); }, 1000);
// tournament chat
let tcSig = '';
function paintTourChat(msgs) {
  const sig = msgs.map((m) => m.id).join();
  if (sig === tcSig) return;
  tcSig = sig;
  const log = $('#tcLog'), atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  const when = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  log.innerHTML = msgs.length ? msgs.map((m) => m.sys ? `<div class="tcm sys">${esc(m.t)}</div>`
    : `<div class="tcm">${avImg(m.n, 20)}<b class="${m.a ? 'a' : m.p ? 'p' : ''}">${esc(m.n)}</b>${chatBody(m.t)}<time>${when(m.ts)}</time>${m.n === user.name ? `<button class="delx" data-tcdel="${esc(m.id)}" title="Delete your message" aria-label="Delete your message">×</button>` : ''}</div>`).join('') : '<div class="muted">No messages yet.</div>';
  if (atEnd || !log.dataset.seen) log.scrollTop = log.scrollHeight;
  log.dataset.seen = '1';
}
$('#tcForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('#tcIn').value.trim(); if (!text || !tourId) return;
  $('#tcIn').value = '';
  const r = await api('tour_chat_send', { id: tourId, text });
  if (!r.ok) { $('#tcIn').value = text; return setText($('#tcErr'), r.error || 'Could not send.'); }
  setText($('#tcErr'), ''); loadTours();
});
// the champion gets confetti, once per tournament per visit
const celebrated = new Set();
function celebrate(id) {
  if (celebrated.has(id)) return;
  celebrated.add(id);
  const colors = ['#f7c631', '#81b64c', '#5c8bb0', '#fa412d', '#ffffff', '#a57fd8'];
  for (let i = 0; i < 90; i++) {
    const c = document.createElement('i');
    c.className = 'confetti';
    c.style.cssText = `left:${Math.random() * 100}vw;background:${colors[i % colors.length]};animation-duration:${2.2 + Math.random() * 2}s;animation-delay:${Math.random() * .6}s;--dx:${(Math.random() - .5) * 200}px;--r:${Math.random() * 900}deg`;
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 5000);
  }
}
// someone made this server for them and they are its first player: a crown drops in, once per browser
function crownShow(name) {
  const key = 'chess:crown:' + user.srv + ':' + user.name;
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, 1); } catch { return; }
  const d = document.createElement('dialog');
  d.id = 'crownBox'; d.setAttribute('aria-labelledby', 'crownT');
  d.innerHTML = `<div class="crrays" aria-hidden="true"></div><div class="crking" aria-hidden="true"><svg class="crown" viewBox="0 0 100 62"><path d="M8 54 3 14l25 19L50 3l22 30 25-19-5 40z"/><circle cx="3" cy="12" r="4"/><circle cx="50" cy="5" r="5"/><circle cx="97" cy="12" r="4"/></svg><img src="/piece/cburnett/wK.svg" alt=""></div>
    <h2 id="crownT">${esc(name)} is yours</h2><p>You run this server, ${esc(user.name)}. Send your friends the link and see who ends up on top.</p>
    <div class="row"><button class="primary" id="crGo">Get my invite link</button><button id="crLater">Look around first</button></div>`;
  document.body.appendChild(d); d.onclose = () => d.remove();
  d.querySelector('#crLater').onclick = () => d.close();
  d.querySelector('#crGo').onclick = () => { d.close(); enterOwner(); };
  d.showModal(); setTimeout(() => celebrate(key), 700);               // as the crown lands
}
function paintTourList(list) {
  if (!list.length) return setHTML($('#tourList'), Pals.empty('look', 'No tournaments yet. Create the first one!'));
  const order = { signup: 0, groups: 1, ko: 1, done: 2 };
  setHTML($('#tourList'), [...list].sort((a, b) => order[a.phase] - order[b.phase] || b.created - a.created).map((x) => {
    const mine = (x.players || []).includes(user.name);
    const sub = (x.phase === 'done' && x.champion ? `🏆 ${esc(x.champion)}` : `${x.n}${x.phase === 'signup' ? ' / ' + x.max : ''} players`) + (x.phase === 'signup' && x.startAt ? ` · starts ${countdownHTML(x.startAt)}` : '');
    return `<div class="tl"><span class="tbadge ${x.phase}">${PHASE[x.phase]}</span><span class="tn"><b>${esc(x.name)}</b><span class="muted">${tourKindLine(x)} · ${sub} · by ${esc(x.by)}${mine ? ' · <b style="display:inline;color:var(--green)">you\'re in</b>' : ''}</span></span>
      <button class="small ${x.phase === 'signup' && !mine ? 'primary' : ''}" data-topen="${esc(x.id)}">${x.phase === 'signup' && !mine ? 'View &amp; join' : 'Open'}</button></div>`;
  }).join('')); tickCountdowns();
}
$('#tourList').addEventListener('click', (e) => { const b = e.target.closest('[data-topen]'); if (b) enterTours(b.dataset.topen); });
$('#tvBack').onclick = () => enterTours();
// ----- profile picture: shrunk in the browser to a small centred square, then saved -----
async function squarePhoto(file) {
  const bmp = await createImageBitmap(file), side = Math.min(bmp.width, bmp.height), c = document.createElement('canvas');
  c.width = c.height = 160; c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 160, 160);
  for (const q of [0.82, 0.65, 0.5]) { const d = c.toDataURL('image/webp', q); if (d.startsWith('data:image/webp') && d.length < 60000) return d; const j = c.toDataURL('image/jpeg', q); if (j.length < 60000) return j; }
  return null;
}
// an animated picture (a GIF, or an animated WebP) is uploaded as it is, so it keeps moving; anything else is shrunk first
const readDataUrl = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
async function isAnimatedWebp(f) { const b = new Uint8Array(await f.slice(0, 64).arrayBuffer()); return new TextDecoder('latin1').decode(b).includes('ANIM'); }
$('#pfPhotoIn').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const msg = $('#pfPhotoMsg'); msg.textContent = 'Saving…';
  try {
    const anim = f.type === 'image/gif' || (f.type === 'image/webp' && (await isAnimatedWebp(f)));
    if (anim && f.size > 400 * 1024) { msg.textContent = `That animation is ${Math.round(f.size / 1024)} KB. Keep it under 400 KB (a shorter or smaller one).`; return; }
    const img = anim ? await readDataUrl(f) : await squarePhoto(f); if (!img) { msg.textContent = 'That picture is too detailed. Try another one.'; return; }
    const r = await api('avatar_set', { img }); if (!r.ok) { msg.textContent = r.error || 'Could not save it.'; return; }
    user.avAt = r.at; msg.textContent = anim ? 'Saved. Your animated picture is on.' : 'Saved.'; setHTML($('#pfPhotoPrev'), esc((user.name[0] || '?').toUpperCase()) + avImg(user.name, 64)); $('#pfAvatar').innerHTML = esc((user.name[0] || '?').toUpperCase()) + avImg(user.name, 64); $('#meAv').src = avSrc(user.name);
  } catch { msg.textContent = 'That file could not be read as a picture.'; }
});
$('#pfPhotoDel').onclick = async () => { if (!user.avAt && !$('#pfPhotoPrev img:not([hidden])')) { $('#pfPhotoMsg').textContent = 'There is no picture to remove.'; return; } const r = await api('avatar_clear'); if (r.ok) { user.avAt = 0; $('#pfPhotoMsg').textContent = 'Removed.'; setHTML($('#pfPhotoPrev'), esc((user.name[0] || '?').toUpperCase()) + avImg(user.name, 64)); $('#pfAvatar').innerHTML = esc((user.name[0] || '?').toUpperCase()) + avImg(user.name, 64); $('#meAv').src = avSrc(user.name) + '&r=' + Date.now(); } };

// ----- GIFs in chat: search (when the server has a Giphy key) or paste a link; the message is just the GIF's address -----
function gifFromLink(t) {
  t = String(t || '').trim();
  const m = /giphy\.com\/(?:gifs|stickers|media)\/(?:[\w-]*-)?([A-Za-z0-9]{8,})(?:\/|$|\?)/.exec(t);
  if (m && !GIF_RE.test(t)) return `https://media.giphy.com/media/${m[1]}/giphy.gif`;
  return GIF_RE.test(t) ? t : '';
}
function openGifPicker(onPick) {
  openSheet('Send a GIF', `<div class="row"><input id="gifQ" placeholder="Search GIFs" autocomplete="off" aria-label="Search GIFs"><button class="primary" id="gifGo">Search</button></div><div id="gifRes" class="muted" style="margin-top:6px">Loading…</div>
    <div class="label" style="margin-top:10px">Or paste a link from giphy.com or tenor.com</div><div class="row"><input id="gifLink" placeholder="https://giphy.com/gifs/…" autocomplete="off" aria-label="GIF link"><button id="gifUse">Send</button></div><div id="gifErr" class="muted" style="color:var(--bad,#c0392b)"></div>`, (o) => {
    const pick = (u) => { closeSheet(); onPick(u); };
    const search = async () => {
      const r = await api('gif_search', { q: $('#gifQ').value });
      if (!o.isConnected) return;                                       // closed while it searched
      if (!r.ok) return setHTML($('#gifRes'), esc(r.error || 'Search is not available.'));
      if (r.nokey) { $('#gifQ').disabled = true; $('#gifGo').disabled = true; return setHTML($('#gifRes'), 'GIF search is not set up on this server. Paste a link below instead.'); }
      setHTML($('#gifRes'), r.gifs.length ? `<div class="gifgrid">${r.gifs.map((g, i) => `<button data-i="${i}" aria-label="GIF ${i + 1}"><img src="${esc(g.prev)}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>`).join('')}</div>` : 'No GIFs found.');
      $('#gifRes').onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) pick(r.gifs[+b.dataset.i].url); };
    };
    $('#gifGo').onclick = search; $('#gifQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
    $('#gifUse').onclick = () => { const u = gifFromLink($('#gifLink').value); if (!u) return setText($('#gifErr'), 'That is not a GIF link from Giphy, Tenor or Imgur.'); pick(u); };
    search();
  });
}
// a GIF button next to a chat box: the picked GIF is sent as a normal message through that chat's own form
function addGifButton(formSel, inputSel) {
  const f = $(formSel); if (!f || f.querySelector('.gifbtn')) return;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'small gifbtn'; b.textContent = 'GIF'; b.title = 'Send a GIF'; b.setAttribute('aria-label', 'Send a GIF');
  b.onclick = () => openGifPicker((u) => { const i = $(inputSel); const keep = i.value; i.value = u; f.requestSubmit(); setTimeout(() => { if (!i.value) i.value = keep; }, 50); });
  f.insertBefore(b, f.querySelector('button[type=submit], button.primary'));
}
addGifButton('#chatForm', '#chatIn'); addGifButton('#gcForm', '#gcIn'); addGifButton('#tcForm', '#tcIn');


// ----- win streaks (career statistics, counted from each player's first game; server: lib/streaks.js). Same patterns as the leaderboard and the profile rating cards. -----
const STRK_TABS = [['cur', 'Streak'], ['best', 'Best streak'], ['rate', 'Win rate'], ['wins', 'Wins'], ['games', 'Games']];
const STRK_SORT = { cur: (a, b) => b.cur - a.cur || (a.lastTs || 0) - (b.lastTs || 0) || b.w - a.w,   // a tie goes to whoever got there first, as for the crown
   best: (a, b) => b.best - a.best || b.cur - a.cur || b.w - a.w, rate: (a, b) => b.rate - a.rate || b.n - a.n, wins: (a, b) => b.w - a.w || b.rate - a.rate, games: (a, b) => b.n - a.n || b.w - a.w };
let strkRows = [], strkTab = 'cur', strkMin = 10, strkAt = 0;
const pctOf = (x) => Math.round(100 * x) + '%';
const sentence = (t) => String(t).toLowerCase().replace(/(^|[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase());
const quipFor = (n) => (n >= 20 ? 'This is a hostile takeover.' : n >= 10 ? 'This is getting ridiculous.' : n >= 5 ? 'Someone stop them.' : n >= 3 ? 'The heat is rising.' : 'It starts somewhere.');
// one line of commentary under the table, from the real numbers
function strkLine(rows) {
  const me = rows.findIndex((r) => r.name === user.name), top = rows[0], mine = strkRows.find((r) => r.name === user.name);
  if (strkTab === 'cur') {
    if (!top) return 'Nobody is on a winning streak. The throne is empty.';
    let t = `<b>${esc(top.name)}</b> has won ${top.cur} in a row. ${quipFor(top.cur)}`;
    if (me === 0) t += ' You are <b>#1</b>. Everyone is chasing you.';
    else if (me > 0) t += ` You are <b>#${me + 1}</b>: win ${rows[me - 1].cur - mine.cur + 1} more in a row to pass <b>${esc(rows[me - 1].name)}</b>.`;
    else if (mine) t += ` Your streak is ${mine.cur}. Go and get them.`;
    return t;
  }
  if (!top) return strkTab === 'rate' ? `Win rate needs at least ${strkMin} completed games, so one lucky game cannot top it.` : 'No games yet.';
  if (strkTab === 'best') return `The record is <b>${top.best} in a row</b>, held by <b>${esc(top.name)}</b>.${mine && mine.best < top.best && me !== 0 ? ` Your best is ${mine.best}. ${top.best - mine.best + 1} more and it is yours.` : ''}`;
  if (strkTab === 'rate') return `<b>${esc(top.name)}</b> wins ${pctOf(top.rate)} of their games. At least ${strkMin} completed games to be listed, so one lucky game cannot top it.`;
  if (strkTab === 'wins') return `<b>${esc(top.name)}</b> has ${top.w} career wins.${mine && me > 0 ? ` You have ${mine.w}: ${rows[0].w - mine.w + 1} to take the top spot.` : ''}`;
  return `<b>${esc(top.name)}</b> has played ${top.n} games. Does anyone here sleep?`;
}
function paintStreaks() {
  const body = $('#strkBody'); if (!body) return;
  const rows = strkRows.filter((r) => r.n > 0 && (strkTab !== 'rate' || r.n >= strkMin) && (strkTab !== 'cur' || r.cur > 0)).sort((a, b) => (!!a.banned - !!b.banned) || STRK_SORT[strkTab](a, b) || (a.name < b.name ? -1 : 1)).slice(0, 15);   // banned players last
  setHTML($('#strkTabs'), STRK_TABS.map(([k, l]) => `<button data-sk="${k}" class="${k === strkTab ? 'on' : ''}">${l}</button>`).join(''));
  const col = (k) => (k === strkTab ? ' class="r sel"' : ' class="r muted"');
  setHTML($('#strkLb'), rows.length ? rows.map((r, i) => `<tr class="${r.name === user.name ? 'you' : ''}"><td>${i + 1}</td><td><span class="who">${avImg(r.name, 28)}<span class="plink" tabindex="0" role="link" data-name="${esc(r.name)}">${esc(r.name)}</span>${r.banned ? ' <span class="badge red">Banned</span>' : ''}${r.cur >= 3 ? ` <span class="badge gold" title="${r.cur} wins in a row">${esc(r.tier)}</span>` : ''}</span></td><td${col('cur')}>${r.cur}</td><td${col('best')}>${r.best}</td><td${col('rate')}>${pctOf(r.rate)}</td><td${col('wins')}>${r.w}</td><td${col('games')}>${r.n}</td></tr>`).join('')
    : `<tr><td colspan="7" class="muted" style="padding:16px 10px">${strkTab === 'cur' ? 'Nobody is on a winning streak right now.' : strkTab === 'rate' ? `Needs at least ${strkMin} completed games.` : 'No games yet.'}</td></tr>`);
  setHTML($('#strkNote'), `<div class="muted strknote">${strkLine(rows)}</div>`);
}
async function loadStreaks(force) {
  if (offFeat('streaks')) return applyOff();
  if (!$('#strkcard') || (!force && Date.now() - strkAt < 120000)) return paintStreaks();
  strkAt = Date.now();
  const r = await api('streak_board'); if (r.ok) { strkRows = r.rows; strkMin = r.min || 10; paintStreaks(); }
}
$('#strkcard').addEventListener('click', (e) => { const b = e.target.closest('[data-sk]'); if (b) { strkTab = b.dataset.sk; paintStreaks(); } });
// ===================== SHARED BROWSER ANALYSIS (LIVE TUNE-IN + REELS) =====================
// Stockfish runs here, in Web Workers (sfengine.js), never on the server. One job at a time, bounded per position, only
// while the tab is visible and you aren't playing. In order: a public live game to observe (LIVE TUNE-IN), the existing
// REELS check or an old game (backfill). Move stats have their own loop (MOVE STATS, below).
const HELP_IDLE = 60e3;
const HELP = { busy: false, cancel: 0, last: null, idleUntil: 0, hist: null, on: (() => { try { return localStorage.getItem('chess:help') !== '0'; } catch { return true; } })() };
const helpPlaying = () => view === 'game' && snap && !snap.status.over && (snap.you === 'w' || snap.you === 'b');
function sfEval(job, token) {                                                // [{ i, s }]: s from the side to move's point of view
  const hist = job.hist, states = [Chess.initial()];
  for (let k = 0; k < hist.length; k++) { const st = states[k], h = hist[k]; const m = Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || null) === (h.promo || null)); if (!m) throw new Error('illegal game'); states.push(Chess.apply(st, m)); }
  const one = (i) => new Promise((resolve, reject) => {
    const w = new StockfishWorker(), id = 'h' + Math.random().toString(36).slice(2), to = setTimeout(() => { w.terminate(); reject(new Error('timeout')); }, 15000);
    let got = null;
    w.onmessage = (e) => { const d = e.data; if (d.id !== id) return; if (d.done) { clearTimeout(to); w.terminate(); got ? resolve(got) : reject(new Error('no result')); } else got = { i: d.i, s: d.bestScore }; };
    w.onerror = (e) => { clearTimeout(to); w.terminate(); reject(new Error(e.message || 'engine error')); };
    w.postMessage({ type: 'analyze', id, states, hist, order: [i], ms: job.ms || 300 });
  });
  return (async () => {
    const out = [];
    for (const i of job.need) {
      if (token !== HELP.cancel) throw new Error('cancelled');                // superseded: the page changed or you started a game
      out.push(await one(i));
      await new Promise((r) => setTimeout(r, document.hidden ? 1500 : 60));   // breathe: never hog the processor
    }
    return out;
  })();
}
async function helpTick() {
  if (HELP.busy || !HELP.on || !user || !window.StockfishWorker || !(window.Stockfish && Stockfish.available) || document.hidden || helpPlaying() || statsBusy()) return;
  if (Date.now() < HELP.idleUntil) return;                                   // nothing to do last time: ask again later
  HELP.busy = true; const token = HELP.cancel;
  try {
    const kept = HELP.hist, lk = kept && kept.hist[kept.hist.length - 1];   // the moves I hold of the last game I analysed: only newer ones come
    let r = await api('live_obs', lk ? { have: { g: kept.g, n: kept.hist.length, lm: `${lk.from},${lk.to},${lk.promo || ''}` } } : {});
    if (r.ok && r.task && r.task.need.length) {
      const t = r.task;
      if (t.from) { if (!kept || kept.g !== t.g || kept.hist.length < t.from) { HELP.hist = null; return; } t.hist = kept.hist.slice(0, t.from).concat(t.hist); }   // can't rebuild: ask again in full next time
      if (t.g) HELP.hist = { g: t.g, hist: t.hist };
      HELP.last = 'live'; HELP.idleUntil = 0; const res = await sfEval(t, token); await api('live_eval', { code: t.code, role: t.role, res }); return;
    }
    const watching = r.ok && r.task;                                          // a live game whose latest moves are already done: check back soon
    r = await api('reel_job');
    if (r.ok && r.job && r.job.need.length) { HELP.last = 'reel'; HELP.idleUntil = 0; const res = await sfEval(r.job, token); await api('reel_submit', { kind: r.job.kind, id: r.job.id, res }); }
    else if (r.ok) HELP.idleUntil = Date.now() + (watching ? 0 : HELP_IDLE);   // no live game and no reel work: every minute instead of every 12 s
  } catch (e) { if (e.message !== 'cancelled') console.warn('analysis helper:', e && e.message); }
  finally { HELP.busy = false; }
}
setInterval(helpTick, 12000);
document.addEventListener('visibilitychange', () => { if (document.hidden) HELP.cancel++; });   // background tab: stop at the next position

// a board from a position: an array of 64 ('wK', null, ...) or the server's 128-character string; hl = squares to mark
function boardOf(src) { if (Array.isArray(src)) return src; const out = []; for (let i = 0; i < 64; i++) { const p = String(src || '').slice(2 * i, 2 * i + 2); out.push(p && p !== '--' ? p : null); } return out; }
function miniBoardHTML(src, { flip = false, hl = [] } = {}) {
  const b = boardOf(src); let h = '';
  for (let k = 0; k < 64; k++) { const sq = flip ? 63 - k : k; h += `<div class="sq ${((sq >> 3) + (sq & 7)) % 2 ? 'd' : 'l'}${hl.includes(sq) ? ' last' : ''}">${b[sq] ? pieceHTML(b[sq]) : ''}</div>`; }
  return h;
}
const evPct = (cp) => (cp == null ? 50 : Math.round(100 * Excite.wp(cp)));
const evLabel = (cp) => { if (cp == null) return ''; if (!Excite.isMate(cp)) return (Math.abs(cp) / 100).toFixed(1); const m = Math.ceil((Excite.MATE - Math.abs(cp)) / 2); return m ? 'M' + m : '#'; };
function evBarHTML(cp, flip) {
  const p = evPct(cp), w = cp == null || cp >= 0;
  return `<div class="rlbar${flip ? ' flip' : ''}" title="Stockfish"><i style="height:${p}%"></i><span class="${w ? 'w' : 'b'}">${esc(evLabel(cp))}</span></div>`;
}

// ===================== LIVE TUNE-IN =====================
let TN = { rows: [], motm: null, order: [], timer: null };
function enterTune() {
  stopLobby(); stopGame(); stopAdmin(); stopTour(); stopRivals();
  view = 'tune'; gameCode = null; setUrl('/?live');
  show('tune'); paintTunePrefs(); loadTune();
  clearInterval(TN.timer); TN.timer = setInterval(() => { if (view !== 'tune') { clearInterval(TN.timer); TN.timer = null; return; } if (!document.hidden) loadTune(); }, 5000);
}
async function loadTune() { const r = await api('live_feed'); if (!r.ok) return; TN.rows = r.rows; TN.motm = r.motm; paintTune(); }
// stable order: a game only moves up past another when it is clearly more exciting (8+ points), so the list doesn't jump
function tuneOrder(rows) {
  const sc = (r) => (r.score == null ? -1 : r.score), prev = TN.order.filter((c) => rows.some((r) => r.code === c));
  const fresh = rows.filter((r) => !prev.includes(r.code)).map((r) => r.code), list = [...prev, ...fresh].map((c) => rows.find((r) => r.code === c));
  for (let i = 1; i < list.length; i++) for (let j = i; j > 0 && sc(list[j]) > sc(list[j - 1]) + 8; j--) [list[j - 1], list[j]] = [list[j], list[j - 1]];
  TN.order = list.map((r) => r.code);
  return list;
}
const tnPlayers = (r) => `<span class="plink" tabindex="0" role="link" data-name="${esc(r.w.name)}">${esc(r.w.name)}</span> <span class="muted">${r.w.elo || ''}</span> <span class="muted">vs</span> <span class="plink" tabindex="0" role="link" data-name="${esc(r.b.name)}">${esc(r.b.name)}</span> <span class="muted">${r.b.elo || ''}</span>`;
function paintTune() {
  const m = TN.motm && TN.motm.row;
  setHTML($('#tnMotm'), m ? `<div class="panel tnmotm"><div class="tnmb">${evBarHTML(m.ev)}<div class="tnboard">${miniBoardHTML(m.board || '')}</div></div>
    <div class="tnmi"><div class="tnk">Match of the moment</div><div class="tnhd">${esc(TN.motm.why || m.why || 'The most exciting game on the site right now.')}</div><div class="tnp">${tnPlayers(m)}</div>
    <div class="muted tnmeta">Excitement <b>${m.score}</b> · move ${Math.ceil(m.moves / 2)}${m.viewers ? ` · ${m.viewers} watching` : ''}</div><button class="primary" data-tnw="${esc(m.code)}">Watch live</button></div></div>` : '');
  const rows = tuneOrder(TN.rows.filter((r) => !m || r.code !== m.code)), hot = rows.filter((r) => r.hot), rest = rows.filter((r) => !r.hot);
  const row = (r) => `<div class="tnrow"><div class="tnmini">${miniBoardHTML(r.board || '')}</div><div class="tnri"><div class="tnp">${tnPlayers(r)}</div>
    <div class="tnwhy">${r.stale ? '<span class="muted">Not analysed yet</span>' : esc(r.why || 'Quiet for now.')}</div>
    <div class="muted tnmeta">${r.score != null ? `Excitement <b>${r.score}</b> · ` : ''}move ${Math.ceil((r.moves || 0) / 2)}${r.viewers ? ` · ${r.viewers} watching` : ''}${r.mx ? ` · ${esc(r.mx.t)} game ${r.mx.g}` : ''}</div></div>
    <button class="${r.hot ? 'primary' : ''} small" data-tnw="${esc(r.code)}">Watch live</button></div>`;
  setHTML($('#tnList'), rows.length ? `${hot.map(row).join('')}${rest.length ? `${hot.length ? '<h3>Also live</h3>' : ''}${rest.map(row).join('')}` : ''}` : Pals.empty('asleep', 'No public games are being played right now.'));
  setText($('#tnSub'), `${TN.rows.length} live game${TN.rows.length === 1 ? '' : 's'}`);
}
async function watchLive(code) { const r = await api('join', { code }); if (r.ok) enterGame(r.code || code, r.snap); else showToast('⚠', `<span class="ct-t">${esc(r.error || 'That game is over.')}</span>`, ''); }
$('#tune').addEventListener('click', (e) => {
  const w = e.target.closest('[data-tnw]'); if (w) return watchLive(w.dataset.tnw);
  const n = e.target.closest('.plink'); if (n) return enterProfile(n.dataset.name);
});
// notification preferences: the categories you want to hear about (this device), on top of the browser's own permission
const TUNE_CATS = [['tactics', 'Tactical battles'], ['comeback', 'Comebacks'], ['scramble', 'Time scrambles'], ['brilliant', 'Brilliant moves'], ['high', 'High-rated games'], ['streak', 'Players on big streaks'], ['motm', 'Match of the moment'], ['start', 'Any live game starting, even quiet ones']];
let TP = (() => {
  const def = { tactics: 1, comeback: 1, scramble: 1, brilliant: 1, streak: 1, motm: 1, start: 1 };
  try { const sv = JSON.parse(localStorage.getItem('chess:tune')) || {}; return { on: true, ...sv, cats: { ...def, ...(sv.cats || {}) } }; } catch { return { on: true, cats: def }; }
})();
const saveTP = () => { try { localStorage.setItem('chess:tune', JSON.stringify(TP)); } catch {} };
function paintTunePrefs() {
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  setHTML($('#tnPrefs'), `<div class="head"><h2>Alerts</h2></div>
    <label class="tnopt"><input type="checkbox" data-tp="on" ${TP.on ? 'checked' : ''}> Tell me when something big happens in a live game</label>
    <div class="tncats">${TUNE_CATS.map(([k, l]) => `<label class="tnopt"><input type="checkbox" data-tpc="${k}" ${TP.cats[k] ? 'checked' : ''} ${TP.on ? '' : 'disabled'}> ${l}</label>`).join('')}</div>
    <div class="muted tnnote">Alerts show on the page wherever you are on the site${perm === 'granted' ? ', and as a system notification when this tab is in the background' : perm === 'default' ? '. <button class="small" data-tp="perm">Also notify me when the tab is in the background</button>' : ''}. Never while you're playing, never for a game you're already watching, at most one every 40 seconds.</div>
    <label class="tnopt"><input type="checkbox" data-tp="help" ${HELP.on ? 'checked' : ''}> Help analyse live games and highlights with Stockfish in this browser (only while the tab is open and you're not playing)</label>`);
}
$('#tnPrefs').addEventListener('change', (e) => {
  const c = e.target.closest('[data-tpc]'); if (c) { TP.cats[c.dataset.tpc] = c.checked ? 1 : 0; saveTP(); return; }
  const t = e.target.closest('[data-tp]');
  if (t && t.dataset.tp === 'on') { TP.on = t.checked; saveTP(); paintTunePrefs(); }
  if (t && t.dataset.tp === 'help') { HELP.on = t.checked; HELP.cancel++; try { localStorage.setItem('chess:help', t.checked ? '1' : '0'); } catch {} }
});
$('#tnPrefs').addEventListener('click', async (e) => { if (e.target.closest('[data-tp="perm"]')) { try { await Notification.requestPermission(); } catch {} paintTunePrefs(); } });
let myRoomPeople = null;
async function roomPeople() {
  if (myRoomPeople) return myRoomPeople;
  myRoomPeople = new Set();
  const r = await api('lounge_mine'); if (!r.ok) return myRoomPeople;
  for (const x of (r.rooms || []).filter((x) => x.st === 'in').slice(0, 10)) { const g = await api('lounge_get', { id: x.id }); if (g.ok && g.room) for (const m of g.room.members || []) if (m !== user.name) myRoomPeople.add(m); }
  return myRoomPeople;
}
// a pushed LIVE TUNE-IN event (lobby channel): show it if it's for you
async function onTune(e) {
  if (!e || !e.code || !TP.on || !user) return;
  if (e.w.name === user.name || e.b.name === user.name || helpPlaying() || (view === 'game' && gameCode === e.code)) return;   // yours, or you're busy or already there
  const avg = ((e.w.elo || 0) + (e.b.elo || 0)) / 2;
  let want = !!TP.cats[e.cat] || (TP.cats.high && avg >= 1600);
  if (!want && TP.cats.friends) { const ppl = await roomPeople(); want = ppl.has(e.w.name) || ppl.has(e.b.name); }
  if (!want) return;
  const seen = (() => { try { return JSON.parse(localStorage.getItem('chess:tuneSeen')) || {}; } catch { return {}; } })(), now = Date.now();
  if (seen[e.code + e.type] || now - (seen._last || 0) < 40e3) return;                     // once per game and kind; one alert per 40 seconds
  seen[e.code + e.type] = now; seen._last = now;
  for (const k of Object.keys(seen)) if (k !== '_last' && now - seen[k] > 86400e3) delete seen[k];
  try { localStorage.setItem('chess:tuneSeen', JSON.stringify(seen)); } catch {}
  if (view === 'tune') loadTune();
  showToast('📺', `<span class="ct-n">${esc(e.head)}</span> <span class="ct-t">${esc(e.text)}</span>`, `${esc(e.w.name)} vs ${esc(e.b.name)} · Tap to WATCH LIVE`);
  $('#chatToast').dataset.watch = e.code;
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    try { const n = new Notification(e.head, { body: `${e.text} ${e.w.name} vs ${e.b.name}. Watch live.`, tag: 'chess-tune-' + e.code }); n.onclick = () => { window.focus(); watchLive(e.code); n.close(); }; } catch {}
  }
}

// ===================== REELS =====================
const RL = { cat: 'all', sort: 'trending', items: [], more: true, next: 0, cur: 0, flip: false, ply: {}, loading: false, timer: null, playing: null, live: [] };
const RL_CATS = [['all', 'All'], ['brilliants', 'Brilliants'], ['checkmates', 'Checkmates'], ['upsets', 'Upsets'], ['streaks', 'Streak breakers'], ['comebacks', 'Comebacks']];
const RL_SORTS = [['trending', 'Trending'], ['newest', 'Newest'], ['best', 'Best of all time'], ['saved', 'Saved']];
function enterReels(opts = {}) {
  stopLobby(); stopGame(); stopAdmin(); stopTour(); stopRivals();
  view = 'reels'; gameCode = null; setUrl(opts.id ? '/?reel=' + encodeURIComponent(opts.id) : '/?reels');
  show('reels');
  setHTML($('#rlCats'), RL_CATS.map(([k, l]) => `<button data-rc="${k}" class="${k === RL.cat ? 'on' : ''}">${l}</button>`).join(''));
  setHTML($('#rlSort'), RL_SORTS.map(([k, l]) => `<button data-rs="${k}" class="${k === RL.sort ? 'on' : ''}">${l}</button>`).join(''));
  reelsReset(opts.id);
  clearInterval(RL.timer); RL.timer = setInterval(() => { if (view !== 'reels') { clearInterval(RL.timer); RL.timer = null; return; } if (!document.hidden) reelsLive(); }, 6000);
}
async function reelsReset(firstId) {
  Object.assign(RL, { items: [], more: true, next: 0, cur: 0, ply: {}, seed: 1 + Math.floor(Math.random() * 2147483646) });   // a new random mix each visit
  setHTML($('#rlFeed'), '<div class="reel"><div class="muted" style="padding:40px 0;text-align:center">Loading…</div></div>');
  if (firstId) { const r = await api('reel_get', { id: firstId }); if (r.ok) RL.items.push(r.reel); }
  await reelsMore(); paintReels(); reelsLive();
}
async function reelsMore() {
  if (RL.loading || !RL.more) return;
  RL.loading = true;
  try {
    const r = await api('reels_feed', { cat: RL.cat, sort: RL.sort, off: RL.next, n: 6, seed: RL.seed });
    if (!r.ok) return;
    const have = new Set(RL.items.map((x) => x.id));
    RL.items.push(...r.reels.filter((x) => !have.has(x.id))); RL.more = r.more; RL.next = r.next; RL.backfill = r.backfill;
  } finally { RL.loading = false; }
}
// the position shown by a reel: its key move, or wherever you stepped to
function reelStates(it) {
  if (it._states) return it._states;
  const st = [Chess.initial()];
  for (const u of String(it.moves || '').split(' ').filter(Boolean)) { const m = Chess.findUci(st[st.length - 1], u); if (!m) break; st.push(Chess.apply(st[st.length - 1], m)); }
  it._states = st; return st;
}
const reelPly = (it) => (RL.ply[it.id] != null ? RL.ply[it.id] : it.ply);
function reelHL(it, ply) { const u = String(it.moves || '').split(' ')[ply - 1]; return u ? ['abcdefgh'.indexOf(u[0]) + (8 - +u[1]) * 8, 'abcdefgh'.indexOf(u[2]) + (8 - +u[3]) * 8] : []; }
function reelHTML(it, i) {
  const flip = RL.flip, ply = reelPly(it);
  const board = it.live ? miniBoardHTML(it.board || '', { flip }) : miniBoardHTML(reelStates(it)[Math.min(ply, reelStates(it).length - 1)].board, { flip, hl: reelHL(it, ply) });
  const cp = it.live ? it.evNow : it.ev ? it.ev[ply] : null;
  const pill = (p) => `<button class="rlpill" data-pf="${esc(p.name)}">${avImg(p.name, 28)}<span class="rlpn">${esc(p.name)}</span><span class="muted">${p.elo || ''}</span></button>`;
  const status = it.live ? '<span class="badge red">Live</span>' : `<span class="badge">Completed · ${it.result === 'draw' ? 'Draw' : it.result === 'w' ? 'White won' : it.result === 'b' ? 'Black won' : 'Decisive'}</span>`;
  const date = it.at ? new Date(it.at).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : '';
  return `<section class="reel" data-i="${i}"><div class="rlboardrow">${evBarHTML(cp, flip)}<div class="rlboard" data-rb="${i}" title="${it.live ? 'Live position' : 'Tap to replay the moment'}">${board}</div></div>
    <div class="rlpills">${pill(it.w)}${pill(it.b)}</div>
    <div class="rlcard"><div class="rltags"><span class="badge gold">${esc(it.cat)}</span>${status}${date && !it.live ? `<span class="muted rldate">${esc(date)}</span>` : ''}</div>
      <div class="rlhd">${esc(it.head)}</div><div class="rltx">${esc(it.text)}</div>
      <button class="primary small" data-rcta="${i}">${it.live ? 'Watch live' : 'View full game'}</button></div></section>`;
}
function paintReels() {
  const feed = $('#rlFeed');
  if (!RL.items.length) { setHTML(feed, `<div class="reel"><div class="rlempty muted">${RL.sort === 'saved' ? RL.cat && RL.cat !== 'all' ? 'Nothing saved in this category.' : 'Nothing saved yet. Tap the bookmark on a reel to keep it.' : 'No highlights here yet.'}${RL.backfill && RL.backfill.left ? ` Stockfish is still looking through ${RL.backfill.left} older games in players' browsers; new moments appear as they are verified.` : ''}</div></div>`); paintRail(); paintSides(); return; }
  setHTML(feed, RL.items.map(reelHTML).join('') + (RL.more ? '<div class="reel rlmore muted">Loading more…</div>' : ''));
  feed.scrollTop = RL.cur * reelStep();
  observeReels(); paintRail(); paintSides();
}
const reelStep = () => { const r = $('#rlFeed .reel'); return r ? r.offsetHeight : 1; };
function repaintReel(i) { const el = $(`#rlFeed .reel[data-i="${i}"]`); if (el) el.outerHTML = reelHTML(RL.items[i], i); observeReels(); if (i === RL.cur) paintSides(); }
try { RL.flip = localStorage.getItem('chess:rlflip') === '1'; } catch {}
let rlObs = null;
function observeReels() {
  if (rlObs) rlObs.disconnect();
  rlObs = new IntersectionObserver((ents) => { for (const e of ents) if (e.isIntersecting && e.intersectionRatio >= 0.6) { const i = +e.target.dataset.i; if (Number.isInteger(i) && i !== RL.cur) { RL.cur = i; reelStop(); paintRail(); paintSides(); if (RL.items.length - i <= 2) reelsMore().then(() => { if (view === 'reels') appendReels(); }); } } }, { root: $('#rlFeed'), threshold: [0.6] });
  document.querySelectorAll('#rlFeed .reel[data-i]').forEach((el) => rlObs.observe(el));
}
function appendReels() {
  const feed = $('#rlFeed'), have = feed.querySelectorAll('.reel[data-i]').length, more = feed.querySelector('.rlmore');
  if (more) more.remove();
  feed.insertAdjacentHTML('beforeend', RL.items.slice(have).map((it, k) => reelHTML(it, have + k)).join('') + (RL.more ? '<div class="reel rlmore muted">Loading more…</div>' : ''));
  observeReels();
}
function reelGo(d) { const i = Math.max(0, Math.min(RL.items.length - 1, RL.cur + d)); $('#rlFeed').scrollTo({ top: i * reelStep(), behavior: 'smooth' }); }
function paintRail() {
  const it = RL.items[RL.cur], none = !it || it.live;
  setHTML($('#rlRail'), `<button data-ra="up" title="Previous" aria-label="Previous reel" ${RL.cur ? '' : 'disabled'}>${ICON.up}</button><button data-ra="down" title="Next" aria-label="Next reel" ${RL.cur < RL.items.length - 1 || RL.more ? '' : 'disabled'}>${ICON.down}</button>
    <button data-ra="fire" class="${it && it.fired ? 'on' : ''}" title="Fire" aria-label="Fire reaction" ${none ? 'disabled' : ''}>🔥<span>${it && !it.live ? it.fire || 0 : ''}</span></button>
    <button data-ra="save" class="${it && it.saved ? 'on' : ''}" title="${it && it.saved ? 'Saved' : 'Save'}" aria-label="Save" ${none ? 'disabled' : ''}>${it && it.saved ? ICON.saved : ICON.save}</button>
    <button data-ra="flip" title="Flip board" aria-label="Flip board">${ICON.flip}</button><button data-ra="share" title="Share" aria-label="Share" ${it ? '' : 'disabled'}>${ICON.share}</button>`);
}
const ICON = {
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 15 6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>',
  saved: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>',
  flip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>',
};
// left: the moves (current one marked) and the evaluation over the game; right: up next and what's live
function paintSides() {
  const it = RL.items[RL.cur];
  if (!it || it.live) setHTML($('#rlLeft'), it ? '<div class="rlsh">Moves</div><div class="muted">Live game: watch it to follow every move.</div>' : '');
  else {
    const st = reelStates(it), ply = reelPly(it), us = String(it.moves).split(' ');
    let h = '';
    for (let i = 0; i < us.length && i + 1 < st.length; i += 2) {
      const a = Chess.notate(st[i], Chess.findUci(st[i], us[i])), b = us[i + 1] && st[i + 2] ? Chess.notate(st[i + 1], Chess.findUci(st[i + 1], us[i + 1])) : '';
      h += `<div class="rlmv"><span class="muted">${i / 2 + 1}.</span><button data-rp="${i + 1}" class="${ply === i + 1 ? 'on' : ''}${i + 1 >= it.seq[0] && i + 1 <= it.seq[1] ? ' inseq' : ''}">${esc(a)}</button>${b ? `<button data-rp="${i + 2}" class="${ply === i + 2 ? 'on' : ''}${i + 2 >= it.seq[0] && i + 2 <= it.seq[1] ? ' inseq' : ''}">${esc(b)}</button>` : ''}</div>`;
    }
    setHTML($('#rlLeft'), `<div class="rlsh">Moves</div><div class="rlmoves">${h}</div>${it.ev ? `<div class="rlsh">Evaluation</div>${sparkHTML(it.ev, ply)}` : ''}`);
    const on = $('#rlLeft .rlmv button.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  }
  const up = RL.items.slice(RL.cur + 1, RL.cur + 4);
  setHTML($('#rlRight'), `<div class="rlsh">Up next</div>${up.length ? up.map((x, k) => `<button class="rlnext" data-rn="${RL.cur + 1 + k}"><span class="badge${x.live ? ' red' : ' gold'}">${esc(x.cat)}</span><b>${esc(x.head)}</b><span class="muted">${esc(x.w.name)} vs ${esc(x.b.name)}</span></button>`).join('') : '<div class="muted">That\'s everything for now.</div>'}
    <div class="rlsh">Happening live</div>${RL.live.length ? RL.live.map((r) => `<div class="rllive"><div class="tnmini">${miniBoardHTML(r.board || '')}</div><div><div class="rllp">${esc(r.w.name)} <span class="muted">vs</span> ${esc(r.b.name)}</div><div class="muted rllw">${r.why ? esc(r.why) : r.stale ? 'Not analysed yet' : 'Quiet for now'}</div><button class="small" data-tnw="${esc(r.code)}">Watch live</button></div></div>`).join('') : '<div class="muted">No public games right now.</div>'}`);
}
function sparkHTML(ev, ply) {
  const n = ev.length - 1, W = 220, H = 48, y = (cp) => (H * (1 - Excite.wp(cp))).toFixed(1), x = (i) => ((W * i) / Math.max(1, n)).toFixed(1);
  const pts = ev.map((cp, i) => `${x(i)},${y(cp)}`).join(' ');
  return `<svg class="rlspark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" /><polyline points="${pts}"/><circle cx="${x(ply)}" cy="${y(ev[ply])}" r="3"/></svg>`;
}
async function reelsLive() {
  const r = await api('live_feed'); if (!r.ok || view !== 'reels') return;
  RL.live = r.rows.filter((x) => !x.stale).sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 3);
  if (!RL.live.length) RL.live = r.rows.slice(0, 3);
  // a live reel on screen keeps its board and bar current
  RL.items.forEach((it, i) => { if (!it.live) return; const row = r.rows.find((x) => x.code === it.code); if (row && (row.board !== it.board || row.ev !== it.evNow)) { it.board = row.board; it.evNow = row.ev; repaintReel(i); } });
  paintSides();
}
// replay the moment: from the start of its sequence to its end, one move at a time
function reelStop() { clearInterval(RL.playing); RL.playing = null; }
function reelReplay(i) {
  const it = RL.items[i]; if (!it || it.live) return;
  reelStop(); let p = it.seq[0]; RL.ply[it.id] = p; repaintReel(i);
  RL.playing = setInterval(() => { p++; if (p > it.seq[1] || view !== 'reels') return reelStop(); RL.ply[it.id] = p; repaintReel(i); }, 750);
}
function reelStepTo(i, ply) { const it = RL.items[i]; if (!it || it.live) return; reelStop(); RL.ply[it.id] = Math.max(0, Math.min(reelStates(it).length - 1, ply)); repaintReel(i); }
$('#reels').addEventListener('click', async (e) => {
  const c = e.target.closest('[data-rc]'); if (c) { RL.cat = c.dataset.rc; return enterReels(); }
  const s = e.target.closest('[data-rs]'); if (s) { RL.sort = s.dataset.rs; return enterReels(); }
  const b = e.target.closest('[data-rb]'); if (b) return reelReplay(+b.dataset.rb);
  const p = e.target.closest('[data-pf]'); if (p) return enterProfile(p.dataset.pf);
  const t = e.target.closest('[data-rcta]'); if (t) { const it = RL.items[+t.dataset.rcta]; return it.live ? watchLive(it.code) : enterArchive(it.g, { at: reelPly(it), back: null }); }
  const mv = e.target.closest('[data-rp]'); if (mv) return reelStepTo(RL.cur, +mv.dataset.rp);
  const nx = e.target.closest('[data-rn]'); if (nx) return $('#rlFeed').scrollTo({ top: +nx.dataset.rn * reelStep(), behavior: 'smooth' });
  const w = e.target.closest('[data-tnw]'); if (w) return watchLive(w.dataset.tnw);
  const a = e.target.closest('[data-ra]'); if (!a || a.disabled) return;
  const it = RL.items[RL.cur];
  if (a.dataset.ra === 'up') return reelGo(-1);
  if (a.dataset.ra === 'down') return reelGo(1);
  if (a.dataset.ra === 'flip') { RL.flip = !RL.flip; try { localStorage.setItem('chess:rlflip', RL.flip ? '1' : ''); } catch {} document.querySelectorAll('#rlFeed .reel[data-i]').forEach((el) => repaintReel(+el.dataset.i)); return; }
  if (a.dataset.ra === 'share') {
    const url = location.origin + (it.live ? '/?game=' + it.code : '/?reel=' + encodeURIComponent(it.id));
    if (navigator.share) { try { await navigator.share({ title: it.head, text: it.text, url }); return; } catch (x) { if (x && x.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); showToast('🔗', '<span class="ct-t">Link copied.</span>', ''); } catch { showToast('🔗', `<span class="ct-t">${esc(url)}</span>`, ''); }
    return;
  }
  if (a.dataset.ra === 'fire') { const r = await api('reel_react', { id: it.id }); if (r.ok) { it.fire = r.fire; it.fired = r.fired; paintRail(); } return; }
  if (a.dataset.ra === 'save') { const r = await api('reel_save', { id: it.id }); if (r.ok) { it.saved = r.saved; paintRail(); showToast('🔖', `<span class="ct-t">${r.saved ? 'Saved. Find it under Saved in Reels.' : 'Removed from Saved.'}</span>`, ''); } }
});
document.addEventListener('keydown', (e) => {
  if (view !== 'reels' || e.target.closest('input, textarea, select')) return;
  if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); reelGo(1); }
  else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); reelGo(-1); }
  else if (e.key === 'ArrowLeft') { const it = RL.items[RL.cur]; if (it) reelStepTo(RL.cur, reelPly(it) - 1); }
  else if (e.key === 'ArrowRight') { const it = RL.items[RL.cur]; if (it) reelStepTo(RL.cur, reelPly(it) + 1); }
});

// ----- STREAK HUNT: the hunted, the takedowns, your breaker record, ON THE LINE (server: lib/streakhunt.js) -----
let hunt = null, huntAt = 0;
const HUNT_ACH = { first: 'First Blood', giant: 'Giant Slayer', legend: 'Legend Hunter', exec: 'Streak Executioner' }, HUNT_NEED = { first: 'break a 3+ streak', giant: 'end a 10+ streak', legend: 'end a 15+ streak', exec: 'end a 20+ streak' };
const huntAgo = (t) => { if (!t) return ''; const d = Date.now() - t; return d < 86400e3 ? agoText(t) : `${Math.round(d / 86400e3)} d ago`; };
function huntEvHTML(e) {
  return `<div class="shev l${+e.level || 0}"><div><span class="shk">${esc(e.head)}</span><span class="sht"><span class="plink" tabindex="0" role="link" data-name="${esc(e.breaker)}">${esc(e.breaker)}</span> ended <span class="plink" tabindex="0" role="link" data-name="${esc(e.victim)}">${esc(e.victim)}</span>'s <b>${esc(e.len)}</b>-game win streak.</span></div>
    <div class="shw muted">${esc(huntAgo(e.at))}${e.id && !e.hist ? `<br><button class="small" data-shg="${esc(e.id)}">Watch game</button>` : ''}</div></div>`;
}
function paintHunt() {
  if (!hunt || !$('#shcard')) return;
  const h = hunt.hunted, me = hunt.me, st = me.stats, top = h[0];
  setHTML($('#shNote'), `<div class="muted shnote">${top ? (top.name === user.name ? `You are the most wanted player here: <b>${top.cur} wins in a row</b>. Everyone is coming for you.`
    : `<b>${esc(top.name)}</b> has won <b>${top.cur} in a row</b>${top.line ? ' and put it on the line' : ''}. ${top.cur >= 10 ? 'Somebody end this.' : 'Be the one who ends it.'}`)
    : `Nobody is on a streak of ${hunt.min} or more right now. Win ${hunt.min} in a row and you are the target.`}</div>`);
  const mine = me.cur >= hunt.min ? `<span>You are on <b>${me.cur}</b>.${me.line ? ' Your streak is <b>on the line</b>.' : ' Willing to defend it?'}</span><button class="small${me.line ? '' : ' primary'}" data-shline="${me.line ? 0 : 1}">${me.line ? 'Take it off the line' : 'Put it on the line'}</button>` : '';
  const rec = st.total ? `<span>You have ended <b>${st.total}</b> streak${st.total === 1 ? '' : 's'}${st.biggest ? `, the biggest <b>${st.biggest}</b> (${esc(st.biggestOf.victim)})` : ''}.${st.title ? ` <span class="badge gold">${esc(st.title)}</span>` : ''}</span>` : '';
  setHTML($('#shMe'), mine || rec ? `<div class="shme">${mine || rec}</div>${mine && rec ? `<div class="shme">${rec}</div>` : ''}` : '');
  setHTML($('#shLb'), h.length ? h.map((r, i) => `<tr class="${r.name === user.name ? 'you' : ''}"><td>${i + 1}</td><td><span class="who">${avImg(r.name, 28)}<span class="plink" tabindex="0" role="link" data-name="${esc(r.name)}">${esc(r.name)}</span>${r.banned ? ' <span class="badge red">Banned</span>' : ''}<span class="badge gold">${esc(r.tier)}</span>${r.line ? '<span class="badge red" title="They put this streak on the line">On the line</span>' : ''}</span></td>
    <td class="r big">${r.cur}</td><td class="r muted sh-opt">${r.best}</td><td class="r muted sh-opt">${esc(huntAgo(r.lastTs))}</td><td class="r act">${r.name === user.name ? '' : `<button class="small" data-ch="${esc(r.name)}">Challenge</button>`}</td></tr>`).join('')
    : '');
  $('#shTable').classList.toggle('hidden', !h.length); paintChallengeButtons();
  paintShowdowns();
  setHTML($('#shFeed'), kingPinHTML() + (hunt.feed.length ? hunt.feed.map(huntEvHTML).join('') : '<div class="muted" style="padding:6px 0">No streak has been broken yet. The first one is history.</div>'));
}
async function loadHunt(force) {
  if (offFeat('streaks')) return applyOff();
  if (!$('#shcard') || (!force && hunt && Date.now() - huntAt < 120000)) return paintHunt();
  huntAt = Date.now();
  const r = await api('streak_hunt'); if (r.ok) { hunt = r; paintHunt(); }
}
$('#shcard').addEventListener('click', async (e) => {
  const sy = e.target.closest('[data-sdyes], [data-sdno]'); if (sy) return sdAnswer(sy.dataset.sdyes || sy.dataset.sdno, !!sy.dataset.sdyes);
  const sg = e.target.closest('[data-sdgo]'); if (sg) return watchLive(sg.dataset.sdgo);
  const c = e.target.closest('[data-ch]'); if (c) { if (!c.disabled) challenge(c.dataset.ch); return; }
  const g = e.target.closest('[data-shg]'); if (g) return enterArchive(g.dataset.shg);
  if (e.target.closest('[data-kfx]')) return KING.frenzy && kingPlay(KING.frenzy.ev, true);
  const l = e.target.closest('[data-shline]');
  if (l) { l.disabled = true; const r = await api('streak_line', { on: l.dataset.shline === '1' }); if (!r.ok) { l.disabled = false; return showToast('⚠', `<span class="ct-t">${esc(r.error || 'Could not do that.')}</span>`, ''); } return loadHunt(true); }
  const n = e.target.closest('.plink'); if (n) enterProfile(n.dataset.name);
});
// ----- STREAK SHOWDOWN: two players on the same streak settle it (server: lib/showdown.js) -----
const sdMine = (sd) => user && [sd.a, sd.b].includes(user.name);
const sdOpp = (sd) => (sd.a === user.name ? sd.b : sd.a);
// A showdown is optional: the two players are invited (the whole site hears the challenge), and it is played live if both accept.
function showdownMine(d) {
  const sd = d.sd, opp = sdOpp(sd);
  if (hunt) loadHunt(true);
  if (d.type === 'go') { hideChatToast(); enterGame(d.code); return showToast('👑', `<span class="ct-n">The showdown is on.</span> <span class="ct-t">You vs ${esc(opp)}, both on ${esc(sd.n)}. The whole site is watching. Good luck!</span>`, ''); }
  if (helpPlaying()) return;
  if (d.type === 'declined') return showToast('👑', `<span class="ct-n">${esc(opp)}</span> <span class="ct-t">passed on the showdown. Your streak is safe for now.</span>`, '');
  const invite = d.type === 'invite', theyAccepted = d.type === 'accepted';
  if (!invite && !theyAccepted) return;
  sfx('challenge');
  showToast('👑', `<span class="ct-n">${esc(opp)}</span> <span class="ct-t">${theyAccepted ? 'accepted the showdown! It starts the moment you accept too.' : `is also on ${esc(sd.n)} wins in a row${sd.crown ? ', tied with you for the crown' : ''}. Showdown? The whole site has heard. If you both accept, you play at once (5 minutes, rated) and everyone can watch.`}</span>
    <div class="ct-acts"><button class="small primary" data-sdyes="${esc(sd.id)}">Accept showdown</button><button class="small" data-sdno="${esc(sd.id)}">Not now</button></div>`, 'The invitation lasts 24 hours');
  clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 60000);
}
async function sdAnswer(id, yes) {
  hideChatToast();
  const r = await api('showdown_answer', { id, yes });
  if (!r.ok) return showToast('👑', `<span class="ct-t">${esc(r.error || 'Could not do that.')}</span>`, '');
  if (r.status === 'waiting') showToast('👑', '<span class="ct-t">Accepted. Waiting for your opponent to accept too.</span>', '');
  if (r.status === 'on' && r.code) enterGame(r.code);
  if (hunt) loadHunt(true);
}
function onShowdown(e) {
  if (!e || !e.sd) return;
  if (hunt) loadHunt(true);
  if (e.type === 'start' && sdMine(e.sd)) return;                       // the players are sent into the game
  if (['invite', 'accepted', 'declined'].includes(e.type) && sdMine(e.sd)) return;   // the two players get their own pop-up
  if (helpPlaying() || (view === 'game' && e.sd.code && gameCode === e.sd.code)) return;
  showToast('👑', `<span class="ct-n">${esc(e.head)}</span> <span class="ct-t">${esc(e.text)}</span>`, e.type === 'start' ? 'Tap to WATCH LIVE' : e.sd.game ? 'Tap to watch the game' : e.type === 'invite' ? 'Tap to follow it' : '');
  const t = $('#chatToast');
  if (e.type === 'start' && e.sd.code) t.dataset.watch = e.sd.code; else if (e.sd.game) t.dataset.game = e.sd.game;
  if (e.type === 'invite') t.dataset.streaks = '1';
  if (e.sd.crown || e.type === 'start' || e.type === 'invite') t.classList.add('shbig');
  clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, e.type === 'start' ? 15000 : 9000);
  sfx(e.type === 'end' ? 'end' : 'challenge');
}
function paintShowdowns() {
  const s = hunt && hunt.showdowns; if (!s || (!s.on.length && !s.done.length && !(s.mine || []).length && !(s.called || []).length)) return setHTML($('#shShow'), '');
  const row = (x, right, lvl) => `<div class="shev l${lvl}"><div><span class="shk">${esc(x.head)}</span><span class="sht"><span class="plink" tabindex="0" role="link" data-name="${esc(x.a)}">${esc(x.a)}</span> <b>${x.n}</b> vs <b>${x.n}</b> <span class="plink" tabindex="0" role="link" data-name="${esc(x.b)}">${esc(x.b)}</span></span></div><div class="shw muted">${right}</div></div>`;
  setHTML($('#shShow'), `${(s.mine || []).length ? `<h3>Your showdown invitation</h3>${s.mine.map((x) => row(x, x.accepted ? `Waiting for ${esc(sdOpp(x))}` : `<button class="small primary" data-sdyes="${esc(x.id)}">Accept</button> <button class="small" data-sdno="${esc(x.id)}">Not now</button>`, x.crown ? 3 : 2)).join('')}` : ''}
    ${(s.called || []).length ? `<h3>Showdowns called</h3>${s.called.map((x) => row(x, (x.acc || []).length ? `${esc(x.acc[0])} accepted · waiting on ${esc(x.acc[0] === x.a ? x.b : x.a)}` : `Waiting for both · ${esc(huntAgo(x.at))}`, x.crown ? 3 : 2)).join('')}` : ''}
    ${s.on.length ? `<h3>Live showdowns</h3>${s.on.map((x) => row(x, x.code ? `<button class="small primary" data-sdgo="${esc(x.code)}">${sdMine(x) ? 'Play' : 'Watch live'}</button>` : esc(huntAgo(x.onAt || x.at)), x.crown ? 4 : 3)).join('')}` : ''}
    ${s.done.length ? `<h3>Showdown results</h3>${s.done.slice(0, 3).map((x) => `<div class="shev l${x.crown ? 3 : 1}"><div><span class="shk">${esc(x.head)}</span><span class="sht">${esc(x.text)}</span></div><div class="shw muted">${esc(huntAgo(x.endAt))}${x.game ? `<br><button class="small" data-shg="${esc(x.game)}">Watch game</button>` : ''}</div></div>`).join('')}` : ''}`);
}
// the announcement, pushed to everyone on the site the moment a streak falls
function onStreakBreak(e) {
  if (!e || !e.victim) return;
  if (hunt) { hunt.feed = [e, ...hunt.feed.filter((x) => x.id !== e.id)].slice(0, 12); hunt.hunted = hunt.hunted.filter((x) => x.name !== e.victim); paintHunt(); }
  if (KING.king && KING.king.name === e.victim) return;                 // the King's loss gets the crown-falling cinematic instead
  if (e.victim === user.name || (view === 'game' && snap && !snap.status.over && (snap.you === 'w' || snap.you === 'b'))) return;   // your own loss has its own toast; never in the middle of your game
  const me = e.breaker === user.name;
  showToast('🎯', `<span class="ct-n">${esc(e.head)}</span> <span class="ct-t">${esc(me ? 'You' : e.breaker)} ended ${esc(e.victim)}'s ${esc(e.len)}-game win streak.${e.level >= 2 ? ' ' + esc(e.tail) : ''}</span>`, 'Tap to watch the game');
  const t = $('#chatToast'); t.dataset.game = e.id;
  if (e.level >= 2 || me) { t.classList.add('shbig'); clearTimeout(chatToastTimer); chatToastTimer = setTimeout(hideChatToast, 9000); }
  sfx(e.level >= 2 ? 'end' : 'chAccepted');
}
// ---------- KING OF THE SERVER ----------
// The server owns the crown (api 'king_state', lobby events 'kingfall' and 'king'); this browser only shows it. The frenzy countdown runs
// on the server's clock (KING.off), so every screen ends it at the same second. A fall seen live, or found on load while the frenzy is
// still on, plays once in this browser, and never in the middle of your own game: it waits until the game is over.
const KING = { king: null, slayers: [], frenzy: null, off: 0, pending: null, timer: null };
const kSvg = (fill, d) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='${fill}'><path d='${d}'/></svg>`)}")`;
let GOLD = [];                                                            // gold names: the thank-you for the move (from 'me', until mid-January)
let WCS = null;                                                           // World Championship at a glance (from 'me'): champ, formers, cycle
const K_TROPHY = 'M7 3h10v2h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.9V17h3v4H8v-4h3v-2.1A5 5 0 0 1 8.3 12H8a4 4 0 0 1-4-4V5h3zm-1 4v1a2 2 0 0 0 1.4 1.9L7 7zm12 0-.4 2.9A2 2 0 0 0 19 8V7z';
const K_LAUREL = 'M12 21c-1-2-3-3-5-3 0-2 1-3 2-3.5C7 14 5.5 12.5 5.5 10.5c1.5 0 2.7.7 3.4 1.7C8 11 7.5 9.5 8 8c1.2.4 2 1.3 2.4 2.4.2-1.6 1-3 2.1-3.9l-.5 1.5c-.9 2.3-.6 5 .4 7.2L12 21zm0 0c1-2 3-3 5-3 0-2-1-3-2-3.5 2-.5 3.5-2 3.5-4-1.5 0-2.7.7-3.4 1.7.9-1.2 1.4-2.7.9-4.2-1.2.4-2 1.3-2.4 2.4';
const K_CROWN = 'M2 6l4.5 4L12 3l5.5 7L22 6l-2 13H4z', K_SWORD = 'M14.5 17.5 3 6V3h3l11.5 11.5-1.5 1.5zM13 19l6-6 1.5 1.5-2 2 2.5 2.5-1.5 1.5-2.5-2.5-2 2z';
const kNow = () => Date.now() + KING.off;
const kSeen = () => { try { return JSON.parse(localStorage.getItem('chess:kingSeen')) || []; } catch { return []; } };
const SCRAMBLE_MS = 120e3;
// hold the cinematic during your own live game, and while watching a live game in a time scramble (either clock under 2 minutes)
const inOwnGame = () => view === 'game' && snap && !snap.status.over && ((snap.you === 'w' || snap.you === 'b') || (snap.clock && ['w', 'b'].some((c) => snap.clock[c] - (snap.clock.running === c ? Date.now() - snapAt : 0) < SCRAMBLE_MS)));
function kingSync(r) { if (r && r.now) KING.off = r.now - Date.now(); }
async function loadKing() {
  const r = await api('king_state'); if (!r.ok) return;
  kingSync(r); KING.king = r.king; KING.slayers = r.slayers || []; KING.frenzy = r.frenzy;
  if (r.frenzy && !kSeen().includes(r.frenzy.ev.id)) KING.pending = r.frenzy.ev;   // missed it while away or offline: still live, so show it
  paintKing();
}
function onKing(d) { kingSync(d); KING.king = d.king; paintKing(); }
function onKingFall(d) {
  if (!d || !d.ev) return;
  kingSync(d); KING.king = d.king; KING.frenzy = { until: d.until, ev: d.ev };
  if (d.ev.type === 'kingslayer' && !KING.slayers.includes(d.ev.by)) KING.slayers.push(d.ev.by);
  if (!kSeen().includes(d.ev.id)) KING.pending = d.ev;
  paintKing();
}
function paintKing() {
  const css = new Map(), fr = KING.frenzy && KING.frenzy.until > kNow();
  const add = (n, img) => { if (n) { const k = n.toLowerCase(); css.set(k, { n, imgs: [...((css.get(k) || {}).imgs || []), img] }); } };
  if (WCS && WCS.champ) add(WCS.champ, kSvg('#f7c631', K_TROPHY));                       // the World Champion, everywhere
  for (const n of (WCS && WCS.formers) || []) add(n, kSvg('#a9b4c2', K_LAUREL));       // former World Champions, for good
  if (KING.king) add(KING.king.name, kSvg('#f7c631', K_CROWN));
  for (const n of KING.slayers) add(n, kSvg('#fa412d', K_SWORD));
  let rules = '';
  for (const { n, imgs } of css.values()) {
    const sel = `.plink[data-name="${CSS.escape(n)}" i]`;
    rules += `${sel}::after{content:'';display:inline-block;height:1em;width:${imgs.length * 1.15 - .15}em;margin-left:4px;vertical-align:-.12em;background:${imgs.join(',')};background-repeat:no-repeat;background-size:1em 1em;background-position:0 0,1.15em 0}`;
  }
  if (fr && KING.king) rules += `.plink[data-name="${CSS.escape(KING.king.name)}" i]{color:var(--gold);text-shadow:0 0 10px rgba(247,198,49,.6);font-weight:800}`;
  for (const n of GOLD) rules += `.plink[data-name="${CSS.escape(n)}" i]{color:var(--gold);font-weight:700}`;
  if (WCS && WCS.champ) rules += `.plink[data-name="${CSS.escape(WCS.champ)}" i]{color:var(--gold);font-weight:800}`;
  let st = $('#kingCss'); if (!st) { st = document.createElement('style'); st.id = 'kingCss'; document.head.appendChild(st); }
  st.textContent = rules;
  $('#navFrenzy').classList.toggle('hidden', !fr);
  if (hunt) paintHunt();
  clearInterval(KING.timer);
  if (fr || KING.pending) KING.timer = setInterval(kingTick, 500);
  kingTick();
}
function kingTick() {
  const fr = KING.frenzy, left = fr ? fr.until - kNow() : 0;
  if (fr && left <= 0) { KING.frenzy = null; KING.pending = null; return paintKing(); }          // over: drop the pin, the glow and the countdown
  if (fr) { const s = Math.ceil(left / 1000); $('#navFrenzy .fz-t').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  if (KING.pending && !inOwnGame() && !$('#kingFx')) { const ev = KING.pending; KING.pending = null; kingPlay(ev); }
}
function kingPinHTML() {
  const fr = KING.frenzy; if (!fr || fr.until <= kNow()) return '';
  const e = fr.ev, ks = e.type === 'kingslayer', pl = (n) => `<span class="plink" tabindex="0" role="link" data-name="${esc(n)}">${esc(n)}</span>`;
  return `<div class="shev kpin${ks ? ' ks' : ''}"><div><span class="shk">${ks ? 'AN UPSET FOR THE AGES' : 'THE KING HAS FALLEN'}</span><span class="sht">${pl(e.by)}${ks ? ', THE KINGSLAYER,' : ''} dethroned ${pl(e.fallen)} and ended a <b>${esc(e.streak)}</b>-game reign.${e.heir ? ` ${pl(e.heir)} now wears the crown.` : ' The throne is empty.'}</span></div>
    <div class="shw muted">Pinned for the frenzy<br>${e.code ? `<button class="small" data-shg="${esc(e.game)}">Watch game</button> ` : ''}<button class="small" data-kfx="1">Replay</button></div></div>`;
}
// the cinematic: plain DOM and CSS animations, about 5.5s, any click, Esc or the button skips it
function kingPlay(ev, replay) {
  if (!ev || $('#kingFx')) return;
  if (!replay) { try { localStorage.setItem('chess:kingSeen', JSON.stringify([...kSeen(), ev.id].slice(-30))); } catch {} }
  const ks = ev.type === 'kingslayer', at = (t) => `style="animation-delay:${t}s"`;
  const crown = `<svg class="kf-crown" viewBox="0 0 24 24" fill="currentColor"><path d="${K_CROWN}"/></svg>`;
  const burst = '<div class="kf-rays"></div><div class="kf-ring"></div><div class="kf-ring r2"></div>' + Array.from({ length: 22 }, (_, i) => { const a = (i / 22) * Math.PI * 2, d = 160 + (i % 4) * 45; return `<i class="kf-shard" style="--dx:${Math.round(Math.cos(a) * d)}px;--dy:${Math.round(Math.sin(a) * d)}px;--r:${Math.round(a * 57)}deg"></i>`; }).join('');
  const html = ks
    ? `<div class="kf-art">${burst}${crown}<div class="kf-slash"></div></div>
       <div class="kf-l kf-big" ${at(.5)}>AN UPSET FOR THE AGES.</div>
       <div class="kf-l kf-mid" ${at(1.4)}><b>${esc(ev.fallen)}</b>, King of the Server, on a <b>${esc(ev.streak)}</b>-game win streak</div>
       <div class="kf-l kf-mid" ${at(2.4)}>was taken down by <b>${esc(ev.by)}</b></div>
       <div class="kf-l kf-title" ${at(2.7)}>THE KINGSLAYER</div>
       <div class="kf-l kf-mid" ${at(3.8)}>YOU DON'T NEED A STREAK TO TAKE DOWN A KING.</div>`
    : `<div class="kf-art">${burst}${crown}</div>
       <div class="kf-l kf-big" ${at(1.5)}>THE KING HAS FALLEN.</div>
       <div class="kf-l kf-mid" ${at(2.3)}><b>${esc(ev.fallen)}</b> and a <b>${esc(ev.streak)}</b>-game win streak</div>
       <div class="kf-l kf-mid" ${at(3.0)}>defeated by <b>${esc(ev.by)}</b></div>
       <div class="kf-l kf-big${ev.heir ? ' kf-rise' : ''}" ${at(3.9)}>${ev.heir ? 'A NEW KING HAS RISEN.' : 'THE THRONE STANDS EMPTY.'}</div>
       ${ev.heir ? `<div class="kf-l kf-mid" ${at(4.3)}>Long live <b>${esc(ev.heir)}</b> (${esc(ev.heirStreak)} in a row)</div>` : ''}`;
  const fx = document.createElement('div');
  fx.id = 'kingFx'; fx.className = ks ? 'ks' : 'fall'; fx.setAttribute('role', 'dialog'); fx.setAttribute('aria-label', ks ? 'An upset for the ages' : 'The king has fallen');
  fx.innerHTML = `<div class="kf-flash"></div><div class="kf-stage">${html}</div><button class="small kf-skip">Skip</button>`;
  document.body.appendChild(fx);
  sfx(ks ? 'end' : 'chAccepted');
  let done = false;
  const close = () => { if (done) return; done = true; clearTimeout(t); document.removeEventListener('keydown', key); fx.classList.add('out'); setTimeout(() => fx.remove(), 400); };
  const key = (e) => { if (e.key === 'Escape') close(); };
  const t = setTimeout(close, ks ? 6000 : 5600);
  fx.addEventListener('click', close); document.addEventListener('keydown', key);
  fx.querySelector('.kf-skip').focus();
}
$('#navFrenzy').onclick = () => { const fr = KING.frenzy; if (!fr) return; if (fr.ev.code) enterArchive(fr.ev.game); else kingPlay(fr.ev, true); };
function pfKingCards(k) {
  if (!k || (!k.crown && !k.slayer && !k.reigns.length)) return '';
  const day = (t) => (t ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');
  const best = k.reigns.reduce((m, h) => Math.max(m, h.best || 0), 0);
  return (k.crown || k.reigns.length ? `<div class="rcard static"><div class="rc-l">King of the Server</div><div class="rc-r" style="font-size:1.15rem">${k.crown ? 'Reigning' : 'Former'}</div><div class="rc-s">${k.crown ? `${k.crown.streak} in a row and holding the crown` : `Best reign: ${best} in a row, ${k.reigns[0].type === 'disqualified' ? 'disqualified' : `ended by ${esc(k.reigns[0].by || 'a draw')}`}`}</div></div>` : '')
    + (k.slayer ? `<div class="rcard static"><div class="rc-l">Kingslayer</div><div class="rc-r">${k.slayer.n}</div><div class="rc-s">Took down ${esc(k.slayer.last.victim)}'s ${k.slayer.last.streak}-game reign without a streak, ${esc(day(k.slayer.last.at))}</div></div>` : '');
}
function pfHuntCards(s) {
  if (!s || !s.total) return '';                                       // only once they have broken a streak: no row of zeros
  const next = Object.entries(HUNT_ACH).find(([k]) => !s.ach.includes(k));
  return `<div class="rcard static"><div class="rc-l">Streaks broken</div><div class="rc-r">${s.total}</div><div class="rc-s">${s.total ? `Biggest: ${esc(s.biggestOf.victim)}'s ${s.biggest}${s.recent.id !== s.biggestOf.id ? `. Latest: ${esc(s.recent.victim)}'s ${s.recent.len}` : ''}` : 'End a 3+ win streak to start'}</div></div>
    <div class="rcard static"><div class="rc-l">Streak breaker</div><div class="rc-r" style="font-size:1.15rem">${s.title ? esc(s.title) : '—'}</div><div class="rc-s">${s.ach.length ? s.ach.map((k) => HUNT_ACH[k]).join(' · ') : ''}${next ? `${s.ach.length ? '. ' : ''}Next: ${esc(next[1])}, ${HUNT_NEED[next[0]]}` : '. Every title earned'}</div></div>`;
}
// profile: the same rating-card pattern as the ratings below it
function paintPfStreak(r) {
  const box = $('#pfStreakCards'), s = r && r.streak; if (!box) return;
  if (!s || !s.n) { box.innerHTML = ''; return; }
  const ms = Object.keys(s.ms || {}).map(Number).sort((a, b) => a - b);
  const day = (t) => (t ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');
  box.innerHTML = `<div class="rcard static"><div class="rc-l">Win streak</div><div class="rc-r">${s.cur}</div><div class="rc-s">${s.cur >= 3 ? `${esc(s.tier)}. ${esc(quipFor(s.cur).replace(/^The heat is rising\./, 'Keep going.'))}` : s.cur ? 'One win. It starts somewhere.' : 'Back to zero. Go again.'}${s.cur && s.next ? ` ${s.next - s.cur} more win${s.next - s.cur === 1 ? '' : 's'} for ${s.next} in a row.` : ''}</div></div>
    <div class="rcard static"><div class="rc-l">Longest streak</div><div class="rc-r">${s.best}</div><div class="rc-s">${s.best >= 2 ? `${r.name === user.name ? 'Your' : 'Their'} record${s.bestTs ? `, set ${esc(day(s.bestTs))}` : ''}${s.cur && s.cur === s.best ? '. Still going' : ''}` : r.name === user.name ? 'Your record to beat' : 'No streak yet'}</div></div>
    <div class="rcard static"><div class="rc-l">Win rate</div><div class="rc-r">${pctOf(s.rate)}</div><div class="rc-s">${s.w} win${s.w === 1 ? '' : 's'} · ${s.l} loss${s.l === 1 ? '' : 'es'} · ${s.d} draw${s.d === 1 ? '' : 's'}</div></div>
    <div class="rcard static"><div class="rc-l">Milestones</div><div class="rc-r">${ms.length}<span class="prov" style="font-size:.9rem"> of 6</span></div><div class="rc-s">${ms.length ? ms.map((m) => m + ' in a row').join(' · ') : 'Win 3 in a row for the first'}${s.partial ? '. Counted from the latest 1000 games' : ''}</div></div>
    ${pfHuntCards(r.hunt)}${pfKingCards(r.king)}`;
}
// the moment after a game: a milestone, a new record or the end of a streak, in the site's own toast (once per game, remembered in this browser)
async function streakToast(r) {
  if (!r || r.local || isBot() || isArchive() || !(r.you === 'w' || r.you === 'b') || !r.startedAt || !r.code) return;
  const id = `${r.code}-${r.startedAt.toString(36)}`;
  let res = null;
  for (let i = 0; i < 6; i++) { res = await api('streak_report', { id }); if (res.ok || res.status !== 404) break; await new Promise((x) => setTimeout(x, 1500)); }    // the game is archived a moment after it ends
  if (!res || !res.ok) return;
  const f = res.facts, seen = (() => { try { return JSON.parse(localStorage.getItem('chess:strkSeen')) || []; } catch { return []; } })();
  if (seen.includes(id)) return;
  const big = f.milestones.length || f.newBest || (f.result !== 'win' && f.prevCur >= 3);
  try { localStorage.setItem('chess:strkSeen', JSON.stringify([...seen, id].slice(-60))); } catch {}
  loadStreaks(true); loadHunt(true);
  if (!big) return;
  const head = f.result === 'win' ? `${f.cur} wins in a row.` : `The ${f.prevCur}-win streak is over.`;
  showToast(f.result === 'win' ? '🔥' : '🧊', `<span class="ct-n">${esc(head)}</span> <span class="ct-t">${esc(sentence(f.headline).replace(/^\d+ (wins in a row|consecutive wins|straight wins?|straight)\.\s*/i, ''))}</span>`, f.result === 'win' ? 'Tap to see your streaks' : 'Tap to see your record');
  $('#chatToast').dataset.profile = '1';
  if (f.result === 'win') sfx('chAccepted');
}
const ago2 = (t, now) => { const m = Math.round((now - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
// ===================== MOVE STATS =====================
// Every finished game is judged move by move by Stockfish (public/sfengine.js, Stockfish 19 lite) in the browsers of signed-in
// players: the server hands this browser a game it did not play in (stats_job), this browser searches the positions it is told to
// at a fixed depth (12, and 16 for a second look at a move that seems to be a mistake or blunder), and sends the scores back
// (stats_submit). The server rates the moves and adds them to both players' totals (no leaderboard is shown). One engine is kept for this and reused; it
// pauses while you play a game or the tab is in the background.
// tab: this tab's claim on a game; kept for the tab's life (sessionStorage) so a reload can take back the games it held
const MC = { busy: false, eng: null, run: null, stop: 0, done: 0, tab: (() => { let t = ''; try { t = sessionStorage.getItem('chess:mctab') || ''; if (!t) { t = Math.random().toString(36).slice(2, 12); sessionStorage.setItem('chess:mctab', t); } } catch {} return t || Math.random().toString(36).slice(2, 12); })() };
const statsBusy = () => MC.busy || (typeof BJ !== 'undefined' && BJ.busy);
// one game's positions in one go, on the engine kept for this; a scores list [{ i, s }] (s for the side to move)
function mcSearch(job, tok, slot = MC, off = () => tok !== MC.stop || helpPlaying() || document.hidden) {
  const hist = job.hist, states = [Chess.initial()];
  for (let k = 0; k < hist.length; k++) { const st = states[k], h = hist[k]; const m = Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || null) === (h.promo || null)); if (!m) return Promise.reject(new Error('illegal game')); states.push(Chess.apply(st, m)); }
  if (!slot.eng || slot.eng.dead) slot.eng = new StockfishWorker();
  const eng = slot.eng, id = 'mc' + Math.random().toString(36).slice(2), out = [];
  return new Promise((resolve, reject) => {
    const end = (err) => { clearTimeout(to); clearInterval(watch); eng.onmessage = null; eng.onerror = null; if (err) { eng.terminate(); if (slot.eng === eng) slot.eng = null; if (slot.keep && out.length) resolve(out); else reject(err); } else resolve(out); };
    const to = setTimeout(() => end(new Error('timeout')), 20000 + job.need.length * 6000);
    const watch = setInterval(() => { if (off()) end(new Error('cancelled')); }, 300);   // you started a game, or left the tab
    eng.onmessage = (e) => {
      const d = e.data; if (d.id !== id) return;
      if (d.done) { end(out.length ? null : new Error('no result')); return; }
      out.push({ i: d.i, s: d.bestScore }); if (slot.run) slot.run.at = out.length; if (slot.keep) MC.pos++;
    };
    eng.onerror = (e) => end(new Error(e.message || 'engine error'));
    eng.postMessage({ type: 'analyze', id, states, hist, order: job.need, depth: job.depth, fresh: true, ms: job.depth >= 16 ? 4000 : 2500 });
  });
}
// "Count faster" (admin page): several engines in this tab at once, each counting its own game (its own claim on the server).
// Runs while the tab stays open and visible; pauses while you play.
MC.lanes = []; MC.boost = false; MC.pos = 0; MC.jobs = 0; MC.need = 0;
const mcSleep = async (ms) => { for (const t = Date.now() + ms; MC.boost && Date.now() < t;) await new Promise((x) => setTimeout(x, 250)); };   // ends early on Stop
// Count faster keeps a few games ready in this tab (MC.q) and one sync loop talks to the server in batches: finished results
// go up and new games come back in the same call, so the engines never wait on the server between games.
MC.q = []; MC.outbox = []; MC.own = {};
const mcHave = () => [...(MC.inflight || []), ...MC.q.map((j) => j.id), ...MC.lanes.filter((x) => x.run).map((x) => x.run.id), ...MC.outbox.map((x) => x.id)];
// more than MC_BACKLOG results not yet sent: engines start no new game and the tab asks for none, and they stay paused
// until it's down to MC_RESUME (so it doesn't flip between 30 and 29)
const MC_BACKLOG = 30, MC_RESUME = 15;
const mcBacklog = () => { if (MC.outbox.length > MC_BACKLOG) MC.held = true; else if (MC.outbox.length <= MC_RESUME) MC.held = false; return !!MC.held; };
// games kept ready: about 6 per engine, topped up as soon as 4 have been used
const mcReadyTarget = () => mcLaneCount() * 6;
const mcNeedGames = () => !mcBacklog() && MC.q.length <= mcReadyTarget() - (MC.filled ? 4 : 1) && Date.now() > (MC.dryUntil || 0);
// One server call. Sending results and fetching games are separate calls that run side by side: up to MC_SENDERS sends at
// once (recording a finished game takes the server many reads and writes, so one call gets through only a few), and one fetch.
const MC_SENDERS = 3;
async function mcSyncOnce(final, mode = 'both') {
  const done = mode === 'fetch' ? [] : MC.outbox.splice(0, 4), release = final ? MC.q.splice(0).map((j) => j.id) : [];
  const want = final || mode === 'send' || !mcNeedGames() ? 0 : Math.min(16, Math.max(0, mcReadyTarget() - MC.q.length));
  if (!done.length && !release.length && !want) return;
  MC.inflight = MC.inflight || new Set(); for (const x of done) MC.inflight.add(x.id);   // being sent: a fetch at the same time must not get them back
  let r; const t0 = Date.now();
  try { r = await api('stats_sync', { tab: MC.tab, done: done.map(({ id, res }) => ({ id, res })), release, want, have: mcHave() }); }
  catch (e) { MC.outbox.unshift(...done); throw e; }
  finally { for (const x of done) MC.inflight.delete(x.id); }
  MC.syncMs = Date.now() - t0; MC.syncs = (MC.syncs || 0) + 1;
  if (!r.ok) { MC.outbox.unshift(...done.filter((x) => (x.tries = (x.tries || 0) + 1) < 5)); MC.syncErr = (MC.syncErr || 0) + 1; MC.syncWhy = r.error || 'no answer'; return; }
  const again = new Set(r.retry || []); MC.outbox.unshift(...done.filter((x) => again.has(x.id)));   // the server ran short of time: next call
  for (const x of r.results || []) {
    const slot = MC.own[x.id]; delete MC.own[x.id];
    if (x.gone) continue;                                              // already recorded by a call that timed out
    if (x.error) { if (slot) slot.errs = (slot.errs || 0) + 1; continue; }
    if (x.done) { MC.done++; MC.sent = (MC.sent || 0) + 1; if (slot) slot.games = (slot.games || 0) + 1; }
    else if (x.next && !final) MC.q.unshift(x.next);                   // a brilliant move to double-check: next in line
  }
  const have = new Set(mcHave());
  for (const j of r.jobs || []) if (!have.has(j.id)) MC.q.push(j);
  // engines start once the tab is full, or once the server has no more free games to give
  if (want && !MC.filled && (MC.q.length >= mcReadyTarget() || ((r.jobs || []).length < want && !r.more))) MC.filled = true;
  if (want) MC.why = (r.jobs || []).length ? null : r.why || null;          // nothing came back: what the server passed over
  if (want) MC.dryUntil = (r.jobs || []).length ? 0 : Date.now() + 15000;  // none free: ask again in 15 s, not every tick
  if (done.length) MC.sentAt = Date.now();
  if (r.pending != null) MC.pend = r.pending;
}
const mcCall = (mode, k) => { MC[k] = (MC[k] || 0) + 1; mcSyncOnce(false, mode).catch((e) => { MC.syncErr = (MC.syncErr || 0) + 1; MC.syncWhy = (e && e.message) || 'error'; }).finally(() => { MC[k]--; }); };
async function mcSyncLoop() {
  MC.sending = MC.fetching = 0;
  while (MC.boost && user) {
    // sends: a batch of 4 (or one waiting 15 s), up to MC_SENDERS at once; a fetch when the tab is running low on games
    for (let k = MC.sending; k < MC_SENDERS && (MC.outbox.length >= 4 || (MC.outbox.length && Date.now() - (MC.sentAt || MC.boostAt) > 15000)); k++) mcCall('send', 'sending');
    if (!MC.fetching && mcNeedGames()) mcCall('fetch', 'fetching');
    await mcSleep(300);
  }
  for (let t = 0; t < 40 && (MC.sending || MC.fetching); t++) await new Promise((x) => setTimeout(x, 250));
  await new Promise((x) => setTimeout(x, 1500));                     // let stopped engines hand in what they finished
  for (let k = 0; k < 12 && (k === 0 || MC.outbox.length); k++) { try { await mcSyncOnce(true); } catch { break; } }
}
async function mcLane(k) {
  // keep: a stopped search still sends the positions it finished; a hidden tab keeps counting (only playing a game pauses it)
  const slot = { k, eng: null, run: null, keep: true }, off = () => !MC.boost || helpPlaying();
  MC.lanes.push(slot);
  try {
    while (MC.boost && user) {
      // slot.st: what this engine is doing, for the detailed progress on the admin page
      if (off()) { slot.st = 'paused'; await mcSleep(2000); continue; }
      if (!MC.filled) { if (slot.st !== 'filling') { slot.st = 'filling'; slot.since = Date.now(); } await mcSleep(300); continue; }
      if (mcBacklog()) { if (slot.st !== 'backlog') { slot.st = 'backlog'; slot.since = Date.now(); } await mcSleep(500); continue; }
      const job = MC.q.shift();
      if (!job && MC.filled && MC.lanes.every((x) => !x.run || x === slot) && Date.now() > (MC.dryUntil || 0)) MC.filled = false;   // ran out: refill to the target before starting again
      if (!job) { if (slot.st !== 'waiting') { slot.st = 'waiting'; slot.since = Date.now(); } await mcSleep(300); continue; }
      slot.run = { id: job.id, at: 0, of: job.need.length, verify: !!job.verify, plies: job.hist.length }; if (!job.verify) { MC.jobs++; MC.need += job.need.length; }
      slot.st = job.verify ? 'verify' : 'count'; slot.since = Date.now(); MC.own[job.id] = slot;
      let res = null; try { res = await mcSearch(job, 0, slot, off); } catch { slot.errs = (slot.errs || 0) + 1; slot.st = 'engfail'; }
      if (res && res.length) MC.outbox.push({ id: job.id, res }); else if (MC.boost) MC.q.push(job);   // nothing done: someone else in this tab tries it
      slot.run = null;
      if (!res) await mcSleep(1000);
    }
  } finally { if (slot.eng) slot.eng.terminate(); slot.run = null; MC.lanes = MC.lanes.filter((x) => x !== slot); }
}
const mcLaneCount = () => Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
// an admin picked this account to help: its browser runs the same engines on its own (paused while it plays a game)
function mcHelper(on) {
  MC.helper = on;
  if (on && !MC.boost && !MC.userStop && window.StockfishWorker && window.Stockfish && Stockfish.available) {
    MC.auto = true; mcBoost(true);
    if (!MC.told) { MC.told = true; showToast('⚙️', `<b>Helping count games</b><br>An admin asked your browser to analyse finished games for the Hall of Fame (${mcLaneCount()} engines). It pauses while you play.`); }
  } else if (!on && MC.auto && MC.boost) { MC.auto = false; mcBoost(false); }
}
function paintAdBoostAcc() {
  const el = $('#adBoostAcc'); if (!el) return;
  const hs = MC.helpers || [];
  setHTML(el, `<h3 class="adcyh">Accounts that also count faster</h3>
    <div class="muted" style="font-size:.85rem;margin-bottom:6px">Their browsers run several Stockfish engines on these games whenever they're open on the site (paused while they play).</div>
    ${hs.map((h) => `<div class="adcyrow"><span><b>${esc(h.name)}</b> <span class="muted">${h.engines ? `${h.engines} engine${h.engines === 1 ? '' : 's'} counting now` : 'not counting right now'}</span></span><button class="small" data-boostoff="${esc(h.name)}">Remove</button></div>`).join('') || '<div class="muted" style="font-size:.85rem">None yet.</div>'}
    <div class="adcyrow"><input id="adBoostName" placeholder="Account name" style="max-width:260px"><button class="small primary" id="adBoostAdd">Add</button></div>`);
  el.onclick = async (e) => {
    const off = e.target.dataset && e.target.dataset.boostoff, add = e.target.id === 'adBoostAdd';
    if (!off && !add) return;
    const name = off || $('#adBoostName').value.trim(); if (!name) return;
    const r = await api('admin_boost', { name, on: !off }); if (!r.ok) return alert(r.error || 'Could not change it.');
    const old = MC.helpers || []; MC.helpers = r.boost.map((n) => old.find((h) => h.name === n) || { name: n, engines: 0 });
    paintAdBoostAcc();
  };
}
function mcBoost(on) {
  if (on === MC.boost) return;
  MC.boost = on; MC.stop++;                                           // the normal one-engine counting steps aside meanwhile
  if (on) { MC.boostAt = Date.now(); MC.boostDone = MC.done; MC.boostPos = MC.pos; MC.q = []; MC.outbox = []; MC.own = {}; MC.filled = false; MC.syncs = MC.syncErr = 0; MC.syncMs = null; mcSyncLoop(); for (let k = 0; k < mcLaneCount(); k++) setTimeout(() => mcLane(k), k * 300); }
  paintAdBoost();
}
async function paintAdBoost(fresh) {
  // drawn at once from the count already known (admin_analysis); a boost then refreshes it, and a slow or failed refresh keeps the button
  if (!fresh && MC.boost && $('#adBoost')) { paintAdBoost(true); try { const b = await api('stats_board'); if (b.ok) MC.pend = b.pending; } catch {} }
  const el = $('#adBoost'); if (!el) return;
  const left = MC.pend == null ? '?' : MC.pend, n = MC.done - (MC.boostDone || 0), mins = (Date.now() - (MC.boostAt || Date.now())) / 60000;
  // time left from positions per minute (games finish in bursts, so a count of finished games guesses badly at first)
  const posRate = mins > 1 ? (MC.pos - (MC.boostPos || 0)) / mins : 0, perGame = MC.jobs ? MC.need / MC.jobs : 0, eta = posRate && perGame && left !== '?' ? Math.ceil((left * perGame) / posRate) : 0;
  const etaTxt = eta ? ` · about ${eta < 90 ? eta + ' min' : (eta / 60).toFixed(1) + ' h'} to go` : left ? ' · working out the time left' : '';
  const ST = { filling: 'waiting until the tab has all its games', backlog: 'paused: sending results first', waiting: 'waiting for a game', count: 'counting', verify: 'double-checking a brilliant move', engfail: 'engine stopped, retrying', paused: 'paused while you play' };
  const secs = (ms) => (ms < 60e3 ? Math.round(ms / 1000) + ' s' : Math.floor(ms / 60e3) + ' min ' + Math.round((ms % 60e3) / 1000) + ' s');
  const pos = MC.pos - (MC.boostPos || 0), errs = MC.lanes.reduce((a, x) => a + (x.errs || 0), 0);
  const lanes = [...MC.lanes].sort((x, y) => x.k - y.k).map((x) => {
    const r = x.run, pct = r && r.of ? Math.round((100 * r.at) / r.of) : 0, busy = x.st === 'count' || x.st === 'verify';
    return `<tr><td>Engine ${x.k + 1}</td><td>${ST[x.st] || 'starting'}${x.since ? ` <span class="muted">· ${secs(Date.now() - x.since)}</span>` : ''}</td>
      <td>${busy && r ? `game ${esc(String(r.id).slice(0, 8))} · ${Math.ceil(r.plies / 2)} moves · ${r.at}/${r.of} positions <div class="stprogbar"><i style="width:${pct}%"></i></div>` : ''}</td>
      <td class="muted">${x.games || 0} done${x.errs ? ` · ${x.errs} errors` : ''}</td></tr>`;
  }).join('');
  setHTML(el, MC.boost
    ? `<div class="adcyrow"><span><b>Counting faster: ${MC.lanes.length} engines in this tab.</b> ${n} game${n === 1 ? '' : 's'} counted · ${left} left${etaTxt}. Keep this tab open (it can be in the background).</span><button class="small" id="adBoostBtn">Stop</button></div>
      <div class="muted" style="font-size:.85rem;margin:6px 0">Running ${secs(Date.now() - MC.boostAt)} · ${pos} positions analysed${posRate ? ` (${Math.round(posRate)} a minute)` : ''}${perGame ? ` · about ${Math.round(perGame)} positions a game` : ''}${errs ? ` · ${errs} errors` : ''}</div>
      ${MC.why && !MC.q.length && MC.lanes.every((x) => !x.run) ? `<div style="font-size:.85rem;margin:0 0 6px;padding:8px 10px;border-radius:8px;background:#ffb02015;color:#ffd27a">No game this tab can count right now:${MC.why.own ? ` ${MC.why.own} are games you played (someone else has to count those: add a helper account below)` : ''}${MC.why.held ? `${MC.why.own ? ';' : ''} ${MC.why.held} are being counted by other engines` : ''}${MC.why.recheck ? `${MC.why.own || MC.why.held ? ';' : ''} ${MC.why.recheck} need a second check by a different account` : ''}${!MC.why.own && !MC.why.held && !MC.why.recheck ? ' the server found none to give out' : ''}.</div>` : ''}
      <div class="adboostbars">
        <div><span>Games ready in this tab <b>${MC.q.length} / ${mcReadyTarget()}</b></span><div class="stprogbar"><i style="width:${Math.min(100, Math.round((100 * MC.q.length) / mcReadyTarget()))}%"></i></div></div>
        <div><span>Results waiting to send <b>${MC.outbox.length} / ${MC_BACKLOG}</b>${mcBacklog() ? ` · engines paused until it's down to ${MC_RESUME}` : ''}</span><div class="stprogbar${mcBacklog() ? ' warn' : ''}"><i style="width:${Math.min(100, Math.round((100 * MC.outbox.length) / MC_BACKLOG))}%"></i></div></div>
      </div>
      <div class="muted" style="font-size:.85rem;margin:0 0 6px">${MC.syncs || 0} server call${MC.syncs === 1 ? '' : 's'}${MC.sending ? ` · sending ${MC.sending} batch${MC.sending === 1 ? '' : 'es'} now` : ''}${MC.syncMs != null ? ` (last took ${secs(MC.syncMs)})` : ''}${MC.syncErr ? ` · ${MC.syncErr} failed (last: ${esc(MC.syncWhy || 'error')})` : ''}</div>
      <table class="adboostt">${lanes}</table>`
    : `<div class="adcyrow"><span><b>${left === '?' ? 'Games' : left + ' game' + (left === 1 ? '' : 's')} waiting to be counted.</b> Count them faster here: this tab runs ${mcLaneCount()} Stockfish engines at once while it stays open.</span><button class="small primary" id="adBoostBtn" ${left ? '' : 'disabled'}>Count faster</button></div>`);
  el.onclick = (e) => { if (e.target.id !== 'adBoostBtn') return; const on = !MC.boost; MC.auto = false; MC.userStop = !on; mcBoost(on); };   // Stop by hand: a helper account stays stopped this visit   // on the panel: the button is redrawn every second
}
setInterval(() => { if (MC.boost && view === 'admin') paintAdBoost(true); }, 1000);          // engine rows every second
setInterval(() => { if (MC.boost && view === 'admin') paintAdBoost(); }, 15000);          // games left from the server
async function mcCount() {
  if (MC.boost || MC.busy || !user || !window.StockfishWorker || !(window.Stockfish && Stockfish.available) || document.hidden || helpPlaying() || HELP.busy || BJ.busy) return;
  if (Date.now() < (MC.idleUntil || 0)) return;                                       // no game was waiting last time: ask every 2 minutes, not every 30 s
  MC.busy = true;
  try {
    while (user && !document.hidden && !helpPlaying() && !(BJ.want && !bjOff())) {                      // BJ.want: an engine job is waiting its turn
      const tok = MC.stop, r = await api('stats_job', { tab: MC.tab }); if (r.ok && !r.job) MC.idleUntil = Date.now() + 120e3; if (!r.ok || !r.job) break;
      MC.idleUntil = 0;
      MC.run = { id: r.job.id, at: 0, of: r.job.need.length, w: r.job.w || '?', b: r.job.b || '?', verify: r.job.verify };
      let res; try { res = await mcSearch(r.job, tok); } catch (e) { if (e.message !== 'cancelled') console.warn('move stats:', e && e.message); break; }
      const s = await api('stats_submit', { id: r.job.id, res, tab: MC.tab }); if (!s.ok) break;
      if (s.done) MC.done++;
      await new Promise((x) => setTimeout(x, view === 'lobby' ? 50 : 1500));               // on another page it goes gently
    }
  } finally { MC.busy = false; MC.run = null; if (BJ.want) setTimeout(bjTick, 500); }
}
setInterval(mcCount, 30000); setTimeout(mcCount, 6000);
document.addEventListener('visibilitychange', () => { if (document.hidden) MC.stop++; else setTimeout(mcCount, 1500); });
// ===================== ENGINE JOBS (a server without an engine) =====================
// On a small host the server runs no engine, so finished games' fair-play analysis and Damage Report evaluations are done
// here, like the move stats: the server hands this browser a game it did not play in (engine_job), this browser searches the
// positions it was given (Stockfish for fair play, our own engine for the Damage Report: the same searches the server would
// run) and sends the results back in small batches (engine_submit). A second browser re-checks a sample. One job at a time,
// only while the tab is visible, you aren't playing and nothing else is analysing; "Help analyse" in the settings turns it off.
const BJ = { busy: false, want: false, stop: 0, done: 0, eng: null, bot: null };
const bjOff = () => !user || document.hidden || helpPlaying() || MC.boost || !HELP.on;
function bjSearch(job, need, tok) {
  const hist = job.hist, states = [Chess.initial()], fair = job.kind === 'fair';
  for (let k = 0; k < hist.length; k++) { const st = states[k], h = hist[k]; const m = Chess.legalMoves(st).find((x) => x.from === h.from && x.to === h.to && (x.promo || null) === (h.promo || null)); if (!m) return Promise.reject(new Error('illegal game')); states.push(Chess.apply(st, m)); }
  if (fair && (!BJ.eng || BJ.eng.dead)) BJ.eng = new StockfishWorker();
  if (!fair && !BJ.bot) BJ.bot = new Worker(botJs());
  const w = fair ? BJ.eng : BJ.bot, id = 'bj' + Math.random().toString(36).slice(2), out = [];
  return new Promise((resolve, reject) => {
    const end = (err) => {
      clearTimeout(to); clearInterval(watch); w.onmessage = null; w.onerror = null;
      if (!err) return resolve(out);
      w.terminate(); if (fair) BJ.eng = null; else BJ.bot = null;   // stopped mid-search: start a fresh engine next time
      reject(err);
    };
    const to = setTimeout(() => end(new Error('timeout')), 15000 + need.length * 8000);
    const watch = setInterval(() => { if (tok !== BJ.stop || bjOff()) end(new Error('cancelled')); }, 300);
    w.onmessage = (e) => {
      const d = e.data; if (!d || d.id !== id) return;
      if (d.done) { end(out.length === need.length ? null : new Error('incomplete')); return; }
      // never send what the server would refuse: a search that came back short is dropped, not sent
      if (fair) { if (!Array.isArray(d.l) || d.l.length !== Math.min(job.multipv || 3, d.legal)) { end(new Error('incomplete')); return; } out.push({ i: d.i, l: d.l, ...(d.p != null ? { p: d.p } : {}) }); }
      else out.push({ i: d.i, s: d.s, b: d.b });
    };
    w.onerror = (e) => end(new Error((e && e.message) || 'engine error'));
    w.postMessage(fair ? { type: 'analyze', mode: 'fair', id, states, hist, order: need, depth: job.depth, multipv: job.multipv, ms: 6000 } : { type: 'dmg', id, states, order: need, depth: job.depth, ms: 3000 });
  });
}
async function bjTick() {
  if (BJ.busy || bjOff() || !window.StockfishWorker || !(window.Stockfish && Stockfish.available) || Date.now() < (BJ.idleUntil || 0)) return;
  if (MC.busy || HELP.busy) { BJ.want = true; return; }               // the move stats finish their current game, then this goes next
  BJ.busy = true; BJ.want = false; const tok = BJ.stop;
  try {
    const r = await api('engine_job', { tab: MC.tab }); if (!r.ok || !r.job) { BJ.idleUntil = Date.now() + 90000; return; }   // nothing to do: ask less often
    const job = r.job, step = job.phase === 'verify' ? job.need.length : 10;   // batches well inside the 90 s the job is held
    for (let k = 0; k < job.need.length; k += step) {
      const res = await bjSearch(job, job.need.slice(k, k + step), tok);
      const s = await api('engine_submit', { kind: job.kind, id: job.id, tab: MC.tab, res });
      if (!s.ok || s.done || s.verify || s.discarded) { if (s.ok) BJ.done++; break; }
      await new Promise((x) => setTimeout(x, 100));
    }
  } catch (e) { if (e.message !== 'cancelled') console.warn('engine job:', e && e.message); }
  finally { BJ.busy = false; }
}
setInterval(bjTick, 30000); setTimeout(bjTick, 12000);
document.addEventListener('visibilitychange', () => { if (document.hidden) BJ.stop++; });
// ----- "What's new": shown once after an update (and from the sidebar), remembered per browser -----
const WHATS_NEW = { id: '2026-12-move-gold', title: 'We moved!', sub: `Chess now lives at ${location.host}. Sorry for the time the site was down, and thank you for coming back.`, items: [
  { t: 'Everything came with you',
    d: 'Your account, ratings, games, rivalries and tournaments are all here, exactly as you left them. Same password, same everything: only the address changed. Update your bookmark!',
    svg: '<rect x="12" y="20" width="48" height="34" rx="5" fill="#4b4845"/><path d="M12 28h48" stroke="#3a3836" stroke-width="4"/><path d="M28 40l6 6 12-12" stroke="#81b64c" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' },
  { t: 'A thank-you: your name in gold',
    d: 'Everyone who was here before the move gets a gold name on every board, chat and leaderboard until 15 January. Nothing to claim: it is already on.',
    svg: '<rect x="10" y="24" width="52" height="24" rx="12" fill="#4b4845"/><path d="M22 36h28" stroke="#f7c631" stroke-width="7" stroke-linecap="round"/><path d="M54 12l2.4 4.8 5.3.8-3.8 3.7.9 5.3-4.8-2.5-4.8 2.5.9-5.3-3.8-3.7 5.3-.8z" fill="#f7c631"/>' },
  { t: 'Faster and lighter',
    d: 'Pages load several times smaller, and games send only the new moves, so the site keeps running on its free plan without going down again.',
    svg: '<circle cx="36" cy="38" r="22" fill="none" stroke="#4b4845" stroke-width="7"/><path d="M36 38l12-12" stroke="#f7c631" stroke-width="6" stroke-linecap="round"/><circle cx="36" cy="38" r="5" fill="#ebecd0"/>' },
] };
const FORCE_WN = /whatsnew/.test(location.search);
function whatsNewSeen() { try { return localStorage.getItem('chess:whatsnew') === WHATS_NEW.id; } catch { return false; } }
function showWhatsNew() {
  if ($('#splash')) return;
  const o = document.createElement('div'); o.id = 'splash'; o.className = 'splash'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', "What's new");
  o.innerHTML = `<div class="box"><h2>${esc(WHATS_NEW.title || "What's new")}</h2><div class="sub">${esc(WHATS_NEW.sub || '')}</div>${WHATS_NEW.items.map((x) => `<div class="item"><svg viewBox="0 0 72 72" aria-hidden="true">${x.svg}</svg><div><b>${esc(x.t)}</b><span>${esc(x.d)}</span></div></div>`).join('')}<div class="acts">${WHATS_NEW.action ? `<button id="splashAct"${WHATS_NEW.action.main ? ' class="primary"' : ''}>${esc(WHATS_NEW.action.label)}</button>` : ''}<button${WHATS_NEW.action && WHATS_NEW.action.main ? '' : ' class="primary"'} id="splashOk">${WHATS_NEW.action && WHATS_NEW.action.main ? 'Later' : 'Got it'}</button></div></div>`;
  const done = () => { try { localStorage.setItem('chess:whatsnew', WHATS_NEW.id); } catch {} o.remove(); document.removeEventListener('keydown', esc2); };
  const esc2 = (e) => { if (e.key === 'Escape') done(); };
  o.addEventListener('click', (e) => { if (e.target === o) done(); });
  document.addEventListener('keydown', esc2);
  document.body.appendChild(o);
  $('#splashOk').onclick = done; ($('#splashAct') && WHATS_NEW.action.main ? $('#splashAct') : $('#splashOk')).focus();
  if ($('#splashAct')) $('#splashAct').onclick = () => { done(); WHATS_NEW.action.run(); };
}
$('#whatsNew').onclick = showWhatsNew;

// ----- feature requests: ask for something, vote on other people's ideas; admins set the status -----
const IDEA_ST = { open: 'Open', planned: 'Planned', done: 'Done', no: 'Not now' };
let ideasAdmin = false;
function paintIdeas(feats) {
  const box = $('#ideasBody'); if (!box) return;
  setHTML(box, feats.length ? feats.map((f) => `<div class="idea" data-id="${esc(f.id)}"><button class="vt${f.mine ? ' on' : ''}" data-ivote="${esc(f.id)}" aria-label="${f.mine ? 'Remove your vote' : 'Vote for this idea'}" aria-pressed="${f.mine}"><span>▲</span><span>${f.votes}</span></button>
    <div style="min-width:0;flex:1"><h3>${esc(f.t)}${f.st !== 'open' ? `<span class="stbadge ${f.st}">${IDEA_ST[f.st]}</span>` : ''}</h3><div class="by">${esc(f.by)} · ${new Date(f.at).toLocaleDateString()}</div>${f.d ? `<p>${esc(f.d)}</p>` : ''}${f.note ? `<div class="note">${esc(f.note)}</div>` : ''}
    ${ideasAdmin ? `<div class="acts" style="margin-top:8px"><select data-ist="${esc(f.id)}" aria-label="Status">${Object.entries(IDEA_ST).map(([k, v]) => `<option value="${k}"${k === f.st ? ' selected' : ''}>${v}</option>`).join('')}</select><input data-inote="${esc(f.id)}" value="${esc(f.note)}" maxlength="200" placeholder="Note for everyone (optional)" style="flex:1;min-width:120px"><button class="small" data-isave="${esc(f.id)}">Save</button><button class="small danger" data-idel="${esc(f.id)}">Delete</button></div>` : f.by === user.name ? `<div style="margin-top:6px"><button class="small" data-idel="${esc(f.id)}">Remove my idea</button></div>` : ''}</div></div>`).join('') : Pals.empty('look', 'No ideas yet. Be the first.'));
}
async function ideasLoad() { const r = await api('feat_list'); if (!$('#ideasBody')) return; if (!r.ok) return setText($('#ideasErr'), r.error || 'Could not load the ideas.'); ideasAdmin = r.admin; paintIdeas(r.feats); }
const ideaDraft = { t: '', d: '' };   // kept when the box is closed before sending
function openIdeas() {
  openSheet('Request a feature', `<div class="muted" style="font-weight:600;margin-bottom:8px">Tell us what to build next, and vote for ideas you like. The ones with the most votes get looked at first.</div>
    <form id="ideaForm"><input id="ideaT" maxlength="80" placeholder="Your idea, in a few words" autocomplete="off" aria-label="Your idea"><textarea id="ideaD" maxlength="600" rows="3" placeholder="Details (optional): what should it do?" aria-label="Details" style="margin-top:6px;width:100%"></textarea><button class="primary" type="submit" style="width:100%;margin-top:6px">Send idea</button></form>
    <div id="ideasErr" class="muted" style="color:var(--bad,#c0392b);min-height:1.1em"></div><div id="ideasBody" style="margin-top:6px"><div class="muted">Loading…</div></div>`, (o) => {
    ideasLoad();
    $('#ideaT').value = ideaDraft.t; $('#ideaD').value = ideaDraft.d;
    $('#ideaForm').addEventListener('input', () => { ideaDraft.t = $('#ideaT').value; ideaDraft.d = $('#ideaD').value; });
    $('#ideaForm').addEventListener('submit', async (e) => {
      e.preventDefault(); $('#ideasErr').classList.remove('ok'); const r = await api('feat_add', { t: $('#ideaT').value, d: $('#ideaD').value });
      if (!r.ok) return setText($('#ideasErr'), r.error || 'Could not send it.');
      $('#ideaT').value = $('#ideaD').value = ideaDraft.t = ideaDraft.d = ''; setText($('#ideasErr'), 'Thanks! Your idea is on the list.'); $('#ideasErr').classList.add('ok'); ideasLoad();
    });
    o.addEventListener('click', async (e) => {
      const v = e.target.closest('[data-ivote]'), sv = e.target.closest('[data-isave]'), dl = e.target.closest('[data-idel]');
      if (v) { const r = await api('feat_vote', { id: v.dataset.ivote }); return r.ok ? ideasLoad() : setText($('#ideasErr'), r.error); }
      if (sv) { const id = sv.dataset.isave, r = await api('admin_feat_set', { id, st: o.querySelector(`[data-ist="${id}"]`).value, note: o.querySelector(`[data-inote="${id}"]`).value }); return r.ok ? ideasLoad() : setText($('#ideasErr'), r.error); }
      if (dl) { if (!confirm('Remove this idea?')) return; const r = await api('feat_delete', { id: dl.dataset.idel }); return r.ok ? ideasLoad() : setText($('#ideasErr'), r.error); }
    });
  });
}
$('#navIdeas').onclick = openIdeas;
// pictures on the game screen are re-checked every 2 minutes, so a new one shows: a conditional request (a 304 of a few
// hundred bytes when it is unchanged); only a changed picture is downloaded again (a missing one stays the letter avatar)
function avRefresh() {
  const names = new Set([...document.querySelectorAll('.avatar[data-avn]')].map((el) => el.dataset.avn));
  for (const n of names) {
    if (user && n === user.name) continue;                              // mine: versioned by avAt already
    fetch(`/api?r=avatar&n=${encodeURIComponent(n)}`, { cache: 'no-cache' }).then((r) => {
      const tag = (r.ok && r.headers.get('etag')) || '', had = AVE.has(n) ? AVE.get(n) : null;
      if (r.body) r.body.cancel().catch(() => {});
      if (!r.ok && r.status !== 404) return;
      AVE.set(n, tag); if (tag) AVNONE.delete(n);
      if (had === tag || (had === null && tag)) return;                 // unchanged (or first look at a picture already shown)
      document.querySelectorAll(`.avatar[data-avn="${CSS.escape(n)}"]`).forEach((el) => { const i = el.querySelector('img.avi'); if (i) i.remove(); if (tag) el.insertAdjacentHTML('beforeend', avImg(n, +el.dataset.avp || 40)); });
    }).catch(() => {});
  }
}
setInterval(() => { if (!document.hidden && view === 'game') avRefresh(); }, 120000);
// Your 2026, wrapped (public/wrapped.js): by itself the first time someone is on the home page in 2027, then never again. The server
// keeps the mark (one per account, any device); this browser keeps a copy, so it only asks once. Resolves to true when it is showing.
const myTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'UTC'; } };
const loadWrapped = () => (self.Wrapped ? Promise.resolve() : loadScript('/wrapped.js'));
let wrapBusy = false;
async function maybeWrapped() {
  if (self.Wrapped && Wrapped.paused) return Wrapped.resume();
  if (!user || user.guest || new Date().getFullYear() !== 2027 || offFeat('wrapped') || wrapBusy || $('#wrapped')) return !!$('#wrapped');
  const k = 'chess:wrap26', me = user.name, done = () => { try { localStorage.setItem(k, me); } catch {} };
  try { if (localStorage.getItem(k) === me) return false; } catch {}
  wrapBusy = true;
  try {
    const r = await api('wrapped', { tz: myTz() }); if (!r.ok) return false;
    if (r.done) done(); if (!r.wrap) return false;
    await loadWrapped(); if (view !== 'lobby' || !user || user.name !== me || openDialog()) return false;   // a game began meanwhile: next time on the home page
    Wrapped.open(r.wrap); done(); api('wrapped', { seen: true, tz: myTz() }); return true;
  } catch { return false; } finally { wrapBusy = false; }
}
setInterval(() => { if ($('#wrapped') && view !== 'lobby' && view !== 'admin') Wrapped.pause(); }, 300);   // a game started: never in its way
async function previewWrapped() {
  const m = $('#wrapMsg'); setText(m, 'Adding up your year…'); const r = await api('wrapped', { preview: true, tz: myTz() });
  if (!r.ok) return setText(m, r.error || 'Could not make it.'); if (!r.wrap) return setText(m, 'You need at least 3 finished games in 2026 on this server.');
  try { await loadWrapped(); } catch { return setText(m, 'Could not load it. Check your connection.'); } setText(m, ''); Wrapped.open(r.wrap, { preview: true });
}
$('#wrapPreview').onclick = previewWrapped;
// after an update, once per browser, on the main page (not for automated browsers, unless asked with ?whatsnew)
function maybeWhatsNew() { if (!user || whatsNewSeen() || (navigator.webdriver && !FORCE_WN)) return; setTimeout(() => { if (view === 'lobby' && !whatsNewSeen()) showWhatsNew(); }, 700); }
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-tcdel]'); if (!b || !tourId) return;
  b.closest('.tcm').remove();
  const r = await api('tour_chat_delete', { id: tourId, mid: b.dataset.tcdel }); if (!r.ok) setText($('#tcErr'), r.error || 'Could not delete.'); loadTours();
});
$('#navTour').onclick = () => enterTours();
let loungeP = null;
const loadLounge = () => loungeP || (loungeP = loadScript('/lounge.js').catch((e) => { loungeP = null; throw e; }));
const enterLounge = (id) => lazyOpen(loadLounge, () => Lounge.enter(id));
$('#navLounge').onclick = () => enterLounge();
if (!ROOMS_ARCHIVED) { $('#navLounge').classList.remove('hidden'); $('#roomcard').classList.remove('hidden'); }
// unread room chat: the newest message from someone else I have seen, per room (this browser only)
const loungeSeenMap = () => { try { return JSON.parse(localStorage.getItem('chess:lseen') || '{}') || {}; } catch { return {}; } };
function loungeSeen(id, ts) { const m = loungeSeenMap(); if ((m[id] || 0) >= ts) return; m[id] = ts; try { localStorage.setItem('chess:lseen', JSON.stringify(m)); } catch {} }
const loungeUnread = (x) => x.st === 'in' && x.last && x.last > (loungeSeenMap()[x.id] || 0);
// the red dot on Rooms: an invitation, or a room with messages I have not seen
function loungeNav(rooms) { const n = rooms.filter((x) => x.st === 'invited' || loungeUnread(x)).length; const b = $('#navLounge'); b.classList.toggle('navdot', n > 0); b.setAttribute('aria-label', n ? `Rooms (${n} new)` : 'Rooms'); }
async function loungeBadge() {
  if (ROOMS_ARCHIVED) return;
  const r = await api('lounge_mine'); if (!r.ok) return;
  const inv = r.rooms.filter((x) => x.st === 'invited'), mine = r.rooms.filter((x) => x.st === 'in');
  loungeNav(r.rooms);
  setHTML($('#roomlist'), [...inv.map((x) => `<div class="rmrow"><span><b>${esc(x.name)}</b> <span class="muted">${x.by ? esc(x.by) + ' invited you' : 'invited you'}</span></span><button class="primary small" data-rm="${esc(x.id)}">View</button></div>`),
    ...mine.slice(0, 4).map((x) => `<div class="rmrow"><span><b>${esc(x.name)}</b>${loungeUnread(x) ? ' <span class="badge lgnew">new</span>' : ''}</span><button class="small" data-rm="${esc(x.id)}">Open</button></div>`)].join('')
    + (mine.length > 4 ? `<div class="muted" style="font-size:.85rem">and ${mine.length - 4} more</div>` : '')
    + (r.rooms.length ? '' : '<div class="muted" style="font-weight:600">Private rooms for you and your friends: chat and play each other back and forth. Make one and invite them.</div>')
    + '<div style="margin-top:8px"><button class="small" id="rmNew">+ Make a room</button></div>');
}
$('#roomcard').addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) return enterLounge(b.dataset.rm); if (e.target.closest('#rmNew') || e.target.closest('#rmAll')) return enterLounge(); });

// create form
function paintTourForm() {
  if (!$('#tnTc').options.length) {
    $('#tnTc').innerHTML = $('#tc').innerHTML + '<option value="poll">Players vote…</option>';
    const def = ['180,2', '300,0', '600,0'];
    setHTML($('#tnPollOpts'), [...$('#tc').options].map((o) => `<label><input type="checkbox" value="${o.value}" ${def.includes(o.value) ? 'checked' : ''}>${esc(o.textContent)}</label>`).join(''));
  }
  $('#tnPoll').classList.toggle('hidden', $('#tnTc').value !== 'poll');
  const k = $('#tnKind').value;
  $('#tnGroupOpts').classList.toggle('hidden', k !== 'gko');
  $('#tnSplit').classList.toggle('hidden', $('#tnLen').value !== 'custom' || k !== 'gko');
  $('#tnLen').querySelector('[value="custom"]').disabled = k !== 'gko';
  if (k !== 'gko' && $('#tnLen').value === 'custom') $('#tnLen').value = '1';
  $('#tnMax').querySelectorAll('option').forEach((o) => { o.disabled = k === 'rr' && +o.value > 12; });
  if (k === 'rr' && +$('#tnMax').value > 12) $('#tnMax').value = '12';
  setText($('#tnDesc'), k === 'gko' ? `Players are split into groups of about ${$('#tnSize').value} (seeded by rating), play everyone in their group, and the top ${$('#tnAdv').value === '1' ? 'player' : 'two'} of each group go into a knockout bracket.`
    : k === 'ko' ? 'A seeded bracket: lose and you are out. No byes: if the numbers don\'t fill a bracket (2, 4, 8, 16…), everyone first plays a short qualifying group and the best of them fill it.' : 'Everyone plays everyone once. The table decides the winner (up to 12 players).');
}
['#tnKind', '#tnSize', '#tnAdv', '#tnMax', '#tnTc', '#tnLen'].forEach((id) => $(id).addEventListener('change', paintTourForm));
$('#tourNew').addEventListener('submit', async (e) => {
  e.preventDefault();
  const go = $('#tourNew button[type="submit"], #tourNew button.primary'); if (go && go.disabled) return;
  const toTc = (v) => { const [base, inc] = v.split(',').map(Number); return base ? { base, inc } : null; };
  let poll;
  if ($('#tnTc').value === 'poll') {
    poll = [...$('#tnPollOpts').querySelectorAll('input:checked')].map((x) => toTc(x.value));
    if (poll.length < 2 || poll.length > 5) return setText($('#tnErr'), 'Pick between 2 and 5 time controls for the vote.');
  }
  if (go) go.disabled = true;                              // a double click makes one tournament
  const r = await api('tour_create', { name: $('#tnName').value, tc: poll ? null : toTc($('#tnTc').value), poll,
    startAt: $('#tnStart').value ? new Date($('#tnStart').value).getTime() : null,
    cfg: { kind: $('#tnKind').value, size: $('#tnSize').value, adv: $('#tnAdv').value, gn: $('#tnLen').value === 'custom' ? $('#tnGn').value : $('#tnLen').value, kn: $('#tnLen').value === 'custom' ? $('#tnKn').value : $('#tnLen').value, max: $('#tnMax').value } });
  if (go) go.disabled = false;
  if (!r.ok) return setText($('#tnErr'), r.error || 'Could not create it.');
  setText($('#tnErr'), ''); $('#tnName').value = '';
  enterTours(r.tour.id);
});

// one tournament
const fxScore = (f) => (f.by === 'noshow' && f.res === 'draw' ? '0–0' : f.by === 'bye' ? 'bye' : f.by === 'awarded' || f.by === 'inactive' || f.by === 'noshow' ? (f.res === 'draw' ? '½–½' : f.res === 'a' ? '1–0' : '0–1') : f.score ? `${half(f.score[0])}–${half(f.score[1])}` : f.room ? 'live' : 'vs');
// organizers set results by hand only in "Edit results" mode, so the normal view stays clean
let tourEdit = false;
const fxLive = (f) => !!f.room && !f.res && (!!f.on || !f.wait);   // both players are in; a room with one player in it is still waiting
function fxActions(t, f, next) {
  const me = f.a === user.name || f.b === user.name;
  if (Tour.ready(f) && me) return f.id === next || f.room ? `<button class="small primary" data-tplay="${f.id}">${fxLive(f) ? 'Rejoin' : f.room ? 'Join' : 'Play'}</button>`
    : `<button class="later" data-tplay="${f.id}" title="Your next game is in an earlier round. Play this one now if both of you are ready.">later</button>`;
  if (f.room) return `<button class="small" data-twatch="${f.room}">${f.res ? 'Replay' : 'Watch'}</button>`;
  return '';
}
function fxEdit(t, f, run) {
  if (run && tourEdit && f.res && f.by !== 'bye') return `<div class="fxedit fxdone">${f.res === 'draw' ? '' : `<button class="small" data-trev="${f.id}" data-mode="flip" title="Give the win to the other player">Reverse result</button>`}<button class="small" data-trev="${f.id}" data-mode="undo" title="Take the result back so the match can be played again">Undo result</button></div>`;
  if (!run || !tourEdit || !Tour.ready(f)) return '';
  const draw = f.id[0] === 'g' ? `<button class="small" data-taward="${f.id}" data-res="draw">Draw</button>` : '';
  return `<div class="fxedit"><button class="small" data-taward="${f.id}" data-res="a">${esc(f.a)} wins</button>${draw}<button class="small" data-taward="${f.id}" data-res="b">${esc(f.b)} wins</button></div>`;
}
function fxRow(t, f, run, next) {
  const w = Tour.winnerOf(f), mine = f.a === user.name || f.b === user.name, me = Tour.ready(f) && mine;
  return `<div class="fxr${me && f.id === next ? ' me' : ''}${f.res ? ' done' : ''}">${me && f.id === next ? '<span class="ytag">Your next game</span>' : ''}<span class="fa${w && w === f.a ? ' w' : ''}">${esc(f.a)}</span><span class="fs">${fxScore(f)}</span><span class="fb${w && w === f.b ? ' w' : ''}">${esc(f.b)}</span><span class="fx-act">${fxActions(t, f, next)}</span>${fxEdit(t, f, run)}</div>`;
}
function groupHTML(t, g, run) {
  const rows = Tour.standings(t, g), sp = t.cfg.kind === 'rr' ? { per: 1, extra: 0 } : Tour.qualifySpots(t), adv = sp.per;
  const done = g.fixtures.filter((f) => f.res).length;
  return `<div class="panel"><h2 class="ph"><span>${t.cfg.kind === 'rr' ? 'Table' : (t.cfg.kind === 'ko' ? 'Qualifying group ' : 'Group ') + g.name}</span><span class="muted" style="font-size:.8rem">${done} / ${g.fixtures.length} played</span></h2>
    <table><thead><tr><th>#</th><th>Player</th><th class="r">P</th><th class="r">W</th><th class="r">D</th><th class="r">L</th><th class="r" title="Game points">GP</th><th class="r">Pts</th></tr></thead><tbody>
    ${rows.map((x, i) => `<tr class="${i < adv ? 'q' : i === adv && sp.extra ? 'qmaybe' : ''}" ${i === adv && sp.extra ? 'title="Goes through if among the best at this place"' : ''}><td>${i + 1}</td><td class="pn">${esc(x.name)}${x.name === user.name ? ' <span class="youtag">you</span>' : ''}</td><td class="r">${x.pl}</td><td class="r">${x.w}</td><td class="r">${x.d}</td><td class="r">${x.l}</td><td class="r">${half(x.gp)}</td><td class="r"><b>${half(x.pts)}</b></td></tr>`).join('')}
    </tbody></table><div class="fxl">${fixturesByRound(t, g, run)}</div></div>`;
}
function fixturesByRound(t, g, run) {
  const next = (Tour.myFixtures(t, user.name)[0] || {}).id, rounds = new Map();
  for (const f of g.fixtures) { const r = Tour.roundOf(t, f); if (!rounds.has(r)) rounds.set(r, []); rounds.get(r).push(f); }
  return [...rounds].map(([r, list]) => {
    const left = list.filter((f) => !f.res).length;
    return `<div class="fxround"><span>Round ${r}</span><span class="${left ? '' : 'rdone'}">${left ? `${left} to play` : '✓ done'}</span></div>${list.map((f) => fxRow(t, f, run, next)).join('')}`;
  }).join('');
}
// knockout bracket: rounds as columns joined by connector lines, the winner's path in green, a champion slot at the end
function bracketHTML(t, run) {
  const R = t.ko.rounds, seeds = t.ko.seeds || [], next = (Tour.myFixtures(t, user.name)[0] || {}).id;
  const byes = new Set(R[0].filter((f) => f.by === 'bye').map((f) => f.a || f.b)), real0 = R[0].filter((f) => f.by !== 'bye').length;
  const seed = (n) => { const i = seeds.indexOf(n); return i < 0 ? '' : i + 1; };
  const row = (f, side) => {
    const n = f[side], w = Tour.winnerOf(f);
    if (!n) return `<div class="kp tbd"><span class="sd"></span><span class="nm">${f.by === 'bye' ? 'bye' : 'TBD'}</span><span class="sc"></span></div>`;
    const sc = f.score && f.by !== 'awarded' && f.by !== 'inactive' && f.by !== 'noshow' ? half(f.score[side === 'a' ? 0 : 1]) : w ? (w === n ? '✓' : '') : '';
    const byeTag = byes.has(n) && f.id.startsWith('k2-') ? ' <span class="kbyetag" title="Went straight through the play-in round">bye</span>' : '';
    return `<div class="kp${w ? (w === n ? ' w' : ' l') : ''}"><span class="sd">${seed(n)}</span><span class="nm">${esc(n)}${n === user.name ? ' <span class="youtag">you</span>' : ''}${byeTag}</span><span class="sc">${sc}</span></div>`;
  };
  const foot = (f) => {
    const mine = f.a === user.name || f.b === user.name;
    if (f.by === 'bye') return '<span>Bye: through to the next round</span>';
    if (f.res) return `<span>${f.by === 'awarded' ? 'Set by the organizer' : f.by === 'inactive' ? `${esc(f.res === 'a' ? f.b : f.a)} was inactive` : f.by === 'noshow' ? 'Not played by the deadline' : 'Final score'}</span>${f.room ? `<button class="small" data-twatch="${f.room}">Replay</button>` : ''}`;
    if (!f.a || !f.b) return '<span>Waiting for the winners</span>';
    if (mine) return `<span>${f.held ? 'Missed the deadline: play it, or the organizer decides' : f.id === next ? 'Your next game' : 'Your game'}</span>${fxActions(t, f, next)}`;
    if (f.held && !f.room) return '<span>Not played by the deadline: the organizer decides</span>';
    if (f.room && !fxLive(f)) return `<span>${esc(f.wait.n)} is waiting to play</span>`;
    if (f.room) return '<span class="klive"><i></i>Live</span>' + `<button class="small" data-twatch="${f.room}">Watch</button>`;
    return '<span>Ready to play</span>';
  };
  const cols = R.map((round, r) => {
    const playIn = r === 0 && byes.size > 0;
    const name = playIn ? (real0 === 1 ? 'Play-in game' : 'Play-in round') : Tour.ROUND_NAMES[round.length] || 'Round ' + (r + 1);
    const len = (playIn ? `${byes.size} through on a bye · ` : '') + (round[0] && round[0].fmt ? Tour.lengthText(round[0].fmt.n, true) : '');
    return `<div class="kround${playIn ? ' kplayin' : ''}"><h3>${name}<small>${esc(len)}</small></h3><div class="kmatches">${round.map((f, i) => {
      if (f.by === 'bye') return '<div class="kslot kbye"></div>';     // an empty place: the player is already in the next round
      const live = fxLive(f), me = Tour.ready(f) && (f.a === user.name || f.b === user.name);
      return `<div class="kslot${f.res ? ' won' : ''}"><div class="km${me ? ' me' : ''}${live ? ' live' : ''}${r === R.length - 1 ? ' final' : ''}${r === 1 && [R[0][2 * i], R[0][2 * i + 1]].every((x) => x && x.by === 'bye') ? ' kbyein' : ''}">${row(f, 'a')}${row(f, 'b')}<div class="kfoot">${foot(f)}</div>${fxEdit(t, f, run).replace('fxedit', 'fxedit kedit')}</div></div>`;
    }).join('')}</div></div>`;
  }).join('');
  const champ = `<div class="kround kchampcol"><h3>Champion<small>&nbsp;</small></h3><div class="kmatches"><div class="kslot"><div class="kchamp${t.champion ? ' on' : ''}"><span class="ktrophy">🏆</span><b>${t.champion ? esc(t.champion) : '?'}</b><span>${t.champion ? (t.champion === user.name ? 'That\'s you!' : 'Winner') : 'To be decided'}</span></div></div></div></div>`;
  return `<div class="panel"><h2 class="ph"><span>Knockout</span><span class="muted" style="font-size:.8rem">${R.flat().filter((f) => f.res && f.by !== 'bye').length} / ${R.flat().filter((f) => f.by !== 'bye').length} played</span></h2><div class="kb">${cols}${champ}</div></div>`;
}
function paintTour(t) {
  const mine = t.players.some((p) => p.name === user.name), run = t.by === user.name || tourAdmin;
  const cfg = t.cfg, fmts = [cfg.kind !== 'ko' ? `group matches: ${cfg.gn === 1 ? '1 game' : 'best of ' + cfg.gn}` : '', cfg.kind !== 'rr' ? `knockout: ${cfg.kn === 1 ? '1 game (Armageddon if drawn)' : 'best of ' + cfg.kn}` : ''].filter(Boolean).join(' · ');
  const acts = [];
  if (t.phase === 'signup') {
    acts.push(mine ? '<button data-tact="leave">Leave</button>' : `<button class="primary" data-tact="join" ${t.players.length >= cfg.max ? 'disabled' : ''}>${t.players.length >= cfg.max ? 'Full' : 'Join'}</button>`);
    if (run) acts.push(`<button class="primary" data-tact="start" ${t.players.length < Tour.MIN[cfg.kind] ? `disabled title="Needs ${Tour.MIN[cfg.kind]} players"` : ''}>Start now</button>`);
  }
  if (run && t.phase !== 'done') {
    const same = cfg.kind === 'ko' ? cfg.kn : cfg.kind === 'rr' ? cfg.gn : cfg.gn === cfg.kn ? cfg.gn : 0;
    acts.push(`<label class="tlen">Match length <select data-tlen>${same ? '' : '<option value="" selected disabled>Mixed</option>'}${[1, 3, 5].map((n) => `<option value="${n}"${n === same ? ' selected' : ''}>${n === 1 ? '1 game' : 'Best of ' + n}</option>`).join('')}</select></label>`);
  }
  if (run && (t.phase === 'groups' || t.phase === 'ko')) acts.push('<button data-tact="add" title="Add a player after the start">Add player</button>');
  if (run && (t.phase === 'groups' || t.phase === 'ko' || t.phase === 'done')) acts.push(`<button data-tact="edit" class="${tourEdit ? 'on' : ''}" title="Set results by hand, for no-shows">${tourEdit ? 'Done editing' : 'Edit results'}</button>`);
  acts.push('<button data-tact="link">Copy link</button>');
  if (run && (t.phase === 'signup' || t.phase === 'done' || tourAdmin)) acts.push('<button class="danger tvdel" data-tact="delete">Delete</button>');
  setHTML($('#tvHead'), `<div class="tvtop"><h1 class="ptitle">${esc(t.name)}</h1><span class="tbadge ${t.phase}">${t.phase === 'groups' && t.cfg.kind === 'ko' ? 'Qualifying' : PHASE[t.phase]}</span></div>
    <div class="muted" style="font-weight:600">${tourKindLine(t)} · ${fmts} · ${t.players.length}${t.phase === 'signup' ? ' / ' + cfg.max : ''} players · organized by ${esc(t.by)}</div>
    ${t.champion ? `<div class="tchamp">${Pals.svg('champ', 64)}<span>Champion: <b>${esc(t.champion)}</b></span></div>` : ''}
    ${t.phase === 'signup' && t.startAt ? `<div style="font-weight:700">⏰ Starts ${countdownHTML(t.startAt)} <span class="muted">(${new Date(t.startAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })})</span></div>` : ''}
    <div class="tvacts">${acts.join('')}</div><div id="tvErr" role="alert" style="color:var(--bad);font-weight:600"></div>`);
  if (t.champion) celebrate(t.id);
  t.players.forEach((p) => knownName(p.name));
  const live = Tour.allFixtures(t).filter(fxLive);
  setHTML($('#tvLive'), live.length ? `<div class="panel tlive"><b>Live now</b>${live.map((f) => `<span class="lv"><span class="dotlive"></span>${esc(f.a)} vs ${esc(f.b)} <span class="muted">· ${esc(Tour.stageOf(t, f))}</span><button class="small" data-twatch="${f.room}">${f.a === user.name || f.b === user.name ? 'Rejoin' : 'Watch'}</button></span>`).join('')}</div>` : '');
  const next = Tour.myFixtures(t, user.name);
  const dueSafe = (f) => !!((f.ok && f.ok[user.name]) || (f.wait && f.wait.n === user.name));
  const dueLine = (f) => { const d = tourDues[f.id]; return d ? ` · <span class="${dueSafe(f) ? 'muted' : 'tdue'}">Play it by ${esc(fmtDue(d))} (${countdownHTML(d)})${dueSafe(f) ? '' : ': press I\'ll play or open it, or you get a strike'}.</span>` : ''; };
  const waiting = (f) => f.wait && f.wait.n !== user.name && Date.now() - f.wait.ts < 20 * 60e3;
  setHTML($('#tvMine'), next.slice(0, 1).map((f) => `<div class="banner${waiting(f) ? ' twait' : ''}"><span>${waiting(f) ? `🔔 <b>${esc(f.wait.n)}</b> is waiting for you in the game room (${esc(agoText(f.wait.ts))}) · ` : 'Your next game: '}<b>vs ${esc(f.a === user.name ? f.b : f.a)}</b> · ${esc(Tour.stageOf(t, f))}${f.id[0] === 'g' ? ` · round ${Tour.roundOf(t, f)}` : ''}${next.length > 1 ? ` <span class="muted">(${next.length - 1} more after this)</span>` : ''}${dueLine(f)}</span><span>${tourDues[f.id] && !dueSafe(f) ? `<button class="small" data-tok="${f.id}">I'll play</button> ` : ''}<button class="primary small" data-tplay="${f.id}">${waiting(f) ? 'Join now' : fxLive(f) ? 'Rejoin' : f.room ? 'Join' : 'Play now'}</button></span></div>`).join('')); tickCountdowns();
  let body = '';
  if (t.poll) {
    const c = Tour.pollCounts(t), total = c.reduce((a, b) => a + b, 0), my = t.poll.votes[user.name], open = t.poll.chosen == null && t.phase === 'signup';
    body += `<div class="panel"><h2 class="ph"><span>${open ? 'Vote: time control' : 'Time control, chosen by vote'}</span><span class="muted" style="font-size:.8rem">${total} vote${total === 1 ? '' : 's'}</span></h2><div class="tpoll">
      ${t.poll.options.map((tc, i) => `<button class="tpo${my === i ? ' mine' : ''}${t.poll.chosen === i ? ' won' : ''}" data-tvote="${i}" ${open && mine ? '' : 'disabled'}><i style="width:${total ? Math.round((c[i] / total) * 100) : 0}%"></i><span>${tcLabel(tc)} · ${CAT_NAME[catOfTc(tc)] || ''}${my === i ? ' · your vote' : ''}${t.poll.chosen === i ? ' 🏆' : ''}</span><span>${c[i]}</span></button>`).join('')}
      </div><div class="muted" style="font-size:.85rem;font-weight:600;margin-top:8px">${!open ? `${tcLabel(t.tc)} won the vote.` : mine ? 'Tap to vote; you can change it until the tournament starts. Most votes wins (a tie goes to the first listed).' : 'Join the tournament to vote.'}</div></div>`;
  }
  if (t.phase === 'signup') body += `<div class="panel"><h2 class="ph">Players</h2>${t.players.length ? `<div class="tplayers">${t.players.map((p) => `<div><span>${esc(p.name)}</span><span class="muted">${p.elo}</span></div>`).join('')}</div>` : '<div class="muted">Nobody has joined yet.</div>'}
    <div class="muted" style="font-size:.85rem;font-weight:600;margin-top:10px">${t.startAt ? `It starts by itself on ${new Date(t.startAt).toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' })} if at least ${Tour.MIN[cfg.kind]} players are in.${run ? ' You can also start it earlier. Seeding goes by rating.' : ''}` : run ? `Start it when everyone is in (at least ${Tour.MIN[cfg.kind]} players). Seeding goes by rating.` : 'The organizer starts it when everyone is in.'} Each match has a deadline (a day): press I'll play or play it in time, or you get a strike. 3 strikes and you can't join tournaments for a week.</div></div>`;
  if (t.ko) body += bracketHTML(t, run);
  const quali = t.groups && t.cfg.kind !== 'rr' ? (() => {
    const { P, per, extra } = Tour.qualifySpots(t), place = ['winner', 'runner-up', 'third-placed player', 'fourth-placed player'];
    const rnd = Tour.ROUND_NAMES[P / 2] || 'the knockout';
    const top = per ? `the top ${per === 1 ? 'player' : per} of each group` : '';
    const best = extra ? `the ${extra === 1 ? 'best' : extra + ' best'} ${place[per] || 'next-placed player'}${extra === 1 ? '' : 's'}` : '';
    return `<div class="banner tqinfo"><span>${t.ko ? '' : `${t.cfg.kind === 'ko' ? 'Qualifying groups (so nobody gets a bye). ' : ''}`}<b>${P}</b> go through to ${t.ko ? 'the knockout' : 'the ' + rnd.toLowerCase()}: ${[top, best].filter(Boolean).join(' and ')}${extra ? ', by points per game' : ''}.</span></div>`;
  })() : '';
  if (t.groups) body += `${t.ko ? '<h2 class="ph" style="margin:6px 0 0">' + (t.cfg.kind === 'ko' ? 'Qualifying groups' : 'Group stage') + '</h2>' : ''}${quali}<div class="tgroups">${t.groups.map((g) => groupHTML(t, g, run)).join('')}</div>`;
  setHTML($('#tvBody'), body);
}
async function tourPlay(id, fx) {
  if (tourBusy) return;
  tourBusy = true;
  const r = await api('tour_play', { id, fx });
  tourBusy = false;
  if (!r.ok) { const el = view === 'tours' ? $('#tvErr') : $('#err'); if (el) el.textContent = r.error || 'Could not open the match.'; if (view === 'lobby') pollLobby(true); return; }
  enterGame(r.code);
}
$('#tours').addEventListener('change', async (e) => {
  const sel = e.target.closest('[data-tlen]'); if (!sel || !tourId) return;
  const n = +sel.value, started = !/Sign-ups/.test($('#tvHead').textContent);
  if (started && !confirm(`Switch to ${n === 1 ? '1 game' : 'best of ' + n} per pairing? It applies to every game that hasn't started yet; games already being played keep their length.`)) return loadTours();
  const r = await api('tour_length', { id: tourId, gn: n, kn: n });
  if (!r.ok) setText($('#tvErr'), r.error || 'Could not change it.');
  loadTours();
});
$('#tours').addEventListener('click', async (e) => {
  if (e.target.closest('[data-tretry]')) return loadTours();
  const ok = e.target.closest('[data-tok]');
  if (ok && tourId) { ok.disabled = true; const r = await api('tour_ok', { id: tourId, fx: ok.dataset.tok }); if (r.ok) paintTour(r.tour); else { ok.disabled = false; setText($('#tvErr'), r.error || 'Could not save that.'); } return; }
  const v = e.target.closest('[data-tvote]');
  if (v && !v.disabled && tourId) { const r = await api('tour_vote', { id: tourId, i: +v.dataset.tvote }); if (r.ok) { paintTour(r.tour); loadTours(); } else setText($('#tvErr'), r.error || 'Could not vote.'); return; }
  const b = e.target.closest('[data-tplay], [data-twatch], [data-taward], [data-trev], [data-tact]');
  if (!b || b.disabled || !tourId) return;
  const id = tourId, err = (r) => { if (!r.ok) setText($('#tvErr'), r.error || 'Something went wrong.'); };
  if (b.dataset.tplay) return tourPlay(id, b.dataset.tplay);
  if (b.dataset.twatch) { const r = await api('join', { code: b.dataset.twatch }); return r.ok ? enterGame(r.code, r.snap) : err(r); }
  if (b.dataset.trev) {
    const undo = b.dataset.mode === 'undo';
    if (!confirm(undo ? 'Take this result back? The match goes back to "not played" and can be played or set again.' : 'Reverse this result? The other player gets the win, and everything that followed from it is redrawn.')) return;
    const r = await api('tour_reverse', { id, fx: b.dataset.trev, mode: b.dataset.mode }); err(r); if (r.ok) { paintTour(r.tour); loadTours(); } return;
  }
  if (b.dataset.taward) {
    if (!confirm(`Set this result by hand? ${b.textContent}.`)) return;
    const r = await api('tour_award', { id, fx: b.dataset.taward, res: b.dataset.res }); err(r); if (r.ok) { paintTour(r.tour); loadTours(); } return;
  }
  const a = b.dataset.tact;
  if (a === 'edit') { tourEdit = !tourEdit; return loadTours(); }
  if (a === 'add') { const n = (prompt('Username to add to this tournament:') || '').trim(); if (!n) return; const r = await api('tour_add', { id, name: n }); err(r); if (r.ok) { paintTour(r.tour); loadTours(); } return; }
  if (a === 'link') return copy(location.origin + '/?tour=' + id, '[data-tact="link"]');
  if (a === 'delete') { if (!confirm('Delete this tournament for everyone?')) return; const r = await api('tour_delete', { id }); return r.ok ? enterTours() : err(r); }
  if (a === 'start' && !confirm('Start the tournament now? Sign-ups close and the draw is made.')) return;
  b.disabled = true;
  const r = await api('tour_' + a, { id });
  err(r); if (r.ok) { paintTour(r.tour); loadTours(); } else b.disabled = false;
});
// lobby: tournament matches waiting for me
let tourBanSig = '';
// tournaments open for sign-ups: an invitation on the main page until you join or dismiss it (per device)
const tourHidden = (() => { try { return new Set(JSON.parse(localStorage.getItem('chess:tourHidden')) || []); } catch { return new Set(); } })();
let tourLastNext = [], tourLastOpen = [];
function renderTourNext(list, open = []) {
  tourLastNext = list; tourLastOpen = open;
  open = open.filter((x) => !tourHidden.has(x.id) && !(/^World Championship Candidates/.test(x.name) && !$('#wcBanner').classList.contains('hidden')));
  const sig = JSON.stringify([list, open, TSTRIKE, Math.floor(Date.now() / 60e3)]);   // the minute: the time left moves on
  if (sig === tourBanSig) return;
  tourBanSig = sig;
  setHTML($('#tourBanners'), list.map((x) => `<div class="banner${x.wait ? ' twait' : ''}"><span>🏆 <b>${esc(x.name)}</b> · ${esc(x.stage)}: ${x.wait ? `<b>${esc(x.opp)}</b> is waiting for you in the game room (${esc(agoText(x.wait))})` : `your next match vs <b>${esc(x.opp)}</b> is ready`}.${x.due ? ` <span class="${x.safe ? 'muted' : 'tdue'}">Play it by ${esc(fmtDue(x.due))} (${countdownHTML(x.due)})${x.safe ? '' : ': press I\'ll play or open it, or you get a strike'}.</span>` : ''}</span>
    <span>${x.due && !x.safe ? `<button class="small" data-tbok="${esc(x.id)}" data-fx="${esc(x.fx)}">I'll play</button> ` : ''}<button class="primary small" data-tbplay="${esc(x.id)}" data-fx="${esc(x.fx)}">${x.room ? (x.on ? 'Rejoin' : 'Join') : 'Play now'}</button> <button class="small" data-tbopen="${esc(x.id)}">Tournament</button></span></div>`).join('') + open.map((x) => `<div class="banner tinvite"><span>🏆 You're invited: <b>${esc(x.name)}</b> · ${esc(Tour.KINDS[x.kind] || '')} · ${x.poll ? 'vote on the time control' : tcLabel(x.tc)} · ${x.n} / ${x.max} signed up${x.startAt ? ` · starts ${countdownHTML(x.startAt)}` : ''}</span>
    <span><button class="primary small" data-tbjoin="${esc(x.id)}">Join</button> <button class="small" data-tbopen="${esc(x.id)}">Details</button> <button class="small" data-tbhide="${esc(x.id)}">Not now</button></span></div>`).join('')
    + (TSTRIKE.n ? `<div class="banner"><span>⚠ ${TSTRIKE.ban ? `You missed ${TSTRIKE.n} tournament matches: you can't join tournaments until ${esc(fmtDue(TSTRIKE.ban))}.` : `You have ${TSTRIKE.n} tournament strike${TSTRIKE.n === 1 ? '' : 's'} for missed matches. At 3 you can't join tournaments for a week. Strikes clear after 30 days.`}</span></div>` : '')); tickCountdowns();
}
const agoText = (ts) => { const s = Math.max(0, Math.round((Date.now() - ts) / 1000)); return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`; };
// main page: the server's best matchups (not about you: the same for everyone), refreshed at most once a minute
let rvwAt = 0;
function loadRvWatch() {
  if (Date.now() - rvwAt < 60e3) return;
  rvwAt = Date.now();
  api('rivalry_community', { all: true }).then((r) => {
    if (!r.ok || view !== 'lobby') { if (!r.ok) rvwAt = 0; return; }
    const list = [r.featured, ...(r.picks || [])].filter(Boolean).slice(0, 3);
    $('#rvwatch').classList.toggle('hidden', !list.length);
    setHTML($('#rvwlist'), list.map((p) => `<div class="rvw" role="link" tabindex="0" data-rvwpub="${esc(p.a)}~${esc(p.b)}">
      <div class="rvwm"><span class="rvwp">${rvCircle(p.a, 'a')}<b>${esc(p.a)}</b></span><span class="n">${rvScoreSpans(p.aw, p.bw)}</span><span class="rvwp r"><b>${esc(p.b)}</b>${rvCircle(p.b, 'b')}</span></div>
      <div class="rvwy"><span class="cmk k-${esc(p.kind)}">${RV_KIND[p.kind] || ''}</span> ${esc(p.why)}${p.d ? ` · ${p.d} draw${p.d === 1 ? '' : 's'}` : ''}</div></div>`).join(''));
  });
}
$('#rvwAll').onclick = () => enterRivals();
$('#rvwlist').addEventListener('click', (e) => { const x = e.target.closest('[data-rvwpub]'); if (!x) return; const [a, b] = x.dataset.rvwpub.split('~'); enterRivals(null, { a, b }); });
$('#rvwlist').addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; const x = e.target.closest('[data-rvwpub]'); if (!x) return; const [a, b] = x.dataset.rvwpub.split('~'); enterRivals(null, { a, b }); });
// ---------- fair play tribunal (main page): the open cases, the vote, the discussion and the appeal ----------
let fpAt = 0, fpOpen = null;
const fpWhen = (t) => { const h = Math.max(0, Math.round((t - Date.now()) / 3600e3)); return h < 1 ? 'less than an hour left' : `${h} h left`; };
function fpCaseHTML(c) {
  const live = c.status === 'poll' ? c : c.status === 'appeal' ? { poll: c.appeal.poll, mine: c.appeal.mine, ends: c.appeal.ends } : null;
  const opts = c.status === 'appeal' ? [{ key: 'uphold', label: 'Uphold the punishment' }, { key: 'overturn', label: 'Overturn it' }] : c.options;
  const tot = (live ? live.poll : c.poll).total || 0, cnt = (live ? live.poll : c.poll).counts;
  const me = user && user.name.toLowerCase() === c.name.toLowerCase();
  const head = c.status === 'poll' ? `What punishment should ${esc(c.name)} receive?` : c.status === 'appeal' ? `Appeal: should ${esc(c.name)}'s punishment stand?` : c.result && c.result.key === 'dismissed' ? `${esc(c.name)}: dismissed by an admin` : `${esc(c.name)}: ${esc((c.options.find((o) => o.key === (c.result && c.result.key)) || { label: 'closed' }).label)}${c.appeal && c.appeal.result && c.appeal.result.overturned ? ' (overturned on appeal)' : ''}`;
  return `<div class="fpc" data-fpcase="${esc(c.id)}"><h3>${head}</h3>
    <div class="fpm">${c.manual ? 'Flagged by an admin' : `Engine check, ${Math.round(c.conf * 100)}% sure`}${c.evidence.n ? ` · ${c.evidence.match}% engine moves, ${c.evidence.acpl} average loss over ${c.evidence.n} moves` : ''}${live ? ` · ${fpWhen(live.ends || c.pollEnds)}` : ''} ${c.game ? ` · <button class="small" data-fpgame="${esc(c.game)}">View game</button>` : ''}</div>${c.evidence.reasons && c.evidence.reasons.length ? `<details class="fpm"><summary>Why was this flagged?</summary>${c.evidence.reasons.map((x) => `<div>${esc(x)}</div>`).join('')}</details>` : ''}
    ${live ? `<div class="fpopts">${opts.map((o) => `<button data-fpvote="${esc(o.key)}" class="${live.mine === o.key ? 'on' : ''}" ${me ? 'disabled' : ''}><i style="width:${tot ? Math.round(100 * cnt[o.key] / tot) : 0}%"></i><span>${esc(o.label)}</span><span>${cnt[o.key]}</span></button>`).join('')}</div><div class="fpm">${tot} vote${tot === 1 ? '' : 's'}${me ? ' · you cannot vote on your own case' : ''}</div>` : ''}
    ${curAdmin && live ? `<div class="fpf"><button class="small primary" data-fpapply type="button">Apply the result now</button></div>` : ''}
    ${c.appeal ? `<p class="fpm">Appeal from ${esc(c.name)}: ${esc(c.appeal.text)}</p>` : ''}
    <div class="fpcm">${c.comments.map((m) => `<p><b class="${m.accused ? 'acc' : ''}">${esc(m.name)}</b> ${esc(m.text)}</p>`).join('') || '<span class="muted">No comments yet.</span>'}</div>
    ${c.status !== 'closed' ? `<form class="fpf" data-fpcomment><input maxlength="300" placeholder="Say your piece…" aria-label="Comment"><button class="small" type="submit">Post</button></form>` : ''}
    ${c.canAppeal ? `<form class="fpf" data-fpappeal><input maxlength="400" placeholder="Why should this be overturned?" aria-label="Appeal"><button class="small primary" type="submit">Appeal</button></form>` : ''}</div>`;
}
async function loadFair(force) {
  if (offFeat('fair')) return applyOff();
  if (!force && Date.now() - fpAt < 20e3) return;
  fpAt = Date.now();
  const r = await api('fair_cases');
  if (!r.ok || view !== 'lobby') return;
  fpOpen = r.cases;
  $('#fpcard').classList.toggle('hidden', !r.cases.length);
  if (!(document.activeElement && document.activeElement.tagName === 'INPUT' && document.activeElement.closest('#fpbody'))) setHTML($('#fpbody'), r.cases.map(fpCaseHTML).join(''));
}
$('#fpbody').addEventListener('click', async (e) => {
  const c = e.target.closest('[data-fpcase]'); if (!c) return;
  const id = c.dataset.fpcase, v = e.target.closest('[data-fpvote]'), g = e.target.closest('[data-fpgame]');
  if (g) return enterArchive(g.dataset.fpgame);
  const ap = e.target.closest('[data-fpapply]');
  if (ap) { if (!confirm('End the vote now and apply the result? The community choice (with the usual vote minimums) takes effect immediately.')) return; const r = await api('admin_fair_apply', { id }); if (!r.ok) return dmgNote(r.error || 'Could not apply it.'); return loadFair(true); }
  if (v) { const r = await api('fair_vote', { id, opt: v.dataset.fpvote }); if (!r.ok) return dmgNote(r.error || 'Could not vote.'); loadFair(true); }
});
$('#fpbody').addEventListener('submit', async (e) => {
  e.preventDefault();
  const c = e.target.closest('[data-fpcase]'), id = c.dataset.fpcase, inp = e.target.querySelector('input'), text = inp.value;
  const r = await api(e.target.hasAttribute('data-fpappeal') ? 'fair_appeal' : 'fair_comment', { id, text });
  if (!r.ok) return dmgNote(r.error || 'Could not send that.');
  inp.value = ''; inp.blur(); loadFair(true);
});
// ---------- The Damage Report (main page) ----------
var DMG = { hide: false, out: false, at: 0, rows: [], i: 0, paused: false, hover: false, until: 0, share: '1', timer: null, sig: '', fmt: 'portrait', cur: null, busy: false };
const dmgReduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const dmgAgo = (ts) => { const s = Math.max(0, Math.round((Date.now() - ts) / 1000)); return s < 90 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };
const DMG_SCOPE = { today: 'Worst of today', week: 'Worst of the week', earlier: 'Worst on record' };
function dmgNote(t) {
  let n = $('#dmgNote'); if (!n) { n = document.createElement('div'); n.id = 'dmgNote'; n.setAttribute('role', 'status'); document.body.appendChild(n); }
  n.textContent = t; clearTimeout(n._t); n._t = setTimeout(() => n.remove(), 2600);
}
function dmgCardHTML(r, big, scope) {
  const cb = r.kind === 'comeback', win = r.result;
  const p = (c) => { const nm = c === 'w' ? r.w : r.b, el = c === 'w' ? r.rw : r.rb; return `<div class="dmgp${win === c ? ' win' : ''}">${rvCircle(nm, c === 'w' ? 'a' : 'b')}<b>${esc(nm)}</b><small>${el}</small><span class="res">${win === c ? '1' : '0'}</span></div>`; };
  const stamp = r.band === 'complete' && !r.prov ? `<span class="dmgstamp" aria-hidden="true">${(r.id.charCodeAt(0) + r.moves) % 2 ? 'FINISHED' : 'NO SURVIVORS'}</span>` : '';
  const sc = cb ? `<div class="dmgsc cb"><b aria-hidden="true">↺</b><small>Comeback</small></div>` : `<div class="dmgsc"><b>${r.score}</b><small>${esc(r.label)}</small></div>`;
  const tag = cb ? 'Comeback' : r.label;
  return `<article class="dmgcd ${cb ? 'b-comeback' : 'b-' + esc(r.band)}${big ? ' dmgbig' : ''}" aria-label="${esc(r.w)} against ${esc(r.b)}: ${cb ? 'comeback' : 'domination score ' + r.score}">
    <div class="dmgtop"><span class="dmgtag">${esc(tag)}</span><span>${esc(scope || dmgAgo(r.at))}</span>${r.prov ? '<span class="dmgprov" title="Still being analysed">live estimate</span>' : ''}</div>
    <div class="dmgmain"><div class="dmgwho">${p('w')}${p('b')}</div>${sc}</div>
    <p class="dmgln">${esc(r.line || '')}</p>
    <div class="dmgdt">${esc(r.headline || r.detail || '')}${scope ? ` · ${esc(dmgAgo(r.at))}` : ''}</div>
    ${stamp}
    <div class="dmgact"><button class="primary small" data-dmgview="${esc(r.id)}">View the damage</button><button class="small" data-dmgshare="${esc(r.id)}">Share</button></div>
  </article>`;
}
function dmgRender(d) {
  const body = $('#dmgbody');
  DMG.rows = [d.headline, ...(d.strip || [])].filter(Boolean);
  if (!d.headline) {
    setHTML(body, `<div class="dmgempty${d.pending ? '' : ' none'}"><b>Nobody has been humiliated yet.</b>${d.pending ? `${d.pending} game${d.pending === 1 ? ' is' : 's are'} being looked at.` : 'Win a game by a mile and you will be the first.'}</div>`);
    DMG.sig = ''; stopDmgTimer(); return;
  }
  const strip = d.strip || [];
  const sig = JSON.stringify([d.headline.id, d.headline.line, d.headline.score, strip.map((x) => [x.id, x.line, x.score, x.prov])]);
  if (sig === DMG.sig) return;
  DMG.sig = sig;
  const keep = $('#dmgstrip') ? $('#dmgstrip').scrollLeft : 0;
  setHTML(body, `${dmgCardHTML(d.headline, true, DMG_SCOPE[d.scope] || '')}
    ${strip.length ? `<div id="dmgstripw"><div id="dmgstrip" tabindex="0" role="group" aria-roledescription="carousel" aria-label="More damage. Left and right arrows move through the cards.">${strip.map((x) => dmgCardHTML(x, false)).join('')}</div>
      <div class="dmgnav"><div class="dmgdots" role="tablist" aria-label="Cards">${strip.map((x, i) => `<button type="button" data-dmgdot="${i}" aria-label="Card ${i + 1} of ${strip.length}"${i === 0 ? ' class="on"' : ''}></button>`).join('')}</div>
      <button class="small" id="dmgPause" aria-pressed="${DMG.paused}">${DMG.paused ? 'Play' : 'Pause'}</button></div></div>` : ''}`);
  const st = $('#dmgstrip'); if (st) { st.scrollLeft = keep; DMG.i = 0; }
  startDmgTimer();
}
function dmgPrefs(u) {
  if (!u) return;
  DMG.hide = !!u.dmgHide; DMG.out = !!u.dmgOut;
  $('#dmgcard').classList.toggle('hidden', DMG.hide || DMG.off || (!DMG.rows.length && !DMG.loaded));
}
async function loadDamage(force) {
  if (offFeat('dmg')) { stopDmgTimer(); return applyOff(); }
  if (DMG.hide || (DMG.off && Date.now() - DMG.at < 45e3)) { $('#dmgcard').classList.add('hidden'); stopDmgTimer(); return; }
  if (!force && Date.now() - DMG.at < 45e3) return;
  if (DMG.busy) return; DMG.busy = true; DMG.at = Date.now();
  if (!DMG.loaded && !DMG.off) $('#dmgcard').classList.remove('hidden');
  const r = await api('damage_feed');
  DMG.busy = false;
  if (view !== 'lobby') return;
  if (!r.ok) { DMG.at = 0; if (!DMG.loaded) $('#dmgcard').classList.add('hidden'); return; }
  DMG.loaded = true; DMG.share = r.share || '1'; DMG.out = !!r.optOut;
  DMG.off = !!r.off;
  if (r.off) { DMG.rows = []; $('#dmgcard').classList.add('hidden'); stopDmgTimer(); return; }
  if (r.hide) { DMG.hide = true; $('#dmgcard').classList.add('hidden'); stopDmgTimer(); return; }
  $('#dmgcard').classList.remove('hidden');
  dmgRender(r);
}
// the strip drifts along slowly; it stops for hover, focus, a touch, a hidden tab, reduced motion or the Pause button
function dmgGo(i, smooth = true) {
  const st = $('#dmgstrip'); if (!st) return;
  const items = [...st.children]; if (!items.length) return;
  DMG.i = (i + items.length) % items.length;
  const x = items[DMG.i].offsetLeft - items[0].offsetLeft;
  st.scrollTo({ left: x, behavior: smooth && !dmgReduced() ? 'smooth' : 'auto' });
  dmgDots();
}
function dmgDots() { document.querySelectorAll('[data-dmgdot]').forEach((b, k) => b.classList.toggle('on', k === DMG.i)); }
function startDmgTimer() { stopDmgTimer(); if (dmgReduced()) return; DMG.timer = setInterval(() => { if (DMG.paused || DMG.hover || document.hidden || view !== 'lobby' || Date.now() < DMG.until || !$('#dmgstrip')) return; dmgGo(DMG.i + 1); }, 6500); }
function stopDmgTimer() { clearInterval(DMG.timer); DMG.timer = null; }
function dmgTouched() { DMG.until = Date.now() + 12000; }
document.addEventListener('pointerover', (e) => { if (e.target.closest && e.target.closest('#dmgstripw')) DMG.hover = true; });
document.addEventListener('pointerout', (e) => { if (e.target.closest && e.target.closest('#dmgstripw') && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('#dmgstripw'))) DMG.hover = false; });
document.addEventListener('focusin', (e) => { if (e.target.closest && e.target.closest('#dmgstripw')) dmgTouched(); });
document.addEventListener('touchstart', (e) => { if (e.target.closest && e.target.closest('#dmgstripw')) dmgTouched(); }, { passive: true });
document.addEventListener('scroll', (e) => {
  const st = $('#dmgstrip'); if (!st || e.target !== st) return;
  clearTimeout(st._t); st._t = setTimeout(() => {
    const items = [...st.children]; let best = 0, bd = 1e9;
    items.forEach((it, k) => { const d = Math.abs(it.offsetLeft - items[0].offsetLeft - st.scrollLeft); if (d < bd) { bd = d; best = k; } });
    if (best !== DMG.i) { DMG.i = best; dmgDots(); }
  }, 80);
}, true);
document.addEventListener('keydown', (e) => {
  const st = $('#dmgstrip');
  if (st && e.target === st && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); dmgTouched(); dmgGo(DMG.i + (e.key === 'ArrowRight' ? 1 : -1)); }
});
$('#dmgbody').addEventListener('click', (e) => {
  const v = e.target.closest('[data-dmgview]'), s = e.target.closest('[data-dmgshare]'), d = e.target.closest('[data-dmgdot]'), p = e.target.closest('#dmgPause');
  if (v) openDmgReport(v.dataset.dmgview);
  else if (s) openDmgShare(s.dataset.dmgshare);
  else if (d) { dmgTouched(); dmgGo(+d.dataset.dmgdot); }
  else if (p) { DMG.paused = !DMG.paused; p.textContent = DMG.paused ? 'Play' : 'Pause'; p.setAttribute('aria-pressed', DMG.paused); }
});
// hide or show it: saved to the account, so it follows the player to every device
async function setDmgHidden(hide) {
  DMG.hide = hide;
  $('#dmgcard').classList.toggle('hidden', hide);
  if (hide) stopDmgTimer();
  const t = $('#dmgShowToggle'); if (t) t.checked = !hide;
  dmgNote(hide ? 'Damage Report hidden. Shift+D brings it back.' : 'Damage Report is back.');
  const r = await api('damage_prefs', { hide });
  if (!r.ok) { DMG.hide = !hide; $('#dmgcard').classList.toggle('hidden', !DMG.hide && !DMG.loaded); dmgNote('Could not save that. Try again.'); return; }
  if (!hide) loadDamage(true);
}
$('#dmgHide').onclick = () => setDmgHidden(true);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'D' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const t = e.target, tag = t && t.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
  if (view !== 'lobby' || !user) return;
  e.preventDefault(); setDmgHidden(!DMG.hide);
});
// settings
$('#dmgShowToggle').addEventListener('change', (e) => setDmgHidden(!e.target.checked));
$('#dmgOutToggle').addEventListener('change', async (e) => {
  const r = await api('damage_prefs', { optOut: !e.target.checked });
  if (!r.ok) { e.target.checked = !e.target.checked; return; }
  DMG.out = !e.target.checked; DMG.at = 0;
  dmgNote(DMG.out ? 'Your games will not be featured.' : 'Your games can be featured again.');
});
// the report: the card again, then 3 to 5 key moments, then the replay
function openDmgReport(id) {
  const r = DMG.rows.find((x) => x.id === id); if (!r) return enterArchive(id);
  DMG.rep = r;
  const hl = (r.hl || []).slice(0, 5);
  setHTML($('#dmgRepBody'), `${dmgCardHTML(r, false).replace(/<div class="dmgact">[\s\S]*?<\/div>\s*<\/article>/, '</article>')}
    ${hl.length ? `<div class="label" style="margin-top:0">Key moments</div><ul class="dmghl">${hl.map((h) => `<li><button type="button" class="dmghb" data-ply="${h.ply != null ? h.ply : 2 * h.move}" title="Watch this moment in the replay"><b>Move ${h.move}</b><span>${esc(h.text)}</span>${h.kind === 'blunder' ? '<i class="mk bl">??</i>' : h.kind === 'brilliant' ? '<i class="mk br">!!</i>' : h.kind === 'missed' ? '<i class="mk ms">?</i>' : ''}</button></li>`).join('')}</ul>` : ''}`);
  $('#dmgRep').classList.remove('hidden'); $('#dmgRepWatch').focus();
}
const closeDmgReport = () => $('#dmgRep').classList.add('hidden');
$('#dmgRepClose').onclick = closeDmgReport;
$('#dmgRep').addEventListener('click', (e) => { if (e.target.id === 'dmgRep') closeDmgReport(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#dmgRep').classList.contains('hidden')) closeDmgReport(); });
$('#dmgRepBody').addEventListener('click', (e) => { const b = e.target.closest('.dmghb'); if (!b) return; closeDmgReport(); enterArchive(DMG.rep.id, { analyze: true, at: +b.dataset.ply, note: b.querySelector('span').textContent }); });   // opens the replay at that moment with the move badges (blunder, brilliant...) on
$('#dmgRepWatch').onclick = () => { closeDmgReport(); enterArchive(DMG.rep.id); };
$('#dmgRepShare').onclick = () => { closeDmgReport(); openDmgShare(DMG.rep.id); };
// share
const dmgImg = (id, fmt, dl) => `/api?r=damage_img&fmt=${fmt}&s=${encodeURIComponent(DMG.share)}&id=${encodeURIComponent(id)}${dl ? '&dl=1' : ''}`;
const dmgLink = (id) => `${location.origin}/d/${DMG.share && DMG.share !== '1' ? DMG.share + '.' : ''}${encodeURIComponent(id)}`;
function dmgPaintShare() {
  const id = DMG.cur; if (!id) return;
  const pv = $('#dmgPv'); pv.src = dmgImg(id, DMG.fmt);
    document.querySelectorAll('[data-dfmt]').forEach((b) => b.classList.toggle('on', b.dataset.dfmt === DMG.fmt));
}
function openDmgShare(id) { DMG.cur = id; $('#dmgShareMsg').textContent = ''; $('#dmgModal').classList.remove('hidden'); dmgPaintShare(); $('#dmgModalDone').focus(); }
function closeDmgShare() { $('#dmgModal').classList.add('hidden'); $('#dmgPv').removeAttribute('src'); }
$('#dmgModalDone').onclick = closeDmgShare;
$('#dmgModal').addEventListener('click', (e) => { if (e.target.id === 'dmgModal') closeDmgShare(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#dmgModal').classList.contains('hidden')) closeDmgShare(); });
$('#dmgModal').addEventListener('click', (e) => { const b = e.target.closest('[data-dfmt]'); if (b) { DMG.fmt = b.dataset.dfmt; dmgPaintShare(); } });
$('#dmgDl').onclick = () => { const a = document.createElement('a'); a.href = dmgImg(DMG.cur, DMG.fmt, true); a.download = ''; document.body.appendChild(a); a.click(); a.remove(); };
$('#dmgCopyLink').onclick = async () => {
  try { await navigator.clipboard.writeText(dmgLink(DMG.cur)); $('#dmgShareMsg').textContent = 'Link copied.'; } catch { $('#dmgShareMsg').textContent = dmgLink(DMG.cur); }
};
$('#dmgCopyImg').onclick = async () => {
  const msg = $('#dmgShareMsg');
  try {
    if (!window.ClipboardItem || !navigator.clipboard.write) throw new Error('no');
    const item = new ClipboardItem({ 'image/png': fetch(dmgImg(DMG.cur, DMG.fmt)).then((r) => { if (!r.ok) throw new Error('bad'); return r.blob(); }) });
    await navigator.clipboard.write([item]); msg.textContent = 'Image copied.';
  } catch { msg.textContent = 'This browser will not copy images. Use Download instead.'; }
};
// main page: a Tournaments card
let tourMiniSig = '';
function renderTourMini(list, admin) {
  const sig = JSON.stringify([list, admin]);
  if (sig === tourMiniSig) return;
  tourMiniSig = sig;
  setHTML($('#tourmini'), list.length ? list.map((x) => {
    const join = x.phase === 'signup' && !x.in && x.n < x.max;
    const info = x.phase === 'done' ? `🏆 ${esc(x.champion || '')}` : x.phase === 'signup' ? `${x.n} / ${x.max} signed up${x.startAt ? ` · starts ${countdownHTML(x.startAt)}` : ''}` : `${x.n} players · ${x.phase === 'groups' ? 'group stage' : 'knockout'}`;
    return `<div class="tl"><span class="tbadge ${x.phase}">${PHASE[x.phase]}</span><span class="tn"><b>${esc(x.name)}</b><span class="muted">${tourKindLine(x)} · ${info}${x.in ? ' · <b style="display:inline;color:var(--green)">you\'re in</b>' : ''}</span></span>
      <button class="small ${join ? 'primary' : ''}" data-tm${join ? 'join' : 'open'}="${esc(x.id)}">${join ? 'Join' : x.phase === 'done' ? 'Results' : 'Open'}</button></div>`;
  }).join('') : `<div class="muted">No tournaments right now.${admin ? ' <button class="small primary" data-tmnew="1">Create one</button>' : ' Start one yourself, or wait for another player to open one.'}</div>`); tickCountdowns();
}
$('#tcAll').onclick = () => enterTours();
$('#tourmini').addEventListener('click', async (e) => {
  const o = e.target.closest('[data-tmopen]'), j = e.target.closest('[data-tmjoin]');
  if (e.target.closest('[data-tmnew]')) return enterTours();
  if (o) return enterTours(o.dataset.tmopen);
  if (j) {
    j.disabled = true;
    const r = await api('tour_join', { id: j.dataset.tmjoin });
    if (!r.ok) { $('#err').textContent = r.error || 'Could not join.'; j.disabled = false; return; }
    enterTours(j.dataset.tmjoin);
  }
});
$('#tourBanners').addEventListener('click', (e) => {
  const k = e.target.closest('[data-tbok]');
  if (k) { k.disabled = true; api('tour_ok', { id: k.dataset.tbok, fx: k.dataset.fx }).then((r) => { if (!r.ok) { playErr(r.error || 'Could not save that.'); k.disabled = false; } else pollLobby(true); }); return; }
  const p = e.target.closest('[data-tbplay]'), o = e.target.closest('[data-tbopen]'), j = e.target.closest('[data-tbjoin]'), h = e.target.closest('[data-tbhide]');
  if (p) tourPlay(p.dataset.tbplay, p.dataset.fx); else if (o) enterTours(o.dataset.tbopen);
  else if (h) {
    tourHidden.add(h.dataset.tbhide);
    try { localStorage.setItem('chess:tourHidden', JSON.stringify([...tourHidden].slice(-50))); } catch {}
    tourBanSig = ''; renderTourNext(tourLastNext, tourLastOpen);
  } else if (j) {
    j.disabled = true;
    api('tour_join', { id: j.dataset.tbjoin }).then((r) => { if (!r.ok) { playErr(r.error || 'Could not join.'); j.disabled = false; } else enterTours(j.dataset.tbjoin); });
  }
});

{ const b = PLAY.tc && document.querySelector(`#tcgrid [data-v="${CSS.escape(PLAY.tc)}"]`); if (b && !b.classList.contains('on')) b.onclick(); }   // the time control used last time
$('#navLb').onclick = () => { if (view !== 'lobby') enterLobby(); homeShow = homeTab = 'lbcard'; applyHome(); setTimeout(() => $('#lbcard').scrollIntoView({ behavior: 'smooth' }), 120); };
boot();
visitSoon();
