import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {additiveBody,prepare,PROJECT} from './prepare.mjs';
const settings=`SET LOCAL solapath.staging_project='${PROJECT}'; SET LOCAL solapath.staging_purpose='a17-communication-preferences-v1';`;
async function fixture(run) {
 const db=new PGlite(); try {
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,banned_until timestamptz,deleted_at timestamptz,is_anonymous boolean DEFAULT false);
 CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,not_after timestamptz);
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
 for(const prefix of ['',settings.replace(PROJECT,'tmdozaxdvammarxsxjai')]) await assert.rejects(db.transaction(tx=>tx.exec(prefix+additiveBody())),/preference_staging_required/);
 await assert.rejects(db.transaction(tx=>tx.exec(settings+additiveBody()+"DO $$ BEGIN RAISE EXCEPTION 'late_failure'; END $$;")),/late_failure/);
 assert.equal((await db.query("SELECT to_regclass('private.communication_preferences') AS t")).rows[0].t,null);
 assert.equal((await db.query("SELECT to_regnamespace('preference_export_candidate') AS s")).rows[0].s,null);
}));
test('additive install produces exact fixtures, scoped grants and denies repeat install',()=>fixture(async db=>{
 await db.transaction(tx=>tx.exec(settings+additiveBody()));
 const rows=(await db.query(`SELECT split_part(split_part(u.email,'@',1),'-',5) AS actor,p.channel,p.opted_in
 FROM private.communication_preferences p JOIN auth.users u ON u.id=p.profile_id ORDER BY actor,channel`)).rows;
 assert.deepEqual(rows,[{actor:'a',channel:'email',opted_in:false},{actor:'a',channel:'in_app',opted_in:false},{actor:'a',channel:'push',opted_in:true},{actor:'b',channel:'email',opted_in:true}]);
 for(const role of ['anon','service_role']) assert.equal((await db.query("SELECT has_function_privilege($1,'public.export_my_communication_preferences_v1()','EXECUTE') AS allowed",[role])).rows[0].allowed,false);
 assert.equal((await db.query("SELECT has_function_privilege('authenticated','public.export_my_communication_preferences_v1()','EXECUTE') AS allowed")).rows[0].allowed,true);
 await assert.rejects(db.transaction(tx=>tx.exec(settings+additiveBody())),/preference_install_collision/);
}));

test('independent verifier accepts installed state and rejects row, privilege, function and schema drift',()=>fixture(async db=>{
 const {retainedQuery,verificationSql}=await import('./verify.mjs');
 const {readFile}=await import('node:fs/promises');
 const inventory=JSON.parse(await readFile(new URL('../evidence/A17-INTEGRATION-INVENTORY-2026-12-13.json',import.meta.url),'utf8'));
 await db.exec('CREATE SCHEMA private; CREATE TABLE auth.refresh_tokens(id integer);');
 for(const t of inventory.stagingCatalog) await db.exec(`CREATE TABLE ${t.schema_name}.${t.relation}(id uuid)`);
 const before=(await db.query(retainedQuery)).rows[0].retained_state;
 await db.transaction(tx=>tx.exec(settings+additiveBody()));
 const verify=verificationSql(before).replace(/^BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n/,'').replace(/COMMIT;$/,'');
 await db.exec(verify);
 for(const [mutation,error] of [
 ["UPDATE private.communication_preferences SET opted_in=NOT opted_in",'preference_fixture_changed'],
 ["GRANT SELECT ON private.communication_preferences TO authenticated",'preference_permissions_changed'],
 ["ALTER FUNCTION public.export_my_communication_preferences_v1() SECURITY DEFINER",'preference_function_changed'],
 ["ALTER TABLE private.communication_preferences ADD COLUMN secret text",'preference_schema_changed'],
 ["INSERT INTO public.profiles VALUES(gen_random_uuid())",'retained_v7_changed']
 ]) await assert.rejects(db.transaction(async tx=>{await tx.exec(mutation);await tx.exec(verify);}),new RegExp(error));
 await db.exec(verify);
}));
