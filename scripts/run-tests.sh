#!/bin/bash
# Runs every test, one file at a time (together they get in each other's way), after starting the private test database on this computer.
# The tests never touch the live Supabase project: its addresses are blocked inside them.
#   scripts/run-tests.sh                 all tests
#   scripts/run-tests.sh test/round5/*   some of them
# Needs Node 22+, PostgreSQL 16 (for the database tests) and Playwright with Chrome (PLAYWRIGHT_PATH and CHROME_PATH can point to them).
cd "$(dirname "$0")/.." || exit 1
if ! sudo -n -u postgres /usr/lib/postgresql/16/bin/pg_isready -q 2>/dev/null; then
  sudo -n pg_ctlcluster 16 main start 2>/dev/null || pg_ctlcluster 16 main start 2>/dev/null; sleep 2
  sudo -n -u postgres /usr/lib/postgresql/16/bin/pg_isready -q || echo "The test database isn't running: the migration, staging and approval tests will fail. Start PostgreSQL 16 first."
fi
[ $# -gt 0 ] || set -- test/*.test.mjs test/*/*.test.mjs
exec node --test --test-concurrency=1 "$@"
