// Admin "Email everyone": a test to the admin, the real send to every player's sign-up email ({name} filled in), one send
// per 10 minutes, admins only. The email service is stubbed. Run: node scripts/test-email-all.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; delete process.env.VERCEL; delete process.env.BREVO_API_KEY; delete process.env.SMTP_USER;
process.env.ADMIN_KEY = 'k'; process.env.RESEND_API_KEY = 'x'; process.env.MAIL_FROM = 'Chess <c@x.io>';
const sent = [], realFetch = global.fetch;
global.fetch = async (url, o) => { if (/resend\.com/.test(String(url))) { const b = JSON.parse(o.body); sent.push({ to: b.to[0], subject: b.subject, text: b.text }); return { ok: true, text: async () => '' }; } return realFetch(url, o); };
const handler = require('../lib/app'), store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b || '{}'); } catch {} resolve({ status: this.code, ...j }); } }));
(async () => {
  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const P = {}; for (const n of ['ann', 'bob', 'cat']) P[n] = await su(n);
  const u = await store.get('user:ann'); await store.set('user:ann', { ...u, admin: true });
  const msg = { subject: 'New link', text: 'Hi {name}, we moved to https://new.example' };
  ok('players cannot send it', (await call('admin_email_all', msg, P.bob)).status === 403, null);
  let r = await call('admin_email_all', { ...msg, test: true }, P.ann);
  ok('a test goes to the admin alone, name filled in', r.ok && sent.length === 1 && sent[0].to === 'ann@x.io' && sent[0].text === 'Hi ann, we moved to https://new.example', [r, sent]);
  sent.length = 0;
  r = await call('admin_email_all', msg, P.ann);
  ok('the real send reaches every player once, each with their own name', r.sent === 3 && r.total === 3 && sent.map((x) => x.to).sort().join() === 'ann@x.io,bob@x.io,cat@x.io' && sent.some((x) => x.text.startsWith('Hi bob,')), [r, sent]);
  ok('a second send within 10 minutes is refused', (await call('admin_email_all', msg, P.ann)).status === 429, null);
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
