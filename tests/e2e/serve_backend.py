"""Start the Django backend on a fresh, seeded E2E database (used by Playwright's webServer).

Never touches the development or production database: it always (re)creates `tracking_e2e`.
Run with the backend virtualenv's Python from the repository root.
"""
import os
import pathlib
import subprocess
import sys

import psycopg

ROOT = pathlib.Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
DB = "tracking_e2e"
PORT = os.environ.get("E2E_BACKEND_PORT", "8001")

env = {
    **os.environ,
    "DJANGO_DEBUG": "1",
    "POSTGRES_DB": DB,
    "PRIVATE_STORAGE_ROOT": str(ROOT / "tests" / "e2e" / ".storage"),
    "LOGIN_MAX_ATTEMPTS": "50",
    "DB_CONN_MAX_AGE": "0",
}
conn_args = dict(
    host=env.get("POSTGRES_HOST", "127.0.0.1"),
    port=env.get("POSTGRES_PORT", "5442"),
    user=env.get("POSTGRES_USER", "tracking"),
    password=env.get("POSTGRES_PASSWORD", "tracking_dev"),
    dbname="postgres",
    autocommit=True,
)
with psycopg.connect(**conn_args) as c:
    c.execute(f'DROP DATABASE IF EXISTS "{DB}" WITH (FORCE)')
    c.execute(f'CREATE DATABASE "{DB}"')

py = sys.executable
manage = [py, "manage.py"]
for cmd in (["migrate", "--noinput", "-v0"], ["createcachetable"], ["seed_dev", "--force"]):
    subprocess.run(manage + cmd, cwd=BACKEND, env=env, check=True)
# A child process (not exec) so Playwright can stop the whole tree on Windows too.
sys.exit(subprocess.call(manage + ["runserver", f"127.0.0.1:{PORT}", "--noreload"], cwd=BACKEND, env=env))
