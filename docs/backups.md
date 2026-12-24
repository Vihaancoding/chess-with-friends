# Backups

The site copies its whole database (the `kv` table) about once a day while it is awake, into a private Supabase Storage bucket called `backups`. The admin page has a **Backups** panel: when the last copy was made, **Make a copy now**, and a **Download** button for each copy.

- Kept: the newest 7 days, then one a week for 4 weeks, and always the newest 3. If a new copy is much smaller than the one before, no old copy is removed and the panel says so.
- A copy over 12 MB is made once a week instead of daily, to save the hosts' monthly data.
- Only a host that runs the site all the time (Render, or `node server.js`) makes copies. Vercel and Netlify stop it after every answer, so there it is off.
- Every copy has its own name (day and time, UTC). One that was cut short is never listed, and is removed after the next good one.
- `BACKUPS=off` on the host turns the daily copy off.
- The copies are in the same Supabase project as the database. Download one now and then, so that losing the project doesn't lose both.
- **A copy holds everyone's email address and sign-in data. Keep it private, and never put it in this repository, which is public.**

## Putting something back

You need the downloaded `.gz` file (all its parts), Node, this repository, and the site's `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` (in Render: Environment).

1. For a full restore, suspend the site in Render first, so nobody plays while it runs. For one account this isn't needed; wait a minute afterwards, as the site remembers what it read for that long.
2. Look first. This changes nothing:

   ```bash
   SUPABASE_URL=… SUPABASE_SERVICE_KEY=… node scripts/restore-backup.js chess-2026-12-23-174501.1.gz
   ```

3. Put back what you need by adding `--write`: one row (`--key user:ann`), every row that starts so (`--prefix user:`), or everything (neither).

Nothing is ever deleted: anything newer than the copy that isn't in it stays. Restored rows go back to how they were at the time of the copy.

If the whole Supabase project is gone: make a new one, run `supabase.sql` in its SQL editor, restore everything with the new address and key, then put those two in Render.
