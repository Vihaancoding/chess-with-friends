// Automatic Instagram posting. Auto.make(job) makes the reel that is due: scripts/autopost.js opens the site in a browser on GitHub's timer
// and calls it. Auto.panel() is the admin page's plan: which reels, how often, when, and what was posted. The server side is lib/autopost.js.
// Uses the page's globals: $, api, esc, setHTML, loadScript, clipOne, CLIP, Crowd.
(function () {
  const A = (window.Auto = { make, panel, now });
  async function rows(route) { const r = await api(route, { n: 20 }); return (r.ok && (r.games || r.moments)) || []; }
  // -> { blob, cap, sound, next }: next is what part 2 of a guess-the-rating reel needs tomorrow
  async function make(job, say = () => {}) {
    if (/^sw/.test(job.kind)) { if (!self.Slides) await loadScript('/slides.js'); return Slides.make(job.kind, { say }); }   // a swipe post: { pics, cap }
    $('#clipFmt').value = job.kind === 'crowd' ? 'mix' : job.kind;
    if (job.kind === 'crowd') { if (!self.Crowd) await loadScript('/crowd.js'); return Crowd.auto(job.test, say); }
    if (job.kind === 'cliff' || job.kind === 'tip') { if (!self.Clips) await loadScript('clips.js'); const o = await clipOne(null, say); return { blob: o.blob, cap: o.cap, sound: o.sound }; }
    if (job.part === 2) { const o = await clipOne({ id: job.id }, say, false, job); return { blob: o.blob, cap: o.cap, sound: o.sound }; }
    CLIP.skip = ['rate', 'cliff', 'tip', ...(job.skip || [])];                                   // the mix leaves out what has its own slot
    const [games, big] = [await rows('admin_clip_games'), await rows('admin_clip_moments')], list = job.kind === 'mix' && Math.random() < 0.5 ? [...big, ...games] : [...games, ...big]; let why = '';
    for (const row of list) {
      try { const o = await clipOne(row, say, job.kind !== 'mix', { part: job.part }); return { blob: o.blob, cap: o.cap, sound: o.sound, next: job.part === 1 ? { id: o.gid, card: o.card, seed: o.seed } : null }; }
      catch (e) { if (!e.skip) why = e.message; }
    }
    throw new Error(why || 'No new game fits this reel. Play some more games.');
  }

  // Post now: make the reel in this browser, upload it in pieces, and wait until Instagram has it
  // made: post this one instead of making one ({ pics, low, cap }: the swipe post on the page); at: where to say how it goes. -> true once it is up,
  // null if it was sent but it is not known whether it is up
  async function now(kind, made, at = '#apMsg') {
    const say = (t) => { if ($(at)) $(at).textContent = t; }, step = async (o) => { const r = await api('admin_post_now', o); if (!r.ok) throw new Error(r.error || 'The site did not answer.'); return r; };
    if (CLIP.busy) { say('Wait until the clip maker or the other post is done.'); return false; }
    const fmt = $('#clipFmt').value; let id = null, sent = false, to = 'Instagram', job = {}, end = '', up = false; clipAudioOn(); CLIP.busy = true; if ($('#apNow')) $('#apNow').disabled = true;
    try {
      say('Starting…'); const s = await step({ op: 'start', kind }); ({ id, job } = s); if (s.only) to = 'YouTube';
      const o = made || await make(job, (t) => say(t + ' Keep this page open.'));
      if (!o.pics && o.sound !== 'aac') throw new Error('This browser made the video without sound Instagram can use. Open the site in Chrome and press Post now there.');
      const files = o.pics ? [...o.pics, ...o.low] : Array.from({ length: Math.ceil(o.blob.size / 1e6) }, (_, i) => o.blob.slice(i * 1e6, (i + 1) * 1e6)), n = files.length, size = files.reduce((a, f) => a + f.size, 0);
      for (let i = 0; i < n; i++) {
        say(`Uploading… ${Math.round((i / n) * 100)}%`);
        const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(files[i]); });
        await step({ op: 'part', id, i, data });
      }
      sent = true; await step({ op: 'go', id, size, low: !!o.low, part: job.part, caption: o.cap, next: o.next }); say(`${to} is processing it…`);
      for (let i = 0; ; i++) {
        await new Promise((ok) => setTimeout(ok, 3000)); const s = await api('admin_post_now', { op: 'state', id });
        if (s.state === 'done') { end = `Posted to ${to}.`; up = true; break; }
        if (s.state === 'failed') throw new Error(s.error);
        if (i > 200) throw new Error('This is taking too long.');
      }
    } catch (e) { end = sent ? `Something went wrong: ${e.message || e} Check ${to} before you try again.` : `Not posted: ${e.message || e}`; if (id && !sent) await api('admin_post_now', { op: 'fail', id, part: job.part, why: e.message }).catch(() => {}); }
    finally { CLIP.busy = false; CLIP.skip = undefined; $('#clipFmt').value = fmt; }
    await panel(); say(end); if ($('#apNow')) $('#apNow').disabled = false; return up || (sent ? null : false);
  }

  // ---------- the admin page ----------
  const EVERY = { 0: 'off', 1: 'every day', 2: 'every 2 days', 3: 'every 3 days', 7: 'once a week' };
  function replyText(r) {
    const p = r.reply, n = p.now, many = (k) => `${k} ${k === 1 ? 'reply' : 'replies'}`;
    if (n) return `${n.sent ? `Sent ${many(n.sent)}.` : n.why ? '' : 'No new comments to answer.'}${n.why ? ` ⚠️ ${n.why}` : n.left ? ` ${n.left} more to go: press it again in a bit.` : ''}`.trim();
    if (p.why) return `⚠️ ${p.why}`;
    return `Tells each person the real answer is in part 2. ${p.sent ? `${many(p.sent)} sent so far.` : p.on ? 'Runs with the posting timer, about every half hour.' : ''}`;
  }
  async function panel(save) {
    const box = $('#autoBox'); if (!box) return;
    const r = await api('admin_autopost', save || {}); if (!r.ok) { if ($('#apMsg')) $('#apMsg').textContent = r.error || 'Could not save.'; return; }
    const ready = (r.ig || r.ytReady) && r.key, when = (t) => new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
    setHTML(box, `<b>${r.on ? '🟢 Posting by itself' : ready ? 'Ready, switched off' : 'Not set up yet'}</b>
      <label class="checkline" style="margin-top:8px"><input type="checkbox" id="apAuto" style="width:18px;height:18px;min-height:0;flex:none;accent-color:var(--green)"${r.auto ? ' checked' : ''}> Pick the best times for me</label>
      <div${r.auto ? '' : ' hidden'} data-apauto style="margin-top:6px"><select id="apN" aria-label="Reels a day" style="width:auto">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<option value="${n}"${n === (r.auto || 3) ? ' selected' : ''}>${n} reel${n > 1 ? 's' : ''} a day</option>`).join('')}</select></div>
      <div class="muted" style="font-size:.85rem">It tries different times of day, then uses the ones that get the most likes and comments. It takes turns between the reels that aren't off. If you want more reels than there are kinds, the "every day" ones go again with new content. From 5 a day, it uses every time it knows.${r.on && r.auto && r.pick ? ` <b>${r.pick.at.length ? `Today: ${esc(r.pick.at.map((x) => new Date(`2000-01-01T${x}`).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })).join(', '))} (${r.pick.learning ? 'still trying out times' : 'your best times so far'}).` : 'Next reel: tomorrow.'}</b>` : ''}</div>
      <label class="checkline" style="margin-top:8px"><input type="checkbox" id="apIg" style="width:18px;height:18px;min-height:0;flex:none;accent-color:var(--green)"${r.noIg ? '' : ' checked'}> Post to Instagram</label>
      <label class="checkline" style="margin-top:8px"><input type="checkbox" id="apYt" style="width:18px;height:18px;min-height:0;flex:none;accent-color:var(--green)"${r.yt ? ' checked' : ''}${r.ytReady || r.yt ? '' : ' disabled'}> Post to YouTube Shorts</label>
      <div class="muted" style="font-size:.85rem">${r.ytReady ? "Also counts for Post now. With both ticked, a reel goes to YouTube once it is up on Instagram. Swipe posts and Comments vs the computer are for Instagram only. Press Save the plan after a change." : 'Not set up: add YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET and YOUTUBE_REFRESH_TOKEN in Render.'}</div>
      <table style="margin:8px 0"><tbody>${Object.entries(r.kinds).map(([k, n]) => `<tr><td style="padding:3px 14px 3px 0">${esc(n[0].toUpperCase() + n.slice(1))}${k === 'rate' ? ' <span class="muted">(part 2 the next day)</span>' : ''}</td><td><select data-ape="${k}" style="width:auto">${Object.entries(EVERY).map(([v, t]) => `<option value="${v}"${+v === r.plan[k].every ? ' selected' : ''}>${t}</option>`).join('')}</select><span data-apat${r.auto ? ' hidden' : ''}> at <input type="time" data-apt="${k}" value="${esc(r.plan[k].at)}" style="width:auto"></span></td></tr>`).join('')}</tbody></table>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="primary" id="apOn"${ready || r.on ? '' : ' disabled'}>${r.on ? 'Stop posting' : 'Start posting'}</button><button type="button" id="apSave">Save the plan</button></div>
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px"><select id="apKind" aria-label="Which reel to post now" style="width:auto"><option value="">Pick a reel for me</option>${Object.entries(r.kinds).map(([k, n]) => `<option value="${k}">${esc(n[0].toUpperCase() + n.slice(1))}</option>`).join('')}</select><button type="button" id="apNow"${(r.ig || r.ytReady) && !CLIP.busy ? '' : ' disabled'}>Post now</button></div>
      <div class="muted" id="apMsg" role="status" style="font-size:.85rem;font-weight:600;margin-top:6px">${save ? 'Saved.' : `Times are your local time. ${r.gh ? 'Second timer: on. A reel can be about 15 minutes late.' : 'Second timer: not set up, so reels can be hours late.'}`}</div>
      <div style="margin-top:10px"><label class="checkline"><input type="checkbox" id="apReply" style="width:18px;height:18px;min-height:0;flex:none;accent-color:var(--green)"${r.reply.on ? ' checked' : ''}> Reply to comments on guess the rating (part 1)</label><button type="button" class="small" id="apReplyNow" style="margin-top:4px"${r.ig ? '' : ' disabled'}>Reply now</button>
      <div class="muted" id="apReplyMsg" role="status" style="font-size:.85rem;margin-top:3px">${esc(replyText(r))}</div></div>
      ${r.log.length ? `<ul style="margin:8px 0 0;padding-left:18px;font-size:.85rem;line-height:1.6">${r.log.slice(0, 8).map((l) => `<li>${l.ok ? '✅' : '⚠️'} ${esc(when(l.at))}: ${l.yt ? 'YouTube, ' : ''}${esc(r.kinds[l.kind] || l.kind)}${l.part ? ` part ${l.part}` : ''}${l.ok ? (l.link ? ` <a href="${esc(l.link)}" target="_blank" rel="noopener">see it</a>` : '') : `, ${esc(l.why || 'failed')}`}</li>`).join('')}</ul>` : ''}
      ${ready ? '' : `<details open style="margin-top:8px;font-size:.85rem"><summary>Set it up (once)</summary><ol style="margin:6px 0 0;padding-left:20px;line-height:1.55"><li>In Instagram, switch your account to Creator or Business (free).</li><li>On developers.facebook.com, make an app and add Instagram, with "API setup with Unified login" (it needs a business portfolio). Add your own account as an Instagram Tester, and accept the invite in Instagram.</li><li>Under Facebook Login for Business, Configurations, create one: system-user token, Instagram accounts, and only the permissions instagram_basic, instagram_manage_comments and instagram_content_publish. Then generate a token. If you pick 60 days, make a new one before it runs out.</li><li>In Render, open your site's Environment page and add it as INSTAGRAM_TOKEN. ${r.ig ? '✅ done' : ''}</li><li><button type="button" class="small" id="apKey">Copy a new posting key</button> and add it in two places as AUTOPOST_KEY: in Render, ${r.key ? '✅ done, ' : ''}and on GitHub in your repository's Settings, Secrets and variables, Actions, New repository secret.</li><li>On GitHub, open Actions, "Post reels", Run workflow with "test" ticked. It makes a reel without posting it. If it turns green, come back here and press Start posting.</li></ol><div class="muted">Never paste the token or the key anywhere else.</div></details>`}`);
    const plan = () => Object.fromEntries(Object.keys(r.kinds).map((k) => [k, { every: +box.querySelector(`[data-ape="${k}"]`).value, at: box.querySelector(`[data-apt="${k}"]`).value }])), tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const send = (on) => panel({ plan: plan(), tz, on, yt: $('#apYt').checked, noIg: !$('#apIg').checked, auto: $('#apAuto').checked ? +$('#apN').value : 0 });
    $('#apOn').onclick = () => send(!r.on); $('#apSave').onclick = () => send(r.on);
    $('#apNow').onclick = () => { if (confirm(`Make a reel and post it on your ${r.noIg ? 'YouTube' : r.yt ? 'Instagram and YouTube' : 'Instagram'} now? Everyone can see it.`)) now($('#apKind').value); };
    $('#apAuto').onchange = (e) => { box.querySelector('[data-apauto]').hidden = !e.target.checked; box.querySelectorAll('[data-apat]').forEach((x) => { x.hidden = e.target.checked; }); };
    const reply = async (v) => {                                                                // only this part changes, so unsaved times stay as they are
      const x = await api('admin_autopost', { reply: v }, { timeout: 150e3 }), m = $('#apReplyMsg'); if (!m) return; $('#apReplyNow').disabled = false;
      if (x.ok) { $('#apReply').checked = x.reply.on; m.textContent = replyText(x); } else m.textContent = x.error || 'That did not work. Try again.';
    };
    $('#apReply').onchange = (e) => reply(e.target.checked);
    $('#apReplyNow').onclick = (e) => { e.target.disabled = true; $('#apReplyMsg').textContent = 'Replying, a few seconds apart. This can take a minute…'; reply('now'); };
    if ($('#apKey')) $('#apKey').onclick = (e) => { const b = e.target, k = Array.from(crypto.getRandomValues(new Uint8Array(24)), (x) => x.toString(16).padStart(2, '0')).join(''); navigator.clipboard.writeText(k).then(() => { b.textContent = 'Copied: paste it in both places'; }).catch(() => prompt('Copy this key:', k)); };
  }
})();
