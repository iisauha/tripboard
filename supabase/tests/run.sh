#!/usr/bin/env bash
# Runs every migration and the security tests in a throwaway database.
# Uses the standard PG* environment variables. Local and CI only.
set -euo pipefail
cd "$(dirname "$0")"
export PGOPTIONS='--client-min-messages=notice'
db="tripboard_test_$$"
createdb "$db"
trap 'dropdb --force "$db"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f stub.sql
for f in ../migrations/*.sql; do psql -qX -1 -v ON_ERROR_STOP=1 -d "$db" -f "$f"; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f security.sql -f tools.sql -f journal.sql -f membership.sql -f places.sql -f schedule.sql -f costs.sql -f backups.sql -f forks.sql 2>&1 | sed '/^$/d; s/^.*NOTICE:  //'
