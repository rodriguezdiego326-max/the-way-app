#!/usr/bin/env bash
# Disposable native SQL qualification only. Never links to or resets a hosted DB.
set -euo pipefail
umask 077
repo="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
package="${1:?absolute assembled package required}"
work="${2:?absolute new private working directory required}"
network="solapath-legacy-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
db='postgresql://postgres:postgres@127.0.0.1:55322/postgres'
network_created=0
stack_owned=0
PACKAGE_ROOT="$package" WORK_ROOT="$work" REPO_ROOT="$repo" python3 - <<'PY'
import hashlib,json,os,pathlib
repo=pathlib.Path(os.environ['REPO_ROOT']).resolve()
package=pathlib.Path(os.environ['PACKAGE_ROOT']); work=pathlib.Path(os.environ['WORK_ROOT'])
assert package.is_absolute() and work.is_absolute()
assert not package.resolve().is_relative_to(repo) and not work.resolve().is_relative_to(repo)
assert not work.exists() and package.resolve()!=work.resolve()
m=json.loads((package/'manifest.json').read_text())
assert m['purpose']=='legacy_build220_security_fixture'
assert hashlib.sha256((package/'foundation-source-lock.json').read_bytes()).hexdigest()==m['base']['sourceLockSha256']
assert json.loads((package/'foundation-manifest.json').read_text())['assembled']['sha256']==m['base']['prerequisiteSha256']
for name,item in [('prerequisite.sql',m['assembled']),('source-lock.json',m['sourceLock']),('patch.sql',m['originals']['patch']),('checks.sql',m['originals']['checks']),('runtime-checks.sql',m['originals']['runtime'])]:
    data=(package/name).read_bytes()
    assert hashlib.sha256(data).hexdigest()==item['sha256']
    if 'bytes' in item: assert len(data)==item['bytes']
PY
mkdir "$work"
mkdir -p "$package/validation"
cleanup() {
  local result=0 containers remaining
  if [ -f "$work/relay-start/state.json" ]; then
    node "$repo/scripts/subscription-staging-db-relay.mjs" stop "$work/relay-start" "$package/validation/relay-stopped.json" || result=1
  fi
  if [ "$stack_owned" = 1 ]; then
    (cd "$work" && supabase --network-id "$network" stop --no-backup > "$work/stop.log" 2>&1) || result=1
    containers="$(docker ps --all --quiet --filter label=com.supabase.cli.project=solapath-subscription-db)" || result=1
    test -z "$containers" || result=1
  fi
  if [ "$network_created" = 1 ]; then
    if docker network inspect "$network" > /dev/null 2>&1; then docker network rm "$network" > /dev/null || result=1; fi
    remaining="$(docker network ls --quiet --filter "name=^${network}$")" || result=1
    test -z "$remaining" || result=1
  fi
  return "$result"
}
on_exit() {
  local original=$? cleanup_result=0
  trap - EXIT
  cleanup || cleanup_result=1
  if [ "$original" = 0 ] && [ "$cleanup_result" != 0 ]; then original=1; fi
  exit "$original"
}
trap on_exit EXIT
# Fixed native versions and no credential-bearing startup/status output in artifacts.
test "$(supabase --version)" = 2.84.2
supabase --help > "$work/supabase-help.txt"
grep -Fq -- '--network-id' "$work/supabase-help.txt"
PACKAGE_ROOT="$package" python3 - <<'PY'
import json,os,pathlib,subprocess
run=lambda args:subprocess.check_output(args,text=True).strip()
(pathlib.Path(os.environ['PACKAGE_ROOT'])/'validation/tools.json').write_text(json.dumps({'node':run(['node','--version']),'supabase':run(['supabase','--version']),'docker_server_before_start':run(['docker','version','--format','{{.Server.Version}}']),'psql':run(['psql','--version'])},indent=2)+'\n')
PY
containers="$(docker ps --all --quiet --filter label=com.supabase.cli.project=solapath-subscription-db)"
test -z "$containers" # Never adopt or clean up a pre-existing stack.
cd "$work"
supabase init > "$work/init.log" 2>&1
python3 - <<'PY'
import pathlib,re,tomllib
p=pathlib.Path('supabase/config.toml'); s=p.read_text()
s,n=re.subn(r'(?m)^project_id\s*=.*$','project_id = "solapath-subscription-db"',s,count=1); assert n==1
s,n=re.subn(r'(?m)^major_version\s*=\s*\d+\s*$','major_version = 17',s,count=1); assert n==1
s=re.sub(r'(?m)^(\s*(?:port|shadow_port|inspector_port|smtp_port|pop3_port)\s*=\s*)(543[23]\d)(\s*(?:#.*)?)$',lambda m:m[1]+str(int(m[2])+1000)+m[3],s)
for section in ['api','db.seed','db.pooler','realtime','studio','storage','edge_runtime','analytics']:
    pattern=r'(?ms)^\['+re.escape(section)+r'\]\s*\n.*?(?=^\[|\Z)'
    def disabled(match):
        body,count=re.subn(r'(?m)^enabled\s*=.*$','enabled = false',match[0],count=1)
        assert count==1,section
        return body
    s,count=re.subn(pattern,disabled,s,count=1); assert count==1,section
