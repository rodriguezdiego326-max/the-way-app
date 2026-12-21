import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
const src=readFileSync('src/lib/intelligenceService.ts','utf8');
const start=src.indexOf('export async function saveMemoryProposal('),end=src.indexOf('\n// =====',start);
const body=stripTypeScriptTypes(src.slice(start,end).replace('export async function','async function'));
const login=stripTypeScriptTypes(readFileSync('src/lib/sameLogin.ts','utf8').replace('export function','function'));
const owner='synthetic-owner',peer='synthetic-peer';
function fixture({same=true,consent=true,ack={id:'synthetic-id',user_id:owner,active:true,user_confirmed:true},error=null,changeAt=0}={}){
 let count=0;const calls=[];
 const supabase={auth:{
  getSession:async()=>({data:{session:{access_token:count++===changeAt-1?'other.token.value':'same.token.value',user:{id:same?owner:peer}}},error:null}),
  getUser:async()=>({data:{user:{id:owner}},error:null})
 },rpc:async name=>{calls.push(name);return {data:consent,error:null}},from:table=>({
  insert(row){calls.push([table,row]);return {select(columns){calls.push(columns);return {maybeSingle:async()=>({data:ack,error})}}}}
 })};
 const save=runInNewContext(login+'\n'+body+'\nsaveMemoryProposal',{supabase,atob});
 return {save,calls};
}
test('confirmed owner write uses edited content and the exact returned row',async()=>{
 const {save,calls}=fixture();await save(owner,'   edited  ','PRAYER_CONTEXT','personal');assert.equal(calls[0],'my_memory_retrieval_allowed_v1');assert.equal(calls[1][1].content,'edited');assert.equal(calls[1][1].user_id,owner);assert.equal(calls[1][1].sensitivity,'medium');assert.equal(calls[2],'id,user_id,active,user_confirmed');
});
test('empty or oversized text, wrong owner and missing consent never write',async()=>{
 for(const [opts,value] of [[{},' '],[{},'x'.repeat(4001)],[{same:false},'synthetic'],[{consent:false},'synthetic'],[{changeAt:2},'synthetic']]){
  const {save,calls}=fixture(opts);await assert.rejects(save(owner,value,'PROFILE','normal'));assert(!calls.some(Array.isArray));
 }
});
test('zero rows, errors, wrong owner, inactive or unconfirmed response and changed session do not indicate success',async()=>{
 for(const opts of [{ack:null},{error:Error('no')},{ack:{id:'x',user_id:peer,active:true,user_confirmed:true}},{ack:{id:'x',user_id:owner,active:false,user_confirmed:true}},{ack:{id:'x',user_id:owner,active:true,user_confirmed:false}},{changeAt:3}]){
 const {save,calls}=fixture(opts);await assert.rejects(save(owner,'synthetic','PROFILE','normal'));assert.equal(calls.filter(Array.isArray).length,1);
 }
});
test('UI keeps edited value, waits for confirmation and uses stable proposal indices',()=>{
 const card=readFileSync('src/components/MemoryProposalCard.tsx','utf8'),ask=readFileSync('src/screens/AskScreen.tsx','utf8');
 assert.match(card,/await saveMemoryProposal\(ownerId, editedContent.trim\(\), proposal.type, proposal.sensitivity\);\s*setSaved\(true\)/);
 assert.match(card,/catch \{\s*setError\(true\)/);assert.match(card,/role="alert"/);
 assert.match(ask,/activeProposals.map\(\(proposal, idx\) => \(\{proposal, idx\}\)\).filter/);
 assert.match(ask,/ownerId && memoryEnabled && visibleProposals.length/);
});
