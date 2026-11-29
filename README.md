# tumbledmtg

The TumbledMTG website: card search and pages, rules, accounts, decks and the deckbuilder, online play (play menu, matches), and (in later steps) tournaments and leagues. The game server lives in the TBLD_forge repository; the contract between them is [docs/game-server-api.md](docs/game-server-api.md).

Plan: [docs/architecture.md](docs/architecture.md). Where the build stands: [docs/handoff-step-5.md](docs/handoff-step-5.md) (and steps [1](docs/handoff-step-1.md), [2](docs/handoff-step-2.md), [3](docs/handoff-step-3.md), [4](docs/handoff-step-4.md)); the real card pool and the old site's data: [docs/handoff-data.md](docs/handoff-data.md).

## Layout

| Path | What |
|---|---|
| `apps/web` | Next.js app (pages, API, Better Auth, Drizzle schema and migrations) |
| `packages/cards` | `cards.json` schema, the readers of TBLD_forge's pool and of the Cockatrice XML, card version hashing, dev fixture |
| `packages/search` | Search parser and evaluator, shared by card search and the deckbuilder |
| `packages/rules` | Formats (sections, deck rules, validation), the deck list model the builder edits, plain-text and Cockatrice import/export |
| `content/rules` | Rules pages as Markdown |
| `deploy` | Dockerfile, Compose, Caddy, backup script |

## Develop

Needs Node 22, pnpm 10 and Postgres 16.

```sh
pnpm install
createdb tumbledmtg && createdb tumbledmtg_test      # or any two databases
cp .env.example apps/web/.env                        # edit DATABASE_URL, BETTER_AUTH_SECRET
pnpm db:migrate
pnpm dev                                             # http://localhost:3000
```

Without `CARDS_JSON` the site uses the 24-card fixture. To give the fixture's decks card IDs and basic-land arts in dev: `pnpm cards:import --cards packages/cards/fixtures/sample-cards.json --pictures packages/cards/fixtures/pictures` (paths from `apps/web`: prefix `../../`). Online play needs a game server: `pnpm --filter @tbld/web game:mock` runs a stand-in on port 8091 (set `GAME_SERVER_URL=http://localhost:8091` and `GAME_SERVER_SECRET`). With no `SMTP_URL`, verification and reset emails are printed in the server log. Discord sign-in appears when `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` are set (redirect URI: `<BETTER_AUTH_URL>/api/auth/callback/discord`).

```sh
TEST_DATABASE_URL=postgres://…/tumbledmtg_test pnpm test   # database tests are skipped without it; they wipe that database
pnpm typecheck
```

Change the database schema: edit `apps/web/src/db/schema/*.ts` (not `auth.ts`, which `auth generate` writes), run `pnpm db:generate`, commit the new file in `apps/web/drizzle`.

## Card data

The real pool, the card history and the old site's data: see [docs/handoff-data.md](docs/handoff-data.md) (`cards:export`, `cards:backfill`, `cards:import`, `legacy:import`).

```sh
pnpm cards:import --cards path/to/cards.json --pictures path/to/TBLD-pictures [--date YYYY-MM-DD] [--renames renames.json]
```

Records a new version for every card whose cost, type, P/T, text or picture changed, and copies pictures to `PICTURES_DIR/<sha256>.png`.

## Deploy

See [deploy/README.md](deploy/README.md).
