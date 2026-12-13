"""Disposable CI PostgreSQL only. No network destinations except loopback."""
import os, pathlib, subprocess, time, json
root=pathlib.Path(__file__).parent
assert os.environ.get('PGHOST')=='127.0.0.1' and os.environ.get('PGDATABASE')=='retention_test'
os.environ['PGOPTIONS']='-c statement_timeout=30000 -c lock_timeout=5000 -c idle_in_transaction_session_timeout=30000'
def sql(q):
 r=subprocess.run(['psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-c',q],capture_output=True,text=True,timeout=40)
 if r.returncode: raise RuntimeError(r.stderr)
 return r.stdout.strip()
def file(name): sql((root/name).read_text()+';')
subprocess.run(['python3',str(root/'migration-smoke.py')],check=True,timeout=120)
subprocess.run(['python3',str(root/'migration-smoke.py')],check=True,timeout=120,env={**os.environ,'MIGRATION_LIMITED_PRINCIPAL':'true'})
for n in ['fixture.sql','communication_branded_owner_unsubscribe.sql','communication_email_test_unsubscribe.sql','candidate.sql','operator.sql']: file(n)
actor='00000000-0000-4000-8000-000000000001'; gen='00000000-0000-4000-8000-000000000900'
sql(f"INSERT INTO auth.users VALUES('{actor}');UPDATE unsubscribe_retention_candidate.controls SET enabled=true,restore_ready=true")
def seed():
 sql(f"DELETE FROM private.communication_email_unsubscribe_tests;DELETE FROM unsubscribe_retention_candidate.holds;DELETE FROM private.communication_branded_owner_attempts;INSERT INTO private.communication_email_unsubscribe_tests VALUES('{actor}',repeat('a',64),'{gen}',now()-interval '100 days',now()-interval '91 days',null)")
 return sql('SELECT unsubscribe_retention_candidate.plan()')
