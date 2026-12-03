#!/usr/bin/env bash
# Paleidžia DB testus vietiniame Postgres (PGHOST/PGPORT nurodo serverį).
# Visos migracijos pritaikomos eilės tvarka, tada paleidžiamos dar kartą (idempotentiškumo patikra).
set -euo pipefail
cd "$(dirname "$0")/../.."
P="psql -h ${PGHOST:-/tmp/pg} -p ${PGPORT:-5544} -U postgres"
$P -q -c "drop database if exists wf_test" -c "create database wf_test" >/dev/null
$P -d wf_test -q -v ON_ERROR_STOP=1 -f tests/db/supabase_stubs.sql 2>&1 | grep -v NOTICE || true
for f in supabase/migrations/*.sql; do $P -d wf_test -q -v ON_ERROR_STOP=1 -f "$f" 2>&1 | grep -v NOTICE || true; done
for f in supabase/migrations/*.sql; do $P -d wf_test -q -v ON_ERROR_STOP=1 -f "$f" 2>&1 | grep -v NOTICE || true; done   # pakartotinis paleidimas
OUT=$($P -d wf_test -q -v ON_ERROR_STOP=1 -f tests/db/security_test.sql 2>&1)
echo "$OUT" | grep -E "PASS|FAIL|ERROR" | sed 's/^psql:[^ ]* NOTICE:  //'
echo "$OUT" | grep -q "ALL DB TESTS PASSED" && echo "== $(echo "$OUT" | grep -c 'PASS:') DB tests passed ==" || { echo "== DB TESTS FAILED =="; exit 1; }
