# Handoff: step 4 (Tournaments)

Spec: [spec-tournaments.md](spec-tournaments.md) (agreed 2026-11-29). Contract: [game-server-api.md](game-server-api.md). Written 2026-11-29.

## Built and checked

- **Tables** (migration `0006_tournaments`): `tournament_template` (weekly templates), `tournament` (`kind` weekly, planned or legacy; unique per template and start time), `tournament_player` (deck version, check-in, start vote, removal, drop, place range, stars), `tournament_round`. `match` gained `tournament_id`, `round_no` and `table_no`.
- **Pure logic** (`src/lib/pairing.ts`, 7 tests): seed order and byes, the 3rd-place match, places shared by the losers of a round, round robin for exactly 3 players, Swiss pairing without rematches (bye to the lowest player without one) with OMW / GW / OGW tiebreakers and the 33% floor, stars, match wins (a bye counts half).
- **Lifecycle** (`src/lib/tournaments.ts`, 6 tests with Postgres): weekly templates create each week's tournament 7 days ahead; register with a deck (changing it is allowed until the first match); check-in opens 30 minutes before the start (registering inside that window checks in); missing players are removed 15 minutes after the start, or 2 minutes after the start once two thirds of the checked-in players have voted to start; exactly 3 players make a round robin, fewer than 3 cancels; later rounds are paired 2 minutes after the last match of the round; byes; the top cut and Swiss drops; a no-show loses; final places and stars; stars on the deck. Matches are Bo3, clock "22", `source: "tournament"`, `rated: true`.
- **Timer**: the web process runs `tournamentTick` every 15 seconds (`src/instrumentation-node.ts`; `TOURNAMENT_TICK=off` disables it) and creates weekly tournaments, opens and starts them, and pairs rounds. Every action also advances the tournament it touches.
- **Decklists** are public from the moment the first match is created (`getDeck` allows the registered version).
- **Organisers**: role `organiser` or `admin`. `/tournaments/organise`: weekly templates (day, time in Vancouver), planned tournaments (single elimination or Swiss, seeding, top cut, rounds), edit, cancel, remove a player, enter a result for a match the game server couldn't run, give stars by hand.
- **Pages**: `/tournaments` (schedule, past tournaments), `/tournaments/<id>` (players, rounds, standings, register, check in, vote, drop), the Tournaments section of the play menu, a notice for check-in and the start vote on every page, placings on profiles and `/matches/<id>` links to the tournament. Times are shown in the viewer's time zone.
- **Old tournaments**: `pnpm tournaments:import --dir <live-data/tournaments>` (run after `legacy:import`, safe to repeat) imports the 44 Challonge tournaments as read-only pages with a Challonge link, each player's final place (ties share places) and the decklist the old profile or the tournament description names, once `legacy:import` has imported it. 143 of 146 participants matched an old account; unmatched are "fazzer623#0" and "KAmber#5288", who keep only their name. `/tournament=<id>` on the old site redirects to the new page.
- **Game server** (TBLD_forge, `master`, commit `6ee00347`): `readySeconds` countdown (both players press Ready, or game 1 starts when it ends), sideboarding between games (`sideboardSeconds`), one match clock for the whole match, no drawn matches (tied after "best of" games, play continues until a player leads), a player who runs out of time loses the match. The browser client has the "Ready" and "Sideboarding" panels. `TbldOnlineMatchTest` covers each (4 tests).
- Play settings changed with the contract: clock presets are 5, 10, 15, 22 and 30 minutes (plus none); Bo1 defaults to 10 and Bo3 to 22; custom games default to Bo3 (Bo1 only when picked); the ranked queue is Bo3 with 22 minutes (was Bo1, 25), as Brett decided: every game is Bo3 except custom games that pick Bo1; the league is Bo3 with 22.

`pnpm typecheck`, `pnpm test` (94 tests) and `pnpm build` pass. Driven in Chromium with Playwright against `next dev` and the stand-in game server: an organiser created a tournament, four players registered (one through the dialog) and were checked in, the timer started it, round 1 matches were created and shown in the play menu ("Go to match"), the matches were finished through the events endpoint, round 2 (final and 3rd place) was paired 2 minutes later, and the finished page, the schedule, a profile and an old tournament page showed the right places and stars.

## Try it on localhost:3000

1. `pnpm --filter @tbld/web game:mock` and `pnpm dev` (the env from [handoff-step-3.md](handoff-step-3.md)).
2. Make yourself an organiser: `update "user" set role = 'organiser' where username = '<you>';`
3. `/tournaments/organise`: add a planned tournament that starts in a few minutes (check-in opens 30 minutes before the start, so it is open at once), register and check in with test accounts, and wait for the timer. The stand-in server's "Win this game" buttons finish the matches.

## Choices Brett may change

- Seeding by rating is offered, but until step 5 it falls back to random.
- The timer runs every 15 seconds inside the web process. Each web process runs it; every step locks the tournament row, so two processes are harmless.
- `organiser` is a role in the same column as `admin`. Admins are organisers.
- `/tournament=<id>` links with a non-numeric id go to the schedule.
- The weekly template's time is read in `America/Vancouver` from the system's time zone database. Its current data keeps Vancouver on UTC-7 after 1 November 2026, so a Friday 18:00 start is 01:00 UTC all year.
- A match the game server refuses shows "Couldn't start" in the bracket and an organiser enters the result.

## Not done

- Ratings, leagues and rated seeding (step 5). Hooks: tournament matches are already `rated: true` with `source: "tournament"`, byes make no match, and `tournament_player` keeps final places.
- Discord announcements and Discord reminders for check-in.
- A bracket diagram: rounds are lists of pairings.
- Tournament matches don't use `assertFree`, so a player in a tournament match can also queue elsewhere; the active-match notice prefers the tournament match.
- Sideboarding, the ready countdown and the clock have been exercised by the game server's tests and by bots, not yet by people in Firefox.
