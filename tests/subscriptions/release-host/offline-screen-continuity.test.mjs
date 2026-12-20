// Node 24. Execute the real screens and client code in JSDOM. All I/O is synthetic.
// No bundling, application build, device, network, credentials or disk exports.
import {after, beforeEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {fileURLToPath} from 'node:url';
import {setImmediate as turn} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import ts from 'typescript';
import {fixture, A, B, FA, id, PRIVATE} from '../data-export-fixture.mjs';
import {addPersonalRows} from '../staging-export/personal/synthetic-fixture.mjs';
import {subscriptionHelp} from './subscription-help-fragment.mjs';

const dom = new JSDOM('<main/>',{url:'https://offline.invalid', pretendToBeVisual:true});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,
  IS_REACT_ACT_ENVIRONMENT:true});
const {act,createElement} = await import('react');
const {createRoot} = await import('react-dom/client');
const host = document.querySelector('main');
const mocks = {
  '@/lib/supabase': 'export const supabase=globalThis.offlineAPI',
  './supabase': 'export const supabase=globalThis.offlineAPI',
  '@/lib/i18n': 'export const useLanguage=()=>({language:globalThis.offlineAPI.language})',
  '@/lib/secureStorage': 'export const checkoutStorage={read:async()=>null}',
  '@/lib/utils': 'export const vibrate=()=>{}',
  '@/lib/aiConsent': 'export const grantAiConsent=()=>{},withdrawAiConsent=()=>{},hasCurrentAiConsent=()=>false',
  '@/lib/privacyConfig': 'export const openPrivacyPolicy=()=>{}',
  '@/lib/sermonRecordingStore':'export const readOwnedSermonSnapshot=async()=>globalThis.offlineAPI.snapshot()',
  '@/hooks/useMemoryPreference':'export const useMemoryPreference=()=>({})',
  '@/lib/appleSubscriptions': 'export const appleDiagnostic=()=>"",loadMembershipProducts=async()=>[],recheckMembershipQuote=()=>{},appleTrialStatus=()=>({})',
  '../lib/stagingSandboxPlan': 'export const loadStagingSandboxPlan=async()=>null,stagingMembershipRecheckDelay=()=>null,startStagingFamilyExpiryTest=()=>{}',
  '../lib/stagingFamilySandboxCheckout': 'export const stagingFamilyCheckoutEnabled=false,loadStagingFamilyProduct=null,manageStagingFamilySubscription=null,purchaseStagingFamily=null,refreshStagingFamilyPurchase=null,requestStagingFamilyRefund=null',
  '@capacitor/core':'export const Capacitor={getPlatform:()=>"ios",isNativePlatform:()=>true},registerPlugin=()=>globalThis.offlineAPI.bridge',
  '@capacitor/browser':'export const Browser={}',
  '@capacitor/filesystem':'export const Directory={Cache:"cache"},Encoding={UTF8:"utf8"},Filesystem=globalThis.offlineAPI.fs',
  '@capacitor/share':'export const Share=globalThis.offlineAPI.share',
};
for(const path of ['@/components/AIProcessingConsentDialog','@/screens/AccountDeletionScreen','@/components/DeleteAllMemoriesDialog'])
  mocks[path]='export default ()=>null';
