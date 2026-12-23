#!/usr/bin/env bash
# Tests shelf.sql on plain Postgres, on top of Bank of Dad's real tables.
# Usage: BANK_OF_DAD=../bank-of-dad [MONEY_FOR_COUPLES=../money-for-couples] PGHOST=... PGUSER=postgres supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
BOD="${BANK_OF_DAD:-../../bank-of-dad}/supabase"
DB="${SHELF_TEST_DB:-shelf_test}"
run() { psql -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }

psql -q -v ON_ERROR_STOP=1 -d postgres -c "set client_min_messages = warning" -c "drop database if exists $DB" -c "create database $DB"
run -f "$BOD/tests/shim.sql"
for m in "$BOD"/migrations/*.sql; do run -f "$m"; done
run -f "$BOD/tests/helpers.sql" -f shelf.sql
if [ -n "${MONEY_FOR_COUPLES:-}" ]; then run -c "create publication supabase_realtime" -f "$MONEY_FOR_COUPLES/supabase/mfc_with_bank_of_dad.sql"; fi
run -f tests/family.sql >/dev/null
[ "${1:-}" = setup ] && exit 0
run -f tests/shelf.test.sql 2>&1 | sed -n -e 's/^.*NOTICE:  //p' -e '/ERROR/p'
echo "All shelf database tests passed."
