import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openFormerHouseholdFixture,actorQuery,startSyntheticSession,INPUT,target,ISSUED,ACCEPTED,uuid} from './staging-export/former-household/sql-fixture.mjs';
import {openCommunityFixture} from './staging-export/community/sql-fixture.mjs';
import {sessionId} from './staging-export/hosted/offline-fixture.mjs';
import {buildFormerHouseholdExportSchema} from '../../scripts/assemble-staging-former-household-export.mjs';
import {fields} from './staging-export/former-household/projection.mjs';
import {staticConstant} from '../../scripts/verify-a17-coverage.mjs';
let db,base;
before(async()=>{db=await openFormerHouseholdFixture();base=await openCommunityFixture({seed:false});for(const a of ['A','B','C'])await startSyntheticSession(db,a);});
after(async()=>{await db?.close();await base?.close();});
const contract=JSON.parse(readFileSync('tests/subscriptions/staging-export/former-household/projection-contract.json','utf8'));
const category='former_household_invitation_history';
async function rollback(database,fn){const marker=Error('rollback');try{await database.transaction(async tx=>{await fn(tx);throw marker;});}catch(e){if(e!==marker)throw e;}}
async function assume(tx,label='A',role='authenticated',claims={session_id:sessionId(label)}){
 assert.ok(['anon','authenticated','service_role'].includes(role));await tx.exec('SET LOCAL ROLE '+role);
 await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[INPUT.actorIds[label],JSON.stringify(claims)]);
}
const rpc=async tx=>(await tx.query('select public.export_my_former_household_invitations_v1() result')).rows[0].result;
const asActor=async label=>(await actorQuery(db,label,'select public.export_my_former_household_invitations_v1() result')).rows[0].result;
const fixed=e=>e.message==='data_export_unavailable'&&e.code==='42501';
test('one category and three own-action fields match the independent contract',()=>{
 const ts=staticConstant(readFileSync('src/lib/dataExportFormerHousehold.ts','utf8'),'FORMER_HOUSEHOLD_EXPORT_FIELDS');
 assert.deepEqual(ts,contract.categories);assert.deepEqual(Object.keys(fields).sort(),Object.keys(ts[category]).sort());
 assert.equal(contract.candidateCategories,69);assert.equal(contract.candidateAllowedFields,520);
});
test('additive installer preserves v6 and changes only two function definitions and their execute grants',async()=>{
 const p=buildFormerHouseholdExportSchema();assert.equal(p.manifest.candidateExportCategories,69);assert.equal(p.manifest.candidateExportFields,520);
 assert.equal(p.manifest.hostedApplied,false);assert.equal(p.manifest.installedUiIntegrated,false);
 assert.doesNotMatch(p.sql,/CREATE (?:OR REPLACE )?TRIGGER|CREATE TABLE|\bINSERT INTO\b|\bDELETE FROM\b|\bUPDATE (?:public|private|billing_candidate)\.|GRANT SELECT|ALTER TABLE/i);
 await rollback(base,async tx=>{
  const before=(await tx.query("select pg_get_functiondef('private.community_export_records_v1()'::regprocedure) definition")).rows[0].definition;
  await tx.exec(target+p.body);
  assert.equal((await tx.query("select pg_get_functiondef('private.community_export_records_v1()'::regprocedure) definition")).rows[0].definition,before);
  assert.equal((await tx.query('select billing_candidate.release_enabled() enabled')).rows[0].enabled,false);
 });
 assert.equal((await base.query("select to_regprocedure('public.export_my_former_household_invitations_v1()') f")).rows[0].f,null);
});
test('preflight checks the existing baseline in a read-only transaction without creating functions',async()=>{
 const p=buildFormerHouseholdExportSchema();
 assert.ok(p.preflightSql.startsWith('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;'));
 await base.transaction(async tx=>{
  await tx.exec('SET TRANSACTION READ ONLY;'+target+p.preflightBody);
  assert.equal((await tx.query("select to_regprocedure('public.export_my_former_household_invitations_v1()') f")).rows[0].f,null);
 });
});
for(const a of ['A','B','C'])test(a+' receives only directly attributed actions outside the current household',async()=>{
 const r=await asActor(a);assert.equal(r.profile_id,INPUT.actorIds[a]);assert.equal(r.schema_version,1);
 assert.deepEqual(Object.keys(r.table_counts),[category]);assert.equal(r.table_counts[category],a==='A'?5:3);
 assert.equal(r[category].length,r.table_counts[category]);
 for(const row of r[category])assert.deepEqual(Object.keys(row).sort(),['participant_role','issued_at','accepted_at'].sort());
 const text=JSON.stringify(r[category]);
 for(const k of contract.excludedFields)assert.ok(!text.includes('"'+k+'"'));
 for(const id of Object.values(INPUT.actorIds))assert.ok(!text.includes(id));
 assert.ok(!text.includes('SYNTHETIC_'));assert.ok(!text.includes('f'.repeat(32)));
});
test('issuer receives only own issue date, acceptor only own acceptance, both receives both',async()=>{
 const r=(await asActor('C'))[category];
 assert.deepEqual(r,[
  {participant_role:'acceptor',issued_at:null,accepted_at:ACCEPTED},
  {participant_role:'issuer',issued_at:ISSUED,accepted_at:null},
  {participant_role:'both',issued_at:ISSUED,accepted_at:ACCEPTED},
 ]);
});
test('null counterpart links retain attributable own actions; both erased subject links are excluded',async()=>{
 const r=(await asActor('A'))[category];
 assert.deepEqual(r.slice(-2),[{participant_role:'acceptor',issued_at:null,accepted_at:ACCEPTED},{participant_role:'issuer',issued_at:ISSUED,accepted_at:null}]);
 assert.equal(r.length,5);
});
test('unowned parent is not misclassified as a former household',async()=>{
 await rollback(db,async tx=>{
  await tx.query('update public.family_invitations set created_at=$1,accepted_at=$1 where id=$2',['2026-12-09T04:00:00Z',uuid(113)]);
  await assume(tx);assert.ok(!(await rpc(tx))[category].some(r=>r.issued_at?.includes('2026-12-09')));
 });
});
test('leaving a household permits only own action history, never its shared data or raw invitations',async()=>{
 await rollback(db,async tx=>{
  await tx.query('delete from public.family_account_memberships where profile_id=$1',[INPUT.actorIds.C]);await assume(tx,'C');
  const r=await rpc(tx);assert.deepEqual(r.scope_memberships,[]);assert.equal(r[category].length,6);
  assert.equal((await tx.query('select count(*)::int n from public.family_invitations')).rows[0].n,0);
  assert.equal((await tx.query('select count(*)::int n from public.family_members')).rows[0].n,0);
  const current=(await tx.query('select public.export_my_community_records_v1() result')).rows[0].result;
  assert.deepEqual(current.community_family_memberships,[]);assert.deepEqual(current.community_family_invitations,[]);
 });
});
test('missing membership does not reclassify a still-owned household as former',async()=>{
 await rollback(db,async tx=>{await tx.query('delete from public.family_account_memberships where profile_id=$1',[INPUT.actorIds.A]);await assume(tx);const r=await rpc(tx);assert.deepEqual(r.scope_memberships,[]);assert.equal(r[category].length,5);});
});
test('joining the former household removes its history from this category',async()=>{
 await rollback(db,async tx=>{
  const family=(await tx.query('select family_profile_id from public.family_account_memberships where profile_id=$1',[INPUT.actorIds.B])).rows[0].family_profile_id;
  await tx.query("update public.family_account_memberships set family_profile_id=$1,role='ADULT' where profile_id=$2",[family,INPUT.actorIds.C]);
  await assume(tx,'C');const r=await rpc(tx);assert.equal(r[category].length,3);assert.ok(r[category].every(x=>x.issued_at!==ISSUED&&x.accepted_at!==ACCEPTED));
 });
});
test('household deletion removes its history by cascade without recovering deleted invitations',async()=>{
 await rollback(db,async tx=>{
  const f=(await tx.query('select family_profile_id from public.family_account_memberships where profile_id=$1',[INPUT.actorIds.B])).rows[0].family_profile_id;
  await tx.query('delete from public.family_profiles where id=$1',[f]);await assume(tx,'C');assert.deepEqual((await rpc(tx))[category],[]);
 });
});
test('inconsistent current owner role fails instead of reclassifying history',async()=>{
 await assert.rejects(rollback(db,async tx=>{await tx.query("update public.family_account_memberships set role='ADULT' where profile_id=$1",[INPUT.actorIds.A]);await assume(tx);await rpc(tx);}),fixed);
});
for(const [name,mutation,claims] of [
 ['missing session','',{}],['mismatched session','',{session_id:sessionId('B')}],
 ['revoked session',`delete from auth.sessions where id='${sessionId('A')}'`],
 ['expired session',`update auth.sessions set not_after=now()-interval '1 second' where id='${sessionId('A')}'`],
 ['banned account',`update auth.users set banned_until=now()+interval '1 day' where id='${INPUT.actorIds.A}'`],
 ['deleted account',`update auth.users set deleted_at=now() where id='${INPUT.actorIds.A}'`],
])test(name+' cannot read former-household history',async()=>{
 await assert.rejects(rollback(db,async tx=>{if(mutation)await tx.exec(mutation);await assume(tx,'A','authenticated',claims);await rpc(tx);}),fixed);
});
for(const role of ['anon','service_role'])test(role+' cannot call either projection function',async()=>{
 for(const name of ['public.export_my_former_household_invitations_v1','private.former_household_invitation_records_v1'])
  await assert.rejects(rollback(db,async tx=>{await assume(tx,'A',role);await tx.query('select '+name+'()');}),/permission denied/);
});
test('caller cannot supply a target account parameter',async()=>{
 await assert.rejects(rollback(db,async tx=>{await assume(tx);await tx.query('select public.export_my_former_household_invitations_v1($1::uuid)',[INPUT.actorIds.B]);}),/does not exist/);
});
for(const [name,change] of [
 ['missing own acceptance',"update public.family_invitations set accepted_at=null where id='"+uuid(101)+"'"],
 ['non-finite own issuance',"update public.family_invitations set created_at='infinity' where id='"+uuid(110)+"'"],
 ['acceptance before creation',"update public.family_invitations set accepted_at=created_at-interval '1 second' where id='"+uuid(101)+"'"],
])test(name+' fails without fabricating an action',async()=>{await assert.rejects(rollback(db,async tx=>{await tx.exec(change);await assume(tx);await rpc(tx);}),fixed);});
test('counterparty acceptance and revocation changes do not enter the requester projection',async()=>{
 const before=(await asActor('C'))[category];
 await rollback(db,async tx=>{
  await tx.query("update public.family_invitations set accepted_at='infinity',revoked_at=now(),expires_at=now() where id=$1",[uuid(104)]);
  await assume(tx,'C');assert.deepEqual((await rpc(tx))[category],before);
 });
});
test('functions have zero arguments, fixed search paths and restricted execution grants',async()=>{
 const fs=(await db.query("select n.nspname schema,p.prosecdef,p.provolatile,p.pronargs,p.proconfig,exists(select from aclexplode(p.proacl) a where a.grantee=0 and a.privilege_type='EXECUTE') public_execute from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname in ('export_my_former_household_invitations_v1','former_household_invitation_records_v1')")).rows;
 assert.equal(fs.length,2);for(const f of fs){assert.equal(f.prosecdef,f.schema==='private');assert.equal(f.provolatile,'s');assert.equal(f.pronargs,0);assert.deepEqual(f.proconfig,['search_path=""']);assert.equal(f.public_execute,false);}
});
test('history is available in a read-only transaction without row mutations',async()=>{
 await db.transaction(async tx=>{await tx.exec('SET TRANSACTION READ ONLY');await assume(tx,'C');assert.equal((await rpc(tx))[category].length,3);});
});
test('more than 1000 rows are returned completely without REST row truncation',async()=>{
 await rollback(db,async tx=>{
  const f=(await tx.query('select family_profile_id from public.family_account_memberships where profile_id=$1',[INPUT.actorIds.B])).rows[0].family_profile_id;
  await tx.query("insert into public.family_invitations(family_profile_id,created_by_profile_id,invite_code,created_at) select $1,$2,md5('more-'||g),$3 from generate_series(1,1005) g",[f,INPUT.actorIds.A,ISSUED]);
  await assume(tx);const r=await rpc(tx);assert.equal(r[category].length,1010);assert.equal(r.table_counts[category],1010);
 });
});
test('over 50000 attributed rows fail instead of returning partial history',async()=>{
 await assert.rejects(rollback(db,async tx=>{
  const f=(await tx.query('select family_profile_id from public.family_account_memberships where profile_id=$1',[INPUT.actorIds.B])).rows[0].family_profile_id;
  await tx.query("insert into public.family_invitations(family_profile_id,created_by_profile_id,invite_code,created_at) select $1,$2,md5('overflow-'||g),$3 from generate_series(1,50001) g",[f,INPUT.actorIds.A,ISSUED]);
  await assume(tx);await rpc(tx);
 }),fixed);
});
for(const [name,change,error] of [
 ['wrong target',"SET LOCAL solapath.staging_project='other';",'a17_former_household_staging_required'],
 ['wrong purpose',"SET LOCAL solapath.staging_purpose='other';",'a17_former_household_staging_required'],
 ['new invitation column','ALTER TABLE public.family_invitations ADD COLUMN private_note text;','a17_community_catalog_or_authority_drift'],
 ['raw invitation write grant','GRANT INSERT ON public.family_invitations TO authenticated;','a17_former_household_subject_write_privilege'],
 ['invitation column write grant','GRANT UPDATE(accepted_by_profile_id) ON public.family_invitations TO authenticated;','a17_former_household_subject_write_privilege'],
 ['public inherited invitation grant','GRANT INSERT(created_by_profile_id) ON public.family_invitations TO PUBLIC;','a17_community_catalog_or_authority_drift'],
 ['membership identity write grant','GRANT UPDATE(profile_id) ON public.family_account_memberships TO authenticated;','a17_former_household_subject_write_privilege'],
 ['household owner write grant','GRANT UPDATE(profile_id) ON public.family_profiles TO authenticated;','a17_former_household_subject_write_privilege'],
 ['active session',`INSERT INTO auth.sessions(id,user_id) VALUES('${sessionId('A')}','${INPUT.actorIds.A}');`,'a17_former_household_fixture_or_authority_mismatch'],
 ['release enabled','UPDATE billing_candidate.purchase_binding_config SET enabled=true;','a17_community_controls_not_off'],
 ['v6 function altered','CREATE OR REPLACE FUNCTION public.export_my_community_records_v1() RETURNS jsonb LANGUAGE sql AS $$SELECT null::jsonb$$;','a17_community_rpc_mismatch'],
 ['v6 overload','CREATE FUNCTION public.export_my_community_records_v1(x uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT null::jsonb$$;','a17_former_household_v6_overload'],
 ['new RPC collision','CREATE FUNCTION public.export_my_former_household_invitations_v1(x uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT null::jsonb$$;','a17_former_household_rpc_collision'],
])test(name+' blocks the guarded installation',async()=>{
 await assert.rejects(rollback(base,tx=>tx.exec(target+change+buildFormerHouseholdExportSchema().body)),e=>e.message===error);
});
test('existing inactive v6 app-role rows survive installation without gaining authority',async()=>{
 await rollback(base,async tx=>{
  await tx.query("insert into private.app_admins(profile_id,role,active) values($1,'APP_ADMIN',false)",[INPUT.actorIds.A]);
  await tx.exec(target+buildFormerHouseholdExportSchema().body);
  assert.equal((await tx.query('select active from private.app_admins where profile_id=$1',[INPUT.actorIds.A])).rows[0].active,false);
 });
});
