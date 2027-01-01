# Spec: leagues and ratings

Agreed with Brett on 2026-11-29. This is the spec for step 5 (Competitive play) in [architecture.md](architecture.md): ratings, the ladder and the league. The ranked queue, match records and profiles exist from step 3 ([handoff-step-3.md](handoff-step-3.md)). Tournaments are specified in [spec-tournaments.md](spec-tournaments.md).

Items marked **(default)** were chosen without Brett's input and can be changed without asking him.

## Rules for all matches

- **No drawn matches.** A match ends when a player has won more than half of its games (2 in best of 3, 1 in best of 1), or when `bestOf` games have been played and one player has won more games than the other. Otherwise the players play another game, until one player leads or a player's clock runs out. Examples: best of 3 at 1–1 after three games (one game drawn) goes to game 4; a drawn best-of-1 game goes to game 2. Drawn games are possible; drawn matches are not. This is a game server rule ([game-server-api.md](game-server-api.md), `bestOf`).
- Every match uses the match clock from the tournaments spec: one time allowance per player for the whole match, shared by all its games.
- A match with no result (aborted, cancelled or abandoned) counts for nothing in this spec.

## Ratings

### Rated matches

- Ranked queue matches and tournament matches are rated. League matches, custom games and challenges are not rated.
- A rated match counts when it has a winner, including a win by timeout, concession or disconnect. A best of 3 counts as one result. Byes don't count.
- The old site's Challonge tournaments count as well (see "Old tournaments").

### Glicko-2

- One rating per player per format. Only Standard exists now.
- Settings **(default)**: starting rating 1500, starting uncertainty (RD) 350, starting volatility 0.06, system constant $\tau = 0.5$, maximum uncertainty 350, growth period 1 day.
- When a rated match ends, both players' ratings are updated, with the match as a Glicko-2 rating period that contains one result for each player. Before the update, each player's uncertainty grows for the time since that player's last rated match: $\phi^2 \leftarrow \min(\phi^2 + \sigma^2 t,\ \phi_{\max}^2)$, where $t$ is the elapsed time in growth periods (fractional) and $\phi$, $\sigma$ are on the Glicko-2 scale. The update then follows Glicko-2 steps 3 to 8 without the growth in step 6, which this rule replaces. **(default)**
- Matches are applied in order of end time.
- Ratings are derived from match records. A recompute job rebuilds every rating from all rated matches in order of end time, and runs whenever settings or stored results change, including after the old-tournament import. The rating system can therefore be replaced later without losing history.
- Each rated `match_player` stores the player's shown rating before and after the match. A recompute rewrites these values.

### Shown rating

- The site shows one number per player and format: rating minus twice its uncertainty, rounded, with the uncertainty grown to the current time. A new player shows 800 ($1500 - 2 \times 350$).
- The shown rating drops while a player is inactive. For a player with uncertainty 60, the drop is about 110 points over 90 days without a rated match. Rated matches lower the uncertainty again.

### Ladder

- `/ladder`, with one tab per format (only Standard now), visible to visitors. Linked from the play menu beside the Ranked button and from profiles. **(default)**
- Lists players who have had a rated match in the last 90 days **(default)**, ordered by shown rating. Players with equal shown ratings share a place.
- Columns **(default)**: place, player, rating, rated matches won–lost.

### Profiles and match pages

- Profiles show the player's shown rating and ladder place for each format, or "Not on the ladder" for a player who hasn't had a rated match in the last 90 days. **(default)**
- Match pages show each player's rating change for a rated match, for example "1312 → 1326 (+14)". **(default)**

## Old tournaments

The old site's 44 Challonge tournaments are imported as rated matches.