const api = globalThis.offlineAPI={bridge:{},fs:{},share:{}};
const src = new URL('../../../src/',import.meta.url);
registerHooks({
  resolve(name,ctx,next){
    if(Object.hasOwn(mocks,name))return {url:'data:text/javascript,'+encodeURIComponent(mocks[name]),shortCircuit:true};
    if(name.startsWith('@/')||name.startsWith('.')){
      const base=name.startsWith('@/')?new URL(name.slice(2),src):new URL(name,ctx.parentURL);
      for(const suffix of ['.ts','.tsx'])if(existsSync(new URL(base.href+suffix)))return {url:base.href+suffix,shortCircuit:true};
    }
    return next(name,ctx);
  },
  load(url,ctx,next){
    if(!/\.tsx?$/.test(url))return next(url,ctx);
    const source=readFileSync(new URL(url),'utf8');
    const js=ts.transpileModule(source,{fileName:fileURLToPath(url),compilerOptions:{
      jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022
    }}).outputText;
    return {shortCircuit:true,format:'module',source:'import.meta.env={MODE:"offline",VITE_SUPABASE_URL:"https://offline.invalid",VITE_SUPABASE_ANON_KEY:"offline"};'+js};
  }
});
const {default:Privacy}=await import('../../../src/screens/PrivacyCenterScreen.tsx');
const {default:Membership}=await import('../../../src/screens/MembershipScreen.tsx');
const {default:Family}=await import('../../../src/components/family/FamilySubscriptionSeats.tsx');
const {fetchIntelligenceResponse}=await import('../../../src/lib/intelligenceService.ts');
const {exportAccountDataWithBilling,BILLING_EXPORT_FIELDS}=await import('../../../src/lib/dataExportBilling.ts');
const today=()=>new Date().toISOString().slice(0,10);
const login=(sid,revision=0)=>({user:{id:A},access_token:'local.'+Buffer.from(JSON.stringify({sub:A,session_id:sid,revision})).toString('base64url')+'.offline'});
const seat={purchaser_id:B,recipient_id:A,invitation_id:id(45),family_id:FA,state:'pending'};
const row=(offset=60000)=>({...seat,expires_at:new Date(Date.now()+offset).toISOString()});
const panel={accountId:A,familyId:FA,adults:[{profile_id:B,display_name:'Test Adult',family_role:'OWNER'}],isOwner:false};
const privacy={profile:{id:A},onBack:()=>{},exportOnly:true};
let f;
beforeEach(()=>{
  const {state,api:adapter}=fixture();
  addPersonalRows(state);
  state.rows.family_account_memberships=state.rows.family_account_memberships.map(
    ({id,profile_id,family_profile_id,role})=>({id,profile_id,family_profile_id,role}));
  f={state,login:login('one'),events:new Set(),writes:[],deleted:[],shared:[],actions:[],rows:[row()],review:'approved',
     status:{status:'available',plan:'free',checkoutEnabled:false,askAllowance:{day:today(),remaining:2,limit:3}}};
  Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});
  api.language='en';
  api.auth={...adapter.auth,getSession:async()=>({data:{session:f.login}}),
    onAuthStateChange(fn){f.events.add(fn);return {data:{subscription:{unsubscribe:()=>f.events.delete(fn)}}}}};
  api.from=adapter.from;
  api.rpc=name=>{
    if(name==='get_my_membership_preview_status')return {abortSignal:async()=>({data:{owner:false,subscription:false,translation:false}})};
    if(name==='get_my_family_adult_review')return Promise.resolve({data:{membership_id:id(77),state:f.review}});
    if(['export_my_billing_records_v1','export_my_push_records_v1'].includes(name)){
      const keys=name.includes('billing')?Object.keys(BILLING_EXPORT_FIELDS):['push_devices','push_deliveries'];
      const data={schema_version:1,profile_id:A,table_counts:{}};
      for(const k of keys){
        data[k]=k==='billing_daily_usage'?[{day_utc:today(),used:2,feature:'ask'}]:[];
        data.table_counts[k]=data[k].length;
      }
      return {abortSignal:async()=>({data})};
    }
    const scope_memberships=[{id:id(300),family_profile_id:FA,role:'OWNER'}];
    const rows={
      community_app_roles:[],community_church_profiles:[],community_circles:[],community_family_invitations:[],
      community_sermons:[],community_family_memberships:[{family_reference:FA,role:'OWNER',joined_at:'2026-01-01T00:00:00Z'}]
    };
    const payloads={
      export_my_community_records_v1:{profile_id:A,scope_memberships,...rows,
        table_counts:Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,v.length]))},
      export_my_former_household_invitations_v1:{profile_id:A,scope_memberships,
        former_household_invitation_history:[],table_counts:{former_household_invitation_history:0}},
      export_my_communication_preferences_v1:{communication_preferences:[]},
      export_my_communication_email_history_v1:{communication_email_enrollments:[],communication_email_unsubscribe_tests:[]}
    };
    if(Object.hasOwn(payloads,name))return {abortSignal:async()=>({data:{schema_version:1,...payloads[name]}})};
    throw Error('unexpected RPC');
  };
  api.functions={invoke:async(_,{body})=>{
    f.actions.push(body.action);
    if(body.action==='status')return {data:await f.status};
    if(body.action==='family_list')return {data:{status:'ok',result:await f.rows}};
    throw Error('unexpected write');
  }};
  api.bridge.productionCheckoutStatus=async()=>({enabled:true});
  api.bridge.productionUnfinished=async()=>({transactions:[]});
  api.fs.readdir=async()=>({files:[]});
  api.fs.writeFile=async({path,data})=>{f.writes.push(JSON.parse(data));await f.writeGate;return {uri:'file:///fixture/'+path}};
  api.fs.readFile=async()=>({data:JSON.stringify(f.writes.at(-1),null,2)});
  api.fs.stat=async({path})=>({type:'file',uri:'file:///fixture/'+path,size:Buffer.byteLength(JSON.stringify(f.writes.at(-1),null,2))});
  api.fs.deleteFile=async({path})=>{f.deleted.push(path)};
  api.share.share=async({files})=>{f.shared.push(...files)};
  globalThis.fetch=()=>assert.fail('unexpected HTTP');
});
after(()=>dom.window.close());
async function mount(t,Component,props={}){
  const root=createRoot(host);
  t.after(async()=>{
    await act(async()=>root.unmount());
    assert.equal(f.events.size,0);
    assert.ok(f.actions.every(a=>a==='status'||a==='family_list'));
  });
  await act(async()=>{root.render(createElement(Component,props));await turn()});
  await settle();
}
async function settle(){await act(async()=>{await turn();await turn()})}
const button=label=>[...host.querySelectorAll('button')].find(b=>b.textContent.trim()===label);
async function click(label){
  // Crypto and the asynchronous readback can take more than two turns.
  for(let n=0;n<100&&(!button(label)||button(label).disabled);n++)await act(async()=>{await new Promise(r=>setTimeout(r,5))});
  const el=button(label);
  assert.ok(el&&!el.disabled,label+' unavailable');
  await act(async()=>{el.click();await turn()});
  await settle();
  if(['Refresh plan details','Actualizar detalles de los planes'].includes(label))
    for(let n=0;n<100&&(!button(label)||button(label).disabled);n++)await act(async()=>{await new Promise(r=>setTimeout(r,5))});
}
const change=async(session,emit=true)=>act(async()=>{
  f.login=session;
  if(emit)for(const fn of [...f.events])fn('SIGNED_IN',session);
});
async function visibility(value){
  await act(async()=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value});
    document.dispatchEvent(new window.Event('visibilitychange'));
  });
  await settle();
}
for(const es of [false,true]){
  const lang=es?'es':'en';
  const request=es?'Solicitar exportación de datos':'Request Data Export';
  const download=es?'Descargar archivo JSON':'Download JSON File';
  const refresh=es?'Actualizar detalles de los planes':'Refresh plan details';
  const accept=es?'Aceptar plaza':'Accept seat';
  const support=new JSDOM(subscriptionHelp('fixture@offline.invalid')).window.document.querySelector('section[lang="'+lang+'"]');
  test(lang+' / interrupted final shared use, refresh and matching help',async t=>{
    api.language=lang;
    let requests=0;
    f.status.askAllowance={day:today(),remaining:1,limit:11,viaFamily:true};
    globalThis.fetch=async url=>{
      assert.equal(url,'https://offline.invalid/functions/v1/the-way-intelligence');
      requests++;
      f.status.askAllowance={...f.status.askAllowance,remaining:0};
      throw Error(PRIVATE);
    };
    await assert.rejects(fetchIntelligenceResponse('fixture',null,'simple',[],undefined,lang),
      e=>!e.message.includes(PRIVATE)&&e.message.includes(es?'Membresía':'Membership'));
    await mount(t,Membership);
    assert.ok(support.textContent.includes(refresh));
    await click(refresh);
    assert.match(host.textContent,es?/Quedan 0 de 11 solicitudes/:/0 of 11 requests left/);
    assert.match(host.textContent,es?/plan Familia compartido/:/shared Family plan/);
    assert.equal(requests,1);
  });
  test(lang+' / conflicting limits explain how to recover without a purchase',async t=>{
    api.language=lang;
    f.status={...f.status,checkoutEnabled:true,dailyAsk:{free:4,personal_plus:11,family:19}};
    await mount(t,Membership);
    const paused=es?'Compras nuevas en pausa':'New purchases paused';
    for(let n=0;n<100&&!button(paused);n++)await act(async()=>{await new Promise(r=>setTimeout(r,5))});
    assert.doesNotMatch(host.textContent,/2 of 3|2 de 3/);
    assert.match(host.textContent,es?/confirmar tu límite diario/:/confirm your daily limit/);
    assert.ok(button(es?'Compras nuevas en pausa':'New purchases paused')?.disabled);
    f.status={...f.status,checkoutEnabled:false,askAllowance:{day:today(),limit:3,remaining:1}};
    await click(refresh);
    for(let n=0;n<100&&!/1 of 3|1 de 3/.test(host.textContent);n++)await act(async()=>{await new Promise(r=>setTimeout(r,5))});
    assert.match(host.textContent,es?/Quedan 1 de 3/:/1 of 3/);
    assert.doesNotMatch(host.textContent,/confirmar tu límite diario|confirm your daily limit/);
  });
  test(lang+' / stale invitation cannot be accepted after returning to Family',async t=>{
    api.language=lang;
    await mount(t,Family,panel);
    assert.ok(button(accept));
    await visibility('hidden');
    f.rows=[];f.review='withdrawn';
    await visibility('visible');
    assert.equal(!!button(accept),false);
    assert.match(host.textContent,es?/Retirada/:/Withdrawn/);
    assert.deepEqual(f.actions,['status','family_list','status','family_list']);
  });
  test(lang+' / expired invitation has no acceptance control and accepted access survives',async t=>{
    api.language=lang;
    f.rows=[row(-10000)];
    await mount(t,Family,panel);
    assert.equal(!!button(accept),false);
    assert.match(host.textContent,es?/invitación venció/i:/invitation expired/i);
    assert.ok(support.textContent.includes(es?'Actualizar plazas':'Refresh seats'));
    f.rows=[{...row(-10000),state:'accepted'}];
    await click(es?'Actualizar plazas':'Refresh seats');
    assert.match(host.textContent,es?/Plaza aceptada/:/Seat accepted/);
    assert.doesNotMatch(host.textContent,/invitación venció|invitation expired/i);
  });
  for(const mode of ['event','silent','refresh','writing','silent write']){
    test(lang+' / ready export across login change: '+mode,async t=>{
      api.language=lang;
      await mount(t,Privacy,privacy);
      await click(request);
      assert.ok(button(download));
      assert.ok(support.textContent.includes(request));
      assert.ok(support.textContent.includes(host.querySelector('header p').textContent));
      const gate=Promise.withResolvers();
      if(mode==='writing'||mode==='silent write'){f.writeGate=gate.promise;await click(download);assert.equal(f.writes.length,1)}
      await change(mode==='refresh'?login('one',2):login('two'),!mode.startsWith('silent'));
      if(mode==='silent'||mode==='refresh')await click(download);
      if(mode==='writing'||mode==='silent write')await act(async()=>gate.resolve());
      assert.equal(f.shared.length,mode==='refresh'?1:0);
      assert.equal(f.deleted.length,f.writes.length);
      if(mode!=='refresh'){
        assert.equal(!!button(download),false);
        assert.ok(button(request)||button(es?'Intentar de nuevo':'Try Again'));
        await click(button(request)?request:es?'Intentar de nuevo':'Try Again');
        await click(download);
        assert.equal(f.shared.length,1);
      }
      assert.doesNotMatch(JSON.stringify(f.writes),/OTHER_ACCOUNT_DATA|OFFLINE_EXPORT_PRIVATE_SENTINEL|access_token/);
    });
  }
}
test('combined download renders the real personal, push and billing records with consistent counts',async t=>{
  await mount(t,Privacy,{...privacy,exportCollector:exportAccountDataWithBilling});
  await click('Request Data Export');
  await click('Download JSON File');
  const [out]=f.writes;
  assert.equal(out.export_manifest.schema_version,5);
  assert.equal(out.billing_daily_usage[0].used,2);
  assert.equal(out.ask_messages.length,1);
  for(const [name,n] of Object.entries(out.export_manifest.table_counts))assert.equal(out[name].length,n);
  assert.doesNotMatch(JSON.stringify(out),/OTHER_ACCOUNT_DATA|OFFLINE_EXPORT_PRIVATE_SENTINEL|access_token/);
  assert.equal(f.deleted.length,1);
});

