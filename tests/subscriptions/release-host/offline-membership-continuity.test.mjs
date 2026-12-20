// Node 24. Offline only, no native plugins, network, account or build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { setImmediate as turn } from 'node:timers/promises';

const modules = new Map(Object.entries({
  '@capacitor/core': "export const Capacitor={getPlatform:()=> 'ios'},registerPlugin=()=>globalThis.mockStore;",
  '@/lib/secureStorage': "export const checkoutStorage={read:async()=>globalThis.mockDB.storage()};",
  './supabase': "export const supabase=globalThis.mockDB;",
  '../../supabase/functions/memory-retrieval/prayerTopic': "export const matchesPrayerTopic=()=>false;",
  '../../supabase/functions/the-way-intelligence/askContext': "export const recentTurns=()=>[],versePointer=()=>undefined;",
  '@/lib/supabase': "export const supabase=globalThis.mockDB;",
  '@/lib/dataExport': "export class DataExportError extends Error{constructor(){super('data_export_unavailable')}} export function exportAccountDataWithPush(){return globalThis.mockDB.base()}"
}));
registerHooks({resolve(specifier,ctx,next){
  if(specifier==='./sameLogin')return next('./sameLogin.ts',ctx);
  if(modules.has(specifier))return {url:'data:text/javascript,'+encodeURIComponent(modules.get(specifier)),shortCircuit:true};
  if(!specifier.startsWith('file:')&&!specifier.startsWith('node:')&&!specifier.startsWith('.'))throw Error('unexpected import');
  return next(specifier,ctx);
},load(url,ctx,next){
  const result=next(url,ctx);
  if(!url.endsWith('/src/lib/intelligenceService.ts'))return result;
  return {...result,source:"import.meta.env={VITE_SUPABASE_URL:'https://offline.invalid',VITE_SUPABASE_ANON_KEY:'local'};"+result.source};
}});
globalThis.fetch=()=>{throw Error('offline only')};
const account='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const ids=['33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];
const okSession=()=>({data:{session:{user:{id:account},access_token:'fixture'}}});
const day=()=>new Date().toISOString().slice(0,10);
const caps={free:3,personal_plus:11,family:19};
let f;
globalThis.mockStore={
 productionCheckoutStatus:async()=>f.native(),
 productionUnfinished:async()=>{f.queueReads++;return f.queue()},
};
globalThis.mockDB={
 auth:{
  getSession:async()=>f.session(),
  getUser:async()=>f.user(),
  onAuthStateChange:cb=>{
   const ctx=f;
   ctx.listener=cb;
   return {data:{subscription:{unsubscribe:()=>{ctx.listener=null}}}};
  }
 },
 storage:async()=>f.storage?f.storage():null,
 from:table=>({
  select(){return this},eq(){return this},order(){return this},
  maybeSingle:async()=>f.lookup(table),limit:async()=>f.lookup(table)
 }),
 base:async()=>f.base(),
 functions:{invoke:async(_,{body})=>{
  f.actions.push(body.action);
  if(body.action==='status')return {data:await f.status()};
  if(body.action==='family_list')return {data:{status:'ok',result:f.seats}};
  throw Error('no mutations');
 }},
 rpc:method=>{
  if(method==='get_my_family_adult_review')return Promise.resolve({data:{membership_id:ids[1],state:'approved',review_note:'fixture-only'}});
  if(method==='export_my_billing_records_v1')return {abortSignal:async()=>({data:f.billing?await f.billing():f.records})};
  throw Error('unexpected route');
 }
};
const billing=await import('../../../src/lib/customerAppleSubscriptions.ts');
const {collectBillingExport,BILLING_EXPORT_FIELDS,exportAccountDataWithBilling}=await import('../../../src/lib/dataExportBilling.ts');
function fixture(){
 f={native:()=>({enabled:true}),session:okSession,queue:()=>({transactions:[]}),queueReads:0,actions:[],seats:[],
 status:()=>({status:'available',plan:'free',checkoutEnabled:true,dailyAsk:caps,askAllowance:{day:day(),limit:3,remaining:2}})};
 return f;
}
async function tick(t){
 await turn();await turn();t.mock.timers.tick(15001);await turn();
}
for(const step of ['native','session'])test('stalled '+step+' read cannot reopen a late plan or prevent a clean retry',async t=>{
 const ctx=fixture(),gate=Promise.withResolvers(),original=ctx[step];
 t.mock.timers.enable({apis:['setTimeout']});
 ctx[step]=()=>gate.promise;
 let result;
 const pending=billing.loadCustomerBillingStatus().then(r=>{result=r});
 await tick(t);
 const timedOut=result?.enabled===false&&result?.unavailable===true;
 ctx[step]=original;
 gate.resolve(original());
 await pending;
 assert.equal(timedOut,true);
 assert.deepEqual(ctx.actions,[]);
 assert.equal(ctx.queueReads,0);
 assert.equal((await billing.loadCustomerBillingStatus()).askAllowance.remaining,2);
});
test('a dismissed status screen does not request balance after delayed native response',async()=>{
 const ctx=fixture(),gate=Promise.withResolvers();
 ctx.native=()=>gate.promise;
 let visible=true;
 const read=billing.loadCustomerBillingStatus(()=>visible);
 visible=false;gate.resolve({enabled:true});
 assert.equal((await read).enabled,false);
 assert.deepEqual(ctx.actions,[]);
});
test('a UTC change during queue inspection discards yesterday’s balance',async t=>{
 const ctx=fixture();
 t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,19,23,59,59)});
 ctx.queue=()=>{t.mock.timers.tick(2100);return {transactions:[]}};
 const result=await billing.loadCustomerBillingStatus();
 assert.equal(result.askAllowance,undefined);
 assert.equal(result.plan,'free');
 assert.equal((await billing.loadCustomerBillingStatus()).askAllowance.day,'2026-12-20');
});
for(const [plan,shared] of [['free',false],['free',true],['personal_plus',false],['family',false]]){
 test('inconsistent offer and balance never reach checkout / '+plan+' shared='+shared,async()=>{
  const ctx=fixture();
  const cap=caps[shared?'personal_plus':plan];
  let limit=cap+1;
  ctx.status=()=>({status:'available',plan,checkoutEnabled:true,dailyAsk:caps,askAllowance:{
   day:day(),remaining:1,limit,...(shared?{viaFamily:true}:{})}});
  const result=await billing.loadCustomerBillingStatus();
  assert.equal(result.plan,plan);
  assert.equal(result.checkoutEnabled,false);
  assert.equal(result.balanceConflict,true);
  assert.equal(result.dailyAsk,undefined);
  assert.equal(result.askAllowance,undefined);
  limit=cap;
  const retry=await billing.loadCustomerBillingStatus();
  assert.equal(retry.balanceConflict,undefined);
  assert.equal(retry.checkoutEnabled,true);
  assert.equal(retry.askAllowance.limit,cap);
  assert.equal(!!retry.askAllowance.viaFamily,shared);
 });
}
test('a conflicting balance cannot hide a pending receipt or trigger a write',async()=>{
 const ctx=fixture();
 ctx.queue=()=>({transactions:[{}]});
 ctx.status=()=>({status:'available',plan:'free',checkoutEnabled:true,dailyAsk:caps,askAllowance:{day:day(),limit:7,remaining:2}});
 const result=await billing.loadCustomerBillingStatus();
 assert.equal(result.receiptCheck,'unfinished');
 assert.equal(result.checkoutEnabled,false);
 assert.equal(result.balanceConflict,true);
 assert.deepEqual(ctx.actions,['status']);
});
test('a dismissed screen cannot send a balance request after a slow session lookup',async()=>{
 const ctx=fixture(),gate=Promise.withResolvers(),started=Promise.withResolvers();
 let visible=true;
 ctx.session=()=>{started.resolve();return gate.promise};
 const pending=billing.loadCustomerBillingStatus(()=>visible);
 await started.promise;
 visible=false;
 gate.resolve(okSession());
 const result=await pending;
 assert.equal(result.enabled,false);
 assert.deepEqual(ctx.actions,[]);
 assert.equal(ctx.queueReads,0);
});
test('a screen dismissed during queue inspection receives no balance or plan',async()=>{
 const ctx=fixture();
 let visible=true;
 ctx.queue=()=>{visible=false;return {transactions:[]}};
 const result=await billing.loadCustomerBillingStatus(()=>visible);
 assert.deepEqual(result,{enabled:false});
 assert.equal(ctx.queueReads,1);
});
test('missing optional balance preserves verified limits, paused checkout preserves shared balance',async()=>{
 const ctx=fixture();
 ctx.status=()=>({status:'available',plan:'free',checkoutEnabled:true,dailyAsk:caps});
 assert.equal((await billing.loadCustomerBillingStatus()).checkoutEnabled,true);
 ctx.status=()=>({status:'available',plan:'free',checkoutEnabled:false,askAllowance:{day:day(),remaining:2,limit:11,viaFamily:true}});
 const paused=await billing.loadCustomerBillingStatus();
 assert.equal(paused.checkoutEnabled,false);
 assert.equal(paused.askAllowance.viaFamily,true);
});
const seat={invitation_id:ids[0],family_id:ids[1],purchaser_id:other,recipient_id:account,state:'accepted',expires_at:'2026-12-18T12:00:00Z'};
test('Family review excludes private fields outside the public contract',async()=>{
 fixture();
 const result=await billing.loadFamilySharing(account);
 assert.deepEqual(result.review,{membership_id:ids[1],state:'approved'});
});
test('Family list strips unrelated metadata and keeps an accepted seat after the invitation deadline',async()=>{
 const ctx=fixture();
 ctx.seats=[{...seat,internal_note:'fixture-only'}];
 const result=await billing.loadFamilySharing(account);
 assert.deepEqual(result.seats,[seat]);
 assert.equal(ctx.queueReads,0);
});
for(const [mode,rows] of [['same party',[{...seat,purchaser_id:account}]],['duplicate',[seat,{...seat,state:'pending'}]]]){
 test('Family rejects '+mode+' invitation data',async()=>{
  fixture().seats=rows;
  await assert.rejects(billing.loadFamilySharing(account),/invalid_seat/);
 });
}
function records(partial){
 const data={schema_version:1,profile_id:account,table_counts:{}};
 for(const key of Object.keys(BILLING_EXPORT_FIELDS)){
  data[key]=partial[key]??[];
  data.table_counts[key]=data[key].length;
 }
 return data;
}
async function collect(partial){
 fixture().records=records(partial);
 return collectBillingExport(account,new AbortController().signal);
}
const use={day_utc:'2026-12-19',feature:'ask',used:3};
test('duplicate daily counts cannot silently double usage in an export',async()=>{
 await assert.rejects(collect({billing_daily_usage:[use,{...use,used:4}]}),/data_export_unavailable/);
 const result=await collect({billing_daily_usage:[use,{...use,day_utc:'2026-12-20'}]});
 assert.equal(result.rows,2);
});
test('an impossible Family approval date fails the whole download, leap day still works',async()=>{
 const item={verified_at:'2026-02-29T12:00:00+00:00',expires_at:'2026-03-30T12:00:00Z'};
 await assert.rejects(collect({billing_adult_eligibility:[item]}),/data_export_unavailable/);
 assert.equal((await collect({billing_adult_eligibility:[{...item,verified_at:'2024-02-29T12:00:00.123456-06:00'}]})).rows,1);
});
const copy=JSON.parse(readFileSync(new URL('../app-store-listing.draft.json',import.meta.url)));
for(const [lang,patterns] of [['en-US',[/missing reply|reply does not arrive/i,/before sending.*again/i,/withdraws approval.*new invitation/i]],
 ['es-MX',[/no recibes la respuesta/i,/antes de volver a enviarla/i,/retira su aprobación.*nueva invitación/i]]]){
 test('review draft explains interruptions and re-consent / '+lang,()=>{
  const text=copy[lang].description;
  for(const pattern of patterns)assert.match(text,pattern);
  assert.ok(text.includes('https://solapath.app/privacy')&&text.includes('https://solapath.app/terms'));
  assert.doesNotMatch(text,/\$\d|unlimited|ilimitad[oa]/i);
 });
}

