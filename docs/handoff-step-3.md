# Handoff: step 3 (Online play, site side)

Plan: [architecture.md](architecture.md), "Build order", step 3. The game server's half is specified in [game-server-api.md](game-server-api.md) and is not built: it is TBLD_forge work for its own thread. Written 2026-11-29.

## Built and checked

- **Tables** (migration `0002_play`): `match` (format, best of, clock, source, rated, status, winner, end reason), `match_player` (seat, user, name, deck and deck version, games won, result), `match_game` (winner, reason, log), `open_game` (custom games and challenges, optional scrypt-hashed password), `queue_entry`.
- **Game server contract** ([game-server-api.md](game-server-api.md)) and the site's side of it (`src/lib/game-server.ts`): `POST /internal/matches` with each player's deck (basic lands by art number), seat tokens (JWT, HS256, 6 hours), events at `POST /api/internal/game-server` (`match_started`, `game_ended`, `match_ended`; repeated events change nothing). `/matches/<id>/play` sends a player to the game client with a fresh token in the URL fragment.
- **Stand-in game server**: `pnpm game:mock` implements the contract with "Win this game" and "Concede" buttons instead of Magic. Use it until TBLD_forge has the contract.
- **Play menu** (`/play`, "Play" in the header): counts (online, in queues, games in progress), the current match with "Go to match", challenges to and from you, one deck picker for every play button, and four tabs: Custom games, Queues, League and Tournaments (the last two disabled, "later"). Visitors see all of it; any play button opens a sign-in popup (Brett, 2026-11-29).
  - Custom games: create (best of 1 or 3, clock, optional password), open games list, Join (asks for the password when there is one), Cancel, Copy link (`/play/game/<id>`, a page with its own Join).
  - Challenges: "Challenge" beside each online player and on profiles. The challenged player sees it above the tabs, and as a notice in the corner on any other page.
  - Queues: Standard Casual (best of 1, 25 minutes). It pairs the two players who have waited longest. A disabled "Standard · Ranked" row stands in for step 5. Opt-in browser notification when someone joins a queue, while a site tab is open.
  - Live updates by server-sent events (`/api/play/events`). "Online" means a signed-in user has a site tab open.
- **Matches**: `/matches/<id>` shows players, decks (the exact version played, `/decks/<id>?v=N`; private decks hidden from others), result and reason, and each game's log. Players get "Go to match", and "Cancel match" until both have connected.
- **Profiles**: `/players/<username>` with match history, public decks and a Challenge button.
- **Rules that keep the lobby clean**: a player can't queue, host or join while in an unfinished match. When a match starts, both players' open games and queue entries are cleared. A player with no site tab open for a minute leaves the queue and their open games are cancelled. A match the game server refuses is recorded as aborted and the players see why.

`pnpm typecheck`, `pnpm test` (69 tests, with Postgres) and `pnpm build` pass. Run in Chromium with Playwright against the built app and the stand-in server, with two signed-in players and a visitor: the sign-in popup, a custom game created, seen live and joined, both players sent to the game with their tokens, a win recorded on the match page and profile, queue pairing, cancelling a match, a challenge seen as a notice on another page and accepted, and the play menu at phone width.

## Choices made that Brett may want to change

All in `apps/web/src/lib/play-config.ts` unless noted.

- Clock presets: 25 minutes per player per game (default), 15, 40, or no clock. The casual queue uses 25.
- Disconnect rule: a player disconnected for 3 minutes in a row loses the match.
- The casual queue is best of 1.
- Only Standard is offered: Duplex online is the game server's last change.
- A player can cancel a custom or queue match until both players have connected. Matches unfinished after 6 hours stop blocking the players.
- Challenges have no password. A challenge stays until accepted, declined or cancelled, or the challenger leaves the site for a minute.
- Match pages are public (not indexed by search engines); profiles list every match.
- The game server chooses who plays first (the contract suggests random, then the loser of the last game).

## Not done

1. **Game server** (TBLD_forge): items 1 to 6 in [game-server-api.md](game-server-api.md), "Order of the game server work". Until then, play runs against `pnpm game:mock`.
2. **Deploy**: `deploy/docker-compose.yml` passes `GAME_SERVER_URL`, `GAME_CLIENT_URL` and `WEB_INTERNAL_URL` to the web app; `GAME_SERVER_SECRET` goes in `deploy/.env`. The `game` service and the `play.` site in the Caddyfile are added when the game server has an image. Step 1's deploy items (VPS, domain, Discord, SMTP) still stand.
3. **One process**: live updates and "online" are kept in the web app's memory. Run one web app process.
4. **Discord queue alerts** wait for the Discord planning pass (a webhook per channel).
5. Step 1 and 2 leftovers: `TbldPool export-site`, the card-history backfill, the user and decklist import.

## Try it

```sh
pnpm --filter @tbld/web game:mock        # stand-in game server on :8091
pnpm dev                                  # with GAME_SERVER_URL and GAME_SERVER_SECRET in apps/web/.env
```

Sign up two accounts (two browsers), save a legal deck of implemented cards in each (the fixture's Test Bear and Test Forest work), and open `/play`.
