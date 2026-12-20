// Node 24. Test the actual client modules with memory-only adapters.
// No external platform, auth service, network, native code or user data.
import {test,beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {subscriptionHelp} from './subscription-help-fragment.mjs';

const mocks={
 '@/lib/sermonRecordingStore':'export const readOwnedSermonSnapshot=(...a)=>globalThis.localRecordings(...a)',
 '@/lib/dataExportFile':'export const deliverDataExport=(...a)=>globalThis.localDelivery(...a)',
 './supabase':'export const supabase=globalThis.offlineReader',
 '../../supabase/functions/memory-retrieval/prayerTopic':'export const matchesPrayerTopic=()=>false',
 '../../supabase/functions/the-way-intelligence/askContext':'export const recentTurns=()=>[],versePointer=()=>undefined',
 '@/lib/supabase':'export const supabase=globalThis.offlineReader',
 '@/lib/secureStorage':'export const checkoutStorage={read:async()=>null}',
 '@capacitor/core':'export const Capacitor={getPlatform:()=>"ios"},registerPlugin=()=>globalThis.offlineBridge',
 '@/lib/dataExport':'export class DataExportError extends Error{constructor(){super("data_export_unavailable")}}'
};
registerHooks({resolve(key,ctx,next){
 if(Object.hasOwn(mocks,key))return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(mocks[key])};
 if(key==='./sameLogin')return next('./sameLogin.ts',ctx);
 if(/^@\/lib\/(transcriptionCleanupQueue|transcriptionRecoveryJournal|sameLogin)$/.test(key))
  return next('../../../src/lib/'+key.slice(6)+'.ts',{...ctx,parentURL:import.meta.url});
 if(!/^(file:|node:|\.\.\/)/.test(key))throw Error('unexpected import');
 return next(key,ctx);
},load(url,ctx,next){
 const result=next(url,ctx);
 if(!url.endsWith('/src/lib/intelligenceService.ts'))return result;
 return {...result,source:"import.meta.env={VITE_SUPABASE_URL:'https://offline.invalid',VITE_SUPABASE_ANON_KEY:'local'};"+result.source};
}});
globalThis.fetch=()=>assert.fail('offline only');
const id=n=>'81000000-0000-4100-8100-'+String(n).padStart(12,'0');
const owner=id(1),chat=id(2),job=id(3),peer=id(4);
const login=(sid='one',revision=1)=>({user:{id:owner},access_token:'fake.'+
 Buffer.from(JSON.stringify({sub:owner,session_id:sid,revision})).toString('base64url')+'.local'});
let f;
const notice='PRIVATE_FIXTURE';
const listeners=new Set();
const api=globalThis.offlineReader={
 auth:{
  getSession:async()=>{await f.at('login');return {data:{session:f.login}}},
  getUser:async()=>{await f.at('identity '+(++f.auth));return {data:{user:{id:owner}}}},
  onAuthStateChange(cb){listeners.add(cb);return {data:{subscription:{unsubscribe:()=>listeners.delete(cb)}}}}
 },
 rpc(name,body){
  assert.equal(name,'start_ask_chat_v1');
  return {async abortSignal(){
   f.chat=body.p_chat;f.actions.push('start');
   await f.at('start');
   return f.ambiguous?{error:{},status:503}:{data:{chat:f.chat,account:owner,message:id(9)},status:200};
  }};
 },
 from(table){
  let operation='',offset=0;
  const parent=()=>({id:f.chat,user_id:owner,archived_at:f.archived?'2026-12-18T10:00:00Z':null});
  return {
   select(){return this},eq(){return this},is(){return this},order(){return this},
   range(n){offset=n;operation='page';return this},limit(){operation='list';return this},
   insert(value){operation=value.role;return this},
   update(){operation='archive';return this},delete(){operation='delete';return this},
   abortSignal(){
    if(operation==='list')return (async()=>{await f.at('list');return {data:[parent()]}})();
    if(operation==='page')return (async()=>{
     assert.equal(table,'ask_messages');
     await f.at('page '+offset);
     return {count:f.count,data:[{id:id(10+offset),user_id:owner,conversation_id:f.chat,role:'user',body:notice}]};
    })();
    return this;
   },
   async maybeSingle(){
    if(table==='profiles')return {data:{memory_enabled:false}};
    assert.equal(table,'ask_conversations');
    f.parents++;
    await f.at('parent');
    return {data:f.archived||f.removed?null:parent()};
   },
   async single(){
    f.actions.push(operation);
    await f.at(operation);
    if(table==='ask_messages')return {data:{id:id(8),user_id:owner,conversation_id:f.chat,role:operation}};
    return {data:{...parent(),archived_at:operation==='archive'?'2026-12-18T10:00:00Z':null}};
   }
  };
 },
 functions:{invoke:async(_,opts)=>{
  if(opts.body.action==='status'){
   await f.at('status');
   return {data:{status:'available',checkoutEnabled:false,plan:'family',...f.status}};
  }
  assert.equal(opts.body.action,'claim');
  f.actions.push('claim');
  await f.at('claim');
  return {data:{status:'already_bound',transactionId:'101',environment:'Production'}};
 }}
};
async function inventory(name){
 f.actions.push(name);
 await f.at('inventory');
 return {transactions:f.rows??(f.empty?[]:[{transactionId:'101',signedTransaction:'fixture.test.only'}])};
}
globalThis.offlineBridge={
 productionCheckoutStatus:async()=>({enabled:true}),
 productionRestore:()=>inventory('restore'),
 productionTransactions:()=>inventory('receipts'),
 productionFinish:async()=>{f.actions.push('finish');await f.at('finish');return {transactionId:'101',status:'finished'}}
};
const history=await import('../../../src/lib/ownedAskHistory.ts');
const {restoreCustomerMembership:recover,loadCustomerBillingStatus:balance}=await import('../../../src/lib/customerAppleSubscriptions.ts');
const {exportWithCleanupQueue:collect}=await import('../../../src/lib/dataExportCleanup.ts');
const {rememberTerminalCleanup}=await import('../../../src/lib/transcriptionCleanupQueue.ts');
beforeEach(()=>{
 f={at:async()=>{},login:login(),chat,parents:0,actions:[],count:1,auth:0};
 const local=new Map();
 globalThis.localStorage={getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)};
 rememberTerminalCleanup(localStorage,owner,job);
 rememberTerminalCleanup(localStorage,peer,id(5));
});
afterEach(()=>assert.equal(listeners.size,0));

