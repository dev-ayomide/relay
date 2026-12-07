#!/usr/bin/env bash
# Prepares a Claude Code cloud session. Does nothing on a normal machine.
[ "$CLAUDE_CODE_REMOTE" = "true" ] || exit 0
cd "$CLAUDE_PROJECT_DIR" || exit 0

[ -d node_modules ] || npm ci --no-audit --no-fund

as_root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }
sql() { as_root su postgres -c "psql -tAc \"$1\" ${2:-postgres}"; }

dpkg -s postgresql-16-pgvector >/dev/null 2>&1 || (as_root apt-get update -qq && as_root apt-get install -y -qq postgresql-16-pgvector)
as_root service postgresql start
for _ in $(seq 1 20); do sql "select 1" >/dev/null 2>&1 && break; sleep 0.5; done
[ "$(sql "select 1 from pg_roles where rolname='relay'")" = 1 ] || sql "create role relay login password 'relay'"
[ "$(sql "select 1 from pg_database where datname='relay'")" = 1 ] || sql "create database relay owner relay"
sql "create extension if not exists vector" relay || echo "pgvector isn't available; vector search can't be tested here"

if [ -n "$CLAUDE_ENV_FILE" ]; then
  url=postgres://relay:relay@localhost:5432/relay
  printf 'export DATABASE_URL=%s\nexport DATABASE_URL_UNPOOLED=%s\n' "$url" "$url" >> "$CLAUDE_ENV_FILE"
fi
exit 0
