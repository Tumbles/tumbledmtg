# Spec: tournaments

Agreed with Brett on 2026-11-29. This is the spec for step 4 (Tournaments) in [architecture.md](architecture.md); where the two differ, this spec applies. Match records, the play menu and profiles exist from step 3 ([handoff-step-3.md](handoff-step-3.md)). Ratings and the import of old tournaments are in [spec-leagues.md](spec-leagues.md).

Items marked **(default)** were chosen without Brett's input and can be changed without asking him.

## Kinds of tournament

- **Weekly tournaments** are created automatically from a template. They are always single elimination, best of 3, with random seeding. With exactly 3 players, a weekly tournament is a round robin instead.
- **Hand-planned tournaments** are created by an organiser, who chooses single elimination, double elimination or Swiss, and random seeding or seeding by rating.
- Only users with the organiser or admin role can create tournaments and weekly templates.
- Every tournament is best of 3. Best of 1 exists only as an option for custom games.
- Only Standard is offered until Duplex works online.

## Settings

- **Tournament:** name, description, format, structure (single elimination, double elimination or Swiss), seeding (hand-planned only), top cut (Swiss only: none, top 4 or top 8) and start time.
- **Weekly template:** name, description, format, day of the week and time. The time is stored in America/Vancouver time **(default)**; pages show every time in the viewer's own time zone.
- Each weekly tournament is created 7 days before its start, which opens its registration **(default)**.
- There is no player limit **(default)**.

## Registration and check-in

- A player registers with a saved deck that is legal in the format and contains only playable cards. The registration holds the deck's current version.
- Until the tournament's first match is created, a player can change the registered deck, switch to the deck's newest version, or unregister. When the first match is created, every player's deck is locked. Other players' decklists stay hidden (page, matches and deck pages) until the tournament begins. When it begins, every human player's deck is published as a new locked entry in the public decklists (even if that deck was published before), which the registration and the matches then point at. Its stars are added when the tournament finishes. TumbleBot's decks are never published.
- Check-in opens 30 minutes before the start **(default)**. Registered players get a notice on the site when it opens.
- Registration closes at the scheduled start. A player who registers during check-in is checked in automatically **(default)**.

### Missing players

- At the scheduled start, if every registered player has checked in, the tournament starts.
- Otherwise the tournament waits, and checked-in players see a "Start without missing players" vote.
- Missing players are removed, and the tournament starts, when either:
  - 15 minutes have passed since the scheduled start; or
  - at least 2 minutes have passed since the scheduled start, and at least two thirds of checked-in players have voted to start.
- A missing player who checks in before removal plays. If every missing player checks in, the tournament starts at once.
- A tournament with fewer than 3 checked-in players after removal is cancelled, and the cancellation is announced.

## Rounds and matches

- Round 1 is paired when the tournament starts. Each later round is paired 2 minutes after the last match of the previous round ends. There is no fixed round time.
- Each pairing becomes a rated match on the game server with source `tournament`. Its players get a notice on every site page with "Go to match".
- Every match has:
  - a 5-minute ready countdown before game 1, which ends early when both players press Ready;
  - a match clock of 22 minutes per player, shared by all games;
  - a separate 2-minute sideboarding timer before each game after the first; a player who runs out of sideboarding time plays the previous game's deck;
  - the disconnect rule: 3 minutes disconnected in a row loses the match. Time before the ready countdown ends doesn't count, so a player who never shows up loses 8 minutes after the match is created;
  - no drawn matches ([spec-leagues.md](spec-leagues.md)).
- A bye counts as half a match win. Byes are not rated.

### Single elimination

- The bracket size is the smallest power of 2 that is at least the number of players. The top seeds get round 1 byes. With random seeding, the seeds are a random order of the players.
- With seeding by rating, players are seeded by rating in the tournament's format; unrated players are seeded last, in random order **(default)**.
- The semifinal losers play a 3rd-place match at the same time as the final.
- Places: the final and the 3rd-place match decide 1st to 4th. The losers of each earlier round share the places after the players who are still in. For example, quarterfinal losers share 5th to 8th.

