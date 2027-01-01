// The admin page's "Promotional email" panel: pick a starting text, change it, see it as it will arrive, test it, send it (lib/promo.js).
// Uses the page's globals: $, api, esc, setHTML, view.
(function () {
  const F = ['subject', 'head', 'text', 'button', 'to', 'scope'];
  let T = [], timer = 0, seq = 0, counts = null, mail = false;
  const val = () => Object.fromEntries(F.map((k) => [k, $('#pm_' + k).value]));
  const say = (t, bad) => { const o = $('#pmOut'); o.textContent = t; o.style.color = bad ? '#fa7c6d' : ''; };
  const people = (n) => `${n.toLocaleString()} ${n === 1 ? 'person' : 'people'}`;

  async function panel() {
    const r = await api('admin_promo'); if (!r.ok) { setHTML($('#promoBox'), `<div class="muted">${esc(r.error || 'Could not load this.')}</div>`); return; }
    T = r.templates; mail = r.mail;
    const inp = (k, label, max) => `<label class="pmf">${label}<input id="pm_${k}" maxlength="${max}"></label>`;
    setHTML($('#promoBox'), `<p class="muted pmnote">An email to get people playing again. {name} becomes each player's name. Every email has a link to stop them, and anyone who used it is left out. For news about the site itself, such as a new address, use "Email everyone" above.</p>
      <div class="pmgrid"><form id="pmForm">
        <label class="pmf">Start from<select id="pmTpl">${T.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></label>
        ${inp('subject', 'Subject', 150)}${inp('head', 'Heading', 100)}
        <label class="pmf">Message<textarea id="pm_text" rows="9" maxlength="4000"></textarea></label>
        <div class="pmtwo">${inp('button', 'Button', 40)}<label class="pmf">The button opens<select id="pm_to">${r.places.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label></div>
        <label class="pmf">Send to<select id="pm_scope"><option value="server">Players on this server</option><option value="all">Players on every server</option></select></label>
        <div class="muted" id="pmWho" role="status"></div>
        <div class="pmtwo"><button type="button" id="pmTest" ${mail ? '' : 'disabled'}>Send me a test</button><button class="primary" id="pmSend" disabled>Send</button></div>
        <div id="pmOut" role="status">${mail ? '' : 'No email service is set up on this server, so nothing can be sent yet.'}</div>
      </form><div id="pmView" role="img" aria-label="Preview of the email"></div></div>`);
    if (!$('#pmView').shadowRoot) $('#pmView').attachShadow({ mode: 'open' });                                // the site's own styles stay out of the preview
    use(T[0]);
    $('#pmTpl').onchange = (e) => use(T.find((t) => t.id === e.target.value));
    $('#pmForm').addEventListener('input', (e) => { if (e.target.id !== 'pmTpl') soon(); });
    $('#pmForm').onsubmit = (e) => { e.preventDefault(); send(); };
    $('#pmTest').onclick = async () => { say('Sending the test…'); const x = await api('admin_promo', { ...val(), test: true }); say(x.ok ? `Test sent to ${x.to}.` : x.error || 'Could not send.', !x.ok); };
    if (r.job && r.job.busy) follow();
  }
  function use(t) { for (const k of ['subject', 'head', 'text', 'button', 'to']) $('#pm_' + k).value = t[k]; preview(); }
  const soon = () => { seq++; counts = null; $('#pmSend').disabled = true; clearTimeout(timer); timer = setTimeout(preview, 500); };
  async function preview() {
    const n = ++seq; clearTimeout(timer); counts = null; $('#pmSend').disabled = true;
    const r = await api('admin_promo', { ...val(), preview: true }); if (n !== seq || !$('#pmView')) return;
    if (!r.ok) { $('#pmWho').textContent = r.error || 'Could not make the preview.'; return; }
    $('#pmView').shadowRoot.innerHTML = r.html.slice(r.html.indexOf('<body'));   // every typed word is escaped in lib/promo.js
    counts = r;
    $('#pmWho').textContent = `${r.to ? `Goes to ${people(r.to)}.` : 'Nobody left to send this to.'}${r.had ? ` ${people(r.had)} already had this email.` : ''}${r.off ? ` ${people(r.off)} unsubscribed.` : ''}`;
    const b = $('#pmSend'); b.textContent = r.to ? `Send to ${people(r.to)}` : 'Send'; b.disabled = !mail || !r.to || sending;
  }
  let sending = false;
  async function send() {
    if (!counts || !counts.to || sending || !confirm(`Send "${counts.subject}" to ${people(counts.to)}? This can't be undone.`)) return;
    sending = true; $('#pmSend').disabled = true; say('Starting…');
    const r = await api('admin_promo', { ...val(), send: true });
    if (!r.ok) { sending = false; say(r.error || 'Could not send.', true); return preview(); }
    follow();
  }
  async function follow() {
    sending = true; $('#pmSend').disabled = true;
    const r = await api('admin_promo'), j = r.ok && r.job;
    if (r.ok && !j) { sending = false; say('The site restarted while sending. Press Send again: only the people who have not had it will get it.', true); return preview(); }
    if (!j || j.busy) { if (j) say(`Sending… ${j.sent} of ${j.total}`); setTimeout(() => { if ($('#pmOut')) follow(); }, 1500); return; }
    sending = false;
    say(`Sent to ${people(j.sent)}.${j.failed ? ` ${j.failed} did not go out${j.stopped ? ', so it stopped (often the email service\'s daily limit)' : ''}: ${j.why}. Send again later: only the rest will get it.` : j.stopped ? ` It stopped early: ${j.why}. Send again to reach the rest.` : ''}`, !!(j.failed || j.stopped));
    preview();
  }
  self.Promo = { panel };
})();
