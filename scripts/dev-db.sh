#!/bin/sh
# A private PostgreSQL for local development and tests, kept in .local/pg (git-ignored).
# It runs on port 5433 so it never touches another Postgres on this machine.
#   sh scripts/dev-db.sh start | stop | status
# Needs PostgreSQL 16+ binaries on PATH (macOS: brew install postgresql@18).
set -eu
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/.local/pg"
PORT="${RR_PG_PORT:-5433}"
LOG="$ROOT/.local/pg.log"

case "${1:-start}" in
  start)
    mkdir -p "$ROOT/.local"
    if [ ! -f "$DATA/PG_VERSION" ]; then
      initdb -D "$DATA" -U reporealm --auth=trust --encoding=UTF8 >/dev/null
    fi
    if ! pg_ctl -D "$DATA" status >/dev/null 2>&1; then
      pg_ctl -D "$DATA" -l "$LOG" -o "-p $PORT -k /tmp" -w start >/dev/null
    fi
    for db in reporealm reporealm_test; do
      psql -h /tmp -p "$PORT" -U reporealm -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1 \
        || createdb -h /tmp -p "$PORT" -U reporealm "$db"
    done
    echo "Postgres is running on port $PORT."
    echo "DATABASE_URL=postgresql://reporealm@localhost:$PORT/reporealm"
    ;;
  stop)
    pg_ctl -D "$DATA" -w stop >/dev/null && echo "Postgres stopped."
    ;;
  status)
    pg_ctl -D "$DATA" status
    ;;
  *)
    echo "usage: sh scripts/dev-db.sh start|stop|status" >&2
    exit 2
    ;;
esac