// These providers deliberately ignore cancellation until released. A cancelled
// request must detach from Auth and allow a new export before then.
for(const stage of ['user','billing','base']){
 test('export stops waiting for '+stage+' and a clean retry can finish first',async()=>{
  const ctx=fixture(),controller=new AbortController();
  const gate=Promise.withResolvers(),started=Promise.withResolvers();
  const normal={
   user:()=>({data:{user:{id:account}}}),
   billing:()=>records({billing_daily_usage:[use]}),
   base:()=>({family_profiles:[],export_manifest:{schema_version:4,table_counts:{family_profiles:0}}})
  };
  Object.assign(ctx,normal);
  ctx[stage]=()=>{started.resolve();return gate.promise};
  let failure;
  const pending=exportAccountDataWithBilling(account,controller.signal).catch(e=>{failure=e});
  await started.promise;
  if(stage==='billing')ctx.listener('SIGNED_IN',{user:{id:other}});
  else controller.abort();
  await turn();
  const detached=ctx.listener===null;
  const stopped=failure?.message==='data_export_unavailable';
  try{
   Object.assign(ctx,normal);
   const fresh=await exportAccountDataWithBilling(account);
   assert.equal(fresh.export_manifest.schema_version,5);
   assert.equal(fresh.export_manifest.table_counts.billing_daily_usage,1);
   assert.deepEqual(fresh.billing_daily_usage,[use]);
  }finally{
   gate.resolve(normal[stage]());
   await pending;
  }
  assert.equal(stopped,true);
  assert.equal(detached,true);
  assert.equal(ctx.listener,null);
  assert.equal(failure?.message,'data_export_unavailable');
 });
}

