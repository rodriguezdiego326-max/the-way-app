#!/usr/bin/env bash
# Disposable CI container only. No real provider calls or production connection.
set -euo pipefail
: "${TEST_CONTAINER:?CI postgres service container required}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
owner=10000000-0000-4000-8000-000000000001
session=20000000-0000-4000-8000-000000000001
draft=41000000-0000-4000-8000-000000000001
draft2=41000000-0000-4000-8000-000000000002
draft3=41000000-0000-4000-8000-000000000003
claims="{\"sub\":\"$owner\",\"aal\":\"aal2\",\"session_id\":\"$session\"}"
q() { docker exec -i "$TEST_CONTAINER" psql -X -qAt -v ON_ERROR_STOP=1 -U postgres -d solapath_test "$@"; }
run_session() {
  local name="$1" file="$2"
  docker exec -i -e "PGAPPNAME=$name" "$TEST_CONTAINER" psql -X -qAt -v ON_ERROR_STOP=1 -U postgres -d solapath_test < "$file"
}
# Observe real server waits instead of guessing when another transaction started.
wait_state() {
  local name="$1" predicate="$2" n
  for n in $(seq 1 80); do
    if [[ "$(q -c "select count(*) from pg_stat_activity where application_name='$name' and $predicate")" == 1 ]]; then return 0; fi
    sleep 0.1
  done
  echo "Expected wait not observed: $name ($predicate)" >&2
  return 1
}
finish() {
  local pid="$1" log="$2"
  if ! wait "$pid"; then cat "$log" >&2; return 1; fi
}
owner_prefix() {
  printf "set role authenticated;\nselect set_config('request.jwt.claims','%s',false);\nset statement_timeout='25s';\n" "$claims"
}
service_prefix() {
  printf "set role service_role;\nselect set_config('request.jwt.claims','{}',false);\nset statement_timeout='25s';\n"
}
# Committed synthetic setup, following the rollback-only integration smoke tests.
{
  owner_prefix
  cat <<SQL
select public.communication_global_set_paused(false,(public.communication_global_status()->>'generation')::uuid,true);
select public.communication_preferences_set('email',true);
select public.communication_email_enroll(true);
select public.communication_draft_save('$draft',0,'email','all','Race fixture','Body','Prueba','Texto');
select public.communication_draft_save('$draft2',0,'email','all','Pause fixture','Body','Prueba','Texto');
select public.communication_draft_save('$draft3',0,'email','all','Claim fixture','Body','Prueba','Texto');
select public.communication_external_set_enabled(true);
select public.communication_branded_owner_arm(true,repeat('a',64));
SQL
} | q > "$work/setup.log"

# Race 1: separate plain and branded reservation controls, shared unique guard.
# A holds its transaction after reserving. B must block on the unique key, then fail.
{
  owner_prefix
  cat <<SQL
begin;
select public.communication_external_reserve('$draft',1,'en',null,true);
select pg_sleep(6);
commit;
SQL
} > "$work/a.sql"
{
  owner_prefix
  cat <<SQL
do \$\$
begin
 begin
  perform public.communication_branded_owner_reserve('$draft',1,'es',true,repeat('a',64));
  raise exception 'concurrent duplicate reservation succeeded';
 exception when insufficient_privilege then
  if sqlerrm<>'unresolved_owner_test' then raise;end if;
 end;
end;
\$\$;
SQL
} > "$work/b.sql"
run_session race_reserve_a "$work/a.sql" >"$work/a.log" 2>&1 & a=$!
wait_state race_reserve_a "wait_event='PgSleep'"
run_session race_reserve_b "$work/b.sql" >"$work/b.log" 2>&1 & b=$!
wait_state race_reserve_b "wait_event_type='Lock'"
finish "$a" "$work/a.log"
finish "$b" "$work/b.log"
[[ "$(q -c "select count(*) from private.communication_owner_test_guard where draft_id='$draft'")" == 1 ]]
[[ "$(q -c "select count(*) from private.communication_branded_owner_attempts where draft_id='$draft'")" == 0 ]]
echo "PASS: concurrent cross-mode reservation serialized and rejected"

