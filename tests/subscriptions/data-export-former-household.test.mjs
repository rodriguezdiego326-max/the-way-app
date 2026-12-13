import {test,before,beforeEach,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fixture,A,B,FA,FB,PRIVATE,id} from './data-export-fixture.mjs';
import {addPersonalRows} from './staging-export/personal/synthetic-fixture.mjs';
import {openFormerHouseholdFixture,actorQuery,startSyntheticSession,INPUT} from './staging-export/former-household/sql-fixture.mjs';
import {usePushSqlAdapter} from './staging-export/push/sql-fixture.mjs';
import {collectorFor} from './staging-export/former-household/collector.mjs';
let db,historyModel,communityModel,billingModel,state,api,history,community,billing,calls,collect,readHistory,oldCollect;
const category='former_household_invitation_history';
async function load(){
 const r=await build({stdin:{contents:"export * from './src/lib/dataExportFormerHousehold.ts'; export {exportAccountDataWithCommunity} from './src/lib/dataExportCommunity.ts';",resolveDir:process.cwd()},tsconfig:'tsconfig.app.json',bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'offline-former-household',setup(b){
  b.onResolve({filter:/^@\/lib\/supabase$/},()=>({path:'supabase',namespace:'offline'}));
  b.onLoad({filter:/.*/,namespace:'offline'},()=>({contents:'export const supabase=globalThis.__exportApi;'}));
 }}]});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64')+'#'+Math.random());
}
before(async()=>{
 db=await openFormerHouseholdFixture();for(const a of ['A','B','C'])await startSyntheticSession(db,a);
 const get=async name=>(await actorQuery(db,'A','select public.'+name+'() result')).rows[0].result;
 historyModel=await get('export_my_former_household_invitations_v1');
 communityModel=await get('export_my_community_records_v1');billingModel=await get('export_my_billing_records_v1');
});
after(async()=>{await db?.close();});
beforeEach(async()=>{
 ({state,api}=fixture());addPersonalRows(state);calls=[];
 // The generic fixture retains extra raw fields; this select returns only its four requested columns.
 state.rows.family_account_memberships=state.rows.family_account_memberships.map(({id,profile_id,family_profile_id,role})=>({id,profile_id,family_profile_id,role}));
 const membership=state.rows.family_account_memberships[0],scope=[{id:membership.id,family_profile_id:FA,role:'OWNER'}];
 history=structuredClone(historyModel);history.profile_id=A;history.scope_memberships=structuredClone(scope);
 community=structuredClone(communityModel);community.profile_id=A;community.scope_memberships=structuredClone(scope);
 community.community_family_memberships[0].family_reference=FA;
 billing=structuredClone(billingModel);billing.profile_id=A;
 api.rpc=(name,args)=>({async abortSignal(signal){
  assert.deepEqual(args,{});assert.equal(signal.aborted,false);calls.push(name);
  if(name==='export_my_former_household_invitations_v1')return {data:history,error:null};
  if(name==='export_my_community_records_v1')return {data:community,error:null};
  if(name==='export_my_billing_records_v1')return {data:billing,error:null};
  assert.equal(name,'export_my_push_records_v1');
  return {data:{schema_version:1,profile_id:A,table_counts:{push_devices:0,push_deliveries:0},push_devices:[],push_deliveries:[]},error:null};
 }});
 const m=await load();collect=m.exportAccountDataWithFormerHousehold;readHistory=m.collectFormerHouseholdInvitations;oldCollect=m.exportAccountDataWithCommunity;
});
const blocked=async signal=>{await assert.rejects(()=>collect(A,signal),e=>e.message==='data_export_unavailable'&&e.cause===undefined&&!JSON.stringify(e).includes(PRIVATE));assert.equal(state.listenerCount(),0);};
test('v7 combines 69 categories while binding all six membership reads to the same scope',async()=>{
 const r=await collect(A);assert.equal(r.export_manifest.schema_version,7);assert.equal(Object.keys(r.export_manifest.table_counts).length,69);
 assert.equal(r.export_manifest.community_scope,'requester_and_current_household_history_v1');
 assert.equal(r.export_manifest.former_household_scope,'requester_own_invitation_actions_outside_current_household_v1');
 assert.deepEqual(r[category],history[category]);assert.equal(r.export_manifest.table_counts[category],5);
 assert.deepEqual(calls,['export_my_former_household_invitations_v1','export_my_community_records_v1','export_my_billing_records_v1','export_my_push_records_v1']);
 assert.equal(state.authReads,7);assert.equal(state.queries.filter(q=>q.table==='family_account_memberships').length,6);assert.equal(state.listenerCount(),0);
 assert.ok(!JSON.stringify(r).includes('scope_memberships'));assert.ok(!JSON.stringify(r[category]).includes(PRIVATE));
});
test('the qualified v6 collector still emits 68 categories and never calls the new RPC',async()=>{
 const r=await oldCollect(A);assert.equal(r.export_manifest.schema_version,6);assert.equal(Object.keys(r.export_manifest.table_counts).length,68);
 assert.equal(r[category],undefined);assert.ok(!calls.includes('export_my_former_household_invitations_v1'));
});
for(const [name,mutate] of [
 ['wrong account',p=>p.profile_id=B],['wrong envelope version',p=>p.schema_version=7],['missing rows',p=>delete p[category]],
 ['incorrect count',p=>p.table_counts[category]++],['fractional count',p=>p.table_counts[category]=1.5],
 ['extra count key',p=>p.table_counts.other=0],['extra envelope data',p=>p.internal_payload=PRIVATE],
 ['array instead of counts',p=>p.table_counts=[]],['non-array rows',p=>p[category]={}],['null row',p=>p[category][0]=null],
 ['code disclosure',p=>p[category][0].invite_code=PRIVATE],['counterparty disclosure',p=>p[category][0].accepted_by_profile_id=B],
 ['household disclosure',p=>p[category][0].family_reference=FB],['revocation disclosure',p=>p[category][0].revoked_at='2026-12-12T00:00:00Z'],
 ['expiry disclosure',p=>p[category][0].expires_at='2026-12-12T00:00:00Z'],['row id disclosure',p=>p[category][0].id=id(99)],
 ['invalid role',p=>p[category][0].participant_role='owner'],['missing own issue date',p=>p[category][0].issued_at=null],
 ['issuer receives peer acceptance',p=>p[category][0].accepted_at='2026-12-12T01:00:00Z'],
 ['acceptor receives peer issue date',p=>p[category][1].issued_at='2026-12-10T00:00:00Z'],
 ['acceptor missing own date',p=>p[category][1].accepted_at=null],['both missing issuance',p=>p[category][2].issued_at=null],
 ['both missing acceptance',p=>p[category][2].accepted_at=null],['both reversed dates',p=>p[category][2].accepted_at='2026-12-09T00:00:00Z'],
 ['impossible date',p=>p[category][0].issued_at='2026-02-30T00:00:00Z'],['invalid time',p=>p[category][0].issued_at='2026-12-10T24:00:00Z'],
 ['non-finite date',p=>p[category][0].issued_at='infinity'],['nested action data',p=>p[category][0].issued_at={private:PRIVATE}],
 ['duplicate scope',p=>p.scope_memberships.push(p.scope_memberships[0])],['mismatched scope id',p=>p.scope_memberships[0].id=id(999)],
 ['mismatched household',p=>p.scope_memberships[0].family_profile_id=FB],['mismatched role',p=>p.scope_memberships[0].role='ADULT'],
 ['scope secret',p=>p.scope_memberships[0].invite_code=PRIVATE],['missing scope',p=>delete p.scope_memberships],
])test(name+' rejects the entire v7 export',async()=>{mutate(history);await blocked();assert.equal(calls.length,1);});
test('an explicit empty former-household history is valid',async()=>{
 history[category]=[];history.table_counts[category]=0;
 const r=await collect(A);assert.deepEqual(r[category],[]);assert.equal(r.export_manifest.table_counts[category],0);
});
test('no current membership still permits own former actions and no current-household data',async()=>{
 state.rows.family_account_memberships=[];history.scope_memberships=[];community.scope_memberships=[];
 for(const key of ['community_family_memberships','community_family_invitations']){community[key]=[];community.table_counts[key]=0;}
 const r=await collect(A);assert.deepEqual(r[category],history[category]);assert.deepEqual(r.family_profiles,[]);assert.deepEqual(r.family_members,[]);
});
test('provider diagnostic is hidden and every Auth listener is removed on failure',async()=>{
 api.rpc=()=>({abortSignal:async()=>{throw Error(PRIVATE);}});await blocked();
});
test('returned RPC error cannot accompany a successful partial export',async()=>{
 const old=api.rpc;api.rpc=(name,args)=>({abortSignal:async signal=>({...await old(name,args).abortSignal(signal),error:{message:PRIVATE}})});await blocked();
});
test('pre-abort performs no reads or subscriptions',async()=>{
 const c=new AbortController();c.abort();await blocked(c.signal);assert.equal(state.authReads,0);assert.equal(state.queries.length,0);assert.equal(state.subscriptions,0);
});
test('aborting while former-history RPC is pending discards the response',async()=>{
 const c=new AbortController(),old=api.rpc;api.rpc=(name,args)=>({abortSignal:async signal=>{const r=await old(name,args).abortSignal(signal);c.abort();return r;}});
 await blocked(c.signal);
});
test('switching away and back during former-history collection invalidates the whole file',async()=>{
 const old=api.rpc;api.rpc=(name,args)=>({abortSignal:async signal=>{const r=await old(name,args).abortSignal(signal);state.emitAuth(B);state.emitAuth(A);return r;}});
 await blocked();
});
test('membership replacement between former-history and v6 collection is caught even when v6 is internally consistent',async()=>{
 const old=api.rpc;api.rpc=(name,args)=>({abortSignal:async signal=>{
  const r=await old(name,args).abortSignal(signal);
  if(name==='export_my_former_household_invitations_v1'){
   state.rows.family_account_memberships[0]={...state.rows.family_account_memberships[0],id:id(990)};
   community.scope_memberships[0].id=id(990);
  }
  return r;
 }});await blocked();
});
test('membership revoked during nested collection discards all categories',async()=>{
 state.onQuery=(q,r)=>{if(q.table==='family_members')state.rows.family_account_memberships=[];return r;};await blocked();
});
test('membership replacement after v6 final read is detected by the v7 final read',async()=>{
 let n=0;state.onQuery=(q,r)=>{if(q.table==='family_account_memberships'&&++n===5)state.rows.family_account_memberships[0]={...state.rows.family_account_memberships[0],id:id(990)};return r;};await blocked();
});
test('final Auth denial discards the assembled categories',async()=>{
 state.onUser=()=>({data:{user:state.authReads<7?{id:A}:null},error:null});await blocked();
});
test('membership query requires an exact count and exact selected columns',async()=>{
 state.onQuery=(q,r)=>q.table==='family_account_memberships'?{...r,count:2}:r;await blocked();assert.equal(calls.length,0);
});
test('unrequested private data in the membership response is rejected',async()=>{
 state.rows.family_account_memberships[0].invite_code=PRIVATE;await blocked();assert.equal(calls.length,0);
});
test('combined 50000-row budget includes unchanged v6 rows and all six membership reads',async()=>{
 const base=await oldCollect(A),baseRows=Object.values(base.export_manifest.table_counts).reduce((n,v)=>n+v,0);
 const n=50000-baseRows-6+1;
 history[category]=Array.from({length:n},()=>({...history[category][0]}));history.table_counts[category]=n;
 assert.equal((await readHistory(A,new AbortController().signal)).rows,n);await blocked();
});
test('combined UTF-8 cap rejects the whole file when individually valid components exceed the cap',async()=>{
 state.rows.memories[0].content='x'.repeat(25*1024*1024-150000);
 history[category]=Array.from({length:2000},()=>({...history[category][0]}));history.table_counts[category]=2000;
 await oldCollect(A);await blocked();
});
test('smaller row and byte budgets and invalid limits fail closed',async()=>{
 for(const [rows,bytes] of [[1,100],[50001,1000000],[1.5,1000000],[50000,NaN],[50000,-1]]){
  await assert.rejects(()=>readHistory(A,new AbortController().signal,rows,bytes),/data_export_unavailable/);
 }
});
test('actual SQL and actual v7 source agree for all three independently authenticated synthetic actors',async()=>{
 for(const label of ['A','B','C']){
  const adapter=usePushSqlAdapter(db,label),old=adapter.api.rpc;
  adapter.api.rpc=(name,args)=>['export_my_former_household_invitations_v1','export_my_community_records_v1','export_my_billing_records_v1'].includes(name)?
   {async abortSignal(signal){assert.equal(signal.aborted,false);assert.deepEqual(args,{});return {data:(await actorQuery(db,label,'select public.'+name+'() result')).rows[0].result,error:null};}}:old(name,args);
  const r=await collectorFor(adapter.api)(INPUT.actorIds[label]);
  assert.equal(r.export_manifest.schema_version,7);assert.equal(Object.keys(r.export_manifest.table_counts).length,69);
  assert.equal(r[category].length,label==='A'?5:3);
  assert.ok(!JSON.stringify(r[category]).includes(INPUT.actorIds[label]));
 }
});
