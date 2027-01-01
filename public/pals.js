// The mascots: the logo's two squares as you (cream) and your friend (green). They act out what is happening.
// Pals.svg(scene, size) is a picture; Pals.empty(scene, text) an empty list's message. Decoration only: the words beside
// them say the same, so screen readers skip them. Not on the board during a game or a puzzle (a puzzle race has them on a track beside it), or for reports and fair play pages.
(function () {
  const G = '#769656', C = '#eeeed2', I = '#262522', ZG = '#565b4c', ZC = '#b5b5a2';
  const line = (d, w = 3, c = I) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const eye = (x, y, k) => k === 'open' ? `<ellipse class="paleye" cx="${x}" cy="${y}" rx="2.9" ry="4.3" fill="${I}"/>` : k === 'wide' ? `<ellipse cx="${x}" cy="${y}" rx="4" ry="5.8" fill="${I}"/>`
    : k === 'happy' ? line(`M${x - 4} ${y + 2} Q${x} ${y - 6} ${x + 4} ${y + 2}`) : k === 'shut' ? line(`M${x - 4} ${y} Q${x} ${y + 4.5} ${x + 4} ${y}`) : line(`M${x - 3} ${y - 3} L${x + 3} ${y + 3} M${x + 3} ${y - 3} L${x - 3} ${y + 3}`);
  // a square standing at (cx, by): w, h its size, rot degrees, k its eyes, (fx, fy) where they look, gap between them, more: anything drawn on it
  function sq(c, cx, by, { w = 46, h = 46, rot = 0, k = 'open', fx = 0, fy = 0, gap = 8, more = '', cls = '' } = {}) {
    const y = by - h, e = y + h / 2 + fy;
    return `<g${cls ? ` class="${cls}"` : ''}><g transform="rotate(${rot} ${cx} ${by})"><rect x="${cx - w / 2}" y="${y}" width="${w}" height="${h}" rx="${Math.min(8.5, h / 3)}" fill="${c}"/><g class="palface" data-at="${cx + fx},${e},${gap},1" data-face="${k}">${eye(cx + fx - gap, e, k)}${eye(cx + fx + gap, e, k)}</g>${more}</g></g>`;
  }
  const CROWN = (x, y, cls = '') => `<path${cls ? ` class="${cls}"` : ''} d="M${x - 15} ${y} L${x - 18} ${y - 17} L${x - 8} ${y - 9} L${x} ${y - 22} L${x + 8} ${y - 9} L${x + 18} ${y - 17} L${x + 15} ${y} Z" fill="#f7c631" stroke="#f7c631" stroke-width="2" stroke-linejoin="round"/>`;
  const on = (top, under) => sq(under, 50, 98, { w: 62, h: 25, k: 'out', gap: 10 }) + top;
  const SCENES = {
    hello: () => sq(G, 38, 78, { fx: -9, fy: -10, gap: 7 }) + sq(C, 64, 98),
    wait: () => `<rect x="4" y="53" width="44" height="44" rx="8" fill="none" stroke="#7d7b77" stroke-width="2.4" stroke-dasharray="6 6" stroke-linecap="round"/>` + sq(C, 77, 98, { fx: -5, fy: -1 }),
    danger: () => sq(C, 76, 98, { k: 'shut', rot: 7 }) + sq(G, 29, 98, { k: 'wide', fx: 3, rot: 9, more: `<ellipse cx="32" cy="88" rx="3" ry="3.6" fill="${I}"/>`, cls: 'palnudge' }) + line('M53 40 l-4 -9 M62 38 l1 -10 M71 41 l5 -8', 3, '#f7c631'),
    won: () => on(sq(C, 50, 73, { k: 'happy', rot: -5, cls: 'palhop' }), G),
    lost: () => on(sq(G, 50, 73, { k: 'happy', rot: 4, cls: 'palhop' }), C),
    draw: () => sq(G, 27, 98, { k: 'shut', rot: 5 }) + sq(C, 77, 98, { k: 'shut', rot: -5 }),
    happy: () => sq(G, 27, 98, { k: 'happy', rot: -4, cls: 'palhop' }) + sq(C, 77, 98, { k: 'happy', rot: 4, cls: 'palhop two' }),
    asleep: () => sq(ZG, 28, 98, { k: 'shut' }) + sq(ZC, 76, 98, { k: 'shut', rot: -9 }) + line('M84 34 h9 l-9 11 h9', 3, '#7d7b77') + line('M98 16 h6 l-6 8 h6', 2.4, '#7d7b77'),
    // an opponent nobody knows yet
    search: () => sq(C, 25, 98, { fx: 5, fy: -1 }) + `<g class="palnudge"><g class="palface"></g><rect x="56" y="52" width="46" height="46" rx="8.5" fill="${G}"/>` + line('M72 69 q0 -8 7.5 -8 q7.5 0 7.5 7 q0 5 -7.5 8 v3', 4.4, C) + `<circle cx="79.5" cy="87.5" r="2.8" fill="${C}"/></g>`,
    // knocking on a closed door
    knock: () => `<path d="M59 98 V38 a21 21 0 0 1 42 0 V98 Z" fill="#33312d" stroke="#7d7b77" stroke-width="2.6" stroke-linejoin="round"/><circle cx="93" cy="72" r="2.8" fill="#f7c631"/>` + sq(C, 28, 98, { fx: 6, fy: -3, cls: 'palnudge' }) + line('M53 62 l5 -5 M55 71 l7 -1', 2.8, '#f7c631'),
    // both looking up at a crown nobody wears
    crown: () => CROWN(52, 38, 'palfloat') + sq(G, 27, 98, { fx: 5, fy: -10 }) + sq(C, 77, 98, { fx: -5, fy: -10 }),
    champ: () => sq(G, 25, 98, { k: 'happy', w: 40, h: 40, cls: 'palhop two' }) + `<g class="palhop">${sq(C, 74, 98, { k: 'happy', w: 52, h: 52 })}${CROWN(74, 45)}</g>`,
    // your friend holds an umbrella over you
    saved: () => sq(G, 28, 98, { fx: 6, fy: -2 }) + sq(C, 78, 98, { k: 'shut' }) + line('M53 82 V38', 3, '#7d7b77') + `<path d="M8 47 a45 32 0 0 1 90 0 q-7.5 -7 -15 0 q-7.5 -7 -15 0 q-7.5 -7 -15 0 q-7.5 -7 -15 0 q-7.5 -7 -15 0 q-7.5 -7 -15 0 Z" fill="#f7c631"/>`,
    // your friend pokes you: another one?
    poke: () => sq(G, 28, 98, { k: 'happy', rot: 7, cls: 'palnudge' }) + sq(C, 80, 98, { k: 'wide', rot: 4, fx: -3 }),
    // that did not work: one is down, the other looks
    oops: () => sq(G, 27, 98, { fx: 6, fy: 4 }) + sq(C, 78, 98, { w: 52, h: 34, k: 'out' }),
    // a puzzle race: both lean into it, the finish flag ahead
    race: () => line('M3 66 h7 M0 77 h9 M4 88 h6', 2.6, '#7d7b77') + `<path d="M97 98 V44" stroke="#7d7b77" stroke-width="3" stroke-linecap="round"/><path d="M97 44 H79 V58 H97 Z" fill="${C}"/><path d="M88 44 h9 v7 h-9 Z M79 51 h9 v7 h-9 Z" fill="${I}"/>` + sq(G, 27, 96, { w: 32, h: 32, k: 'wide', rot: 12, fx: 4, gap: 6, cls: 'palhop' }) + sq(C, 63, 98, { w: 32, h: 32, k: 'happy', rot: 12, fx: 4, gap: 6, cls: 'palhop two' }),
    look: () => sq(G, 27, 98, { fx: -9, fy: -3 }) + sq(C, 77, 98, { fx: 9, fy: -3 }),
  };
  const TOP = { wait: 48, danger: 26, draw: 46, happy: 40, asleep: 12, look: 48, hello: 28, won: 22, lost: 22, search: 48, knock: 14, crown: 10, champ: 12, saved: 13, poke: 46, oops: 48, race: 41 };   // where the drawing starts: no empty space above it
  const svg = (scene, size = 84) => { const s = SCENES[scene] ? scene : 'hello', h = 102 - TOP[s]; return `<svg class="pals" data-pals="${s}" viewBox="0 ${TOP[s]} 106 ${h}" width="${size}" height="${Math.round(size * h / 106)}" aria-hidden="true">${SCENES[s]()}</svg>`; };
  // The logo at the top of the side menu and on the front page: when the mouse comes over it, the two squares open their eyes and look around, hop or
  // bump each other. Never by itself: something moving in the corner pulls the eye away. Still during a live game, in a tab nobody looks at, and for people who ask for less motion.
  const EASE = 'cubic-bezier(.3,.7,.3,1)', less = matchMedia('(prefers-reduced-motion: reduce)');
  const busy = () => less.matches || document.hidden || (typeof view !== 'undefined' && view === 'game' && !(typeof snap !== 'undefined' && snap && snap.status && snap.status.over));
  const MOVES = {
    look: (g, c, eyes) => eyes.forEach((e) => e.animate([{ transform: 'none' }, { transform: 'translateX(-3px)', offset: 0.2 }, { transform: 'translateX(-3px)', offset: 0.4 }, { transform: 'translateX(3px)', offset: 0.55 }, { transform: 'translateX(3px)', offset: 0.8 }, { transform: 'none' }], { duration: 1700, delay: 250, easing: 'ease-in-out' })),
    hop: (g, c) => [c, g].forEach((x, i) => x.animate([{ transform: 'none' }, { transform: 'translateY(-9px)' }, { transform: 'none' }], { duration: 380, delay: 300 + i * 190, iterations: 2, easing: EASE })),
    bump: (g, c) => { g.animate([{ transform: 'none' }, { transform: 'translate(-4px,-4px)', offset: 0.35 }, { transform: 'translate(3px,3px)', offset: 0.5 }, { transform: 'none' }], { duration: 800, delay: 350, easing: EASE }); c.animate([{ transform: 'none' }, { transform: 'translate(5px,4px) rotate(8deg)' }, { transform: 'none' }], { duration: 520, delay: 740, easing: EASE }); },
  };
  let acting = false;
  const LOGOS = '.side .brand svg, #gland .glogo svg', AT = ['16.5,13,5.5,.9', '41,39,5.5,.9'];   // where the logo's eyes go: x, y, half the gap, size
  const PLAY = new Map(), playing = (el) => PLAY.has(el);                        // the pictures somebody is playing with now
  const figs = (el) => [...el.children].filter((x) => x.querySelector('.palface'));   // the squares in a picture: one or two
  function ready(el) {                                                           // the logo's two squares as two figures with eyes, hidden until they are needed
    if (el.querySelector('.palface')) return true;
    const [g, c] = el.querySelectorAll('rect'); if (!g || !c) return false;
    el.style.overflow = 'visible'; el.innerHTML = [g, c].map((x, i) => `<g>${x.outerHTML}<g class="palface lgeyes" data-at="${AT[i]}" opacity="0"></g></g>`).join('');
    figs(el).forEach((x) => { x.style.transformBox = 'fill-box'; x.style.transformOrigin = '50% 100%'; face(x, 'open'); }); return true;
  }
  function face(fig, k, dx = 0, dy = 0) {
    const e = fig && fig.querySelector('.palface'); if (!e || !e.dataset.at) return;   // the unknown opponent has no face
    const [x, y, gap, z] = e.dataset.at.split(',').map(Number), one = (cx) => k === 'open' || k === 'wide' ? `<ellipse cx="${cx + dx}" cy="${y + dy}" rx="${(k === 'wide' ? 3.8 : 2.9) * z}" ry="${(k === 'wide' ? 5.8 : 4.4) * z}" fill="${I}"/>` : eye(cx, y, k);
    e.innerHTML = one(x - gap) + one(x + gap); e.dataset.face = k;
  }
  function act(name) {
    const el = [...document.querySelectorAll(LOGOS)].find((x) => x.getBoundingClientRect().width); if (!el || acting || playing(el) || busy() || !ready(el)) return false;
    const [g, c] = el.children, eyes = [...el.querySelectorAll('.lgeyes')], k = MOVES[name] ? name : Object.keys(MOVES)[Math.floor(Math.random() * 3)];
    acting = true; el.dataset.act = k; MOVES[k](g, c, eyes);
    eyes.forEach((e) => { e.animate([{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.92 }, { opacity: 0 }], { duration: 2300 }); });
    setTimeout(() => { acting = false; delete el.dataset.act; }, 2350);
    return true;
  }
  // Every picture of them, and the logo: poke one (click) and it reacts, more each time, until it falls flat; drag one away and let go,
  // and it springs back into the other. This is the player's own doing, so the logo does it during a game too. With less motion only their faces change.
  let drag = null;
  const SPRING = 'cubic-bezier(.3,1.7,.5,1)', K = (el) => el.viewBox.baseVal.width / (el.getBoundingClientRect().width || 34);   // screen pixels to the drawing's units
  const move = (x, frames, o) => { if (x && !less.matches) x.animate(frames, { easing: EASE, ...o }); };
  const mid = (x) => { const b = x.getBoundingClientRect(); return b.x + b.width / 2; };
  function start(el) {
    const all = figs(el); let p = PLAY.get(el);
    if (!p) PLAY.set(el, p = { pokes: 0, last: 0, side: all.length > 1 ? Math.sign(Math.round((mid(all[1]) - mid(all[0])) / 4)) : 0, was: all.map((x) => { const e = x.querySelector('.palface'); return [e.innerHTML, e.dataset.face]; }) });   // side: is the second one to the right (1) or left (-1) of the first, or on top (0)
    clearTimeout(p.rest); el.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    all.forEach((x) => { x.style.transform = ''; x.style.transformOrigin = '50% 100%'; x.style.animation = 'none'; x.querySelector('.palface').removeAttribute('opacity'); });
    return p;
  }
  function end(el, ms) {                                                         // a while after the last touch: as it was
    const p = PLAY.get(el); clearTimeout(p.rest);
    p.rest = setTimeout(() => {
      PLAY.delete(el); delete el.dataset.poke;
      figs(el).forEach((x, i) => { const e = x.querySelector('.palface'); x.style.transform = ''; if (!x.classList.contains('palhop')) x.style.animation = ''; e.innerHTML = p.was[i][0]; if (p.was[i][1]) e.dataset.face = p.was[i][1]; if (e.classList.contains('lgeyes')) e.setAttribute('opacity', 0); });
    }, ms);
  }
  function poke(el, i) {
    if (el.dataset.poke === 'flat') return;                                      // already down: let it get up first
    const p = start(el), now = Date.now(), n = p.pokes = now - p.last < 2500 ? p.pokes + 1 : 1; p.last = now;
    const all = figs(el), x = all[i], y = all[1 - i], away = (i ? p.side : -p.side) || 1, down = el.classList.contains('pals') ? 0 : away;   // away from the other one; in the logo they also stand one lower than the other
    const say = (name, mine, theirs) => { el.dataset.poke = name; face(x, mine); face(y, theirs, away * 2, down * 2); };
    if (n === 1) { say('squish', 'wide', 'open'); move(x, [{ transform: 'none' }, { transform: 'scale(1.16,.78)' }, { transform: 'scale(.94,1.1)' }, { transform: 'none' }], { duration: 420 }); }
    else if (n === 2) { say('giggle', 'happy', 'open'); move(x, [0, -9, 9, -7, 6, 0].map((d) => ({ transform: `rotate(${d}deg)` })), { duration: 560 }); }
    else if (n === 3) { say('jump', 'wide', 'happy'); move(x, [{ transform: 'none' }, { transform: 'translateY(-15px) scale(.95,1.08)' }, { transform: 'scale(1.12,.86)' }, { transform: 'none' }], { duration: 520 }); }
    else if (n === 4) { say('spin', 'shut', 'wide'); x.style.transformOrigin = '50% 50%'; move(x, [{ transform: 'none' }, { transform: `rotate(${away * 360}deg)` }], { duration: 620 }); }
    else if (n === 5) { say('back', 'out', 'happy'); move(y, [{ transform: 'none' }, { transform: `translate(${away * 7}px,${down * 7}px)`, offset: 0.4 }, { transform: 'none' }], { duration: 420 }); move(x, [{ transform: 'none' }, { transform: `translate(${away * 8}px,${down * 3}px) rotate(${away * 14}deg)` }, { transform: 'none' }], { duration: 620, delay: 150 }); }   // its friend hits back for fun
    else {
      say('flat', 'out', 'wide'); if (!less.matches) x.style.transform = 'scale(1.22,.42)'; move(x, [{ transform: 'none' }, { transform: 'scale(1.32,.3)' }, { transform: 'scale(1.22,.42)' }], { duration: 260 });
      setTimeout(() => { x.style.transform = ''; move(x, [{ transform: 'scale(1.22,.42)' }, { transform: 'translateY(-10px) scale(.92,1.12)' }, { transform: 'none' }], { duration: 480 }); face(x, 'happy'); face(y, 'happy'); el.dataset.poke = 'up'; p.pokes = 0; }, 1900);
      return end(el, 3400);
    }
    end(el, 2000);
  }
  document.addEventListener('pointerdown', (e) => {
    const el = e.button === 0 && e.target.closest && e.target.closest(`.pals, ${LOGOS}`); if (!el || !ready(el)) return;
    const i = figs(el).findIndex((x) => x.contains(e.target)); if (i < 0) return;
    e.preventDefault(); drag = { el, i, id: e.pointerId, x: e.clientX, y: e.clientY, far: 0, at: 'none' };
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { el, i } = drag, dx = e.clientX - drag.x, dy = e.clientY - drag.y, d = Math.hypot(dx, dy), all = figs(el), logo = !el.classList.contains('pals');
    if (!drag.on) { if (d < 5 || el.dataset.poke === 'flat') return; drag.on = true; start(el); el.dataset.poke = 'drag'; document.documentElement.classList.add('palgrab'); }
    const pull = d ? 52 * (1 - Math.exp(-d / 60)) / d : 0, px = Math.max(logo ? -14 : -99, dx * pull), py = Math.max(logo ? -6 : -99, dy * pull), lim = (v) => Math.max(-3, Math.min(3, v / 6));   // like elastic: harder the further it goes, and the logo stays inside the menu
    drag.far = Math.hypot(px, py); drag.at = `translate(${px * K(el)}px,${py * K(el)}px) rotate(${px * 0.35}deg)`; all[i].style.transform = drag.at;
    face(all[i], drag.far > 32 ? 'wide' : 'open', Math.sign(dx) * -1.5); face(all[1 - i], drag.far > 32 ? 'wide' : 'open', lim(px), lim(py));   // the other one watches it go
  });
  const drop = (e) => {
    if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null; document.documentElement.classList.remove('palgrab');
    if (!d.on) { if (e.type === 'pointerup') poke(d.el, d.i); return; }
    const p = PLAY.get(d.el), all = figs(d.el), x = all[d.i], y = all[1 - d.i], way = (d.i ? -p.side : p.side) || 1, hard = d.far > 32; x.style.transform = '';
    move(x, [{ transform: d.at }, { transform: 'none' }], { duration: 480, easing: SPRING }); d.el.dataset.poke = 'snap'; face(x, 'happy'); face(y, hard ? 'out' : 'happy');
    move(y, [{ transform: 'none' }, { transform: `translate(${way * (hard ? 8 : 3)}px,${d.el.classList.contains('pals') ? 0 : way * (hard ? 6 : 2)}px) rotate(${way * (hard ? 12 : 4)}deg)` }, { transform: 'none' }], { duration: 560, delay: 130 });
    end(d.el, 1900);
  };
  document.addEventListener('pointerup', drop); document.addEventListener('pointercancel', drop);
  document.addEventListener('mouseover', (e) => { const b = e.target.closest && e.target.closest('.side .brand, #gland .glogo'); if (b && !b.contains(e.relatedTarget)) act(); });
  // The browser tab: the cream square looks surprised while something waits for you (your move, a challenge: titles that open with ● or a count)
  const tab = document.querySelector('link[rel="icon"]'), title = document.querySelector('title'), calm = tab && tab.getAttribute('href');
  const wake = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="2" y="2" width="36" height="36" rx="7" fill="${G}"/><rect x="14" y="14" width="48" height="48" rx="9" fill="${C}"/><ellipse cx="29" cy="33" rx="5" ry="7.5" fill="${I}"/><ellipse cx="47" cy="33" rx="5" ry="7.5" fill="${I}"/><ellipse cx="38" cy="51" rx="4" ry="4.5" fill="${I}"/></svg>`);
  const tabIcon = () => { const h = /^(●|\(\d+\))/.test(document.title) ? wake : calm; if (tab.getAttribute('href') !== h) tab.setAttribute('href', h); };
  if (tab && title) { new MutationObserver(tabIcon).observe(title, { childList: true, characterData: true, subtree: true }); tabIcon(); }
  // the tiles of a puzzle race: everyone has their own colour, the first two are the mascots themselves; k: the eyes
  const TILES = [C, G, '#f0b941', '#6aa9e0', '#ec7a68', '#b48be0', '#4fc0ad', '#ef9ac0'];
  const tile = (c, k = 'open', size = 34) => `<svg viewBox="0 48 54 52" width="${size}" height="${Math.round(size * 52 / 54)}" aria-hidden="true">${sq(TILES[c] || C, 26, 98, { k, rot: 4, fx: 4 })}</svg>`;
  window.Pals = { svg, act, tile, empty: (scene, text) => `<div class="muted empty palempty">${svg(scene, 72)}<div>${text}</div></div>` };
})();
