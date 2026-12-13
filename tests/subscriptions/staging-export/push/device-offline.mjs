// Offline SDK/device-transport fixture. Never connects to hosted services.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {createClient} from '@supabase/supabase-js';
import {fixture,A,B,id} from '../../data-export-fixture.mjs';
import {addPersonalRows} from '../personal/synthetic-fixture.mjs';
import {fakeToken} from '../hosted/offline-fixture.mjs';
import {collectorFor} from './collector.mjs';

const compile=p=>ts.transpileModule(readFileSync(p,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const personal={};new Function('exports',compile('src/lib/dataExportPersonal.ts'))(personal);
const transport={};new Function('exports','require',compile('src/stagingExport/transport.ts'))(transport,()=>personal);
export const {ORIGIN,emailFor}=transport;
export const RPC='/rest/v1/rpc/export_my_push_records_v1';
export const CONFIG={publishableKey:'sb_publishable_OFFLINE_SYNTHETIC_VALUE',actorIds:{A,B,C:id(3)},sourceCommit:'b'.repeat(40)};
export const PASSWORD='OFFLINE_SYNTHETIC_PASSWORD_ONLY_123';
const json=(v,status=200,headers={})=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json',...headers}});
export function pushEnvelope(actor=A,n=1005){
 const stamp='2026-12-12T19:00:00+00:00';
 return {schema_version:1,profile_id:actor,table_counts:{push_devices:n,push_deliveries:n},
  push_devices:Array.from({length:n},(_,i)=>({platform:'ios',environment:'sandbox',enabled:false,app_build:296,created_at:stamp,updated_at:stamp,last_registered_at:stamp,invalidated_at:i%2?stamp:null})),
  push_deliveries:Array.from({length:n},(_,i)=>({status:'suppressed',attempt_count:i,last_attempt_at:null,created_at:stamp,updated_at:stamp}))};
}
export function createDeviceFixture({mutate,payload=pushEnvelope(),billingPayload,communityPayload,formerHouseholdPayload,preferencePayload,emailHistoryPayload,pageCap=37}={}){
 const {state}=fixture();addPersonalRows(state);const calls=[];const issuedAt=Date.now();let clock=issuedAt,actor=A,label='A',loggedIn=false;
 const token=()=>fakeToken(label,issuedAt,{sub:actor});
 const send=async req=>{
  const u=new URL(req.url);calls.push({path:u.pathname,method:req.method,query:u.search,body:req.method==='POST'?await req.clone().text():null});let response;
  if(u.pathname==='/auth/v1/token'){
   label=['A','B','C'].find(a=>emailFor(a)===JSON.parse(calls.at(-1).body).email);assert.ok(label);actor=CONFIG.actorIds[label];loggedIn=true;
   response=json({access_token:token(),refresh_token:'PRIVATE_REFRESH_CANARY',user:{id:actor,email:emailFor(label)}});
  }else if(u.pathname==='/auth/v1/logout'){loggedIn=false;response=new Response(null,{status:204});}
  else if(!loggedIn)response=json({message:'PRIVATE_PROVIDER_CANARY'},401);
  else if(u.pathname==='/auth/v1/user')response=json({id:actor,email:emailFor(label)});
  else if(u.pathname==='/rest/v1/rpc/export_my_communication_preferences_v1'&&preferencePayload)response=json(preferencePayload);
  else if(u.pathname==='/rest/v1/rpc/export_my_communication_email_history_v1'&&emailHistoryPayload)response=json(emailHistoryPayload);
  else if(u.pathname===RPC)response=json(payload);
  else if(u.pathname==='/rest/v1/rpc/export_my_billing_records_v1'&&billingPayload)response=json(billingPayload);
  else if(u.pathname==='/rest/v1/rpc/export_my_community_records_v1'&&communityPayload)response=json(communityPayload);
  else if(u.pathname==='/rest/v1/rpc/export_my_former_household_invitations_v1'&&formerHouseholdPayload)response=json(formerHouseholdPayload);
  else{
   const table=u.pathname.split('/').at(-1),owner=[...u.searchParams.keys()].find(k=>!['select','order','offset','limit'].includes(k));
   const order=u.searchParams.get('order').split('.')[0];
   const all=(state.rows[table]??[]).filter(r=>r[owner]===u.searchParams.get(owner).slice(3)).sort((a,b)=>a[order].localeCompare(b[order]));
   const offset=Number(u.searchParams.get('offset')),rows=all.slice(offset,offset+pageCap);
   response=json(rows,200,{'content-range':(rows.length?offset+'-'+(offset+rows.length-1):'*')+'/'+all.length});
  }
  return mutate?await mutate(req,response)??response:response;
 };
 const request=transport.createExportTransport(CONFIG,send,()=>clock);
 const client=createClient(ORIGIN,CONFIG.publishableKey,{global:{fetch:request},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'offline_v4_device'}});
 const raw=(path=RPC,options={})=>request(ORIGIN+path,{method:'POST',body:'{}',...options,headers:{apikey:CONFIG.publishableKey,authorization:'Bearer '+token(),...options.headers}});
 const login=async(selected='A')=>{const r=await client.auth.signInWithPassword({email:emailFor(selected),password:PASSWORD});assert.equal(r.error,null);return r;};
 return {client,collect:collectorFor(client),login,raw,calls,payload,state,expire:()=>clock+=4000000};
}
export async function buildNativePayload(){
 const f=createDeviceFixture();try{
  await f.login();const value=await f.collect(A);
  assert.equal(value.export_manifest.schema_version,4);assert.equal(Object.keys(value.export_manifest.table_counts).length,50);
  assert.deepEqual(value.push_devices,f.payload.push_devices);assert.deepEqual(value.push_deliveries,f.payload.push_deliveries);
  assert.ok(!/PRIVATE_|PRIVATE_SENTINEL/.test(JSON.stringify(value)));
  assert.equal(f.calls.filter(c=>c.path===RPC).length,1);
  // A fixed synthetic timestamp makes the native byte-for-byte fixture reproducible.
  value.exported_at='2026-12-12T19:00:00.000Z';return value;
 }finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
}