test('Family / a pending read from before suspension cannot undo a withdrawal',async t=>{
  const old=Promise.withResolvers();
  f.rows=old.promise;
  await mount(t,Family,panel);
  await visibility('hidden');
  f.rows=[];f.review='withdrawn';
  await visibility('visible');
  await act(async()=>old.resolve([row()]));
  assert.match(host.textContent,/Withdrawn/);
  assert.ok(!button('Accept seat'));
  assert.equal(f.actions.filter(x=>x==='family_list').length,2);
});
test('Family / invitation expires on the open screen without another read',async t=>{
  const now=Date.now();
  t.mock.timers.enable({apis:['Date'],now});
  let expire;
  const original=window.setTimeout;
  window.setTimeout=fn=>{expire=fn;return 101};
  t.after(()=>{window.setTimeout=original});
  f.rows=[row(3000)];
  await mount(t,Family,panel);
  assert.ok(button('Accept seat'));
  t.mock.timers.setTime(now+3001);
  await act(async()=>expire());
  assert.ok(!button('Accept seat'));
  assert.match(host.textContent,/invitation expired/);
  assert.equal(f.actions.length,2);
});
test('Family / delayed timer cannot leave an active accept action',async t=>{
  const now=Date.now();
  t.mock.timers.enable({apis:['Date'],now});
  f.rows=[row(3000)];
  await mount(t,Family,panel);
  t.mock.timers.setTime(now+3001);
  await click('Accept seat');
  assert.match(host.textContent,/invitation expired/);
  assert.equal(f.actions.length,2);
});
test('Privacy / stalled final identity check times out, cleans up and retries',async t=>{
  await mount(t,Privacy,privacy);
  await click('Request Data Export');
  t.mock.timers.enable({apis:['setTimeout']});
  const gate=Promise.withResolvers();
  const normal=api.auth.getSession;
  api.auth.getSession=()=>f.writes.length?gate.promise:normal();
  await click('Download JSON File');
  assert.equal(f.writes.length,1);
  await act(async()=>t.mock.timers.tick(15001));
  assert.equal(f.deleted.length,1);
  assert.equal(f.shared.length,0);
  api.auth.getSession=normal;
  await click('Request Data Export');
  await click('Download JSON File');
  await act(async()=>gate.resolve(await normal()));
  assert.equal(f.shared.length,1);
  assert.equal(f.deleted.length,2);
});
for(const [version,path] of Object.entries({
  5:'staging-export/billing',6:'staging-export/community',7:'staging-export/former-household',
  8:'communication-preferences',9:'email-history'
})){
  test('v'+version+' / isolated collector through screen and synthetic file handoff',async t=>{
    const {collectorFor}=await import('../'+path+'/collector.mjs');
    await mount(t,Privacy,{...privacy,exportCollector:collectorFor(api),extendedExport:version==='9'});
    await click('Request Data Export');
    await click('Download JSON File');
    const [out]=f.writes;
    assert.equal(out.export_manifest.schema_version,Number(version));
    assert.equal(out.billing_daily_usage[0].used,2);
    assert.equal(out.ask_messages[0].conversation_id,out.ask_conversations[0].id);
    assert.equal(f.deleted.length,1);
    assert.equal(f.shared.length,1);
    if(version==='9')assert.equal(Object.keys(out.export_manifest.table_counts).length,72);
    for(const [key,count] of Object.entries(out.export_manifest.table_counts))assert.equal(out[key].length,count);
    assert.doesNotMatch(JSON.stringify(out),/OFFLINE_EXPORT_PRIVATE_SENTINEL|OTHER_ACCOUNT_DATA|access_token/);
  });
}

