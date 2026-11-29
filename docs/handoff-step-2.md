# Handoff: step 2 (Decks)

Plan: [architecture.md](architecture.md), "Build order", step 2. Interface: [spec-deckbuilder.md](spec-deckbuilder.md). Written 2026-11-29.

## Built and checked

- **Rules package** (`@tbld/rules`, `packages/rules`).
  - Formats are data (`FormatDef`: sections, limits, copy limits, extra checks). The builder, deck pages and server read sections from the format. Standard is Main (60+), Sideboard (≤15) and Maybeboard. Duplex is Captains (1–3 legendary non-Eldrazi creatures), Main (120+) and Maybeboard, with 2 copies and 1 per legendary card.
  - `validate()` returns section counts and problems. Rule problems make a deck illegal; cards that aren't implemented are a separate "online" problem. Unknown and offline cards are marked in the deck.
  - The deck model the builder edits (`layout.ts`) covers sections, categories, rows, per-art basic land counts, every add/remove/move rule in the spec, sorting and format changes, and conversion to and from the stored list.
  - `text.ts` imports plain text and Cockatrice lists, and exports both.
  - 14 tests.
- **Search package:** `search(index, query, also)` takes a second query, which the filter buttons use. `defaultCompare` and `indexCard` are exported.
- **Tables** (migration `0001_decks`):
  - `deck`: owner, name, format, description, visibility, current version, `legacy_id` for old decklists. Deletion sets `deleted_at` instead of removing the row.
  - `deck_version`: categories per section, entries as jsonb with a GIN index, and `legal`. Each entry holds name, count, section, category, position and art, plus `cardId`, `cardVersionId` and `basicArtId`, which the server fills in on save.
  - `deck_autosave`: the last 50 per user.
- **API:** `GET/POST /api/decks`, `GET/PUT/DELETE /api/decks/<id>`, `GET/POST /api/autosaves`, `GET /api/autosaves/<id>`. Save creates a version only when the list changed. Tested against Postgres (`src/lib/decks.test.ts`).
- **Deckbuilder** (`/build`, `/decks/<id>/edit`). This covers everything in the spec except the items under "Not done". Run in Chromium with Playwright, as a visitor and signed in:
  - double-click, right-click, `+`/`-`, and drag between pool, sections and categories
  - undo/redo, sort mode, basics window and art subtotal rows
  - import and export, format change, category create, rename and reorder
  - autosave after 30 s, saving as a visitor via sign-in and back
  - `Ctrl+S` saves (not in the spec).
- **Pages:**
  - `/decks`: your decks, decks in this browser, and public decks. The search box finds decks that play any card matching a search query.
  - `/decks/<id>`: the deck, readable on a phone, with copy buttons, Edit/Delete for the owner and "Copy to a new deck" for others.
  - "Decks that play this card" on `/card/<name>`.
  - Sign-in and sign-up take `?next=`.
  - After sign-in, a banner offers to save decks kept in the browser to the account.
- **Fixture:** Test Forest and Test Mountain have 3 arts each, with small generated pictures in `packages/cards/fixtures/pictures` (see README for the import command).

`pnpm typecheck`, `pnpm test` (62 tests, with Postgres) and `pnpm build` pass.

## Choices made that Brett may want to change

These go beyond the spec's own (default) items.

- Standard allows 4 copies of a card across main deck and sideboard; basic lands are exempt. The Standard rules page doesn't state a copy limit.
- The Lands category is found by name: a main-deck category named "Lands" (any case) receives lands added with no category selected.
- Changing format moves cards in sections the new format lacks (Sideboard ↔ Captains) to the maybeboard. Undo reverts it.
- Import: `SB:` lines and a "Sideboard" header become Captains in a Duplex deck. Basic land arts import and export as `Plains 32` / `TBLD Plains 32`; a plain `Plains` gets the default art.
- Dropping onto a section's header row adds to its uncategorised cards; dropping on empty space adds to the end of the last category.
- The pool's "in deck" count excludes the maybeboard. `-` on a pool row removes a copy from the first section that has the card.
- Visitors: the working deck is written to browser storage half a second after each change, so visitors get no leave-page warning. Signed-in users with unsaved changes are warned on close and on site links.
- Category controls: `+ Category` in each section header; ✎ and × appear when hovering a category marker; drag a marker to reorder.
- The basics window is a floating panel at the bottom of the screen and does not block the deck.

## Not done (later steps or blocked)

1. **Old-site decklist import.** It needs the live data (239 decklists, in `live-data-2026-11-27.zip` on Brett's PC) and real card history (backfill). Write a script that parses each list with `parseDeckText`, matches each card to the `card_version` current on the list's date (`card_version.valid_from`), and sets `deck.legacy_id`. Then add the `/decklist=` redirect in `apps/web/src/lib/legacy-urls.ts`.
2. **Stars** on deck pages and lists: no tournaments yet.
3. **Old-version watermark**: the deck page shows an old card version's picture with "Old version · Mon YYYY" on hover when an entry's `cardVersionId` is no longer current. It is coded but untested, because no deck yet has an old version.
4. Picture view, Analysis widgets, phone deckbuilder, Duplex/Commander-specific controls, card recommendations: deferred by the spec.
5. Step 1's open items still stand: `TbldPool export-site`, backfill, user import, real deploy.
