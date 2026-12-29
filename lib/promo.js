// Promotional email: a designed email to the players from the admin page ("bring people back", "what's new"…), with a button to a page of the
// site. Every one has a personal unsubscribe link, and people who used it never get another. The plain "Email everyone" (admin_email_all) is for
// notices about the site itself and account emails, and reaches everyone.
//   "mailoff:<id>" { at }   no promotional email to this address (kept by address, so it outlives a renamed or deleted account)
//   "mailkey" { k }          the secret behind the unsubscribe links and the ids (<id>: a keyed hash of the address), made once
//   "promo:<hash of the email>" { at, to: { <id>: 1 } }   who has had this email (30 days): sending it again only reaches the others
// It sends in the background, a few at a time, and the admin page follows along.
const crypto = require('crypto');
const PLACES = { home: ['The home page', '/'], daily: ["Today's puzzle", '/?daily'], puzzles: ['The puzzle page', '/?puzzles'], learn: ['The lessons', '/?learn'] };
const TEMPLATES = [
  { id: 'back', name: 'Come back and play', subject: '{name}, your friends are playing chess', head: 'Fancy a game?', text: "Hi {name},\n\nIt has been a while since we saw you at the board. Your friends are on Chess With Friends, and a game takes five minutes.\n\nYour rating and all your games are where you left them.", button: 'Play a game', to: 'home' },
  { id: 'daily', name: 'The daily puzzle', subject: 'Can you solve today\'s puzzle?', head: 'One puzzle a day', text: "Hi {name},\n\nThere is a new puzzle every day. Solve it to start a streak, and see how long you can keep it going.\n\nIt is easiest on Monday and hardest on Sunday.", button: "Solve today's puzzle", to: 'daily' },
  { id: 'new', name: "What's new", subject: 'New on Chess With Friends', head: "What's new", text: "Hi {name},\n\nHere is what we added:\n\n- Play a puzzle out: when it is solved, finish the game against the computer.\n- Fix your mistakes: puzzles made from your own games.\n\nCome and try them.", button: 'Try it', to: 'puzzles' },
  { id: 'friend', name: 'Invite a friend', subject: 'Who do you want to beat?', head: 'Bring a friend', text: "Hi {name},\n\nChess is better against someone you know. Send a friend the link below and play them today. They do not need an account.", button: 'Open the site', to: 'home' },
];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const sha = (x) => crypto.createHash('sha256').update(String(x)).digest('hex');

// the email for one person, as text and as a designed page (inline styles only: mail programs ignore the rest)
function render(m, { name, site, stop }) {
  const fill = (s) => s.replace(/\{name\}/g, name), url = site + PLACES[m.to][1], text = fill(m.text);
  const why = 'You get this because you have an account on Chess With Friends.';
  const parts = text.split(/\n{2,}/).map((p) => {
    const li = p.split('\n').filter((l) => l.trim()); if (li.length && li.every((l) => /^[-•] /.test(l.trim()))) return `<ul style="margin:0 0 16px;padding-left:22px">${li.map((l) => `<li style="margin:0 0 6px">${esc(l.trim().slice(2))}</li>`).join('')}</ul>`;
    return `<p style="margin:0 0 16px">${esc(p).replace(/\n/g, '<br>')}</p>`;
  }).join('');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(fill(m.subject))}</title></head>
