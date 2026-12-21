import {stripTypeScriptTypes} from 'node:module';
import {packet} from './continuity-packet.mjs';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {test,after} from 'node:test';
const tmp=mkdtempSync(join(tmpdir(),'ask-transaction-'));
after(()=>rmSync(tmp,{recursive:true,force:true}));
const files=packet({sha:'0'.repeat(40),branch:'codex/staging-continuity-run-363-7',run:'1',expires:1});
for(const {name,content} of files)writeFileSync(join(tmp,name),name==='ask-handler.ts'?stripTypeScriptTypes(content,{mode:'transform'}):content);
test('candidate cannot call a provider, read environment secrets or open a listener',()=>{
 const wrapper=files.find(f=>f.name==='ask-handler.ts').content;
 assert.match(wrapper,/function askFixture\(fetch:any\)/);
 assert.match(wrapper,/const Deno=\{env:/);
 assert.doesNotMatch(wrapper,/Deno\.serve|globalThis|XMLHttpRequest|WebSocket/);
 const adapter=files.find(f=>f.name==='continuity-ask.ts').content;
 assert.doesNotMatch(adapter,/\bfetch\(|Deno\.|\.unsafe\(/);
 assert.ok(files.find(f=>f.name==='commercialSourceGate.ts').content.includes('Object.freeze([])'));
});
test('full Ask handler uses both logins and never generates after consent withdrawal',async t=>{
 t.mock.method(globalThis,'fetch',()=>{throw Error('external call')});
 const {exerciseAsk}=await import(pathToFileURL(join(tmp,'continuity-ask.ts')));
 const [id,first,other,peer]=Array.from({length:4},()=>crypto.randomUUID());
 let allowed=true,remaining=49,bucket=[],checked=0,logs=0;
 const client=sid=>{
  const token='local.'+Buffer.from(JSON.stringify({sub:id,session_id:sid,aal:'aal1'})).toString('base64url')+'.test';
  return {auth:{getSession:async()=>({data:{session:{access_token:token}}}),
    getUser:async v=>({data:{user:{id:v===token?id:peer}}})},
   from:()=>({select:()=>({eq:async()=>({data:[{ai_processing_consent:allowed,ai_processing_consent_version:'2026-11-05-v1',memory_enabled:allowed}]})})})};
 };
 const tx=async(strings,...values)=>{
  const sql=strings.join('?').trim();
  if(sql.startsWith('select not exists'))return [{ok:true}];
  if(sql.startsWith('select tokens'))return bucket;
  if(sql.startsWith('insert into public.rate_limit')||sql.startsWith('update public.rate_limit')){
   const pos=sql.startsWith('insert')?1:0;
   bucket=[{tokens:values[pos],last_refill_at:values[pos+1]}];
   return bucket;
  }
  if(sql.includes('billing_reserve_session_ask')){remaining--;return [{result:'allowed'}]}
  if(sql.includes('billing_check_active_session')){checked++;return [{result:true}]}
  if(sql.includes('insert into public.ai_usage_log')){logs++;return [{ok:true}]}
  if(sql.includes('insert into public.audit_trail')){
   assert.ok(sql.includes('?::text::jsonb)'));
   return [JSON.parse(values[0])];
  }
  throw Error('unexpected operation');
 };
 const checks=[];
 await exerciseAsk({tx,a:{id,c:client(first)},b:{id:peer},first,other,second:client(other),
  change:value=>{allowed=value},balance:()=>({remaining}),progress:()=>{},checks});
 assert.deepEqual([checked,logs,allowed,remaining,checks.length],[10,2,false,46,2]);
 assert.equal(globalThis.fetch.mock.calls.length,0);
});