# Race 2: pause acquires exclusive global lock before a service claim.
# Pause blocks outstanding reservations and claim returns NULL after commit.
{
 owner_prefix
 echo "select public.communication_external_reserve('$draft2',1,'en',null,true);"
} | q > "$work/reserve2.log"
attempt2="$(q -c "select id from private.communication_external_tests where draft_id='$draft2'")"
{
 owner_prefix
 cat <<SQL
begin;
select public.communication_global_set_paused(true,null,true);
select pg_sleep(6);
commit;
SQL
} > "$work/a.sql"
{
 service_prefix
 cat <<SQL
do \$\$
begin
 if public.communication_external_claim('$attempt2','$owner') is not null then raise exception 'claim escaped pause';end if;
end;
\$\$;
SQL
} > "$work/b.sql"
run_session race_pause_a "$work/a.sql" >"$work/a.log" 2>&1 & a=$!
wait_state race_pause_a "wait_event='PgSleep'"
run_session race_pause_b "$work/b.sql" >"$work/b.log" 2>&1 & b=$!
wait_state race_pause_b "wait_event_type='Lock'"
finish "$a" "$work/a.log"
finish "$b" "$work/b.log"
[[ "$(q -c "select status from private.communication_external_tests where id='$attempt2'")" == blocked ]]
[[ "$(q -c "select count(*) from private.communication_owner_test_guard where draft_id='$draft2'")" == 0 ]]
echo "PASS: pause-before-claim blocks reservation and provider claim"

# Race 3: claim takes shared lock before pause. Pause must wait; already-claimed
# outcome stays attempting, no second claim, result recording remains available.
{
 owner_prefix
 cat <<SQL
select public.communication_global_set_paused(false,(public.communication_global_status()->>'generation')::uuid,true);
select public.communication_external_set_enabled(true);
select public.communication_external_reserve('$draft3',1,'en',null,true);
SQL
} | q > "$work/reserve3.log"
attempt3="$(q -c "select id from private.communication_external_tests where draft_id='$draft3'")"
{
 service_prefix
 cat <<SQL
begin;
do \$\$
begin
 if public.communication_external_claim('$attempt3','$owner') is null then raise exception 'initial claim failed';end if;
end;
\$\$;
select pg_sleep(6);
commit;
SQL
} > "$work/a.sql"
{
 owner_prefix
 echo "select public.communication_global_set_paused(true,null,true);"
} > "$work/b.sql"
run_session race_claim_a "$work/a.sql" >"$work/a.log" 2>&1 & a=$!
wait_state race_claim_a "wait_event='PgSleep'"
run_session race_claim_b "$work/b.sql" >"$work/b.log" 2>&1 & b=$!
wait_state race_claim_b "wait_event_type='Lock'"
finish "$a" "$work/a.log"
finish "$b" "$work/b.log"
[[ "$(q -c "select status from private.communication_external_tests where id='$attempt3'")" == attempting ]]
{
 service_prefix
 cat <<SQL
do \$\$
begin
 if public.communication_external_claim('$attempt3','$owner') is not null then raise exception 'second claim succeeded';end if;
 if not public.communication_external_record('$attempt3','$owner','unknown') then raise exception 'outcome recording blocked by pause';end if;
end;
\$\$;
SQL
} | q > "$work/record.log"
[[ "$(q -c "select status from private.communication_external_tests where id='$attempt3'")" == unknown ]]
[[ "$(q -c "select count(*) from private.communication_owner_test_guard where draft_id='$draft3'")" == 1 ]]
[[ "$(q -c "select paused from private.communication_global_control where singleton")" == t ]]
echo "PASS: claim-before-pause serialized; unknown retained; no duplicate claim"
