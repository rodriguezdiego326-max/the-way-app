// Node 24 only. No account, native bridge, service, compiler build or checkout.
// Exercise the seams changed since the pinned CI sources, not their original suites.
import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
const root=new URL('../../../',import.meta.url);
const read=path=>readFileSync(new URL(path,root),'utf8');
const src=path=>read('src/'+path);
const doubles={
 '@/lib/supabase':'export const supabase=globalThis.fixtureApi',
 '@/lib/secureStorage':'export const checkoutStorage={read:async()=>null}',
 '@capacitor/core':'export const Capacitor={getPlatform:()=>"ios"},registerPlugin=()=>({productionCheckoutStatus:async()=>({enabled:true})})'
};
registerHooks({
 resolve(key,ctx,next){
  if(Object.hasOwn(doubles,key))return {url:'data:text/javascript,'+encodeURIComponent(doubles[key]),shortCircuit:true};
  if(key==='./sameLogin')return next('./sameLogin.ts',ctx);
  if(/^@\/lib\/(dataExport\w*|transcriptionRecoveryJournal|transcriptionCleanupQueue)$/.test(key))
   return {url:new URL('src/'+key.slice(2)+'.ts',root).href,shortCircuit:true};
  if(!/^(file:|node:|\.\.\/)/.test(key))throw Error('offline only');
  return next(key,ctx);
 },
 load(url,ctx,next){
  const mod=next(url,ctx);
  if(url.endsWith('/customerAppleSubscriptions.ts'))return {...mod,source:mod.source+'\nexport {requireCheckout};'};
  if(url.endsWith('/ownerAskSnapshot.ts'))return {...mod,source:"import.meta.env={VITE_SOLAPATH_OWNER_READS:'metadata-v1'};\n"+mod.source};
  return mod;
 }
});
globalThis.fetch=()=>assert.fail('network unavailable');
globalThis.localStorage={getItem:()=>null};
const id=n=>'71000000-0000-4100-8100-'+String(n).padStart(12,'0');
const buyer=id(1),adult=id(2),family=id(3),chat=id(4);
const today=()=>new Date().toISOString().slice(0,10);
const limits={free:3,personal_plus:7,family:11};
const listeners=new Set();
const stamp='2026-12-18T10:00:00Z';
const counted=rows=>({...rows,table_counts:Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,v.length]))});
let f;
function setup(who){
 const shared=who===adult;
 const link={id:id(5),family_profile_id:family,role:shared?'ADULT':'OWNER'};
 const limit=shared?limits.personal_plus:limits.family;
 f={who,link,revoke:false,invalid:false,households:0,denials:0,errors:[],
  plan:shared?'free':'family',balance:{day:today(),limit,remaining:0,...(shared?{viaFamily:true}:{})},
  tables:{
   profiles:[{id:who,display_name:'Fixture'}],
   family_account_memberships:[{...link,profile_id:who}],
   family_profiles:[{id:family,profile_id:buyer,family_name:'Example'}],
   family_prayers:[{id:id(6),family_profile_id:family,title:'Retained prayer'}],
   ask_conversations:[{id:chat,user_id:who,title:'Interrupted'}],
   ask_messages:[{id:id(7),user_id:who,conversation_id:chat,role:'user',body:'Question only'},
    {id:id(8),user_id:shared?buyer:adult,conversation_id:id(9),role:'user',body:'OTHER_ACCOUNT'}]
  }};
}
function payload(name){
 const header={profile_id:f.who,schema_version:1};
 const scope={...header,scope_memberships:[f.link]};
 switch(name){
  case 'export_my_push_records_v1':return {...header,...counted({push_devices:[],push_deliveries:[]})};
  case 'export_my_billing_records_v1':{
   const rows=Object.fromEntries(Object.keys(BILLING_EXPORT_FIELDS).map(k=>[k,[]]));
   rows.billing_daily_usage=[{day_utc:today(),feature:'ask',used:f.balance.limit}];
   return {...header,...counted(rows)};
  }
  case 'export_my_community_records_v1':return {...scope,...counted({
   community_app_roles:[],community_church_profiles:[],community_circles:[],community_family_invitations:[],
   community_sermons:[],community_family_memberships:[{family_reference:family,role:f.link.role,joined_at:stamp}]})};
  case 'export_my_former_household_invitations_v1':return {...scope,...counted({former_household_invitation_history:[]})};
  case 'export_my_communication_preferences_v1':return {schema_version:1,communication_preferences:[]};
  case 'export_my_communication_email_history_v1':return {schema_version:1,communication_email_enrollments:[],communication_email_unsubscribe_tests:[]};
  default:f.errors.push(name);throw Error('unexpected RPC');
 }
}
globalThis.fixtureApi={
 auth:{
  getSession:async()=>({data:{session:{user:{id:f.who},access_token:'synthetic-'+(f.login??1)}}}),
  async getUser(){
   if(f.invalid){f.denials++;return {data:{user:null},error:Error('synthetic sign-out')}}
   return {data:{user:{id:f.who}}};
  },
  onAuthStateChange(cb){listeners.add(cb);return {data:{subscription:{unsubscribe:()=>listeners.delete(cb)}}}}
 },
 from(table){
  let key,value,start,end;
  return {select(){return this},eq(k,v){key=k;value=v;return this},order(){return this},
   range(a,b){start=a;end=b;return this},
   async abortSignal(){
    const rows=(f.tables[table]??[]).filter(row=>row[key]===value);
    if(table==='family_prayers'&&rows.length){f.households++;if(f.revoke)f.invalid=true}
    return {data:structuredClone(rows.slice(start,end+1)),count:rows.length};
   }};
 },
 rpc(name,args){return {async abortSignal(){
  if(name==='solapath_owner_snapshot'){
   assert.deepEqual(args,{p_view:'catalog'});
   if(f.swap)f.login=2;
   return {data:[{id:'fixture',title:'Catalog',level:1,author:null,section:null,kind:'scripture',tags:['fixture']}]};
  }
  return {data:payload(name)};
 }}},
 functions:{invoke:async(_,opts)=>{
  assert.equal(opts.body.action,'status');
  return {data:{status:'available',plan:f.plan,checkoutEnabled:false,askAllowance:f.balance}};
 }}
};
afterEach(()=>{assert.equal(listeners.size,0);assert.deepEqual(f.errors,[])});
const {exportUserData,exportPersonalAccountData}=await import('@/lib/dataExport');
const {exportAccountDataWithEmailHistory}=await import('@/lib/dataExportEmailHistory');
const {exportWithCleanupQueue}=await import('@/lib/dataExportCleanup');
const {BILLING_EXPORT_FIELDS}=await import('@/lib/dataExportBilling');
const {loadCustomerBillingStatus,requireCheckout}=await import('../../../src/lib/customerAppleSubscriptions.ts');
for(const [v,reader,who] of [[1,exportUserData,buyer],[3,exportPersonalAccountData,adult],[9,exportAccountDataWithEmailHistory,adult]]){
 test('silent revocation v'+v+' then original login with last use spent',async()=>{
  setup(who);
  f.revoke=true;
  // No auth event. The session locally appears present until a user read fails.
  await assert.rejects(exportWithCleanupQueue(reader,who),/data_export_unavailable/);
  assert.equal(f.households,1);assert.ok(f.denials>0);assert.equal(listeners.size,0);
  f.revoke=f.invalid=false;f.login=2;
  const [file,screen]=await Promise.all([exportWithCleanupQueue(reader,who),loadCustomerBillingStatus()]);
  assert.equal(file.export_manifest.schema_version,v);
  assert.equal(file.family_prayers[0].title,'Retained prayer');
  assert.equal(file.ask_messages.length,1);
  assert.equal(file.ask_messages[0].body,'Question only');
  assert.doesNotMatch(JSON.stringify(file),/OTHER_ACCOUNT|synthetic-/);
  assert.equal(screen.checkoutEnabled,false);assert.equal(screen.askAllowance.remaining,0);
  assert.equal(!!screen.askAllowance.viaFamily,who===adult);
  if(v===9)assert.equal(file.billing_daily_usage[0].used,screen.askAllowance.limit);
 });
}

