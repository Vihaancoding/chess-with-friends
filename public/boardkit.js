// Board kit: the play board from live games (public/index.html's #board), packaged for the Analysis and Study boards.
// Same look and feel: click a piece then a square, or drag it (the piece dangles and swings from the pointer, the square
// under it is outlined); legal-move dots; last move, check and selection highlights; right-click to circle a square,
// right-drag to draw an arrow (Shift red, Ctrl/⌘ blue, Alt yellow, knight moves bend into an L); Esc or a left click
// clears them; a move sound. Each board says whose pieces can move and what a move does through callbacks.
// Uses the page's globals: pieceHTML, Chess, sfx (optional).
(function () {
  const COLORS = { green: '#15781b', red: '#b02020', blue: '#1e56c8', yellow: '#d98a00' };
  const SWING = { G: 60, D: 4.5, K: 0.002, V: 0.014, MAX: 0.6 };
  const calm = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  // opts: state() → current Chess state; last() → {from,to} or null; flip() → bool; movable(piece) → bool (default: side to move);
  // onMove(moves) → called with the legal moves from→to (several when it is a promotion); extra() → [{from,to,color,op}] arrows
  // the board draws itself (an engine's best move); paint() → hook after each paint; marks(sq) → extra classes for a square
  // (a hint, a wrong move); label(sq, piece) → an aria-label for the square (the board is then a grid of cells).
  function mount(root, opts) {
    root.innerHTML = '';
    root.classList.add('bk');
    const grid = document.createElement('div'); grid.className = 'bkgrid';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 8 8'); svg.setAttribute('class', 'bkarrows'); svg.setAttribute('aria-hidden', 'true');
    root.append(grid, svg);
    const K = { sel: null, drag: null, rdrag: null, arrows: [], marks: [], flip: null, els: [], lastDragEnd: 0, sig: '' };
    const flip = () => !!(opts.flip && opts.flip());
    const movable = (p) => (opts.movable ? opts.movable(p) : p[0] === opts.state().turn);

    function build() {
      grid.innerHTML = ''; K.flip = flip();
      for (let i = 0; i < 64; i++) {
        const sq = K.flip ? 63 - i : i, r = sq >> 3, c = sq & 7, el = document.createElement('div');
        el._base = 'sq ' + ((r + c) % 2 ? 'd' : 'l'); el.className = el._base; el.dataset.sq = sq; el._p = ''; el._f = '';
        if (i % 8 === 0) el.insertAdjacentHTML('beforeend', `<span class="coord r">${8 - r}</span>`);
        if (i >= 56) el.insertAdjacentHTML('beforeend', `<span class="coord f">${'abcdefgh'[c]}</span>`);
        K.els[sq] = el; grid.appendChild(el);
      }
    }
    function paint() {
      if (K.flip !== flip() || !K.els[0]) build();
      const st = opts.state(), last = opts.last ? opts.last() : null;
      const targets = K.sel != null ? new Map(Chess.legalMoves(st).filter((m) => m.from === K.sel).map((m) => [m.to, m])) : new Map();
      const kingSq = Chess.inCheck(st, st.turn) ? st.board.indexOf(st.turn + 'K') : -1;
      const dragFrom = K.drag && K.drag.moved ? K.drag.from : -1;
      for (let sq = 0; sq < 64; sq++) {
        const el = K.els[sq], p = st.board[sq] || '';
        if (el._p !== p) { const old = el.querySelector('.piece, .glyph'); if (old) old.remove(); if (p) el.insertAdjacentHTML('afterbegin', pieceHTML(p)); el._p = p; }
        let f = '';
        if (last && (sq === last.from || sq === last.to)) f += ' last';
        if (sq === K.sel) f += ' sel';
        if (sq === kingSq) f += ' check';
        const t = targets.get(sq); if (t) f += ' hint' + (p || t.enPassant ? ' cap' : '');
        if (p && movable(p)) f += ' mine';
        if (sq === dragFrom) f += ' dragging';
        if (dragFrom >= 0 && sq === K.drag.over) f += ' dragover';
        if (opts.marks) { const x = opts.marks(sq); if (x) f += ' ' + x; }
        if (el._f !== f) { el.className = el._base + f; el._f = f; }
        if (opts.label) { const l = opts.label(sq, p); if (el._l !== l) { el.setAttribute('aria-label', l); el.setAttribute('role', 'gridcell'); el._l = l; } }
      }
      overlay();
      if (opts.paint) opts.paint();
    }

    // ----- arrows and circles -----
    const xy = (sq) => { const i = K.flip ? 63 - sq : sq; return [(i & 7) + 0.5, (i >> 3) + 0.5]; };
    function arrowSVG(from, to, color, op) {
      const [x1, y1] = xy(from), [x2, y2] = xy(to), a = Math.abs(x2 - x1), b = Math.abs(y2 - y1);
      const knight = (Math.abs(a - 1) < 0.01 && Math.abs(b - 2) < 0.01) || (Math.abs(a - 2) < 0.01 && Math.abs(b - 1) < 0.01);
      const [cx, cy] = knight ? (b > a ? [x1, y2] : [x2, y1]) : [x1, y1];
      const sx = knight ? cx : x1, sy = knight ? cy : y1, len = Math.hypot(x2 - sx, y2 - sy), ux = (x2 - sx) / len, uy = (y2 - sy) / len;
      const tx = x2 - ux * 0.12, ty = y2 - uy * 0.12, bx = tx - ux * 0.36, by = ty - uy * 0.36, hw = 0.22;
      const l0 = Math.hypot((knight ? cx : x2) - x1, (knight ? cy : y2) - y1), fx = ((knight ? cx : x2) - x1) / l0, fy = ((knight ? cy : y2) - y1) / l0;
      const pts = [`${x1 + fx * 0.15},${y1 + fy * 0.15}`, ...(knight ? [`${cx},${cy}`] : []), `${bx},${by}`].join(' ');
      return `<g opacity="${op}"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width=".17" stroke-linecap="round" stroke-linejoin="round"/><polygon points="${tx},${ty} ${bx - uy * hw},${by + ux * hw} ${bx + uy * hw},${by - ux * hw}" fill="${color}"/></g>`;
    }
    function circleSVG(sq, color, op) { const [x, y] = xy(sq); return `<circle cx="${x}" cy="${y}" r=".44" fill="none" stroke="${color}" stroke-width=".07" opacity="${op}"/>`; }
    function overlay() {
      let h = '';
      for (const a of (opts.extra ? opts.extra() : []) || []) h += arrowSVG(a.from, a.to, a.color, a.op == null ? 0.8 : a.op);
      for (const m of K.marks) h += circleSVG(m.sq, COLORS[m.color], 0.8);
      for (const a of K.arrows) h += arrowSVG(a.from, a.to, COLORS[a.color], 0.8);
      const d = K.rdrag; if (d) h += d.from === d.to ? circleSVG(d.from, COLORS[d.color], 0.55) : arrowSVG(d.from, d.to, COLORS[d.color], 0.55);
      if (h !== K.sig) { K.sig = h; svg.innerHTML = h; }
    }
    function finishArrow() {
      const d = K.rdrag; K.rdrag = null; if (!d) return;
      const list = d.from === d.to ? K.marks : K.arrows, same = d.from === d.to ? (x) => x.sq === d.from : (x) => x.from === d.from && x.to === d.to;
      const i = list.findIndex(same), had = i >= 0 ? list[i] : null;
      if (had) list.splice(i, 1);
      if (!had || had.color !== d.color) list.push(d.from === d.to ? { sq: d.from, color: d.color } : { from: d.from, to: d.to, color: d.color });
      overlay();
    }
    const clearDrawings = () => { if (K.arrows.length || K.marks.length) { K.arrows = []; K.marks = []; overlay(); } };

    // ----- moving -----
    function tryMove(from, to) {
      const ms = Chess.legalMoves(opts.state()).filter((m) => m.from === from && m.to === to);
      if (!ms.length) return false;
      K.sel = null;
      opts.onMove(ms);
      return true;
    }
    function click(sq) {
      const st = opts.state(), p = st.board[sq];
      if (K.sel != null && K.sel !== sq && tryMove(K.sel, sq)) return;
      K.sel = p && movable(p) && K.sel !== sq ? sq : null;
      paint();
    }
    const sqAt = (x, y) => { const el = document.elementFromPoint(x, y), q = el && el.closest ? el.closest('.sq') : null; return q && grid.contains(q) ? +q.dataset.sq : null; };
    function swing(d) {
      if (calm.matches) return;
      let a = 0, w = 0, last = performance.now(), lx = d.px, vx = 0;
      const step = (t) => {
        if (K.drag !== d || !d.ghost) return;
        const dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000)); last = t;
        const v = (d.px - lx) / dt; lx = d.px;
        const nv = vx + (v - vx) * Math.min(1, dt * 20), ax = (nv - vx) / dt; vx = nv;
        w += (SWING.K * ax + SWING.V * vx - SWING.G * Math.sin(a) - SWING.D * w) * dt;
        a = Math.max(-SWING.MAX, Math.min(SWING.MAX, a + w * dt));
        d.ghost.style.transform = `translate(-50%, -30%) rotate(${a.toFixed(4)}rad)`;
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    grid.addEventListener('contextmenu', (e) => e.preventDefault());
    svg.addEventListener('contextmenu', (e) => e.preventDefault());
    grid.addEventListener('click', (e) => { const el = e.target.closest('.sq'); if (el && Date.now() - K.lastDragEnd >= 80) click(+el.dataset.sq); });
    grid.addEventListener('pointerdown', (e) => {
      if (e.button === 2) { const sq = sqAt(e.clientX, e.clientY); if (sq == null) return; K.rdrag = { from: sq, to: sq, color: e.shiftKey ? 'red' : e.ctrlKey || e.metaKey ? 'blue' : e.altKey ? 'yellow' : 'green' }; overlay(); return; }
      if (e.button !== 0 || K.drag) return;
      clearDrawings();
      const el = e.target.closest('.sq'); if (!el) return;
      const sq = +el.dataset.sq, p = opts.state().board[sq];
      if (!p || !movable(p)) return;
      K.drag = { id: e.pointerId, from: sq, x: e.clientX, y: e.clientY, moved: false, ghost: null, size: el.getBoundingClientRect().width, piece: p };
    });
    const onMoveEv = (e) => {
      if (K.rdrag) { const sq = sqAt(e.clientX, e.clientY); if (sq != null && sq !== K.rdrag.to) { K.rdrag.to = sq; overlay(); } return; }
      const d = K.drag; if (!d || e.pointerId !== d.id) return;
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) return endDrag(e, true);
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
        d.moved = true; K.sel = d.from;
        try { grid.setPointerCapture(e.pointerId); } catch {}
        const g = document.createElement('div'); g.className = 'dragghost'; g.style.width = g.style.height = d.size * 1.1 + 'px'; g.innerHTML = pieceHTML(d.piece);
        document.body.appendChild(g); d.ghost = g; document.body.classList.add('grabbing');
        d.px = e.clientX; swing(d); paint();
      }
      d.ghost.style.left = e.clientX + 'px'; d.ghost.style.top = e.clientY + 'px'; d.px = e.clientX;
      const over = sqAt(e.clientX, e.clientY); if (over !== d.over) { d.over = over; paint(); }
    };
    function endDrag(e, cancel) {
      const d = K.drag; if (!d || (e && e.pointerId !== d.id)) return;
      K.drag = null;
      if (!d.moved) return;
      K.lastDragEnd = Date.now();
      if (d.ghost) d.ghost.remove();
      document.body.classList.remove('grabbing');
      const to = cancel ? null : sqAt(e.clientX, e.clientY);
      if (!(to != null && to !== d.from && tryMove(d.from, to))) { K.sel = null; paint(); }
    }
    const onUp = (e) => { if (e.button === 2 && K.rdrag) finishArrow(); else endDrag(e, false); };
    const onCancel = (e) => { if (K.rdrag) { K.rdrag = null; overlay(); } endDrag(e, true); };
    const onBlur = () => endDrag(null, true);
    const onKey = (e) => {
      if (e.key !== 'Escape' || !root.isConnected || K.drag) return;
      if (K.sel != null) { K.sel = null; paint(); } else clearDrawings();
    };
    window.addEventListener('pointermove', onMoveEv); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onBlur); document.addEventListener('keydown', onKey);

    build();
    return {
      paint,
      // a new position (navigation, a move): drop the pick and the hand-drawn arrows, like the game board does between moves
      reset() { K.sel = null; K.arrows = []; K.marks = []; paint(); },
      clearSel() { K.sel = null; },
      // the piece that just moved glides in from where it was
      slide(from, to) {
        const a = K.els[from], b = K.els[to], pc = b && b.querySelector('img.piece, .glyph'); if (!a || !pc || calm.matches) return;
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        pc.style.transition = 'none'; pc.style.transform = `translate(${ra.left - rb.left}px, ${ra.top - rb.top}px)`;
        requestAnimationFrame(() => requestAnimationFrame(() => { pc.style.transition = 'transform .2s cubic-bezier(.2,.8,.2,1)'; pc.style.transform = ''; }));
      },
      // the game's move sound for move m played from position `before`
      sound(before, m) { if (typeof sfx !== 'function' || !m) return; const after = Chess.apply(before, m); sfx(Chess.inCheck(after, after.turn) ? 'check' : before.board[m.to] || m.enPassant ? 'capture' : 'move'); },
      get drawings() { return { arrows: K.arrows.slice(), marks: K.marks.slice() }; },
      destroy() { window.removeEventListener('pointermove', onMoveEv); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onCancel); window.removeEventListener('blur', onBlur); document.removeEventListener('keydown', onKey); },
    };
  }
  window.BoardKit = { mount, COLORS };
})();
