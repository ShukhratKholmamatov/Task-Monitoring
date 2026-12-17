#!/bin/sh
# Run a backup now (the `backup` service also runs one every BACKUP_INTERVAL_SECONDS).
set -eu
cd "$(dirname "$0")/.."
docker compose exec -T backup sh /backup.sh
