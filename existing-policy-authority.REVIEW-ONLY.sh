# REVIEW ONLY: use only already-admitted existing application owner authority.
# Never grant memberships, change role, change ownership, or change RLS.
existing_policy_authority(){
 local fingerprint_sql before after probe="$WORK/existing-authority.log"
 printf '%s\n' "SELECT 'auth_schema_owner_auth_admin='||(nspowner='supabase_auth_admin'::regrole) FROM pg_namespace WHERE nspname='auth'; SELECT 'auth_schema_owner_postgres='||(nspowner='postgres'::regrole) FROM pg_namespace WHERE nspname='auth'; SELECT 'auth_schema_owner_platform_admin='||COALESCE(nspowner=to_regrole('supabase_admin'),false) FROM pg_namespace WHERE nspname='auth'; SELECT 'postgres_effective_storage_owner='||pg_has_role('postgres',relowner,'USAGE') FROM pg_class WHERE oid='storage.objects'::regclass;" | psql_source || return 1
 local authority
 authority=$(printf '%s\n' "SELECT current_user=session_user AND current_user='postgres' AND NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) AND (SELECT relrowsecurity AND relowner='supabase_storage_admin'::regrole AND pg_has_role(current_user,relowner,'USAGE') FROM pg_class WHERE oid='storage.objects'::regclass) AND has_schema_privilege(current_user,'auth','USAGE') AND has_function_privilege(current_user,'auth.uid()','EXECUTE') AND has_schema_privilege(current_user,'storage','USAGE') AND has_function_privilege(current_user,'storage.foldername(text)','EXECUTE');" | psql_source) || return 1
 case "$authority" in t) echo 'PASS existing_storage_policy_owner_authority role=postgres';; f) echo 'DIAG no existing application Storage policy owner authority'; return 2;; *) echo 'STOP invalid existing owner readback'; return 1;; esac
 fingerprint_sql="SELECT md5(jsonb_build_array((SELECT jsonb_agg(jsonb_build_array(nspname,nspowner,nspacl) ORDER BY nspname) FROM pg_namespace WHERE nspname IN ('auth','storage')),(SELECT jsonb_build_array(relowner,relacl,relrowsecurity,relforcerowsecurity) FROM pg_class WHERE oid='storage.objects'::regclass),(SELECT jsonb_agg(jsonb_build_array(roleid,member,grantor,admin_option,inherit_option,set_option) ORDER BY roleid,member,grantor) FROM pg_auth_members),(SELECT jsonb_agg(jsonb_build_array(oid,proowner,proacl) ORDER BY oid) FROM pg_proc WHERE oid IN ('auth.uid()'::regprocedure,'storage.foldername(text)'::regprocedure)))::text);"
 before=$(printf '%s\n' "$fingerprint_sql" | psql_source) || return 1
 [[ "$before" =~ ^[a-f0-9]{32}$ ]] || return 1
 if ! { printf 'BEGIN; SET LOCAL search_path TO public,extensions; SET LOCAL client_min_messages=warning;\n'; cat "$WORK/split/storage-policies.sql"; printf '\nCOMMIT;\n'; } | psql_source >"$probe" 2>&1; then
  echo "STOP exact source DDL under existing application owner authority SQLSTATE=$(sqlstate "$probe")"; return 1
 fi
 after=$(printf '%s\n' "$fingerprint_sql" | psql_source) || return 1
 [[ "$before" == "$after" ]] || { echo 'STOP unexpected permission/catalog difference'; return 1; }
 echo 'PASS exact Storage policy DDL under preexisting owner authority; ACLs, owners, membership and RLS unchanged'
 check_query postgres source_storage_policies "SELECT count(*)=4 AND (SELECT relrowsecurity FROM pg_class WHERE oid='storage.objects'::regclass) FROM pg_policy WHERE polrelid='storage.objects'::regclass AND polname IN ('select_own_transcription_temp_objects','insert_own_transcription_temp_objects','update_own_transcription_temp_objects','delete_own_transcription_temp_objects');"
}
