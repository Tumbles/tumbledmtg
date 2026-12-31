# Game server contract

What the TBLD_forge game server must do for the site's online play. The site's side is built (step 3); `apps/web/scripts/mock-game-server.ts` implements this contract without playing Magic and is the reference for anything this page leaves unclear. Written 2026-11-29.

## Overview

1. Two players agree to play on the site (custom game, challenge or queue). The site records the match and calls `POST /internal/matches` on the game server.
2. Each player's browser goes to `GAME_CLIENT_URL/match/<matchId>#token=<seat token>`. The game server serves the game client at that path. The client connects to `/ws?match=<matchId>&token=<seat token>`.
3. When every seat has connected (or, in a tournament match, when both players are ready or the ready countdown ends), the game server starts game 1 and posts `match_started`. After each game it posts `game_ended`; after the last, `match_ended`.

## Configuration

Both sides share one secret, `GAME_SERVER_SECRET`. The site sets:

| Variable | Meaning |
|---|---|
| `GAME_SERVER_URL` | Where the site calls the game server (inside Docker: `http://game:8091`) |
| `GAME_CLIENT_URL` | Where players' browsers open matches (`https://play.tumbledmtg.com`); defaults to `GAME_SERVER_URL` |
| `GAME_SERVER_SECRET` | Shared secret: bearer token both ways and the seat token key |
| `WEB_INTERNAL_URL` | Where the game server reaches the site (inside Docker: `http://web:3000`); sent as `eventsUrl` |

## Site → game server

Every call carries `Authorization: Bearer <GAME_SERVER_SECRET>`. Anything else gets 401.

### `POST /internal/matches`

```json
{
  "matchId": "Xq3v9kTzP0aL",
  "format": "standard",
  "bestOf": 3,
  "clock": { "seconds": 1320 },
  "competitive": true,
  "readySeconds": 300,
  "sideboardSeconds": 120,
  "disconnectSeconds": 180,
  "players": [
    {
      "seat": 1,
      "userId": "k2J…",
      "name": "Brett",
      "deck": {
        "main": [{ "name": "Searing Touch", "count": 4 }, { "name": "Mountain", "count": 20, "art": 69 }],
        "sideboard": [{ "name": "Test Elf", "count": 2 }]
      }
    },
    { "seat": 2, "userId": "…", "name": "…", "deck": { "main": [], "sideboard": [] } }
  ],
  "eventsUrl": "http://web:3000/api/internal/game-server",
  "returnUrl": "https://tumbledmtg.com/matches/Xq3v9kTzP0aL"
}
```

- `clock`: each player's time for the whole match, shared by all its games. It runs while the engine waits for that player's decision, but not during sideboarding. `null` means no clock. A player whose time runs out loses the match (`timeout`).
- `sideboardSeconds`: time for each player to sideboard before each game after the first, separate from the clock. The next game starts when each player has either confirmed a deck or run out of sideboarding time. A player who runs out plays the deck from the previous game, without any of the unconfirmed changes. Running out of sideboarding time is not a loss.
- `wins`: optional, the games each seat has before game 1, by seat (a tournament Grand Final sends `[1, 0]`).
- `bestOf`: 1, 3 or 5. A match never ends drawn. It ends when a player has won more than half of `bestOf` games, or when at least `bestOf` games have been played and one player has won more games than the other. Otherwise the players play another game, until one player leads or a clock runs out. After a drawn game, the player who chose who plays first in that game chooses again (without choosing built, the same player plays first).
- `competitive`: `true` for ranked, league and tournament matches. In these, once a player switches the TumbleBot button on in a game, it is switched off and locked for the rest of that game as soon as both an opponent's turn and their own turn have ended (extra turns in a row count as one). Missing means `false`.
- `spectators`: `true` when the match may be watched (every source but `queue` and `league`: Brett, 2026-12-30). Missing means `false`. See "Watching" below.
- `readySeconds`: tournament matches only; `null` otherwise. The client shows a countdown of this length from the moment the match is created, with a Ready button for each player. Game 1 starts when both players have pressed Ready, or when the countdown ends if that is sooner. Clocks don't run before game 1 starts. With `null`, game 1 starts when every seat has connected.
- `disconnectSeconds`: a player who is disconnected this long in a row loses the match (`disconnect`). A player who never connects counts as disconnected from the moment the match is created, or from the end of the ready countdown when there is one. If no player has connected after this long, the match ends with no result (`abandoned`).
- `deck`: card names as in the site's card data (`cards.json`, from `TbldPool export-site`). `art` is a basic land's version number (`Mountain|TBLD|69`); without it, use the default version. The site only sends decks that are legal and contain only implemented cards.
- `returnUrl`: the client's "back to the site" link after the match.
- Play vs AI (site source `ai`, unrated, no clock): a player may have `"ai": true` and no `userId`. Forge's AI plays that seat with its deck; it has no seat token, never disconnects, never sideboards, and the match starts as soon as the person connects. At least one player must be a person.
- Who plays first is the game server's choice (random for game 1; in best of 3, the loser of the previous game chooses, or plays first if choosing isn't built yet).

