# Handoff: step 1 (Foundations)

Plan: [architecture.md](architecture.md), "Build order", step 1. Written 2026-11-28.

## Built and checked

- **Repo and tooling.** pnpm workspace (`apps/web`, `packages/cards`, `packages/search`), strict TypeScript, CI workflow (typecheck, tests with a Postgres service, build).
- **Search package** (`@tbld/search`). Scryfall grammar (AND, `or`, parentheses, `-`, quotes, `!"exact"`, `: = != < <= > >=`; keys name, o, t, c, mv, pow, tou, r, is, order, dir), TBLD default order, `c<=wu` / `c:+wu`, `is:online`, `is:<tag>`, and the old-site forms (`c:=`, `c:+`, `o:(a,b)`, `o:"a,b"`, `cmc:`, `-c:`). 22 tests.
- **Card data contract** (`@tbld/cards`). `packages/cards/src/schema.ts` defines `cards.json`; `fixtures/sample-cards.json` is a 24-card test pool.
- **Card versions.** Tables `card`, `card_version`, `card_alias`, `basic_art`. `importCards()` in `apps/web/src/lib/card-import.ts` creates a dated version when cost, type, P/T, text or picture changes, keeps old ones, and takes renames. `pnpm cards:import` runs it and copies pictures to `<sha256>.png`. Tested against Postgres.
- **Accounts.** Better Auth: Discord sign-in (hidden until `DISCORD_CLIENT_ID/SECRET` are set), email and password with verification and reset, username sign-in, link/unlink Discord on `/account`, username prompt after a first Discord sign-in, roles via the admin plugin. Checked by hand: sign-up, verify, username sign-in, session, reset mail.
- **Old-user claim.** Table `legacy_user`; a Discord sign-in or link whose Discord ID matches claims the row and pre-fills the username. Tested.
- **Pages.** `/` , `/search` (server-rendered, 60 per page), `/search/syntax`, `/card/<name>` (OpenGraph tags, version list from the database, redirect for renamed cards), `/rules/standard`, `/rules/duplex`, `/cards.json`, sign-in/up/reset/onboarding/account. Old `/card=`, `/search=…&pg=N`, `/standardrules`, `/duplexrules`, `/advancedsearch`, `/signup`, `/settings` redirect.
- **Deploy files.** Dockerfile, Compose (Caddy, web, Postgres), Caddyfile, `backup.sh`, deploy workflow. **Not run**: no Docker daemon here. The standalone build and its start-up migration were run by hand.

## Not done in step 1 (do these before or alongside step 2)

1. **`TbldPool export-site`** (TBLD_forge, Java): write `cards.json` in the schema above. Needs `picture` = SHA-256 of the picture file, `pictureFile` = its file name, `status` from the verify check, `basicVersions` for basic lands. Until it exists the site shows the fixture.
2. **Backfill.** Replay the 80 snapshots in the TumbledMTG-Cockatrice git history (`backups/tumbledmtg-cockatrice` bundle), oldest first, through `importCards(…, { source: "backfill", date })` into an empty database, then import the current files. Needs a script that turns each snapshot into `cards.json` shape.
3. **User import.** Needs the Firestore export (open decision 1). Insert into `legacy_user` (Firestore ID, Discord ID, username, join date, raw document).
4. **Decklist import** moves to step 2: it needs the deck tables. Match each card to the version current on the list's date with `card_version.valid_from`.
5. **Search without a round trip.** `/search` renders on the server. The deckbuilder (step 2) should load `/cards.json` into `buildIndex()` and search in the browser; both exist.
6. **Redirects** for `/decklist=`, `/profile=`, `/tournament=`: add when those pages exist (`apps/web/src/lib/legacy-urls.ts`).
7. **Deploy for real**: VPS, domain, Discord application, SMTP, picture hosting (see below).

## Choices made that Brett may want to change

- `-c:wu` keeps its old-site meaning (neither colour). Everything else negates plainly.
- Hybrid cards count as playable in either colour for `c<=` (from the cost, e.g. `{W/B}`).
- Pictures are content-addressed (`<sha256>.png`, immutable) at `PICTURE_BASE_URL`. Until an object-storage CDN is chosen, Caddy serves them from the VPS disk.
- Standard rules page: the d20 coin-flip line is removed and "The first land a player plays on their first turn enters the battlefield tapped" is added, in my wording. Other engine-enforced rules the page lacks are not added; I don't know them.
- Roles: the admin plugin's `admin` role, plus a plain `organiser` string in `user.role` for later tournament code (not wired to anything yet).

## What step 2 needs (Decks)

- Deckbuilder interface: [spec-deckbuilder.md](spec-deckbuilder.md) (agreed with Brett 2026-11-29). It adds categories, a maybeboard section and autosaves to the deck data.
- Tables `deck` and `deck_version` (entries reference `card_version`; basics carry `basic_art`). A `@tbld/rules` package (Standard, Duplex) used in the browser and on the server. Cockatrice and plain-text import and export. Public deck pages and "decks that play this card" on `/card/<name>`.
- Decks need card IDs from `card_version`, so run `pnpm cards:import` against a real `cards.json` first.

## Decisions for Brett

1. Who can export the Firebase project? (users, decklists)
2. A VPS (one small server) and the domain/subdomain for the test site.
3. A Discord application (client ID and secret) for sign-in.
4. An email sender for verification and reset mail (SMTP).