- **Data:** the live-data backup (`tournaments/<id>.json` in Brett's `live-data-2026-11-27.zip`) has each tournament and its participants with final ranks, but no match results. Match results come from Challonge, through the old site's Challonge API key (in the old Firebase project's functions config, which Brett can read as the project owner) or from the public bracket pages.
- **Matches:** each Challonge match becomes a match record with source `tournament`, marked as legacy and rated, with the two players, games won (from the Challonge score, for example 2–1) and an end time (the Challonge completion time, or else the tournament date and round order). It has no deck versions and no game logs. A Challonge match with no winner is a draw, which counts as half a win for each player in Glicko-2; drawn matches exist only among old matches.
- **Tournaments:** each old tournament is stored with its name, date, Challonge URL and the participants' final ranks. Profile match history lists its matches with the tournament name and a link to the Challonge page.
- **Players:** participants are matched to imported accounts by Discord name, as on the old site. An unmatched participant becomes a legacy player without an account. An admin can link a legacy player to an account, which moves the legacy player's matches to the account and recomputes ratings. Legacy players are not listed on the ladder.
- **Format:** an old tournament that names a format other than Standard in its description is rated in that format.
- By the reopening, old players' uncertainty is at or near the maximum. The import sets their underlying rating, and their shown rating starts at about $800 + (r - 1500)$ for a rating $r$.
- The import runs after the import of old users and decklists.

## League

### Months

- One league per calendar month, in Pacific time (`America/Los_Angeles`) **(default)**. Each league opens and closes automatically, with no organiser.
- The format is Standard.

### Runs

- A run is one deck version and up to 5 best-of-3 matches. The deck version is locked for the run; a new run can use a different deck.
- A player has at most one run in progress, and can start any number of runs in a month.
- A player can retire a run, which ends it. A retired run with no matches played is deleted: it isn't listed and its deck isn't published. **(default)**
- A run ends when it has 5 matches with results, when it is retired, or when the month ends. At the end of the month, every run in progress closes, except a run with a match in progress, which closes when that match ends. A run counts for the month in which it started.
- Matches with no result don't count toward the 5.

### Matches

- League matches start only from the league queue, which pairs two players who both have a run in progress.
- Best of 3, with the match clock and no drawn matches. League matches are not rated.
- **Opponents:** an opponent is a run, so the same player on a later run is a new opponent. The queue pairs new opponents first, and among those the two players who have waited longest. **(default: longest wait first)**
- **Repeat:** two runs that have already played each other can play again when both players have waited 5 minutes (setting, **default**) and neither player has a new opponent in the queue. Each run can play at most 1 repeat match.
- **League cap:** two players can play each other at most 3 times in the same league, across all their runs.
- **Queue alerts:** a player with a run in progress can opt in to an alert when someone joins the league queue: a browser notification (built in step 3), or a post in a Discord channel after the Discord planning pass.

### Points and standings

- A finished run earns points by its match wins: 5 wins 5 points, 4 wins 3, 3 wins 2, fewer none (one place: `runPoints` in `lib/leagues.ts`). A run in progress earns nothing yet. Every finished run counts toward the month's standings. (Changed 2027-01-01 from 1 point per win plus 1 for a 5–0 run; no league runs existed then, so no standing changed.)
- `/league` shows the current month and `/league/<yyyy-mm>` shows a past month, visible to visitors. Linked from the play menu beside the League button. **(default)**
- Standings columns: place, player, trophies (5–0 finishes), points. Clicking the Trophies or Points header orders by that column (`?sort=trophies`); players with equal values share a place.
- Below the standings, the month's finished runs as deck rows (art, deck, player, date, record); a run in progress is only counted, its deck shows when it ends. **(default)**

### Decklists

- When a run ends for any reason (and has at least one game played), its deck version is published as a new locked entry in the public decklists (even if that deck was published before), which the run and its matches then point at. The personal deck stays private and editable.
- While a run is in progress, its deck is hidden from other players.

### Trophies and stars

- A 5–0 run earns a trophy, shown on the deck page beside that version and on the player's profile with the month.
- The list published when a run ends earns stars by the run's match wins: 5 wins 3 stars, 4 wins 2, 3 wins 1, fewer none. Losses and how the run ended don't matter.

### Play menu

- "Play League Game (n)", with n the players waiting in the league queue plus those playing league matches, exists from step 3.
- For a player without a run in progress, the button opens the start-run popup: the deck picker used by Ranked, one line of rules ("5 best-of-3 matches. Finishing with 3, 4 or 5 wins earns 2, 3 or 5 points. This list becomes public when the run ends."), and "Start run", which starts the run and joins the queue.
- For a player with a run in progress, the button joins the queue directly. While the player waits, it shows "Finding an opponent… 0:42" with Cancel, as Ranked does.
- A notice at the top of the play menu shows the run in progress: deck name, record (for example 3–1) and Retire, which asks for confirmation. **(default)**

### Profiles

- A League section lists each month the player played, with place, points, number of runs and trophies. **(default)**

## Build notes

- `play-config.ts`: the league queue becomes `rated: false` and opens.
- The stand-in game server (`pnpm game:mock`) gets a "Draw this game" button, to test extra games.
- New data: a rating per user and format (rating, uncertainty, volatility, time of last rated match), rating before and after on `match_player`, league runs, legacy tournaments and legacy players.
- League matches need game server items 1 to 7 ([game-server-api.md](game-server-api.md)): best of 3 needs sideboarding. Until then the league runs against the stand-in server.