// Interruption cases added after the first 23 checks. Use --test-name-pattern="continuity /".
const {fetchIntelligenceResponse}=await import('../../../src/lib/intelligenceService.ts');
function login(id='a',revision=0){
 const payload=Buffer.from(JSON.stringify({sub:account,session_id:id,revision})).toString('base64url');
 return {data:{session:{user:{id:account},access_token:'local.'+payload+'.test'}}};
}
function scenario(t){
 const ctx=fixture();
 ctx.live=login();
 ctx.session=()=>ctx.live;
 ctx.user=()=>({data:{user:{id:account}}});
 ctx.billing=()=>records({billing_daily_usage:[use]});
 ctx.base=()=>({family_profiles:[],export_manifest:{schema_version:4,table_counts:{family_profiles:0}}});
 ctx.lookup=table=>table==='profiles'?{data:{memory_enabled:true}}:{data:[]};
 ctx.out=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const route=url.split('/').pop();
  ctx.out.push([route,options.headers.Authorization]);
  if(route==='memory-retrieval')return Response.json({evidence:[]});
  if(route==='the-way-intelligence')return Response.json({answer_summary:'fixture',validation_passed:true});
  throw Error('offline');
 });
 return ctx;
}
const ask=lang=>fetchIntelligenceResponse('fixture',{id:account},'simple',[],undefined,lang);
for(const stage of ['initial','profiles','memories','evidence session','final before send']){
 test('continuity / late '+stage+' cannot dispatch a question after preparation timed out',async t=>{
  const ctx=scenario(t),gate=Promise.withResolvers(),started=Promise.withResolvers();
  t.mock.timers.enable({apis:['setTimeout']});
  const pause=async data=>{started.resolve();await gate.promise;return data};
  const lookup=ctx.lookup;
  let n=0;
  ctx.lookup=table=>table===stage?pause(lookup(table)):lookup(table);
  ctx.session=()=>({initial:1,'evidence session':2,'final before send':4}[stage]===++n?pause(ctx.live):ctx.live);
  let failure;
  const pending=ask('English').catch(e=>{failure=e});
  await started.promise;
  t.mock.timers.tick(15001);
  await turn();
  const before=failure?.message;
  const sent=ctx.out.length;
  gate.resolve();
  await pending;
  await turn();
  assert.match(before??'',/question was not sent/i);
  assert.equal(ctx.out.length,sent);
  assert.equal(ctx.out.filter(([route])=>route==='the-way-intelligence').length,0);
  assert.equal((await ask('English')).answer_summary,'fixture');
  assert.equal(ctx.out.filter(([route])=>route==='the-way-intelligence').length,1);
 });
}
test('continuity / Spanish preparation error never includes a provider diagnostic or spend warning',async t=>{
 const ctx=scenario(t);
 ctx.lookup=()=>{throw Error('private fixture detail')};
 await assert.rejects(ask('Spanish'),e=>/no se envió/i.test(e.message)&&!/private|contar/i.test(e.message));
 assert.deepEqual(ctx.out,[]);
});
test('continuity / memory endpoint never receives a question under a replacement login',async t=>{
 const ctx=scenario(t);
 ctx.lookup=table=>{
  if(table==='memories')ctx.live=login('b');
  return table==='profiles'?{data:{memory_enabled:true}}:{data:[]};
 };
 await assert.rejects(ask('English'),/session changed/);
 assert.deepEqual(ctx.out,[]);
});
test('continuity / refreshed login can use memory and Ask once with its current token',async t=>{
 const ctx=scenario(t);
 const lookup=ctx.lookup;
 ctx.lookup=table=>{ctx.live=login('a',2);return lookup(table)};
 assert.equal((await ask('Spanish')).answer_summary,'fixture');
 assert.deepEqual(ctx.out,['memory-retrieval','the-way-intelligence'].map(route=>[route,'Bearer '+ctx.live.data.session.access_token]));
});
test('continuity / stalled reminder read releases the queue without treating storage as empty',async t=>{
 const ctx=scenario(t),started=Promise.withResolvers(),gate=Promise.withResolvers();
 t.mock.timers.enable({apis:['setTimeout']});
 ctx.storage=()=>{started.resolve();return gate.promise};
 let result;
 const pending=billing.loadCustomerBillingStatus().then(x=>{result=x});
 await started.promise;
 await tick(t);
 const timedOut=result?.reviewUnavailable===true&&ctx.queueReads===0;
 ctx.storage=()=>JSON.stringify({id:ids[1],target:'family',outcome:'pending',changingTier:false});
 const retry=billing.loadCustomerBillingStatus();
 await turn();
 gate.resolve(null);
 await pending;
 assert.equal(timedOut,true);
 assert.equal((await retry).review?.id,ids[1]);
 assert.equal(ctx.queueReads,0);
});
for(const refresh of [false,true]){
 const variant=refresh?'refresh':'new login';
 const replace=ctx=>{ctx.live=refresh?login('a',1):login('b')};
 test('continuity / Family list resolves during '+variant,async t=>{
  const ctx=scenario(t);
  ctx.seats=[seat];
  Object.defineProperty(ctx,'seats',{get(){replace(ctx);return [seat]}});
  const result=billing.loadFamilySharing(account);
  if(refresh)assert.deepEqual((await result).seats,[seat]);
  else await assert.rejects(result,/account_changed/);
  assert.equal(ctx.queueReads,0);
 });
 test('continuity / balance queue resolves during '+variant,async t=>{
  const ctx=scenario(t);
  ctx.queue=()=>{replace(ctx);return {transactions:[]}};
  const result=await billing.loadCustomerBillingStatus();
  assert.equal(result.enabled,refresh);
  if(!refresh)assert.equal(result.askAllowance,undefined);
 });
 for(const stage of ['billing','base']){
  test('continuity / '+stage+' export resolves during '+variant+' without a sign-out event',async t=>{
   const ctx=scenario(t);
   const normal=ctx[stage];
   let baseReads=0;
   const readBase=ctx.base;
   ctx.base=()=>{baseReads++;return readBase()};
   const read=ctx[stage];
   ctx[stage]=()=>{replace(ctx);return read()};
   const result=exportAccountDataWithBilling(account);
   if(refresh)assert.equal((await result).export_manifest.schema_version,5);
   else await assert.rejects(result,/data_export_unavailable/);
   assert.equal(baseReads,stage==='billing'&&!refresh?0:1);
   assert.equal(ctx.listener,null);
   ctx[stage]=normal;
   assert.equal((await exportAccountDataWithBilling(account)).export_manifest.schema_version,5);
  });
 }
}
test('continuity / a temporary login switch after memory lookup stops the main request',async t=>{
 const ctx=scenario(t);
 let n=0;
 ctx.session=()=>++n===3?login('b'):ctx.live;
 await assert.rejects(ask('Spanish'),/sesión cambió/);
 assert.deepEqual(ctx.out.map(([route])=>route),['memory-retrieval']);
});
test('continuity / a late memory response cannot start an answer request',async t=>{
 const ctx=scenario(t),started=Promise.withResolvers(),gate=Promise.withResolvers();
 t.mock.timers.enable({apis:['setTimeout']});
 const original=globalThis.fetch;
 t.mock.method(globalThis,'fetch',async(...args)=>{
  const response=await original(...args);
  if(args[0].endsWith('/memory-retrieval')){started.resolve();await gate.promise}
  return response;
 });
 let reason;
 const pending=ask('Spanish').catch(e=>{reason=e.message});
 await started.promise;
 await tick(t);
 const message=reason;
 gate.resolve();
 await pending;
 await turn();
 assert.match(message??'',/no se envió/i);
 assert.deepEqual(ctx.out.map(([route])=>route),['memory-retrieval']);
});

// Synthetic foreground and reconnect checks. No StoreKit or network.
for(const phase of ['profile','memory login','before send','headers','body','final login']){
 test('resume / overdue '+phase+' cannot start or return a late answer',async t=>{
  const ctx=scenario(t);
  let now=Date.UTC(2026,11,19,23,59,58),reads=0;
  t.mock.method(Date,'now',()=>now);
  const early=['profile','memory login','before send'].includes(phase);
  const lookup=ctx.lookup;
  ctx.lookup=table=>{
   if(phase==='profile'&&table==='profiles')now+=15001;
   return lookup(table);
  };
  ctx.session=()=>{
   reads++;
   if(phase==='memory login'&&reads===2||phase==='before send'&&reads===4)now+=15001;
   if(phase==='final login'&&reads===5)now+=120001;
   return ctx.live;
  };
  const original=globalThis.fetch;
  let bodyReads=0;
  t.mock.method(globalThis,'fetch',async(...args)=>{
   const response=await original(...args);
   if(!args[0].endsWith('/the-way-intelligence'))return response;
   if(phase==='headers')now+=120001;
   return {ok:true,json:async()=>{
    bodyReads++;
    if(phase==='body')now+=120001;
    return response.json();
   }};
  });
  await assert.rejects(ask(early?'English':'Spanish'),early?/was not sent/:/podría contar.*Membresía/);
  assert.equal(ctx.out.filter(([r])=>r==='the-way-intelligence').length,early?0:1);
  if(phase==='profile'||phase==='memory login')assert.equal(ctx.out.length,0);
  if(phase==='headers')assert.equal(bodyReads,0);
  if(phase==='body')assert.equal(reads,4);
 });
}
test('resume / a prompt answer still works across the UTC boundary',async t=>{
 const ctx=scenario(t);
 let now=Date.UTC(2026,11,19,23,59,58);
 t.mock.method(Date,'now',()=>now);
 ctx.session=()=>{now+=600;return ctx.live};
 assert.equal((await ask('English')).answer_summary,'fixture');
 assert.equal(ctx.out.length,2);
});

