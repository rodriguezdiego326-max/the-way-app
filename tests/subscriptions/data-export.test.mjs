import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,loadExporter,id,A,B,FA,TABLES,PRIVATE} from './data-export-fixture.mjs';

let state,exportUserData;
beforeEach(async()=>{({state}=fixture());({exportUserData}=await loadExporter());});
async function unavailable(action=()=>exportUserData(A)){
 await assert.rejects(action,error=>{
  assert.equal(error.message,'data_export_unavailable');
  assert.ok(!String(error).includes(PRIVATE));assert.equal(error.cause,undefined);
  return true;
 });
 assert.equal(state.listenerCount(),0);
}
test('exports all 20 declared categories with correct ownership, counts and sanitized fields',async()=>{
 const result=await exportUserData(A);
 assert.equal(state.queries.length,20);
 assert.equal(state.authReads,2);assert.equal(state.listenerCount(),0);
 assert.equal(state.subscriptions,state.unsubscriptions);
 assert.deepEqual(Object.keys(result.export_manifest.table_counts).sort(),TABLES.map(t=>t==='profiles'?'profile':t).sort());
 assert.ok(Object.values(result.export_manifest.table_counts).every(n=>n===1));
 assert.equal(result.profile[0].display_name,'Own profile');
 const json=JSON.stringify(result);
 for(const forbidden of [PRIVATE,'OTHER_ACCOUNT_DATA','user_id','profile_id','password','access_token','refresh_token'])assert.ok(!json.includes('"'+forbidden+'"')&&!json.includes(PRIVATE));
 assert.equal(result.export_manifest.scope,'listed_account_records');
 assert.equal(result.export_manifest.snapshot,'sequential_reads');
});
test('empty permitted tables are valid; no owned household skips child queries',async()=>{
 for(const t of TABLES)if(t!=='profiles')state.rows[t]=[];
 const result=await exportUserData(A);
 assert.equal(result.export_manifest.table_counts.profile,1);
 for(const [key,count] of Object.entries(result.export_manifest.table_counts))if(key!=='profile')assert.equal(count,0);
 assert.equal(state.queries.length,17);
});
for(const language of ['en','es'])test('exports '+language+' profile language and guide completion without Auth metadata',async()=>{
 Object.assign(state.rows.profiles[0],{app_language:language,guide_completed_at:'2026-12-11T12:00:00Z',
  raw_user_meta_data:{private:PRIVATE},app_metadata:{private:PRIVATE}});
 const result=await exportUserData(A);
 assert.equal(result.profile[0].app_language,language);
 assert.equal(result.profile[0].guide_completed_at,'2026-12-11T12:00:00Z');
 assert.ok(!JSON.stringify(result).includes(PRIVATE));
 assert.ok(!Object.hasOwn(result.profile[0],'app_metadata'));
});
test('paginates beyond 1000 rows and follows a lower provider row cap without truncating',async()=>{
 state.pageCap=37;
 state.rows.memories=Array.from({length:1005},(_,i)=>({id:id(1000+i),user_id:A,content:'row '+i}));
 const result=await exportUserData(A);
 assert.equal(result.memories.length,1005);
 assert.equal(result.memories[1004].content,'row 1004');
 assert.equal(result.export_manifest.table_counts.memories,1005);
 assert.equal(state.queries.filter(q=>q.table==='memories').length,28);
});
test('collects children of multiple owned households without unrelated household rows',async()=>{
 const second=id(150);state.rows.family_profiles.push({id:second,profile_id:A});
 state.rows.family_members.push({id:id(99),family_profile_id:second,nickname:'second household'});
 const result=await exportUserData(A);
 assert.equal(result.family_members.length,2);assert.equal(result.export_manifest.table_counts.family_profiles,2);
 assert.deepEqual(state.queries.filter(q=>q.table==='family_members').map(q=>q.value),[FA,second]);
});
for(const table of TABLES)test('query failure in '+table+' never yields a partial export',async()=>{
 state.onQuery=q=>q.table===table?{data:[],count:0,error:{message:PRIVATE,details:PRIVATE}}:undefined;
 await unavailable();assert.equal(state.queries.at(-1).table,table);
});
for(const [name,value] of [['missing count',null],['negative count',-1],['fractional count',1.5],['string count','1'],['unsafe count',Number.MAX_SAFE_INTEGER+1],['excessive total',50001]]){
 test('rejects '+name,async()=>{state.onQuery=(_q,r)=>({...r,count:value});await unavailable();});
}
for(const [name,patch] of [
 ['missing data',{data:null}],['object data',{data:{}}],['missing row',{data:[],count:1}],
 ['extra rows',{count:0}],['malformed row',{data:[null]}],['invalid row ID',{data:[{id:'invalid'}]}],
 ['cross-account row',{data:[{id:B}]}],
])test('rejects '+name+' without a downloadable result',async()=>{
 state.onQuery=(_q,r)=>({...r,...patch});await unavailable();
});
test('missing profile cannot be exported as an empty account',async()=>{state.rows.profiles=[];await unavailable();});
test('network rejection does not expose provider detail',async()=>{state.onQuery=()=>{throw Error(PRIVATE);};await unavailable();});
test('changing counts or duplicated/reordered rows fail instead of claiming completeness',async()=>{
 state.pageCap=1;state.rows.memories=[{id:id(10),user_id:A},{id:id(11),user_id:A}];
 state.onQuery=(q,r)=>q.table==='memories'&&q.from>0?{...r,count:3}:undefined;
 await unavailable();
 for(const next of [id(10),id(9)]){
  state.onQuery=(q,r)=>q.table==='memories'&&q.from>0?{...r,data:[{id:next,user_id:A}]}:undefined;
  await unavailable();
 }
});
test('unknown/mismatched/failed Auth and invalid identity stop before any data read',async()=>{
 for(const value of [null,{id:B}]){
  state.onUser=()=>({data:{user:value},error:null});await unavailable();
 }
 state.onUser=()=>({data:{user:{id:A}},error:{message:PRIVATE}});await unavailable();
 state.onUser=()=>{throw Error(PRIVATE);};await unavailable();
 await unavailable(()=>exportUserData('invalid'));
 assert.equal(state.queries.length,0);
});
test('final server identity check blocks a session change without an Auth event',async()=>{
 state.onUser=()=>({data:{user:{id:state.authReads===1?A:B}},error:null});await unavailable();
 assert.equal(state.queries.length,20);
});
test('signout and account switch-back while a query is in flight stay cancelled',async()=>{
 for(const actor of [null,B]){
  state.onQuery=()=>{state.emitAuth(actor);state.emitAuth(A);};await unavailable();
 }
});
test('caller abort before or during collection prevents publication and unsubscribes',async()=>{
 const first=new AbortController();first.abort();await unavailable(()=>exportUserData(A,first.signal));
 assert.equal(state.queries.length,0);
 const next=new AbortController();state.onQuery=()=>next.abort();await unavailable(()=>exportUserData(A,next.signal));
 assert.equal(state.queries.length,1);assert.equal(state.queries[0].signal.aborted,true);
});
test('resource limits reject instead of truncating or retrying indefinitely',async()=>{
 state.rows.memories=[{id:id(10),user_id:A,content:'x'.repeat(25*1024*1024)}];
 await unavailable();
 state.pageCap=1;state.rows.memories=Array.from({length:1001},(_,i)=>({id:id(1000+i),user_id:A}));
 state.queries=[];await unavailable();assert.equal(state.queries.length,1000);
});
test('retry after a failed request starts fresh and can return a complete declared export',async()=>{
 state.onQuery=()=>({error:{message:PRIVATE},data:null,count:null});await unavailable();
 state.onQuery=null;const result=await exportUserData(A);assert.equal(Object.keys(result.export_manifest.table_counts).length,20);
});
test('nested sanitizer excludes private structured response metadata',async()=>{
 state.rows.ask_messages[0].structured_payload={answer_summary:'visible',private:PRIVATE,
  personal_context_items:[{topic:'visible',private:PRIVATE}],rag_citations:[{display_title:'visible',private:PRIVATE}]};
 const result=await exportUserData(A);
 assert.deepEqual(result.ask_messages[0].structured_payload,{answer_summary:'visible',rag_citations:[{display_title:'visible'}],personal_context_items:[{topic:'visible'}]});
 assert.ok(!JSON.stringify(result).includes(PRIVATE));
});
