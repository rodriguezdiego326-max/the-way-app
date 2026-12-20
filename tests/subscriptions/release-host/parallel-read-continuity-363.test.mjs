// Original app bytes only. This combines four previously isolated client readers.
// No native device, Supabase, provider, filesystem export, real credentials or checkout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { setImmediate as tick } from 'node:timers/promises';

const mock = {
  '@/lib/supabase': 'export const supabase=globalThis.parallelDB',
  './supabase': 'export const supabase=globalThis.parallelDB',
  '@/lib/secureStorage': 'export const checkoutStorage={read:async()=>null}',
  '@capacitor/core': 'export const Capacitor={getPlatform:()=>"ios"},registerPlugin=()=>globalThis.parallelNative',
  '@/lib/dataExport': 'export class DataExportError extends Error{constructor(){super("data_export_unavailable")}}',
};
registerHooks({resolve(name,ctx,next){
  if(Object.hasOwn(mock,name))return {url:'data:text/javascript,'+encodeURIComponent(mock[name]),shortCircuit:true};
  if(name==='./sameLogin')return next('./sameLogin.ts',ctx);
  if(/^@\/lib\/(transcriptionCleanupQueue|transcriptionRecoveryJournal)$/.test(name))
    return next('../../../src/lib/'+name.slice(6)+'.ts',{...ctx,parentURL:import.meta.url});
  if(!/^(node:|file:|\.\.\/)/.test(name))throw Error('Unexpected import');
  return next(name,ctx);
}});
globalThis.fetch=()=>{throw Error('Offline transport only')};
const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),B=id(2);
const login=(owner,sid,revision=0)=>({user:{id:owner},access_token:'synthetic.'+
  Buffer.from(JSON.stringify({sub:owner,session_id:sid,revision})).toString('base64url')+'.test'});
let f;
function fixture(){
  f={current:login(A,'first'),marker:'original',holds:new Set(['family','balance','history','export']),
    pending:new Map(),listeners:new Set(),reviewReads:0,seen:[],forbidden:[]};
  const store=new Map();
  globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  return f;
}
function capture(){
  assert.ok(f.current);
  return {owner:f.current.user.id, marker:f.marker, login:f.current};
}
async function waitFor(name, payload, hold=true){
  f.seen.push(name);
  if(!hold||!f.holds.has(name))return payload;
  const gate=Promise.withResolvers();
  assert.ok(!f.pending.has(name), 'one held call per route');
  f.pending.set(name,gate);
  await gate.promise;
  return payload;
}
const status=({marker})=>({status:'available',checkoutEnabled:false,plan:marker==='replacement'?'free':'family',
  askAllowance:{day:new Date().toISOString().slice(0,10),remaining:marker==='replacement'?1:7,limit:marker==='replacement'?5:50}});
const row=({owner,marker})=>({id:id(marker==='replacement'?32:31),user_id:owner,title:marker,archived_at:null});
const seat=({owner,marker})=>({invitation_id:id(marker==='replacement'?42:41),family_id:id(5),purchaser_id:owner,recipient_id:owner===A?B:A,
  state:'accepted',expires_at:'2026-12-20T16:00:00Z'});