const read=()=>history.readConversation(owner,chat);
const first=()=>history.startAskChat(owner,notice,'theology','en');
const operations={
 list:()=>history.recentConversations(owner),
 parent:read,'page 1':read,start:first,
 user:()=>history.saveTurn(owner,chat,{role:'user',body:notice}),
 assistant:()=>history.saveTurn(owner,chat,{role:'assistant',body:notice,response_language:'es',structured_payload:{answer_summary:notice}}),
 archive:()=>history.changeConversation(owner,chat,'archive'),
 delete:()=>history.changeConversation(owner,chat,'delete')
};
for(const [stage,operation] of Object.entries(operations)){
 for(const refresh of [false,true])test('Ask / '+stage+(refresh?' refresh':' replacement login'),async()=>{
  let hit=false;
  f.count=2;
  f.at=async where=>{if(where===stage){hit=true;f.login=refresh?login('one',2):login('two')}};
  if(refresh)await operation();
  else await assert.rejects(operation(),e=>e.message==='account_changed');
  assert.ok(hit);
  assert.ok(f.actions.length<=1);
 });
}
for(const field of ['archived','removed'])test('Ask / '+field+' while reading second page',async()=>{
 f.count=2;
 f.at=async stage=>{if(stage==='page 1')f[field]=true};
 await assert.rejects(read(),/history_unavailable/);
 assert.equal(f.parents,2);
 assert.deepEqual(f.actions,[]);
});
test('Ask / ambiguous opening save cannot resume generation in a replacement login',async()=>{
 f.ambiguous=true;
 f.at=async stage=>{if(stage==='page 0')f.login=login('two')};
 await assert.rejects(first(),/account_changed/);
 assert.deepEqual(f.actions,['start']);
});
for(const stage of ['login','start','user','assistant','page 0']){
 test('Ask / transport ignores cancellation at '+stage,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const late=Promise.withResolvers();
  f.at=where=>where===stage?late.promise:Promise.resolve();
  let error;
  const work=(operations[stage]??(stage==='login'?first:read))().catch(e=>{error=e.message});
  await tick();t.mock.timers.tick(12001);await tick();
  const before=error,actions=[...f.actions];
  late.resolve();await work;await tick();
  assert.match(before??'',/history_unavailable|conversation_unconfirmed|message_unconfirmed|account_changed/);
  assert.deepEqual(f.actions,actions);
  assert.equal(f.actions.length,['user','assistant','start'].includes(stage)?1:0);
  assert.equal((await history.readConversation(owner,f.chat)).length,1);
 });
}

for(const explicit of [false,true])for(const phase of ['status','inventory','empty','claim','finish','refresh']){
 test('Manual recovery / '+(explicit?'restore':'receipt check')+' '+phase,async()=>{
  const route=explicit?'restore':'receipts';
  f.empty=phase==='empty';
  f.at=async stage=>{
   if(phase==='refresh')f.login=login('one','token-'+stage);
   else if(stage===(phase==='empty'?'inventory':phase))f.login=login('new');
  };
  if(phase==='refresh')assert.deepEqual(await recover(explicit),{verified:1,unresolved:0});
  else await assert.rejects(recover(explicit),/account_changed/);
  const expected=phase==='status'?[]:['inventory','empty'].includes(phase)?[route]:
    phase==='claim'?[route,'claim']:[route,'claim','finish'];
  assert.deepEqual(f.actions,expected);
  f.at=async()=>{};f.empty=true;f.actions=[];
  assert.deepEqual(await recover(false),{verified:0,unresolved:0});
  assert.deepEqual(f.actions,['receipts']);
 });
}
const exportRecords=async()=>{await f.at('records');return {fixture:notice}};
for(const stage of ['identity 1','records','identity 2','identity 3']){
 for(const interrupt of ['cancel','sign-out'])test('Download / '+interrupt+' at '+stage,async()=>{
  const gate=Promise.withResolvers(),began=Promise.withResolvers(),stop=new AbortController();
  f.at=async where=>{if(where===stage){began.resolve();await gate.promise}};
  let reason;
  const pending=collect(exportRecords,owner,stop.signal).catch(e=>{reason=e.message});
  await began.promise;
  if(interrupt==='cancel')stop.abort();
  else for(const cb of [...listeners])cb('SIGNED_OUT',null);
  await tick();
  const released=reason==='data_export_unavailable'&&listeners.size===0;
  f.at=async()=>{};
  const retry=await collect(exportRecords,owner);
  gate.resolve();await pending;
  assert.ok(released);
  assert.deepEqual(retry.local_device_data.pending_completed_transcription_cleanup,[{job_id:job}]);
  assert.ok(!JSON.stringify(retry).includes(id(5)));
 });
}
for(const stage of ['identity 1','identity 2','identity 3'])test('Download / stalled '+stage,async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const late=Promise.withResolvers();
 f.at=async where=>{if(where===stage)await late.promise};
 let result;
 const pending=collect(exportRecords,owner).catch(e=>{result=e.message});
 await tick();t.mock.timers.tick(15001);await tick();
 const stopped=result==='data_export_unavailable'&&listeners.size===0;
 late.resolve();await pending;
 assert.ok(stopped);
});

test('Opening save / fast lost response reconciles one exact question without replay',async()=>{
 f.ambiguous=true;
 assert.equal(await first(),f.chat);
 assert.deepEqual(f.actions,['start']);
 assert.equal(f.parents,2);
});
for(const style of ['resolved','rejected'])test('Opening save / delayed '+style+' response after suspension',async t=>{
 const start=Date.now();
 t.mock.method(Date,'now',()=>start);
 f.at=async stage=>{
  if(stage==='start'){
   t.mock.method(Date,'now',()=>start+12_100);
   if(style==='rejected')throw new Error('transport');
  }
 };
 await assert.rejects(first(),/conversation_unconfirmed/);
 assert.equal(f.parents,0);
 assert.deepEqual(f.actions,['start']);
});

