import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {additiveBody,prepare,PROJECT} from './prepare.mjs';
const settings=`SET LOCAL solapath.staging_project='${PROJECT}'; SET LOCAL solapath.staging_purpose='a17-email-history-v1';`;
async function fixture(run) {
 const db=new PGlite(); try {
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,banned_until timestamptz,deleted_at timestamptz,is_anonymous boolean DEFAULT false);
 CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,not_after timestamptz);
 CREATE TABLE auth.refresh_tokens(id integer);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
 CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
 INSERT INTO auth.users(id,email) SELECT gen_random_uuid(),'solapath-qualification-v2-a17-'||x||'@example.invalid' FROM unnest(ARRAY['a','b','c']) x;`);
 await run(db);
 } finally {await db.close();}
}
test('packet preparation rejects main/unknown targets and modified baseline',()=>{
 for(const projectRef of ['tmdozaxdvammarxsxjai','unknown',PROJECT]) assert.throws(()=>prepare({projectRef,baselineSql:'SELECT 1;'}));
});
test('additive installer rejects missing/wrong binding and rolls back late failure',()=>fixture(async db=>{
 for(const prefix of ['',settings.replace(PROJECT,'tmdozaxdvammarxsxjai')]) await assert.rejects(db.transaction(tx=>tx.exec(prefix+additiveBody())),/email_history_staging_required/);
 await assert.rejects(db.transaction(tx=>tx.exec(settings+additiveBody()+"DO $$ BEGIN RAISE EXCEPTION 'late_failure'; END $$;")),/late_failure/);
 assert.equal((await db.query("SELECT to_regclass('private.communication_email_enrollments') AS t")).rows[0].t,null);
 assert.equal((await db.query("SELECT to_regnamespace('email_history_export_candidate') AS s")).rows[0].s,null);
}));
test('additive install produces exact fixtures, scoped grants and denies repeat install',()=>fixture(async db=>{
 await db.transaction(tx=>tx.exec(settings+additiveBody()));
 const rows=(await db.query(`SELECT split_part(split_part(u.email,'@',1),'-',5) AS actor,p.revoked_at IS NOT NULL AS revoked
 FROM private.communication_email_enrollments p JOIN auth.users u ON u.id=p.profile_id ORDER BY actor`)).rows;
 assert.deepEqual(rows,[{actor:'a',revoked:false},{actor:'b',revoked:true}]);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM private.communication_email_unsubscribe_tests')).rows[0].n,2);
 for(const role of ['anon','service_role']) assert.equal((await db.query("SELECT has_function_privilege($1,'public.export_my_communication_email_history_v1()','EXECUTE') AS allowed",[role])).rows[0].allowed,false);
 assert.equal((await db.query("SELECT has_function_privilege('authenticated','public.export_my_communication_email_history_v1()','EXECUTE') AS allowed")).rows[0].allowed,true);
 await assert.rejects(db.transaction(tx=>tx.exec(settings+additiveBody())),/email_history_install_collision/);
}));

test('independent postcheck preserves v8 and rejects email rows, permissions, functions and schema drift',()=>fixture(async db=>{
 const {additiveBody:preferences}=await import('../communication-preferences/prepare.mjs');
 const {retainedQuery}=await import('../communication-preferences/verify.mjs');
 const {verificationSql}=await import('./verify.mjs');
 const {readFile}=await import('node:fs/promises');
 const inventory=JSON.parse(await readFile(new URL('../evidence/A17-INTEGRATION-INVENTORY-2026-12-13.json',import.meta.url),'utf8'));
 await db.exec('CREATE SCHEMA private;');
 for(const t of inventory.stagingCatalog)await db.exec(`CREATE TABLE ${t.schema_name}.${t.relation}(id uuid)`);
 const before=(await db.query(retainedQuery)).rows[0].retained_state;
 await db.transaction(tx=>tx.exec(settings.replace('a17-email-history-v1','a17-communication-preferences-v1')+preferences()));
 await db.transaction(tx=>tx.exec(settings+additiveBody()));
 const verify=verificationSql(before).replace(/^BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n/,'').replace(/COMMIT;$/,'');
 await db.exec(verify);
 for(const [mutation,error] of [
 ["UPDATE private.communication_email_enrollments SET address_hash=repeat('x',64)",'email_history_fixture_changed'],
 ["UPDATE private.communication_email_unsubscribe_tests SET used_at=now()",'email_history_fixture_changed'],
 ["GRANT SELECT ON private.communication_email_enrollments TO authenticated",'email_history_schema_changed'],
 ["ALTER TABLE private.communication_email_unsubscribe_tests ADD COLUMN secret text",'email_history_schema_changed'],
 ["ALTER FUNCTION public.export_my_communication_email_history_v1() SECURITY DEFINER",'email_history_function_changed'],
 ["UPDATE private.communication_preferences SET opted_in=NOT opted_in",'preference_fixture_changed'],
 ["INSERT INTO public.profiles VALUES(gen_random_uuid())",'retained_v7_changed']
 ])await assert.rejects(db.transaction(async tx=>{await tx.exec(mutation);await tx.exec(verify);}),new RegExp(error));
 await db.exec(verify);
}));
test('packet binds the exact qualified v8 verifier and locks all 57 retained relations',async()=>{
 const {verificationSql}=await import('../communication-preferences/verify.mjs');const {readFileSync}=await import('node:fs');
 const baselineSql=verificationSql(JSON.parse(readFileSync(new URL('../communication-preferences/retained-state.json',import.meta.url),'utf8')));
 const packet=prepare({projectRef:PROJECT,baselineSql});
 assert.equal(packet.manifest.syntheticRows,4);assert.equal(packet.manifest.authWrites,false);assert.equal(packet.manifest.dispatchInstalled,false);
 assert.ok(packet.query.includes('private.communication_preferences IN SHARE MODE;'));
 assert.ok(packet.query.indexOf('retained_v7_changed')<packet.query.indexOf('CREATE SCHEMA email_history_export_candidate'));
 assert.ok(!packet.query.includes('COMMIT;'));assert.equal(packet.project_id,PROJECT);
});
