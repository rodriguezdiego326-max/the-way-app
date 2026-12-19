// Mock only the network. Exercise the exact packet for both languages.
import {packet} from './continuity-packet.mjs';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {test,after} from 'node:test';
const tmp=mkdtempSync(join(tmpdir(),'continuity-'));
after(()=>rmSync(tmp,{recursive:true,force:true}));
const files=packet({sha:'0'.repeat(40),branch:'codex/staging-continuity-run-363-3',run:'1',expires:1});
for(const {name,content} of files)writeFileSync(join(tmp,name),content);
const {checkMemory}=await import(pathToFileURL(join(tmp,'continuity-memory.ts')));
const id=crypto.randomUUID();
const client={auth:{getSession:async()=>({data:{session:{user:{id},access_token:'mock'}}})}};
const original=globalThis.Deno;
globalThis.Deno={env:{get:n=>n==='SUPABASE_URL'?'https://local.invalid':'mock'}};
after(()=>{globalThis.Deno=original});
for(const mode of ['active','withdrawn','optout','badread']){
 for(const q of ['Patience','Paciencia'])test(mode+' '+q,async t=>{
  t.mock.method(globalThis,'fetch',async location=>{
   const p=new URL(location).pathname;
   if(p==='/auth/v1/user')return Response.json({id});
   if(p==='/rest/v1/profiles')return Response.json([{id,memory_enabled:mode!=='optout',ai_processing_consent:mode!=='withdrawn',ai_processing_consent_version:'2026-11-05-v1'}]);
   if(mode==='badread'&&p.endsWith('walks'))return new Response(null,{status:403});
   return Response.json([]);
  });
  const check=checkMemory(client,id,mode==='active'||mode==='badread',q);
  if(mode==='badread')await assert.rejects(check,/memory outcome/);
  else await check;
 });
}

for(const question of ['Patience','Paciencia'])test('populated history, exclusion and mid-request withdrawal / '+question,async t=>{
 let on=true;
 const chat=crypto.randomUUID();
 t.mock.method(globalThis,'fetch',async location=>{
  const u=new URL(location),p=u.pathname;
  if(p==='/auth/v1/user')return Response.json({id});
  if(p==='/rest/v1/profiles')return Response.json([{id,memory_enabled:on,ai_processing_consent:on,ai_processing_consent_version:'2026-11-05-v1'}]);
  if(p.endsWith('ask_conversations'))return Response.json([{id:chat,user_id:id,title:'Patience Paciencia Demo en',
   intent:'life',archived_at:null,created_at:new Date().toISOString()}]);
  return Response.json([]);
 });
 await checkMemory(client,id,true,question,{expected:chat});
 await checkMemory(client,id,true,question,{current:chat});
 await checkMemory(client,id,true,question,{withdraw:async()=>{on=false}});
 assert.equal(on,false);
 await checkMemory(client,id,false,question);
});