for(const swap of [false,true])test('owner catalog import and concurrent private export, replacement='+swap,async()=>{
 setup(buyer);f.swap=swap;
 const screen=src('screens/AdminSourceScreen.tsx');
 const path=screen.match(/import \{ ownerCatalog, ownerSnapshotsEnabled \} from '([^']+)'/)[1];
 const url=new URL(path+'.ts',new URL('src/screens/AdminSourceScreen.tsx',root));
 assert.equal(url.href,new URL('src/lib/ownerAskSnapshot.ts',root).href);
 const {ownerCatalog}=await import(url.href);
 const [catalog,account]=await Promise.allSettled([ownerCatalog(),exportUserData(buyer)]);
 assert.equal(account.status,'fulfilled');
 assert.doesNotMatch(JSON.stringify(account.value),/Catalog|OTHER_ACCOUNT/);
 assert.equal(catalog.status,swap?'rejected':'fulfilled');
 if(swap)assert.equal(catalog.reason.message,'owner_unavailable');
 else assert.doesNotMatch(JSON.stringify(catalog.value),/Question only|Retained prayer/);
});

// Execute the actual screen callback up to its boundary with the client.
// Intercept there and call only the pure access/terms validator. No purchase.
const screen=src('screens/MembershipScreen.tsx');
const select=(from,to)=>{
 const start=screen.indexOf(from),end=screen.indexOf(to,start+1);
 assert.ok(start>=0&&end>start);return screen.slice(start,end);
};
const quote=stripTypeScriptTypes(select('const dailyAsk =','// Do not keep a previous')+
 select('const checkout = async','const recoverPurchases = async')+'\ncheckout');
