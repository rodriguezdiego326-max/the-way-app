import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const sql=n=>readFile(new URL(n,import.meta.url),'utf8');
async function fixture(run){const db=new PGlite();try{
 await db.exec(`${await sql('fixture.sql')}
 ${await sql('communication_branded_owner_unsubscribe.sql')};
 ${await sql('communication_email_test_unsubscribe.sql')};
 ${await sql('candidate.sql')}
 ${await sql('operator.sql')}`);
 const seed=async(n,age=91)=>{await db.query('INSERT INTO auth.users VALUES($1)',[id(n)]);await db.query(`INSERT INTO private.communication_email_unsubscribe_tests VALUES($1,$2,$3,now()-($4+1)*interval '24 hours',now()-$4*interval '24 hours',null)`,[id(n),n.toString(16).padStart(64,'0'),id(900),age]);};
 const plan=async()=> (await db.query('SELECT unsubscribe_retention_candidate.plan() p')).rows[0].p;
 const apply=async p=>(await db.query('SELECT unsubscribe_retention_candidate.apply_plan($1::jsonb) n',[JSON.stringify(p)])).rows[0].n;
 const enable=()=>db.exec('UPDATE unsubscribe_retention_candidate.controls SET enabled=true,restore_ready=true');
 await run({db,seed,plan,apply,enable});
 }finally{await db.close();}}
