# Sourced only inside run.sh after pinned real service migration and containment.
# No role elevation, ownership reassignment or RLS bypass is requested.
psql_source(){ psql_local; }
psql_owner(){
 local role=$1
 [[ "$role" == supabase_auth_admin || "$role" == supabase_storage_admin ]]
 docker exec -i "$DB_ID" sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -w -X -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -h 127.0.0.1 -U "$1" -d postgres' owner-login "$role"
}
# Exact existing platform role only, current ephemeral database password only.
# The caller independently proves exact auth schema ownership before attempting
# this login. No password reset, pg_hba edit, role creation, or privilege escalation.
psql_platform(){
 docker exec -i "$DB_ID" sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -w -X -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -h 127.0.0.1 -U supabase_admin -d postgres'
}
check_query(){
 local role=$1 label=$2 query=$3 out
 if [[ "$role" == postgres ]]; then
   if ! out=$(printf '%s\n' "$query" | psql_source 2>"$WORK/owner-error"); then
     printf 'STOP owner preflight %s role=%s SQLSTATE=%s\n' "$label" "$role" "$(sqlstate "$WORK/owner-error")"; return 1
   fi
 else
   if ! out=$(printf '%s\n' "$query" | psql_owner "$role" 2>"$WORK/owner-error"); then
     printf 'STOP owner preflight %s role=%s SQLSTATE=%s\n' "$label" "$role" "$(sqlstate "$WORK/owner-error")"; return 1
   fi
 fi
 [[ "$out" == t ]] || { printf 'STOP owner preflight %s role=%s predicate=false\n' "$label" "$role"; return 1; }
 printf 'PASS owner preflight %s role=%s\n' "$label" "$role"
}
sqlstate(){ local c; c=$(grep -oE '(ERROR|FATAL):  [0-9A-Z]{5}:' "$1" | head -1 | cut -d: -f2 | tr -d ' ' || true); printf '%s' "${c:-unclassified}"; }
# Separate prior login error from role flags and output format; log only classification.
oldrc=0
printf '%s\n' "SELECT current_user='supabase_admin' AND inet_server_addr() IS NULL; SELECT rolsuper FROM pg_roles WHERE rolname=current_user;" |
 docker exec -i "$DB_ID" psql -w -X -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -h /var/run/postgresql -U supabase_admin -d postgres >"$WORK/old-role-out" 2>"$WORK/old-role-error" || oldrc=$?
if [[ "$oldrc" != 0 ]]; then
 reason=other
 if grep -qiE 'no password supplied|password authentication failed' "$WORK/old-role-error"; then reason=socket-password-authentication; elif grep -qi 'not permitted to log in' "$WORK/old-role-error"; then reason=role-nologin; elif grep -qi 'peer authentication failed' "$WORK/old-role-error"; then reason=peer-authentication; fi
 echo "DIAG prior supabase_admin socket login failed reason=$reason SQLSTATE=$(sqlstate "$WORK/old-role-error")"
else
 mapfile -t old <"$WORK/old-role-out"
 echo "DIAG prior supabase_admin socket identity=${old[0]:-missing} existing_superuser=${old[1]:-missing}"
fi
check_query postgres application_socket "SELECT current_user=session_user AND current_user='postgres' AND inet_server_addr() IS NULL AND current_database()='postgres' AND has_schema_privilege(current_user,'public','CREATE') AND has_database_privilege(current_user,current_database(),'CREATE');"
check_query supabase_auth_admin exact_auth_owner "SELECT current_user=session_user AND current_user='supabase_auth_admin' AND inet_server_addr()='127.0.0.1'::inet AND inet_client_addr()='127.0.0.1'::inet AND NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) AND (SELECT relowner=current_user::regrole FROM pg_class WHERE oid='auth.users'::regclass);"
check_query supabase_storage_admin exact_storage_owner "SELECT current_user=session_user AND current_user='supabase_storage_admin' AND inet_server_addr()='127.0.0.1'::inet AND inet_client_addr()='127.0.0.1'::inet AND NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) AND (SELECT relowner=current_user::regrole AND relrowsecurity FROM pg_class WHERE oid='storage.objects'::regclass) AND (SELECT relowner=current_user::regrole FROM pg_class WHERE oid='storage.buckets'::regclass);"
# Record existing privileges as booleans; no row/role-password data.
printf '%s\n' "SELECT 'postgres existing_superuser='||rolsuper||' existing_bypassrls='||rolbypassrls FROM pg_roles WHERE rolname='postgres';" | psql_source
check_query postgres auth_storage_existing_read "SELECT has_schema_privilege(current_user,'auth','USAGE') AND has_schema_privilege(current_user,'storage','USAGE') AND has_table_privilege(current_user,'auth.users','SELECT') AND has_table_privilege(current_user,'auth.sessions','SELECT') AND has_table_privilege(current_user,'auth.identities','SELECT') AND has_table_privilege(current_user,'auth.refresh_tokens','SELECT') AND has_table_privilege(current_user,'storage.objects','SELECT') AND has_function_privilege(current_user,'auth.uid()','EXECUTE') AND has_function_privilege(current_user,'auth.jwt()','EXECUTE');"
added_ref=0
if [[ "$(printf '%s\n' "SELECT has_column_privilege(current_user,'auth.users','id','REFERENCES');" | psql_source)" != t ]]; then
 printf '%s\n' 'GRANT REFERENCES(id) ON auth.users TO postgres;' | psql_owner supabase_auth_admin >"$WORK/owner-op" 2>"$WORK/owner-error" || { echo "STOP exact Auth REFERENCES owner grant SQLSTATE=$(sqlstate "$WORK/owner-error")"; exit 1; }
 added_ref=1
