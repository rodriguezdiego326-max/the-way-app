// Run alone under Node 24. Use real v4, v5, Family and balance readers.
// The only adapters below are synthetic account, native and database reads.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const fakes=new Map([
 ['@/lib/supabase','export const supabase=globalThis.localReader'],
 ['@/lib/secureStorage','export const checkoutStorage={read:async()=>null}'],
 ['@capacitor/core',`export const Capacitor={getPlatform:()=>'ios'};
 export const registerPlugin=()=>({productionCheckoutStatus:async()=>({enabled:true})});`],
]);
registerHooks({resolve(path,ctx,next){
 if(fakes.has(path))return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(fakes.get(path))};
 if(/^@\/lib\/dataExport(Billing|Personal|Push|Sanitizer)?$/.test(path))
  return {shortCircuit:true,url:new URL('../../../src/lib/'+path.slice(6)+'.ts',import.meta.url).href};
 if(path==='./sameLogin')return next('./sameLogin.ts',ctx);
 if(!/^(file:|node:|\.\.)/.test(path))throw Error('offline only');
 return next(path,ctx);
}});
globalThis.fetch=()=>{throw Error('network unavailable')};

const id=n=>'12345678-1234-4123-8123-'+String(n).padStart(12,'0');
const adult=id(1),owner=id(2),family=id(3),membership=id(4),chat=id(5);
const timestamp='2026-12-18T01:00:00Z';
const date='2026-12-19';
const listeners=new Set();
let fx;
globalThis.localReader={
 auth:{
  getUser:async()=>({data:{user:{id:adult}}}),
  getSession:async()=>({data:{session:{user:{id:adult},access_token:'local'}}}),
  onAuthStateChange(listener){
   listeners.add(listener);
   return {data:{subscription:{unsubscribe(){listeners.delete(listener)}}}};
  },
 },
 from(name){
  let column,value,start,end;
  return {
   select(){return this},eq(key,v){column=key;value=v;return this},order(){return this},
   range(a,b){start=a;end=b;return this},
   async abortSignal(signal){
    assert.equal(signal.aborted,false);
    await fx.before(name,start);
    const rows=(fx.tables[name]??[]).filter(row=>row[column]===value);
    return {data:structuredClone(rows.slice(start,end+1)),count:rows.length};
   }
  };
 },
 rpc(method){
  if(method==='get_my_family_adult_review')return Promise.resolve({data:{membership_id:membership,state:fx.approval}});
  return {async abortSignal(signal){
   assert.equal(signal.aborted,false);
   await fx.before(method,0);
   if(method==='export_my_push_records_v1')return {data:envelope({push_devices:[],push_deliveries:[]})};
   assert.equal(method,'export_my_billing_records_v1');
   const records=Object.fromEntries(Object.keys(BILLING_EXPORT_FIELDS).map(k=>[k,[]]));
   records.billing_daily_usage=[{day_utc:date,feature:'ask',used:fx.spend}];
   records.billing_family_seats=[{participant_role:'recipient',state:fx.seat,
    created_at:timestamp,expires_at:timestamp,accepted_at:timestamp,revoked_at:fx.seat==='revoked'?timestamp:null}];
   return {data:envelope(records)};
  }};
 },
 functions:{invoke:async(_,opts)=>{
  if(opts.body.action==='family_list')return {data:{status:'ok',result:fx.seat==='accepted'?[{
   invitation_id:id(6),family_id:family,purchaser_id:owner,recipient_id:adult,state:'accepted',expires_at:timestamp
  }]:[]}};
  assert.equal(opts.body.action,'status');
  return {data:{status:'available',plan:'free',checkoutEnabled:false,askAllowance:fx.balance}};
 }}
};
function envelope(payload){
 return {schema_version:1,profile_id:adult,...payload,
  table_counts:Object.fromEntries(Object.entries(payload).map(([k,v])=>[k,v.length]))};
}
const {exportAccountDataWithBilling:download,BILLING_EXPORT_FIELDS}=await import('@/lib/dataExportBilling');
const {loadCustomerBillingStatus:status,loadFamilySharing:sharing}=await import('../../../src/lib/customerAppleSubscriptions.ts');
function setup(t){
 t.mock.timers.enable({apis:['Date'],now:Date.parse(date+'T12:00:00Z')});
 t.after(()=>assert.equal(listeners.size,0));
 fx={before:async()=>{},spend:4,approval:'approved',seat:'accepted',
  balance:{day:date,viaFamily:true,limit:11,remaining:7},
  tables:{
   profiles:[{id:adult,display_name:'Test adult'}],
   family_account_memberships:[{id:membership,profile_id:adult,family_profile_id:family,role:'ADULT'}],
   family_profiles:[{id:family,profile_id:owner,family_name:'Fixture household'}],
   family_prayers:[{id:id(7),family_profile_id:family,title:'Fixture prayer'}],
   ask_conversations:[{id:chat,user_id:adult,title:'Private archive',archived_at:timestamp}],
   ask_messages:[{id:id(8),user_id:adult,conversation_id:chat,role:'user',body:'Question without a reply'},
    {id:id(9),user_id:owner,conversation_id:id(10),role:'assistant',body:'OTHER_ACCOUNT'}],
  }};
 return fx;
}
async function compare(remaining,shared){
 const [screen,panel,copy]=await Promise.all([status(),sharing(adult),download(adult)]);
 assert.equal(screen.checkoutEnabled,false);
 assert.equal(screen.askAllowance.remaining,remaining);
 assert.equal(!!screen.askAllowance.viaFamily,shared);
 assert.equal(copy.billing_daily_usage[0].used,fx.spend);
 assert.equal(Math.max(0,screen.askAllowance.limit-copy.billing_daily_usage[0].used),remaining);
 assert.equal(panel.review.state,fx.approval);
 assert.equal(panel.seats.length,fx.seat==='accepted'?1:0);
 assert.equal(copy.billing_family_seats[0].state,fx.seat);
 assert.equal(copy.ask_conversations[0].archived_at,timestamp);
 assert.deepEqual(copy.ask_messages.map(row=>row.body),['Question without a reply']);
 assert.equal(copy.family_prayers[0].title,'Fixture prayer');
 for(const marker of [owner,membership,'OTHER_ACCOUNT'])assert.equal(JSON.stringify(copy).includes(marker),false);
 for(const [key,n] of Object.entries(copy.export_manifest.table_counts))assert.equal(copy[key].length,n);
 return copy;
}
test('a missing reply, paused sharing and resumed approval use one personal count',async t=>{
 setup(t);
 await compare(7,true);
 fx.approval='expired';fx.balance={day:date,limit:3,remaining:0};
 await compare(0,false);
 fx.approval='approved';fx.balance={day:date,limit:11,remaining:7,viaFamily:true};
 await compare(7,true);
});
test('withdrawal ends paid sharing but retains personal usage, archive and household records',async t=>{
 setup(t);
 fx.seat='revoked';fx.approval='withdrawn';fx.balance={day:date,limit:3,remaining:0};
 await compare(0,false);
});
test('household removal during push lookup cancels the combined download and permits a private retry',async t=>{
 setup(t);
 fx.before=async name=>{if(name==='export_my_push_records_v1')fx.tables.family_account_memberships=[]};
 await assert.rejects(download(adult),/data_export_unavailable/);
 assert.equal(listeners.size,0);
 fx.seat='revoked';
 const fresh=await download(adult);
 assert.deepEqual(fresh.family_prayers,[]);
 assert.deepEqual(fresh.family_profiles,[]);
 assert.equal(fresh.ask_messages.length,1);
 assert.equal(fresh.billing_daily_usage[0].used,4);
});
for(const mode of ['new chat between reads','missing link','new chat on second page']){
 test('combined download rejects an unmatched Ask message / '+mode,async t=>{
  setup(t);
  const rows=fx.tables.ask_messages;
  if(mode==='new chat on second page'){
   for(let i=1;i<250;i++)rows.push({...rows[0],id:id(20+i)});
  }
  fx.before=async(name,offset)=>{
   if(name==='ask_messages'&&offset===0){
    rows.push({...rows[0],id:id(600),conversation_id:mode==='missing link'?null:id(601)});
   }
  };
  await assert.rejects(download(adult),/data_export_unavailable/);
  assert.equal(listeners.size,0);
  fx.before=async()=>{};
  fx.tables.ask_conversations.push({id:id(601),user_id:adult,title:'New question'});
  rows.at(-1).conversation_id=id(601);
  const fresh=await download(adult);
  assert.equal(fresh.ask_messages.length,rows.length-1);
  assert.equal(fresh.ask_messages.at(-1).conversation_id,id(601));
 });
}
const privateNote={diagnostic:'PRIVATE_METADATA'};
for(const [name,fields] of Object.entries({
 summary:{answer_summary:privateNote},
 warning:{warnings:['Read the passage',privateNote]},
 citation:{historical_sources:[{author:'Writer',work:privateNote,verified:false}]},
 reference:{inline_references:[{display_text:'John 1',chapter:1,verse_end:[privateNote]}]},
 memory:{personal_context_items:[{topic:'Study',factual_summary:privateNote}]},
 claim:{personal_claims:[{text:privateNote}]},
 basis:{biblical_basis:[{is_primary:true,reference:'John 1',contextual_note:privateNote}]}
})){
 test('optional structured fields cannot carry unrelated objects / '+name,async t=>{
  setup(t);
  fx.tables.ask_messages.push({id:id(11),user_id:adult,conversation_id:chat,role:'assistant',
    body:'Saved answer',structured_payload:{application:'Keep this',...fields}});
  const result=await download(adult);
  const answer=result.ask_messages[1];
  assert.equal(JSON.stringify(result).includes('PRIVATE_METADATA'),false);
  assert.equal(answer.body,'Saved answer');
  assert.equal(answer.structured_payload.application,'Keep this');
  if(name==='warning')assert.deepEqual(answer.structured_payload.warnings,['Read the passage']);
  if(name==='citation')assert.deepEqual(answer.structured_payload.historical_sources,[{author:'Writer',verified:false}]);
  if(name==='reference')assert.deepEqual(answer.structured_payload.inline_references,[{display_text:'John 1',chapter:1}]);
 });
}
test('reflection metadata cannot replace a plain response field',async t=>{
 setup(t);
 fx.tables.walk_reflections=[{id:id(90),user_id:adult,body:'Private note',
  ai_response:{answer_summary:'Saved reflection',passage_reference:privateNote}}];
 const result=await download(adult);
 assert.deepEqual(result.walk_reflections[0].ai_response,{answer_summary:'Saved reflection'});
});
test('ownership handoff mid-read needs a new download without inheriting the paid seat',async t=>{
 setup(t);
 fx.before=async name=>{
  if(name!=='export_my_push_records_v1')return;
  fx.tables.family_account_memberships[0].role='OWNER';
  fx.tables.family_profiles[0].profile_id=adult;
  fx.seat='revoked';fx.approval='withdrawn';
  fx.balance={day:date,limit:3,remaining:0};
 };
 await assert.rejects(download(adult),/data_export_unavailable/);
 assert.equal(listeners.size,0);
 fx.before=async()=>{};
 await compare(0,false);
});
test('a new login during the archive page detaches both observers and releases no partial file',async t=>{
 setup(t);
 let active;
 fx.before=async name=>{
  if(name!=='ask_messages')return;
  active=listeners.size;
  for(const listener of [...listeners])listener('SIGNED_IN',{user:{id:adult},access_token:'another-login'});
 };
 await assert.rejects(download(adult),/data_export_unavailable/);
 assert.equal(active,2);
 assert.equal(listeners.size,0);
 fx.before=async()=>{};
 await compare(7,true);
});
test('a normal structured answer retains text, false, null, references and multilingual warnings',async t=>{
 setup(t);
 const payload={answer_summary:'Una respuesta',warnings:['Verifica el pasaje','Review the passage'],
  historical_sources:[{author:null,work:'Fixture',verified:false}],
  inline_references:[{display_text:'Juan 1',chapter:1,verse_start:1,verse_end:2}],
  personal_context_items:[{topic:'Estudio'}],biblical_basis:[{reference:'Juan 1',is_primary:true}]};
 fx.tables.ask_messages.push({id:id(11),user_id:adult,conversation_id:chat,role:'assistant',
   body:'Saved answer',structured_payload:payload});
 const result=await download(adult);
 assert.deepEqual(result.ask_messages[1].structured_payload,payload);
});
test('year review entries keep the title without exporting nested record identifiers',async t=>{
 setup(t);
 fx.tables.legacy_year_reviews=[{id:id(12),profile_id:adult,records_used:[{title:'Read again',date:privateNote}]}];
 assert.deepEqual((await download(adult)).legacy_year_reviews[0].records_used,[{title:'Read again'}]);
});
const core=await import('@/lib/dataExport');
for(const [version,reader] of [
 [1,core.exportUserData],[2,core.exportUserDataWithSharedHouseholds],
 [3,core.exportPersonalAccountData],[4,core.exportAccountDataWithPush]
]){
 test('shared response filtering keeps the earlier v'+version+' download scope',async t=>{
  setup(t);
  fx.tables.ask_messages[0].structured_payload={warnings:'Review',scripture_context:null,
   modern_sources:[{work:'Sample',section:privateNote,verified:false}]};
  const report=await reader(adult);
  assert.equal(report.export_manifest.schema_version,version);
  assert.equal(report.ask_messages.length,1);
  assert.deepEqual(report.ask_messages[0].structured_payload,{
   warnings:'Review',scripture_context:null,modern_sources:[{work:'Sample',verified:false}]});
  assert.equal(report.family_profiles.length,version===1?0:1);
  assert.equal('billing_daily_usage' in report,false);
  assert.equal('push_devices' in report,version===4);
  assert.equal('prayer_updates' in report,version>=3);
  assert.equal(JSON.stringify(report).includes('PRIVATE_METADATA'),false);
 });
}