test('90 UTC-day boundary uses later expiry/use and rejects invalid or infinite dates',()=>fixture(async({db})=>{
 const at='2026-12-13T12:00:00Z';
 for(const [expiry,used,expected] of [['2026-09-14T12:00:00Z',null,true],['2026-09-14T12:00:00.000001Z',null,false],['2026-09-01T12:00:00Z','2026-09-15T12:00:00Z',false],['2026-12-14T12:00:00Z',null,false],['infinity',null,false],['2026-09-01T12:00:00Z','-infinity',false]]){
  const r=await db.query('SELECT unsubscribe_retention_candidate.due($1,$2,$3,$4) due',['2026-08-01T12:00:00Z',expiry,used,at]);assert.equal(r.rows[0].due,expected);
 }
}));
test('dry run has no side effects and execution defaults disabled, including missing restore proof',()=>fixture(async({db,seed,plan,apply})=>{
 await seed(1);const p=await plan();assert.equal(p.length,1);await assert.rejects(apply(p),/retention_activation_blocked/);
 await db.exec('UPDATE unsubscribe_retention_candidate.controls SET enabled=true');await assert.rejects(apply(p),/retention_activation_blocked/);assert.equal((await plan()).length,1);
}));
test('only aged test rows are removed; preferences and enrollment remain byte-identical',()=>fixture(async({db,seed,plan,apply,enable})=>{
 await seed(1);await seed(2,20);await db.query("INSERT INTO private.communication_preferences VALUES($1,'email',false,now());",[id(1)]);
 await db.query("INSERT INTO private.communication_email_enrollments(profile_id,address_hash) VALUES($1,repeat('a',64))",[id(1)]);
 const before=(await db.query('SELECT to_jsonb(p) v FROM private.communication_preferences p UNION ALL SELECT to_jsonb(e) FROM private.communication_email_enrollments e')).rows;
 await enable();assert.equal(await apply(await plan()),1);assert.equal(await apply(await plan()),0);
 assert.deepEqual((await db.query('SELECT to_jsonb(p) v FROM private.communication_preferences p UNION ALL SELECT to_jsonb(e) FROM private.communication_email_enrollments e')).rows,before);
 assert.equal((await db.query('SELECT profile_id FROM private.communication_email_unsubscribe_tests')).rows[0].profile_id,id(2));
}));
test('holds remain effective after review date; holds added after planning are rechecked',()=>fixture(async({db,seed,plan,apply,enable})=>{
 await seed(1);const p=await plan();await db.query("INSERT INTO unsubscribe_retention_candidate.holds VALUES($1,'reviewer',now()-interval '1 day',null)",[id(1)]);
 await enable();assert.equal((await plan()).length,0);assert.equal(await apply(p),0);await db.exec('UPDATE unsubscribe_retention_candidate.holds SET released_at=now()');assert.equal(await apply(p),1);
}));
test('renewed, replaced, edited, or deleted rows cannot be removed by stale plan',()=>fixture(async({db,seed,plan,apply,enable})=>{
 for(let n=1;n<=4;n++)await seed(n);const p=await plan();await enable();
 await db.query("UPDATE private.communication_email_unsubscribe_tests SET expires_at=now()+interval '1 day' WHERE profile_id=$1",[id(1)]);
 await db.query("UPDATE private.communication_email_unsubscribe_tests SET generation=$2 WHERE profile_id=$1",[id(2),id(901)]);
 await db.query("UPDATE private.communication_email_unsubscribe_tests SET token_hash=repeat('f',64) WHERE profile_id=$1",[id(3)]);
 await db.query('DELETE FROM private.communication_email_unsubscribe_tests WHERE profile_id=$1',[id(4)]);assert.equal(await apply(p),0);
}));
test('cross-route token overlap is excluded and rechecked after planning',()=>fixture(async({db,seed,plan,apply,enable})=>{
 await seed(1);const p=await plan();await db.query('INSERT INTO private.communication_branded_owner_attempts(id,owner_id,token_hash,generation) VALUES($1,$1,$2,$3)',[id(1),p[0].token_hash,id(900)]);
 await enable();assert.equal((await plan()).length,0);assert.equal(await apply(p),0);
}));
test('bounded batches process 205 rows without skipping; invalid plans and roles denied',()=>fixture(async({db,seed,plan,apply,enable})=>{
 for(let n=1;n<=205;n++)await seed(n);await enable();assert.equal(await apply(await plan()),100);assert.equal(await apply(await plan()),100);assert.equal(await apply(await plan()),5);
 for(const p of [null,{},[{},{}],Array.from({length:101},(_,i)=>({profile_id:id(i+1)}))])await assert.rejects(apply(p));
 for(const role of ['anon','authenticated','service_role'])await assert.rejects(db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE '+role);await tx.exec('SELECT unsubscribe_retention_candidate.plan()');}),/permission denied/);
}));
test('failure partway through batch rolls back all removals',()=>fixture(async({db,seed,plan,apply,enable})=>{
 await seed(1);await seed(2);const p=await plan();await enable();await db.exec(`CREATE FUNCTION private.fail_delete() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF OLD.profile_id='${id(2)}' THEN RAISE EXCEPTION 'injected_failure'; END IF; RETURN OLD; END$$; CREATE TRIGGER fail_delete BEFORE DELETE ON private.communication_email_unsubscribe_tests FOR EACH ROW EXECUTE FUNCTION private.fail_delete();`);
 await assert.rejects(apply(p),/injected_failure/);assert.equal((await plan()).length,2);
}));
test('actual hosted handlers preserve opt-out after expired test disposal and missing-token fallback',()=>fixture(async({db,seed,plan,apply,enable})=>{
 await seed(1);await seed(2);const p=await plan();await db.query("INSERT INTO private.communication_preferences VALUES($1,'email',false,now()),($2,'email',true,now())",[id(1),id(2)]);
 await db.query("INSERT INTO private.communication_email_enrollments(profile_id,generation,address_hash) VALUES($1,$3,repeat('a',64)),($2,$3,repeat('b',64))",[id(1),id(2),id(900)]);
 await enable();await apply(p);
 for(const token of [p[0].token_hash,'f'.repeat(64),'invalid',null])assert.equal((await db.query('SELECT public.communication_email_test_unsubscribe($1) ok',[token])).rows[0].ok,true);
 assert.deepEqual((await db.query('SELECT opted_in FROM private.communication_preferences ORDER BY profile_id')).rows,[{opted_in:false},{opted_in:true}]);
 // A valid separate branded token still revokes its own account after test cleanup.
 await db.query("INSERT INTO private.communication_branded_owner_attempts VALUES($1,$1,$2,$3,now()+interval '1 hour',null)",[id(2),'e'.repeat(64),id(900)]);
 await db.query('SELECT public.communication_email_test_unsubscribe($1)',['e'.repeat(64)]);
 assert.equal((await db.query('SELECT opted_in FROM private.communication_preferences WHERE profile_id=$1',[id(2)])).rows[0].opted_in,false);
}));

test('unbounded deadlines and stale-snapshot isolation are refused before mutation',()=>fixture(async({db,seed,plan,apply,enable})=>{
 await seed(1);await enable();const p=await plan();
 for(const name of ['statement_timeout','lock_timeout','idle_in_transaction_session_timeout']){
  for(const val of ['0','60s']){
   await db.exec("SET "+name+"='"+val+"'");
   await assert.rejects(plan(),/retention_deadline_required/);await assert.rejects(apply(p),/retention_deadline_required/);
   await db.exec("SET "+name+"='"+(name==='lock_timeout'?'5s':'30s')+"'");
  }
 }
 for(const isolation of ['REPEATABLE READ','SERIALIZABLE']){
  await assert.rejects(db.transaction(async tx=>{
   await tx.exec('SET TRANSACTION ISOLATION LEVEL '+isolation);
   await tx.query('SELECT unsubscribe_retention_candidate.apply_plan($1::jsonb)',[JSON.stringify(p)]);
  }),/retention_read_committed_required/);
 }
 assert.equal((await plan()).length,1);
}));

test('branded unsubscribe passes actual hosted audit and guard triggers without changing attempt status',()=>fixture(async({db,seed})=>{
 await seed(1);
 await db.query("INSERT INTO private.communication_preferences VALUES($1,'email',true,now())",[id(1)]);
 await db.query("INSERT INTO private.communication_email_enrollments(profile_id,generation,address_hash) VALUES($1,$2,repeat('a',64))",[id(1),id(900)]);
 await db.exec("CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT NULL::uuid$$; ALTER TABLE private.communication_branded_owner_attempts ADD COLUMN status text DEFAULT 'accepted',ADD COLUMN draft_id uuid,ADD COLUMN draft_revision integer DEFAULT 1,ADD COLUMN language text DEFAULT 'en'");
 await db.query("INSERT INTO private.communication_branded_owner_attempts(id,owner_id,token_hash,generation,token_expires_at,draft_id) VALUES($1,$1,$2,$3,now()+interval '1 hour',$4)",[id(1),'e'.repeat(64),id(900),id(800)]);
 await db.exec((await sql('communication_capture_audit.sql'))+';'+(await sql('communication_owner_test_guard_transition.sql'))+';'+
 'CREATE TRIGGER communication_audit_branded_tests AFTER INSERT OR UPDATE ON private.communication_branded_owner_attempts FOR EACH ROW EXECUTE FUNCTION private.communication_capture_audit();'+
 'CREATE TRIGGER communication_owner_test_guard_branded AFTER INSERT OR UPDATE ON private.communication_branded_owner_attempts FOR EACH ROW EXECUTE FUNCTION private.communication_owner_test_guard_transition();');
 assert.equal((await db.query('SELECT public.communication_email_test_unsubscribe($1) ok',['e'.repeat(64)])).rows[0].ok,true);
 const row=(await db.query('SELECT status,unsubscribed_at IS NOT NULL done FROM private.communication_branded_owner_attempts')).rows[0];
 assert.deepEqual(row,{status:'accepted',done:true});
 assert.equal((await db.query('SELECT opted_in FROM private.communication_preferences')).rows[0].opted_in,false);
}));


test('count-only operator stays private, bounded, disabled by default and exposes no row snapshots',()=>fixture(async({db,seed,enable})=>{
 for(let n=1;n<=3;n++)await seed(n);
 const call=async(name,n=2)=>(await db.query(`SELECT unsubscribe_retention_candidate.${name}($1) count`,[n])).rows;
 assert.deepEqual(await call('preview_batch'),[{count:2}]);
 await assert.rejects(call('run_batch'),/retention_activation_blocked/);
 for(const n of [0,101,null])await assert.rejects(call('preview_batch',n),/invalid_batch_size/);
 for(const role of ['anon','authenticated','service_role'])for(const name of ['preview_batch','run_batch']){
  await assert.rejects(db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE '+role);await tx.exec(`SELECT unsubscribe_retention_candidate.${name}()`);}),/permission denied/);
 }
 await enable();assert.deepEqual(await call('run_batch'),[{count:2}]);assert.deepEqual(await call('run_batch'),[{count:1}]);assert.deepEqual(await call('run_batch'),[{count:0}]);
}));
test('operator failure rolls back its entire batch and retries after the fault is removed',()=>fixture(async({db,seed,enable})=>{
 await seed(1);await seed(2);await enable();
 await db.exec(`CREATE FUNCTION private.operator_fault() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF OLD.profile_id='${id(2)}' THEN RAISE EXCEPTION 'operator_fault'; END IF; RETURN OLD; END$$; CREATE TRIGGER operator_fault BEFORE DELETE ON private.communication_email_unsubscribe_tests FOR EACH ROW EXECUTE FUNCTION private.operator_fault()`);
 await assert.rejects(db.exec('SELECT unsubscribe_retention_candidate.run_batch()'),/operator_fault/);
 assert.equal((await db.query('SELECT unsubscribe_retention_candidate.preview_batch() n')).rows[0].n,2);
 await db.exec('DROP TRIGGER operator_fault ON private.communication_email_unsubscribe_tests');
 assert.equal((await db.query('SELECT unsubscribe_retention_candidate.run_batch() n')).rows[0].n,2);
}));
test('logical recovery refuses execution until gate opens and preserves a newer unreleased hold',()=>fixture(async({db,seed,enable,plan})=>{
 await seed(1);await seed(2);const snapshot=await plan();await enable();
 await db.exec('SELECT unsubscribe_retention_candidate.run_batch();UPDATE unsubscribe_retention_candidate.controls SET restore_ready=false');
 await db.query("INSERT INTO unsubscribe_retention_candidate.holds VALUES($1,'current-authority',now()-interval '1 day',null)",[id(1)]);
 await db.query('INSERT INTO private.communication_email_unsubscribe_tests SELECT * FROM jsonb_populate_recordset(NULL::private.communication_email_unsubscribe_tests,$1::jsonb)',[JSON.stringify(snapshot)]);
 await assert.rejects(db.exec('SELECT unsubscribe_retention_candidate.run_batch()'),/retention_activation_blocked/);
 assert.equal((await db.query('SELECT count(*)::int n FROM private.communication_email_unsubscribe_tests')).rows[0].n,2);
 await db.exec('UPDATE unsubscribe_retention_candidate.controls SET restore_ready=true');
 assert.equal((await db.query('SELECT unsubscribe_retention_candidate.run_batch() n')).rows[0].n,1);
 assert.deepEqual((await db.query('SELECT profile_id FROM private.communication_email_unsubscribe_tests')).rows,[{profile_id:id(1)}]);
}));


test('execute-only operator cannot inspect plans, change gates, release holds or mutate consent',()=>fixture(async({db,seed,enable})=>{
 await seed(1);
 const asOperator=fn=>db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE retention_operator');return fn(tx);});
 assert.deepEqual((await asOperator(tx=>tx.query('SELECT retention_operator_api.preview_batch() n'))).rows,[{n:1}]);
 await assert.rejects(asOperator(tx=>tx.exec('SELECT retention_operator_api.run_batch()')),/retention_activation_blocked/);
 for(const q of [
  'SELECT unsubscribe_retention_candidate.plan()',
  'SELECT * FROM private.communication_email_unsubscribe_tests',
  'UPDATE unsubscribe_retention_candidate.controls SET enabled=true,restore_ready=true',
  'UPDATE unsubscribe_retention_candidate.holds SET released_at=now()',
  'DELETE FROM private.communication_preferences',
  'CREATE FUNCTION retention_operator_api.inject() RETURNS int LANGUAGE sql AS $$SELECT 1$$'
 ])await assert.rejects(asOperator(tx=>tx.exec(q)),/permission denied|must be|not permitted/);
 await enable();assert.deepEqual((await asOperator(tx=>tx.query('SELECT retention_operator_api.run_batch() n'))).rows,[{n:1}]);
 for(const role of ['anon','authenticated','service_role'])await assert.rejects(db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE '+role);await tx.exec('SELECT retention_operator_api.preview_batch()');}),/permission denied/);
}));
test('operator fixed search path ignores caller objects and cannot bypass bounded deadlines',()=>fixture(async({db,seed,enable})=>{
 await seed(1);await enable();
 await db.exec("CREATE SCHEMA attacker;CREATE FUNCTION attacker.preview_batch(integer) RETURNS integer LANGUAGE sql AS $$SELECT 999$$;SET search_path=attacker,public;SET statement_timeout=0");
 await assert.rejects(db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE retention_operator');await tx.exec('SELECT retention_operator_api.run_batch()');}),/retention_deadline_required/);
 await db.exec("SET statement_timeout='30s'");
 assert.equal((await db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE retention_operator');return tx.query('SELECT retention_operator_api.preview_batch() n');})).rows[0].n,1);
}));


test('recovery quarantine resets restored activation flags and keeps rows, holds and consent intact',()=>fixture(async({db,seed,enable})=>{
 await seed(1);await enable();
 await db.query("INSERT INTO unsubscribe_retention_candidate.holds VALUES($1,'current-authority',now()-interval '1 day',null)",[id(1)]);
 await db.query("INSERT INTO private.communication_preferences VALUES($1,'email',false,now())",[id(1)]);
 const state=async()=>(await db.query('SELECT to_jsonb(t) v FROM private.communication_email_unsubscribe_tests t UNION ALL SELECT to_jsonb(h) FROM unsubscribe_retention_candidate.holds h UNION ALL SELECT to_jsonb(p) FROM private.communication_preferences p')).rows;
 const before=await state();
 for(const malformed of ['', 'DELETE FROM unsubscribe_retention_candidate.controls','INSERT INTO unsubscribe_retention_candidate.controls VALUES(true,true)']){
  if(malformed)await db.exec(malformed);
  await db.exec(await sql('recovery-quarantine.sql'));
  assert.deepEqual((await db.query('SELECT * FROM unsubscribe_retention_candidate.controls')).rows,[{enabled:false,restore_ready:false}]);
  await assert.rejects(db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE retention_operator');await tx.exec('SELECT retention_operator_api.run_batch()');}),/retention_activation_blocked/);
  assert.deepEqual(await state(),before);
 }
}));


test('dedicated definer is nonprivileged and RLS prevents gate, hold and branded row mutation',()=>fixture(async({db,seed,enable})=>{
 await seed(1);await enable();
 await db.query("INSERT INTO unsubscribe_retention_candidate.holds VALUES($1,'authority',now(),null)",[id(1)]);
 await db.query("INSERT INTO private.communication_branded_owner_attempts(id,owner_id) VALUES($1,$1)",[id(1)]);
 assert.deepEqual((await db.query("SELECT rolcanlogin,rolsuper,rolbypassrls,rolcreaterole FROM pg_roles WHERE rolname='retention_executor'")).rows,[{rolcanlogin:false,rolsuper:false,rolbypassrls:false,rolcreaterole:false}]);
 const before=(await db.query('SELECT to_jsonb(c) v FROM unsubscribe_retention_candidate.controls c UNION ALL SELECT to_jsonb(h) FROM unsubscribe_retention_candidate.holds h UNION ALL SELECT to_jsonb(b) FROM private.communication_branded_owner_attempts b')).rows;
 await db.transaction(async tx=>{
  await tx.exec('SET LOCAL ROLE retention_executor');
  await tx.exec('UPDATE unsubscribe_retention_candidate.controls SET enabled=false;UPDATE unsubscribe_retention_candidate.holds SET released_at=now();UPDATE private.communication_branded_owner_attempts SET unsubscribed_at=now()');
 });
 assert.deepEqual((await db.query('SELECT to_jsonb(c) v FROM unsubscribe_retention_candidate.controls c UNION ALL SELECT to_jsonb(h) FROM unsubscribe_retention_candidate.holds h UNION ALL SELECT to_jsonb(b) FROM private.communication_branded_owner_attempts b')).rows,before);
 assert.equal((await db.query("SELECT count(*)::int n FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner WHERE n.nspname='retention_operator_api' AND r.rolname='retention_executor'")).rows[0].n,2);
}));