for(const sync of [true,false])test('Delayed inventory / '+(sync?'long sync stays exclusive':'passive read can retry'),async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const late=Promise.withResolvers(),began=Promise.withResolvers();
 f.at=async phase=>{if(phase==='inventory'){began.resolve();await late.promise}};
 let observed;
 const pending=recover(sync).then(v=>{observed=v},e=>{observed=e.message});
 await began.promise;
 t.mock.timers.tick(15001);await tick();
 f.at=async()=>{};
 if(sync){
  assert.equal(observed,undefined);
  await assert.rejects(recover(false),/purchase_busy/);
  late.resolve();await pending;
  assert.deepEqual(observed,{verified:1,unresolved:0});
  assert.deepEqual(f.actions,['restore','claim','finish']);
 }else{
  assert.equal(observed,'billing_timeout');
  assert.deepEqual(await recover(false),{verified:1,unresolved:0});
  late.resolve();await pending;await tick();
  assert.deepEqual(f.actions,['receipts','receipts','claim','finish']);
 }
});
test('Delayed inventory / replacement at first finish stops remaining proofs',async()=>{
 f.rows=['101','102'].map(transactionId=>({transactionId,signedTransaction:'fixture.test.only'}));
 f.at=async stage=>{if(stage==='finish')f.login=login('two')};
 await assert.rejects(recover(false),/account_changed/);
 assert.deepEqual(f.actions,['receipts','claim','finish']);
});
for(const step of [1,2,3])test('Download deadline / identity '+step+' returns with a delayed timer',async t=>{
 const start=Date.now();
 t.mock.method(Date,'now',()=>start);
 f.at=async stage=>{
  if(stage==='identity '+step)t.mock.method(Date,'now',()=>start+15100);
 };
 await assert.rejects(collect(exportRecords,owner),/data_export_unavailable/);
 assert.equal(f.auth,step);
 assert.equal(listeners.size,0);
});

for(const [language,historyLabel,checkLabel,restoreLabel,warning,copy,receipt,avoid] of [
 ['en','Chat History','Check receipts','Restore purchases','Check History before sending again.',
  'before leaving','original account and check its receipts again','Avoid buying the plan again'],
 ['es','Historial','Verificar recibos','Restaurar compras','Revisa el historial antes de volver a enviarla.',
  'antes de salir del chat','cuenta original y vuelve a verificar los recibos','Evita volver a comprar el plan']
])test('Review / recovery instructions reflect '+language+' controls and warnings',()=>{
 const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
 const ask=read('../../../src/screens/AskScreen.tsx'),membership=read('../../../src/screens/MembershipScreen.tsx');
 const html=subscriptionHelp('offline@example.invalid').split('<section lang="'+language+'"')[1].split('</section>')[0];
 const faq=read('../APP-STORE-SUBMISSION-DRAFT.md').split('\n').find(line=>line.startsWith(
  language==='en'?'**What if my question or answer':'**¿Qué hago si no se guarda'));
 assert.ok(ask.includes("chatHistory: '"+historyLabel+"'"));
 assert.ok(ask.includes(warning));
 for(const text of [ask,html,faq])assert.ok(text.includes(copy));
 for(const label of [checkLabel,restoreLabel])assert.ok(membership.includes("'"+label+"'"));
 for(const label of [historyLabel,checkLabel,restoreLabel])assert.ok(html.includes('<strong>'+label+'</strong>'));
 assert.ok(html.indexOf(checkLabel)<html.indexOf(restoreLabel));
 assert.ok(html.includes(receipt)&&html.includes(avoid));
 assert.match(html,language==='en'?/somewhere private before leaving/:/lugar privado antes de salir/);
 assert.doesNotMatch(html,/\?body=|<form|<input|<script/i);
});

// Compose real client methods directly. The fixture supplies the counter.
// This checks refresh behavior, not server reservation rules or UI events.
const {fetchIntelligenceResponse:ask}=await import('../../../src/lib/intelligenceService.ts');
for(const shared of [false,true])for(const language of ['English','Spanish']){
 test('Saved answer / '+language+' late save after last use, shared='+shared,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const day=new Date().toISOString().slice(0,10);
  const allowance={day,limit:7,remaining:1,...(shared?{viaFamily:true}:{})};
  f.status={plan:shared?'free':'family',askAllowance:allowance};
  const original=await balance();
  assert.equal(original.askAllowance.remaining,1);
  assert.equal(original.checkoutEnabled,false);
  const es=language==='Spanish';
  const chatId=await history.startAskChat(owner,notice,'theology',es?'es':'en');
  let requests=0;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
   assert.equal(url,'https://offline.invalid/functions/v1/the-way-intelligence');
   assert.equal(JSON.parse(opts.body).response_language,language);
   requests++;
   f.status.askAllowance={...allowance,remaining:0};
   return Response.json({validation_passed:true,answer_summary:'fixture'});
  });
  const answer=await ask(notice,{id:owner},'simple',[],undefined,language,undefined,chatId);
  const gate=Promise.withResolvers(),began=Promise.withResolvers();
  f.at=async stage=>{if(stage==='assistant'){began.resolve();await gate.promise}};
  let state;
  const save=history.saveTurn(owner,chatId,{role:'assistant',body:answer.answer_summary,
   structured_payload:answer,response_language:es?'es':'en'}).catch(e=>{state=e.message});
  await began.promise;t.mock.timers.tick(12001);await tick();
  assert.equal(state,'message_unconfirmed');
  f.login=login('second');
  const updated=await balance();
  assert.equal(updated.askAllowance.remaining,0);
  assert.equal(!!updated.askAllowance.viaFamily,shared);
  assert.equal(updated.checkoutEnabled,false);
  gate.resolve();await save;await tick();
  assert.equal(requests,1);
  assert.deepEqual(f.actions,['start','assistant']);
  assert.equal((await balance()).askAllowance.remaining,0);
 });
}

