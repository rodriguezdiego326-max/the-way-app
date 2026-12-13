import {transport as fullTransport,formerHouseholdClient} from '../staging-export/former-household/transport.mjs';
import {collectorFor} from './collector.mjs';
import {channel as preferenceChannel,matchCombinedExport as matchPreferencesExport} from '../communication-preferences/combined-runner.mjs';
import {isDeepStrictEqual} from 'node:util';
import {readFileSync} from 'node:fs';
import {transport as authTransport,inspectBearer} from '../staging-export/hosted/transport.mjs';
import {strictJson} from '../staging-export/hosted/json.mjs';
import {STAGING_PUBLISHABLE_KEY} from '../../../scripts/run-staging-expired-token-ci.mjs';
const PROJECT='axlfbhiedcrefyffmfvs',ORIGIN=`https://${PROJECT}.supabase.co`,RPC='/rest/v1/rpc/export_my_communication_email_history_v1';
const manifest=JSON.parse(readFileSync(new URL('./install-manifest.json',import.meta.url),'utf8'));
const labels=['A','B','C'];
const email=a=>`solapath-qualification-v2-a17-${a.toLowerCase()}@example.invalid`;
const fail=()=>{throw new Error('email_history_qualification_failed');};
export function validateRun(config,accounts,now) {
 if(config?.projectRef!==PROJECT || config?.installationVerified!==true || config?.packetSha256!==manifest.querySha256
 || !/^[a-f0-9]{40}$/.test(config?.sourceCommit??'') || config.reviewedCommit!==config.sourceCommit
 || config.branch!=='codex/a17-email-history-export'
 || config.allowLive!=='STAGING_EMAIL_HISTORY_QUALIFICATION'
 || !Number.isFinite(Date.parse(config.checkedAt)) || Date.parse(config.checkedAt)>now || now-Date.parse(config.checkedAt)>900000
 || config.sessions!==0 || !accounts || Object.keys(accounts).sort().join(',')!=='A,B,C') fail();
 for(const a of labels) if(accounts[a].email!==email(a)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(accounts[a].id)
 || typeof accounts[a].password!=='string'||accounts[a].password.length<20||accounts[a].password.length>256||/[\r\n\0]/.test(accounts[a].password)) fail();
 if(new Set(labels.map(a=>accounts[a].id)).size!==3||new Set(labels.map(a=>accounts[a].password)).size!==3) fail();
}
export function channel({fetchImpl=fetch,now=Date.now}={}) {
 const auth=authTransport({fetchImpl,now}); let rpcCalls=0;
 async function rpc(context,body={}) {
  if(++rpcCalls>16 || !body || !(Object.keys(body).length===0 || (Object.keys(body).join(',')==='profile_id'&&/^[0-9a-f-]{36}$/.test(body.profile_id)))) fail();
  if(context)inspectBearer(context.token,context.id,now());
  const response=await fetchImpl(ORIGIN+RPC,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
   headers:{apikey:STAGING_PUBLISHABLE_KEY,'content-type':'application/json',accept:'application/json',...(context?{authorization:'Bearer '+context.token}:{})},body:JSON.stringify(body)});
  if(response.redirected||(response.status>=300&&response.status<400)||(response.url&&new URL(response.url).origin!==ORIGIN)
   || response.headers.get('content-type')?.split(';')[0]!=='application/json') fail();
  const reader=response.body?.getReader(); if(!reader) fail(); const parts=[];let size=0;
  try {for(;;){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>16384){await reader.cancel();fail();}parts.push(r.value);}}
  finally {reader.releaseLock();}
  return {status:response.status,body:strictJson(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts)))};
 }
 return {rpc,request:async(path,...args)=>{
  if(!['/auth/v1/token?grant_type=password','/auth/v1/user','/auth/v1/logout?scope=local'].includes(path))fail();
  return auth.request(path,...args);
 }};
}
const expected=a=>({schema_version:1,
 communication_email_enrollments:a==='C'?[]:[{enrolled_at:'2026-12-01T12:00:00+00:00',revoked_at:a==='B'?'2026-12-02T12:00:00+00:00':null}],
 communication_email_unsubscribe_tests:a==='C'?[]:[{issued_at:'2026-12-01T12:00:00+00:00',expires_at:'2026-12-03T12:00:00+00:00',used_at:a==='B'?'2026-12-02T12:00:00+00:00':null}]});
