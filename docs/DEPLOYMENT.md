# Deployment

Target: one private server (Linux recommended, 2 vCPU / 4 GB RAM is plenty) on the office network or behind a VPN.
No cloud services are required; after the images are built the system runs without internet.

## Install
```sh
git clone <repo> tracking && cd tracking
cp .env.example .env
#   DJANGO_SECRET_KEY: python -c "import secrets;print(secrets.token_urlsafe(50))"
#   POSTGRES_PASSWORD, DJANGO_ALLOWED_HOSTS, DJANGO_CSRF_TRUSTED_ORIGINS, APP_BASE_URL
sh scripts/make-cert.sh tracking.local      # or put your CA-issued tls.crt / tls.key into infrastructure/certs/
docker compose up -d --build
docker compose exec backend python manage.py create_director --email director@example.org --name "Full Name"
```
Services: `db` (PostgreSQL 16), `backend` (gunicorn; runs migrations on start), `scheduler`, `nginx` (SPA + HTTPS),
`backup`. Optional malware scanning: `docker compose --profile clamav up -d` and set `CLAMAV_HOST=clamav`.

Users open `https://tracking.local` (add the name to internal DNS or each PC's hosts file; with a self-signed certificate,
distribute `infrastructure/certs/tls.crt` to the PCs' trust store).

## Updating
```sh
sh scripts/backup.sh          # take a fresh backup first
git pull && docker compose up -d --build
```

## Backups
The `backup` service runs `infrastructure/backup/backup.sh` every `BACKUP_INTERVAL_SECONDS` (default daily):
- `db.dump` — `pg_dump` custom format
- `private.tar.gz` — all uploaded documents and generated reports
- `config.env` — application configuration
- `SHA256SUMS`, `MANIFEST`

Each run is **verified** (`pg_restore --list`, `tar -t`, checksums) and only then moved from `*.partial` to its final
name. Backups older than `BACKUP_RETENTION_DAYS` (default 30) are deleted. Store `BACKUP_DIR` on a separate disk and copy
it off-site/offline regularly; it contains sensitive data (permissions 0600/0700).

Manual run: `sh scripts/backup.sh`.

## Restore
```sh
sh scripts/restore.sh backups/tracking-20261215-020000
```
Verifies checksums, asks for confirmation (`RESTORE`), stops the app, recreates the database from the dump, replaces
private files, restarts. `config.env` is kept in the backup for reference and is not applied automatically.

**Restore test (2026-12-15):** a backup of the development database was restored into a scratch database:
row counts matched exactly (72 tasks, 57 documents, 66 versions, 321 audit events, 8 users, 60 plan items) and all 67
files were byte-identical by SHA-256. Repeat this drill after major upgrades.

## Telegram (optional)
Set `TELEGRAM_ENABLED=1`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, and register the webhook
`https://<public-host>/api/v1/telegram/webhook/` with that secret. Requires that the server is reachable by Telegram;
skip it for fully offline installations — everything else works without it.

## Local development
See `CLAUDE.md`. Use `DB_CONN_MAX_AGE=0` with `runserver` (its per-request threads otherwise keep idle DB connections).