def apply(plan):return sql("SELECT unsubscribe_retention_candidate.apply_plan($plan$"+plan+"$plan$::jsonb)")
def race(change):
 plan=seed()
 env={**os.environ,'PGAPPNAME':'retention-writer'}
 p=subprocess.Popen(['psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-c',"BEGIN;"+change+";SELECT pg_sleep(2);COMMIT;"],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
 try:
  end=time.monotonic()+10
  while sql("SELECT count(*) FROM pg_stat_activity WHERE application_name='retention-writer' AND wait_event='PgSleep'")!='1':
   if p.poll() is not None or time.monotonic()>end:raise RuntimeError('writer did not reach synchronization point')
   time.sleep(.05)
  assert apply(plan)=='0'
  out,err=p.communicate(timeout=10);assert p.returncode==0,err
  assert sql('SELECT count(*) FROM private.communication_email_unsubscribe_tests')=='1'
 finally:
  if p.poll() is None:p.kill();p.communicate()
race(f"UPDATE private.communication_email_unsubscribe_tests SET expires_at=now()+interval '1 day' WHERE profile_id='{actor}'")
race(f"INSERT INTO unsubscribe_retention_candidate.holds VALUES('{actor}','reviewer',now()+interval '1 day',null)")
race(f"INSERT INTO private.communication_branded_owner_attempts(id,owner_id,token_hash,generation) VALUES('{actor}','{actor}',repeat('a',64),'{gen}')")
# A failed enclosing transaction restores the earlier deletes.
plan=seed()
try:sql("BEGIN;SELECT unsubscribe_retention_candidate.apply_plan($plan$"+plan+"$plan$::jsonb);SELECT 1/0;COMMIT;")
except RuntimeError:pass
else:raise AssertionError('injected rollback did not fail')
assert sql('SELECT count(*) FROM private.communication_email_unsubscribe_tests')=='1'
# Logical restore rehearsal: recovered rows remain unserved until current policy is reapplied.
plan=seed();snapshot=sql('SELECT row_to_json(t) FROM private.communication_email_unsubscribe_tests t')
assert apply(plan)=='1'
sql("INSERT INTO private.communication_email_unsubscribe_tests SELECT * FROM json_populate_record(NULL::private.communication_email_unsubscribe_tests,$row$"+snapshot+"$row$::json)")
assert apply(sql('SELECT unsubscribe_retention_candidate.plan()'))=='1'

# Row-lock timeout after the first deletion must roll back the complete batch.
plan=seed()
second='00000000-0000-4000-8000-000000000002'
sql(f"INSERT INTO auth.users VALUES('{second}');INSERT INTO private.communication_email_unsubscribe_tests VALUES('{second}',repeat('b',64),'{gen}',now()-interval '100 days',now()-interval '91 days',null)")
plan=sql('SELECT unsubscribe_retention_candidate.plan()')
p=subprocess.Popen(['psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-c',f"BEGIN;SELECT 1 FROM private.communication_email_unsubscribe_tests WHERE profile_id='{second}' FOR UPDATE;SELECT pg_sleep(2);COMMIT;"],env={**os.environ,'PGAPPNAME':'retention-timeout-writer'},stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
try:
 end=time.monotonic()+10
 while sql("SELECT count(*) FROM pg_stat_activity WHERE application_name='retention-timeout-writer' AND wait_event='PgSleep'")!='1':
  if p.poll() is not None or time.monotonic()>end:raise RuntimeError('timeout writer synchronization failed')
  time.sleep(.05)
 old=os.environ['PGOPTIONS'];os.environ['PGOPTIONS']=old.replace('lock_timeout=5000','lock_timeout=100')
 try:
  try:apply(plan)
  except RuntimeError as e:assert 'lock timeout' in str(e)
  else:raise AssertionError('lock timeout did not occur')
 finally:os.environ['PGOPTIONS']=old
 out,err=p.communicate(timeout=10);assert p.returncode==0,err
 assert sql('SELECT count(*) FROM private.communication_email_unsubscribe_tests')=='2'
finally:
 if p.poll() is None:p.kill();p.communicate()
# Statement timeout inside a deletion trigger must roll back every row.
sql("CREATE FUNCTION private.slow_delete() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN PERFORM pg_sleep(1);RETURN OLD;END$$;CREATE TRIGGER slow_delete BEFORE DELETE ON private.communication_email_unsubscribe_tests FOR EACH ROW EXECUTE FUNCTION private.slow_delete()")
old=os.environ['PGOPTIONS'];os.environ['PGOPTIONS']=old.replace('statement_timeout=30000','statement_timeout=100')
try:
 try:apply(plan)
 except RuntimeError as e:assert 'statement timeout' in str(e)
 else:raise AssertionError('statement timeout did not occur')
finally:os.environ['PGOPTIONS']=old
assert sql('SELECT count(*) FROM private.communication_email_unsubscribe_tests')=='2'
# Count-only operator and recovery gating with a hold newer than the snapshot.
sql('DROP TRIGGER slow_delete ON private.communication_email_unsubscribe_tests')
plan=seed()
assert sql('SELECT unsubscribe_retention_candidate.preview_batch()')=='1'
assert sql('SELECT unsubscribe_retention_candidate.run_batch()')=='1'
sql("UPDATE unsubscribe_retention_candidate.controls SET restore_ready=false")
sql("INSERT INTO private.communication_email_unsubscribe_tests SELECT * FROM jsonb_populate_recordset(NULL::private.communication_email_unsubscribe_tests,$plan$"+plan+"$plan$::jsonb)")
sql(f"INSERT INTO unsubscribe_retention_candidate.holds VALUES('{actor}','current-authority',now()-interval '1 day',null)")
try:sql('SELECT unsubscribe_retention_candidate.run_batch()')
except RuntimeError as e:assert 'retention_activation_blocked' in str(e)
else:raise AssertionError('recovery gate bypassed')
sql('UPDATE unsubscribe_retention_candidate.controls SET restore_ready=true')
assert sql('SELECT unsubscribe_retention_candidate.run_batch()')=='0'
assert sql('SELECT count(*) FROM private.communication_email_unsubscribe_tests')=='1'
# Synthetic release is explicit; a past review date alone never releases the hold.
sql('UPDATE unsubscribe_retention_candidate.holds SET released_at=now()')
assert sql('SELECT unsubscribe_retention_candidate.run_batch()')=='1'
# A separate session identity receives only the two count-only entry points.
plan=seed()
assert sql('SET SESSION AUTHORIZATION retention_operator;SELECT retention_operator_api.preview_batch()').endswith('1')
for q in ['SELECT unsubscribe_retention_candidate.plan()',
          'SELECT * FROM private.communication_email_unsubscribe_tests',
          'UPDATE unsubscribe_retention_candidate.controls SET enabled=true',
          'UPDATE unsubscribe_retention_candidate.holds SET released_at=now()',
          'DELETE FROM private.communication_preferences',
          'SET ROLE postgres']:
 try:sql('SET SESSION AUTHORIZATION retention_operator;'+q)
 except RuntimeError as e:assert 'permission denied' in str(e)
 else:raise AssertionError('operator access boundary bypassed')
assert sql('SET SESSION AUTHORIZATION retention_operator;SELECT retention_operator_api.run_batch()').endswith('1')
# A restored enabled snapshot must be quarantined before operator access.
plan=seed()
sql(f"INSERT INTO unsubscribe_retention_candidate.holds VALUES('{actor}','retained-authority',now()-interval '1 day',null)")
sql('INSERT INTO unsubscribe_retention_candidate.controls VALUES(true,true)')
file('recovery-quarantine.sql')
assert sql("SELECT count(*) FROM unsubscribe_retention_candidate.controls WHERE NOT enabled AND NOT restore_ready")=='1'
assert sql('SELECT count(*) FROM unsubscribe_retention_candidate.controls')=='1'
try:sql('SET SESSION AUTHORIZATION retention_operator;SELECT retention_operator_api.run_batch()')
except RuntimeError as e:assert 'retention_activation_blocked' in str(e)
else:raise AssertionError('restored activation survived quarantine')
assert sql('SELECT count(*) FROM private.communication_email_unsubscribe_tests')=='1'
assert sql('SELECT count(*) FROM unsubscribe_retention_candidate.holds WHERE released_at IS NULL')=='1'
# Non-login execution owner is not a table owner or RLS bypass identity.
assert sql("SELECT rolsuper OR rolcanlogin OR rolbypassrls OR rolcreaterole FROM pg_roles WHERE rolname='retention_executor'")=='f'
assert sql("SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner WHERE n.nspname='retention_operator_api' AND r.rolname='retention_executor'")=='2'
assert sql('SET SESSION AUTHORIZATION retention_executor;UPDATE unsubscribe_retention_candidate.controls SET enabled=true RETURNING enabled').endswith('UPDATE 0')
assert sql('SET SESSION AUTHORIZATION retention_executor;UPDATE unsubscribe_retention_candidate.holds SET released_at=now() RETURNING profile_id').endswith('UPDATE 0')
try:sql("SET SESSION AUTHORIZATION retention_executor;UPDATE private.communication_email_unsubscribe_tests SET token_hash=repeat('f',64)")
except RuntimeError as e:assert 'row-level security' in str(e)
else:raise AssertionError('executor replacement update bypassed RLS')
receipt={'status':'isolated_postgres_checks_passed','serverVersion':sql('SHOW server_version'),'cases':13,'simultaneousWriters':4,'hostedProjectTouched':False,'timeoutRollbackCases':2,'migrationInstallRollbackVerified':True,'physicalRestoreVerified':False,'productionActivation':False}
pathlib.Path('retention-concurrency-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(receipt))