// Playback checks added after the account-download review.
function deviceSnapshot(){
  const at='2026-12-19T16:00:00Z';
  return {recordings:[{
    meta:{id:id(34),profileId:A,durationMs:800,title:'Test recording',preacher:null,
      serviceName:null,startedAt:at,createdAt:at,fileName:PRIVATE},
    transcript:{recordingId:id(34),text:'Local transcript',createdAt:at}
  }],captures:[]};
}
for(const es of [false,true]){
  const lang=es?'es':'en';
  const refresh=es?'Actualizar detalles de los planes':'Refresh plan details';
  const label=es?'Exportar texto de grabaciones':'Export recording text';
  test('handoff / '+lang+' / stalled preview releases refresh without losing the Ask balance',async t=>{
    api.language=lang;
    const gate=Promise.withResolvers(),rpc=api.rpc;
    api.rpc=name=>name==='get_my_membership_preview_status'?{abortSignal:()=>gate.promise}:rpc(name);
    t.mock.timers.enable({apis:['setTimeout']});
    t.mock.method(crypto.subtle,'digest',async()=>new ArrayBuffer(32));
    await mount(t,Membership);
    await act(async()=>t.mock.timers.tick(15001));
    await settle();
    assert.match(host.textContent,es?/Quedan 2 de 3/:/2 of 3 requests left/);
    assert.match(host.textContent,es?/No pudimos confirmar tu acceso/:/could not confirm your access/);
    api.rpc=rpc;
    f.status.askAllowance.remaining=0;
    await click(refresh);
    await act(async()=>gate.resolve({data:{owner:true,subscription:true,translation:true}}));
    assert.match(host.textContent,es?/Quedan 0 de 3/:/0 of 3 requests left/);
    assert.doesNotMatch(host.textContent,/Full complimentary access|Acceso completo gratuito/);
    assert.equal(f.actions.length,2);
  });
  test('handoff / '+lang+' / Family recovery after one unavailable poll while checkout stays paused',async t=>{
    api.language=lang;
    const timers=new Map();
    let id=0;
    t.mock.method(window,'setTimeout',(fn,ms)=>{timers.set(++id,{fn,ms});return id});
    t.mock.method(window,'clearTimeout',key=>timers.delete(key));
    t.mock.method(crypto.subtle,'digest',async()=>new ArrayBuffer(32));
    const poll=async()=>{
      const matching=[...timers].filter(([,v])=>v.ms===60000);
      assert.equal(matching.length,1);
      const [key,task]=matching[0];
      timers.delete(key);
      await act(async()=>task.fn());
      await settle();
    };
    await mount(t,Membership);
    const good=f.status;
    f.status={status:'unavailable'};
    await poll();
    assert.doesNotMatch(host.textContent,/Quedan 2 de 3|2 of 3 requests left/);
    await visibility('hidden');
    assert.ok(![...timers.values()].some(x=>x.ms===60000));
    await visibility('visible');
    f.status={...good,askAllowance:{day:today(),viaFamily:true,limit:11,remaining:8}};
    await poll();
    assert.match(host.textContent,es?/Quedan 8 de 11/:/8 of 11 requests left/);
    assert.ok(button(es?'Compras nuevas en pausa':'New purchases paused')?.disabled);
    f.status={status:'disabled'};
    await poll();
    assert.ok(![...timers.values()].some(x=>x.ms===60000));
    assert.deepEqual(f.actions,['status','status','status','status']);
  });
  for(const mode of ['snapshot','silent write','login event','token refresh','late identity']){
    test('handoff / '+lang+' / recording text / '+mode,async t=>{
      api.language=lang;
      const gate=Promise.withResolvers();
      api.snapshot=async()=>{
        if(mode==='snapshot')await gate.promise;
        return deviceSnapshot();
      };
      await mount(t,Privacy,privacy);
      const session=api.auth.getSession;
      if(mode==='late identity'){
        t.mock.timers.enable({apis:['setTimeout']});
        api.auth.getSession=()=>f.writes.length?gate.promise:session();
      }else if(mode!=='snapshot')f.writeGate=gate.promise;
      await click(label);
      if(mode==='late identity'){
        await act(async()=>t.mock.timers.tick(15001));
        api.auth.getSession=session;
        await act(async()=>gate.resolve(await session()));
      }else{
        await change(mode==='token refresh'?login('one',2):login('two'),mode==='login event'||mode==='token refresh');
        await act(async()=>gate.resolve());
      }
      await settle();
      assert.equal(f.shared.length,mode==='token refresh'?1:0);
      assert.equal(f.deleted.length,f.writes.length);
      if(mode==='snapshot')assert.equal(f.writes.length,0);
      if(mode!=='token refresh'){
        f.writeGate=null;
        await click(label);
        assert.equal(f.shared.length,1);
      }
      assert.equal(f.events.size,1);
      assert.equal(f.deleted.length,f.writes.length);
      assert.equal(f.writes.at(-1).recordings[0].transcript.text,'Local transcript');
      assert.equal(f.writes.at(-1).export_manifest.original_audio_included,false);
      assert.ok(!JSON.stringify(f.writes).includes(PRIVATE));
    });
  }
  test('handoff / '+lang+' / support distinguishes the separate private recording control',async t=>{
    api.language=lang;
    await mount(t,Privacy,privacy);
    const output=new JSDOM(subscriptionHelp('fixture@offline.invalid'));
    const section=output.window.document.querySelector('section[lang="'+lang+'"]');
    assert.ok(button(label));
    assert.ok(section.textContent.includes(label));
    assert.match(section.textContent,es?/no incluye el audio original/i:/does not include original audio/i);
    output.window.close();
  });
}