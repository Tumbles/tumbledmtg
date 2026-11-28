# Deploy

One VPS with Docker. Not yet run end to end: the Dockerfile, Compose file and workflow were written without a Docker daemon available. The standalone Next build and its startup migration were checked by hand.

1. On the VPS: install Docker, clone this repository to `/opt/tumbledmtg`, copy `deploy/.env.example` to `deploy/.env` and fill it in. Point `SITE_DOMAIN` at the VPS (A record).
2. Put the card data in `deploy/data/cards.json` and the pictures in `deploy/pictures/` (named `<sha256>.png`, as `pnpm cards:import` writes them).
3. `cd deploy && docker compose up -d`. The web container applies database migrations on start.
4. Card versions: whenever `cards.json` changes, run `pnpm cards:import` on a dev machine with `DATABASE_URL` pointing at the production database through an SSH tunnel (`ssh -L 5433:localhost:5432 user@vps`), then `rsync` the new pictures from its `PICTURES_DIR` to `deploy/pictures/` and `cards.json` to `deploy/data/`.
5. Backups: cron `deploy/backup.sh` nightly (see its header).
6. Automatic deploys: set repository variable `DEPLOY_ENABLED=true` and secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`; log the VPS in to `ghcr.io` with a read-only token so it can pull the image.