config=tomllib.loads(s)
assert config['db']['port']==55322 and config['db']['major_version']==17
assert config['api']['enabled'] is False and config['auth']['enabled'] is True and config['db']['seed']['enabled'] is False
p.write_text(s)
migrations=pathlib.Path('supabase/migrations')
assert not migrations.exists() or not list(migrations.glob('*.sql'))
migrations.mkdir(exist_ok=True)
assert not pathlib.Path('supabase/roles.sql').exists()
PY
docker network create --driver bridge --internal \
  --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 \
  --label solapath.qualification=subscription-staging-bootstrap "$network" > "$work/network.id"
network_created=1
node "$repo/scripts/test-subscription-staging-bootstrap.mjs" network "$network" solapath-subscription-db before-start "$package/validation/network-before-start.json"
node "$repo/scripts/subscription-staging-db-relay.mjs" start "$network" "$work/relay-start" > "$work/relay-start.log" 2>&1 &
node "$repo/scripts/subscription-staging-db-relay.mjs" wait-armed "$work/relay-start"
stack_owned=1
if ! supabase --network-id "$network" start \
  --exclude kong,postgrest,realtime,storage-api,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor \
  > "$work/start.log" 2>&1; then
  node "$repo/scripts/test-subscription-staging-bootstrap.mjs" startup-failure "$work/start.log" || true
  node "$repo/scripts/test-subscription-staging-bootstrap.mjs" startup-failure "$work/relay-start.log" || true
  exit 1
fi
node "$repo/scripts/subscription-staging-db-relay.mjs" evidence "$work/relay-start" "$package/validation/relay-ready.json"
node "$repo/scripts/test-subscription-staging-bootstrap.mjs" network "$network" solapath-subscription-db before-sql "$package/validation/network-before-sql.json"
# Only the reviewed prerequisite body is installed, atomically; no history reset.
if ! psql "$db" -Xq -v ON_ERROR_STOP=1 --single-transaction -f "$package/prerequisite.sql" > "$work/prerequisite.log" 2>&1; then
  echo '::error::Legacy prerequisite application failed; no qualification artifact will be uploaded.'
  node "$repo/scripts/test-subscription-staging-bootstrap.mjs" startup-failure "$work/prerequisite.log" || true
  exit 1
fi
test "$(psql "$db" -XqAt -v ON_ERROR_STOP=1 -c "select proconfig @> ARRAY['search_path=public'] from pg_proc where oid='public.delete_my_sermon(uuid)'::regprocedure")" = t
# Sensitivity control: the UNCHANGED original checks must reject the pre-patch state.
if psql "$db" -Xq -v ON_ERROR_STOP=1 -f "$package/checks.sql" > "$work/expected-baseline-failure.log" 2>&1; then
  echo '::error::Original security assertions unexpectedly accepted the unpatched fixture.'
  exit 1
