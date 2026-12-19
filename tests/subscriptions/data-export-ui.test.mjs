import {preferenceEnvelope} from './communication-preferences/app-fixture.mjs';
import {emailHistoryEnvelope} from './email-history/app-fixture.mjs';
import {test,beforeEach,after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {JSDOM,VirtualConsole} from 'jsdom';
import {fixture,A,B,PRIVATE} from './data-export-fixture.mjs';
import {addPersonalRows} from './staging-export/personal/synthetic-fixture.mjs';
import {billingEnvelope} from './staging-export/billing/device-offline.mjs';
import {communityEnvelope} from './staging-export/community/device-offline.mjs';
import {formerHouseholdEnvelope,CATEGORY} from './staging-export/former-household/device-offline.mjs';

const errors=[];
const channel=new VirtualConsole();channel.on('jsdomError',error=>errors.push(error));
const dom=new JSDOM('<div id="root"></div>',{url:'https://offline.invalid',virtualConsole:channel});
for(const key of ['window','document','HTMLElement','Node','localStorage'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {createElement,act}=await import('react');const {createRoot}=await import('react-dom/client');
const require=createRequire(import.meta.url),host=document.getElementById('root');
let state,Screen,regularAccountExport,collectPush,collectBilling,collectCommunity,collectFormerHousehold;
beforeEach(async()=>{
 ({state}=fixture());
 addPersonalRows(state);
 const mocks={
  '@/lib/supabase':'export const supabase=globalThis.__exportApi;',
  '@/lib/i18n':'export const useLanguage=()=>({language:globalThis.__exportFixture.language});',
  '@/lib/utils':'export function vibrate(){}',
  '@/lib/privacyConfig':'export function openPrivacyPolicy(){}',
  '@/lib/aiConsent':'export function grantAiConsent(){} export function withdrawAiConsent(){} export function hasCurrentAiConsent(){return false}',
  '@/lib/sermonRecordingStore':'export async function readOwnedSermonSnapshot(owner){const state=globalThis.__exportFixture;return state.onRecordingSnapshot?state.onRecordingSnapshot(owner):{recordings:[],captures:[]}}',
  '@/lib/dataExportFile':`export class ExportFileError extends Error{constructor(message,code){super(message);this.code=code;}}; export async function deliverDataExport(data,phase,signal){const s=globalThis.__exportFixture;if(s.cleanupFailure)throw new ExportFileError('We could not remove a temporary export file. Please reopen the app and try again.','export_cache_cleanup_failed');if(s.onDeliver)return s.onDeliver(data,phase,signal);if(signal.aborted)throw Error('cancelled');s.deliveries.push(data);}`,
  '@/screens/AccountDeletionScreen':'export default ()=>null',
 };
 const bundle=await build({stdin:{contents:"export {regularAccountExport} from './src/lib/regularAccountExport.ts'; export {default} from './src/screens/PrivacyCenterScreen.tsx'; export {exportAccountDataWithPush} from './src/lib/dataExport.ts'; export {exportAccountDataWithBilling} from './src/lib/dataExportBilling.ts'; export {exportAccountDataWithCommunity} from './src/lib/dataExportCommunity.ts'; export {exportAccountDataWithFormerHousehold} from './src/lib/dataExportFormerHousehold.ts';",resolveDir:process.cwd()},tsconfig:'tsconfig.app.json',define:{'import.meta.env.VITE_SOLAPATH_ACCOUNT_EXPORT':'"v9"'},bundle:true,write:false,format:'esm',platform:'node',jsx:'automatic',plugins:[{name:'offline-privacy',setup(b){
  b.onResolve({filter:/^(react(?:\/|$)|lucide-react$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
  b.onResolve({filter:/^@\//},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'fixture'}:undefined);
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:mocks[a.path]}));
 }}]});
 ({default:Screen,regularAccountExport,exportAccountDataWithPush:collectPush,exportAccountDataWithBilling:collectBilling,exportAccountDataWithCommunity:collectCommunity,exportAccountDataWithFormerHousehold:collectFormerHousehold}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64')+'#'+Math.random()));
});
after(()=>{dom.window.close();assert.deepEqual(errors,[]);});
for(const es of [false,true])for(const corrupt of [false,true])test((es?'Spanish':'English')+' v7 '+(corrupt?'rejects peer invitation data without a partial file':'delivers own invitation history and clears it on account switch'),async()=>{
 state.language=es?'es':'en';const history=formerHouseholdEnvelope(A),community=communityEnvelope(A),billing=billingEnvelope(A);
 state.rows.family_account_memberships=state.rows.family_account_memberships.map(({id,profile_id,family_profile_id,role})=>({id,profile_id,family_profile_id,role}));
 if(corrupt)history[CATEGORY][0].invite_code=PRIVATE;
 const calls=[];
 globalThis.__exportApi.rpc=(name,args)=>({abortSignal:async signal=>{
  assert.deepEqual(args,{});assert.ok(!signal.aborted);calls.push(name);
  return {data:name==='export_my_former_household_invitations_v1'?history:name==='export_my_community_records_v1'?community:name==='export_my_billing_records_v1'?billing:
   {schema_version:1,profile_id:A,table_counts:{push_devices:0,push_deliveries:0},push_devices:[],push_deliveries:[]},error:null};
 }});
 await mount(async()=>{
  await click(es?'Solicitar exportación de datos':'Request Data Export');
  if(corrupt){assert.equal(state.deliveries.length,0);assert.ok(!button(es?'Descargar archivo JSON':'Download JSON File'));assert.ok(host.querySelector('[role=alert]'));assert.ok(!host.textContent.includes(PRIVATE));return;}
  await click(es?'Descargar archivo JSON':'Download JSON File');assert.equal(state.deliveries.length,1);
  const value=state.deliveries[0];assert.equal(value.export_manifest.schema_version,7);assert.equal(Object.keys(value.export_manifest.table_counts).length,69);
  assert.deepEqual(calls,['export_my_former_household_invitations_v1','export_my_community_records_v1','export_my_billing_records_v1','export_my_push_records_v1']);
  assert.deepEqual(value[CATEGORY],history[CATEGORY]);assert.ok(!JSON.stringify(value).includes('scope_memberships'));
  await act(async()=>state.emitAuth(B));assert.ok(!button(es?'Descargar archivo JSON':'Download JSON File'));
 },{exportOnly:true,exportCollector:collectFormerHousehold});
});
for(const es of [false,true])for(const corrupt of [false,true])test((es?'Spanish':'English')+' v6 '+(corrupt?'rejects invitation codes without offering a partial file':'delivers community history and clears it on account switch'),async()=>{
 state.language=es?'es':'en';const community=communityEnvelope(A),billing=billingEnvelope(A);
 if(corrupt)community.community_family_invitations[0].invite_code=PRIVATE;
 const calls=[];
 globalThis.__exportApi.rpc=(name,args)=>({abortSignal:async signal=>{
  assert.deepEqual(args,{});assert.ok(!signal.aborted);calls.push(name);
  return {data:name==='export_my_community_records_v1'?community:name==='export_my_billing_records_v1'?billing:
   {schema_version:1,profile_id:A,table_counts:{push_devices:0,push_deliveries:0},push_devices:[],push_deliveries:[]},error:null};
 }});
 await mount(async()=>{
  await click(es?'Solicitar exportación de datos':'Request Data Export');
  if(corrupt){assert.equal(state.deliveries.length,0);assert.ok(!button(es?'Descargar archivo JSON':'Download JSON File'));assert.ok(host.querySelector('[role=alert]'));assert.ok(!host.textContent.includes(PRIVATE));return;}
  await click(es?'Descargar archivo JSON':'Download JSON File');assert.equal(state.deliveries.length,1);
  const value=state.deliveries[0];assert.equal(value.export_manifest.schema_version,6);assert.equal(Object.keys(value.export_manifest.table_counts).length,68);
  assert.deepEqual(calls,['export_my_community_records_v1','export_my_billing_records_v1','export_my_push_records_v1']);
  for(const name of Object.keys(community.table_counts))assert.deepEqual(value[name],community[name]);
  assert.ok(!JSON.stringify(value).includes('scope_memberships'));
  await act(async()=>state.emitAuth(B));assert.ok(!button(es?'Descargar archivo JSON':'Download JSON File'));
 },{exportOnly:true,exportCollector:collectCommunity});
});
for(const es of [false,true])for(const corrupt of [false,true])test((es?'Spanish':'English')+' v5 '+(corrupt?'rejects private billing fields without a partial download':'delivers all billing history and clears ready data on signout'),async()=>{
 state.language=es?'es':'en';const billing=billingEnvelope(A);if(corrupt)billing.billing_observations[0].signedPayload=PRIVATE;
 const calls=[];
 globalThis.__exportApi.rpc=(name,args)=>({abortSignal:async signal=>{
  assert.deepEqual(args,{});assert.ok(!signal.aborted);calls.push(name);
  return{data:name==='export_my_billing_records_v1'?billing:{schema_version:1,profile_id:A,table_counts:{push_devices:0,push_deliveries:0},push_devices:[],push_deliveries:[]},error:null};
 }});
 await mount(async()=>{
  await click(es?'Solicitar exportación de datos':'Request Data Export');
  if(corrupt){assert.equal(state.deliveries.length,0);assert.ok(!button(es?'Descargar archivo JSON':'Download JSON File'));assert.ok(host.querySelector('[role=alert]'));assert.ok(!host.textContent.includes(PRIVATE));return;}
  await click(es?'Descargar archivo JSON':'Download JSON File');assert.equal(state.deliveries.length,1);
  const value=state.deliveries[0];assert.equal(value.export_manifest.schema_version,5);assert.equal(Object.keys(value.export_manifest.table_counts).length,62);
  assert.deepEqual(calls,['export_my_billing_records_v1','export_my_push_records_v1']);
  for(const name of Object.keys(billing.table_counts))assert.deepEqual(value[name],billing[name]);
  await act(async()=>state.emitAuth(null));assert.ok(!button(es?'Descargar archivo JSON':'Download JSON File'));
 },{exportOnly:true,exportCollector:collectBilling});
});
for(const es of [false,true])test((es?'Spanish':'English')+' staging v4 collector is delivered intact and revoked on signout',async()=>{
 state.language=es?'es':'en';let rpcCalls=0;
 const stamp='2026-12-12T19:00:00+00:00';
 const payload={schema_version:1,profile_id:A,table_counts:{push_devices:1,push_deliveries:1},
  push_devices:[{platform:'ios',environment:'sandbox',enabled:false,app_build:296,created_at:stamp,updated_at:stamp,last_registered_at:stamp,invalidated_at:null}],
  push_deliveries:[{status:'suppressed',attempt_count:0,last_attempt_at:null,created_at:stamp,updated_at:stamp}]};
 globalThis.__exportApi.rpc=(name,args)=>({abortSignal:async signal=>{assert.equal(name,'export_my_push_records_v1');assert.deepEqual(args,{});assert.ok(!signal.aborted);rpcCalls++;return{data:payload,error:null};}});
 await mount(async()=>{
  await click(es?'Solicitar exportación de datos':'Request Data Export');await click(es?'Descargar archivo JSON':'Download JSON File');
  assert.equal(rpcCalls,1);assert.equal(state.deliveries.length,1);
  const file=state.deliveries[0];assert.equal(file.export_manifest.schema_version,4);assert.equal(Object.keys(file.export_manifest.table_counts).length,50);
  assert.deepEqual(file.push_devices,payload.push_devices);assert.deepEqual(file.push_deliveries,payload.push_deliveries);
  await act(async()=>state.emitAuth(null));assert.ok(!button(es?'Descargar archivo JSON':'Download JSON File'));
 },{exportOnly:true,exportCollector:collectPush});
});
const button=label=>[...host.querySelectorAll('button')].find(b=>b.textContent.trim()===label);
async function click(label){const b=button(label);assert.ok(b&&!b.disabled,'enabled button '+label);await act(async()=>b.click());}
async function mount(action,props={}){
 const root=createRoot(host);
 const render=async actor=>act(async()=>root.render(createElement(Screen,{profile:{id:actor},onBack(){},...props})));
 try{await render(A);await action({root,render});}
 finally{await act(async()=>root.unmount());assert.equal(state.listenerCount(),0);}
}
for(const es of [false,true])test((es?'Spanish':'English')+' isolated export entry cannot navigate into destructive privacy sections',async()=>{
 state.language=es?'es':'en';let exits=0;
 await mount(async()=>{
  assert.ok(button(es?'Solicitar exportación de datos':'Request Data Export'));
  assert.doesNotMatch(host.textContent,/Delete My Account|Eliminar mi cuenta|Delete All Memories/);
  await click(es?'Solicitar exportación de datos':'Request Data Export');
  await click(es?'Descargar archivo JSON':'Download JSON File');assert.equal(state.deliveries.length,1);
  const back=host.querySelector('button[aria-label]');assert.ok(back);await act(async()=>back.click());assert.equal(exits,1);
  assert.ok(!button(es?'Eliminar mi cuenta':'Delete My Account'));
 },{exportOnly:true,onBack:()=>exits++});
});
async function open(es=false){
 const label=es?'Descargar mis datos':'Download My Data';
 const row=[...host.querySelectorAll('button')].find(b=>b.textContent.startsWith(label));
 assert.ok(row);await act(async()=>row.click());
}
for(const es of [false,true])test((es?'Spanish':'English')+' export failure stays recoverable without success or a partial download',async()=>{
 state.language=es?'es':'en';
 await mount(async()=>{
  await open(es);
  state.onQuery=q=>q.table==='reach_people'?{data:null,error:{message:PRIVATE},count:null}:undefined;
  await click(es?'Solicitar exportación de datos':'Request Data Export');
  assert.match(host.querySelector('[role=alert]').textContent,es?/No pudimos preparar/:/could not prepare/);
  assert.ok(!host.textContent.includes(PRIVATE));assert.ok(!button(es?'Descargar archivo JSON':'Download JSON File'));
  assert.equal(state.deliveries.length,0);
  state.onQuery=null;await click(es?'Intentar de nuevo':'Try Again');
  assert.ok(host.textContent.includes(es?'Exportación lista':'Export ready'));
  await click(es?'Descargar archivo JSON':'Download JSON File');
  assert.equal(state.deliveries.length,1);assert.equal(Object.keys(state.deliveries[0].export_manifest.table_counts).length,48);
  assert.equal(state.deliveries[0].export_manifest.schema_version,3);
  assert.equal(state.deliveries[0].export_manifest.household_scope,'current_owner_or_adult_membership');
  assert.ok(!JSON.stringify(state.deliveries).includes(PRIVATE));
 });
});
test('ready export disappears on signout and cannot be downloaded',()=>mount(async()=>{
 await open();await click('Request Data Export');assert.ok(button('Download JSON File'));
 await act(async()=>state.emitAuth(null));
 assert.ok(!button('Download JSON File'));assert.equal(state.deliveries.length,0);
}));
test('account prop change remounts export state before another account can download it',()=>mount(async({render})=>{
 await open();await click('Request Data Export');
 state.actor=B;await render(B);await open();
 assert.ok(!button('Download JSON File'));assert.ok(button('Request Data Export'));assert.equal(state.deliveries.length,0);
}));
test('late export result after a profile change is ignored',()=>mount(async({render})=>{
 let finish;state.onQuery=q=>q.table==='memories'?new Promise(resolve=>{finish=resolve;}):undefined;
 await open();await click('Request Data Export');assert.equal(typeof finish,'function');
 state.actor=B;await render(B);await act(async()=>finish());await open();
 assert.ok(!button('Download JSON File'));assert.equal(state.deliveries.length,0);
}));
test('switching away and back while collection is pending cannot revive old export data',()=>mount(async()=>{
 let finish;state.onQuery=q=>q.table==='memories'?new Promise(resolve=>{finish=resolve;}):undefined;
 await open();await click('Request Data Export');
 await act(async()=>{state.emitAuth(B);state.emitAuth(A);finish();});
 assert.ok(!button('Download JSON File'));assert.equal(state.deliveries.length,0);
}));
test('rapid export clicks create only one collection and copy states the limited scope',()=>mount(async()=>{
 await open();assert.ok(!host.textContent.includes('Download all your data'));
 assert.match(host.textContent,/owner or adult member/);assert.match(host.textContent,/device-only recordings are not included/);
 assert.match(host.textContent,/temporary file/);assert.match(host.textContent,/signing out cannot remove those copies/);
 const b=button('Request Data Export');await act(async()=>{b.click();b.click();});
 assert.equal(state.queries.length,50);assert.equal(state.authReads,5); // Two collector checks plus three owner checks around local data.
}));
test('unmount aborts the pending collection and removes Auth subscriptions',async()=>{
 let finish;state.onQuery=q=>q.table==='memories'?new Promise(resolve=>{finish=resolve;}):undefined;
 await mount(async()=>{await open();await click('Request Data Export');});
 await act(async()=>finish());assert.equal(state.deliveries.length,0);assert.equal(state.listenerCount(),0);
});
test('download rechecks server identity and refuses a stale ready export',()=>mount(async()=>{
 await open();await click('Request Data Export');
 state.onUser=()=>({data:{user:{id:B}},error:null});await click('Download JSON File');
 assert.equal(state.deliveries.length,0);assert.ok(!button('Download JSON File'));
 assert.ok(host.querySelector('[role=alert]'));assert.ok(button('Request Data Export'));
}));
test('file delivery failures never display raw messages or claim delivery',()=>mount(async()=>{
 await open();await click('Request Data Export');state.onDeliver=()=>{throw Error(PRIVATE);};
 await click('Download JSON File');assert.equal(state.deliveries.length,0);
 assert.ok(!host.textContent.includes(PRIVATE));assert.match(host.querySelector('[role=alert]').textContent,/Something went wrong/);
}));
for(const es of [false,true])test((es?'Spanish':'English')+' cleanup failure is explicit, safe and recoverable',async()=>{
 state.language=es?'es':'en';
 await mount(async()=>{
  await open(es);await click(es?'Solicitar exportación de datos':'Request Data Export');
  state.cleanupFailure=true;await click(es?'Descargar archivo JSON':'Download JSON File');
  assert.match(host.querySelector('[role=alert]').textContent,es?/No pudimos eliminar un archivo temporal/:/could not remove a temporary export file/);
  assert.equal(state.deliveries.length,0);assert.ok(!host.textContent.includes(PRIVATE));
  state.cleanupFailure=false;await click(es?'Descargar archivo JSON':'Download JSON File');assert.equal(state.deliveries.length,1);
  assert.equal(host.querySelector('[role=alert]'),null);
 });
});
for(const es of [false,true])test((es?'Spanish':'English')+' separate device recording text export is explicit, owner-bound and excludes original audio',async()=>{
 state.language=es?'es':'en';const date='2026-12-14T23:00:00Z',recording='50000000-0000-4000-8000-000000000001';
 state.onRecordingSnapshot=async owner=>{assert.equal(owner,A);return{recordings:[{meta:{id:recording,profileId:owner,title:'Owned',preacher:null,serviceName:null,startedAt:date,createdAt:date,durationMs:390000,fileName:'excluded.m4a'},transcript:{recordingId:recording,text:'Owned transcript',createdAt:date},insights:null}],captures:[]};};
 await mount(async()=>{
  await open(es);
  assert.match(host.textContent,es?/No incluye archivos de audio originales/:/Original audio, other devices, and other accounts are not included/);
  assert.equal(state.deliveries.length,0);
  await click(es?'Exportar texto de grabaciones':'Export recording text');
  assert.equal(state.deliveries.length,1);assert.equal(state.deliveries[0].export_manifest.original_audio_included,false);
  assert.equal(state.deliveries[0].recordings[0].transcript.text,'Owned transcript');assert.doesNotMatch(JSON.stringify(state.deliveries[0]),/excluded\.m4a/);
  assert.equal(state.queries.length,0);
 });
});
test('device text export cannot deliver after account changes or back navigation during read',async()=>{
 for(const mode of ['switch','back']){
  state.deliveries.length=0;state.actor=A;
  let resolve;
  state.onRecordingSnapshot=()=>new Promise(r=>{resolve=r;});
  await mount(async()=>{
   await open();await click('Export recording text');assert.equal(typeof resolve,'function');
   await act(async()=>{
    if(mode==='switch')state.emitAuth(B);
    else host.querySelector('button[aria-label="Back"]').click();
    resolve({recordings:[],captures:[]});
   });
   assert.equal(state.deliveries.length,0);
  });
 }
});

for(const es of [false,true])test((es?'Spanish':'English')+' regular privacy path discloses the exact export scope and rejects a partial v9 response',async()=>{
 state.language=es?'es':'en';
 state.rows.family_account_memberships=state.rows.family_account_memberships.map(({id,profile_id,family_profile_id,role})=>({id,profile_id,family_profile_id,role}));
 const records={
  export_my_communication_email_history_v1:emailHistoryEnvelope('A'),
  export_my_communication_preferences_v1:preferenceEnvelope('A'),
  export_my_former_household_invitations_v1:formerHouseholdEnvelope(A),
  export_my_community_records_v1:communityEnvelope(A),
  export_my_billing_records_v1:billingEnvelope(A),
  export_my_push_records_v1:{schema_version:1,profile_id:A,table_counts:{push_devices:0,push_deliveries:0},push_devices:[],push_deliveries:[]}
 };
 let missing=true;
 globalThis.__exportApi.rpc=(name,args)=>({abortSignal:async signal=>{
  assert.deepEqual(args,{});assert.ok(!signal.aborted);
  if(name==='export_my_communication_preferences_v1'&&missing)return {data:null,error:{message:PRIVATE}};
  return {data:records[name],error:null};
 }});
 await mount(async()=>{
  const title=es?'Qué guarda SOLAPATH':'What SOLAPATH Stores';
  const link=[...host.querySelectorAll('button')].find(b=>b.textContent.startsWith(title));
  await act(async()=>link.click());
  assert.match(host.textContent,es?/Membresía y uso de consultas/:/Membership and Ask usage/);
  await act(async()=>host.querySelector('button[aria-label]').click());
  await open(es);
  assert.match(host.textContent,es?/transacciones de Apple/:/Apple transaction references/);
  await click(es?'Solicitar exportación de datos':'Request Data Export');
  assert.ok(host.querySelector('[role=alert]'));
  assert.ok(!button(es?'Descargar archivo JSON':'Download JSON File'));
  assert.equal(state.deliveries.length,0);
  assert.ok(!host.textContent.includes(PRIVATE));
  missing=false;
  await click(es?'Intentar de nuevo':'Try Again');
  await click(es?'Descargar archivo JSON':'Download JSON File');
  const file=state.deliveries[0];
  assert.equal(file.export_manifest.schema_version,9);
  assert.equal(Object.keys(file.export_manifest.table_counts).length,72);
  assert.equal(file.communication_preferences.length,3);
  assert.equal(file.communication_email_enrollments.length,1);
  assert.deepEqual(file.billing_daily_usage,records.export_my_billing_records_v1.billing_daily_usage);
  await act(async()=>state.emitAuth(B));
  assert.ok(!button(es?'Descargar archivo JSON':'Download JSON File'));
 },regularAccountExport);
});

for(const es of [false,true]){
 const ai=es?'La IA y mis datos':'AI & My Data';
 const remove=es?'Eliminar todos los recuerdos':'Delete All Memories';
 const section=async label=>{
  const link=[...host.querySelectorAll('button')].find(b=>b.textContent.startsWith(label));
  assert.ok(link);await act(async()=>link.click());
 };
 const confirm=async()=>{
  const action=host.querySelector('[role=alertdialog] button');
  assert.equal(action.textContent.trim(),remove);
  await act(async()=>action.click());
 };
 test(ai+' renders consent, opt-out and recording disclosures directly',async()=>{
  state.language=es?'es':'en';
  await mount(async()=>{
   assert.equal(host.querySelector('header p').textContent,es?'Privacidad y datos':'Privacy & Data');
   await section(es?'Grabación y transcripción':'Recording & Transcription');
   assert.match(host.textContent,es?/Copia temporal del audio/:/Temporary Audio/);
   assert.match(host.textContent,es?/perfil privado de Familia/:/private Family Profile/);
   await act(async()=>host.querySelector('header button').click());
   await section(ai);
   await click(es?'Permitir el procesamiento con IA':'Allow AI Processing');
   const modal=host.querySelector('[role=dialog]');
   assert.match(modal.textContent,es?/Tú → Privacidad y datos/:/You → Privacy & Data/);
   assert.match(modal.textContent,es?/funciones de SOLAPATH que no requieren IA/:/non-AI features/);
   await click(es?'Ahora no':'Not Now');
   assert.equal(host.querySelector('[role=dialog]'),null);
   assert.match(host.textContent,es?/No permitido/:/Not Allowed/);
  });
 });
 test(ai+' cancels a stale confirmation and scopes retries to the authenticated owner',async()=>{
  state.language=es?'es':'en';
  const writes=[];
  globalThis.__exportApi.from=table=>({
   select:fields=>({eq:(key,value)=>({limit:n=>({abortSignal:async()=>{
    assert.deepEqual([table,fields,key,value,n],['memories','id','user_id',A,1]);
    return {data:writes.length===2?[{id:'remaining'}]:[],error:null};
   }})})}),
   delete:()=>({eq:(key,value)=>({abortSignal:async signal=>{
   writes.push([table,key,value]);assert.equal(signal.aborted,false);
   if(writes.length===1)throw Error(PRIVATE);
   return {error:null};
  }})})});
  await mount(async()=>{
   await section(ai);await click(remove);
   await click(es?'Cancelar':'Cancel');
   assert.equal(writes.length,0);
   await click(remove);
   state.actor=B;await confirm();
   assert.ok(host.querySelector('[role=alert]'));assert.equal(writes.length,0);
   state.actor=A;await confirm();
   assert.ok(host.querySelector('[role=alert]'));assert.ok(!host.textContent.includes(PRIVATE));
   await confirm();
   assert.ok(host.querySelector('[role=alert]'));
   await confirm();
   assert.deepEqual(writes,Array(3).fill(['memories','user_id',A]));
   assert.equal(host.querySelector('[role=alertdialog]'),null);
   let finish;
   state.onUser=()=>new Promise(resolve=>{finish=resolve});
   await click(remove);await confirm();
   await act(async()=>state.emitAuth(B));
   assert.equal(host.querySelector('[role=alertdialog]'),null);
   await act(async()=>finish({data:{user:{id:A}},error:null}));
   assert.equal(writes.length,3);
  });
 });
}

for(const es of [false,true])test((es?'Spanish':'English')+' memory changes require owner confirmation and survive an interrupted retry',async()=>{
 state.language=es?'es':'en';
 const enable=es?'Activar memoria':'Enable Memory',disable=es?'Desactivar memoria':'Disable Memory';
 const warning=es?'No pudimos confirmar':'Could not confirm';
 let writes=0,refreshes=0;
 const api=globalThis.__exportApi;
 api.auth.getSession=async()=>({data:{session:{user:{id:state.actor}}}});
 api.from=table=>({update:row=>({eq:(key,id)=>({select:fields=>({maybeSingle:async()=>{
  assert.deepEqual([table,key,id,fields],['profiles','id',A,'id,memory_enabled']);
  writes++;
  if(writes===1)throw Error(PRIVATE);
  if(writes===2)return {data:{id:B,...row}};
  if(writes===3)return {data:{id:A,memory_enabled:false}};
  return {data:{id:A,...row}};
 }})})})});
 await mount(async()=>{
  await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent.startsWith(es?'La IA y mis datos':'AI & My Data')).click());
  for(let i=0;i<3;i++){
   await click(enable);
   assert.ok(host.textContent.includes(warning));assert.ok(!host.textContent.includes(PRIVATE));
   assert.equal(refreshes,0);assert.ok(button(enable));
  }
  await click(enable);assert.equal(refreshes,1);assert.ok(button(disable));
  assert.ok(!host.textContent.includes(warning));
  state.actor=B;await click(disable);assert.equal(writes,4);assert.equal(refreshes,1);
  state.actor=A;await click(disable);assert.equal(refreshes,2);assert.ok(button(enable));
 },{onProfileUpdate:()=>{refreshes++}});
});
