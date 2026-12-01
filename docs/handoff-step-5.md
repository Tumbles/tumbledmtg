# Handoff: step 5 (Ratings and leagues)

Spec: [spec-leagues.md](spec-leagues.md) (agreed 2026-11-29). Contract: [game-server-api.md](game-server-api.md). Written 2026-11-29.

## Built and checked

- **Tables** (migration `0007_ratings_leagues`): `rating` (per player key and format: rating, uncertainty, volatility, last rated match, won/lost/drawn), `league_run`, `legacy_player`. `match` gained `legacy`; `match_player` gained `shown_before`, `shown_after`, `league_run_id`, `legacy_player_id`, and its deck columns can be null (old matches have no decks); `queue_entry` gained `league_run_id`.
- **Glicko-2** (`src/lib/glicko.ts`, 4 tests, including the published worked example): the spec's settings (1500, RD 350, volatility 0.06, tau 0.5, maximum RD 350, 1-day growth period) are in `GLICKO`. A match is one rating period for each player; uncertainty grows for the time since the player's last rated match before the update, and step 6 uses it as it is.
- **Ratings** (`src/lib/ratings.ts`): `rateMatch` runs inside the transaction that records a finished rated match (`applyEvent`) and adds it to the ratings; a match that ended before one already counted, or an organiser's corrected result (`setResult`), rebuilds everything (`recomputeIn`, also `pnpm ratings:recompute`). Each rated `match_player` keeps its shown rating before and after. Rated = ranked queue and tournament matches with a winner; league matches, custom games and challenges don't count.
- **Ladder**: `/ladder?format=standard` (visitors), players with a rated match in the last 90 days, equal ratings share a place. Profiles show rating and place, or "Not on the ladder". Match pages and profile match lists show "800 → 1082 (+282)".
- **Seeding by rating** in tournaments now works (unrated players last, ties random).
- **League** (`src/lib/leagues.ts`, `league-pairing.ts`): months in `America/Los_Angeles`; `startRun` (deck version locked, joins the queue), `retireRun` (not during a match), `joinLeagueQueue`, `leagueTick` (every 15 s with the tournament timer: closes runs of past months except a run with a match in progress, pairs the queue). Pairing: new opponents first (a run is an opponent), longest wait first; a repeat needs both players to have waited 5 minutes and no new opponent waiting, at most 1 repeat per run; a pair of players meets at most 3 times per league. A run ends at 5 matches with a result, when retired, or at month end. Points: 1 per win, 1 more for 5–0.
- **Pages**: `/league`, `/league/<yyyy-mm>` (standings, month tabs, the month's runs with decks once a run has ended), the play menu (League button starts a run in a popup or joins the queue; a notice shows deck, record and Retire with a confirmation; Ladder and Standings links beside the queue buttons), a League section and 🏆 on profiles, 🏆 on the deck page for a 5–0 version. A run's deck version becomes public when the run ends, even if the deck is private (`getDeck`, match page).
- **Stand-in game server** (`pnpm game:mock`) has "Draw this game" and ends matches by the no-drawn-match rule.
- **Old Challonge tournaments** (`src/lib/legacy-matches.ts`): imports a tournament's matches as rated matches with source `tournament`, `legacy`, no decks or logs (a match with no winner is a draw, half a win each). Participants are matched to the players that `tournaments:import` already matched to old accounts, else a `legacy_player` with only a name. Claiming an old account (Discord sign-in) moves its old matches, places and ratings to the new account.

`pnpm typecheck`, `pnpm test` (61 web tests with Postgres) and `pnpm build` pass. Driven in Chromium with Playwright against `next start` and the stand-in server: a league run started in the popup, waiting, two runs paired, played 2–0, standings, profile and deck notice, Retire with confirmation, a ranked game with a drawn first game, ladder, profile and match page ratings, the play menu at phone width. Not tried in Firefox.

## To do before old players have ratings (needs Brett)

The backup has no Challonge match results. With the old site's Challonge API key (in the old Firebase project's functions config; Challonge isn't reachable from the cloud sandbox):

```sh
CHALLONGE_API_KEY=… pnpm challonge:fetch --dir <live-data/tournaments> --out <matches dir>
pnpm challonge:import --dir <matches dir>     # after legacy:import and tournaments:import; safe to repeat
```

Then `pnpm legacy:link` lists legacy players with no account; `pnpm legacy:link <id> <username>` links one. The Challonge field names (`player1_id`, `winner_id`, `scores_csv`, …) follow API v1 and are checked only against a made-up fixture: run it on one tournament first.

## Choices Brett may change

- A first rated win moves a new player's shown rating a long way (800 → about 1080), because the shown number is rating minus twice the uncertainty and a first match cuts the uncertainty most. A loss barely moves it.
- A run that ends with no matches (retired, or the month ended) is deleted, as the spec says for retired runs.
- A league match can be cancelled until both players have connected, as ranked can.
- League alerts: the existing opt-in browser notification, sent only to players with a run in progress.
- An unfinished league match older than 6 hours stops blocking a run's month-end close and the players.
- `TOURNAMENT_TICK=off` also turns off the league timer.

## Not done

- Old tournaments named for a format other than Standard are rated as Standard.
- An admin page for linking legacy players (only the script).
- The Discord channel alert for the league queue (Discord planning pass).
- Whether league decks earn stars (decided after leagues have run).
- League matches against the real game server wait on game server items 1 to 7; until then the stand-in server is the opponent.

## Update 2026-12-01

- Old Challonge match results are dropped (Brett): `challonge:fetch` and `challonge:import` are removed. Old tournaments keep their places via `tournaments:import`.
- The account with username `tumbles` is made an admin by the timer (`ensureOwnerAdmin`) and can't lose it. `/admin` (admins only) gives or removes the organiser and admin roles.
- Single-elimination tournament pages draw a bracket (`components/tournaments/bracket.tsx`) above the round lists.
