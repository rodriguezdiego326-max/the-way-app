// Only for the ephemeral Ask stack. Simulate a dropped successful HTTP
// response after the service has recorded usage. No external AI or store.
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';

export async function questionAcrossPlans({origin,bundle,key,member,owner,b,o,signIn,used,checkBalance,sql}){
 assert.equal(origin,'http://127.0.0.1:54321');
 const appFor=(device,transport)=>runInNewContext(bundle+'\naskClient',{
  activeClient:device.c,origin,key,crypto,fetch:transport,AbortController,AbortSignal,setTimeout,clearTimeout
 });
 const adult=appFor(b),purchaser=appFor(o);
 const topic='Faro lighthouse prior-private-marker';
 const previous=await adult.startAskChat(member.id,topic,'life','es');
 const other=await purchaser.startAskChat(owner.id,'Faro lighthouse other-private-marker','life','en');
 assert.equal(await adult.saveMemoryPreference(member.id,true),true);
 const logs=()=>['ai_usage_log','audit_trail'].map(table=>Number(sql('select count(*) from public.'+table)));
 async function turn(drop){
  const question=drop?'¿De qué hablamos sobre el faro azul?':'What did we discuss about the green lighthouse?';
  const current=await adult.startAskChat(member.id,question,'life',drop?'es':'en');
  const routes=[],expected=drop?[previous]:[];
  let confirmed=false;
  const transport=async(url,init)=>{
   const service=new URL(url);
   assert.equal(service.origin,origin);
   const path=service.pathname;
   routes.push(path);
   assert.equal(init.redirect,'error');
   const body=JSON.parse(init.body);
   if(path==='/functions/v1/memory-retrieval'){
    assert.equal(body.conversation_id,current);
    const res=await fetch(url,init);
    assert.equal(res.status,200);
    const data=await res.clone().json();
    assert.deepEqual(data.evidence.map(row=>row.source_id),expected);
    return res;
   }
   assert.equal(path,'/functions/v1/the-way-intelligence');
   assert.equal(body.question,question);
   assert.deepEqual((body.memory_evidence??[]).map(row=>row.source_id),expected);
   for(const value of [current,other,'other-private-marker'])assert.ok(!init.body.includes(value));
   const res=await fetch(url,init);
   assert.equal(res.status,200);
   const answer=await res.clone().json();
   assert.equal(answer.answer_summary,'A local fixture response.');
   confirmed=true;
   if(drop){
    await res.arrayBuffer();
    throw new TypeError('Simulated disconnect after a committed request');
   }
   return res;
  };
  const before=used(member.id),counts=logs();
  const call=appFor(b,transport).fetchIntelligenceResponse(question,{id:member.id},'deep_study',[],
   undefined,drop?'Spanish':'English',undefined,current);
  if(drop)await assert.rejects(call,/podría contar.*Membresía/);
  else{
   const answer=await call;
   await adult.saveTurn(member.id,current,{role:'assistant',body:answer.answer_summary,structured_payload:answer,response_language:'en'});
  }
  assert.ok(confirmed);
  assert.deepEqual(routes,['/functions/v1/memory-retrieval','/functions/v1/the-way-intelligence']);
  assert.equal(used(member.id),before+1);
  assert.deepEqual(logs(),counts.map(n=>n+1));
  const expectedRoles=drop?['user']:['user','assistant'];
  assert.deepEqual(Array.from(await adult.readConversation(member.id,current),r=>r.role),expectedRoles);
  await assert.rejects(purchaser.readConversation(owner.id,current),/history_unavailable/);
  if(drop){
   const peer=await signIn(member);
   assert.deepEqual(Array.from(await appFor(peer).readConversation(member.id,current),r=>r.role),['user']);
   await checkBalance(peer,member,'free',7,3);
   assert.equal((await peer.c.auth.signOut({scope:'local'})).error,null);
   assert.equal(used(member.id),before+1);
   console.log('PASS shared adult lost one reply after reservation, one saved question, one use and matching second login');
  }else{
   console.log('PASS new Personal Plus question after removal excludes archived title and saves one answer');
  }
 }
 await turn(true);
 await adult.changeConversation(member.id,previous,'archive');
 return async()=>{
  await turn(false);
  assert.equal(await adult.saveMemoryPreference(member.id,false),false);
  for(const table of ['ai_usage_log','audit_trail']){
   const contents=sql('select to_jsonb(t) from public.'+table+' t');
   for(const marker of [previous,other,'prior-private-marker','other-private-marker','faro azul','green lighthouse'])
    assert.ok(!contents.includes(marker),'unexpected prompt details in '+table);
  }
 };
}
