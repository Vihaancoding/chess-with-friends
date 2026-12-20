# Guest-first play

Two people with no account play each other, build a rivalry, and turn it into a private club (a server).
Code: `lib/guestplay.js` (routes), `public/guest.js` (pages). Tests: `scripts/test-guest.js`, `scripts/test-guest-ui.js`.

## How it works
- A guest is a 7-day account (`u.guest`) in a hidden guest area (server `g`, never in the servers list). Guests can call only the routes in `GUEST_OK` (lib/app.js).
- The rivalry is the guest room itself: `room.match` is a marathon that scores each game as it ends; `room.guest` holds the invite, the keep votes and the club. Guest games are unrated, unlisted and off every leaderboard. At most 3 games.
- "Keep this rivalry" opens the club preview; creating the club makes a server entry (its code is the invite code), turns the creator into a real account, archives the guest games into the club as Match #1-3 and starts a waiting game. The friend's card then offers Join (`guest_club_join`).
- A signed-in member can copy a guest link (`guest_link`). That guest plays in the member's server and signs up there to rematch.

## Behaviour to know about
- The Damage Report in the club preview is the move-based estimate unless a game engine ran on the host.
- Club members are not on the club leaderboard until they play rated games. The carried rivalry score shows on the Rivalries page and in the waiting game.
- When a member-invited guest signs up they get a new waiting game, not a seat in the finished one. The member sees it in their lobby; they are never seated without their say.

## Limits and switch
- Per network: `GUEST_GAMES_PER_HOUR` (default 12), `GUEST_JOINS_PER_HOUR` (30), `CLUBS_PER_DAY` (3).
- The network is `x-real-ip`, else the last `x-forwarded-for` entry, else the socket address.
- Admin > Features > "Guest play" turns new guest games and invite links off (games already running continue).

## Growth hooks
- **Share your score:** the result card's "Challenge another friend" makes a second guest link (`guest_challenge`) to a new game of the guest's own and shares "I'm up 2–1 on Sam at chess…" (Web Share, else copy). The same link is reused until someone opens it; the host sees "<name> took your challenge" beside the board.
- **Club invite message:** the codes screen and any club member's waiting game have a copy button (`club_invite`): "Join <club> on Chess. Sign up with the club code …" with a `/?join=CODE` link.
- Landing, invite page and game work at phone width.

## Stability test (property-based)

`node scripts/test-guest-prop.js` (`RUNS=200 STEPS=30` for more; `SEED=<n>` replays one). No dependencies: a seeded generator picks random action sequences (play to a random end, rematch taps, keep, preview, club create/join, challenge links, forbidden routes, junk input, bad tokens) on two guests, and checks after every step that both players see the same score, the score equals the games played (1 point each), never more than 3 games, rematch rules, unrated games, no 5xx, and that games move into the club with their Match numbers. A failure prints the seed and the shortest failing action list.

Known quirk it found: a game with no moves (resigned before the first move) counts in the score but is not archived, so it does not appear as a Match in the club.