function foreground(t){
 const ctx=scenario(t);
 // One synthetic account with empty storage. Avoid a worker-thread race
 // while advancing only the foreground timer in this test.
 t.mock.method(crypto.subtle,'digest',async()=>new ArrayBuffer(32));
 t.mock.timers.enable({apis:['setTimeout']});
 const surface=Object.assign(new EventTarget(),{visibilityState:'visible'});
 const old=[globalThis.document,globalThis.window];
 globalThis.document=globalThis.window=surface;
 ctx.registrations=0;
 ctx.removals=0;
 globalThis.mockStore.addListener=async()=>{
  ctx.registrations++;
  if(ctx.registrationError)throw Error('fixture registration unavailable');
  return {remove:async()=>{ctx.removals++}};
 };
 const stopRefresh=billing.onCustomerBillingRefresh(()=>{ctx.refreshed=(ctx.refreshed??0)+1});
 ctx.begin=()=>{ctx.stop=billing.watchCustomerRecovery(account)};
 ctx.online=()=>surface.dispatchEvent(new Event('online'));
 ctx.show=()=>surface.dispatchEvent(new Event('visibilitychange'));
 ctx.scan=async()=>{
  await turn();t.mock.timers.tick(220);await turn();await turn();
 };
 t.after(()=>{
  ctx.stop?.();
  stopRefresh();
  delete globalThis.mockStore.addListener;
  [globalThis.document,globalThis.window]=old;
 });
 return ctx;
}
for(const reason of ['failed probe','stalled probe','registration error','disabled']){
 test('resume / passive recovery after '+reason,async t=>{
  const ctx=foreground(t),late=Promise.withResolvers();
  ctx.registrationError=reason==='registration error';
  if(reason==='failed probe')ctx.native=()=>{throw Error('offline')};
  if(reason==='stalled probe')ctx.native=()=>late.promise;
  if(reason==='disabled')ctx.native=()=>({enabled:false});
  ctx.begin();
  await turn();
  if(reason==='stalled probe')await tick(t);
  await ctx.scan();
  const prior=ctx.queueReads;
  ctx.native=()=>({enabled:true});
  ctx.registrationError=false;
  ctx.online();ctx.online();ctx.show();
  await ctx.scan();
  late.resolve({enabled:true});
  await turn();
  await ctx.scan();
  ctx.stop();
  ctx.online();ctx.show();
  await ctx.scan();
  const disabled=reason==='disabled';
  assert.equal(ctx.queueReads,disabled?0:prior+1);
  assert.equal(ctx.registrations,disabled?0:reason==='registration error'?2:1);
  assert.equal(ctx.removals,disabled?0:1);
  assert.ok(ctx.actions.every(x=>x==='status'));
 });
}
test('resume / a scan from an earlier login cannot refresh the new login',async t=>{
 const ctx=foreground(t);
 ctx.queue=()=>{ctx.live=login('b');return {transactions:[]}};
 ctx.begin();await ctx.scan();
 assert.equal(ctx.queueReads,1);
 assert.equal(ctx.refreshed??0,0);
 ctx.online();await ctx.scan();
 assert.equal(ctx.refreshed,1);
});
test('resume / a token refresh during a scan keeps the balance refresh',async t=>{
 const ctx=foreground(t);
 ctx.queue=()=>{ctx.live=login('a',2);return {transactions:[]}};
 ctx.begin();await ctx.scan();
 assert.equal(ctx.refreshed,1);
});

function v4(){
 return {family_profiles:[],ask_messages:[{body:'fixture'}],
  export_manifest:{schema_version:4,table_counts:{family_profiles:0,ask_messages:1}}};
}
for(const issue of ['missing count','orphan count','short chat','removed category','billing overlap','non-array']){
 test('resume / reject '+issue+' before combining billing and account history',async t=>{
  const ctx=scenario(t);
  const base=v4(),counts=base.export_manifest.table_counts;
  if(issue==='missing count')delete counts.ask_messages;
  if(issue==='orphan count')counts.memories=0;
  if(issue==='short chat')counts.ask_messages=2;
  if(issue==='removed category')delete base.ask_messages;
  if(issue==='non-array')base.ask_messages={body:'fixture'};
  if(issue==='billing overlap'){base.billing_daily_usage=[use];counts.billing_daily_usage=1}
  ctx.base=()=>base;
  await assert.rejects(exportAccountDataWithBilling(account),e=>e.message==='data_export_unavailable');
  assert.equal(ctx.listener,null);
  ctx.base=v4;
  const fresh=await exportAccountDataWithBilling(account);
  assert.deepEqual(fresh.export_manifest.table_counts.ask_messages,1);
  assert.deepEqual(fresh.billing_daily_usage,[use]);
 });
}
const {subscriptionHelp}=await import('./subscription-help-fragment.mjs');
for(const [lang,patterns] of [
 ['en',[/was not sent/i,/may count/i,/Refresh plan details/,/same SOLAPATH account/i,/do not (attach|send).*download/i]],
 ['es',[/no se envió/i,/puede contar/i,/Actualizar detalles de los planes/,/misma cuenta de SOLAPATH/i,/no (adjuntes|envíes).*descarga/i]]]){
 test('resume / unpublished support covers both interruption outcomes and private export recovery in '+lang,()=>{
  const section=subscriptionHelp('test@example.invalid').split('<section lang="'+lang+'"')[1].split('</section>')[0];
  for(const expression of patterns)assert.match(section,expression);
  assert.equal(section.match(/href=/g).length,3);
  assert.doesNotMatch(section,/\?body=|<form|<input|<script/i);
 });
}

// No bridge or server. The fake inbox remains pending until a simulated
// verification for the same login explicitly resolves.
for (const reason of ['replacement','refresh','timeout','wrong environment','hidden']) {
 test('inbox / paused recovery after '+reason,async t=>{
  const ctx=foreground(t), gate=Promise.withResolvers();
  const item={transactionId:'12345',signedTransaction:'synthetic.test.only'};
  const verified={data:{status:'already_bound',environment:'Production',transactionId:item.transactionId}};
  let confirmations=0,completions=0;
  ctx.status=()=>({status:'available',plan:'free',checkoutEnabled:false});
  ctx.queue=()=>({transactions:[item]});
  const read=globalThis.mockDB.functions.invoke;
  t.mock.method(globalThis.mockDB.functions,'invoke',async(name,options)=>{
    if(options.body.action==='status')return read(name,options);
    assert.equal(options.body.action,'claim');
    confirmations++;
    return confirmations===1?gate.promise:verified;
  });
  globalThis.mockStore.productionFinish=async({transactionId})=>{
    assert.equal(transactionId,item.transactionId);
    completions++;
    return {status:'finished',transactionId};
  };
  t.after(()=>{delete globalThis.mockStore.productionFinish});
  ctx.begin();await ctx.scan();
  assert.equal(confirmations,1);
  assert.equal(completions,0);
  if(reason==='replacement')ctx.live=login('new');
  if(reason==='refresh')ctx.live=login('a',4);
  if(reason==='hidden')document.visibilityState='hidden';
  if(reason==='timeout')await tick(t);
  gate.resolve(reason==='wrong environment'?{data:{...verified.data,environment:'Sandbox'}}:verified);
  await turn();await turn();
  assert.equal(completions,reason==='refresh'?1:0);
  document.visibilityState='visible';
  ctx.show();ctx.online();await ctx.scan();
  assert.equal(confirmations,reason==='refresh'?1:2);
  assert.equal(completions,1);
  ctx.online();await ctx.scan();
  assert.equal(completions,1);
 });
}
test('inbox / a replacement login stops the rest of an unfinished batch',async t=>{
 const ctx=foreground(t);
 ctx.status=()=>({status:'available',plan:'free',checkoutEnabled:false});
 ctx.queue=()=>({transactions:['101','102'].map(transactionId=>({transactionId,signedTransaction:'local.'+transactionId+'.only'}))});
 const seen=[],done=[];
 const read=globalThis.mockDB.functions.invoke;
 t.mock.method(globalThis.mockDB.functions,'invoke',async(name,options)=>{
   if(options.body.action==='status')return read(name,options);
   const transactionId=options.body.signedTransaction.split('.')[1];
   seen.push(transactionId);
   if(seen.length===1)ctx.live=login('replacement');
   return {data:{status:'bound',environment:'Production',transactionId}};
 });
 globalThis.mockStore.productionFinish=async({transactionId})=>{
   done.push(transactionId);return {status:'finished',transactionId};
 };
 t.after(()=>{delete globalThis.mockStore.productionFinish});
 ctx.begin();await ctx.scan();
 assert.deepEqual(seen,['101']);assert.deepEqual(done,[]);
 ctx.online();await ctx.scan();
 assert.deepEqual(seen,['101','101','102']);assert.deepEqual(done,['101','102']);
});