const review=read('tests/subscriptions/APP-STORE-SUBMISSION-DRAFT.md');
for(const [language,who] of [['en',buyer],['en',adult],['es',buyer],['es',adult]]){
 for(const phase of ['paused','day changed','cap changed','last use','access lost']){
  test('screen to quote guard '+language+' '+(who===adult?'shared':'purchaser')+' '+phase,async()=>{
   setup(who);
   const es=language==='es',paused=phase==='paused';
   const original={...f.balance,remaining:1};
   const billing={enabled:true,checkoutEnabled:!paused,plan:f.plan,dailyAsk:limits,askAllowance:original};
   const latest=structuredClone(billing);
   if(phase==='day changed')latest.askAllowance.day='2000-01-01';
   if(phase==='cap changed')latest.askAllowance.limit++;
   if(phase==='last use')latest.askAllowance.remaining=0;
   if(phase==='access lost'){
    latest.plan='free';latest.askAllowance={day:today(),limit:limits.free,remaining:0};
   }
   let calls=0,notice='',checked=false,handed,probes=0;
   const noop=()=>{};
   const product={id:'fixture',price:'original'};
   const callback=runInNewContext(quote,{
    billing,stagingFamilyCheckoutEnabled:false,canPurchase:!paused,purchaseBusy:false,loading:false,
    pendingQuote:{current:null},document:{visibilityState:'visible'},Error,
    setPurchaseBusy:noop,setAcknowledged:noop,setAttempt:noop,setPurchaseNotice:s=>{notice=s},
    text:(en,spanish)=>es?spanish:en,
    recheckMembershipQuote:async p=>{probes++;p.price='changed';return who},
    purchaseCustomerMembership:async(key,caps,account,current,shown,access)=>{
     calls++;
     handed={key,account,active:current(),price:shown.price,...access};
     requireCheckout(latest,caps,access);
     checked=true;
    }
   });
   await callback(product);
   if(paused){assert.equal(probes,0);assert.equal(calls,0);return}
   assert.equal(calls,1);
   assert.deepEqual(handed,{key:'fixture',account:who,active:true,price:'original',plan:f.plan,
    shared:who===adult,balanceDay:today(),balanceLimit:original.limit});
   assert.equal(checked,phase==='last use');
   if(phase==='access lost')assert.match(notice,es?/acceso compartido cambió/:/shared access changed/);
   else{
    const label=es?'Actualizar detalles de los planes':'Refresh plan details';
    const faq=review.split('\n').find(line=>line.startsWith(es?'**¿Por qué se detuvo la compra':'**Why did checkout stop'));
    assert.ok(faq.includes('**'+label+'**'));
    if(phase==='last use'){
     assert.equal(notice,'');assert.match(faq,es?/otro dispositivo/:/another device/);
    }else{
     assert.match(notice,es?/La compra no se inició/:/Checkout did not open/);
     assert.ok(notice.includes(es?'Actualiza los detalles del plan':label));
    }
   }
  });
 }
}

