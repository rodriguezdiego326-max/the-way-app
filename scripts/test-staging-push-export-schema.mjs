import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,statSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {openPersonalFixture} from '../tests/subscriptions/staging-export/personal/sql-fixture.mjs';
import {openPushFixture,packet,target,INPUT,deviceId,installationId,actorQuery,startSyntheticSession,stamp,secret} from '../tests/subscriptions/staging-export/push/sql-fixture.mjs';
import {sessionId} from '../tests/subscriptions/staging-export/hosted/offline-fixture.mjs';
import {buildPushExportSchema} from './assemble-staging-push-export.mjs';
import {packagePushExport} from './prepare-staging-push-export.mjs';
const contract=JSON.parse(readFileSync('tests/subscriptions/staging-export/push/projection-contract.json'));
let base,db;
before(async()=>{base=await openPersonalFixture();db=await openPushFixture();for(const label of ['A','B','C'])await startSyntheticSession(db,label);});
after(async()=>{await base?.close();await db?.close();});
async function rollback(database,fn){const sentinel=new Error('offline_rollback');try{await database.transaction(async tx=>{await fn(tx);throw sentinel;});}catch(e){if(e!==sentinel)throw e;}}
async function assume(tx,label,{role='authenticated',uid=INPUT.actorIds[label],claims={session_id:sessionId(label)}}={}){
 assert.ok(['authenticated','anon','service_role'].includes(role));await tx.exec('SET LOCAL ROLE '+role);
 await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[uid,JSON.stringify(claims)]);
}
async function rpc(tx){return (await tx.query('select public.export_my_push_records_v1() result')).rows[0].result;}
async function untouched(){assert.equal((await base.query("select to_regclass('public.push_devices') t")).rows[0].t,null);assert.equal((await base.query('select count(*)::int n from public.memories')).rows[0].n,1007);}

