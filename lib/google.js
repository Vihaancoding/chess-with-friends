// "Continue with Google": checks the ID token that Google hands the page (public/google.js). Needs only GOOGLE_CLIENT_ID (docs/google-signin.md);
// without it the button is not there. Nothing here trusts the page: the signature, who it was made for, its age and its nonce are all checked.
const crypto = require('crypto');
const CERTS = 'https://www.googleapis.com/oauth2/v3/certs', ISS = ['https://accounts.google.com', 'accounts.google.com'];
const clientId = () => String(process.env.GOOGLE_CLIENT_ID || '').trim();
let keys = { at: 0, until: 0, list: [] };
async function load() {
  const r = await fetch(CERTS, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error('certs ' + r.status);
  const age = +(/max-age=(\d+)/.exec(r.headers.get('cache-control') || '') || [])[1] || 3600, j = await r.json();
  keys = { at: Date.now(), until: Date.now() + Math.min(age, 86400) * 1000, list: j.keys || [] };
}
async function keyFor(kid) {
  const hit = () => keys.list.find((k) => k.kid === kid && k.kty === 'RSA');
  if (Date.now() > keys.until || (!hit() && Date.now() - keys.at > 60e3)) await load();   // Google changes its keys now and then; made-up key names don't make us ask again and again
  return hit();
}
const part = (s) => { const o = JSON.parse(Buffer.from(s, 'base64url').toString('utf8')); if (!o || typeof o !== 'object') throw new Error('bad'); return o; };
// -> { sub, email, sure, name }, or null for a token that is not good. Throws only when Google's keys can't be fetched.
// sure: Google itself runs this address (Gmail, or a company's own Google), so whoever holds the Google account holds the mailbox today
async function verify(token, nonce) {
  const p = String(token || '').split('.'); let head, x;
  if (!clientId() || p.length !== 3 || token.length > 6000 || !/^[\w-]{20,100}$/.test(String(nonce || ''))) return null;
  try { head = part(p[0]); x = part(p[1]); } catch { return null; }
  if (head.alg !== 'RS256') return null;
  const jwk = await keyFor(String(head.kid || '')); if (!jwk) return null;
  try { if (!crypto.verify('RSA-SHA256', Buffer.from(p[0] + '.' + p[1]), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(p[2], 'base64url'))) return null; } catch { return null; }
  const now = Date.now() / 1000, email = String(x.email || '').trim().toLowerCase();
  if (x.aud !== clientId() || !ISS.includes(x.iss) || !(x.exp > now) || !(x.iat < now + 300)) return null;
  if (x.nonce !== crypto.createHash('sha256').update(String(nonce)).digest('base64url')) return null;
  if (!/^\d{1,64}$/.test(String(x.sub || '')) || !email || x.email_verified !== true) return null;
  return { sub: String(x.sub), email, sure: /@gmail\.com$/.test(email) || !!x.hd, name: String(x.given_name || x.name || '') };
}

module.exports = ({ store, fail, getUser, saveUser, ekey, NAME_RE, pub, signup, login, setPassword, newRecovery, server1Open }) => {
  const skey = (sub) => 'gsub:' + sub, out = (u, more) => ({ ...pub(u), token: u.token, ...more });
  async function who(body) {
    if (!clientId()) fail(404, 'Google sign-in is not set up on this site.');
    let g; try { g = await verify(body.token, body.nonce); } catch (e) { console.error('Google keys:', e && e.message); fail(503, 'Could not reach Google. Try again in a moment.'); }
    return g || fail(401, 'That Google sign-in has expired. Press Continue with Google again.');
  }
  // the account this Google account opens. Both sides must say so: a name can be deleted and taken again by someone else
  async function mine(g) { const m = await store.get(skey(g.sub)), u = m && (await getUser(m.name)); if (u && u.gsub === g.sub) return u; if (m) await store.del(skey(g.sub)); return null; }
  async function byEmail(g) { const m = await store.get(ekey(g.email)); return m ? getUser(m.name) : null; }
  async function tie(u, g) {
    if (u.gsub && u.gsub !== g.sub) fail(409, 'This account is already connected to another Google account.');
    if (!(await store.create(skey(g.sub), { name: u.name })) && !(await mine(g))) fail(409, 'Busy, try again.');
    u.gsub = g.sub; await saveUser(u);
  }
  // a username to start from: free, and made of their first name
  async function idea(g) {
    const b = (g.name.normalize('NFKD').replace(/[^A-Za-z0-9_-]/g, '') || 'player').slice(0, 12);
    for (const n of [b, ...Array.from({ length: 4 }, () => b + crypto.randomInt(10, 999))]) if (NAME_RE.test(n) && !(await getUser(n))) return n;
    return '';
  }
  return {
    // signs in, or says what is still missing: a username (need: 'name'), or the password of the account that has this email (need: 'link')
    async google_in(req, body) {
      const g = await who(body), u = await mine(g); if (u) return out(u);
      // The account with this email may have been made by someone else, as sign-up never checks an address: signing in to it straight away would put
      // its real owner in an account whose password a stranger knows. So they prove it is theirs, or set a new password, which shuts everyone else out.
      const e = await byEmail(g); if (e) return { need: 'link', email: g.email, canReset: g.sure };
      return { need: 'name', email: g.email, idea: await idea(g), code: !(await server1Open()) && !(await store.get('areq:ok:' + g.email)) };
    },
    async google_up(req, body) {
      const g = await who(body); if (await mine(g)) return out(await mine(g));
      return signup({ username: body.username, server: body.server }, g);
    },
    async google_link(req, body) {
      const g = await who(body), e = await byEmail(g); if (!e) fail(409, 'That account is gone. Press Continue with Google again.');
      if (body.reset) {
        if (!g.sure) fail(403, 'Use the password of this account, or "Forgot password?" on the Log in tab.');
        await setPassword(e, String(body.password || '')); const recovery = newRecovery(e); await tie(e, g); return out(e, { recovery });
      }
      await login({ email: g.email, password: body.password }); const u = await getUser(e.name); await tie(u, g); return out(u);
    },
  };
};
Object.assign(module.exports, { verify, clientId });
