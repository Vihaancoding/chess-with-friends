// Netlify Function: runs the same request handler as server.js (lib/app.js) for /api and /d/*.
// Netlify gives a Lambda-style event; this turns it into the small req/res surface lib/app.js uses
// (method, url, headers, body / writeHead, setHeader, end, headersSent).
process.env.SERVERLESS = '1';            // background work is awaited before answering, live updates go through Supabase
const handler = require('../../lib/app');

function toReq(event) {
  const qs = event.rawQuery ? '?' + event.rawQuery
    : event.queryStringParameters && Object.keys(event.queryStringParameters).length ? '?' + new URLSearchParams(event.queryStringParameters) : '';
  const headers = {};
  for (const [k, v] of Object.entries(event.headers || {})) headers[k.toLowerCase()] = v;
  const body = event.body == null ? '' : event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  // Netlify may hand over the function's own path; the app only needs to know it is the API
  const path = /^\/\.netlify\/functions\/api/.test(event.path || '') ? '/api' + (event.path.slice('/.netlify/functions/api'.length) || '') : event.path || '/api';
  return { method: event.httpMethod || 'GET', url: path + qs, headers, body, socket: {}, connection: {}, on() {}, once() {}, destroy() {} };
}

function toRes(resolve) {
  const headers = {}, chunks = [];
  const res = {
    statusCode: 200, headersSent: false, writableEnded: false,
    setHeader(k, v) { headers[k.toLowerCase()] = v; }, getHeader(k) { return headers[k.toLowerCase()]; }, removeHeader(k) { delete headers[k.toLowerCase()]; },
    writeHead(code, h) { res.statusCode = code; for (const [k, v] of Object.entries(h || {})) headers[k.toLowerCase()] = v; res.headersSent = true; return res; },
    write(d) { if (d != null) chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(String(d))); return true; },
    end(d) {
      if (res.writableEnded) return; res.write(d); res.writableEnded = res.headersSent = true;
      const buf = Buffer.concat(chunks), type = String(headers['content-type'] || '');
      const text = !headers['content-encoding'] && /^(text\/|application\/(json|javascript)|image\/svg)/.test(type);
      const out = {}; for (const [k, v] of Object.entries(headers)) if (k !== 'content-length') out[k] = String(v);   // Netlify sets the length of what it actually sends
      resolve({ statusCode: res.statusCode, headers: out, body: text ? buf.toString('utf8') : buf.toString('base64'), isBase64Encoded: !text });
    },
    on() { return res; }, once() { return res; },
  };
  return res;
}

exports.handler = (event) => new Promise((resolve, reject) => {
  const req = toReq(event);
  Promise.resolve(handler(req, toRes(resolve))).catch(reject);
});
exports._toReq = toReq;   // for tests
