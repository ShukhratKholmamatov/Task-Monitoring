#!/bin/sh
# One backup run: PostgreSQL dump + private documents + configuration, verified and checksummed.
# Runs inside the `backup` container (PG* variables set by docker-compose) or anywhere with
# pg_dump/pg_restore available and these variables set:
#   PGHOST PGUSER PGPASSWORD PGDATABASE   database connection
#   PRIVATE_DIR   (default /data/private)  private document storage
#   CONFIG_FILE   (default /config/.env)   application configuration
#   BACKUP_ROOT   (default /backups)       destination — keep it outside the app's reach
#   BACKUP_RETENTION_DAYS (default 30)
set -eu

PRIVATE_DIR=${PRIVATE_DIR:-/data/private}
CONFIG_FILE=${CONFIG_FILE:-/config/.env}
BACKUP_ROOT=${BACKUP_ROOT:-/backups}
RETENTION=${BACKUP_RETENTION_DAYS:-30}

umask 077
stamp=$(date -u +%Y%m%d-%H%M%S)
dir="$BACKUP_ROOT/tracking-$stamp"
tmp="$dir.partial"
mkdir -p "$tmp"

echo "[backup] $stamp: dumping database $PGDATABASE"
pg_dump --format=custom --no-owner --no-privileges --file="$tmp/db.dump"

echo "[backup] archiving private files"
tar -C "$PRIVATE_DIR" -czf "$tmp/private.tar.gz" .

if [ -f "$CONFIG_FILE" ]; then
  cp "$CONFIG_FILE" "$tmp/config.env"
fi

echo "[backup] verifying"
pg_restore --list "$tmp/db.dump" >/dev/null
tar -tzf "$tmp/private.tar.gz" >/dev/null
(cd "$tmp" && sha256sum * > SHA256SUMS)
echo "created=$stamp database=$PGDATABASE" > "$tmp/MANIFEST"

mv "$tmp" "$dir"
echo "[backup] done: $dir ($(du -sh "$dir" | cut -f1))"

# Retention: remove complete backups older than RETENTION days, and stale partial runs.
find "$BACKUP_ROOT" -maxdepth 1 -type d -name 'tracking-*' -mtime "+$RETENTION" -exec rm -rf {} +
find "$BACKUP_ROOT" -maxdepth 1 -type d -name 'tracking-*.partial' -mmin +720 -exec rm -rf {} +