### Double elimination (hand-planned only)

- A winners bracket (laid out like single elimination) and a losers bracket. There is no 3rd-place match: the losers final decides 3rd.
- The Grand Final is one best of 5 with no bracket reset (Brett, 2026-12-21). The winners-bracket player starts with one game win. Its match clock is the best-of-3 clock times 1.33, rounded up to a whole minute (30 minutes).
- Places: the Grand Final decides 1st and 2nd; the others are placed by when they went out of the losers bracket.

### Round robin (3 players)

- 3 rounds of one match. Each player sits out one round, with no points for sitting out. The match order is random.
- Places are by match wins. Two tied players are ordered by their match with each other. Three players at 1–1 all place 3rd (p = 3 for stars), and the tournament has no winner.

### Swiss (hand-planned only)

- The number of rounds depends on the number of players: 3 rounds for up to 8 players, 4 for up to 16, 5 for up to 32 and 6 for up to 64. The organiser can change it.
- Points: 1 per match win, 0.5 for a bye, 0 for a loss.
- Players are paired within their point group at random, with no rematches. Round 1 uses the seeding. The bye goes to the lowest-placed player who hasn't had one **(default)**.
- Tiebreakers: opponents' match-win percentage, game-win percentage, then opponents' game-win percentage, with each percentage counted as at least 33% and byes left out **(default)**.
- A player can drop between rounds on the tournament page. A player who loses a match without ever connecting is dropped **(default)**.
- A top cut is single elimination seeded by Swiss standings, with a 3rd-place match. Players in the cut are placed by the cut, and the others by Swiss standings.

## Organisers

An organiser can **(default)**:

- edit a tournament until it starts, and cancel it at any time;
- remove a player;
- enter or correct a match result until the next round is paired, which updates standings, placings and stars;
- adjust a deck's stars after the tournament.

## Results

- Placings are written to profiles and to the deck versions that were played.
- Stars follow the rule in [architecture.md](architecture.md), "Stars". The 3rd-place match makes 3rd and 4th separate places. A bye counts as half a match win for the 2-match-win rule.
- Every tournament match is rated ([spec-leagues.md](spec-leagues.md)).
- The old site's 44 Challonge tournaments are imported as described in [spec-leagues.md](spec-leagues.md), "Old tournaments". Each gets a read-only tournament page with its name, date, final ranks, the decklists that it links (as imported decks) and a link to its Challonge page.

## Pages

- **Play menu:** the Tournaments section lists upcoming and running tournaments with their start time and player count, and a Register, Check in or Go to match button. Deck choice happens in the popup that Register opens.
- **Schedule** (`/tournaments`): upcoming, running and past tournaments, including the old ones.
- **Tournament page** (`/tournaments/<id>`): name, start time, format, structure and status; Register, Check in and the start vote; the players, with their decks once decks are locked; the bracket, the round-robin table, or the Swiss standings and rounds; and the viewer's current match.
- **Notices on every page:** check-in has opened, the start vote, and "your match is ready".
- **Organiser pages:** create and edit tournaments and weekly templates.
- Discord announcements (tournament opened, pairings, results) wait for the Discord planning pass.

## Changes to existing work

- [game-server-api.md](game-server-api.md): the match clock, the ready countdown (`readySeconds`) and the sideboarding timer (`sideboardSeconds`). Done.
- `play-config.ts`: clock presets become match clocks. Custom games offer best of 3 with 15, 22 or 30 minutes or no clock (22 is the default), and best of 1 with 5, 10 or 15 minutes or no clock (10 is the default) **(default presets)**.
- All games are best of 3 with a 22-minute match clock: tournaments, the ranked queue and the league (Brett, 2026-11-29). Only a custom game that explicitly picks best of 1 plays one.

## Data

- New: weekly templates; tournaments (kind, settings, status, start time, template); tournament players (deck version, check-in, start vote, dropped, place, stars); rounds; and on `match`, the tournament, round and table.
- Tournament matches need game server items 1 to 7. Until then, tournaments run against the stand-in server.