// Across midnight a delayed daily-limit error cannot identify the day
// charged. Do not tell the person their new allowance has been exhausted.
for(const es of [false,true])for(const crossDay of [true,false]){
 test('boundary / daily refusal '+(es?'es':'en')+' across reset='+crossDay,async t=>{
  const ctx=scenario(t);
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-19T23:59:59Z')});
  ctx.lookup=()=>({data:{memory_enabled:false}});
  let sent=0;
  t.mock.method(globalThis,'fetch',async url=>{
   assert.ok(url.endsWith('/the-way-intelligence'));
   sent++;
   return {ok:false,status:429,json:async()=>{
    if(crossDay)t.mock.timers.tick(2200);
    return {error:'limit_reached'};
   }};
  });
  await assert.rejects(ask(es?'Spanish':'English'),err=>{
   if(crossDay){
    assert.match(err.message,es?/Actualizar detalles de los planes/:/Refresh plan details/);
    assert.doesNotMatch(err.message,/reached your daily limit|Alcanzaste el límite/i);
   }else assert.match(err.message,/00:00 UTC/);
   return true;
  });
  assert.equal(sent,1);
 });
}

const historical={source_type:'bible_note',source_id:ids[0],created_at:'2026-12-18T12:00:00Z',
 scripture_reference:'Juan 1:1',topic:'Esperanza',factual_summary:'Nota de estudio',relevance_reason:'Study note'};
for(const [name,change] of [
 ['extra private fields',{internal:{raw:'UNLISTED'},owner_id:'UNLISTED'}],
 ['object topic',{topic:{note:'UNLISTED'}}],
 ['nested reference',{scripture_reference:['UNLISTED']}],
 ['nested reason',{relevance_reason:{debug:'UNLISTED'}}],
 ['unrecognized source',{source_type:'UNLISTED'}],
 ['current chat',{source_type:'ask_conversation',source_id:ids[1]}],
 ['valid Spanish note',{}]
]){
 test('boundary / memory lookup with '+name,async t=>{
  scenario(t);
  const sent=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
   if(url.endsWith('/memory-retrieval'))return Response.json({evidence:[{...historical,...change}]});
   sent.push(JSON.parse(options.body));
   return Response.json({validation_passed:true,answer_summary:'Respuesta'});
  });
  const reply=await fetchIntelligenceResponse('fixture',{id:account},'simple',[],undefined,'Spanish',undefined,ids[1]);
  assert.equal(reply.answer_summary,'Respuesta');
  assert.equal(sent.length,1);
  assert.doesNotMatch(JSON.stringify(sent),/UNLISTED/);
  if(['extra private fields','valid Spanish note'].includes(name))assert.deepEqual(sent[0].memory_evidence,[historical]);
  else assert.equal(sent[0].memory_evidence,undefined);
 });
}

for(const phase of ['status','family list','queue']){
 test('boundary / deferred timer after stale '+phase,async t=>{
  const ctx=scenario(t), gate=Promise.withResolvers(), started=Promise.withResolvers();
  const start=Date.UTC(2026,11,19,15);
  t.mock.timers.enable({apis:['Date'],now:start});
  const original=globalThis.mockDB.functions.invoke;
  if(phase==='queue')ctx.queue=()=>{started.resolve();return gate.promise};
  else t.mock.method(globalThis.mockDB.functions,'invoke',async(name,options)=>{
   if(options.body.action===(phase==='status'?'status':'family_list')){
    started.resolve();await gate.promise;
   }
   return original(name,options);
  });
  ctx.seats=[seat];
  const read=phase==='family list'?billing.loadFamilySharing(account):billing.loadCustomerBillingStatus();
  await started.promise;
  t.mock.timers.setTime(start+15500);
  gate.resolve({transactions:[]});
  if(phase==='family list')await assert.rejects(read,/billing_timeout/);
  else if(phase==='status')assert.deepEqual(await read,{enabled:false,unavailable:true});
  else assert.equal((await read).receiptCheck,'unavailable');
  if(phase==='family list')assert.deepEqual((await billing.loadFamilySharing(account)).seats,[seat]);
  else assert.equal((await billing.loadCustomerBillingStatus()).askAllowance.remaining,2);
 });
}
test('boundary / a delayed verification after sleep must wait for fresh confirmation',async t=>{
 const ctx=foreground(t);
 let now=Date.now(),attempts=0,finished=0;
 t.mock.method(Date,'now',()=>now);
 ctx.status=()=>({status:'available',plan:'free',checkoutEnabled:false});
 ctx.queue=()=>({transactions:[{transactionId:'321',signedTransaction:'test.only.fixture'}]});
 const original=globalThis.mockDB.functions.invoke;
 t.mock.method(globalThis.mockDB.functions,'invoke',async(name,opts)=>{
  if(opts.body.action==='status')return original(name,opts);
  assert.equal(opts.body.action,'claim');
  await turn();
  if(++attempts===1)now+=16000;
  return {data:{status:'already_bound',environment:'Production',transactionId:'321'}};
 });
 globalThis.mockStore.productionFinish=async()=>{finished++;return {status:'finished',transactionId:'321'}};
 t.after(()=>{delete globalThis.mockStore.productionFinish});
 ctx.begin();await ctx.scan();await turn();await turn();
 assert.equal(attempts,1);
 assert.equal(finished,0);
 ctx.online();await ctx.scan();await turn();await turn();
 assert.equal(attempts,2);
 assert.equal(finished,1);
});

test('boundary / every reviewed Memory reader keeps its own valid text',async t=>{
 scenario(t);
 const source=readFileSync(new URL('../../../supabase/functions/memory-retrieval/index.ts',import.meta.url),'utf8');
 const types=[...new Set([...source.matchAll(/source_type:\s*"([a-z_]+)"/g)].map(m=>m[1]))];
 assert.deepEqual(types.sort(),['ask_conversation','bible_note','bible_reading','bookmark','highlight','prayer','today_walk']);
 const records=types.map((source_type,i)=>({...historical,source_type,source_id:'source-'+i}));
 const input=[{...historical,topic:{debug:'UNLISTED'}},...records.map(e=>({...e,audit:'UNLISTED'}))];
 const requests=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(url.endsWith('/memory-retrieval'))return Response.json({evidence:input});
  requests.push(JSON.parse(options.body));
  return Response.json({validation_passed:true,answer_summary:'ok'});
 });
 await ask('English');
 assert.equal(requests.length,1);
 assert.deepEqual(requests[0].memory_evidence,records);
});
for(const es of [false,true]){
 test('boundary / bilingual reset instructions agree with the live component labels '+(es?'es':'en'),()=>{
  const language=es?'es':'en';
  const faq=readFileSync(new URL('../APP-STORE-SUBMISSION-DRAFT.md',import.meta.url),'utf8').split('\n')
    .find(line=>line.startsWith(es?'**Veo mi pregunta':'**My question is in Chat History'));
  const help=subscriptionHelp('offline@example.invalid').split('<section lang="'+language+'"')[1].split('</section>')[0];
  const screen=readFileSync(new URL('../../../src/screens/MembershipScreen.tsx',import.meta.url),'utf8');
  for(const text of [faq,help]){
   assert.ok(text.includes('00:00 UTC'));
   assert.ok(text.includes(es?'Actualizar detalles de los planes':'Refresh plan details'));
   assert.match(text,es?/consulta de ayer/:/yesterday’s question/);
   assert.match(text,es?/reflexiones diarias/:/daily reflections/);
  }
  assert.ok(screen.includes(es?'Actualizar detalles de los planes':'Refresh plan details'));
  assert.ok(screen.includes('00:00 UTC'));
 });
}