test('source-locked packet creates only two tables and one read-only RPC, with no dispatch jobs',()=>{
 assert.equal(packet.sql,buildPushExportSchema().sql);assert.equal(packet.manifest.sqlSha256,createHash('sha256').update(packet.sql).digest('hex'));
 assert.deepEqual(packet.tables,['push_devices','push_deliveries']);assert.equal(packet.manifest.addedFields,13);
 assert.equal(packet.manifest.hostedApplied,false);assert.equal(packet.manifest.fullA17Pass,false);
 assert.equal((packet.sql.match(/CREATE FUNCTION /g)||[]).length,1);
 assert.doesNotMatch(packet.sql,/CREATE (?:OR REPLACE )?TRIGGER|CREATE EXTENSION|\bINSERT INTO\b|\bDELETE FROM\b|\bUPDATE public\.|register_push_device|dispatch_pending_push/i);
});
test('any locked source or contract drift prevents package generation',()=>{
 const lock=JSON.parse(readFileSync('tests/subscriptions/staging-export/push/source-lock.json'));
 for(const path of ['tests/subscriptions/staging-export/push/source-lock.json',...lock.inputs.map(f=>f.path)])assert.throws(()=>buildPushExportSchema({read:p=>readFileSync(p,'utf8')+(p===path?'\n-- drift':'')}));
});
test('exact guarded installation preserves existing catalog and rows',async()=>{await rollback(base,async tx=>{await tx.exec(target+packet.body);assert.equal((await tx.query('select count(*)::int n from public.push_devices')).rows[0].n,0);});await untouched();});
for(const [name,mutation,reason] of [
 ['wrong project',"SET LOCAL solapath.staging_project='other';",'staging_required'],
 ['wrong purpose',"SET LOCAL solapath.staging_purpose='other';",'staging_required'],
 ['untrusted installer','SET LOCAL ROLE authenticated;','staging_required'],
 ['existing column drift','ALTER TABLE public.memories ADD COLUMN extra text;','catalog_drift'],
 ['existing RLS drift','ALTER TABLE public.memories DISABLE ROW LEVEL SECURITY;','catalog_drift'],
 ['existing grant drift','GRANT SELECT ON public.walks TO anon;','catalog_drift'],
 ['existing column grant drift','GRANT SELECT(actor_label) ON public.activity_notifications TO authenticated;','catalog_drift'],
 ['new table collision','CREATE TABLE public.push_devices(id uuid);','catalog_drift'],
 ['new RPC collision','CREATE FUNCTION public.export_my_push_records_v1() RETURNS jsonb LANGUAGE sql AS $$SELECT null::jsonb$$;','fixture_or_schema_mismatch'],
 ['active session',`INSERT INTO auth.sessions(id,user_id) VALUES('${sessionId('A')}','${INPUT.actorIds.A}');`,'fixture_or_schema_mismatch'],
 ['refresh token','INSERT INTO auth.refresh_tokens(id) VALUES(1);','fixture_or_schema_mismatch'],
 ['MFA factor',`INSERT INTO auth.mfa_factors(id) VALUES('${sessionId('A')}');`,'fixture_or_schema_mismatch'],
 ['nonfixture user',"UPDATE auth.users SET email='outsider@example.invalid';",'fixture_or_schema_mismatch'],
 ['untrusted schema creation','GRANT CREATE ON SCHEMA public TO authenticated;','fixture_or_schema_mismatch'],
 ['helper change',"CREATE OR REPLACE FUNCTION private.staging_export_actor() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT NULL::uuid$$;",'helper_drift'],
 ['helper execute leak','GRANT EXECUTE ON FUNCTION private.staging_export_actor() TO anon;','helper_drift'],
 ['session authority change','GRANT EXECUTE ON FUNCTION private.billing_require_active_actor() TO authenticated;','authority_drift'],
 ['enabled billing','UPDATE billing_candidate.purchase_binding_config SET enabled=true;','controls_not_off'],
])test(name+' blocks installation and rolls back',async()=>{await assert.rejects(rollback(base,tx=>tx.exec(target+mutation+packet.body)),e=>e.message==='a17_push_'+reason);await untouched();});
test('repeat installation is rejected',async()=>{await assert.rejects(rollback(db,tx=>tx.exec(target+packet.body)),/a17_push_catalog_drift/);});
test('only authenticated has RPC execute and no app role gets direct table or column privileges',async()=>{
 for(const role of ['anon','authenticated','service_role']){
  const enabled=(await db.query("select has_function_privilege($1,'public.export_my_push_records_v1()','EXECUTE') allowed",[role])).rows[0].allowed;
  assert.equal(enabled,role==='authenticated');
  for(const table of packet.tables){
   const grants=(await db.query("select has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') tables,has_any_column_privilege($1,$2,'SELECT,INSERT,UPDATE,REFERENCES') columns",[role,'public.'+table])).rows[0];
   assert.deepEqual(grants,{tables:false,columns:false});
  }
 }
});
for(const role of ['anon','authenticated','service_role'])for(const table of packet.tables)test(role+' cannot read raw '+table,async()=>{await assert.rejects(rollback(db,async tx=>{await assume(tx,'A',{role});await tx.query('select * from public.'+table);}),/permission denied/);});
for(const role of ['anon','service_role'])test(role+' cannot execute export even with valid synthetic claims',async()=>{await assert.rejects(rollback(db,async tx=>{await assume(tx,'A',{role});await rpc(tx);}),/permission denied/);});
for(const [name,options,mutation] of [
 ['no actor',{uid:''}],['no session',{claims:{}}],['malformed session',{claims:{session_id:secret}}],
 ['another account session',{claims:{session_id:sessionId('B')}}],
 ['revoked session',{},`delete from auth.sessions where id='${sessionId('A')}'`],
 ['expired session',{},`update auth.sessions set not_after=now()-interval '1 second' where id='${sessionId('A')}'`],
 ['banned actor',{},`update auth.users set banned_until=now()+interval '1 day' where id='${INPUT.actorIds.A}'`],
 ['deleted actor',{},`update auth.users set deleted_at=now() where id='${INPUT.actorIds.A}'`],
])test(name+' receives only generic denial',async()=>{
 await assert.rejects(rollback(db,async tx=>{if(mutation)await tx.exec(mutation);await assume(tx,'A',options);await rpc(tx);}),e=>e.code==='42501'&&e.message==='data_export_unavailable');
});
test('crossed notification/device ownership is excluded in both directions for A and B',async()=>{
 for(const [i,label] of ['A','B','C'].entries()){
  const r=(await actorQuery(db,label,'select public.export_my_push_records_v1() result')).rows[0].result;
  assert.equal(r.profile_id,INPUT.actorIds[label]);assert.equal(r.push_devices.length,1);assert.equal(r.push_devices[0].app_build,296+i);
  assert.equal(r.push_deliveries.length,1);assert.equal(r.push_deliveries[0].status,'sent');
  for(const [table,fields] of Object.entries(contract.categories))assert.deepEqual(Object.keys(r[table][0]).sort(),Object.keys(fields).sort());
  const encoded=JSON.stringify([r.push_devices,r.push_deliveries]);
  for(const value of [secret,deviceId(i),installationId(i),'abc'[i].repeat(64)])assert.ok(!encoded.includes(value));
 }
});
test('read-only transaction accepts the complete RPC and changes no records',async()=>{
 await db.transaction(async tx=>{await tx.exec('SET TRANSACTION READ ONLY');await assume(tx,'A');const r=await rpc(tx);assert.equal(r.push_devices.length,1);});
});
test('caller cannot supply another account as an RPC argument',async()=>{
 await assert.rejects(rollback(db,async tx=>{await assume(tx,'A');await tx.query('select public.export_my_push_records_v1($1::uuid)',[INPUT.actorIds.B]);}),/does not exist/);
});
test('disabled/invalidated registrations and failed delivery state stay in requester history',async()=>{
 await rollback(db,async tx=>{
  await tx.query('update public.push_devices set enabled=false,invalidated_at=$1,app_build=null where id=$2',[stamp,deviceId(0)]);
  await tx.query("update public.push_deliveries set status='invalid_token',attempt_count=2,last_attempt_at=$1 where push_device_id=$2",[stamp,deviceId(0)]);
  await assume(tx,'A');const r=await rpc(tx);assert.equal(r.push_devices[0].enabled,false);assert.equal(r.push_devices[0].app_build,null);assert.ok(r.push_devices[0].invalidated_at);
  assert.equal(r.push_deliveries.length,1);assert.equal(r.push_deliveries[0].status,'invalid_token');assert.equal(r.push_deliveries[0].attempt_count,2);
 });
});
test('absent records return two explicit empty arrays',async()=>{
 await rollback(db,async tx=>{await tx.query('delete from public.push_devices where profile_id=$1',[INPUT.actorIds.A]);await assume(tx,'A');const r=await rpc(tx);assert.deepEqual(r.table_counts,{push_devices:0,push_deliveries:0});assert.deepEqual(r.push_devices,[]);assert.deepEqual(r.push_deliveries,[]);});
});
test('over 1000 registrations survive one scalar RPC and are ordered internally',async()=>{
 await rollback(db,async tx=>{
  await tx.query(`insert into public.push_devices(profile_id,installation_id,token,environment,enabled,app_build)
   select $1,gen_random_uuid(),repeat('d',64),'sandbox',false,g from generate_series(1,1005) g`,[INPUT.actorIds.A]);
  const expected=(await tx.query('select app_build from public.push_devices where profile_id=$1 order by id',[INPUT.actorIds.A])).rows.map(r=>r.app_build);
  await assume(tx,'A');const r=await rpc(tx);assert.equal(r.push_devices.length,1006);assert.deepEqual(r.push_devices.map(r=>r.app_build),expected);assert.equal(r.table_counts.push_devices,1006);
 });
});
test('server refuses more than 50000 combined push records before returning any data',async()=>{
 await assert.rejects(rollback(db,async tx=>{
  await tx.query(`insert into public.push_devices(profile_id,installation_id,token,environment,enabled)
   select $1,gen_random_uuid(),repeat('d',64),'sandbox',false from generate_series(1,50000)`,[INPUT.actorIds.A]);
  await assume(tx,'A');await rpc(tx);
 }),e=>e.message==='data_export_unavailable'&&e.code==='42501');
});
test('packager writes a private review packet, refuses overwrite, and never applies it',()=>{
 const root=mkdtempSync(join(tmpdir(),'push-export-'));try{
  const out=join(root,'review'),m=packagePushExport(out);assert.equal(m.hostedApplied,false);
  assert.equal(readFileSync(join(out,'a17-push-schema.sql'),'utf8'),packet.sql);assert.equal(statSync(join(out,'a17-push-schema.sql')).mode&0o777,0o600);
  assert.throws(()=>packagePushExport(out));assert.throws(()=>packagePushExport('tests/subscriptions/disallowed'));
 }finally{rmSync(root,{recursive:true,force:true});}
});
