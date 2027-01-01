// A pretend Google for the tests: signs ID tokens with its own key, and answers lib/google.js's question for the public keys.
const crypto = require('crypto');
const ID = process.env.GOOGLE_CLIENT_ID = 'test-id.apps.googleusercontent.com', pair = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), main = pair(), other = pair();
const real = global.fetch, G = { down: false, asked: 0 };
global.fetch = async (url, o) => { if (!String(url).startsWith('https://www.googleapis.com/oauth2/v3/certs')) return real(url, o); G.asked++; if (G.down) throw new Error('down'); return new Response(JSON.stringify({ keys: [{ ...main.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }), { headers: { 'cache-control': 'public, max-age=20000' } }); };
const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), sha = (s) => crypto.createHash('sha256').update(s).digest('base64url');
G.sign = (claims, { head = {}, key = main } = {}) => { const now = Math.floor(Date.now() / 1000), t = b({ alg: 'RS256', kid: 'k1', typ: 'JWT', ...head }) + '.' + b({ iss: 'https://accounts.google.com', aud: ID, iat: now, exp: now + 3600, email_verified: true, ...claims }); return t + '.' + crypto.sign('RSA-SHA256', Buffer.from(t), key.privateKey).toString('base64url'); };
// what the page sends after Google: { token, nonce }
G.as = (sub, email, more = {}, how) => { const nonce = crypto.randomBytes(24).toString('base64url'); return { nonce, token: G.sign({ sub, email, nonce: sha(nonce), ...more }, how) }; };
module.exports = Object.assign(G, { other, ID });
