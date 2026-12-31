// The owner's weekly results card on "My server": a picture of the server's last seven days (lib/srvweek.js) to send to the group chat, with the
// join link in the message. Drawn in the browser; nothing is put online. Uses the page's globals: esc.
(function () {
  const W = 1080, H = 1350, F = (px, w = 800) => `${w} ${px}px "Noto Sans", sans-serif`;
  const day = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  function draw(cv, d, name, code) {
    cv.width = W; cv.height = H; const c = cv.getContext('2d');
    const text = (s, x, y, px, o = {}) => { c.font = F(px, o.w); while (px > 20 && c.measureText(s).width > (o.max || W - 160)) c.font = F(--px, o.w); c.fillStyle = o.c || '#fff'; c.textAlign = o.a || 'left'; c.fillText(s, x, y); };
    c.fillStyle = '#262522'; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 16; i++) { c.fillStyle = (i + (i >> 3)) % 2 ? '#739552' : '#ebecd0'; c.fillRect((i % 8) * 135, (i >> 3) * 40, 135, 40); }
    text(name, 80, 200, 76); text(`${day(d.from)} to ${day(d.to)}`, 80, 256, 36, { c: '#b9b7b3', w: 600 });
    text(String(d.games), 80, 460, 190, { c: '#a5d36c', max: 520 }); const x = 80 + c.measureText(String(d.games)).width + 30;
    text(`game${d.games === 1 ? '' : 's'} this week`, x, 412, 48, { max: W - x - 60 }); text(`${d.active} player${d.active === 1 ? '' : 's'}`, x, 460, 36, { c: '#b9b7b3', w: 600 });
    const rows = [d.best && ['Player of the week', d.best.name, `${d.best.w} win${d.best.w === 1 ? '' : 's'}, ${d.best.l} loss${d.best.l === 1 ? '' : 'es'}${d.best.d ? `, ${d.best.d} draw${d.best.d === 1 ? '' : 's'}` : ''}`],
      d.upset && ['Biggest upset', `${d.upset.name} beat ${d.upset.opp}`, `rated ${d.upset.gap} points lower`], d.busy && ['Most games', d.busy.name, `${d.busy.n} game${d.busy.n === 1 ? '' : 's'}`]].filter(Boolean);
    rows.forEach(([k, who, how], i) => {
      const y = 520 + i * 216; c.fillStyle = '#35332f'; c.beginPath(); c.roundRect(60, y, W - 120, 192, 24); c.fill();
      text(k, 100, y + 52, 32, { c: '#f0c15c' }); text(who, 100, y + 112, 56, { max: W - 200 }); text(how, 100, y + 160, 34, { c: '#b9b7b3', w: 600 });
    });
    if (code) { text('Join us', 80, 1240, 36, { c: '#b9b7b3', w: 600 }); text(`Server code ${code}`, 80, 1296, 50); }
  }
  // d: owner_week's answer; link: the invite link, '' when the server has no code
  async function paint(el, d, name, code, link) {
    if (!d.games) { el.innerHTML = '<div class="muted">No games in the last 7 days. The card appears after the first one.</div>'; return; }
    if (document.fonts) await document.fonts.load(F(40), name).catch(() => {});
    const cv = document.createElement('canvas'); draw(cv, d, name, code); cv.setAttribute('role', 'img'); cv.id = 'owCard';
    cv.setAttribute('aria-label', `${name}: ${d.games} games this week.${d.best ? ` Player of the week: ${d.best.name}.` : ''}`);
    const file = await new Promise((ok) => cv.toBlob((b) => ok(b && new File([b], 'chess-week.png', { type: 'image/png' })), 'image/png'));   // ready before the press: browsers only allow sharing straight from one
    const msg = `${name}: ${d.games} game${d.games === 1 ? '' : 's'} this week.${d.best ? ` ${d.best.name} is player of the week.` : ''}${link ? ` Join us: ${link}` : ''}`;
    const can = (() => { try { return !!(file && navigator.canShare && navigator.canShare({ files: [file] })); } catch { return false; } })();
    el.innerHTML = `<div class="owweek"><div><p>Send this to your group chat.</p><div class="acts">${can ? '<button type="button" class="primary" data-owk="send">Send it</button>' : ''}<button type="button" data-owk="copy">Copy picture</button><button type="button" data-owk="save">Save picture</button><button type="button" data-owk="text">Copy message</button></div><div class="muted" role="status"></div></div></div>`;
    el.firstChild.prepend(cv); const say = (t) => { el.querySelector('[role="status"]').textContent = t; };
    el.onclick = async (e) => {
      const b = e.target.closest('[data-owk]'), k = b && b.dataset.owk; if (!k) return;
      if (k === 'send') return navigator.share({ files: [file], text: msg }).catch((x) => { if (x.name !== 'AbortError') say('That did not work here. Save the picture instead.'); });
      if (k === 'copy') return navigator.clipboard.write([new ClipboardItem({ 'image/png': file })]).then(() => say('Copied. Paste it in your chat.'), () => say('Copying is blocked here. Save the picture instead.'));
      if (k === 'text') return navigator.clipboard.writeText(msg).then(() => say('Copied. Paste it with the picture.'), () => prompt('Copy this:', msg));
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); say('Saved to your downloads.');
    };
  }
  window.SrvWeek = { paint };
})();
