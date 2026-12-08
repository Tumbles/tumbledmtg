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

## Making changes

There is one site: the live one at https://185.249.96.54.sslip.io (tumbledmtg.com once its DNS points at the server). There is no copy of it on the PC; changes are made in this repository and deployed.

```sh
pnpm typecheck                     # before committing
```

Commit to `main` and push, then deploy: `ssh -i ~/.ssh/tumbledmtg deploy@185.249.96.54`, `cd /opt/tumbledmtg && git pull`, `cd deploy && docker compose up -d --build web`. The database tests run in CI (`.github/workflows/ci.yml`).

Change the database schema: edit `apps/web/src/db/schema/*.ts` (not `auth.ts`, which `auth generate` writes), run `pnpm db:generate`, commit the new file in `apps/web/drizzle`; the web container applies it on start.

## Card data

The real pool, the card history and the old site's data: see [docs/handoff-data.md](docs/handoff-data.md) (`cards:export`, `cards:backfill`, `cards:import`, `legacy:import`).

```sh
pnpm cards:import --cards path/to/cards.json --pictures path/to/TBLD-pictures [--date YYYY-MM-DD] [--renames renames.json]
```

Records a new version for every card whose cost, type, P/T, text or picture changed, and copies pictures to `PICTURES_DIR/<sha256>.png`.

## Deploy

See [deploy/README.md](deploy/README.md).
