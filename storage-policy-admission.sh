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
  else
   echo 'DIAG no existing permitted Auth schema grantor among service/application roles'
   local owner_rc=0
   existing_policy_authority || owner_rc=$?
   if [[ "$owner_rc" == 0 ]]; then return 0; fi
   [[ "$owner_rc" == 2 ]] || return 1
   # Only the known platform role, only if actual auth schema owner, and only
   # using an existing login. No reset, role creation, elevation or SET ROLE.
   local owner_predicate platform_flags
   owner_predicate=$(printf '%s\n' "SELECT EXISTS(SELECT FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner WHERE n.nspname='auth' AND r.rolname='supabase_admin' AND r.rolcanlogin);" | psql_source) || return 1
   [[ "$owner_predicate" == t ]] || { echo 'STOP no existing permitted Storage policy owner authority'; return 1; }
   platform_flags=$(printf '%s\n' "SELECT current_user=session_user AND current_user='supabase_admin' AND inet_server_addr()='127.0.0.1'::inet AND inet_client_addr()='127.0.0.1'::inet AND current_database()='postgres' AND (SELECT nspowner=current_user::regrole FROM pg_namespace WHERE nspname='auth') AND has_schema_privilege(current_user,'auth','USAGE WITH GRANT OPTION');" | psql_platform 2>"$WORK/platform-owner-error") || { echo "STOP exact platform schema owner login SQLSTATE=$(sqlstate "$WORK/platform-owner-error")"; return 1; }
   [[ "$platform_flags" == t ]] || { echo 'STOP exact platform schema owner admission predicate=false'; return 1; }
   echo 'PASS authenticated existing exact platform Auth schema owner role=supabase_admin'
   grantor=supabase_admin
  fi
  schema_op(){
   local sql=$1
   if [[ "$grantor" == postgres ]]; then printf '%s\n' "$sql" | psql_source >"$WORK/policy-grant.log" 2>&1
   elif [[ "$grantor" == supabase_admin ]]; then printf '%s\n' "$sql" | psql_platform >"$WORK/policy-grant.log" 2>&1
   else printf '%s\n' "$sql" | psql_owner supabase_auth_admin >"$WORK/policy-grant.log" 2>&1; fi
  }
  local acl_sql acl_before acl_after
  acl_sql="SELECT md5(jsonb_build_array((SELECT jsonb_agg(jsonb_build_array(nspname,nspowner,(SELECT jsonb_agg(jsonb_build_array(a.grantor,a.grantee,a.privilege_type,a.is_grantable) ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable) FROM aclexplode(COALESCE(nspacl,acldefault('n',nspowner))) a)) ORDER BY nspname) FROM pg_namespace WHERE nspname IN ('auth','storage')),(SELECT jsonb_build_array(relowner,relacl,relrowsecurity,relforcerowsecurity) FROM pg_class WHERE oid='storage.objects'::regclass),(SELECT jsonb_agg(jsonb_build_array(roleid,member,grantor,admin_option,inherit_option,set_option) ORDER BY roleid,member,grantor) FROM pg_auth_members),(SELECT jsonb_agg(jsonb_build_array(oid,proowner,proacl) ORDER BY oid) FROM pg_proc WHERE oid IN ('auth.uid()'::regprocedure,'storage.foldername(text)'::regprocedure)))::text);"
  acl_before=$(printf '%s\n' "$acl_sql" | psql_source) || return 1
  [[ "$acl_before" =~ ^[a-f0-9]{32}$ ]] || return 1
  schema_op 'GRANT USAGE ON SCHEMA auth TO supabase_storage_admin;' || { echo "STOP exact usage grant SQLSTATE=$(sqlstate "$WORK/policy-grant.log")"; return 1; }
  added=1
  rc=0
  if check_query postgres temporarily_admitted_storage_owner "SELECT has_schema_privilege('supabase_storage_admin','auth','USAGE');"; then
    apply_exact_storage_policy || rc=$?
  else rc=1; fi
  # Revoke freshly added privilege even when the transactional DDL fails.
  schema_op 'REVOKE USAGE ON SCHEMA auth FROM supabase_storage_admin;' || { echo "STOP exact usage revocation SQLSTATE=$(sqlstate "$WORK/policy-grant.log")"; return 1; }
  check_query postgres restored_storage_owner_auth_usage "SELECT NOT has_schema_privilege('supabase_storage_admin','auth','USAGE');" || return 1
  acl_after=$(printf '%s\n' "$acl_sql" | psql_source) || return 1
  [[ "$acl_before" == "$acl_after" ]] || { echo 'STOP ACL or role/owner/RLS baseline differs after narrow grant'; return 1; }
  echo 'PASS restored effective ACL/owner/membership/RLS fingerprint after narrow grant'
  [[ "$rc" == 0 ]] || { echo "STOP exact Storage source policy still denied SQLSTATE=$(sqlstate "$probe")"; return 1; }
  echo "PASS exact Storage source policy transaction with narrowly scoped temporary Auth schema USAGE restored grantor=$grantor"
 fi
 check_query postgres source_storage_policies "SELECT count(*)=4 AND (SELECT relrowsecurity FROM pg_class WHERE oid='storage.objects'::regclass) FROM pg_policy WHERE polrelid='storage.objects'::regclass AND polname IN ('select_own_transcription_temp_objects','insert_own_transcription_temp_objects','update_own_transcription_temp_objects','delete_own_transcription_temp_objects');"
}
