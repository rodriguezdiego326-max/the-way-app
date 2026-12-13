"""One disposable loopback-only database. No hosted connections."""
import os,pathlib,subprocess
assert os.environ.get('PGHOST')=='127.0.0.1' and os.environ.get('PGDATABASE')=='retention_test'
p=pathlib.Path(__file__).parent
r=subprocess.run(['createdb','--maintenance-db=retention_test','retention_migration_test'],capture_output=True,text=True,timeout=15)
assert r.returncode==0,r.stderr
env={**os.environ,'PGDATABASE':'retention_migration_test','PGOPTIONS':'-c statement_timeout=30000 -c lock_timeout=5000 -c idle_in_transaction_session_timeout=30000'}
def sql(q):
 r=subprocess.run(['psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-c',q],env=env,capture_output=True,text=True,timeout=40)
 if r.returncode:raise RuntimeError(r.stderr)
 return r.stdout.strip()
sql((p/'fixture.sql').read_text())
adapter=(p/'dependency-adapter.sql').read_text();sql(adapter[:adapter.index('create table private.communication_drafts')])
sql('ALTER TABLE auth.users ALTER COLUMN email TYPE varchar(255)')
install=(p/'staging-install.candidate.sql').read_text();rollback=(p/'staging-rollback.candidate.sql').read_text()
sql(install)
assert sql('SELECT count(*) FROM unsubscribe_retention_candidate.controls WHERE NOT enabled AND NOT restore_ready')=='1'
try:sql('SELECT retention_operator_api.run_batch()')
except RuntimeError as e:assert 'retention_activation_blocked' in str(e)
else:raise AssertionError('installed cleanup active')
sql(rollback)
assert sql("SELECT to_regnamespace('unsubscribe_retention_candidate') IS NULL")=='t'
assert sql("SELECT count(*) FROM pg_roles WHERE rolname IN ('retention_operator','retention_executor')")=='0'
sql(install);sql(rollback)
r=subprocess.run(['dropdb','--maintenance-db=retention_test','retention_migration_test'],capture_output=True,text=True,timeout=15)
assert r.returncode==0,r.stderr
r=subprocess.run(['psql','-X','-v','ON_ERROR_STOP=1','-c','DROP ROLE anon,authenticated,service_role'],capture_output=True,text=True,timeout=15)
assert r.returncode==0,r.stderr
print('isolated_postgres_install_rollback_passed')
