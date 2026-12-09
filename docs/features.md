# Feature details

The longer write-ups behind the README's feature list. Each section names the code and the tests.

## Ratings

Glicko-2 (`lib/rating.js`), one game per rating period, separate ratings for bullet/blitz/rapid/classical (category = base + 40×increment seconds). New players are provisional (shown with `?`) until their rating deviation drops below 110. Games that end before both players have moved are not rated.

## Game archive

when a game ends, the server saves it as `game:<id>` (no expiry) straight from the room's own record: the moves it validated, the result, the rating change and the opening. Each player gets a summary row in `games:<name>` (newest 1,000 kept in the list; the games themselves are never deleted). Saving is idempotent and is retried from the game's heartbeat until the room is marked archived, so a lost background task can't lose a game. Games need both players and at least one move to be saved. The profile lists, filters and sorts the rows in the browser. Opening a game loads the saved record and replays it in the normal game screen, using the same engine, opening matcher and review as a live game. Nothing there can change a game or an account. Computer and coach games stay on the device, as before.

## Play against a style

the `style_games` API returns a player's last 40 archived games in one response; the browser builds the profile in a Web Worker and caches it on the device until they play again (about a minute for 40 games). Each of their moves gets a short engine search that scores every legal move as seen 1, 2 and 3 moves ahead. Two small models are then fitted to their own choices: a **move model** (softmax over ~28 features per move: the loss at each search depth, check, capture, trade, sacrifice, threat, retreat, castling, which piece, recapture…), whose weights on the three loss columns capture how deep they look, so the bot misses the same kind of tactics they miss; and a **timing model** (least squares on log think time: phase, clock left, number of legal moves, forced moves, recaptures, close decisions…), which the bot samples from for each move. Every 5th game is held out first and the profile card shows how many of those moves the model predicted exactly, next to the engine alone. The clone plays their opening book first, then the move model; difficulty scales how much it cares about what the deeper search sees. Online games record each move's thinking time and clock; older games have no time data.

## Win streaks

Career statistics, separate from the Damage Report. Streaks count from each player's very first completed game. `lib/streaks.js` is pure: current and longest streak, wins, losses, draws, games, win rate and milestones (3, 5, 10, 15, 20, 50 in a row) are always rebuilt from the player's whole archive (`games:<name>`), oldest game first, and stored as `strk:<name>` (no migration). A rebuild means a game is never counted twice, duplicate result events change nothing, and the backfill for existing players is the same code (done when a profile or the board is opened, 40 players at a time). A loss or a draw resets the streak, the longest never goes down, and abandoned games, games under 2 moves and rows without a valid result do not count. Limit: the archive keeps each player's latest 1000 games; for someone with more the stats say so.

Where it shows: a **Win streaks** card in the lobby with the leaderboard's own look (tabs: streak, best streak, win rate with a 10-game minimum, wins, games; a tier badge for anyone on 3+; one line of commentary from the real numbers), rating-style cards on profiles, and a toast after a game for a milestone, a new record or the end of a streak of 3+ (once per game). Tests: `node scripts/test-streaks.js`, `node scripts/test-streaks-ui.js`.

## SHUT UP

A player in a live game can tell a spectator who is being disruptive to **SHUT UP**: a bar above the game chat lists the spectators (and every spectator message has the same action) for the two players only. The server records it in the game's room record (`room.shut`), announces it in the chat ("ann told cat to SHUT UP."), and the spectators of the game (not the two players, who keep playing) see a full-screen takeover with the silenced spectator's name (about 2 s, then back to the board; the clock and the game are not touched). The spectator can keep watching but the server refuses any new chat message from them; what they wrote before stays in the chat for everybody. If both players do it, it becomes a **DOUBLE SHUT UP** with a bigger takeover; one player's revoke ("Let them talk") leaves the other's in place. Rules enforced server-side (`game_shutup`, `game_shutup_revoke`): only the two players of a game in progress, only against someone watching (never the opponent or yourself), once per player and spectator, 20 s cooldown per player and 6 s between any two in a room. It ends with the game and a rematch starts clean. The takeover respects the sound setting and `prefers-reduced-motion` (a calm static version). Tests: `node scripts/test-shutup.js` (API, 39 checks) and `node scripts/test-shutup-ui.js` (four browsers).

## Camera and chat tabs

In a live game the two players get CAMERA and CHAT tabs beside the board. The camera is video only (never any audio or microphone), browser-to-browser WebRTC at 320x240, 15 fps and 140 kbps at most, never recorded or stored. Each player turns their own camera on (the browser asks); the server only relays the handshake (`cam_signal`), privately to the opponent, and only between the two players. Spectators can chat as before (set `GAME_CHAT_PLAYERS_ONLY=1` to keep a live game's chat to the two players; games played from a private room are only open to that room's members, chat included), and spectators can open the CAMERA tab to watch both players' cameras (receive only, at most 3 spectators per player at once, only while their tab is open). Test: `node scripts/test-camera-ui.js` (two real browsers with fake cameras).

## Puzzle trainer