// Use precisely the globals made available to the isolated checkout client.
// No SQL, Auth, purchase or local service harness is started by this test.
for(const change of ['same login','other login','other profile']){
 test('checkout fixture token rotation / '+change,()=>{
  setup(adult);
  const harness=read('tests/subscriptions/release-host/checkout-local-auth.mjs');
  const keys=harness.match(/checkoutApp',\{([a-zA-Z,]+)\}\);/)[1].split(',');
  const sandbox=Object.fromEntries(keys.map(k=>[k,k==='atob'?atob:undefined]));
  const source=stripTypeScriptTypes(src('lib/sameLogin.ts').replace('export function trackLogin','function trackLogin'));
  function session(user,sid,rev){
   const data=Buffer.from(JSON.stringify({sub:user,session_id:sid,rev})).toString('base64url');
   return {user:{id:user},access_token:'fixture.'+data+'.test'};
  }
  const matches=runInNewContext(source+'\ntrackLogin',sandbox)(session(adult,'first',1));
  assert.equal(matches(session(change==='other profile'?buyer:adult,change==='other login'?'second':'first',2)),change==='same login');
 });
}

// The final local extension is shared by the standard and extended exports.
// A same-profile replacement must not revive the first login's collection.
for(const [v,reader,who] of [[1,exportUserData,buyer],[3,exportPersonalAccountData,adult],[9,exportAccountDataWithEmailHistory,adult]]){
 for(const mode of ['silent replacement','observed round trip','refresh'])test('recovery11 / export v'+v+' '+mode,async()=>{
  setup(who);
  const initialSession=()=>({user:{id:who},access_token:'fixture.'+
   Buffer.from(JSON.stringify({sub:who,session_id:'local-one',rev:f.login??1})).toString('base64url')+'.test'});
  let active=initialSession();
  const original=fixtureApi.auth.getSession;
  fixtureApi.auth.getSession=async()=>({data:{session:active}});
  let readCount=0;
  const collector=async(...args)=>{
   readCount++;
   const base=await reader(...args);
   if(mode==='refresh'){f.login=2;active=initialSession()}
   else {
    const prior=active;
    active={...prior,access_token:'replacement'};
    if(mode==='observed round trip'){
     for(const cb of [...listeners])cb('SIGNED_IN',active);
     active=prior;
     for(const cb of [...listeners])cb('SIGNED_IN',active);
    }
   }
   return base;
  };
  try{
   const pending=exportWithCleanupQueue(collector,who);
   if(mode==='refresh')assert.equal((await pending).export_manifest.schema_version,v);
   else await assert.rejects(pending,/data_export_unavailable/);
   assert.equal(readCount,1);
   assert.equal(listeners.size,0);
   const fresh=await exportWithCleanupQueue(reader,who);
   assert.equal(fresh.export_manifest.schema_version,v);
   assert.equal(fresh.ask_messages.length,1);
   assert.equal(fresh.family_prayers[0].title,'Retained prayer');
   assert.doesNotMatch(JSON.stringify(fresh),/OTHER_ACCOUNT|local-one|replacement/);
  }finally{fixtureApi.auth.getSession=original}
 });
}
