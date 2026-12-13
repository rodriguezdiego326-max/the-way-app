import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const sql=n=>readFile(new URL(n,import.meta.url),'utf8');
async function fixture(run){const db=new PGlite();try{
 await db.exec(await sql('fixture.sql'));
 const adapter=await sql('dependency-adapter.sql');await db.exec(adapter.slice(0,adapter.indexOf('create table private.communication_drafts')));
 await db.exec('ALTER TABLE auth.users ALTER COLUMN email TYPE varchar(255)');
 await db.exec("INSERT INTO auth.users(id) VALUES('00000000-0000-4000-8000-000000000001');INSERT INTO private.communication_preferences VALUES('00000000-0000-4000-8000-000000000001','email',false,now())");
 const install=()=>db.exec(sqlText.install),rollback=()=>db.exec(sqlText.rollback);
 const sqlText={install:await sql('staging-install.candidate.sql'),rollback:await sql('staging-rollback.candidate.sql')};
 await run({db,install,rollback});
 }finally{await db.close();}}
test('scoped install defaults disabled and unused rollback preserves existing data and schema',()=>fixture(async({db,install,rollback})=>{
 const before=(await db.query('SELECT to_jsonb(p) p FROM private.communication_preferences p')).rows;
 await install();
 assert.deepEqual((await db.query('SELECT * FROM unsubscribe_retention_candidate.controls')).rows,[{enabled:false,restore_ready:false}]);
 await assert.rejects(db.exec('SELECT retention_operator_api.run_batch()'),/retention_activation_blocked/);
 assert.equal((await db.query("SELECT has_function_privilege('anon','public.communication_email_test_unsubscribe(text)','EXECUTE') allowed")).rows[0].allowed,false);
 await rollback();
 assert.deepEqual((await db.query('SELECT to_jsonb(p) p FROM private.communication_preferences p')).rows,before);
 assert.equal((await db.query("SELECT count(*)::int n FROM pg_namespace WHERE nspname IN ('unsubscribe_retention_candidate','retention_operator_api')")).rows[0].n,0);
 assert.equal((await db.query("SELECT count(*)::int n FROM pg_roles WHERE rolname IN ('retention_operator','retention_executor')")).rows[0].n,0);
 await install();await rollback();
}));
test('install rejects an existing function without replacing it',()=>fixture(async({db,install})=>{
 await db.exec('CREATE FUNCTION public.communication_email_test_unsubscribe(text) RETURNS boolean LANGUAGE sql AS $$SELECT false$$');
 await assert.rejects(install(),/communications_function_collision/);await db.exec('ROLLBACK');
 assert.equal((await db.query("SELECT to_regclass('private.communication_drafts') t")).rows[0].t,null);
 assert.equal((await db.query("SELECT public.communication_email_test_unsubscribe('x') ok")).rows[0].ok,false);
}));
test('rollback refuses new records and leaves their contents intact',()=>fixture(async({db,install,rollback})=>{
 await install();await db.exec("INSERT INTO private.communication_drafts(id,created_by,channel,audience,title_en,body_en,title_es,body_es) VALUES(gen_random_uuid(),'00000000-0000-4000-8000-000000000001','email','all','Test','Test','Prueba','Prueba')");
 await assert.rejects(rollback(),/rollback_requires_unused_disabled_state/);await db.exec('ROLLBACK');
 assert.equal((await db.query('SELECT count(*)::int n FROM private.communication_drafts')).rows[0].n,1);
 assert.equal((await db.query("SELECT to_regnamespace('retention_operator_api') IS NOT NULL ok")).rows[0].ok,true);
}));

test('late trigger collision rolls back tables and functions already created in the transaction',()=>fixture(async({db,install})=>{
 await db.exec('CREATE FUNCTION private.existing_trigger() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW;END$$;CREATE TRIGGER communication_email_revoke_preference AFTER UPDATE ON private.communication_preferences FOR EACH ROW EXECUTE FUNCTION private.existing_trigger()');
 await assert.rejects(install(),/already exists/);await db.exec('ROLLBACK');
 assert.equal((await db.query("SELECT to_regclass('private.communication_drafts') t")).rows[0].t,null);
 assert.equal((await db.query("SELECT to_regprocedure('private.communication_email_eligible(uuid)') f")).rows[0].f,null);
 assert.equal((await db.query("SELECT count(*)::int n FROM pg_trigger WHERE tgname='communication_email_revoke_preference'")).rows[0].n,1);
}));
