import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {fixture,A,B} from './data-export-fixture.mjs';
import {addPersonalRows} from './staging-export/personal/synthetic-fixture.mjs';
import {openPushFixture,startSyntheticSession,INPUT,usePushSqlAdapter,secret,stamp} from './staging-export/push/sql-fixture.mjs';
import {staticConstant} from '../../scripts/verify-a17-coverage.mjs';
const contract=JSON.parse(readFileSync('tests/subscriptions/staging-export/push/projection-contract.json'));
let state,api,collect,payload,calls;
export async function loadPushExporter(){
 const bundle=await build({stdin:{contents:"export {exportAccountDataWithPush,exportPersonalAccountData} from './src/lib/dataExport.ts';",resolveDir:process.cwd()},tsconfig:'tsconfig.app.json',bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'offline-push',setup(b){
  b.onResolve({filter:/^@\/lib\/supabase$/},()=>({path:'supabase',namespace:'offline'}));
  b.onLoad({filter:/.*/,namespace:'offline'},()=>({contents:'export const supabase=globalThis.__exportApi;'}));
 }}]});
 return import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64')+'#'+Math.random());
}
beforeEach(async()=>{
 ({state,api}=fixture());addPersonalRows(state);calls=[];
 payload={schema_version:1,profile_id:A,table_counts:{push_devices:1,push_deliveries:1},
  push_devices:[{platform:'ios',environment:'production',enabled:true,app_build:296,created_at:stamp,updated_at:stamp,last_registered_at:stamp,invalidated_at:null}],
  push_deliveries:[{status:'sent',attempt_count:1,last_attempt_at:null,created_at:stamp,updated_at:stamp}]};
 api.rpc=(name,args)=>({async abortSignal(signal){calls.push({name,args,signal});return {data:payload,error:null};}});
 ({exportAccountDataWithPush:collect}=await loadPushExporter());
});
const blocked=async(signal)=>{await assert.rejects(()=>collect(A,signal),e=>e.message==='data_export_unavailable'&&e.cause===undefined&&!JSON.stringify(e).includes(secret));assert.equal(state.listenerCount(),0);};

