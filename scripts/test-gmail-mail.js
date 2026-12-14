// Email through the admin's own Gmail (a Google Apps Script web app, docs/gmail-script.js): the site posts each email
// with ADMIN_KEY, the script sends it. Google is stubbed here. Run: node scripts/test-gmail-mail.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; delete process.env.BREVO_API_KEY; delete process.env.SMTP_USER; delete process.env.RESEND_API_KEY;
process.env.ADMIN_KEY = 'adm-key'; process.env.GMAIL_SCRIPT_URL = 'https://script.google.com/macros/s/TEST/exec'; process.env.MAIL_FROM = 'Chess Club <me@gmail.com>';
const got = [], realFetch = global.fetch; let answer = { ok: true, left: 99 };
global.fetch = async (url, o) => { if (/script\.google\.com/.test(String(url))) { got.push({ url, o, body: JSON.parse(o.body) }); return { status: 200, json: async () => answer }; } return realFetch(url, o); };
const handler = require('../lib/app'), store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b || '{}'); } catch {} resolve({ status: this.code, ...j }); } }));
(async () => {
  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob');
  const u = await store.get('user:ann'); await store.set('user:ann', { ...u, admin: true });
  let r = await call('admin_email_all', { subject: 'Moved', text: 'Hi {name}: {link}', test: true }, A);
  ok('a test email goes through the Gmail script', r.ok && got.length === 1 && got[0].body.to === 'ann@x.io' && /Hi ann: http\S+\?signin=/.test(got[0].body.text), [r, got.map((x) => x.body)]);
  ok('with the admin key (so only this site can use the script), the subject and the sender name', got[0].body.key === 'adm-key' && got[0].body.subject === 'Moved' && got[0].body.name === 'Chess Club' && got[0].o.method === 'POST', got[0].body);
  got.length = 0;
  r = await call('admin_email_all', { subject: 'Moved', text: 'Hi {name}' }, A);
  ok('everyone gets one', r.sent === 2 && got.map((x) => x.body.to).sort().join() === 'ann@x.io,bob@x.io', r);
  answer = { ok: false, error: 'Gmail daily limit reached' }; got.length = 0;
  r = await call('admin_email_all', { subject: 'x', text: 'y', test: true }, A);
  ok('when the script says no, the admin sees why (not just "Server error")', r.status !== 200 && /daily limit/.test(r.error || ''), r);
  answer = { ok: true };
  r = await call('forgot', { email: 'bob@x.io' });
  ok('password reset emails use it too', r.ok && got.some((x) => x.body.to === 'bob@x.io' && /reset=/.test(x.body.text)), got.map((x) => x.body.to));
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