fi
grep -Fq 'Expected five RLS-enabled private tables' "$work/expected-baseline-failure.log"
psql "$db" -Xq -v ON_ERROR_STOP=1 --single-transaction -f "$package/patch.sql"
psql "$db" -Xq -v ON_ERROR_STOP=1 -f "$package/checks.sql"
psql "$db" -Xq -v ON_ERROR_STOP=1 -f "$package/runtime-checks.sql"
psql "$db" -Xq -v ON_ERROR_STOP=1 <<'SQL'
DO $verify$
DECLARE item record; populated boolean;
BEGIN
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private') AND c.relkind='r' AND c.relrowsecurity)<>17 THEN
    RAISE EXCEPTION 'legacy_final_RLS_inventory_mismatch';
  END IF;
  FOR item IN SELECT schemaname,tablename FROM pg_tables WHERE schemaname IN ('public','private') LOOP
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I)',item.schemaname,item.tablename) INTO populated;
    IF populated THEN RAISE EXCEPTION 'legacy_final_fixture_rows_remain'; END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM auth.sessions) OR to_regnamespace('billing_candidate') IS NOT NULL THEN
    RAISE EXCEPTION 'legacy_final_auth_or_scope_mismatch';
  END IF;
END;
$verify$;
SQL
node "$repo/scripts/test-subscription-staging-bootstrap.mjs" network "$network" solapath-subscription-db after-tests "$package/validation/network-after-tests.json"
cleanup
trap - EXIT
# Successful evidence is written only after actual checks AND owned-resource cleanup.
PACKAGE_ROOT="$package" REPO_ROOT="$repo" python3 - <<'PY'
import datetime,hashlib,json,os,pathlib,subprocess
root=pathlib.Path(os.environ['PACKAGE_ROOT']); manifest=json.loads((root/'manifest.json').read_text())
for phase in ['before-start','before-sql','after-tests']:
    evidence=json.loads((root/'validation'/('network-'+phase+'.json')).read_text())
    assert evidence['status']=='passed' and evidence['internal'] is True and evidence['external_probe_sent'] is False
ready=json.loads((root/'validation/relay-ready.json').read_text()); stopped=json.loads((root/'validation/relay-stopped.json').read_text())
assert ready['status']=='passed' and ready['forwarded_connections']>0 and ready['listen_host']=='127.0.0.1' and ready['listen_port']==55322 and ready['target_port']==5432
assert stopped['status']=='passed' and stopped['owned_process_stopped'] is True and stopped['listener_gone'] is True
for path,item in [('prerequisite.sql',manifest['assembled']),('patch.sql',manifest['originals']['patch']),('checks.sql',manifest['originals']['checks']),('runtime-checks.sql',manifest['originals']['runtime'])]:
    assert hashlib.sha256((root/path).read_bytes()).hexdigest()==item['sha256']
files=[]
for path in sorted(root.rglob('*')):
    assert not path.is_symlink()
    if path.is_file():
        assert path.suffix in ('.sql','.json'), 'raw log/config forbidden in artifact'
        data=path.read_bytes();files.append({'path':str(path.relative_to(root)),'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
flags=['SOLAPATH_BILLING_RELEASE_APPROVED','SOLAPATH_PRODUCTION_BILLING_ENABLED','SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED','SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED']
assert all(os.environ.get(name)=='false' for name in flags)
evidence={'schemaVersion':1,'status':'passed_contained_native_legacy_security','source_commit':subprocess.check_output(['git','-C',os.environ['REPO_ROOT'],'rev-parse','HEAD'],text=True).strip(),'github_run_id':os.environ['GITHUB_RUN_ID'],'checked_at_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'original_checks_rejected_unpatched_fixture':True,'original_patch_and_checks_byte_preserved':True,'original_checks_after_patch':'passed','real_sermon_rpc_and_owner_guard':'passed_sql_fixture_only','final_application_tables':17,'all_application_RLS':True,'final_auth_users_sessions_and_application_fixture_counts':0,'owned_stack_network_relay_cleanup':'passed','release_controls':{name:False for name in flags},'boundaries':{'hosted_execution':False,'real_auth_session_or_mfa':False,'full_migration_replay':False,'candidate14_included':False,'church_crud_parity':False,'direct_table_delete_qualified':False,'apple_requests':False},'artifacts':files}
(root/'qualification-evidence.json').write_text(json.dumps(evidence,indent=2)+'\n')
print('Contained native Build220 qualification PASS; original assertions preserved, real RPC checked, all fixtures rolled back, cleanup verified.')
PY
