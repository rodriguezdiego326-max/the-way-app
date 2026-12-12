import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,loadExporter,id,A,B,FB,PRIVATE} from './data-export-fixture.mjs';
import {openFixture} from './isolated-ledger-fixture.mjs';
import {buildExportSchema} from '../../scripts/assemble-staging-export-schema.mjs';
import {actors,seedExportFixture,sqlExportAdapter,asActor,recordId} from './staging-export/sql-fixture.mjs';
let state,collect;
const C=id(3);
beforeEach(async()=>{({state}=fixture());({exportUserDataWithSharedHouseholds:collect}=await loadExporter());});
async function blocked(){
 await assert.rejects(()=>collect(A),e=>e.message==='data_export_unavailable'&&e.cause===undefined);
 assert.equal(state.listenerCount(),0);
}
function adult(){
 state.rows.family_account_memberships[0].role='ADULT';
 state.rows.family_account_memberships[0].family_profile_id=FB;
}
test('v2 exports an adult member household through self membership without another adults personal records',async()=>{
 adult();const r=await collect(A);
 assert.equal(r.export_manifest.schema_version,2);
 assert.equal(r.export_manifest.household_scope,'current_owner_or_adult_membership');
 assert.equal(r.profile[0].display_name,'Own profile');
 for(const table of ['family_profiles','family_members','family_walks','family_prayers']){
  assert.equal(r[table].length,1);assert.equal(r[table][0].id,table==='family_profiles'?FB:id(11));
 }
 for(const table of ['memories','prayers','ask_messages','reach_people'])assert.equal(r[table][0].id,id(10));
 assert.equal(state.queries.filter(q=>q.table==='family_account_memberships').length,2);
 assert.ok(state.queries.filter(q=>q.table==='family_account_memberships').every(q=>q.value===A&&q.column==='profile_id'));
 for(const field of ['family_account_memberships','invited_by_profile_id','invite_code','profile_id','user_id'])assert.ok(!JSON.stringify(r).includes('"'+field+'"'));
 assert.ok(!JSON.stringify(r).includes(PRIVATE));
});
test('owner retains the same allowlisted values and 20 category counts with a distinct v2 manifest',async()=>{
 const {exportUserData}=await loadExporter();const old=await exportUserData(A),next=await collect(A);
 for(const key of Object.keys(old).filter(k=>!['export_manifest','exported_at'].includes(k)))assert.deepEqual(next[key],old[key]);
 assert.deepEqual(next.export_manifest.table_counts,old.export_manifest.table_counts);
 assert.equal(old.export_manifest.schema_version,1);assert.ok(!Object.hasOwn(old.export_manifest,'household_scope'));
});
test('no current membership exports no Family content even if an owned household row remains',async()=>{
 state.rows.family_account_memberships=[];
 const r=await collect(A);for(const table of ['family_profiles','family_members','family_walks','family_prayers'])assert.deepEqual(r[table],[]);
 assert.ok(!state.queries.some(q=>q.table==='family_profiles'));
});
for(const [name,patch] of [
 ['unknown role',{role:'ADMIN'}],['missing role',{role:undefined}],['nontext role',{role:{}}],
 ['invalid household',{family_profile_id:'invalid'}],['wrong self filter',{profile_id:B}],
 ['stale ownership',{role:'ADULT'}],['wrong owner',{family_profile_id:FB}],
])test(name+' blocks the complete v2 result',async()=>{
 Object.assign(state.rows.family_account_memberships[0],patch);
 if(name==='wrong self filter')state.onQuery=(q,r)=>q.table==='family_account_memberships'?{...r,data:[state.rows.family_account_memberships[0]],count:1}:undefined;
 await blocked();
});
test('duplicate household membership never duplicates another persons records',async()=>{
 state.rows.family_account_memberships.push({...state.rows.family_account_memberships[0],id:id(999)});await blocked();
});
test('membership without a visible family profile fails closed',async()=>{state.rows.family_profiles=[];await blocked();});
for(const table of ['family_account_memberships','family_profiles','family_members','family_walks','family_prayers'])test('shared '+table+' failure publishes no partial file',async()=>{
 adult();state.onQuery=q=>q.table===table?{data:null,count:null,error:{message:PRIVATE}}:undefined;await blocked();
});
for(const mutation of ['remove','role','household','membership_id'])test('final membership '+mutation+' change invalidates already collected rows',async()=>{
 let reads=0;state.onQuery=(q,r)=>{
  if(q.table!=='family_account_memberships'||++reads!==2)return;
  if(mutation==='remove')return {...r,data:[],count:0};
  const change=mutation==='role'?{role:'ADULT'}:mutation==='household'?{family_profile_id:FB}:{id:id(990)};
  return {...r,data:[{...r.data[0],...change}]};
 };await blocked();
 assert.ok(state.queries.some(q=>q.table==='family_prayers'));
});
test('membership reread network failure blocks publication',async()=>{
 let reads=0;state.onQuery=q=>{if(q.table==='family_account_memberships'&&++reads===2)throw Error(PRIVATE);};await blocked();
});
test('shared account switch away and back cannot revive a prepared export',async()=>{
 adult();state.onQuery=q=>{if(q.table==='family_walks'){state.emitAuth(B);state.emitAuth(A);}};await blocked();
});
test('membership and family page limits remain enforced',async()=>{
 state.pageCap=1;
 state.rows.family_account_memberships.push({id:id(999),profile_id:A,family_profile_id:id(700),role:'ADULT'});
 state.rows.family_profiles.push({id:id(700),profile_id:C});
 state.rows.family_members.push({id:id(800),family_profile_id:id(700),nickname:'Shared'});
 const r=await collect(A);assert.equal(r.family_profiles.length,2);assert.equal(r.family_members.length,2);
 assert.equal(state.queries.filter(q=>q.table==='family_account_memberships').length,4);
});
test('v2 real local SQL RLS includes C shared family, excludes B and blocks revocation without grants changes',async()=>{
 const db=await openFixture();
 try{
  await db.exec("SET solapath.staging_project='axlfbhiedcrefyffmfvs';SET solapath.staging_purpose='a17-export-v1';");
  await db.exec(buildExportSchema().sql);await seedExportFixture(db);
  const [a,b,c]=actors;
  sqlExportAdapter(db,c);const {exportUserDataWithSharedHouseholds:sqlCollect}=await loadExporter();
  const result=await sqlCollect(c);
  for(const table of ['family_profiles','family_members','family_walks','family_prayers']){
   assert.equal(result[table].length,1);assert.equal(result[table][0].id,recordId(table,a));
  }
  assert.equal(result.memories.length,1);assert.equal(Object.values(result.export_manifest.table_counts).reduce((n,x)=>n+x,0),20);
  for(const table of ['family_profiles','family_members','family_walks','family_prayers']){
   const foreign=await asActor(db,c,tx=>tx.query(`select id from public.${table} where id=$1`,[recordId(table,b)]));
   assert.equal(foreign.rows.length,0);
  }
  // Mutation is ONLY inside the in-memory database, never a hosted fixture.
  await db.query('delete from public.family_account_memberships where profile_id=$1',[c]);
  const revoked=await sqlCollect(c);assert.deepEqual(revoked.family_profiles,[]);assert.deepEqual(revoked.family_members,[]);
 }finally{await db.close();}
});