// Fake actions record the intended request and return a fixed result.
// No account data, native operation or persistent change is involved.
for(const action of ['family_accept','family_revoke','family_invite','request','withdraw']){
 for(const phase of ['status interrupted','response interrupted','refresh']){
  test('family login / '+action+' '+phase,async t=>{
   const ctx=scenario(t),calls=[];
   const review=action==='request'||action==='withdraw';
   const reply=()=>{
    calls.push(action);
    if(phase==='response interrupted')ctx.live=login('b');
   };
   t.mock.method(globalThis.mockDB.functions,'invoke',async(_,opts)=>{
    if(opts.body.action==='status'){
     if(phase==='refresh')ctx.live=login('a',1);
     return {data:{status:'available',plan:'family',checkoutEnabled:false}};
    }
    assert.equal(opts.body.action,action);
    assert.equal(opts.headers.Authorization,'Bearer '+ctx.live.data.session.access_token);
    reply();
    return {data:{status:'ok',result:action==='family_invite'?ids[0]:true}};
   });
   t.mock.method(globalThis.mockDB,'rpc',async(method,args)=>{
    assert.equal(method,action+'_family_adult_review');
    assert.deepEqual(args,{p_membership:ids[1]});
    reply();return {data:true};
   });
   if(phase==='status interrupted')ctx.native=async()=>{ctx.live=login('b');return {enabled:true}};
   const result=review?billing.updateFamilyReview(account,ids[1],action)
     :billing.manageCustomerFamilySeat(action==='family_invite'
       ?{action,familyId:ids[1],recipientId:other}:{action,invitationId:ids[0]},account);
   if(phase==='refresh')assert.equal(await result,true);
   else await assert.rejects(result,/account_changed/);
   assert.deepEqual(calls,phase==='status interrupted'?[]:[action]);
   assert.equal(ctx.queueReads,0);
  });
 }
}
test('family login / direct list rejects late data without inspecting checkout',async t=>{
 const ctx=scenario(t);
 ctx.status=()=>({status:'available',plan:'family',checkoutEnabled:false});
 Object.defineProperty(ctx,'seats',{get(){ctx.live=login('b');return [seat]}});
 await assert.rejects(billing.listCustomerFamilySeats(),/account_changed/);
 assert.equal(ctx.queueReads,0);
});
for(const kind of ['panel','review','invitation']){
 test('preflight / '+kind+' rejects a silent login change before dispatch',async t=>{
  const ctx=scenario(t),calls=[];
  let statusSeen=false,reads=0;
  ctx.session=()=>{
   if(statusSeen && ++reads===3)ctx.live=login('new');
   return ctx.live;
  };
  t.mock.method(globalThis.mockDB.functions,'invoke',async(_,opts)=>{
   if(opts.body.action==='status'){
    statusSeen=true;
    return {data:{status:'available',plan:'family',checkoutEnabled:false}};
   }
   calls.push(opts.body.action);
   return {data:{status:'ok',result:opts.body.action==='family_list'?[seat]:true}};
  });
  const original=globalThis.mockDB.rpc;
  t.mock.method(globalThis.mockDB,'rpc',async(method,args)=>{
   if(method==='get_my_family_adult_review')return original(method,args);
   calls.push(method);return {data:true};
  });
  const result=kind==='panel'?billing.loadFamilySharing(account):kind==='review'
    ?billing.updateFamilyReview(account,ids[1],'withdraw')
    :billing.manageCustomerFamilySeat({action:'family_accept',invitationId:ids[0]},account);
  await assert.rejects(result,/account_changed/);
  assert.deepEqual(calls,[]);
  assert.equal(ctx.queueReads,0);
 });
}
test('preflight / refreshed list preserves shared access without touching a receipt or reminder',async t=>{
 const ctx=scenario(t);
 let reminders=0;
 ctx.storage=()=>{reminders++;return null};
 ctx.status=()=>{ctx.live=login('a',1);return {status:'available',plan:'free',checkoutEnabled:false}};
 ctx.seats=[seat];
 assert.deepEqual(await billing.listCustomerFamilySeats(),[seat]);
 assert.equal(reminders,0);
 assert.equal(ctx.queueReads,0);
 assert.deepEqual(ctx.actions,['status','family_list']);
});
for(const [lang,refresh,advice] of [
 ['en','Refresh seats','check the result before repeating it'],
 ['es','Actualizar plazas','comprueba el resultado antes de repetirlo']
]){
 test('preflight / interrupted Family instructions match '+lang+' controls',()=>{
  const help=subscriptionHelp('test@example.invalid').split('<section lang="'+lang+'"')[1].split('</section>')[0];
  const component=readFileSync(new URL('../../../src/components/family/FamilySubscriptionSeats.tsx',import.meta.url),'utf8');
  assert.ok(component.includes(refresh));
  assert.ok(help.includes(refresh));
  assert.ok(help.includes(advice));
  assert.doesNotMatch(help,/\?body=|<form|<input|<script/i);
 });
}

// The invitation deadline is local context, never part of the service payload.
for(const phase of ['status','final login','exact boundary','one ms left','revoke']){
 test('handoff9 / Family deadline during '+phase,async t=>{
  let now=Date.parse('2026-12-19T20:00:00Z');
  const ctx=scenario(t),due=now+3000;
  const calls=[];
  let afterStatus=0,seen=false;
  t.mock.method(Date,'now',()=>now);
  ctx.session=()=>{
   if(seen&&++afterStatus===3&&phase==='final login')now=due+1;
   return ctx.live;
  };
  t.mock.method(globalThis.mockDB.functions,'invoke',async(_,opts)=>{
   if(opts.body.action==='status'){
    seen=true;
    if(phase!=='final login')now=due+(phase==='one ms left'?-1:phase==='exact boundary'?0:1);
    return {data:{status:'available',checkoutEnabled:false,plan:'free'}};
   }
   calls.push(opts.body);
   return {data:{status:'ok',result:true}};
  });
  const action={action:phase==='revoke'?'family_revoke':'family_accept',invitationId:seat.invitation_id};
  const allowed=phase==='one ms left'||phase==='revoke';
  const pending=billing.manageCustomerFamilySeat(action,account,due);
  if(allowed)assert.equal(await pending,true);
  else await assert.rejects(pending,/invitation_expired/);
  assert.deepEqual(calls,allowed?[{action:action.action,invitationId:seat.invitation_id}]:[]);
  assert.equal(ctx.queueReads,0);
 });
}
for(const stage of ['queue','claim'])for(const replacement of ['empty','changed proof','new item']){
 test('handoff9 / recovery event during '+stage+' then '+replacement,async t=>{
  const ctx=foreground(t),gate=Promise.withResolvers(),claims=[],finished=[];
  let notify;
  globalThis.mockStore.addListener=async(_,cb)=>{notify=cb;return {remove:async()=>{}}};
  const first={transactionId:'101',signedTransaction:'old.fixture.only'};
  const next={transactionId:replacement==='new item'?'202':'101',signedTransaction:'fresh.fixture.only'};
  ctx.status=()=>({status:'available',checkoutEnabled:false,plan:'free'});
  ctx.queue=async()=>{
   if(ctx.queueReads===1){
    if(stage==='queue')await gate.promise;
    return {transactions:[first]};
   }
   return {transactions:replacement==='empty'?[]:[next]};
  };
  const original=globalThis.mockDB.functions.invoke;
  t.mock.method(globalThis.mockDB.functions,'invoke',async(name,opts)=>{
   if(opts.body.action==='status')return original(name,opts);
   assert.equal(opts.body.action,'claim');
   const row=opts.body.signedTransaction===first.signedTransaction?first:next;
   claims.push(row.signedTransaction);
   if(row===first)await gate.promise;
   return {data:{status:'already_bound',environment:'Production',transactionId:row.transactionId}};
  });
  globalThis.mockStore.productionFinish=async({transactionId})=>{
   finished.push(transactionId);return {status:'finished',transactionId};
  };
  t.after(()=>{delete globalThis.mockStore.productionFinish});
  ctx.begin();await ctx.scan();
  assert.equal(ctx.queueReads,1);
  const expected=stage==='queue'?[]:[first.signedTransaction];
  assert.deepEqual(claims,expected);
  notify();notify();notify();
  gate.resolve();await turn();await turn();
  const early=[...finished];
  await ctx.scan();await ctx.scan();
  assert.deepEqual(early,[]);
  assert.equal(ctx.queueReads,2);
  assert.deepEqual(claims,replacement==='empty'?expected:[...expected,next.signedTransaction]);
  assert.deepEqual(finished,replacement==='empty'?[]:[next.transactionId]);
 });
}