globalThis.parallelNative={
  productionCheckoutStatus:async()=>({enabled:true}),
  productionUnfinished:async()=>{f.forbidden.push('receipt queue');throw Error('Blocked')},
  productionTransactions:async()=>{f.forbidden.push('receipt scan');throw Error('Blocked')},
  productionRestore:async()=>{f.forbidden.push('restore');throw Error('Blocked')},
  productionPurchase:async()=>{f.forbidden.push('purchase');throw Error('Blocked')},
  productionFinish:async()=>{f.forbidden.push('finish');throw Error('Blocked')},
};
globalThis.parallelDB={
  auth:{
    getSession:async()=>({data:{session:f.current}}),
    getUser:async()=>({data:{user:f.current?.user??null}}),
    onAuthStateChange(fn){f.listeners.add(fn);return {data:{subscription:{unsubscribe:()=>f.listeners.delete(fn)}}}},
  },
  functions:{invoke:async(_route,{body,headers})=>{
    const ctx=capture();assert.equal(headers.Authorization,'Bearer '+ctx.login.access_token);
    if(body.action==='status')return {data:await waitFor('balance',status(ctx),f.balanceStarted===true)};
    if(body.action==='family_list')return {data:await waitFor('family',{status:'ok',result:f.badSeat?[{...seat(ctx),recipient_id:ctx.owner}]:[seat(ctx)]})};
    f.forbidden.push('billing mutation');throw Error('Blocked');
  }},
  rpc:method=>{
    assert.equal(method,'get_my_family_adult_review');
    f.reviewReads++;
    return Promise.resolve({data:{membership_id:id(9),state:'approved'}});
  },
  from:table=>{
    assert.equal(table,'ask_conversations');
    const ctx=capture();
    return {select(){return this},eq(key,value){assert.equal(key,'user_id');assert.equal(value,ctx.owner);return this},
      is(){return this},order(){return this},limit(){return this},
      abortSignal:async()=>({data:await waitFor('history',[row(ctx)])})};
  },
};
const {recentConversations}=await import('../../../src/lib/ownedAskHistory.ts');
const {loadFamilySharing,loadCustomerBillingStatus}=await import('../../../src/lib/customerAppleSubscriptions.ts');
const {exportWithCleanupQueue}=await import('../../../src/lib/dataExportCleanup.ts');
const {rememberTerminalCleanup}=await import('../../../src/lib/transcriptionCleanupQueue.ts');
async function ready(...names){
  for(let i=0;i<100;i++){if(names.every(n=>f.pending.has(n)))return;await tick()}
  assert.fail('Synthetic route failed to reach barrier');
}
function switchTo(next, marker='replacement',event=true){
  f.current=next;f.marker=marker;
  if(event)for(const cb of [...f.listeners])cb(next?'SIGNED_IN':'SIGNED_OUT',next);
}
const collector=async owner=>{
  const ctx=capture();assert.equal(ctx.owner,owner);
  return waitFor('export',{synthetic:ctx.marker});
};
function release(){for(const g of f.pending.values())g.resolve()}
async function start(owner,signal){
  const family=loadFamilySharing(owner);
  // Attach rejection handlers before starting the next delayed route.
  family.catch(()=>{});
  if(f.holds.has('family'))await ready('family');
  f.balanceStarted=true;
  const balance=loadCustomerBillingStatus();
  const history=recentConversations(owner);
  const exported=exportWithCleanupQueue(collector,owner,signal);
  return {all:Promise.allSettled([family,balance,history,exported]),exported};
}
function unchanged(results,marker,owner){
  assert.ok(results.every(x=>x.status==='fulfilled'));
  const [family,balance,history,exported]=results.map(x=>x.value);
  assert.equal(family.plan,marker==='replacement'?'free':'family');
  assert.equal(family.seats[0].purchaser_id,owner);
  assert.equal(balance.plan,family.plan);
  assert.equal(balance.checkoutEnabled,false);
  assert.equal(balance.askAllowance.remaining,marker==='replacement'?1:7);
  assert.equal(history[0].title,marker);
  assert.equal(history[0].user_id,owner);
  assert.equal(exported.synthetic,marker);
  assert.deepEqual(exported.local_device_data.pending_completed_transcription_cleanup,[{job_id:id(owner===A?101:102)}]);
}
function rejected(results, signedOut=false){
  assert.deepEqual(results.map(x=>x.status),['rejected','fulfilled','rejected','rejected']);
  assert.deepEqual(results[1].value,{enabled:false,unavailable:true});
  assert.equal(results[0].reason.message,signedOut?'sign_in_required':'account_changed');
  assert.equal(results[2].reason.message,'account_changed');
  assert.equal(results[3].reason.message,'data_export_unavailable');
}
function seed(){rememberTerminalCleanup(localStorage,A,id(101));rememberTerminalCleanup(localStorage,B,id(102))}
function clean(){assert.deepEqual(f.forbidden,[]);assert.equal(f.listeners.size,0)}
for(const mode of ['different profile','same profile replacement','silent same profile replacement','sign-out']){
  test('Concurrent Ask history, balance, Family and export: '+mode,async()=>{
    fixture();seed();
    const old=await start(A);
    await ready('family','balance','history','export');
    const replacement=mode==='sign-out'?null:login(mode==='different profile'?B:A,'second');
    switchTo(replacement,'replacement',mode!=='silent same profile replacement');
    release();
    rejected(await old.all,mode==='sign-out');
    assert.equal(f.reviewReads,0,'old Family read must not start eligibility RPC');
    clean();
  });
}
test('An ordinary credential refresh on the same login preserves all four reads',async()=>{
  fixture();seed();const old=await start(A);
  await ready('family','balance','history','export');
  switchTo(login(A,'first',1),'original');
  release();unchanged(await old.all,'original',A);assert.equal(f.reviewReads,1);clean();
});
test('New login completes all reads while four old reads are still suspended',async()=>{
  fixture();seed();const old=await start(A);await ready('family','balance','history','export');
  switchTo(login(B,'second'));
  const gates=f.pending;f.holds.clear();f.balanceStarted=false;
  const fresh=await start(B);unchanged(await fresh.all,'replacement',B);
  for(const gate of gates.values())gate.resolve();
  rejected(await old.all);
  assert.equal(f.reviewReads,1,'eligibility only for the fresh login');clean();
});
test('Canceling a download does not cancel concurrent Ask, Family or balance reads',async()=>{
  fixture();seed();const caller=new AbortController(),old=await start(A,caller.signal);await ready('family','balance','history','export');
  const cancelled=assert.rejects(old.exported,/data_export_unavailable/);
  caller.abort();
  await cancelled; // before letting the old transport return
  release();const r=await old.all;
  assert.deepEqual(r.map(x=>x.status),['fulfilled','fulfilled','fulfilled','rejected']);
  assert.equal(r[0].value.plan,'family');assert.equal(r[1].value.askAllowance.remaining,7);assert.equal(r[2].value[0].title,'original');clean();
});
test('A malformed Family seat cannot corrupt the concurrent allowance, history or export',async()=>{
  fixture();seed();f.badSeat=true;const old=await start(A);await ready('family','balance','history','export');release();
  const r=await old.all;assert.deepEqual(r.map(x=>x.status),['rejected','fulfilled','fulfilled','fulfilled']);
  assert.equal(r[0].reason.message,'invalid_seat');
  assert.equal(r[1].value.askAllowance.remaining,7);assert.equal(r[2].value[0].title,'original');assert.equal(r[3].value.synthetic,'original');
  assert.equal(f.reviewReads,0);clean();
});