const {listCustomerFamilySeats:seats}=await import('../../../src/lib/customerAppleSubscriptions.ts');
for(const [plan,shared] of [['free',true],['family',false],['personal_plus',false]]){
 for(const mode of ['replacement','different account','token refresh','temporary switch']){
  test('crossing / Ask balance '+plan+' '+mode,async t=>{
   let sends=0,token,logins=0;
   const original=f.login;
   const change=()=>{
    f.login=mode==='token refresh'?login('one',2):mode==='different account'
      ?{user:{id:peer},access_token:'peer'}:login('other');
   };
   t.mock.method(globalThis.offlineBridge,'productionCheckoutStatus',async()=>{
    if(mode!=='temporary switch')change();
    return {enabled:true};
   });
   f.at=async stage=>{
    if(stage==='login'&&++logins===2&&mode==='temporary switch')change();
   };
   const allowance={day:new Date().toISOString().slice(0,10),limit:7,remaining:0,...(shared?{viaFamily:true}:{})};
   t.mock.method(api.functions,'invoke',async(_,opts)=>{
    sends++;token=opts.headers.Authorization;
    if(mode==='temporary switch')f.login=original;
    return {data:{plan,status:'available',checkoutEnabled:false,askAllowance:allowance}};
   });
   const status=await balance();
   if(mode==='token refresh'){
    assert.equal(sends,1);
    assert.equal(token,'Bearer '+f.login.access_token);
    assert.deepEqual(status.askAllowance,allowance);
    assert.equal(status.checkoutEnabled,false);
   }else{
    assert.equal(sends,0);
    assert.deepEqual(status,{enabled:false,unavailable:true});
   }
   assert.deepEqual(f.actions,[]);
  });
 }
}
for(const explicit of [false,true])test('crossing / receipt preflight login, restore='+explicit,async t=>{
 let sends=0;
 t.mock.method(globalThis.offlineBridge,'productionCheckoutStatus',async()=>{
  f.login=login('other');return {enabled:true};
 });
 f.at=async stage=>{if(stage==='status')sends++};
 await assert.rejects(recover(explicit),/account_changed/);
 assert.equal(sends,0);
 assert.deepEqual(f.actions,[]);
});

for(const [date,valid] of [
 ['2026-02-29T10:00:00Z',false],['2027-04-31T10:00:00-05:00',false],
 ['2028-02-29T24:00:00Z',false],['2026-12-20T10:30:00',false],
 ['2026-12-20',false],['1',false],['2027-01-01T00:00:00+22:00',false],
 ['2028-02-29T00:00:00.000001+14:00',true],['2026-12-20T23:59:59-06:00',true],
 ['2020-02-29T00:00:00Z',true]
])test('crossing / Family expiry '+date,async t=>{
 const good={invitation_id:job,family_id:chat,purchaser_id:owner,recipient_id:peer,
  expires_at:'2028-03-01T01:00:00.000Z',state:'pending'};
 const item={...good,expires_at:date,state:date.startsWith('2020')?'accepted':'pending'};
 const invoke=api.functions.invoke;
 let result=[item];
 t.mock.method(api.functions,'invoke',async(name,opts)=>opts.body.action==='family_list'?
  {data:{status:'ok',result}}:invoke(name,opts));
 if(valid)assert.deepEqual(await seats(),[item]);
 else{
  await assert.rejects(seats(),/invalid_seat/);
  result=[good];
  assert.deepEqual(await seats(),[good]);
 }
 assert.deepEqual(f.actions,[]);
});

for(const [lang,ready,download,retry,warning,reopen] of [
 ['en','Export ready','Download JSON File','Try Again','We could not remove a temporary export file','reopen the app'],
 ['es','Exportación lista','Descargar archivo JSON','Intentar de nuevo','No pudimos eliminar un archivo temporal de exportación','vuelve a abrir la app']
])test('crossing / Review export recovery '+lang,()=>{
 const read=p=>readFileSync(new URL('../../../src/'+p,import.meta.url),'utf8');
 const ui=read('screens/PrivacyCenterScreen.tsx');
 const help=subscriptionHelp('offline@example.invalid').split('<section lang="'+lang+'"')[1].split('</section>')[0];
 for(const label of [ready,download,retry]){
  assert.ok(ui.includes("'"+label+"'"));
  assert.ok(help.includes('<strong>'+label+'</strong>'));
 }
 assert.ok((lang==='en'?read('lib/dataExportFile.ts'):ui).includes(warning));
 assert.ok(help.includes(warning)&&help.toLowerCase().includes(reopen));
 assert.match(help,lang==='en'?/Do not attach the download/:/No adjuntes la descarga/);
 assert.doesNotMatch(help,/<form|<input|<script/i);
 const links=Array.from(help.matchAll(/href="(mailto:[^"]+)"/g),m=>m[1]);
 assert.deepEqual(links,['mailto:offline@example.invalid?subject=SOLAPATH%20subscription%20help']);
});

// Run the actual submit function with synthetic screen state. This exercises
// the boundaries between modules. It cannot verify rendering or navigation.
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
const screen=readFileSync(new URL('../../../src/screens/AskScreen.tsx',import.meta.url),'utf8');
const submitSource=screen.slice(screen.indexOf('async function submitQuestion('),screen.indexOf('function handleSuggestionTap('));
assert.ok(submitSource.startsWith('async function submitQuestion('));
const submitJS=stripTypeScriptTypes(submitSource)+'\nsubmitQuestion';
for(const askLang of ['en','es'])for(const existing of [null,chat])
 for(const phase of ['consent','question saved','answer received','before save','token refresh']){
 test('crossing / Ask submit '+askLang+(existing?' follow-up ':' opening ')+phase,async t=>{
  const noop=()=>{},activeRequestIdRef={current:null};
  const allowance={day:new Date().toISOString().slice(0,10),remaining:1,limit:7,viaFamily:true};
  f.status={plan:'free',askAllowance:allowance};
  let sent=0,error=null,token,displayed=0;
  const shift=when=>{
   if(when===phase)f.login=login('replacement');
   if(phase==='token refresh')f.login=login('one',when);
  };
  t.mock.method(globalThis,'fetch',async(_,options)=>{
   sent++;token=options.headers.Authorization;
   f.status.askAllowance={...allowance,remaining:0};
   return Response.json({validation_passed:true,answer_summary:'synthetic reply'});
  });
  const submit=runInNewContext(submitJS,{
   owner,askLang,crypto,Error,activeRequestIdRef,historyVersion:{current:0},thread:[],
   profile:{id:owner},theologicalDepth:'simple',isNearBottomRef:{},followUpRef:{current:null},
   t:{questionFailed:'question',answerFailed:'answer',answerInterrupted:'interrupted',responseFailed:'response'},
   setError:v=>{error=v},setInput:noop,setThread:value=>{if(typeof value==='function'){displayed++;shift('before save')}},setThinking:noop,vibrate:noop,
   setShowSourceViewer:noop,setShowBiblicalBasis:noop,setActiveResponseForModal:noop,
   setDismissedProposals:noop,setConversationStarted:noop,
   ensureAiConsent:async()=>{shift('consent');return true},
   confirmAskLogin:history.confirmAskLogin,startAskChat:history.startAskChat,saveTurn:history.saveTurn,
   setConversationId:()=>shift('question saved'),
   fetchIntelligenceResponse:async(...args)=>{const a=await ask(...args);shift('answer received');return a}
  });
  await submit(notice,existing,'passage');
  const expected=phase==='consent'?[]:[existing?'user':'start'];
  if(phase==='token refresh')expected.push('assistant');
  assert.deepEqual(f.actions,expected);
  const count=['answer received','before save','token refresh'].includes(phase)?1:0;
  assert.equal(displayed,['before save','token refresh'].includes(phase)?1:0);
  assert.equal(sent,count);
  assert.equal((await balance()).askAllowance.remaining,1-count);
  assert.equal(activeRequestIdRef.current,null);
  if(phase==='question saved')assert.match(error,askLang==='es'?/sesión cambió/:/session changed/);
  else if(phase==='token refresh'){
   assert.equal(error,null);
   assert.equal(token,'Bearer '+login('one','question saved').access_token);
  }else assert.equal(error,phase==='consent'?'question':phase==='answer received'?'interrupted':'answer');
 });
}