Responses: `201` created; `200` if a match with this ID already exists (the call is idempotent); `400` `{ "error": "…", "unknownCards": ["…"] }` when a deck names a card the server doesn't have; `503` when the server takes no more matches. On anything but 200/201 the site marks the match aborted and shows the players that it couldn't start.

### `DELETE /internal/matches/<matchId>`

A player cancelled a match before it started, or the site gave up on it. Close its connections and forget it; post no events. `204`, or `404` if unknown (the site treats both as done). If a game was being played, `200` with that game's facts instead: `{ "game": 2, "firstSeat": 1, "emblems": "0f3a…", "botUsed": [false, false] }`.

### `GET /internal/health`

`200` `{ "matches": <number of matches in progress> }`.

## Seat tokens

A JWT signed with HS256 and `GAME_SERVER_SECRET`:

```json
{ "sub": "<userId>", "match": "<matchId>", "seat": 1, "name": "Brett", "iat": 1764380000, "exp": 1764401600 }
```

Accept a WebSocket connection only if the signature is valid, `exp` is in the future, `match` names a match the server has, and that match's player at `seat` has user ID `sub`. Close the connection otherwise. A token is valid for 6 hours; the same token reconnects. A second connection for a seat replaces the first.

The client reads the token from the URL fragment (never sent to a server), removes it from the address bar with `history.replaceState`, and keeps it in `sessionStorage` for reconnects. If a reconnect is refused, it sends the player to `<returnUrl>/play`, which issues a fresh token and comes back.

## Game server → site

`POST <eventsUrl>` with `Authorization: Bearer <GAME_SERVER_SECRET>` and a JSON body. The site answers `200` (also for a repeated event), `404` for an unknown match (stop sending), `400` for a malformed event, `401` for a bad secret. Retry other failures (network errors, 5xx) with backoff for at least 10 minutes, in order per match.

```json
{ "type": "match_started", "matchId": "…" }
{ "type": "game_ended", "matchId": "…", "game": 1, "winnerSeat": 2, "reason": "game_loss", "log": ["…", "…"], "firstSeat": 1, "emblems": "0f3a…", "botUsed": [false, false], "decks": [{ "main": [{ "name": "…", "count": 4 }], "sideboard": [] }, { "main": [], "sideboard": [] }] }
{ "type": "match_ended", "matchId": "…", "winnerSeat": 2, "reason": "concede" }
```

- `match_started`: game 1 has begun (every seat has connected, or the ready countdown has ended). Send once.
- `game_ended`: `game` counts from 1. `winnerSeat` is null for a draw. `reason` is why the game ended: `game_loss` (the loser lost by the game rules: life, poison, an empty library, an effect), `concede`, `timeout`, `disconnect` or `draw`. `log` is the game log, one line per entry, as the client shows it.
- `firstSeat`, `emblems`, `botUsed` (in `game_ended`) are for the statistics: the seat that was Player One (absent if the game ended before that was decided), a fingerprint of what the Player One and Player Two emblems do, and per seat whether a person had TumbleBot play for them. `decks` gives each seat's cards as played in that game, sideboarding included.
- `bug`: `{ "type": "bug", "matchId": "…", "message": "…", "details": "…" }`, sent when TumbleBot passes because it acted 999 times in a row. It goes on the admin bug report page.
- `match_ended`: after the last game. `winnerSeat` is null only for `abandoned`. `reason` is the reason of the game that decided it, or `concede` when a player conceded the match, `disconnect` (see `disconnectSeconds`), or `abandoned` when no game finished. A match that ends without any `game_ended` and without a winner is recorded with no result.

## Order of the game server work

Each item is tested before the next starts. The first five are needed before the site can play a real match.

1. Many matches in one process: a registry of matches by ID, each with its own seats; the card database loaded once.
2. Decks from `POST /internal/matches` instead of `testDeck()`.
3. The internal API above, with the shared secret.
4. Seat tokens on `/ws`, replacing `?seat=N`; the client served at `/match/<id>`. The playtest page and `?seat=N` can stay behind a `-Dtbld.playtest=true` flag.
5. Events to the site, with retries.
6. Match clock, ready countdown, the disconnect rule, and extra games instead of drawn matches (`bestOf` above).
7. Best of 3 with sideboarding and the sideboarding timer: the client needs a sideboard screen.
8. Duplex online (last).

### Watching

A watch token is a seat token with `"watch": true` and no `seat` (`sub` is the viewer's user ID, or `guest`). The site's `/matches/<id>/watch` issues one for a match in progress that may be watched and sends the viewer to `GAME_CLIENT_URL/match/<matchId>#token=<watch token>`. The game server refuses it (`{t:"refused", reason:"nowatch"}`) unless the match was created with `spectators: true`. A watcher is sent only public information (no hands beyond their size, no library, no face-down cards), seat 1 at the bottom; it can do nothing in the game, and the players are not told beyond a log line on the server.
