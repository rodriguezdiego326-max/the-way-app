import {test,before,beforeEach,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fixture,A,B,PRIVATE} from './data-export-fixture.mjs';
import {addPersonalRows} from './staging-export/personal/synthetic-fixture.mjs';
import {openBillingFixture,startSyntheticSession,actorQuery,INPUT} from './staging-export/billing/sql-fixture.mjs';
import {usePushSqlAdapter} from './staging-export/push/sql-fixture.mjs';
let db,model,state,api,payload,collect,collectBilling,calls;
async function load(){
 const r=await build({stdin:{contents:"export * from './src/lib/dataExportBilling.ts'; export {exportAccountDataWithPush} from './src/lib/dataExport.ts';",resolveDir:process.cwd()},tsconfig:'tsconfig.app.json',bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'offline-billing',setup(b){
  b.onResolve({filter:/^@\/lib\/supabase$/},()=>({path:'supabase',namespace:'offline'}));
  b.onLoad({filter:/.*/,namespace:'offline'},()=>({contents:'export const supabase=globalThis.__exportApi;'}));
 }}]});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64')+'#'+Math.random());
}
before(async()=>{db=await openBillingFixture();for(const label of ['A','B','C'])await startSyntheticSession(db,label);model=(await actorQuery(db,'A','select public.export_my_billing_records_v1() result')).rows[0].result;});
after(async()=>{await db?.close();});
beforeEach(async()=>{
 ({state,api}=fixture());addPersonalRows(state);calls=[];payload=structuredClone(model);payload.profile_id=A;
 api.rpc=(name,args)=>({async abortSignal(signal){calls.push({name,args,signal});
  assert.deepEqual(args,{});assert.equal(signal.aborted,false);
  if(name==='export_my_billing_records_v1')return{data:payload,error:null};
  assert.equal(name,'export_my_push_records_v1');return{data:{schema_version:1,profile_id:A,table_counts:{push_devices:0,push_deliveries:0},push_devices:[],push_deliveries:[]},error:null};
 }});
 const m=await load();collect=m.exportAccountDataWithBilling;collectBilling=m.collectBillingExport;
});
const blocked=async signal=>{await assert.rejects(()=>collect(A,signal),e=>e.message==='data_export_unavailable'&&e.cause===undefined&&!JSON.stringify(e).includes(PRIVATE));assert.equal(state.listenerCount(),0);};
test('candidate combines 62 categories and 46 billing fields using two argument-free RPCs',async()=>{
 const out=await collect(A);assert.equal(out.export_manifest.schema_version,5);assert.equal(Object.keys(out.export_manifest.table_counts).length,62);
 assert.equal(out.export_manifest.billing_scope,'requester_billing_history_v1');
 assert.deepEqual(calls.map(c=>c.name),['export_my_billing_records_v1','export_my_push_records_v1']);
 assert.equal(state.authReads,3);assert.equal(state.listenerCount(),0);
 for(const category of Object.keys(model.table_counts))assert.deepEqual(out[category],model[category]);
});
test('existing v4 entry point keeps its 50-category contract and never requests billing',async()=>{
 const out=await(await load()).exportAccountDataWithPush(A);assert.equal(out.export_manifest.schema_version,4);assert.equal(Object.keys(out.export_manifest.table_counts).length,50);assert.deepEqual(calls.map(c=>c.name),['export_my_push_records_v1']);
});
for(const [name,mutate] of [
 ['wrong requester',p=>{p.profile_id=B;}],['wrong schema',p=>{p.schema_version=2;}],
 ['missing category',p=>{delete p.billing_observations;}],['missing count',p=>{delete p.table_counts.billing_notifications;}],
 ['truncation',p=>{p.table_counts.billing_notifications=2;}],['extra envelope secret',p=>{p.secret=PRIVATE;}],
 ['extra count',p=>{p.table_counts.secret=1;}],['non-array category',p=>{p.billing_refresh_jobs={};}],
 ['null row',p=>{p.billing_notifications[0]=null;}],['reviewer disclosure',p=>{p.billing_adult_review_audit[0].reviewer_id=B;}],
 ['signed payload disclosure',p=>{p.billing_observations[0].signedPayload=PRIVATE;}],['lease disclosure',p=>{p.billing_refresh_jobs[0].lease_token=PRIVATE;}],
 ['foreign identity disclosure',p=>{p.billing_family_seats[0].recipient_id=B;}],
 ['Sandbox collision',p=>{p.billing_notifications[0].environment='Sandbox';}],
 ['invalid transaction reference',p=>{p.billing_observations[0].transaction_id=PRIVATE;}],
 ['invalid enum',p=>{p.billing_adult_review_audit[0].action=PRIVATE;}],
 ['zero usage',p=>{p.billing_daily_usage[0].used=0;}],['fractional usage',p=>{p.billing_daily_usage[0].used=1.5;}],
 ['invalid calendar date',p=>{p.billing_daily_usage[0].day_utc='2026-02-30';}],
 ['infinite timestamp',p=>{p.billing_observations[0].expires_at='infinity';}],
 ['nested scalar',p=>{p.billing_observations[0].eligible={secret:PRIVATE};}],
 ['missing field',p=>{delete p.billing_family_seats[0].accepted_at;}],
])test(name+' rejects the complete export',async()=>{mutate(payload);await blocked();assert.equal(state.queries.length,0);});
test('empty history is explicit, not a missing-data success',async()=>{
 for(const category of Object.keys(payload.table_counts)){payload[category]=[];payload.table_counts[category]=0;}
 const out=await collect(A);for(const category of Object.keys(payload.table_counts))assert.deepEqual(out[category],[]);
});
test('provider exceptions never escape as export diagnostics',async()=>{
 api.rpc=()=>({abortSignal:async()=>{throw Error(PRIVATE);}});await blocked();
});
test('pre-aborted export makes no Auth or data calls',async()=>{
 const c=new AbortController();c.abort();await blocked(c.signal);assert.equal(state.authReads,0);assert.equal(calls.length,0);
});
test('account switch away and back during billing invalidates the whole export',async()=>{
 api.rpc=()=>({abortSignal:async()=>{state.emitAuth(B);state.emitAuth(A);return{data:payload,error:null};}});await blocked();assert.equal(state.queries.length,0);
});
test('caller abort during billing invalidates the whole export',async()=>{
 const c=new AbortController();api.rpc=()=>({abortSignal:async()=>{c.abort();return{data:payload,error:null};}});await blocked(c.signal);
});
test('final Auth denial discards already collected billing history',async()=>{
 state.onUser=()=>({data:{user:state.authReads<3?{id:A}:null},error:null});await blocked();
});
test('membership revoked during personal collection discards billing and shared records',async()=>{
 state.onQuery=(q,r)=>{if(q.table==='family_members')state.rows.family_account_memberships=[];return r;};await blocked();
});
test('revocation before personal collection never includes the former household',async()=>{
 const old=api.rpc;api.rpc=(name,args)=>{if(name==='export_my_billing_records_v1')state.rows.family_account_memberships=[];return old(name,args);};
 const out=await collect(A);assert.deepEqual(out.family_profiles,[]);assert.deepEqual(out.family_prayers,[]);
});
test('combined row limit includes billing, personal records and both membership reads',async()=>{
 payload.billing_daily_usage=Array.from({length:49950},()=>({...payload.billing_daily_usage[0]}));payload.table_counts.billing_daily_usage=49950;await blocked();
});
test('combined serialized file limit includes billing and existing data',async()=>{
 state.rows.memories[0].content='x'.repeat(25*1024*1024-50000);
 payload.billing_daily_usage=Array.from({length:1000},()=>({...payload.billing_daily_usage[0]}));payload.table_counts.billing_daily_usage=1000;
 await(await load()).exportAccountDataWithPush(A);await blocked();
});
test('the billing reader respects a smaller caller budget',async()=>{
 await assert.rejects(()=>collectBilling(A,new AbortController().signal,1,100),/data_export_unavailable/);
});
test('actual SQL and actual v5 collector agree for all three synthetic accounts',async()=>{
 for(const [i,label] of ['A','B','C'].entries()){
  const adapter=usePushSqlAdapter(db,label),old=adapter.api.rpc;
  adapter.api.rpc=(name,args)=>name==='export_my_billing_records_v1'?{async abortSignal(signal){assert.equal(signal.aborted,false);assert.deepEqual(args,{});return{data:(await actorQuery(db,label,'select public.export_my_billing_records_v1() result')).rows[0].result,error:null};}}:old(name,args);
  const out=await(await load()).exportAccountDataWithBilling(INPUT.actorIds[label]);
  assert.equal(Object.keys(out.export_manifest.table_counts).length,62);assert.equal(out.billing_daily_usage[0].used,i+1);
  assert.equal(out.billing_notifications.length,1);assert.equal(out.billing_notifications[0].transaction_id,String(800001+i));
 }
});