const {shareDeviceSermonExport:recordings}=await import('../../../src/lib/deviceSermonExport.ts');
const {trackLogin}=await import('../../../src/lib/sameLogin.ts');
const privacySource=readFileSync(new URL('../../../src/screens/PrivacyCenterScreen.tsx',import.meta.url),'utf8');
const verifySource=privacySource.split('const verifyExportLogin = useCallback(')[1].split(', [profile.id]);')[0];
const verifyJS=stripTypeScriptTypes('const verify = '+verifySource+'\nverify');
for(const stage of ['user','session','combined','before share']){
 for(const elapsed of [14999,15000,16001])test('handoff9 / account file '+stage+' '+elapsed,async t=>{
  let now=1000,sessionReads=0;
  const loginRef={current:trackLogin(f.login)};
  const verify=runInNewContext(verifyJS,{supabase:api,profile:{id:owner},mounted:{current:true},
   exportLogin:loginRef,trackLogin,Date,setTimeout,clearTimeout});
  t.mock.method(Date,'now',()=>now);
  f.at=async step=>{
   if(step.startsWith('identity'))now+=stage==='user'?elapsed:stage==='combined'?8000:0;
   if(step==='login'){
    sessionReads++;
    now+=stage==='combined'?elapsed-8000:stage==='user'?0:elapsed;
   }
  };
  const op=verify(new AbortController(),stage!=='before share');
  if(elapsed>=15000)await assert.rejects(op,/export_session_changed/);
  else await op;
  assert.equal(sessionReads,stage==='user'&&elapsed>=15000?0:1);
  f.at=async()=>{};
  await verify(new AbortController(),true);
 });
}
for(const phase of ['session 1','identity 1','session 2','snapshot','identity 2','session 3','session 4']){
 test('handoff9 / recording export resumes late at '+phase,async t=>{
  let now=1,sessions=0,shares=0;
  t.mock.method(Date,'now',()=>now);
  f.at=async stage=>{
   if(stage==='login')stage='session '+(++sessions);
   if(stage===phase)now+=15000;
  };
  globalThis.localRecordings=async who=>{
   assert.equal(who,owner);await f.at('snapshot');
   return {recordings:[],captures:[{id:job,profileId:owner,fileName:job+'.m4a',startedAt:'2026-12-19T00:00:00Z'}]};
  };
  globalThis.localDelivery=async(data,_,signal,confirm)=>{
   assert.equal(data.export_manifest.pending_capture_count,1);
   await confirm();assert.equal(signal.aborted,false);shares++;return 'completed';
  };
  await assert.rejects(recordings(owner,()=>{}),/device_recording_export_unavailable/);
  assert.equal(shares,0);assert.equal(listeners.size,0);
  f.at=async()=>{};
  assert.equal(await recordings(owner,()=>{}),'completed');
  assert.equal(shares,1);
 });
}
const resetSource=screen.slice(screen.indexOf('function startNewChat()'),screen.indexOf('async function updateHistory('));
for(const phase of ['before write','preparing answer','sent'])for(const existing of [null,chat]){
 test('handoff9 / New Chat during '+phase+(existing?' follow-up':' opening'),async t=>{
  const noop=()=>{},ref=()=>({current:0}),activeRequestIdRef={current:null};
  const entered=Promise.withResolvers(),gate=Promise.withResolvers();
  let sent=0,displayed=0,reads=0;
  const wait=async stage=>{if(phase===stage){entered.resolve();await gate.promise}};
  f.at=async stage=>{if(stage==='login'&&++reads===3)await wait('before write')};
  const original=api.from;
  t.mock.method(api,'from',table=>{
   const query=original(table);
   if(table==='profiles')query.maybeSingle=async()=>{await wait('preparing answer');return {data:{memory_enabled:false}}};
   return query;
  });
  t.mock.method(globalThis,'fetch',async()=>{sent++;await wait('sent');return Response.json({validation_passed:true,answer_summary:'fixture'})});
  const [submit,reset]=runInNewContext(stripTypeScriptTypes(resetSource+submitSource)+'\n[submitQuestion,startNewChat]',{
   owner,crypto,Error,askLang:'en',activeRequestIdRef,historyVersion:ref(),listVersion:ref(),thread:[],
   profile:{id:owner},theologicalDepth:'simple',isNearBottomRef:ref(),followUpRef:{current:null},
   t:{},setError:noop,setInput:noop,setThread:v=>{if(typeof v==='function')displayed++},setThinking:noop,
   vibrate:noop,setShowSourceViewer:noop,setShowBiblicalBasis:noop,setActiveResponseForModal:noop,
   setDismissedProposals:noop,setConversationStarted:noop,setConversationId:noop,setFamilyHandoffActive:noop,
   setSermonHandoffActive:noop,setShowTextSizeMenu:noop,setShowSettingsMenu:noop,setShowChatHistory:noop,
   ensureAiConsent:async()=>true,confirmAskLogin:history.confirmAskLogin,startAskChat:history.startAskChat,
   saveTurn:history.saveTurn,fetchIntelligenceResponse:ask
  });
  const operation=submit(notice,existing,'passage');
  await entered.promise;reset();activeRequestIdRef.current='new turn';gate.resolve();await operation;
  assert.equal(activeRequestIdRef.current,'new turn');
  assert.equal(displayed,0);assert.equal(sent,phase==='sent'?1:0);
  const writes=phase==='before write'?[]:[existing?'user':'start'];
  if(phase==='sent')writes.push('assistant');
  assert.deepEqual(f.actions,writes);
 });
}
for(const [lang,button,refresh,warning,seat] of [
 ['en','New Chat','Refresh plan details','may count','Refresh seats'],
 ['es','Nuevo chat','Actualizar detalles de los planes','puede contar','Actualizar plazas']
])test('handoff9 / review interrupted chat and invite '+lang,()=>{
 const help=subscriptionHelp('offline@example.invalid').split('<section lang="'+lang+'"')[1].split('</section>')[0];
 const family=readFileSync(new URL('../../../src/components/family/FamilySubscriptionSeats.tsx',import.meta.url),'utf8');
 const paragraph=help.split('<p>').find(x=>x.includes('<strong>'+button+'</strong>'))?.split('</p>')[0];
 assert.ok(screen.includes("newChat: '"+button+"'"));
 const faq=readFileSync(new URL('../APP-STORE-SUBMISSION-DRAFT.md',import.meta.url),'utf8')
   .split('\n').find(s=>s.includes('**'+button+'**')&&s.includes('**'+refresh+'**'));
 assert.ok(faq?.includes('00:00 UTC'));
 assert.match(faq,lang==='en'?/original chat for a late reply/:/llegó la respuesta al chat original/);
 for(const phrase of [warning,'<strong>'+refresh+'</strong>'])assert.ok(paragraph?.includes(phrase));
 assert.ok(family.includes("'"+seat+"'"));
 const invite=help.split('<p>').find(x=>x.includes('<strong>'+seat+'</strong>')).split('</p>')[0];
 assert.match(invite,lang==='en'?/expires while you wait/:/vence mientras esperas/);
});

