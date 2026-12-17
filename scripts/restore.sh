#!/bin/sh
# Restore a backup made by infrastructure/backup/backup.sh into the running compose stack.
#   sh scripts/restore.sh backups/tracking-20261215-020000
# Stops the application, verifies checksums, replaces the database and private files, restarts.
set -eu
cd "$(dirname "$0")/.."
src=${1:?usage: restore.sh <backup directory>}
[ -f "$src/db.dump" ] && [ -f "$src/private.tar.gz" ] || { echo "not a backup directory: $src"; exit 1; }

echo "[restore] verifying checksums"
(cd "$src" && sha256sum -c SHA256SUMS)

printf "This replaces ALL current data with %s. Type RESTORE to continue: " "$src"
read -r answer
[ "$answer" = "RESTORE" ] || { echo "aborted"; exit 1; }

docker compose stop nginx backend scheduler
. ./.env

echo "[restore] database"
docker compose exec -T db dropdb -U "$POSTGRES_USER" --if-exists --force "$POSTGRES_DB"
docker compose exec -T db createdb -U "$POSTGRES_USER" "$POSTGRES_DB"
docker compose exec -T db pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges < "$src/db.dump"

echo "[restore] private files"
docker compose run --rm -T --no-deps -v "$(pwd)/$src:/restore:ro" --entrypoint sh backend \
  -c 'find /data/private -mindepth 1 -delete && tar -C /data/private -xzf /restore/private.tar.gz'

docker compose up -d backend scheduler nginx
echo "[restore] done. config.env from the backup was NOT applied automatically; compare it with .env if needed."
