// Email through your own Gmail, for a host that can't send email (Render's free plan blocks SMTP). Free, no card.
// Setup (about 5 minutes, once):
//   1. Go to script.google.com, signed in with the Gmail account that should send the emails. Click "New project".
//   2. Delete what's in the editor and paste this whole file. Nothing to fill in: the first email the site sends teaches
//      the script your site's key (it is kept in Project Settings > Script Properties as KEY), and from then on only
//      that key works. Changed ADMIN_KEY on Render? Delete KEY there and the next email teaches it the new one.
//   3. Click Deploy > New deployment > the gear > Web app. "Execute as": Me. "Who has access": Anyone. Click Deploy.
//   4. Google asks for permission: Authorize access > your account > Advanced > "Go to … (unsafe)" > Allow.
//      ("Unsafe" only means Google hasn't reviewed your own script; it can only send email as you.)
//   5. Copy the "Web app URL" and add it on Render (Environment) as GMAIL_SCRIPT_URL. Render restarts by itself.
// Already set up before promotional emails were added? They go out as plain text until you paste this file over the old one and
// deploy it again: Deploy > Manage deployments > the pencil > Version: New version > Deploy. The URL stays the same.
// Gmail lets a script send to about 100 people a day; the site tells you if some didn't go out.
function doPost(e) {
  var d = JSON.parse(e.postData.contents || '{}'), key = String(d.key || '').trim();
  if (!key) return reply({ ok: false, error: 'no key sent' });
  var props = PropertiesService.getScriptProperties(), kept = props.getProperty('KEY');
  if (!kept) props.setProperty('KEY', kept = key);   // first email: remember this site's key
  if (key !== kept) return reply({ ok: false, error: 'wrong key (this script learnt another key: delete KEY in Project Settings > Script Properties, then try again)' });
  if (MailApp.getRemainingDailyQuota() < 1) return reply({ ok: false, error: 'Gmail daily limit reached' });
  var mail = { to: String(d.to), subject: String(d.subject), body: String(d.text), name: String(d.name || 'Chess With Friends') };
  if (d.html) mail.htmlBody = String(d.html);   // the designed version of a promotional email
  MailApp.sendEmail(mail);
  return reply({ ok: true, left: MailApp.getRemainingDailyQuota() });
}
function reply(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