for(const mode of ['same-profile replacement','different profile','refresh']){
 test('recovery11 / manual preflight '+mode,async()=>{
  let n=0,statusReads=0;
  const origin=f.login;
  f.at=async where=>{
   if(where==='login'&&++n===2){
    f.login=mode==='refresh'?login('one',2):mode==='different profile'?{...origin,user:{id:peer}}:login('two');
   }
   if(where==='status')statusReads++;
  };
  f.empty=true;
  const pending=recover(false);
  if(mode==='refresh'){
   assert.deepEqual(await pending,{verified:0,unresolved:0});
   assert.equal(statusReads,1);
   assert.deepEqual(f.actions,['receipts']);
  }else{
   await assert.rejects(pending,/account_changed/);
   assert.equal(statusReads,0,'do not read the replacement session’s Membership status');
   assert.deepEqual(f.actions,[]);
  }
  f.login=origin;f.at=async()=>{};f.actions=[];
  assert.deepEqual(await recover(false),{verified:0,unresolved:0});
 });
}

for(const outcome of ['late replacement','late refresh','stalled login','initial signed-out callback']){
 test('recovery11 / wrapper boundary '+outcome,async t=>{
  let collected=0,localReads=0;
  const collector=async()=>{collected++;return {fixture:true}};
  const read=localStorage.getItem;
  t.mock.method(localStorage,'getItem',(...args)=>{localReads++;return read(...args)});
  if(outcome==='initial signed-out callback'){
   const register=api.auth.onAuthStateChange;
   t.mock.method(api.auth,'onAuthStateChange',cb=>{
    const handle=register(cb);
    cb('INITIAL_SESSION',null);
    return handle;
   });
  }else if(outcome==='stalled login'){
   const gate=Promise.withResolvers(),started=Promise.withResolvers();
   t.mock.timers.enable({apis:['setTimeout']});
   f.at=async stage=>{if(stage==='login'){started.resolve();await gate.promise}};
   let reason;
   const pending=collect(collector,owner).catch(e=>{reason=e.message});
   await started.promise;
   t.mock.timers.tick(15001);await tick();
   const stopped=reason==='data_export_unavailable'&&listeners.size===0;
   gate.resolve();await pending;
   assert.ok(stopped);
   assert.equal(collected,0);
   assert.equal(localReads,0);
   return;
  }else{
   f.at=async stage=>{
    if(stage==='identity 2')f.login=outcome==='late refresh'?login('one',2):login('two');
   };
  }
  if(outcome==='late refresh'){
   await collect(collector,owner);
   assert.equal(collected,1);assert.ok(localReads>0);
  }else{
   await assert.rejects(collect(collector,owner),/data_export_unavailable/);
   assert.equal(collected,outcome==='late replacement'?1:0);
   assert.equal(localReads,0);
  }
 });
}

test('recovery11 / replacement event releases a stalled collector before retry',async()=>{
 const started=Promise.withResolvers(),late=Promise.withResolvers();
 const old=collect(async()=>{started.resolve();await late.promise;return {expired:notice}},owner);
 let reason;
 const settled=old.catch(e=>{reason=e.message});
 await started.promise;
 f.login=login('new');
 for(const cb of [...listeners])cb('SIGNED_IN',f.login);
 await tick();
 try {
  assert.equal(reason,'data_export_unavailable');
  assert.equal(listeners.size,0);
  const retry=await collect(async()=>({fresh:true}),owner);
  assert.equal(retry.fresh,true);
  assert.deepEqual(retry.local_device_data.pending_completed_transcription_cleanup,[{job_id:job}]);
  assert.equal(listeners.size,0);
 }finally{late.resolve();await settled}
});