export async function runQualification({config,accounts,expectedRecords,fetchImpl=fetch,now=Date.now}) {
 const receipt={status:'blocked',projectRef:PROJECT,sourceCommit:null,cases:[],independentPostcheckRequired:true,hostedAuthEstablished:false};
 try {validateRun(config,accounts,now()); if(!expectedRecords || labels.some(a=>Object.keys(expectedRecords[a]??{}).length!==69))fail();} catch {return receipt;}
 receipt.sourceCommit=config.sourceCommit; const c=channel({fetchImpl,now}); const full=fullTransport({fetchImpl,now}),preferences=preferenceChannel({fetchImpl,now}); let failed=false;
 const check=async(name,fn)=>{try{await fn();receipt.cases.push({name,pass:true});return true;}catch{failed=true;receipt.cases.push({name,pass:false});return false;}};
 await check('anonymous_denied',async()=>{if(![401,403].includes((await c.rpc()).status))fail();});
 for(const a of labels) {
  let ctx,signout=false;
  try {
   const signed=await check(a+'_issued_and_accepted',async()=>{
    const r=await c.request('/auth/v1/token?grant_type=password','POST',{email:accounts[a].email,password:accounts[a].password});
    if(r.status!==200)fail();
    ctx={id:accounts[a].id,email:accounts[a].email,token:r.body?.access_token};inspectBearer(ctx.token,ctx.id,now());
    if(r.body?.user?.id!==ctx.id||r.body?.token_type!=='bearer')fail();
    const u=await c.request('/auth/v1/user','GET',undefined,ctx);if(u.status!==200||u.body?.id!==ctx.id||u.body?.email!==accounts[a].email)fail();
   });
   if(!signed)continue;
   await check(a+'_exact_export',async()=>{const r=await c.rpc(ctx);if(r.status!==200||!isDeepStrictEqual(r.body,expected(a)))fail();});
   await check(a+'_combined_export_exact_72',async()=>{
    const base=formerHouseholdClient(full,ctx);
    const client={...base,rpc(name,args){
     if(!['export_my_communication_preferences_v1','export_my_communication_email_history_v1'].includes(name))return base.rpc(name,args);
     if(!args||Object.keys(args).length)fail();
     return {async abortSignal(signal){if(signal.aborted)fail();const r=await (name==='export_my_communication_preferences_v1'?preferences:c).rpc(ctx);if(signal.aborted)fail();return r.status===200?{data:r.body,error:null}:{data:null,error:{message:'export_read_failed'}};}};
    }};
    const value=await collectorFor(client)(ctx.id);
    matchCombinedExport(value,expectedRecords[a],a,now());
   });
   await check(a+'_foreign_argument_denied',async()=>{const r=await c.rpc(ctx,{profile_id:accounts[a==='A'?'B':'A'].id});if(![400,403,404].includes(r.status))fail();});
   signout=await check(a+'_local_signout',async()=>{if((await c.request('/auth/v1/logout?scope=local','POST',undefined,ctx)).status!==204)fail();});
   if(signout)await check(a+'_same_revoked_bearer_denied',async()=>{if(![401,403].includes((await c.rpc(ctx)).status))fail();});
  } finally {
   if(ctx&&!signout)await check(a+'_cleanup_signout',async()=>{if((await c.request('/auth/v1/logout?scope=local','POST',undefined,ctx)).status!==204)fail();});
  }
 }
 receipt.status=failed?'failed':'client_checks_passed_postcheck_pending';
 return receipt; // Never claims hosted provenance; trusted workflow + provider receipt must establish it.
}

export function matchCombinedExport(value,wanted,label,now=Date.now()) {
 if(!value||value.export_manifest?.schema_version!==9||value.export_manifest.email_history_scope!=='requester_retained_email_enrollment_and_unsubscribe_test_v1')fail();
 const prior=structuredClone(value);let rows=0;
 for(const category of ['communication_email_enrollments','communication_email_unsubscribe_tests']){
  if(!isDeepStrictEqual(value[category],expected(label)[category])||value.export_manifest.table_counts?.[category]!==expected(label)[category].length)fail();
  rows+=expected(label)[category].length;delete prior[category];delete prior.export_manifest.table_counts[category];
 }
 delete prior.export_manifest.email_history_scope;prior.export_manifest.schema_version=8;
 return matchPreferencesExport(prior,wanted,label,now)+rows;
}
