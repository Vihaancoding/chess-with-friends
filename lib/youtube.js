// Posting a finished reel to the owner's YouTube channel as a Short, after Instagram or instead of it (lib/autopost.js).
// Env: YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN (made once, with the youtube.upload permission only).
const BW = require('./bw');
const ready = () => ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET', 'YOUTUBE_REFRESH_TOKEN'].every((k) => !!process.env[k]);
async function ask(url, o, what) {
  let r; try { r = await fetch(url, { ...o, signal: AbortSignal.timeout(120e3) }); } catch { throw new Error(`YouTube did not answer (${what}).`); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`YouTube said no (${what}): ${String(j.error_description || (j.error && j.error.message) || j.error || r.status).replace(/<[^>]*>/g, '').slice(0, 200)}${j.error === 'invalid_grant' ? ' Make a new YOUTUBE_REFRESH_TOKEN.' : ''}`);
  return { r, j };
}
// the caption's first line is the title (100 characters at most); YouTube allows no < or > in either
function words(caption) {
  const text = String(caption || '').replace(/[<>]/g, ''), first = Array.from(text.split('\n')[0].trim() || 'Chess');
  return { title: (first.length > 90 ? first.slice(0, 89).join('') + '…' : first.join('')) + ' #shorts', description: Array.from(text).slice(0, 1200).join('') };
}
// -> the Short's link. One try only: a lost answer must not post it twice. sending() runs just before the video itself goes
async function upload(video, caption, sending = async () => {}) {
  const env = process.env, { j } = await ask('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: env.YOUTUBE_CLIENT_ID, client_secret: env.YOUTUBE_CLIENT_SECRET, refresh_token: env.YOUTUBE_REFRESH_TOKEN, grant_type: 'refresh_token' }) }, 'signing in'), auth = { Authorization: `Bearer ${j.access_token}` };
  const { r } = await ask('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(video.length) }, body: JSON.stringify({ snippet: { ...words(caption), categoryId: '20' }, status: { privacyStatus: 'public', selfDeclaredMadeForKids: false } }) }, 'starting the upload');
  const to = r.headers.get('location') || ''; if (!/^https:\/\/[a-z0-9.-]+\.googleapis\.com\//.test(to)) throw new Error('YouTube gave no address to upload to.');
  await sending(); const { j: v } = await ask(to, { method: 'PUT', headers: { ...auth, 'Content-Type': 'video/mp4' }, body: video }, 'uploading'); BW.add(video.length);
  if (!/^[\w-]{5,20}$/.test(v.id || '')) throw new Error('YouTube did not confirm the upload. Check your channel.');
  if (v.status && v.status.privacyStatus !== 'public') throw new Error(`YouTube took it, but made it ${v.status.privacyStatus}. Open YouTube Studio.`);
  return `https://www.youtube.com/shorts/${v.id}`;
}
module.exports = { ready, words, upload };
