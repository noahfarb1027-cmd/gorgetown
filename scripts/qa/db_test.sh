#!/usr/bin/env bash
# Apply every migration to a throwaway local Postgres (with a minimal Supabase auth stub) and run the economy + RLS checks.
# Usage: scripts/qa/db_test.sh   (needs /usr/lib/postgresql/16; run as root — uses the postgres OS user)
set -uo pipefail
cd "$(dirname "$0")/../.."
B=/usr/lib/postgresql/16/bin; D=/var/tmp/gtpg; PORT=5499
if ! psql -h /var/tmp -p $PORT -U postgres -c "select 1" >/dev/null 2>&1; then
  rm -rf $D; mkdir -p $D; chown postgres $D
  su postgres -c "$B/initdb -D $D/data -A trust >/dev/null && $B/pg_ctl -D $D/data -o '-p $PORT -k /var/tmp' -l $D/log start" >/dev/null; sleep 2
fi
P="psql -h /var/tmp -p $PORT -U postgres -q"
$P -c "drop database if exists gt_test" -c "create database gt_test"
$P -v ON_ERROR_STOP=1 -d gt_test -f scripts/qa/db/supabase_stub.sql
# Supabase grants table privileges by default at creation time; mirror that before the migrations run
$P -d gt_test -c "grant usage on schema public to anon, authenticated, service_role; alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;"
for f in supabase/migrations/*.sql; do echo "== apply $f"; out=$($P -v ON_ERROR_STOP=1 -d gt_test -f "$f" 2>&1) || { echo "$out"; exit 1; }; echo "$out" | grep -v NOTICE; done
$P -v ON_ERROR_STOP=1 -d gt_test -f supabase/seed/collectibles.sql
echo "== economy (expected errors: non-Cornell email, out of order, too far, not enough bux, permission denied ×2-3, unknown item, collect_for as user: permission denied)"
psql -h /var/tmp -p $PORT -U postgres -d gt_test -tA -f scripts/qa/db/economy.sql 2>&1 | grep -v "^$\|CONTEXT\|^DETAIL\|^LINE\|^ *\^"
echo "== RLS (expected: own rows only; self-update of bux and ledger inserts refused)"
psql -h /var/tmp -p $PORT -U postgres -d gt_test -tA -f scripts/qa/db/rls.sql 2>&1 | grep -v "^$\|CONTEXT\|^LINE\|^ *\^"
echo "== story (0009–0017; expected errors: out of order ×3, already claimed ×3, not yet ×5, retired quest ×2, RLS insert refused, already graduated; every 0017 order check true)"
psql -h /var/tmp -p $PORT -U postgres -d gt_test -tA -f scripts/qa/db/story.sql 2>&1 | grep -v "^$\|CONTEXT\|^LINE\|^ *\^\|PL/pgSQL"
echo "== challenges (0013; expected: permission denied ×1, every check true, balances 115/120/125/115/140/155)"
psql -h /var/tmp -p $PORT -U postgres -d gt_test -tA -f scripts/qa/db/challenge.sql 2>&1 | grep -v "^$\|CONTEXT\|^LINE\|^ *\^\|PL/pgSQL"
echo "== story account (0015; expected errors: already made ×2, only store items, own items ×2, permission denied ×1, too large, no profile)"
psql -h /var/tmp -p $PORT -U postgres -d gt_test -tA -f scripts/qa/db/story_account.sql 2>&1 | grep -v "^$\|CONTEXT\|^LINE\|^ *\^\|PL/pgSQL"
echo "== minigame payouts (0018; expected: formula 160|160|80|40|16|16|5|0, runs 1-6 pay 160, 7-9 pay 80/40/20, too fast 0, balance 1200)"
psql -h /var/tmp -p $PORT -U postgres -d gt_test -tA -f scripts/qa/db/activity_pay.sql 2>&1 | grep -v "^$\|CONTEXT\|^LINE\|^ *\^\|PL/pgSQL"
echo "== story trivia (0025; must print 'story_trivia checks passed', fails the run otherwise)"
psql -h /var/tmp -p $PORT -U postgres -d gt_test -tA -v ON_ERROR_STOP=1 -f scripts/qa/db/story_trivia.sql 2>&1 | grep -v "^$\|CONTEXT\|^LINE\|^ *\^\|PL/pgSQL"; [ "${PIPESTATUS[0]}" = 0 ] || { echo "story trivia checks FAILED"; exit 1; }
