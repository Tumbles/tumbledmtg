<!-- Copied from the planning doc "New tumbledmtg.com architecture" (https://claude.ai/artifact/My6ddhJTajxS8QD85sPbjQ) on 2026-11-28. The doc is the source of truth until Brett says otherwise; this copy lets build threads read the plan from the repo. Diagrams and the card-recommendation formulas are not reproduced. -->


# New tumbledmtg.com architecture

2026-11-27 · Brett Meraw

## Overview

The new site is one TypeScript web app with a Postgres database. The web app owns everything about players (accounts, decks, ratings, leagues, tournaments) and decides who plays whom. TBLD_forge becomes a game server that only plays matches: the web app sends it the players and their deck lists, and the game server reports the result.

Discord keeps the social side. The site posts announcements there and offers Discord sign-in, but nothing requires a Discord account.

*[Diagram omitted: architecture · 6 components. See the source document.]*

The browser uses the web app for everything except the match itself. It plays the match over a WebSocket to the game server, with a seat token that the web app issued.

## Card data

One build step turns Brett's card files into the data that both the site and the engine use, so the two never disagree. Brett's hand-maintained card XML and the card images stay the source of truth; where the two disagree, the image is correct. `TbldPool import` already turns it into `cards.txt`, `tokens.txt` and pictures in TBLD_forge. A new command, `TbldPool export-site`, writes `cards.json` for the site with:

- every pool field: name, cost, type, P/T, text, rarity, colour, tags, layout, back face, related tokens
- fields that search needs: mana value, colours as a set, supertypes, types and subtypes split out
- each basic land's versions and the picture file for each version
- each card's online status from `verify`: implemented, scripted, placeholder or blocked

Pictures go to object storage behind a CDN, at one URL scheme that the site and the game client share.

Online status is used in two places. The deckbuilder marks cards that can't be played online yet, and online play refuses decks that contain them. Only implemented cards are playable online: cards that have no abilities, or cards whose every ability an automated in-game test has played.

### Card versions

Every change to a card's cost, type, P/T, text or picture creates a new card version, and old versions and their pictures are kept permanently. Decks record the version that each card had when the deck was saved, so an old deck shows the cards that it actually used.

- **Detecting changes:** the card data build compares each card with its latest stored version (a hash of its game fields and a hash of its picture). A difference creates a new version, dated with the import. A renamed card starts a new history unless the import is told its old name.
- **Deck pages:** a card that has changed since the deck was saved shows its old picture with a watermark (for example "Old version · Mar 2022"). Hovering shows the current version beside it, with the text changes marked. The page draws the watermark, so stored pictures stay clean and the watermark's style can change later.
- **Card pages** list every version with its date.
- **Search** and online play use current versions only. An old deck can be copied into a new deck version that uses current cards, with the changed cards highlighted.
- **Backfill:** the TumbledMTG-Cockatrice repository's git history has 80 dated snapshots of the card XML (December 2020 to March 2025) and of the pictures. A one-time import replays those commits to create the earlier versions with their dates. Changes made between two commits become one version, and changes since March 2025 start from Brett's current files.

## Search engine

One search package is written once and used in three places: the public card search, the deckbuilder's card panel, and decklist search. It parses a query into a tree and evaluates that tree against `cards.json`. The whole pool (about 3,000 entries) is loaded in the browser, so a search needs no server round trip. Standalone search runs when the user presses Enter or the search button; the deckbuilder's search updates as the user types.

- **Public first.** `/search?q=…` and `/card/<name>` are rendered on the server and then become interactive. A shared link opens fast, shows a preview card in Discord, and is indexed by search engines. Nothing read-only needs an account.
- **Same engine in the deckbuilder.** The deckbuilder uses the same syntax, the same parser and the same result order. It adds context only: a "fits this deck" filter, the number of each card already in the deck, and ways to add a result to the deck.
- **Scryfall grammar.** Terms are combined with AND by default, with `or`, parentheses, `-` for negation, quoted phrases, `!"exact name"`, and the operators `:` `=` `!=` `<` `<=` `>` `>=`. Keys: `name`, `o`, `t`, `c`, `mv`, `pow`, `tou`, `r`, `is`, `order`, `dir`.
- **TBLD additions.**

| Query | Meaning |
|---|---|
| `c<=wu` (alias `c:+wu`) | Cards that can be played in a white-blue deck: colourless, white, blue, or white-blue |
| `is:<tag>` (alias `tag:<tag>`) | Brett's tags: `is:counterspell`, `is:new`, `is:changed` |
| `is:online` | Cards that can be played online now |
| no `order:` | Default order: nonlands before lands, then mana value, then mono-coloured before multicoloured, then WUBRG |

- **Old syntax still works.** The parser also accepts every form that the old site accepted (`c:=`, `c:+`, `o:(a,b)`, `cmc:`, `-c:`), so old links and habits carry over. Old `/search=…&pg=N` URLs redirect to the new ones.

## Accounts

The site has its own accounts, and Discord is one way to sign in.

- **Continue with Discord:** one click, as today. A first Discord sign-in creates the account with the Discord name filled in and asks only for a username.
- **Email:** email and password, with email verification and password reset by email.
- An account can link Discord later, and can unlink it once it has an email address.
- Sessions are cookies that page scripts can't read. No tokens in URLs or in `localStorage`.
- Roles: admin and tournament organiser. Admin actions are tied to accounts instead of a shared password.
- Auth uses an established library (Better Auth: Discord sign-in, email and password, account linking, Postgres storage), not hand-written OAuth and password code.
- Existing users are imported from Firestore by Discord ID. A user's first Discord sign-in on the new site claims the imported account, with its decklists and tournament history.

## Decks and deckbuilder

A deck is one object that is used everywhere: building, sharing, queues, leagues and tournaments. It replaces both the old site's decklists and Cockatrice deck files.

**Data model**

- **Deck:** owner, name, format (Standard or Duplex), description, current version. A deck is either a personal deck (always private to its owner, always editable) or a published list (see below).
- **Deck version:** a fixed list of entries (card version, count, section, art version for basics), saved on each edit. Sections are main, sideboard and, for Duplex, captain.
- Matches, league entries and tournament registrations point at a deck version, not at the deck. Later edits don't change what was registered, and every result is tied to the exact list that produced it.

**Validation** is one rules package per format. The browser runs it for live feedback while building; the server runs it on save, on queueing and on registration.

- Standard: TBLD's deck rules. The old site checked only at least 60 main-deck cards and at most 15 sideboard cards; the copy limit belongs here too.
- Duplex: the Duplex rules page (120 cards plus captains, at most 2 copies, 1 of each legendary, 1 to 3 captains, no sideboard, colour restrictions).
- Online play adds one check: every card is implemented.

**Import and export:** paste or copy plain text (`4 Searing Touch`). The importer also reads the Cockatrice format (`4 TBLD Searing Touch`, `SB: 2 …`), so existing lists move over unchanged.

**Personal decks and published lists.** A personal deck is the editable working deck: it keeps changing between events and is visible only to its owner (the existing text exports still work). Publishing copies one version of it into the public pool as a separate, locked deck (`deck.published`, with `source_deck_id` and `source_version_id` naming where it came from). A published list is a public record and is never edited or deleted; "Edit a Copy" opens a personal copy of it in the deckbuilder. A league run is published when it ends and a tournament when it finishes (the run, the registration and the matches played with the deck then point at the published copy); ranked games are not published. A player can also publish the current version of a personal deck by hand, once per version. Old imported decklists are published lists.

**Public decks** (the published lists) replace the old Decklists pages: browse, search by deck contents with the same search package, and "decks that play this card" on each card page. Stars (1 to 4) mark decks that did well in an event. They are awarded to the deck version that was played, shown on deck pages and in deck lists, and searchable (stars>=3). Old decklists keep their stars.

**Deckbuilder interface:** see [spec-deckbuilder.md](spec-deckbuilder.md). The architecture fixes only its inputs: the deck version model, the search package and the rules package.

## Play

The play menu has four entries: Custom games, Queues, League and Tournaments. All four end the same way: the web app creates a match on the game server and sends each player into it.

### Custom games

- Create a game with a format, best of 1 or 3, a clock setting and an optional password. It appears in the open-games list and has a share link.
- Challenge a named player directly from their profile or the online list.

### Queues

- Ranked and League queues, shown as two equally prominent buttons with the number of players waiting or playing in each. No casual queue: custom games are the casual way to play (Brett, 2026-11-29). A queue pairs the first two players who are waiting.
- For a small player base the menu shows live counts: players online, players in each queue, games in progress.
- Players can opt in to a notification when someone joins a queue (browser notification, or a post in a Discord channel).

### Ratings and ladder

Details: [spec-leagues.md](spec-leagues.md).

- One rating per player per format, updated by every rated match: ranked queue and tournament matches. League matches, custom games and challenges are not rated (Brett, 2026-11-29). The old site's Challonge tournaments are imported as rated matches.
- Glicko-2 instead of Elo. Glicko-2 tracks how uncertain each rating is, so players with few or infrequent games move faster. The site shows one number per player: rating minus twice its uncertainty.
- The ladder ranks players by rating minus twice its uncertainty, which keeps players with few games off the top.
- Ratings can be recomputed from stored match records, so the rating system can launch after online play without losing history.

### League

A monthly league made of runs, modelled on [Penny Dreadful's leagu](https://pennydreadfulmagic.com/league/)[e](https://pennydreadfulmagic.com/league/). It needs only two league players online at the same time, never a full field at a set hour. Details: [spec-leagues.md](spec-leagues.md).

- **Run:** a player registers a deck version and plays 5 best-of-3 matches. The deck is locked for the run; each new run can use a different deck.
- **One run at a time.** A player can retire a run early, which ends it. After a run ends, the player can start another; there is no limit on runs per month.
- **Matches** start only from the league queue, which pairs two players who both have a run in progress. There are no league challenges.
- **Opponents:** an opponent is a player's run, so the same player on a later run counts as a new opponent. The queue pairs new opponents first.
  - **Repeat:** if two players have both waited in the queue for a few minutes (a setting) and have no new opponent available, they can play an opponent that one of their runs has already faced. Each run allows at most 1 repeat.
  - **League cap:** two players can meet at most 3 times in the same league, across all their runs.

- **Queue alerts:** players with a run in progress can opt in to a notification when someone joins the league queue, by browser notification or in a Discord channel.
- **Points:** 1 per match win, plus 1 for each 5–0 run. Every run counts toward the month's standings. Results show on profiles.
- **Stars:** league decks can earn stars by the same mechanism as tournaments; whether they do is decided once leagues have run for a while.

### Tournaments

Tournaments run on the site instead of Challonge. They are either planned by hand or generated automatically each week.

- An organiser sets the format, structure (Swiss rounds with an optional top cut, or single elimination), start time, round time and best-of. A weekly tournament is a template with the same settings plus a day, a time and a minimum number of players. Each week the site creates the event, opens registration and starts it on time with no organiser; with too few players checked in, it cancels that week's event and announces it.
- Players register on the site with a deck version and check in before the start. Decklists are visible once the tournament starts and are published when it finishes.
- Each round, the web app pairs players, creates every match on the game server and records the results. Standings and the bracket update live. Organisers can enter or correct a result by hand.
- Upcoming tournaments are listed on the play menu and on a public schedule, and announced on Discord.
- Placings are written to profiles and to the deck versions that were played. Decks that place well enough earn stars, by the rule in Stars; organisers can adjust them.

### Stars

A deck's stars (0 to 5) depend on the field size N and its place p. Each halving of p relative to N adds 1.5 stars, and finishing exactly at the middle of the field scores 0. The constants come from Brett's two anchors: winning a 5-player event earns 2 stars, and winning a 20-player event earns 5.

```
S = \min\left(5,\ \max\left(0,\ \operatorname{round}\left(1.5 \log_2 \frac{N}{2p}\right)\right)\right)
```

- Rounding is half up: 1.5 rounds to 2 and 4.5 rounds to 5.
- Tied places use their average: 3rd–4th in single elimination counts as p = 3.5, and 5th–8th as p = 6.5.
- A deck earns no stars unless it placed 1st or won at least 2 matches. Only 1st place can earn 5 stars; any other place earns at most 4.

| Players | 1st | 2nd | 3rd–4th | 5th–8th |
|---|---|---|---|---|
| 4 | 2 | 0 | 0 |  |
| 5 | 2 | 0 | 0 |  |
| 6 | 2 | 1 | 0 |  |
| 8 | 3 | 2 | 0 | 0 |
| 10 | 3 | 2 | 1 | 0 |
| 12 | 4 | 2 | 1 | 0 |
| 16 | 5 | 3 | 2 | 0 |
| 20 | 5 | 3 | 2 | 1 |
| 24 | 5 | 4 | 3 | 1 |
| 32 | 5 | 4 | 3 | 2 |

The table includes the 5-star rule but not the 2-match rule. Both constants (1.5 stars per halving, zero at the middle of the field) are settings, so changing the scheme later means changing two numbers.

### Match records

Every match stores its players, deck versions, format, source (custom, queue, league or tournament), whether it was rated, each game's result and the game log. Profiles show match history, and each match has a page with its log.

## Game server changes (TBLD_forge)

Today the server plays one match between seats 1 and 2 with built-in test decks, and anyone who opens `/ws?seat=N` takes that seat. Online play on the site needs these changes, in this order:

- **Many matches in one process:** a registry of matches by match ID, each its own hosted match with its own seats. The card database is loaded once.
- **Decks from the web app** instead of `testDeck()`: card names, counts and basic land art versions.
- **Internal API for the web app**, protected by a shared secret: `POST /matches` (match ID, format, best-of, clock, and each player's user ID, display name and deck list) and `DELETE /matches/<id>`.
- **Seat tokens:** the web app gives each player a short-lived signed token that names the match and the seat. The browser connects to `/ws?match=<id>&token=…`, which replaces `?seat=N`. Reconnecting uses the same token.
- **Results:** the game server posts each game's and each match's result (winner, and why: concede, timeout, disconnect or game loss) and the game log to the web app.
- **Chess clock and disconnect rules:** the clock is already the next step in `CLAUDE.md`; a player who stays disconnected past a set time loses.
- **Best of 3 with sideboarding:** today the server answers sideboarding itself, so the client needs a sideboard screen.
- **Duplex online:** 3 or more seats, captains and the command zone rules, colour restrictions. This is engine work and comes last.

The game client stays in TBLD_forge, where its tests run, and is served by the game server at `play.tumbledmtg.com/match/<id>`. Before launch, the existing bot players (`TbldBot`) can load-test how many simultaneous matches one server process handles.

## Card recommendations (later)

The first version scores each candidate card by how much more often it appears with the deck's cards than in decks generally, among decks of the same colours, weighted by results and recency. The data comes free from the rest of the design: every match and tournament result is tied to a deck version.

Each deck version k gets a weight from its performance p (smoothed match-win rate, (wins + 1) / (matches + 2); 0.5 with no results) and its age a, with a half-life h:

```
w_k = p_k \cdot 2^{-a_k / h}
```

With P_w(c | d) the weighted share of decks containing card d that also contain card c, and P_w(c) the weighted share of all decks containing c, a candidate c for deck D scores:

```
\mathrm{score}(c \mid D) = \sum_{d \in D} \left[ P_w(c \mid d) - P_w(c) \right]
```

- Subtracting P_w(c) stops staples that appear in every deck from topping every list.
- Context: all shares are computed only over decks that share D's colours. That separates a blue card's partners in white-blue decks from its partners in blue-black decks.
- Upgrade path: cluster deck versions into archetypes by their card lists, and compute shares within D's archetype instead of its colours.
- Runs as a nightly job in the web app; the deckbuilder asks `/api/recommend` with the current list.

## Site content, Discord, stack and hosting, migration

### Site content

- Rules pages are Markdown files in the repository, so an edit is a text change.
- Standard rules: drop the conventions that existed for Cockatrice (the d20 coin flip). Add the rules that the engine enforces and the page lacks, such as the first land of a player's first turn entering tapped.
- Duplex rules: unchanged until Duplex is playable online.
- Removed: downloads, the launcher, the Servatrice host and port, the Cockatrice replay list.
- New: a getting-started page for online play.

### Discord

Discord stays for discussion. The site posts announcements to Discord channels through webhooks: new public decks, tournaments opening, round pairings, results, and queue alerts (league and other queues) in their own channel. The Discord side gets its own planning pass later. No bot commands are needed, so the TumbledMTG-Bot's registration and password-reset commands are retired.

### Stack and hosting

- **One repository** (new, `tumbledmtg`) holds everything except the game server. All of it is TypeScript, so the search and rules packages run unchanged in the browser and on the server.
- **Web app:** Next.js (React, server rendering), Postgres through the Drizzle ORM, Better Auth. Live lobby and queue updates use server-sent events.
- **Server:** one VPS running Docker Compose with Caddy (HTTPS), the web app, Postgres and the game server. Pictures on object storage behind a CDN. Nightly database backups to object storage.
- **Deploys:** GitHub Actions deploys on each push to the main branch, for both repositories.
- **Domains:** `tumbledmtg.com` for the site, `play.tumbledmtg.com` for the game server.
- **Cost:** online play needs one always-on server, because the game server holds each player's connection for a whole match, which Firebase can't host. One small VPS running everything costs roughly $5 to $20 a month (approximate), with no per-request fees.

### Migration from the old site

- **Users:** imported from Firestore (Discord ID, username, join date, tournament history).
- **Decklists:** each old list is parsed into a deck with one version, keeping title, author, description, date, stars and the Duplex flag. Each card is matched to the card version that was current on the list's creation date.
- **Old URLs** (`/card=…`, `/search=…`, `/decklist=…`, `/profile=…`) redirect to their new pages.
- **Cards:** nothing to migrate; the card data build replaces the Firebase card list.
- **Replays:** the old `.cor` files stay downloadable on an archive page.
- Firebase is shut down at the reopening. The export needs someone with access to the Firebase project (open decision 1).

## Build order

Nothing is public until a grand reopening. TumbledMTG is on hiatus, so there is no player base to move over gradually and no Cockatrice support to keep. Until the reopening the site runs at a private address for testing. Card scripting in TBLD_forge continues alongside all of it.

- **Foundations:** repository, server, Postgres, accounts (Discord and email), the card data build with card versions and the backfill, search and card pages, rules pages, import of users and decklists.
- **Decks:** the deck model, the rules package, the deckbuilder (after its spec with Brett), public decks.
- **Online play:** game server changes 1 to 6, the play menu with custom games and a casual queue, match records and history.
- **Tournaments:** weekly and hand-planned tournaments, registration, check-in, pairings, automatic match creation, standings, stars. Bots play full matches at the expected number of simultaneous games, and best of 3 with sideboarding works.
- **Competitive play:** ratings, ranked queue, ladder, league.
- **Grand reopening:** tumbledmtg.com switches to the new site and Firebase is shut down. Requires steps 1 to 5 and enough implemented cards for a varied field.
- **After the reopening:** card recommendations, spectating and replays, Duplex online.

## Open decisions for Brett

| # | Decision | Recommendation |
|---|---|---|
| 1 | Old data: who can export the old Firebase project (users, decklists)? The old site's commits are by BiigMoney. | The project owner exports it, or adds you as an owner |
