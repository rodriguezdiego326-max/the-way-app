# Review-only proposed function. Never execute against production, staging or an
# existing database. Requires already verified fresh pinned isolated roles,
# psql_source/psql_owner/check_query/sqlstate, exact source split and no-egress admission.
storage_policy_admission(){
 local unit=$1 file="$WORK/split/storage-policies.sql" grantor='' added=0 rc=0 permission_msg=other
 local probe="$WORK/storage-policy-probe.log"
 # Allowlisted role and catalog booleans only (no data rows or raw error output).
 printf '%s\n' "SELECT 'storage_owner_auth_usage='||has_schema_privilege('supabase_storage_admin','auth','USAGE'); SELECT 'storage_owner_auth_uid_execute='||has_function_privilege('supabase_storage_admin','auth.uid()','EXECUTE'); SELECT 'storage_owner_storage_usage='||has_schema_privilege('supabase_storage_admin','storage','USAGE'); SELECT 'storage_owner_foldername_execute='||has_function_privilege('supabase_storage_admin','storage.foldername(text)','EXECUTE'); SELECT 'authenticated_auth_usage='||has_schema_privilege('authenticated','auth','USAGE'); SELECT 'authenticated_uid_execute='||has_function_privilege('authenticated','auth.uid()','EXECUTE');" | psql_source
 check_query postgres exact_storage_policy_user_dependencies "SELECT has_schema_privilege('authenticated','auth','USAGE') AND has_function_privilege('authenticated','auth.uid()','EXECUTE') AND has_schema_privilege('authenticated','storage','USAGE') AND has_function_privilege('authenticated','storage.foldername(text)','EXECUTE');"
 apply_exact_storage_policy(){
  { printf 'BEGIN; SET LOCAL search_path TO public,extensions; SET LOCAL client_min_messages=warning;\n'; cat "$file"; printf '\nCOMMIT;\n'; } | psql_owner supabase_storage_admin >"$probe" 2>&1
 }
 if apply_exact_storage_policy; then
  echo 'PASS exact Storage owner source policy transaction without additional grant'
 else
  rc=$?
  if grep -qi 'permission denied for schema auth' "$probe"; then permission_msg=auth-schema-usage
  elif grep -qiE 'permission denied for function uid' "$probe"; then permission_msg=auth-uid-execute
  elif grep -qi 'permission denied for schema storage' "$probe"; then permission_msg=storage-schema-usage
  elif grep -qi 'permission denied for function foldername' "$probe"; then permission_msg=storage-foldername-execute
  elif grep -qi 'must be owner of table objects' "$probe"; then permission_msg=table-owner
  fi
  echo "DIAG source Storage policy failure SQLSTATE=$(sqlstate "$probe") category=$permission_msg"
  # Only one locally reproduced narrow permission deficiency is eligible.
  # Other errors or contradictory effective privileges must stop, not elevate.
  [[ "$(sqlstate "$probe")" == 42501 && "$permission_msg" == auth-schema-usage ]] || { echo 'STOP unqualified Storage policy error'; return 1; }
  [[ "$(printf '%s\n' "SELECT has_schema_privilege('supabase_storage_admin','auth','USAGE');" | psql_source)" == f ]] || { echo 'STOP contradictory Auth schema privilege'; return 1; }
  # Prefer exact existing Auth schema owner or existing auth-owner grant option.
  # Otherwise allow the already-verified existing postgres operator only if it
  # independently has the grant option, never using SET ROLE or superuser.
  if [[ "$(printf '%s\n' "SELECT has_schema_privilege('supabase_auth_admin','auth','USAGE WITH GRANT OPTION');" | psql_source)" == t ]]; then grantor=supabase_auth_admin
  elif [[ "$(printf '%s\n' "SELECT has_schema_privilege(current_user,'auth','USAGE WITH GRANT OPTION');" | psql_source)" == t ]]; then grantor=postgres
  else echo 'STOP no existing permitted Auth schema grantor'; return 1; fi
  schema_op(){
   local sql=$1
   if [[ "$grantor" == postgres ]]; then printf '%s\n' "$sql" | psql_source >"$WORK/policy-grant.log" 2>&1
   else printf '%s\n' "$sql" | psql_owner supabase_auth_admin >"$WORK/policy-grant.log" 2>&1; fi
  }
  schema_op 'GRANT USAGE ON SCHEMA auth TO supabase_storage_admin;' || { echo "STOP exact usage grant SQLSTATE=$(sqlstate "$WORK/policy-grant.log")"; return 1; }
  added=1
  rc=0
  if check_query postgres temporarily_admitted_storage_owner "SELECT has_schema_privilege('supabase_storage_admin','auth','USAGE');"; then
    apply_exact_storage_policy || rc=$?
  else rc=1; fi
  # Revoke freshly added privilege even when the transactional DDL fails.
  schema_op 'REVOKE USAGE ON SCHEMA auth FROM supabase_storage_admin;' || { echo "STOP exact usage revocation SQLSTATE=$(sqlstate "$WORK/policy-grant.log")"; return 1; }
  check_query postgres restored_storage_owner_auth_usage "SELECT NOT has_schema_privilege('supabase_storage_admin','auth','USAGE');" || return 1
  [[ "$rc" == 0 ]] || { echo "STOP exact Storage source policy still denied SQLSTATE=$(sqlstate "$probe")"; return 1; }
  echo "PASS exact Storage source policy transaction with narrowly scoped temporary Auth schema USAGE restored grantor=$grantor"
 fi
 check_query postgres source_storage_policies "SELECT count(*)=4 AND (SELECT relrowsecurity FROM pg_class WHERE oid='storage.objects'::regclass) FROM pg_policy WHERE polrelid='storage.objects'::regclass AND polname IN ('select_own_transcription_temp_objects','insert_own_transcription_temp_objects','update_own_transcription_temp_objects','delete_own_transcription_temp_objects');"
}
