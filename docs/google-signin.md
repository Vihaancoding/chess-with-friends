# Continue with Google

Off until `GOOGLE_CLIENT_ID` is set. Free; no secret key is needed.

1. Open [console.cloud.google.com](https://console.cloud.google.com) and pick or make a project.
2. **Google Auth Platform** (older name: **OAuth consent screen**) → **Get started**. App name: what people should see. Audience: **External**. Your email for both contacts.
3. **Audience** → **Publish app**. Without this only test users you list can sign in. Only the name, email and profile are asked for, so Google needs no review.
4. **Clients** → **Create client** → **Web application**. Under **Authorized redirect URIs** add the site's address with a `/` at the end, for example `https://your-site.onrender.com/`. It must match exactly. Add a second one if you change address later.
5. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`) into the host's environment variables as `GOOGLE_CLIENT_ID`. On Render, saving restarts the site. Google can take a few minutes to accept a new address.

## How it works

- `public/google.js` sends the person to Google with a one-time nonce; Google sends them back with a signed ID token after the `#`. `lib/google.js` checks the signature, who it was made for, its age, its nonce and that the email is verified.
- **New person:** picks a username (and a server code, by the same rules as any sign-up). No password.
- **The email already has an account:** its password once, or a new password. It is never opened straight away, because sign-up does not check addresses: someone else may have made that account. A new password signs everyone else out.
- **After that:** `gsub:<Google's account number>` points to the account, so a changed email at Google does not matter.
- Google refuses to sign anyone in inside another app's browser (Instagram, TikTok, ...). There the page says to open it in a normal browser.

Tests: `scripts/test-google.js`, `scripts/test-google-ui.js` (a pretend Google that signs real tokens).
