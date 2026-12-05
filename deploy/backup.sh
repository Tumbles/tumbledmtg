#!/usr/bin/env bash
# Nightly Postgres dump, kept 7 days locally and copied to $BACKUP_S3_URL if set (needs the aws CLI).
# Cron: 0 3 * * * /opt/tumbledmtg/deploy/backup.sh >> /var/log/tumbledmtg-backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")"
# Read only the BACKUP_ settings: the rest of .env (e.g. MAIL_FROM=Name <a@b>) is not shell syntax.
if [ -f .env ]; then
  while IFS= read -r line; do export "$line"; done < <(grep -E '^BACKUP_[A-Z_0-9]+=' .env)
fi
dir=${BACKUP_DIR:-/var/backups/tumbledmtg}
mkdir -p "$dir"
file="$dir/db-$(date -u +%Y%m%dT%H%M%SZ).dump"
docker compose exec -T db pg_dump -U tumbledmtg -Fc tumbledmtg > "$file"
[ -n "${BACKUP_S3_URL:-}" ] && aws s3 cp "$file" "$BACKUP_S3_URL/$(basename "$file")" ${BACKUP_S3_ENDPOINT:+--endpoint-url "$BACKUP_S3_ENDPOINT"}
find "$dir" -name 'db-*.dump' -mtime +7 -delete