for(const lang of ['English','Spanish'])for(const phase of ['profile','memory','evidence','final login','already sent']){
 test('handoff9 / Ask leaves at '+phase+' '+lang,async t=>{
  const ctx=scenario(t),pause=Promise.withResolvers(),gate=Promise.withResolvers();
  let current=true,n=0,remaining=1;
  const wait=async place=>{
   if(phase===place){pause.resolve();await gate.promise}
  };
  const lookup=ctx.lookup;
  ctx.lookup=async table=>{await wait(table==='profiles'?'profile':'memory');return lookup(table)};
  ctx.session=async()=>{if(++n===4)await wait('final login');return ctx.live};
  const send=globalThis.fetch;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
   const answer=url.endsWith('the-way-intelligence');
   if(answer)remaining--;
   const result=await send(url,options);
   await wait(answer?'already sent':'evidence');
   return result;
  });
  const result=fetchIntelligenceResponse('fixture',{id:account},'simple',[],undefined,lang,
    undefined,ids[0],undefined,()=>current);
  await pause.promise;current=false;gate.resolve();
  if(phase==='already sent')assert.equal((await result).answer_summary,'fixture');
  else await assert.rejects(result,lang==='English'?/not sent/:/No se envió/);
  assert.equal(remaining,phase==='already sent'?0:1);
  assert.deepEqual(ctx.out.map(([route])=>route),['profile','memory'].includes(phase)?[]:
   phase==='already sent'?['memory-retrieval','the-way-intelligence']:['memory-retrieval']);
 });
}

for(const resolution of ['finished','not_pending','failure']){
 test('handoff9 / changed queue during native finish '+resolution,async t=>{
  const ctx=foreground(t),gate=Promise.withResolvers(),calls=[],finished=[];
  const item=n=>({transactionId:String(n),signedTransaction:'test.row.'+n});
  let notify;
  globalThis.mockStore.addListener=async(_,cb)=>{notify=cb;return {remove:async()=>{}}};
  ctx.status=()=>({status:'available',checkoutEnabled:false,plan:'family'});
  ctx.queue=()=>({transactions:ctx.queueReads===1?[item(1),item(2)]:[item(1),item(3)]});
  const original=globalThis.mockDB.functions.invoke;
  t.mock.method(globalThis.mockDB.functions,'invoke',async(name,opts)=>{
   if(opts.body.action==='status')return original(name,opts);
   const transactionId=opts.body.signedTransaction.split('.').at(-1);
   calls.push(transactionId);
   return {data:{status:'already_bound',environment:'Production',transactionId}};
  });
  globalThis.mockStore.productionFinish=async({transactionId})=>{
   finished.push(transactionId);
   if(finished.length===1){
    await gate.promise;
    if(resolution==='failure')throw Error('interrupted');
    return {status:resolution,transactionId};
   }
   return {status:'finished',transactionId};
  };
  t.after(()=>{delete globalThis.mockStore.productionFinish});
  ctx.begin();await ctx.scan();
  assert.deepEqual(finished,['1']);
  notify();notify();await ctx.scan();
  assert.equal(ctx.queueReads,1);
  gate.resolve();await turn();await turn();await ctx.scan();
  const expected=resolution==='finished'?['1','3']:['1','1','3'];
  assert.deepEqual(calls,expected);assert.deepEqual(finished,expected);
  assert.equal(ctx.queueReads,2);
 });
}

for(const mode of ['same-profile replacement','different profile','refresh']){
 test('recovery11 / automatic preflight '+mode,async t=>{
  const ctx=foreground(t);
  let reads=0;
  ctx.session=()=>{
   if(++reads===2)ctx.live=mode==='refresh'?login('a',2):
     mode==='same-profile replacement'?login('b'):{data:{session:{user:{id:other},access_token:'other'}}};
   return ctx.live;
  };
  ctx.begin();await ctx.scan();
  assert.deepEqual(ctx.actions,mode==='refresh'?['status']:[]);
  assert.equal(ctx.queueReads,mode==='refresh'?1:0);
  assert.equal(ctx.refreshed??0,mode==='refresh'?1:0);
  ctx.live=login();ctx.online();await ctx.scan();
  assert.deepEqual(ctx.actions,mode==='refresh'?['status','status']:['status']);
  assert.equal(ctx.queueReads,mode==='refresh'?2:1);
 });
}

// The balance payload may be missing. A present but contradictory sharing
// marker must not silently turn a shared balance into personal access.
for(const [plan,marker] of [['free','true'],['free',1],['free',null],['family',true],['personal_plus',true]]){
 for(const offered of [false,true])test('recovery11 / inconsistent balance access '+plan+' '+JSON.stringify(marker)+' offered='+offered,async()=>{
  const ctx=fixture();
  const allowance={day:day(),remaining:1,limit:caps[plan],viaFamily:marker};
  ctx.status=()=>({status:'available',plan,checkoutEnabled:offered,dailyAsk:caps,askAllowance:allowance});
  const status=await billing.loadCustomerBillingStatus();
  assert.equal(status.enabled,true);
  assert.equal(status.plan,plan);
  assert.equal(status.checkoutEnabled,false);
  assert.equal(status.balanceConflict,true);
  assert.equal(status.askAllowance,undefined);
  assert.equal(status.dailyAsk,undefined);
  // Leave the verified membership and recovery accessible; a subsequent
  // valid reply can display a balance with the same checkout flag.
  delete allowance.viaFamily;
  const next=await billing.loadCustomerBillingStatus();
  assert.equal(next.checkoutEnabled,offered);
  assert.equal(next.askAllowance.remaining,1);
  assert.equal(next.balanceConflict,undefined);
  assert.ok(ctx.actions.every(action=>action==='status'));
 });
}

for(const [lang,rule,action,privateCopy] of [
 ['en',/even if you signed in again to the same account/i,/Request Data Export/,/Do not attach the download to a support email/],
 ['es',/aunque hayas vuelto a iniciar sesión en la misma cuenta/i,/Solicitar exportación de datos/,/No adjuntes la descarga a un correo de soporte/]
]){
 test('recovery11 / unpublished export help '+lang,()=>{
  const section=subscriptionHelp('test@example.invalid').split('<section lang="'+lang+'"')[1].split('</section>')[0];
  for(const pattern of [rule,action,privateCopy])assert.match(section,pattern);
  const screen=readFileSync(new URL('../../../src/screens/PrivacyCenterScreen.tsx',import.meta.url),'utf8');
  assert.match(screen,action);
  const draft=readFileSync(new URL('../APP-STORE-SUBMISSION-DRAFT.md',import.meta.url),'utf8');
  assert.match(draft,lang==='en'?/request a new export, even for the same account/:/solicita una nueva exportación, aunque uses la misma cuenta/);
 });
}