test('two new projections exactly match an independent 13-field contract',()=>{
 const fields=staticConstant(readFileSync('src/lib/dataExportPush.ts','utf8'),'PUSH_EXPORT_FIELDS');
 assert.deepEqual(fields,contract.categories);assert.equal(Object.values(fields).flatMap(Object.keys).length,13);
 for(const spec of Object.values(fields))for(const excluded of contract.excludedFields)assert.ok(!Object.hasOwn(spec,excluded));
});
test('v4 includes all 50 categories and performs one argument-free RPC inside the Auth guard',async()=>{
 const out=await collect(A);assert.equal(out.export_manifest.schema_version,4);
 assert.equal(out.export_manifest.push_scope,contract.scope);assert.equal(Object.keys(out.export_manifest.table_counts).length,50);
 assert.deepEqual(out.push_devices,payload.push_devices);assert.deepEqual(out.push_deliveries,payload.push_deliveries);
 assert.equal(state.authReads,2);assert.equal(state.listenerCount(),0);assert.equal(calls.length,1);
 assert.equal(calls[0].name,contract.rpc);assert.deepEqual(calls[0].args,{});assert.equal(calls[0].signal.aborted,false);
});
test('v3 still returns exactly 48 categories and never calls the RPC',async()=>{
 const {exportPersonalAccountData}=await loadPushExporter();const out=await exportPersonalAccountData(A);
 assert.equal(Object.keys(out.export_manifest.table_counts).length,48);assert.equal(calls.length,0);assert.equal(out.push_devices,undefined);
});
test('empty push history is explicit and complete',async()=>{
 for(const table of Object.keys(contract.categories)){payload[table]=[];payload.table_counts[table]=0;}
 const out=await collect(A);assert.deepEqual(out.push_devices,[]);assert.deepEqual(out.push_deliveries,[]);
});
test('nullable registration build and timestamps are preserved',async()=>{
 payload.push_devices[0].app_build=null;payload.push_devices[0].invalidated_at=stamp;
 assert.deepEqual((await collect(A)).push_devices,payload.push_devices);
});
for(const [name,mutate] of [
 ['wrong account',p=>{p.profile_id=B;}],['wrong schema',p=>{p.schema_version=2;}],['missing category',p=>{delete p.push_devices;}],
 ['missing count',p=>{delete p.table_counts.push_devices;}],['truncated category',p=>{p.table_counts.push_deliveries=2;}],
 ['negative count',p=>{p.table_counts.push_devices=-1;}],['string count',p=>{p.table_counts.push_devices='1';}],
 ['extra envelope',p=>{p.token=secret;}],['extra count',p=>{p.table_counts.secrets=1;}],['nonobject counts',p=>{p.table_counts=[];}],
 ['nonarray category',p=>{p.push_devices={};}],['null row',p=>{p.push_devices[0]=null;}],
 ['unknown platform',p=>{p.push_devices[0].platform='android';}],['unknown environment',p=>{p.push_devices[0].environment='test';}],
 ['wrong enabled type',p=>{p.push_devices[0].enabled=1;}],['null required field',p=>{p.push_devices[0].enabled=null;}],
 ['missing timestamp',p=>{delete p.push_devices[0].created_at;}],['arbitrary timestamp text',p=>{p.push_devices[0].created_at=secret;}],
 ['infinite timestamp',p=>{p.push_devices[0].invalidated_at='infinity';}],['nested value',p=>{p.push_devices[0].app_build={token:secret};}],
 ['invalid build',p=>{p.push_devices[0].app_build=100001;}],['fractional build',p=>{p.push_devices[0].app_build=296.5;}],
 ['unknown status',p=>{p.push_deliveries[0].status=secret;}],['negative attempts',p=>{p.push_deliveries[0].attempt_count=-1;}],
 ['infinite attempts',p=>{p.push_deliveries[0].attempt_count=Infinity;}],['overflow attempts',p=>{p.push_deliveries[0].attempt_count=2147483648;}],
])test(name+' blocks the whole file',async()=>{mutate(payload);await blocked();});
for(const table of Object.keys(contract.categories))for(const key of contract.excludedFields)test(table+' rejects unexpected '+key,async()=>{payload[table][0][key]=secret;await blocked();});
test('transport failure cannot return already collected personal records',async()=>{
 api.rpc=()=>({abortSignal:async()=>({data:payload,error:{message:secret}})});await blocked();
});
test('thrown provider error is sanitized',async()=>{api.rpc=()=>({abortSignal:async()=>{throw Error(secret);}});await blocked();});
test('aborted before start makes no requests',async()=>{const c=new AbortController();c.abort();await blocked(c.signal);assert.equal(calls.length,0);assert.equal(state.authReads,0);});
test('abort during RPC cannot deliver a partial export',async()=>{
 const c=new AbortController();api.rpc=()=>({abortSignal:async()=>{c.abort();return {data:payload,error:null};}});await blocked(c.signal);
});
test('account changes away and back during RPC invalidate the file',async()=>{
 api.rpc=()=>({abortSignal:async()=>{state.emitAuth(B);state.emitAuth(A);return {data:payload,error:null};}});await blocked();
});
test('membership revoked during RPC invalidates shared records',async()=>{
 api.rpc=()=>({abortSignal:async()=>{state.rows.family_account_memberships=[];return {data:payload,error:null};}});await blocked();
});
test('final Auth denial discards all 50 categories',async()=>{state.onUser=()=>({data:{user:state.authReads===1?{id:A}:null},error:null});await blocked();});
test('combined row budget includes existing v3 records',async()=>{
 payload.push_devices=Array.from({length:49999},()=>({...payload.push_devices[0]}));payload.table_counts.push_devices=49999;await blocked();
});
test('final membership recheck is included in the combined row budget',async()=>{
 payload.push_devices=Array.from({length:49950},()=>({...payload.push_devices[0]}));payload.table_counts.push_devices=49950;await blocked();
});
test('exact combined row limit remains usable',async()=>{
 payload.push_devices=Array.from({length:49949},()=>({...payload.push_devices[0]}));payload.table_counts.push_devices=49949;
 const out=await collect(A);assert.equal(out.push_devices.length,49949);assert.equal(state.listenerCount(),0);
});
test('combined byte budget includes existing v3 records',async()=>{
 state.rows.memories[0].body='x'.repeat(25*1024*1024-2000);await blocked();
});
test('single scalar RPC retains more than the REST default 1000 rows',async()=>{
 payload.push_deliveries=Array.from({length:1005},(_,i)=>({...payload.push_deliveries[0],attempt_count:i}));payload.table_counts.push_deliveries=1005;
 const out=await collect(A);assert.equal(out.push_deliveries.length,1005);assert.equal(calls.length,1);
});
test('real local PostgreSQL and the actual collector agree for A/B/C with 50 categories',async()=>{
 const db=await openPushFixture();try{
  for(const [i,label] of ['A','B','C'].entries()){
   await startSyntheticSession(db,label);const sql=usePushSqlAdapter(db,label);const mod=await loadPushExporter();const out=await mod.exportAccountDataWithPush(INPUT.actorIds[label]);
   assert.equal(Object.keys(out.export_manifest.table_counts).length,50);assert.equal(out.push_devices.length,1);assert.equal(out.push_devices[0].app_build,296+i);
   assert.equal(out.push_deliveries.length,1);assert.equal(out.push_deliveries[0].status,'sent');assert.equal(sql.calls.length,1);
   const encoded=JSON.stringify({devices:out.push_devices,deliveries:out.push_deliveries});assert.ok(!encoded.includes(secret));
   for(const key of contract.excludedFields)assert.ok(!encoded.includes('"'+key+'"'));
  }
 }finally{await db.close();}
});
