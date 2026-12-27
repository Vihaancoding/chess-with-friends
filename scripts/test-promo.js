// Promotional email (lib/promo.js): preview, test, the real send, nobody twice, the unsubscribe link and its page. The email service is stubbed.
// Run: node scripts/test-promo.js
for (const k of ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'VERCEL', 'NETLIFY', 'SERVERLESS', 'BREVO_API_KEY', 'SMTP_USER', 'GMAIL_SCRIPT_URL']) delete process.env[k];
process.env.ADMIN_KEY = 'k'; process.env.RESEND_API_KEY = 'x'; process.env.MAIL_FROM = 'Chess <c@x.io>'; process.env.APP_URL = 'https://chess.example';
const sent = [], realFetch = global.fetch; let broken = null;
global.fetch = async (url, o) => { if (/resend\.com/.test(String(url))) { const b = JSON.parse(o.body); if (broken && broken(b.to[0])) return { ok: false, status: 429, text: async () => 'daily limit' }; sent.push(b); return { ok: true, text: async () => '' }; } return realFetch(url, o); };
const handler = require('../lib/app'), store = require('../lib/store'), { render, TEMPLATES } = require('../lib/promo');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const raw = (method, url, headers = {}, body) => new Promise((resolve) => handler({ method, url, headers, body }, { setHeader() {}, writeHead(c, h) { this.code = c; this.h = h; }, end(b) { resolve({ status: this.code, type: (this.h || {})['Content-Type'], body: String(b || '') }); } }));
const call = async (route, body, who) => { const r = await raw('POST', '/api?r=' + route, who ? { 'x-name': who.name, 'x-token': who.token } : {}, body); return { status: r.status, ...JSON.parse(r.body || '{}') }; };
const quiet = async (fn) => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };
(async () => {
  const P = {}; for (const n of ['ann', 'bob', 'cat', 'dan']) { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); P[n] = { name: r.name, token: r.token }; }
  await store.set('user:ann', { ...(await store.get('user:ann')), admin: true });
  const m = { subject: 'Hey {name}', head: 'Fancy a game?', text: 'Hi {name},\n\nTwo things:\n\n- one <b>\n- two\n\nBye', button: 'Play', to: 'daily', scope: 'server' };

  console.log('before sending');
  ok('players cannot use it', (await call('admin_promo', { ...m, send: true }, P.bob)).status === 403 && (await call('admin_promo', {}, null)).status >= 400 && !sent.length, sent);
  let r = await call('admin_promo', {}, P.ann);
  ok('it offers starting texts, and every one is complete', r.templates.length >= 3 && TEMPLATES.every((t) => t.subject && t.head && t.text && t.button && r.places.some((p) => p.id === t.to)), r);
  r = await call('admin_promo', { ...m, preview: true }, P.ann);
  ok('the preview says who gets it and sends nothing', r.to === 4 && r.off === 0 && !sent.length && /Hey ann/.test(r.subject), r);
  ok('typed HTML is shown as text, and dashes become a list', r.html.includes('one &lt;b&gt;') && !r.html.includes('one <b>') && /<ul[^>]*><li/.test(r.html), null);
  ok('an empty field is refused, and so is a sign-in link', (await call('admin_promo', { ...m, head: ' ', preview: true }, P.ann)).status === 400 && (await call('admin_promo', { ...m, text: 'x {link}', send: true }, P.ann)).status === 400, null);
  ok('the button only opens a page of the site', render({ ...m }, { name: 'a', site: 'https://chess.example', stop: '#' }).html.includes('href="https://chess.example/?daily"') && (await call('admin_promo', { ...m, to: 'https://evil.example', preview: true }, P.ann)).html.includes('href="https://chess.example/"'), null);
  r = await call('admin_promo', { ...m, test: true }, P.ann);
  ok('a test goes to the admin alone', r.test && sent.length === 1 && sent[0].to[0] === 'ann@x.io', [r, sent.length]);

  console.log('unsubscribing');
  const stopOf = (x) => /Stop these emails: (\S+)$/.exec(x.text)[1], path = (u) => u.replace('https://chess.example', '');
  const annStop = stopOf(sent[0]); sent.length = 0;
  ok('the link holds no address or name, nor a hash someone could check a guess against', !/ann|x\.io/.test(annStop) && !annStop.includes(require('crypto').createHash('sha256').update('ann@x.io').digest('hex').slice(0, 20)), annStop);
  let pg = await raw('GET', path(annStop));
  ok('opening the link only asks: mail programs open links by themselves', pg.status === 200 && /html/.test(pg.type) && /Stop these emails\?/.test(pg.body) && (await call('admin_promo', { ...m, preview: true }, P.ann)).off === 0, pg.status);
  pg = await raw('GET', path(annStop).replace(/k=.{4}/, 'k=0000'));
  ok('a changed link does nothing', pg.status === 400 && (await raw('POST', path(annStop).replace(/k=.{4}/, 'k=0000'))).status === 400 && (await raw('GET', '/api?r=mail_stop')).status === 400 && (await call('admin_promo', { ...m, preview: true }, P.ann)).off === 0, pg.status);
  pg = await raw('POST', path(annStop), {}, 'List-Unsubscribe=One-Click');
  r = await call('admin_promo', { ...m, preview: true }, P.ann);
  ok('confirming it takes them off the list', pg.status === 200 && /no more/.test(pg.body) && r.to === 3 && r.off === 1, [pg.status, r.to, r.off]);

  console.log('sending');
  broken = (to) => to === 'cat@x.io';
  r = await call('admin_promo', { ...m, send: true }, P.ann); const again = await call('admin_promo', { ...m, send: true }, P.ann);
  await quiet(() => handler.promoIdle());
  ok('a double click starts one sending', r.status === 200 && again.status >= 400, [r, again]);
  ok('it reaches everyone but the one who unsubscribed, by name', sent.map((x) => x.to[0]).sort().join() === 'bob@x.io,dan@x.io' && sent.find((x) => x.to[0] === 'bob@x.io').subject === 'Hey bob', sent.map((x) => x.to));
  ok('each has text, a designed page, and the mail program\'s own unsubscribe', sent.every((x) => x.html && x.text && x.headers['List-Unsubscribe'] === `<${stopOf(x)}>` && x.headers['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click') && stopOf(sent[0]) !== stopOf(sent[1]), sent[0] && sent[0].headers);
  r = (await call('admin_promo', {}, P.ann)).job;
  ok('the page is told what happened: 2 sent, 1 failed, and why', !r.busy && r.sent === 2 && r.failed === 1 && /daily limit/.test(r.why), r);
  broken = null; sent.length = 0;
  await call('admin_promo', { ...m, send: true }, P.ann); await handler.promoIdle();
  ok('sending it again only reaches the one it missed', sent.map((x) => x.to[0]).join() === 'cat@x.io', sent.map((x) => x.to));
  ok('and then nobody is left', (await call('admin_promo', { ...m, send: true }, P.ann)).status === 400 && sent.length === 1, null);
  ok('a different email goes out to all three', (await call('admin_promo', { ...m, head: 'Other', preview: true }, P.ann)).to === 3, null);
  await raw('POST', path(annStop) + '&on=1');
  ok('changing your mind puts you back', (await call('admin_promo', { ...m, head: 'Other', preview: true }, P.ann)).to === 4, null);
  await store.set('user:dan', { ...(await store.get('user:dan')), banUntil: Date.now() + 1e8 });
  ok('banned players are left out', (await call('admin_promo', { ...m, head: 'Other', preview: true }, P.ann)).to === 3, null);
  // the same address under a new name, and a name that every object "has"
  await call('admin_promo', { ...m, head: 'Third', send: true }, P.ann); await handler.promoIdle();
  await store.set('user:bob', { ...(await store.get('user:bob')), email: 'new@x.io' }); await store.set('user:cat', { ...(await store.get('user:cat')), name: 'constructor' });
  r = await call('admin_promo', { ...m, head: 'Third', preview: true }, P.ann);
  ok('who has had it goes by address: a new address gets it, a renamed account does not', r.to === 1 && r.had === 2, [r.to, r.had]);
  ok('a player called "constructor" gets it too', (await call('admin_promo', { ...m, head: 'Fourth', preview: true }, P.ann)).to === 3, null);
  // saving breaks while it sends: whoever got the email is not sent it again
  const set = store.set; let saves = 0; sent.length = 0;
  store.set = async (k, ...a) => { if (/^promo:/.test(k) && ++saves > 1) throw new Error('database down'); return set(k, ...a); }; broken = (to) => to === 'cat@x.io';
  await quiet(async () => { await call('admin_promo', { ...m, head: 'Fifth', send: true }, P.ann); await handler.promoIdle(); }); store.set = set; broken = null;
  r = await call('admin_promo', { ...m, head: 'Fifth', preview: true }, P.ann);
  ok('if saving fails halfway, nobody gets it twice', sent.length === 2 && r.to === 0 && (await call('admin_promo', {}, P.ann)).job.stopped, [sent.length, r.to]);
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