<body style="margin:0;padding:0;background:#ecebe8"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ecebe8"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:Segoe UI,Helvetica,Arial,sans-serif">
<tr><td style="background:#302e2b;color:#ffffff;padding:18px 28px;font-size:17px;font-weight:700"><table role="presentation" cellpadding="0" cellspacing="0" style="color:#ffffff;font-size:17px;font-weight:700"><tr><td style="padding-right:12px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="11" height="11" style="background:#769656;font-size:0;line-height:0">&nbsp;</td><td width="11" height="11" style="font-size:0;line-height:0">&nbsp;</td></tr><tr><td width="11" height="11" style="font-size:0;line-height:0">&nbsp;</td><td width="11" height="11" style="background:#eeeed2;font-size:0;line-height:0">&nbsp;</td></tr></table></td><td>Chess With Friends</td></tr></table></td></tr>
<tr><td style="padding:28px 28px 8px;color:#302e2b;font-size:16px;line-height:1.55"><h1 style="margin:0 0 16px;font-size:26px;line-height:1.25">${esc(fill(m.head))}</h1>${parts}</td></tr>
<tr><td style="padding:4px 28px 32px"><a href="${esc(url)}" style="display:inline-block;background:#4a7a26;color:#ffffff;font-size:17px;font-weight:700;text-decoration:none;padding:14px 26px;border-radius:8px">${esc(fill(m.button))}</a></td></tr>
<tr><td style="border-top:1px solid #e3e1dd;padding:16px 28px 20px;color:#6b6864;font-size:13px;line-height:1.5">${why}<br><a href="${esc(stop)}" style="color:#6b6864">Stop these emails</a></td></tr>
</table></td></tr></table></body></html>`;
  return { subject: fill(m.subject), html, text: `${fill(m.head)}\n\n${text}\n\n${fill(m.button)}: ${url}\n\n--\n${why}\nStop these emails: ${stop}` };
}

module.exports = ({ store, fail, needAdmin, players, isBanned, sendMail, mailOn, appUrl, EMAIL_RE }) => {
  const SERVERLESS = !!(process.env.VERCEL || process.env.SERVERLESS || process.env.NETLIFY);
  const addr = (u) => String(u.email || '').trim().toLowerCase(), offKey = (h) => 'mailoff:' + h;
  let job = null;                                                             // the sending going on, or how the last one went

  async function secret() {
    const s = await store.get('mailkey'); if (s) return s.k;
    await store.create('mailkey', { k: crypto.randomBytes(32).toString('hex') }); return (await store.get('mailkey')).k;
  }
  const sign = (k, h) => crypto.createHmac('sha256', k).update('mailoff ' + h).digest('hex').slice(0, 32);
  const idOf = (k, u) => crypto.createHmac('sha256', k).update('address ' + addr(u)).digest('hex').slice(0, 40);   // keyed, so a link can't be used to test a guessed address
  const stopUrl = async (u) => { const h = idOf(await secret(), u); return `${appUrl()}/api?r=mail_stop&e=${h}&k=${sign(await secret(), h)}`; };

  function clean(b) {
    const one = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const m = { subject: one(b.subject, 150), head: one(b.head, 100), text: String(b.text || '').replace(/\r/g, '').trim().slice(0, 4000), button: one(b.button, 40), to: Object.hasOwn(PLACES, b.to) ? b.to : 'home' };
    if (!m.subject || !m.head || !m.text || !m.button) fail(400, 'Fill in the subject, the heading, the message and the button.');
    if (/\{link\}/.test(m.subject + m.head + m.text + m.button)) fail(400, 'Sign-in links ({link}) are not allowed here: people forward emails like this. The button opens the site.');
    return m;
  }
  const doneKey = (m) => 'promo:' + sha(JSON.stringify([m.subject, m.head, m.text, m.button, m.to])).slice(0, 32);
  // who gets it: one per address, not banned, not unsubscribed, not sent this same email before
  async function audience(me, scope, m) {
    const k = await secret(), seen = new Set(), all = [];
    for (const u of await players(me, scope)) { const e = addr(u); if (!u.guest && !isBanned(u) && EMAIL_RE.test(e) && !seen.has(e)) { seen.add(e); all.push({ name: u.name, email: u.email, id: idOf(k, u) }); } }
    const off = await store.getMany(all.map((u) => offKey(u.id))), had = ((await store.get(doneKey(m))) || {}).to || {};
    const on = all.filter((u, i) => !off[i]);
    return { to: on.filter((u) => !had[u.id]), off: all.length - on.length, had: on.filter((u) => had[u.id]).length };
  }
  async function sendOne(m, u) {
    const stop = await stopUrl(u), x = render(m, { name: u.name, site: appUrl(), stop });
    await sendMail(u.email, x.subject, x.text, { html: x.html, headers: { 'List-Unsubscribe': `<${stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
  }
  // A person is written down as reached before their email goes out, and taken off again if it fails. So if saving stops working halfway,
  // nobody gets the same email twice.
  async function run(m, to) {
    const j = job, key = doneKey(m), was = { ...((await store.get(key)) || {}).to }, save = () => store.set(key, { at: Date.now(), to: was }, 30 * 86400);
    let inRow = 0;
    for (let i = 0; i < to.length && !j.stopped; i += 4) {                     // a few at a time, gentle on the email service
      const four = to.slice(i, i + 4); for (const u of four) was[u.id] = 1;
      await save(); let undo = false;
      await Promise.all(four.map(async (u) => {
        try {
          if (await store.get(offKey(u.id))) { j.total--; return; }            // unsubscribed since the list was made
          await sendOne(m, u); j.sent++; inRow = 0;
        } catch (e) { delete was[u.id]; undo = true; j.failed++; j.why = String((e && e.message) || e).slice(0, 200); console.error('promotional email to', u.name, 'failed:', j.why); if (++inRow >= 8) j.stopped = true; }
      }));                                                                    // eight failures in a row: the day's limit is reached or the service is down
      if (undo) await save();
    }
  }

  const status = () => job && { busy: job.busy, sent: job.sent, failed: job.failed, total: job.total, stopped: !!job.stopped, why: job.why || '' };
  const routes = {
    // {}: the starting texts and how a sending is going. {preview} / {test} / {send}, each with the email's fields and scope
    async admin_promo(req, body) {
      const me = await needAdmin(req);
      if (!body.preview && !body.test && !body.send) return { templates: TEMPLATES, places: Object.entries(PLACES).map(([id, p]) => ({ id, name: p[0] })), mail: mailOn(), job: status() };
      const m = clean(body);
      if (body.preview) { const a = await audience(me, body.scope, m); return { ...render(m, { name: me.name, site: appUrl(), stop: '#' }), to: a.to.length, off: a.off, had: a.had }; }
      if (!mailOn()) fail(501, 'No email service is set up on this server.');
      if (body.test) {
        if (!me.email) fail(400, 'Your account has no email to send the test to.');
        try { await sendOne(m, me); } catch (e) { fail(502, `The email didn't go out: ${String((e && e.message) || e).slice(0, 300)}`); }
        return { test: true, to: me.email };
      }
      if (SERVERLESS) fail(501, 'Sending to everyone needs a host that stays on, such as Render.');
      if (job && job.busy) fail(409, 'An email is still being sent. Wait until it is done.');
      job = { busy: true, sent: 0, failed: 0, total: 0 };                      // taken before the first wait, so a double click can't start two
      const j = job;
      try { const { to } = await audience(me, body.scope, m); if (!to.length) fail(400, 'Everyone who can get this email has already had it.'); j.total = to.length; run(m, to).catch((e) => { j.stopped = true; j.why = String(e.message).slice(0, 200); }).finally(() => { j.busy = false; }); }
      catch (e) { job = null; throw e; }
      return { job: status() };
    },
  };

  // The link at the bottom of the email. Opening it only asks (mail programs open links by themselves to check them); the button, or the
  // mail program's own "Unsubscribe" (a POST), does it.
  async function page(req, res, url) {
    const h = String(url.searchParams.get('e') || ''), k = String(url.searchParams.get('k') || ''), good = /^[0-9a-f]{40}$/.test(h) && /^[0-9a-f]{32}$/.test(k) && crypto.timingSafeEqual(Buffer.from(sign(await secret(), h)), Buffer.from(k));
    let title, say, button = '';
    const form = (on, label) => `<form method="post" action="/api?r=mail_stop&amp;e=${h}&amp;k=${k}${on ? '&amp;on=1' : ''}"><button>${label}</button></form>`;
    if (!good) { title = 'This link does not work'; say = 'It may have been cut short. Open the link from the email again.'; }
    else if (req.method === 'POST' && url.searchParams.get('on')) { await store.del(offKey(h)); title = 'You are back on the list'; say = 'We will email you when there is something new.'; button = form(false, 'Stop these emails'); }
    else if (req.method === 'POST') { await store.set(offKey(h), { at: Date.now() }); title = 'Done, no more of these emails'; say = 'You will still get emails about your own account, such as a password reset.'; button = form(true, 'I changed my mind'); }
    else if (await store.get(offKey(h))) { title = 'These emails are already off'; say = 'You will not get any more of them.'; button = form(true, 'Turn them on again'); }
    else { title = 'Stop these emails?'; say = 'You will still get emails about your own account, such as a password reset.'; button = form(false, 'Stop these emails'); }
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{margin:0;background:#302e2b;color:#fff;font:17px/1.5 Segoe UI,Helvetica,Arial,sans-serif;display:grid;place-items:center;min-height:100vh}main{max-width:26rem;padding:24px}h1{font-size:1.6rem;line-height:1.25;margin:0 0 8px}p{margin:0 0 20px;color:#d3d1cd}button{font:inherit;font-weight:700;background:#4a7a26;color:#fff;border:0;border-radius:8px;padding:12px 20px;cursor:pointer}a{color:#d3d1cd;display:inline-block;margin-top:20px}</style></head>
<body><main><h1>${title}</h1><p>${say}</p>${button}<a href="/">Go to Chess With Friends</a></main></body></html>`;
    if (req.resume) req.resume();
    res.writeHead(good ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); res.end(html);
  }
  return { routes, page, idle: async () => { while (job && job.busy) await new Promise((r) => setTimeout(r, 10)); } };
};
module.exports.render = render; module.exports.TEMPLATES = TEMPLATES;
