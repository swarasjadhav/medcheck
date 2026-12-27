#!/usr/bin/env bash
# Runs every migration on a throwaway Postgres database and checks the access rules.
# Usage: PSQL="psql -h localhost -p 5432 -U postgres" supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL=${PSQL:-psql}
DB=medcheck_rls_test
$PSQL -q -c "drop database if exists $DB" -c "create database $DB"
for f in tests/supabase-shim.sql schema.sql migrations/*.sql tests/rls-test.sql; do
  echo "== $f"
  $PSQL -q -t -v ON_ERROR_STOP=1 -d $DB -f "$f"
done