**Puzzles** in the menu: authentic puzzles from the [Lichess puzzle database](https://database.lichess.org/#puzzles) (CC0), filtered by theme and difficulty, with an AI search ("difficult knight forks"), weakness and mixed training, hints, an engine-checked review and progress tracking. The puzzles live in a local index (`data/puzzles.tsv.gz`, built by `scripts/build-puzzles.js`); solutions stay on the server until a puzzle is finished. Setup, data, AI and configuration: [docs/puzzles.md](docs/puzzles.md).

## Profile pictures, GIFs and move stats

- **Profile pictures:** on your own profile, choose a picture; the browser shrinks it to a small square and saves it (`avatar_set`); a GIF or animated WebP up to 400 KB is saved as it is, so it stays animated. It shows next to names in the sidebar, players list, leaderboard, chats and rivalries; without one you get a coloured initial. Anyone can fetch `/api?r=avatar&n=<name>`; admins can clear someone's picture from the admin page.
- **GIFs in chat:** a GIF button next to every chat box. Pasting a link from Giphy, Tenor or Imgur works anywhere; set `GIPHY_API_KEY` to also get a search. The message is just the GIF's address, shown as a picture only for those sites.
- **Move stats (no leaderboard):** every finished game is judged move by move by Stockfish 19 lite (WebAssembly, `public/sfengine.js`) in signed-in players' browsers, in the background. `stats_job` hands a browser a game it did not play in, with the positions and a fixed depth (12, or 16 to recheck a likely mistake or blunder; `MS_DEPTH`/`MS_VERIFY_DEPTH` in `lib/app.js`); the browser searches them on one reused engine and sends the scores to `stats_submit`, which rates the moves and adds them to both players' totals (`mstat:<name>`) and move logs (`mlog:<name>`). Leases last 150 s; counting pauses while you play or the tab is hidden. The first backfill takes games from the last 90 days (up to 800). `STATS_VER` 6 counts every game afresh; `STATS_SERVER=1` makes a server count with its own engine (`lib/movestats.js`, tests). No leaderboard is shown. Tests: `node scripts/test-movestats-ui.js`, `node scripts/test-movestats.js`, `node scripts/test-brilliant.js`.
- **Server records (Hall of Fame):** `lib/records.js` (rules) + `records_get`, `admin_records_season` in `lib/app.js`. The categories are:
  - most brilliant moves in a game;
  - highest accuracy in a game (20+ moves);
  - most blunders in a game;
  - fastest checkmate;
  - longest win streak;
  - highest rating (not provisional);
  - biggest upset.

  How it works:
  - **Server data only:** values come from server data: the archived game (`archiveGame`), the streak rebuild, and Move stats. No route accepts a value.
  - **Engine records checked twice:** an engine-based record (brilliant moves, blunders, accuracy) only counts after a second, different browser re-checks the whole game. The lower reading counts (`rcheck:<id>`, `mrecheck:<id>`).
  - **Concurrency and duplicates:** there is one `records` document, written with compare-and-swap. Each game is offered once per category (`seen`), and each announcement has a create-once `recann:` key.
  - **Announcements:** they go out on the lobby channel (`record`). `public/records.js` shows an overlay: gold for brilliant and the others, fire with a counter for streaks, a red alert for blunders. Over a game it is only a toast.
  - **Seasons:** a calendar month by default, or N days, set by an admin. All-time records never reset, and past seasons are kept.
  - **What's left out:** private-room games and pass-and-play results.
  - **Starting records:** the first records are seeded quietly from current peak ratings and best streaks.

  Tests: `node scripts/test-records.js`, `node scripts/test-records-ui.js`.

## Anonymous matchmaking

**Play anonymous** (next to Create game on the home screen) opens a page (`public/matchmaking.js`, URL `/?anon`) that puts you in a queue for one time control (1+0, 3+0, 3+2, 5+0, 10+0, 15+10) and pairs you with a stranger near your rating. `lib/matchmaking.js` is pure: one queue entry per player, entries with no heartbeat for 20 s or older than 15 min are dropped, the longest-waiting player is paired first with the closest rating inside both players' windows (±100, widening by 50 every 10 s up to ±400; provisional players +100), never with themselves and not with the same opponent again within 10 minutes. The queue lives in one store document changed by compare-and-swap (`mm_join`, `mm_poll`, `mm_cancel`), so two servers can't pair the same player twice; the room code is reserved before the room is made and `mm_poll` re-creates a missing room. Games are rated as usual. While the game is live the server masks the room for both players: `White`/`Black` only, no names, ratings, avatars, chat, camera, spectators or rematch; at the end the snapshot is unmasked and the game screen shows who you played and their rating, and the review starts by itself. The Anonymous page is also a waiting room: each time control shows how many are searching (`mm_get` returns counts, never names), refreshed every 5 s. When someone starts searching and nobody is there to pair with yet, everyone online gets a toast, "Someone is waiting for an anonymous 3 + 0 game", with Join, which puts them straight into that search. It goes out at most once a minute per time control (a create-once `mmann:` key), and not to players in a live game or already searching. Tests: `scripts/test-matchmaking.js`, `scripts/test-matchmaking-ui.js`.

## Inactive, banned and deleted accounts in competitive cycles

Rules in `lib/cycles.js` (`sync`, `forfeit`, `unforfeit`, `inactView`), wiring in `lib/app.js` (`cycleSync`, `cycleGone`). A player is marked **inactive** when they miss every game of a cycle they could play (never pressed Play), or have no rated game for 14 days (`IDLE`). Inactive players are left out of the next draws but can play normal games; 3 rated games after being marked (`BACK`) put them back in from the next draw. The cycle card says why and shows the count (e.g. 1/3). Who is in is recomputed right after each cycle closes and whenever no cycle is running. A **banned** (any ban path, through `banChanged`) or **deleted** (`admin_delete`) account forfeits at once: every scheduled cycle game it hasn't played is decided for the opponent (completed, 1 point, no rating change, shown as "opponent forfeited"), a game being played finishes normally (and goes to the opponent if it ends unrated), no strike or penalty is given, and the account is not drawn again. An unban lets them be drawn again. **Admins** can mark any account inactive, or active again, from the Competitive cycles section of the admin page (`admin_cycle_inactive`, logged with who did it): an admin's mark doesn't lift by playing, and it gives the account's unplayed games in a running cycle to the opponents. Marking active works on any kind of inactive mark. Tests: `scripts/test-cycles-inactive.js`.