// Exercise the actual history restoration mapping, not a separate copy.
const restoreChatSource=screen.slice(screen.indexOf('async function loadConversation('),screen.indexOf('async function loadConversationList()'));
const restoreChatJS=stripTypeScriptTypes(restoreChatSource)+'\nloadConversation';
const oldAnswer=()=>({
 answer_summary:'Saved structured answer',recommended_scripture:[{reference:'John 1:1',reading_objective:'Read',reason:'Context'}],
 biblical_basis:[{reference:'John 1:1',relevance:'Context',contextual_note:'Read',is_primary:true}],
 confessional_sources:[],historical_sources:[],modern_sources:[],scripture_sources:[],
 validation_passed:true,validation_warnings:[],memory_proposals:[],
 verification_state:'ALL_SOURCES_VERIFIED',source_confidence:'verified'
});
for(const [name,change] of [
 ['legacy text',()=>null],
 ['invalid recommendation',x=>({...x,recommended_scripture:[{reference:'John 1:1',reason:{private:'not display text'}}]})],
 ['invalid basis',x=>({...x,biblical_basis:[{reference:'John 1:1',relevance:['bad']}]})],
 ['invalid warning',x=>({...x,validation_passed:false,validation_warnings:[null]})],
 ['invalid source array',x=>({...x,scripture_sources:{}})],
 ['invalid source row',x=>({...x,modern_sources:[null]})],
 ['unsafe source group',x=>({...x,modern_sources:[{source_type:'__proto__',verified:true}]})],
 ['unsafe reference link',x=>({...x,scripture_sources:[{source_type:'scripture',verified:true,url:'javascript:fixture'}]})],
 ['invalid source title',x=>({...x,scripture_sources:[{source_type:'scripture',verified:true,work:{bad:true}}]})],
 ['invalid memory proposal',x=>({...x,memory_proposals:[null]})],
 ['invalid personal context',x=>({...x,personal_context_items:[null]})],
 ['invalid optional section',x=>({...x,application:{bad:true}})],
 ['invalid revelation response',x=>({...x,divine_revelation_claim_detected:true,divine_revelation_response:7})],
 ['invalid testing flow',x=>({...x,scripture_testing_flow:{prayer:{bad:true}}})],
 ['invalid inline context',x=>({...x,inline_references:[null]})],
 ['invalid followup context',x=>({...x,last_assistant_context:{topic:'Good',scripture_references:[null]}})],
 ['valid legacy structured',x=>x],
 ['valid rich structured',x=>({...x,
  scripture_sources:[{source_type:'scripture',verified:true,source_id:null,author:null,work:'Bible',section:'John 1',citation:'Reference',url:'https://example.invalid/scripture'}],
  memory_proposals:[{type:'BIBLE_STUDY',content:'Synthetic preference',sensitivity:'normal',reason:'Fixture',requires_explicit_opt_in:true}],
  personal_context_items:[{source_type:'prayer',topic:'Fixture',factual_summary:'Example'}],
  scripture_testing_flow:{what_scripture_clearly_teaches:'Text',prayer:null},
  inline_references:[{display_text:'John 1:1',canonical_book:'John',chapter:1,verse_start:1,verse_end:1,role:'primary'}],
  last_assistant_context:{topic:'Fixture',scripture_references:[{canonical_book:'John',chapter:1,verse_start:1,verse_end:1,role:'primary'}]}
 })],
]){
 test('recovery12 / saved Ask '+name,async()=>{
  const source=oldAnswer(),payload=change(source);
  let thread,chosen,error,reads=0;
  const noop=()=>{};
  const restore=runInNewContext(restoreChatJS,{
   readConversation:async(ownerId,chatId)=>{assert.equal(ownerId,owner);assert.equal(chatId,chat);reads++;return [
    {id:id(12),role:'user',body:'Saved question'},
    {id:id(13),role:'assistant',body:'Original saved text',structured_payload:payload,response_language:'es'}
   ]},
   isRestorableAskPayload:history.isRestorableAskPayload,
   owner,historyVersion:{current:0},activeRequestIdRef:{current:'old'},t:{historyFailed:'history unavailable'},
   setError:v=>{error=v},setThinking:noop,setSermonHandoffActive:noop,setFamilyHandoffActive:noop,
   setActiveResponseForModal:noop,setShowSourceViewer:noop,setShowBiblicalBasis:noop,setDismissedProposals:noop,
   setInput:noop,setThread:v=>{thread=v},setConversationId:v=>{chosen=v},setConversationStarted:noop
  });
  await restore(chat);
  assert.equal(reads,1);assert.equal(error,null);assert.equal(chosen,chat);assert.equal(thread[0].body,'Saved question');
  const answer=thread[1].response,valid=name.startsWith('valid ');
  assert.equal(answer.answer_summary,valid?'Saved structured answer':'Original saved text');
  if(valid){assert.equal(answer,payload);assert.equal(answer.recommended_scripture.length,1)}
  else{
   assert.equal(answer.verification_state,'SOURCES_UNAVAILABLE');
   assert.equal(answer.validation_passed,false);
   assert.equal(answer.recommended_scripture.length,0);
   assert.equal(answer.memory_proposals.length,0);
  }
  assert.deepEqual(f.actions,[]);
 });
}

const exportPrepareSource=privacySource.split('const handleExport = useCallback(')[1].split(', [profile.id, es, exportCollector, extendedExport, verifyExportLogin]);')[0];
const exportPrepareJS=stripTypeScriptTypes('const prepare = '+exportPrepareSource+'\nprepare');
for(const es of [false,true])for(const mode of ['silent replacement','token refresh']){
 test('recovery12 / export screen handoff '+(es?'es':'en')+' '+mode,async()=>{
  const profile={id:owner},mounted={current:true},exportTask={current:null},exportLogin={current:null};
  const noop=()=>{};
  let data=null,error=null,read=0,collectorReads=0,preparing;
  const realVerify=runInNewContext(verifyJS,{supabase:api,profile,mounted,exportLogin,trackLogin,Date,setTimeout,clearTimeout});
  const verify=async(...args)=>{
   const result=await realVerify(...args);
   if(++read===1)f.login=mode==='token refresh'?login('one',2):login('new');
   return result;
  };
  const prepare=runInNewContext(exportPrepareJS,{
   AbortController,profile,mounted,exportTask,exportLogin,es,extendedExport:false,
   verifyExportLogin:verify,exportWithCleanupQueue:collect,
   exportCollector:async()=>{collectorReads++;return {fixture:notice}},
   setExporting:x=>{preparing=x},setExportData:x=>{data=x},setExportError:x=>{error=x},setDownloadError:noop,vibrate:noop
  });
  await prepare();
  assert.equal(preparing,false);assert.equal(exportTask.current,null);
  if(mode==='token refresh'){assert.equal(collectorReads,1);assert.equal(data.fixture,notice);assert.equal(error,null)}
  else{assert.equal(collectorReads,0);assert.equal(data,null);assert.match(error,es?/Inténtalo de nuevo/:/Please try again/)}
  assert.equal(listeners.size,0);
 });
}

