import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openCommunityFixture,actorQuery,startSyntheticSession,INPUT,target,stamp,uuid,secret} from './staging-export/community/sql-fixture.mjs';
import {openBillingFixture} from './staging-export/billing/sql-fixture.mjs';
import {sessionId} from './staging-export/hosted/offline-fixture.mjs';
import {buildCommunityExportSchema} from '../../scripts/assemble-staging-community-export.mjs';
import {projections} from './staging-export/community/projection.mjs';
import {staticConstant} from '../../scripts/verify-a17-coverage.mjs';
let db,base;
before(async()=>{db=await openCommunityFixture();base=await openBillingFixture({seed:false});for(const a of ['A','B','C'])await startSyntheticSession(db,a);});
after(async()=>{await db?.close();await base?.close();});
const contract=JSON.parse(readFileSync('tests/subscriptions/staging-export/community/projection-contract.json','utf8'));
async function rollback(database,fn){const marker=Error('rollback');try{await database.transaction(async tx=>{await fn(tx);throw marker;});}catch(e){if(e!==marker)throw e;}}
async function assume(tx,label='A',role='authenticated',claims={session_id:sessionId(label)}){
 assert.ok(['anon','authenticated','service_role'].includes(role));await tx.exec('SET LOCAL ROLE '+role);
 await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[INPUT.actorIds[label],JSON.stringify(claims)]);
}
const rpc=async tx=>(await tx.query('select public.export_my_community_records_v1() result')).rows[0].result;
const asActor=async label=>(await actorQuery(db,label,'select public.export_my_community_records_v1() result')).rows[0].result;
const fixed=e=>e.message==='data_export_unavailable'&&e.code==='42501';
test('six categories and 29 fields match independent contract in SQL and TypeScript',()=>{
 const ts=staticConstant(readFileSync('src/lib/dataExportCommunity.ts','utf8'),'COMMUNITY_EXPORT_FIELDS');assert.deepEqual(ts,contract.categories);
 assert.equal(Object.keys(ts).length,6);assert.equal(Object.values(ts).reduce((n,x)=>n+Object.keys(x).length,0),29);
 for(const [k,p] of Object.entries(projections))assert.deepEqual(Object.keys(p.fields).sort(),Object.keys(ts[k]).sort());
});
test('installer changes only two function definitions and function execution permissions',async()=>{
 const p=buildCommunityExportSchema();assert.equal(p.manifest.candidateExportCategories,68);assert.equal(p.manifest.candidateExportFields,517);
 assert.equal(p.manifest.hostedApplied,false);assert.equal(p.manifest.installedUiIntegrated,false);
 assert.doesNotMatch(p.sql,/CREATE (?:OR REPLACE )?TRIGGER|CREATE TABLE|\bINSERT INTO\b|\bDELETE FROM\b|\bUPDATE (?:public|private|billing_candidate)\.|GRANT SELECT|ALTER TABLE/i);
 await rollback(base,async tx=>{await tx.exec(target+p.body);assert.equal((await tx.query('select billing_candidate.release_enabled() enabled')).rows[0].enabled,false);});
 assert.equal((await base.query("select to_regprocedure('public.export_my_community_records_v1()') f")).rows[0].f,null);
});
for(const a of ['A','B','C'])test(a+' gets only owned and participating rows with exact fields',async()=>{
 const r=await asActor(a);assert.equal(r.profile_id,INPUT.actorIds[a]);assert.equal(r.schema_version,1);
 assert.deepEqual(Object.keys(r.table_counts).sort(),Object.keys(contract.categories).sort());
 for(const [cat,fields] of Object.entries(contract.categories)){
  assert.equal(r.table_counts[cat],r[cat].length);for(const row of r[cat])assert.deepEqual(Object.keys(row).sort(),Object.keys(fields).sort());
 }
 assert.deepEqual(r.community_circles.map(x=>x.name),[a+'_OWN_CIRCLE']);
 assert.equal(r.community_church_profiles.length,2);assert.ok(r.community_church_profiles.some(x=>x.name===a+'_OWN_CHURCH'));
 assert.equal(r.community_sermons.length,2);assert.ok(r.community_sermons.some(x=>x.title===a+'_OWN_SERMON'));
 assert.equal(r.community_app_roles.length,a==='C'?0:1);assert.equal(r.community_family_memberships.length,1);
 assert.equal(r.community_family_memberships[0].role,a==='C'?'ADULT':'OWNER');
 const text=JSON.stringify(r);assert.ok(!text.includes(secret));
 for(const other of ['A','B','C'].filter(x=>x!==a)){assert.ok(!text.includes(INPUT.actorIds[other]));assert.ok(!text.includes(other+'_OWN_'));}
 for(const k of contract.excludedFields.filter(k=>!['id','profile_id'].includes(k)))assert.ok(!text.includes('"'+k+'"'));
});
test('issuer, acceptor and both roles exclude code, counterparty and foreign household',async()=>{
 assert.deepEqual((await asActor('A')).community_family_invitations.map(r=>r.participant_role),['issuer','acceptor']);
 assert.deepEqual((await asActor('B')).community_family_invitations.map(r=>r.participant_role),['issuer','acceptor']);
 assert.deepEqual((await asActor('C')).community_family_invitations.map(r=>r.participant_role),['acceptor','issuer','both']);
});
test('inactive own administrator role is history, not access to the administrator roster',async()=>{
 const b=await asActor('B');assert.equal(b.community_app_roles[0].active,false);assert.equal(b.community_app_roles[0].role,'APP_ADMIN');
});
for(const role of ['anon','service_role'])for(const fn of ['public.export_my_community_records_v1','private.community_export_records_v1'])test(role+' cannot execute '+fn,async()=>{
 await assert.rejects(rollback(db,async tx=>{await assume(tx,'A',role);await tx.query('select '+fn+'()');}),/permission denied/);
});
test('authenticated cannot read raw app-admin rows',async()=>{await assert.rejects(actorQuery(db,'A','select * from private.app_admins'),/permission denied/);});
test('caller-selected account argument has no matching function',async()=>{await assert.rejects(actorQuery(db,'A','select public.export_my_community_records_v1($1::uuid)',[INPUT.actorIds.B]),/does not exist/);});
for(const [name,mutation,claims] of [
 ['missing session','',{}],['wrong session','',{session_id:sessionId('B')}],
 ['revoked session',`delete from auth.sessions where id='${sessionId('A')}'`],
 ['expired session',`update auth.sessions set not_after=now()-interval '1 second' where id='${sessionId('A')}'`],
 ['banned account',`update auth.users set banned_until=now()+interval '1 day' where id='${INPUT.actorIds.A}'`],
 ['deleted account',`update auth.users set deleted_at=now() where id='${INPUT.actorIds.A}'`],
])test(name+' cannot disclose community records',async()=>{await assert.rejects(rollback(db,async tx=>{if(mutation)await tx.exec(mutation);await assume(tx,'A','authenticated',claims);await rpc(tx);}),fixed);});
test('removed membership excludes former household invitations without assigning a new household',async()=>{
 await rollback(db,async tx=>{await tx.query('delete from public.family_account_memberships where profile_id=$1',[INPUT.actorIds.C]);await assume(tx,'C');const r=await rpc(tx);assert.deepEqual(r.scope_memberships,[]);assert.deepEqual(r.community_family_memberships,[]);assert.deepEqual(r.community_family_invitations,[]);assert.equal(r.community_sermons.length,2);});
});
test('deleted household cannot disclose its old membership or invitation history',async()=>{
 await rollback(db,async tx=>{const id=(await tx.query('select family_profile_id from public.family_account_memberships where profile_id=$1',[INPUT.actorIds.A])).rows[0].family_profile_id;await tx.query('delete from public.family_profiles where id=$1',[id]);await assume(tx,'C');const r=await rpc(tx);assert.deepEqual(r.scope_memberships,[]);assert.equal(r.community_family_invitations.length,0);});
});
test('inconsistent membership owner role fails closed',async()=>{
 await assert.rejects(rollback(db,async tx=>{await tx.query("update public.family_account_memberships set role='ADULT' where profile_id=$1",[INPUT.actorIds.A]);await assume(tx,'A');await rpc(tx);}),fixed);
});
test('account-independent released churches stay out; nullable values survive',async()=>{
 const r=await asActor('A');assert.ok(r.community_church_profiles.every(x=>x.name!==secret));const own=r.community_church_profiles.find(x=>x.name==='A_OWN_CHURCH');assert.equal(own.city,null);assert.equal(own.website,null);
});
test('public wrapper is invoker; private projection is definer; no PUBLIC execute',async()=>{
 const fs=(await db.query("select n.nspname schema,p.proname,p.prosecdef,p.provolatile,p.pronargs,p.proconfig,exists(select from aclexplode(p.proacl) a where a.grantee=0 and a.privilege_type='EXECUTE') public_execute from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname in ('export_my_community_records_v1','community_export_records_v1')")).rows;
 assert.equal(fs.length,2);for(const f of fs){assert.equal(f.prosecdef,f.schema==='private');assert.equal(f.provolatile,'s');assert.equal(f.pronargs,0);assert.deepEqual(f.proconfig,['search_path=""']);assert.equal(f.public_execute,false);}
});
test('read-only transaction returns complete projection without writes',async()=>{await db.transaction(async tx=>{await tx.exec('SET TRANSACTION READ ONLY');await assume(tx);assert.equal((await rpc(tx)).community_family_invitations.length,2);});});
test('scalar response exceeds 1000 rows without REST pagination loss',async()=>{await rollback(db,async tx=>{await tx.query("insert into public.circles(name,owner_profile_id) select 'own_'||g,$1 from generate_series(1,1005) g",[INPUT.actorIds.A]);await assume(tx);const r=await rpc(tx);assert.equal(r.community_circles.length,1006);assert.equal(r.table_counts.community_circles,1006);});});
test('50001 rows fail instead of returning partial data',async()=>{await assert.rejects(rollback(db,async tx=>{await tx.query("insert into public.circles(name,owner_profile_id) select 'own_'||g,$1 from generate_series(1,50001) g",[INPUT.actorIds.A]);await assume(tx);await rpc(tx);}),fixed);});
test('UTF-8 byte cap is enforced before a large result is aggregated',async()=>{await assert.rejects(rollback(db,async tx=>{await tx.query("update public.circles set description=repeat('界',9000000) where id=$1",[uuid(10)]);await assume(tx);await rpc(tx);}),fixed);});
for(const [name,change,error] of [
 ['wrong target',"SET LOCAL solapath.staging_project='other';",'staging_required'],
 ['new column','ALTER TABLE public.circles ADD COLUMN private_note text;','catalog_or_authority_drift'],
 ['raw table grant','GRANT SELECT ON private.app_admins TO authenticated;','catalog_or_authority_drift'],
 ['active session',`INSERT INTO auth.sessions(id,user_id) VALUES('${sessionId('A')}','${INPUT.actorIds.A}');`,'fixture_or_schema_mismatch'],
 ['release enabled','UPDATE billing_candidate.purchase_binding_config SET enabled=true;','controls_not_off'],
 ['existing wrapper','CREATE FUNCTION public.export_my_community_records_v1(x uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT null::jsonb$$;','fixture_or_schema_mismatch'],
])test(name+' blocks installation',async()=>{await assert.rejects(rollback(base,tx=>tx.exec(target+change+buildCommunityExportSchema().body)),e=>e.message==='a17_community_'+error);});
