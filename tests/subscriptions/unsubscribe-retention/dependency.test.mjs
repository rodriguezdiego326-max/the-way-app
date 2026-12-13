import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const sql=n=>readFile(new URL(n,import.meta.url),'utf8');
async function fixture(run){const db=new PGlite();try{
 for(const n of ['fixture.sql','dependency-adapter.sql','communication_capture_audit.sql','communication_owner_test_guard_transition.sql','communication_branded_owner_unsubscribe.sql','communication_email_test_unsubscribe.sql','candidate.sql','operator.sql'])await db.exec((await sql(n))+';');
 await db.exec('CREATE TRIGGER communication_audit_branded_tests AFTER INSERT OR UPDATE ON private.communication_branded_owner_attempts FOR EACH ROW EXECUTE FUNCTION private.communication_capture_audit();CREATE TRIGGER communication_owner_test_guard_branded AFTER INSERT OR UPDATE ON private.communication_branded_owner_attempts FOR EACH ROW EXECUTE FUNCTION private.communication_owner_test_guard_transition()');
 await db.query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,'synthetic@example.invalid',now());",[id(1)]);
 await db.query("INSERT INTO public.profiles VALUES($1,true,'en');",[id(1)]);
 await db.query("INSERT INTO private.communication_preferences VALUES($1,'email',true,now());",[id(1)]);
 await db.query("INSERT INTO private.communication_email_enrollments(profile_id,generation,address_hash) VALUES($1,$2,private.communication_email_address_hash('synthetic@example.invalid'))",[id(1),id(900)]);
 await db.query("INSERT INTO private.communication_drafts(id,created_by,channel,audience,title_en,body_en,title_es,body_es) VALUES($1,$2,'email','all','Test','Synthetic','Prueba','Sintético')",[id(800),id(1)]);
 const reserve=async n=>db.query("INSERT INTO private.communication_branded_owner_attempts(id,owner_id,session_id,draft_id,draft_revision,language,generation,address_hash,footer_hash) VALUES($1,$2,$3,$4,1,'en',$5,repeat('a',64),repeat('b',64))",[id(n),id(1),id(700),id(800),id(900)]);
 const accepted=async()=>{await reserve(2);await db.query("UPDATE private.communication_branded_owner_attempts SET status='attempting',token_hash=private.communication_email_address_hash($1),token_expires_at=now()+interval '1 day' WHERE id=$2",['e'.repeat(64),id(2)]);await db.query("UPDATE private.communication_branded_owner_attempts SET status='accepted' WHERE id=$1",[id(2)]);};
 await run({db,reserve,accepted});
 }finally{await db.close();}}
test('full-shape branded lifecycle and real hashing preserve unsubscribe after test cleanup',()=>fixture(async({db,accepted})=>{
 await accepted();
 assert.equal((await db.query('SELECT count(*)::int n FROM private.communication_owner_test_guard')).rows[0].n,0);
 assert.equal((await db.query('SELECT count(*)::int n FROM private.communication_audit_events')).rows[0].n,3);
 await db.query("INSERT INTO private.communication_email_unsubscribe_tests VALUES($1,private.communication_email_address_hash($2),$3,now()-interval '100 days',now()-interval '91 days',null)",[id(1),'a'.repeat(64),id(900)]);
 await db.exec('UPDATE unsubscribe_retention_candidate.controls SET enabled=true,restore_ready=true');
 assert.equal((await db.query('SELECT retention_operator_api.run_batch() n')).rows[0].n,1);
 await db.query('SELECT public.communication_email_test_unsubscribe($1)',['e'.repeat(64)]);
 assert.equal((await db.query('SELECT opted_in FROM private.communication_preferences')).rows[0].opted_in,false);
 assert.equal((await db.query('SELECT revoked_at IS NOT NULL revoked FROM private.communication_email_enrollments')).rows[0].revoked,true);
 assert.equal((await db.query('SELECT unsubscribed_at IS NOT NULL done FROM private.communication_branded_owner_attempts')).rows[0].done,true);
 assert.equal((await db.query('SELECT count(*)::int n FROM private.communication_audit_events')).rows[0].n,3);
}));
test('actual eligibility rejects a changed address and banned identity without consent mutation',()=>fixture(async({db,accepted})=>{
 await accepted();
 for(const update of ["UPDATE auth.users SET email='changed@example.invalid'","UPDATE auth.users SET email='synthetic@example.invalid',banned_until=now()+interval '1 day'"]){
  await db.exec(update);await db.query('SELECT public.communication_email_test_unsubscribe($1)',['e'.repeat(64)]);
  assert.equal((await db.query('SELECT opted_in FROM private.communication_preferences')).rows[0].opted_in,true);
  assert.equal((await db.query('SELECT unsubscribed_at IS NULL untouched FROM private.communication_branded_owner_attempts')).rows[0].untouched,true);
 }
}));
test('real guard rejects duplicate reservations and rolls back the audit insertion',()=>fixture(async({db,reserve})=>{
 await reserve(2);
 await assert.rejects(db.query("INSERT INTO private.communication_branded_owner_attempts SELECT $1,owner_id,session_id,draft_id,draft_revision,'es',generation,address_hash,footer_hash,status,created_at,finished_at,token_hash,token_expires_at,unsubscribed_at FROM private.communication_branded_owner_attempts",[id(3)]),/unresolved_owner_test/);
 assert.equal((await db.query('SELECT count(*)::int n FROM private.communication_audit_events')).rows[0].n,1);
 assert.equal((await db.query('SELECT count(*)::int n FROM private.communication_branded_owner_attempts')).rows[0].n,1);
}));