fi
check_query postgres exact_auth_fk "SELECT has_column_privilege(current_user,'auth.users','id','REFERENCES');"
# Preserve actual publication ownership and fail closed if application role cannot manage it.
check_query postgres existing_publication_authority "SELECT NOT EXISTS(SELECT FROM pg_publication WHERE pubname='supabase_realtime' AND NOT pg_has_role(current_user,pubowner,'USAGE'));"
# No psql output from application DDL is public, only the failing unit/role/SQLSTATE.
apply_source(){
 local role=$1 filename=$2 unit=$3
 if [[ "$role" == postgres ]]; then
   if ! { printf 'SET search_path TO public,extensions; SET client_min_messages=warning;\n'; cat "$filename"; printf '\n'; } | psql_source >"$WORK/source.log" 2>&1; then
     echo "STOP SOURCE_REPLAY unit=$unit role=$role completed=$count SQLSTATE=$(sqlstate "$WORK/source.log")"; return 1
   fi
 else
   if ! { printf 'SET search_path TO public,extensions; SET client_min_messages=warning;\n'; cat "$filename"; printf '\n'; } | psql_owner "$role" >"$WORK/source.log" 2>&1; then
     echo "STOP SOURCE_REPLAY unit=$unit role=$role completed=$count SQLSTATE=$(sqlstate "$WORK/source.log")"; return 1
   fi
 fi
}
auth_trigger(){
 local fn='private.communication_email_revoke_address()' grant_usage=0 grant_exec=0
 if [[ "$(printf '%s\n' "SELECT has_schema_privilege('supabase_auth_admin','private','USAGE');" | psql_source)" != t ]]; then
    echo 'GRANT USAGE ON SCHEMA private TO supabase_auth_admin;' | psql_source >"$WORK/owner-op" 2>"$WORK/owner-error" || { echo "STOP exact trigger schema grant SQLSTATE=$(sqlstate "$WORK/owner-error")"; return 1; }
    grant_usage=1
 fi
 if [[ "$(printf '%s\n' "SELECT has_function_privilege('supabase_auth_admin','$fn','EXECUTE');" | psql_source)" != t ]]; then
    echo "GRANT EXECUTE ON FUNCTION $fn TO supabase_auth_admin;" | psql_source >"$WORK/owner-op" 2>"$WORK/owner-error" || { echo "STOP exact trigger function grant SQLSTATE=$(sqlstate "$WORK/owner-error")"; return 1; }
    grant_exec=1
 fi
 # Trigger CREATE checks EXECUTE at admission; future calls run as exact original function owner.
 apply_source supabase_auth_admin "$WORK/split/auth-trigger.sql" "$1:trigger"
 if [[ "$grant_exec" == 1 ]]; then echo "REVOKE EXECUTE ON FUNCTION $fn FROM supabase_auth_admin;" | psql_source >"$WORK/owner-op"; fi
 if [[ "$grant_usage" == 1 ]]; then echo 'REVOKE USAGE ON SCHEMA private FROM supabase_auth_admin;' | psql_source >"$WORK/owner-op"; fi
 check_query postgres auth_trigger_exact "SELECT EXISTS(SELECT FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='auth.users'::regclass AND t.tgname='communication_email_revoke_address' AND p.oid='$fn'::regprocedure AND p.proowner='postgres'::regrole AND p.prosecdef);"
}
