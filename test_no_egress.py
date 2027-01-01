import pathlib,subprocess,tempfile,re
root=pathlib.Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as tmp:
 dest=pathlib.Path(tmp)/'init.sql'
 subprocess.run(['python3',str(root/'build-minimal-init.REVIEW-ONLY.py'),str(root),str(dest)],check=True)
 assert dest.read_bytes()==(root/'vendor/schema.sql').read_bytes()+b'\n'+(root/'vendor/_supabase.sql').read_bytes()+b'\n'
def run(value):
 return subprocess.run(['sh','-c','. ./preload-filter.sh; fixture_preload_filter'],cwd=root,input=value+'\n',text=True,capture_output=True)
for before,after in [
 ('pg_stat_statements, pg_net, $libdir/pg_cron, pgaudit','pg_stat_statements,pgaudit'),
 ('pg_net,pg_cron',''),
 ('pg_stat_statements,supautils,pgsodium','pg_stat_statements,supautils,pgsodium'),
 ('',''),
 ]:
 r=run(before);assert r.returncode==0 and r.stdout.strip()==after,(before,r.returncode,r.stdout)
for before in ['pg_stat_statements,dblink','pg_stat_statements,unknown library','pg_net,','http','x\ny']:
 assert run(before).returncode!=0,before
s=(root/'run.sh').read_text()
assert 'cat "$WORK/minimal-init.sql"' in s and 'cat vendor/schema.sql vendor/webhook.sql' not in s
anchors=['egress_guard pre_service_migrations','migrate "$STORAGE-migrate"','migrate "$AUTH-migrate"','egress_guard post_service_migrations','source owner-admission.sh','psql_source <platform-standins.sql']
assert [s.index(a) for a in anchors]==sorted(s.index(a) for a in anchors)
assert 'no native outbound extension/worker/queue after source replay' in s
g=(root/'egress-admission.READ-ONLY.sql').read_text()
assert all(x in g for x in ['pg_extension','net.http_request_queue','net._http_response','cron.job','supabase_functions','pg_stat_activity','shared_preload_libraries',"RAISE EXCEPTION 'fixture outbound capability present'"])
print('PASS static minimal initializer, preload filter, reject malformed or unexpected outbound preload, pre/post migration fail-closed ordering')
