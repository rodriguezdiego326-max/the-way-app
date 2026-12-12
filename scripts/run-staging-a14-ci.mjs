#!/usr/bin/env node
// Ordinary Auth and bounded negative review RPCs only. No Auth Admin, SQL,
// refresh, checkout, positive independent approval, or production route.
import {createHmac} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync,realpathSync,writeFileSync} from 'node:fs';
import {join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {PROJECT_REF,ORIGIN,FUNCTION,STAGING_PUBLISHABLE_KEY,exactKeys} from './run-staging-expired-token-ci.mjs';

export const FIXTURES=Object.freeze({
 applicant:'solapath-qualification-v2-a14-applicant-dec11@example.invalid',
 reviewer:'solapath-qualification-v2-a14-reviewer-dec11@example.invalid',
});
const REPOSITORY='rodriguezdiego326-max/the-way-app';
const BRANCH='refs/heads/codex/staging-v2-security';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA=/^[0-9a-f]{40}$/;
const RPC='/rest/v1/rpc/';
const CASE_NAMES=Object.freeze([
 ...Object.keys(FIXTURES).flatMap(a=>[a+'_identity_aal1',a+'_registry_role',
  a+'_disabled_aal1',a+'_owned_membership',a+'_pending_request']),
 'applicant_list_aal1_denied','applicant_review_aal1_denied',
 'reviewer_list_aal1_denied','reviewer_review_aal1_denied',
 'applicant_real_totp_aal2','applicant_disabled_aal2',
 'reviewer_real_totp_aal2','reviewer_disabled_aal2',
 'applicant_list_aal2_denied','applicant_review_aal2_denied',
 'reviewer_retained_aal1_list_denied','reviewer_retained_aal1_review_denied',
 'reviewer_aal2_pending_list','reviewer_self_approval_false',
 'reviewer_independent_false','reviewer_independent_null',
 'applicant_still_pending','reviewer_still_pending',
 'applicant_local_signout','reviewer_local_signout',
]);
export {CASE_NAMES};
const REASONS=new Set(['matched','assertion_failed','network_failure','response_invalid',
 'response_too_large','response_unreadable','redirect_blocked','token_invalid',
 'token_identity_mismatch','token_expiring','mfa_failed','fresh_fixture_required',
 'route_blocked','prerequisite_failed']);
const STOP_CODES=new Set(['configuration_invalid','staging_target_mismatch',
 'fresh_preflight_required','fixture_credentials_required','manual_reviewed_context_required',
 'runner_root_required','prerequisite_failed','unexpected_failure']);
function fail(code){throw Object.assign(new Error('fixed_a14_failure'),{fixedCode:code});}
function need(condition,code){if(!condition)fail(code);}
export function receiptRootOutsideRepo(repo,root){
 const path=relative(repo,root);
 need(path==='..'||path.startsWith('..'+sep),'runner_root_required');
}
function recordReason(error){return REASONS.has(error?.fixedCode)?error.fixedCode:'assertion_failed';}
function codeOf(response){
 if(response?.status===403&&response.body?.code==='42501'&&
  ['app_owner_required','mfa_required','active_session_required'].includes(response.body.message))return response.body.message;
 return null;
}
export function validateConfig(raw,now=Date.now()){
 need(typeof raw==='string'&&raw.length>0&&raw.length<=32768,'configuration_invalid');
 let c;try{c=JSON.parse(raw);}catch{fail('configuration_invalid');}
 need(exactKeys(c,['projectRef','preflight','accounts']),'configuration_invalid');
 need(c.projectRef===PROJECT_REF,'staging_target_mismatch');
 need(exactKeys(c.preflight,['checkedAt','securityNotificationsOff','authHooksAbsent','totpEnabled','smsDisabled']),'fresh_preflight_required');
 const checked=Date.parse(c.preflight.checkedAt);
 need(Number.isFinite(checked)&&checked<=now+300000&&now-checked<86400000&&
  ['securityNotificationsOff','authHooksAbsent','totpEnabled','smsDisabled'].every(k=>c.preflight[k]===true),'fresh_preflight_required');
 need(exactKeys(c.accounts,Object.keys(FIXTURES)),'fixture_credentials_required');
 for(const [alias,email] of Object.entries(FIXTURES)){
  const a=c.accounts[alias];
  need(exactKeys(a,['email','password'])&&a.email===email&&typeof a.password==='string'&&
   a.password.length>=20&&a.password.length<=256,'fixture_credentials_required');
 }
 need(c.accounts.applicant.password!==c.accounts.reviewer.password,'fixture_credentials_required');
 return c;
}
export function validateContext(env,commit){
 need(env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_REPOSITORY===REPOSITORY&&
  env.GITHUB_REF===BRANCH&&env.GITHUB_JOB==='manual-a14'&&env.GITHUB_RUN_ATTEMPT==='1'&&
  env.SOLAPATH_RUN_A14==='true'&&env.SOLAPATH_RUN_EXPIRY==='false'&&
  SHA.test(env.GITHUB_SHA??'')&&env.GITHUB_SHA===commit&&
  env.SOLAPATH_A14_REVIEWED_SHA===commit&&/^\d{1,20}$/.test(env.GITHUB_RUN_ID??''),'manual_reviewed_context_required');
 need(typeof env.RUNNER_TEMP==='string'&&env.RUNNER_TEMP.startsWith('/'),'runner_root_required');
}
export function claimsOf(token,identity,aal,now=Date.now()){
 need(typeof token==='string'&&token.length<8192&&/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token),'token_invalid');
 let claims,header;try{header=JSON.parse(Buffer.from(token.split('.')[0],'base64url').toString('utf8'));
  claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));}catch{fail('token_invalid');}
 need(['ES256','RS256'].includes(header?.alg),'token_invalid');
 need(claims?.iss===ORIGIN+'/auth/v1'&&claims.role==='authenticated'&&
  claims.aal===aal&&UUID.test(claims.sub??'')&&claims.sub===identity&&
  UUID.test(claims.session_id??''),'token_identity_mismatch');
 need(Number.isInteger(claims.exp)&&claims.exp*1000>now+60000&&
  claims.exp*1000<=now+90*60000,'token_expiring');
 return claims;
}
export function totp(secret,now=Date.now()){
 need(typeof secret==='string'&&/^[A-Z2-7]{16,128}=*$/i.test(secret)&&Number.isFinite(now)&&now>=0,'mfa_failed');
 let value=0,bits=0;const bytes=[];
 for(const char of secret.replace(/=+$/,'').toUpperCase()){
  value=(value<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(char);bits+=5;
  if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8;}
 }
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(now/30000)));
 const digest=createHmac('sha1',Buffer.from(bytes)).update(counter).digest();
 return String((digest.readUInt32BE(digest[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
}
export function validateRequest(path,method,body,scope={}){
 let allowed=false;
 if(path==='/auth/v1/token?grant_type=password'&&method==='POST'){
  allowed=exactKeys(body,['email','password'])&&Object.values(FIXTURES).includes(body.email)&&
   typeof body.password==='string'&&body.password.length>=20&&body.password.length<=256;
 }else if(path==='/auth/v1/user'&&method==='GET')allowed=body===undefined;
 else if(path==='/functions/v1/'+FUNCTION&&method==='POST')allowed=exactKeys(body,['action'])&&body.action==='status';
 else if(path==='/auth/v1/factors'&&method==='POST'){
  allowed=exactKeys(body,['factor_type','friendly_name'])&&body.factor_type==='totp'&&body.friendly_name==='A14 disposable qualification';
 }else if(method==='POST'&&UUID.test(scope.factorId??'')&&path==='/auth/v1/factors/'+scope.factorId+'/challenge'){
  allowed=exactKeys(body,[]);
 }else if(method==='POST'&&UUID.test(scope.factorId??'')&&path==='/auth/v1/factors/'+scope.factorId+'/verify'){
  allowed=exactKeys(body,['challenge_id','code'])&&UUID.test(body.challenge_id??'')&&/^\d{6}$/.test(body.code??'');
 }else if(path==='/auth/v1/logout?scope=local'&&method==='POST')allowed=body===undefined;
 else if(method==='POST'&&[RPC+'get_app_admin_role',RPC+'get_my_family_adult_review',RPC+'list_pending_family_adult_reviews'].includes(path)){
  allowed=exactKeys(body,[]);
 }else if(path===RPC+'request_family_adult_review'&&method==='POST'){
  allowed=exactKeys(body,['p_membership'])&&UUID.test(scope.ownMembership??'')&&body.p_membership===scope.ownMembership;
 }else if(path===RPC+'review_family_adult_eligibility'&&method==='POST'){
  allowed=exactKeys(body,['p_membership','p_decision','p_independent_check'])&&UUID.test(body.p_membership??'')&&
   body.p_decision==='approved'&&
   ((body.p_membership===scope.ownMembership&&body.p_independent_check===true)||
    (body.p_membership===scope.otherMembership&&[false,null].includes(body.p_independent_check)));
 }
 need(allowed,'route_blocked');return ORIGIN+path;
}
export async function requestJson(path,method,body,{token,scope={},fetchImpl=fetch}={}){
 const url=validateRequest(path,method,body,scope);
 const headers={apikey:STAGING_PUBLISHABLE_KEY,'content-type':'application/json'};
 if(token){need(typeof token==='string'&&token.length<8192&&!/[\r\n]/.test(token),'token_invalid');headers.authorization='Bearer '+token;}
 let response;
 try{response=await fetchImpl(url,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(20000)});}
 catch{fail('network_failure');}
 need(response.status<300||response.status>=400,'redirect_blocked');
 if(response.status===204){need(path==='/auth/v1/logout?scope=local','response_invalid');return {status:204,body:null};}
 const reader=response.body?.getReader();need(reader,'response_unreadable');
 const max=path==='/auth/v1/factors'&&response.status===200?512*1024:64*1024;
 const parts=[];let size=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
   if(size>max){await reader.cancel().catch(()=>{});fail('response_too_large');}parts.push(Buffer.from(value));}
 }catch(error){if(error.fixedCode)throw error;fail('response_unreadable');}
 finally{reader.releaseLock();}
 let data;try{data=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{fail('response_invalid');}
 return {status:response.status,body:data};
}
export async function qualify({env=process.env,now=Date.now,pause=sleep,fetchImpl=fetch,
 currentCommit=()=>execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',cwd:fileURLToPath(new URL('..',import.meta.url))}).trim()}={}){
 const report={schemaVersion:1,projectRef:PROJECT_REF,scope:'genuine_a14_negative_boundaries',
  runId:/^\d{1,20}$/.test(env.GITHUB_RUN_ID??'')?env.GITHUB_RUN_ID:null,
  sourceCommit:SHA.test(env.GITHUB_SHA??'')?env.GITHUB_SHA:null,runAttempt:1,
  status:'blocked',code:null,cases:[],clientBoundaryChecksPassed:false,
  fullA14Qualified:false,fullStageAQualified:false,productionReleaseReady:false,
  independentInventoryRequired:true,dashboardUserCleanupRequired:true,cleanupVerified:false};
 const sessions={};let config;
 const check=async(name,action)=>{
  need(CASE_NAMES.includes(name)&&!report.cases.some(c=>c.name===name),'prerequisite_failed');
  try{const {response,pass}=await action();const row={name,pass:pass===true,httpStatus:response.status,reason:pass?'matched':'assertion_failed',providerCode:codeOf(response)};
   report.cases.push(row);return row.pass;
  }catch(error){report.cases.push({name,pass:false,httpStatus:null,reason:recordReason(error),providerCode:null});return false;}
 };
 const call=(ctx,path,body,level='aal1',method='POST')=>{
  const token=ctx[level];claimsOf(token,ctx.id,level,now());
  return requestJson(path,method,body,{token,fetchImpl,scope:{ownMembership:ctx.membership,otherMembership:ctx.otherMembership,factorId:ctx.factorId}});
 };
 const assertResponse=(response,pass)=>({response,pass});
 const disabled=async(ctx,level)=>{const r=await call(ctx,'/functions/v1/'+FUNCTION,{action:'status'},level);
  return assertResponse(r,r.status===200&&exactKeys(r.body,['status','checkoutEnabled'])&&r.body.status==='disabled'&&r.body.checkoutEnabled===false);};
 const denied=async(ctx,name,path,body,level,code)=>check(name,async()=>{
  const r=await call(ctx,path,body,level);return assertResponse(r,r.status===403&&r.body?.code==='42501'&&r.body.message===code);
 });
 const selfBody=ctx=>({p_membership:ctx.membership,p_decision:'approved',p_independent_check:true});
 try{
  validateContext(env,currentCommit());
  const raw=env.SOLAPATH_STAGING_A14_CONFIG_JSON;delete env.SOLAPATH_STAGING_A14_CONFIG_JSON;
  config=validateConfig(raw,now());
  for(const alias of Object.keys(FIXTURES)){
   const identityOk=await check(alias+'_identity_aal1',async()=>{
    const login=await requestJson('/auth/v1/token?grant_type=password','POST',config.accounts[alias],{fetchImpl});
    need(login.status===200&&UUID.test(login.body?.user?.id??'')&&typeof login.body.access_token==='string','prerequisite_failed');
    const ctx={id:login.body.user.id,aal1:login.body.access_token};
    const claims=claimsOf(ctx.aal1,ctx.id,'aal1',now());ctx.sessionId=claims.session_id;
    const user=await call(ctx,'/auth/v1/user',undefined,'aal1','GET');
    need(user.status===200&&user.body?.id===ctx.id&&user.body.email===FIXTURES[alias]&&typeof user.body.email_confirmed_at==='string','prerequisite_failed');
    sessions[alias]=ctx;
    need(Array.isArray(user.body.factors??[])&&(user.body.factors??[]).length===0,'fresh_fixture_required');
    return assertResponse(user,true);
   });
   need(identityOk,'prerequisite_failed');
   const ctx=sessions[alias];
   if(alias==='reviewer')need(ctx.id!==sessions.applicant.id,'prerequisite_failed');
   need(await check(alias+'_registry_role',async()=>{const r=await call(ctx,RPC+'get_app_admin_role',{});
    return assertResponse(r,r.status===200&&r.body===(alias==='reviewer'?'APP_OWNER':null));}),'prerequisite_failed');
   need(await check(alias+'_disabled_aal1',()=>disabled(ctx,'aal1')),'prerequisite_failed');
   need(await check(alias+'_owned_membership',async()=>{const r=await call(ctx,RPC+'get_my_family_adult_review',{});
    const pass=r.status===200&&exactKeys(r.body,['membership_id','state'])&&UUID.test(r.body.membership_id??'')&&r.body.state==='not_requested';
    if(pass)ctx.membership=r.body.membership_id;return assertResponse(r,pass);
   }),'prerequisite_failed');
   need(await check(alias+'_pending_request',async()=>{const r=await call(ctx,RPC+'request_family_adult_review',{p_membership:ctx.membership});
    return assertResponse(r,r.status===200&&r.body===true);}),'prerequisite_failed');
  }
  config=undefined;
  const a=sessions.applicant,r=sessions.reviewer;
  need(a.membership!==r.membership,'prerequisite_failed');
  a.otherMembership=r.membership;r.otherMembership=a.membership;
  for(const [alias,ctx,code] of [['applicant',a,'app_owner_required'],['reviewer',r,'mfa_required']]){
   await denied(ctx,alias+'_list_aal1_denied',RPC+'list_pending_family_adult_reviews',{},'aal1',code);
   await denied(ctx,alias+'_review_aal1_denied',RPC+'review_family_adult_eligibility',selfBody(ctx),'aal1',code);
  }
  for(const alias of Object.keys(FIXTURES)){
   const ctx=sessions[alias],started=now();
   const ok=await check(alias+'_real_totp_aal2',async()=>{
    const enrollment=await call(ctx,'/auth/v1/factors',{factor_type:'totp',friendly_name:'A14 disposable qualification'});
    need(enrollment.status===200&&UUID.test(enrollment.body?.id??'')&&typeof enrollment.body.totp?.secret==='string','mfa_failed');
    ctx.factorId=enrollment.body.id;const secret=enrollment.body.totp.secret;
    const challenge=await call(ctx,'/auth/v1/factors/'+ctx.factorId+'/challenge',{});
    need(challenge.status===200&&UUID.test(challenge.body?.id??''),'mfa_failed');
    const remaining=30000-now()%30000;if(remaining<4000)await pause(remaining+100);
    const verified=await call(ctx,'/auth/v1/factors/'+ctx.factorId+'/verify',{challenge_id:challenge.body.id,code:totp(secret,now())});
    need(verified.status===200&&typeof verified.body?.access_token==='string'&&verified.body.access_token!==ctx.aal1,'mfa_failed');
    const claims=claimsOf(verified.body.access_token,ctx.id,'aal2',now());
    need(claims.session_id===ctx.sessionId&&Array.isArray(claims.amr)&&claims.amr.some(m=>m.method==='totp'&&
     Number.isInteger(m.timestamp)&&m.timestamp*1000>=started-120000&&m.timestamp*1000<=now()+300000),'mfa_failed');
    ctx.aal2=verified.body.access_token;
    const user=await call(ctx,'/auth/v1/user',undefined,'aal2','GET');
    return assertResponse(user,user.status===200&&user.body?.id===ctx.id&&user.body.email===FIXTURES[alias]&&
     Array.isArray(user.body.factors)&&user.body.factors.some(f=>f.id===ctx.factorId&&f.factor_type==='totp'&&f.status==='verified'));
   });
   need(ok,'prerequisite_failed');
   need(await check(alias+'_disabled_aal2',()=>disabled(ctx,'aal2')),'prerequisite_failed');
  }
  await denied(a,'applicant_list_aal2_denied',RPC+'list_pending_family_adult_reviews',{},'aal2','app_owner_required');
  await denied(a,'applicant_review_aal2_denied',RPC+'review_family_adult_eligibility',selfBody(a),'aal2','app_owner_required');
  await denied(r,'reviewer_retained_aal1_list_denied',RPC+'list_pending_family_adult_reviews',{},'aal1','mfa_required');
  await denied(r,'reviewer_retained_aal1_review_denied',RPC+'review_family_adult_eligibility',selfBody(r),'aal1','mfa_required');
  await check('reviewer_aal2_pending_list',async()=>{
   const response=await call(r,RPC+'list_pending_family_adult_reviews',{},'aal2');
   const rows=response.body;
   return assertResponse(response,response.status===200&&Array.isArray(rows)&&rows.length===1&&
    exactKeys(rows[0],['membership_id','account_id','requested_at'])&&rows[0].membership_id===a.membership&&
    rows[0].account_id===a.id&&Number.isFinite(Date.parse(rows[0].requested_at)));
  });
  await check('reviewer_self_approval_false',async()=>{
   const response=await call(r,RPC+'review_family_adult_eligibility',selfBody(r),'aal2');
   return assertResponse(response,response.status===200&&response.body===false);
  });
  for(const independent of [false,null])await check('reviewer_independent_'+String(independent),async()=>{
   const response=await call(r,RPC+'review_family_adult_eligibility',
    {p_membership:a.membership,p_decision:'approved',p_independent_check:independent},'aal2');
   return assertResponse(response,response.status===200&&response.body===false);
  });
  for(const alias of Object.keys(FIXTURES))await check(alias+'_still_pending',async()=>{
   const ctx=sessions[alias],response=await call(ctx,RPC+'get_my_family_adult_review',{},'aal2');
   return assertResponse(response,response.status===200&&exactKeys(response.body,['membership_id','state'])&&
    response.body.membership_id===ctx.membership&&response.body.state==='pending');
  });
 }catch(error){report.code=STOP_CODES.has(error?.fixedCode)?error.fixedCode:'unexpected_failure';}
 finally{
  delete env.SOLAPATH_STAGING_A14_CONFIG_JSON;config=undefined;
  for(const [alias,ctx] of Object.entries(sessions)){
   await check(alias+'_local_signout',async()=>{
    const token=ctx.aal2??ctx.aal1;
    const response=await requestJson('/auth/v1/logout?scope=local','POST',undefined,{token,fetchImpl});
    return assertResponse(response,response.status===204);
   });
   delete ctx.aal1;delete ctx.aal2;
  }
 }
 const complete=report.cases.length===CASE_NAMES.length&&CASE_NAMES.every(n=>report.cases.some(c=>c.name===n&&c.pass));
 if(complete&&!report.code){report.status='client_checks_passed_pending_inventory';report.clientBoundaryChecksPassed=true;}
 else if(!report.code)report.code='prerequisite_failed';
 const completedAt=now();report.checkedAtUtc=Number.isFinite(completedAt)?new Date(completedAt).toISOString():null;
 return report;
}
export function validateReceipt(r,runId,sha){
 need(exactKeys(r,['schemaVersion','projectRef','scope','runId','sourceCommit','runAttempt','status','code','cases',
  'clientBoundaryChecksPassed','fullA14Qualified','fullStageAQualified','productionReleaseReady',
  'independentInventoryRequired','dashboardUserCleanupRequired','cleanupVerified','checkedAtUtc']),'response_invalid');
 need(r.schemaVersion===1&&r.projectRef===PROJECT_REF&&r.scope==='genuine_a14_negative_boundaries'&&
  typeof runId==='string'&&/^[1-9]\d{0,19}$/.test(runId)&&typeof sha==='string'&&SHA.test(sha)&&
  r.runId===runId&&r.sourceCommit===sha&&r.runAttempt===1&&
  r.fullA14Qualified===false&&r.fullStageAQualified===false&&r.productionReleaseReady===false&&r.cleanupVerified===false&&
  r.independentInventoryRequired===true&&r.dashboardUserCleanupRequired===true&&
  typeof r.checkedAtUtc==='string'&&Number.isFinite(Date.parse(r.checkedAtUtc))&&
  new Date(r.checkedAtUtc).toISOString()===r.checkedAtUtc,'response_invalid');
 need(Array.isArray(r.cases)&&r.cases.length===CASE_NAMES.length&&new Set(r.cases.map(c=>c.name)).size===CASE_NAMES.length,'response_invalid');
 for(const [index,c] of r.cases.entries()){
  const denial=c.name.endsWith('_denied');
  const expectedStatus=denial?403:c.name.endsWith('_local_signout')?204:200;
  const expectedCode=denial?(c.name.startsWith('applicant_')?'app_owner_required':'mfa_required'):null;
  need(exactKeys(c,['name','pass','httpStatus','reason','providerCode'])&&c.name===CASE_NAMES[index]&&
   c.pass===true&&c.reason==='matched'&&c.httpStatus===expectedStatus&&c.providerCode===expectedCode,'response_invalid');
 }
 need(r.code===null&&r.status==='client_checks_passed_pending_inventory'&&r.clientBoundaryChecksPassed===true,'response_invalid');
 return {clientBoundaryChecksPassed:true,fullA14Qualified:false,independentInventoryRequired:true,cleanupVerified:false};
}
const self=fileURLToPath(import.meta.url);
if(process.argv[1]&&resolve(process.argv[1])===self){
 let exit=1;
 try{
  const root=realpathSync(process.env.RUNNER_TEMP);
  const repo=realpathSync(fileURLToPath(new URL('..',import.meta.url)));
  receiptRootOutsideRepo(repo,root);
  const report=await qualify();
  const directory=join(root,'solapath-staging-a14-evidence');
  mkdirSync(directory,{mode:0o700});
  writeFileSync(join(directory,'receipt.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify({status:report.status,cases:report.cases.length,passed:report.cases.filter(c=>c.pass).length}));
  if(report.clientBoundaryChecksPassed){validateReceipt(report,report.runId,report.sourceCommit);exit=0;}
 }catch{console.error('a14_qualification_blocked');}
 process.exitCode=exit;
}