test('recovery11 / false share marker remains personal',async()=>{
 const ctx=fixture();
 ctx.status=()=>({status:'available',plan:'family',checkoutEnabled:false,askAllowance:{day:day(),limit:caps.family,remaining:0,viaFamily:false}});
 const status=await billing.loadCustomerBillingStatus();
 assert.equal(status.plan,'family');
 assert.equal(status.balanceConflict,undefined);
 assert.deepEqual(status.askAllowance,{day:day(),limit:caps.family,remaining:0});
 assert.equal(status.checkoutEnabled,false);
 assert.deepEqual(ctx.actions,['status']);
});
test('recovery11 / inconsistent sharing does not hide pending receipt',async()=>{
 const ctx=fixture();
 ctx.queue=()=>({transactions:[{}]});
 ctx.status=()=>({status:'available',plan:'family',checkoutEnabled:true,dailyAsk:caps,askAllowance:{day:day(),limit:caps.family,remaining:0,viaFamily:true}});
 const status=await billing.loadCustomerBillingStatus();
 assert.equal(status.balanceConflict,true);
 assert.equal(status.askAllowance,undefined);
 assert.equal(status.receiptCheck,'unfinished');
 assert.equal(status.checkoutEnabled,false);
 assert.deepEqual(ctx.actions,['status']);
});

for(const mode of ['rejects late','resolves late','unmount pending']){
 test('recovery12 / stalled native listener '+mode,async t=>{
  const ctx=foreground(t),late=Promise.withResolvers();
  const callbacks=[],removed=[];
  globalThis.mockStore.addListener=async(_event,callback)=>{
   const n=callbacks.length;
   callbacks.push(callback);
   if(n===0)return late.promise;
   return {remove:async()=>{removed.push(n)}};
  };
  ctx.begin();await ctx.scan();
  assert.equal(callbacks.length,1);
  assert.equal(ctx.queueReads,1);
  if(mode==='unmount pending'){
   ctx.stop();
   late.resolve({remove:async()=>{removed.push(0)}});
   await turn();await turn();
   callbacks[0]();await ctx.scan();
   assert.deepEqual(removed,[0]);assert.equal(ctx.queueReads,1);
   return;
  }
  t.mock.timers.tick(15001);await turn();await turn();
  // No retry simply because the timeout fired. An actual lifecycle event
  // must permit a new listener while passive foreground recovery still works.
  assert.equal(callbacks.length,1);
  ctx.online();ctx.show();await ctx.scan();
  const beforeLate=ctx.queueReads;
  try{
   assert.equal(callbacks.length,2);
   assert.equal(beforeLate,2);
  }finally{
   if(mode==='rejects late')late.reject(Error('fixture'));
   else late.resolve({remove:async()=>{removed.push(0)}});
   await turn();await turn();
  }
  callbacks[0]();await ctx.scan();
  assert.equal(ctx.queueReads,beforeLate);
  callbacks[1]();await ctx.scan();
  assert.equal(ctx.queueReads,beforeLate+1);
  ctx.stop();callbacks[1]();await ctx.scan();
  assert.equal(ctx.queueReads,beforeLate+1);
  assert.deepEqual(removed,mode==='resolves late'?[0,1]:[1]);
  assert.ok(ctx.actions.every(action=>action==='status'));
 });
}

test('recovery12 / Family sharing stays readable during paused receipt listener recovery',async t=>{
 const ctx=foreground(t),late=Promise.withResolvers();
 ctx.status=()=>({status:'available',plan:'free',checkoutEnabled:false,
  askAllowance:{day:day(),remaining:1,limit:caps.personal_plus,viaFamily:true}});
 ctx.seats=[seat];
 let registrations=0;
 globalThis.mockStore.addListener=async()=>++registrations===1?late.promise:{remove:async()=>{}};
 ctx.begin();await ctx.scan();
 try{
  assert.equal(registrations,1);
  const before=ctx.queueReads;
  const sharing=await billing.loadFamilySharing(account);
  assert.deepEqual(sharing.seats,[seat]);
  assert.equal(sharing.plan,'free');
  assert.equal(sharing.review.state,'approved');
  assert.equal(ctx.queueReads,before);
  const membership=await billing.loadCustomerBillingStatus();
  assert.equal(membership.checkoutEnabled,false);
  assert.equal(membership.askAllowance.viaFamily,true);
  assert.equal(ctx.queueReads,before);
  t.mock.timers.tick(15001);await turn();await turn();
  ctx.online();await ctx.scan();
  assert.equal(registrations,2);
  assert.equal(ctx.queueReads,before+1);
  assert.ok(ctx.actions.every(action=>['status','family_list'].includes(action)));
 }finally{late.resolve({remove:async()=>{}});await turn();await turn()}
});

for(const mode of ['same-profile replacement','different profile','refresh']){
 test('recovery13 / Family panel review preflight '+mode,async t=>{
  const ctx=scenario(t);
  ctx.status=()=>({status:'available',plan:'free',checkoutEnabled:false});
  ctx.seats=[seat];
  let reads=0,reviewReads=0;
  ctx.session=()=>{
   if(++reads===5)ctx.live=mode==='refresh'?login('a',2):
     mode==='same-profile replacement'?login('b'):{data:{session:{user:{id:other},access_token:'other'}}};
   return ctx.live;
  };
  const rpc=globalThis.mockDB.rpc;
  t.mock.method(globalThis.mockDB,'rpc',(...args)=>{reviewReads++;return rpc(...args)});
  const pending=billing.loadFamilySharing(account);
  if(mode==='refresh'){
   assert.deepEqual((await pending).seats,[seat]);assert.equal(reviewReads,1);
   assert.deepEqual(ctx.actions,['status','family_list']);
  }else{
   await assert.rejects(pending,/account_changed/);
   assert.equal(reviewReads,0,'no eligibility review RPC under the replacement login');
   assert.deepEqual(ctx.actions,['status']);
  }
  assert.equal(ctx.queueReads,0);
  ctx.live=login();ctx.session=()=>ctx.live;
  assert.equal((await billing.loadFamilySharing(account)).review.state,'approved');
 });
}

for(const outcome of ['malformed seats','stalled seats','replacement after list']){
 test('recovery13 / eligibility read waits for '+outcome,async t=>{
  const ctx=scenario(t);
  const read=globalThis.mockDB.functions.invoke,rpc=globalThis.mockDB.rpc;
  let reviewReads=0,ready=Promise.withResolvers(),late=Promise.withResolvers();
  ctx.status=()=>({status:'available',plan:'family',checkoutEnabled:false});
  t.mock.method(globalThis.mockDB,'rpc',(...args)=>{reviewReads++;return rpc(...args)});
  t.mock.method(globalThis.mockDB.functions,'invoke',async(name,options)=>{
   if(options.body.action!=='family_list')return read(name,options);
   ready.resolve();
   if(outcome==='stalled seats')return late.promise;
   if(outcome==='replacement after list')ctx.live=login('b');
   return {data:{status:'ok',result:outcome==='malformed seats'?[null]:[seat]}};
  });
  if(outcome==='stalled seats')t.mock.timers.enable({apis:['setTimeout']});
  const panel=billing.loadFamilySharing(account);
  const expected=assert.rejects(panel,outcome==='stalled seats'?/billing_timeout/:outcome==='malformed seats'?/invalid_seat/:/account_changed/);
  if(outcome==='stalled seats'){
   await ready.promise;await turn();
   t.mock.timers.tick(15001);await turn();late.resolve({data:{status:'ok',result:[seat]}});
  }
  await expected;
  assert.equal(reviewReads,0);assert.equal(ctx.queueReads,0);
 });
}
