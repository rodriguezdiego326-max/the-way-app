import {test,before,beforeEach,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fixture,A,B,FA,FB,PRIVATE,id} from './data-export-fixture.mjs';
import {addPersonalRows} from './staging-export/personal/synthetic-fixture.mjs';
import {openCommunityFixture,actorQuery,startSyntheticSession,INPUT} from './staging-export/community/sql-fixture.mjs';
import {usePushSqlAdapter} from './staging-export/push/sql-fixture.mjs';
import {collectorFor} from './staging-export/community/collector.mjs';
let db,model,billingModel,state,api,payload,billing,calls,collect,readCommunity,oldCollect;
async function load(){
 const r=await build({stdin:{contents:"export * from './src/lib/dataExportCommunity.ts'; export {exportAccountDataWithBilling} from './src/lib/dataExportBilling.ts';",resolveDir:process.cwd()},tsconfig:'tsconfig.app.json',bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'offline-community',setup(b){
  b.onResolve({filter:/^@\/lib\/supabase$/},()=>({path:'supabase',namespace:'offline'}));
  b.onLoad({filter:/.*/,namespace:'offline'},()=>({contents:'export const supabase=globalThis.__exportApi;'}));
 }}]});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64')+'#'+Math.random());
}
before(async()=>{db=await openCommunityFixture();for(const a of ['A','B','C'])await startSyntheticSession(db,a);model=(await actorQuery(db,'A','select public.export_my_community_records_v1() result')).rows[0].result;billingModel=(await actorQuery(db,'A','select public.export_my_billing_records_v1() result')).rows[0].result;});
after(async()=>{await db?.close();});
beforeEach(async()=>{
 ({state,api}=fixture());addPersonalRows(state);calls=[];payload=structuredClone(model);payload.profile_id=A;
 const m=state.rows.family_account_memberships[0];payload.scope_memberships=[{id:m.id,family_profile_id:FA,role:'OWNER'}];payload.community_family_memberships[0].family_reference=FA;
 billing=structuredClone(billingModel);billing.profile_id=A;
 api.rpc=(name,args)=>({async abortSignal(signal){
  assert.deepEqual(args,{});assert.equal(signal.aborted,false);calls.push(name);
  if(name==='export_my_community_records_v1')return {data:payload,error:null};
  if(name==='export_my_billing_records_v1')return {data:billing,error:null};
  assert.equal(name,'export_my_push_records_v1');return {data:{schema_version:1,profile_id:A,table_counts:{push_devices:0,push_deliveries:0},push_devices:[],push_deliveries:[]},error:null};
 }});
 const m2=await load();collect=m2.exportAccountDataWithCommunity;readCommunity=m2.collectCommunityExport;oldCollect=m2.exportAccountDataWithBilling;
});
const blocked=async signal=>{await assert.rejects(()=>collect(A,signal),e=>e.message==='data_export_unavailable'&&e.cause===undefined&&!JSON.stringify(e).includes(PRIVATE));assert.equal(state.listenerCount(),0);};
test('68-category v6 collector checks own membership before and after all collection',async()=>{
 const out=await collect(A);assert.equal(out.export_manifest.schema_version,6);assert.equal(Object.keys(out.export_manifest.table_counts).length,68);
 assert.equal(out.export_manifest.community_scope,'requester_and_current_household_history_v1');assert.equal(state.authReads,5);
 assert.deepEqual(calls,['export_my_community_records_v1','export_my_billing_records_v1','export_my_push_records_v1']);
 assert.equal(state.queries.filter(q=>q.table==='family_account_memberships').length,4);assert.equal(state.listenerCount(),0);
 assert.ok(!JSON.stringify(out).includes('scope_memberships'));for(const k of Object.keys(payload.table_counts))assert.deepEqual(out[k],payload[k]);
});
test('installed v5 entry point keeps 62 categories and never asks for community data',async()=>{
 const out=await oldCollect(A);assert.equal(out.export_manifest.schema_version,5);assert.equal(Object.keys(out.export_manifest.table_counts).length,62);assert.ok(!calls.includes('export_my_community_records_v1'));
});
for(const [name,mutate] of [
 ['wrong subject',p=>p.profile_id=B],['wrong schema',p=>p.schema_version=6],['missing category',p=>delete p.community_sermons],
 ['wrong count',p=>p.table_counts.community_circles++],['extra count',p=>p.table_counts.secret=1],['extra envelope',p=>p.secret=PRIVATE],
 ['non-array rows',p=>p.community_circles={}],['null row',p=>p.community_circles[0]=null],
 ['invitation secret',p=>p.community_family_invitations[0].invite_code=PRIVATE],['counterparty identity',p=>p.community_family_invitations[0].accepted_by_profile_id=B],
 ['other role identity',p=>p.community_app_roles[0].profile_id=B],['unreviewed scalar field',p=>p.community_sermons[0].church_id=PRIVATE],
 ['missing scalar',p=>delete p.community_circles[0].name],['nested text',p=>p.community_circles[0].name={private:PRIVATE}],
 ['wrong role',p=>p.community_app_roles[0].role='SUPER_ADMIN'],['wrong invitation role',p=>p.community_family_invitations[0].participant_role='owner'],
 ['wrong boolean',p=>p.community_app_roles[0].active='true'],['invalid date',p=>p.community_sermons[0].date='2026-02-30T00:00:00Z'],
 ['invalid hour',p=>p.community_sermons[0].date='2026-12-12T24:00:00Z'],['infinite date',p=>p.community_sermons[0].date='infinity'],
 ['wrong family reference',p=>p.community_family_memberships[0].family_reference=FB],['duplicate membership',p=>p.scope_memberships.push(p.scope_memberships[0])],
 ['scope role mismatch',p=>p.scope_memberships[0].role='ADULT'],['scope row replacement',p=>p.scope_memberships[0].id=id(999)],
 ['scope secret',p=>p.scope_memberships[0].invite_code=PRIVATE],['scope absent',p=>delete p.scope_memberships],
 ['roster duplication',p=>{p.community_app_roles.push(p.community_app_roles[0]);p.table_counts.community_app_roles++;}],
])test(name+' rejects the complete v6 file',async()=>{mutate(payload);await blocked();assert.equal(calls.length,1);});
test('empty own role and absent household are explicit empty arrays',async()=>{
 state.rows.family_account_memberships=[];payload.scope_memberships=[];
 for(const k of ['community_app_roles','community_family_memberships','community_family_invitations']){payload[k]=[];payload.table_counts[k]=0;}
 const out=await collect(A);assert.deepEqual(out.community_family_memberships,[]);assert.deepEqual(out.family_profiles,[]);
});
test('no membership cannot be combined with stale invitation history',async()=>{
 state.rows.family_account_memberships=[];payload.scope_memberships=[];payload.community_family_memberships=[];payload.table_counts.community_family_memberships=0;await blocked();
});
test('community transport failure produces fixed error and removes listeners',async()=>{api.rpc=()=>({abortSignal:async()=>{throw Error(PRIVATE);}});await blocked();});
test('pre-abort makes no provider reads',async()=>{const c=new AbortController();c.abort();await blocked(c.signal);assert.equal(state.authReads,0);assert.equal(state.queries.length,0);});
test('abort while RPC is in flight discards its result',async()=>{const c=new AbortController();const old=api.rpc;api.rpc=(name,args)=>({abortSignal:async s=>{const r=await old(name,args).abortSignal(s);c.abort();return r;}});await blocked(c.signal);});
test('account switch away and back invalidates collected community records',async()=>{const old=api.rpc;api.rpc=(name,args)=>({abortSignal:async s=>{const r=await old(name,args).abortSignal(s);state.emitAuth(B);state.emitAuth(A);return r;}});await blocked();});
test('revocation between community RPC and v5 collection cannot leak the old household',async()=>{const old=api.rpc;api.rpc=(name,args)=>({abortSignal:async s=>{const r=await old(name,args).abortSignal(s);if(name==='export_my_community_records_v1')state.rows.family_account_memberships=[];return r;}});await blocked();});
test('revocation during existing personal collection discards all components',async()=>{state.onQuery=(q,r)=>{if(q.table==='family_members')state.rows.family_account_memberships=[];return r;};await blocked();});
test('membership replaced after v5 final read is detected by outer final read',async()=>{let n=0;state.onQuery=(q,r)=>{if(q.table==='family_account_memberships'&&++n===3)state.rows.family_account_memberships[0]={...state.rows.family_account_memberships[0],id:id(990)};return r;};await blocked();});
test('same household role changed after v5 final read is rejected',async()=>{let n=0;state.onQuery=(q,r)=>{if(q.table==='family_account_memberships'&&++n===3)state.rows.family_account_memberships[0]={...state.rows.family_account_memberships[0],role:'ADULT'};return r;};await blocked();});
test('final Auth denial rejects collected export',async()=>{state.onUser=()=>({data:{user:state.authReads<5?{id:A}:null},error:null});await blocked();});
test('scope read must have exact non-truncated count',async()=>{state.onQuery=(q,r)=>q.table==='family_account_memberships'?{...r,count:2}:r;await blocked();assert.equal(calls.length,0);});
test('combined row cap includes four membership reads and v5 records',async()=>{
 payload.community_circles=Array.from({length:49992},()=>({...payload.community_circles[0]}));payload.table_counts.community_circles=49992;
 assert.equal((await readCommunity(A,new AbortController().signal)).rows,50000);await blocked();
});
test('combined UTF-8 file cap includes all components',async()=>{
 state.rows.memories[0].content='x'.repeat(25*1024*1024-60000);payload.community_circles[0].description='界'.repeat(30000);
 await oldCollect(A);await blocked();
});
test('caller-specified smaller budget is respected',async()=>{await assert.rejects(()=>readCommunity(A,new AbortController().signal,1,100),/data_export_unavailable/);});
test('actual PostgreSQL, source collector adapter and all three accounts agree',async()=>{
 for(const label of ['A','B','C']){
  const adapter=usePushSqlAdapter(db,label),old=adapter.api.rpc;
  adapter.api.rpc=(name,args)=>['export_my_community_records_v1','export_my_billing_records_v1'].includes(name)?{async abortSignal(signal){assert.equal(signal.aborted,false);assert.deepEqual(args,{});return {data:(await actorQuery(db,label,'select public.'+name+'() result')).rows[0].result,error:null};}}:old(name,args);
  const out=await collectorFor(adapter.api)(INPUT.actorIds[label]);
  assert.equal(Object.keys(out.export_manifest.table_counts).length,68);assert.deepEqual(out.community_circles.map(r=>r.name),[label+'_OWN_CIRCLE']);
  assert.equal(out.community_app_roles.length,label==='C'?0:1);assert.equal(out.community_family_memberships[0].role,label==='C'?'ADULT':'OWNER');
 }
});
