#!/usr/bin/env bash
# Runs every migration on a throwaway Postgres database and checks the access rules.
# Usage: PSQL="psql -h localhost -p 5432 -U postgres" supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL=${PSQL:-psql}
DB=medcheck_rls_test
$PSQL -q -c "drop database if exists $DB" -c "create database $DB"
for f in tests/supabase-shim.sql schema.sql migrations/0002_claims.sql migrations/0003_review.sql \
         migrations/0004_ai.sql migrations/0005_translations.sql migrations/0006_ai_checked.sql migrations/0007_answers_and_volunteers.sql migrations/0008_lock_trigger_functions.sql migrations/0010_nightly_auto_publish.sql \
         migrations/0013_research_records.sql tests/rls-test.sql; do
  echo "== $f"
  $PSQL -q -t -v ON_ERROR_STOP=1 -d $DB -f "$f"
done