for(const [lang,rule,disclaimer] of [
 ['en',/saved text with sources unavailable/i,/not a newly generated answer/i],
 ['es',/texto guardado.*fuentes.*(disponibles|disponibilidad)/i,/No es una respuesta recién generada/i]
])test('recovery12 / bilingual saved text guidance '+lang,()=>{
 const fragment=subscriptionHelp('offline@example.invalid').split('<section lang="'+lang+'"')[1].split('</section>')[0];
 const draft=readFileSync(new URL('../APP-STORE-SUBMISSION-DRAFT.md',import.meta.url),'utf8').split('\n').find(line=>line.startsWith(lang==='en'?'**What if my question or answer':'**¿Qué hago si no se guarda'));
 for(const source of [fragment,draft]){
  assert.match(source,rule);assert.match(source,disclaimer);
 }
 assert.ok(screen.includes(lang==='en'?"copy: 'Copy'":"copy: 'Copiar'"));
 assert.ok(screen.includes("verification_state: 'SOURCES_UNAVAILABLE'"));
});

// Selecting a saved chat is also an interruption, even while its read is
// outstanding. Compose the two real screen callbacks without rendering.
for(const phase of ['before write','preparing answer','sent'])for(const readFails of [false,true]){
 test('recovery13 / history selection '+phase+' '+(readFails?'read fails':'loaded'),async t=>{
  const waiting=Promise.withResolvers(),release=Promise.withResolvers(),historyRead=Promise.withResolvers();
  const activeRequestIdRef={current:null},ref=()=>({current:0}),noop=()=>{};
  let sent=0,displayed=0,reads=0,chosen,error,thinking;
  const wait=async place=>{if(phase===place){waiting.resolve();await release.promise}};
  f.at=async stage=>{if(stage==='login'&&++reads===3)await wait('before write')};
  const from=api.from;
  t.mock.method(api,'from',table=>{
   const query=from(table);
   if(table==='profiles')query.maybeSingle=async()=>{await wait('preparing answer');return {data:{memory_enabled:false}}};
   return query;
  });
  t.mock.method(globalThis,'fetch',async()=>{sent++;await wait('sent');return Response.json({validation_passed:true,answer_summary:'fixture'})});
  const priorChat=id(25);
  const [submit,open]=runInNewContext(stripTypeScriptTypes(submitSource+restoreChatSource)+'\n[submitQuestion,loadConversation]',{
   owner,crypto,Error,askLang:'en',activeRequestIdRef,historyVersion:ref(),thread:[],
   profile:{id:owner},theologicalDepth:'simple',isNearBottomRef:ref(),followUpRef:{current:null},
   t:{historyFailed:'history failed',historyInterrupted:'check original chat and Membership'},setError:v=>{error=v},setInput:noop,
   setThread:v=>{if(typeof v==='function')displayed++},setThinking:v=>{thinking=v},
   vibrate:noop,setShowSourceViewer:noop,setShowBiblicalBasis:noop,setActiveResponseForModal:noop,
   setDismissedProposals:noop,setConversationStarted:noop,setConversationId:value=>{chosen=value},
   setFamilyHandoffActive:noop,setSermonHandoffActive:noop,
   ensureAiConsent:async()=>true,confirmAskLogin:history.confirmAskLogin,startAskChat:history.startAskChat,
   saveTurn:history.saveTurn,fetchIntelligenceResponse:ask,isRestorableAskPayload:history.isRestorableAskPayload,
   readConversation:async(a,c)=>{assert.equal(a,owner);assert.equal(c,priorChat);return historyRead.promise}
  });
  const operation=submit(notice,chat,'passage');
  await waiting.promise;
  const opened=open(priorChat);
  const interrupted=activeRequestIdRef.current===null&&thinking===false;
  release.resolve();await operation;
  if(readFails)historyRead.reject(Error('fixture'));
  else historyRead.resolve([{id:id(26),role:'user',body:'Earlier saved question'}]);
  await opened;
  assert.ok(interrupted,'must invalidate original turn before awaiting the selected chat');
  assert.equal(activeRequestIdRef.current,null);
  assert.equal(sent,phase==='sent'?1:0);
  assert.equal(displayed,0);
  if(readFails){assert.match(error,/history failed.*check original chat and Membership/);assert.notEqual(chosen,priorChat)}
  else{assert.equal(error,null);assert.equal(chosen,priorChat)}
  assert.deepEqual(f.actions,phase==='before write'?[]:phase==='sent'?['user','assistant']:['user']);
 });
}

for(const [lang,selection,failed,warning] of [
 ['en',/open(?:ed)? a saved chat in History/i,/failed history read|saved chat does not open/i,/Check the original chat and Membership before resending/],
 ['es',/abr(?:es|iste) un chat guardado en el Historial/i,/falla la lectura del Historial|chat guardado no se abre/i,/Revisa el chat original y Membresía antes de volver a enviar la pregunta/]
])test('recovery13 / reviewer history selection help '+lang,()=>{
 const fragment=subscriptionHelp('offline@example.invalid').split('<section lang="'+lang+'"')[1].split('</section>')[0];
 const draft=readFileSync(new URL('../APP-STORE-SUBMISSION-DRAFT.md',import.meta.url),'utf8')
  .split('\n').find(line=>line.startsWith(lang==='en'?'**My question is in Chat History':'**Veo mi pregunta'));
 for(const text of [fragment,draft]){
  assert.match(text,selection);assert.match(text,failed);
  assert.match(text,lang==='en'?/original chat/:/chat original/);
 }
 assert.match(screen,warning);
 assert.match(screen,/if \(version === historyVersion.current\) setError\(interrupted \?/);
});
