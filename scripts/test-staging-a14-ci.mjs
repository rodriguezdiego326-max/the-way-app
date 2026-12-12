import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {CASE_NAMES,FIXTURES,validateConfig,validateContext,claimsOf,totp,validateRequest,requestJson,qualify,validateReceipt,receiptRootOutsideRepo} from './run-staging-a14-ci.mjs';
import {PROJECT_REF,ORIGIN,FUNCTION} from './run-staging-expired-token-ci.mjs';

const SHA='b'.repeat(40),NOW=Date.parse('2026-12-12T01:30:00Z');
const uid=n=>'70000000-0000-4000-8000-'+String(n).padStart(12,'0');
const passwordA='OFFLINE_ONLY_APPLICANT_PASSWORD_123';
const passwordR='OFFLINE_ONLY_REVIEWER_PASSWORD_456';
const SECRET='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const config=()=>({projectRef:PROJECT_REF,preflight:{checkedAt:new Date(NOW-60000).toISOString(),
 securityNotificationsOff:true,authHooksAbsent:true,totpEnabled:true,smsDisabled:true},
 accounts:{applicant:{email:FIXTURES.applicant,password:passwordA},reviewer:{email:FIXTURES.reviewer,password:passwordR}}});
const env=()=>({GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:'rodriguezdiego326-max/the-way-app',
 GITHUB_REF:'refs/heads/codex/staging-v2-security',GITHUB_JOB:'manual-a14',GITHUB_RUN_ATTEMPT:'1',
 GITHUB_RUN_ID:'123456',GITHUB_SHA:SHA,SOLAPATH_A14_REVIEWED_SHA:SHA,SOLAPATH_RUN_A14:'true',
 SOLAPATH_RUN_EXPIRY:'false',RUNNER_TEMP:'/tmp',SOLAPATH_STAGING_A14_CONFIG_JSON:JSON.stringify(config())});
function token(alias,aal,time=NOW,extra={},header={alg:'ES256',typ:'JWT'}){
 const n=alias==='applicant'?1:2;
 return [header,{iss:ORIGIN+'/auth/v1',sub:uid(n),session_id:uid(n+10),aal,role:'authenticated',
  exp:Math.floor(time/1000)+3600,amr:[{method:aal==='aal2'?'totp':'password',timestamp:Math.floor(time/1000)}],...extra}]
  .map(v=>Buffer.from(JSON.stringify(v)).toString('base64url')).join('.')+'.offline_signature';
}
function provider({mutate,clock=()=>NOW,qrLength=0}={}){
 const state={applicant:{pending:false,mfa:false},reviewer:{pending:false,mfa:false}},calls=[];
 const fetchImpl=async(url,options)=>{
  assert.ok(url.startsWith(ORIGIN+'/'));assert.equal(options.redirect,'error');assert.ok(options.signal);
  const path=url.slice(ORIGIN.length),body=options.body===undefined?undefined:JSON.parse(options.body);
  let alias=body?.email===FIXTURES.reviewer?'reviewer':'applicant',aal='aal1';
  if(options.headers.authorization){
   const c=JSON.parse(Buffer.from(options.headers.authorization.slice(7).split('.')[1],'base64url'));
   alias=c.sub===uid(2)?'reviewer':'applicant';aal=c.aal;
  }
  const n=alias==='applicant'?1:2,actor=state[alias];
  let status=200,data;
  if(path==='/auth/v1/token?grant_type=password')data={access_token:token(alias,'aal1',clock()),refresh_token:'OFFLINE_REFRESH_SENTINEL',user:{id:uid(n)}};
  else if(path==='/auth/v1/user')data={id:uid(n),email:FIXTURES[alias],email_confirmed_at:new Date(NOW-10000).toISOString(),
   factors:actor.mfa?[{id:uid(n+30),factor_type:'totp',status:'verified'}]:[]};
  else if(path==='/functions/v1/'+FUNCTION)data={status:'disabled',checkoutEnabled:false};
  else if(path==='/rest/v1/rpc/get_app_admin_role')data=alias==='reviewer'?'APP_OWNER':null;
  else if(path==='/rest/v1/rpc/get_my_family_adult_review')data={membership_id:uid(n+20),state:actor.pending?'pending':'not_requested'};
  else if(path==='/rest/v1/rpc/request_family_adult_review'){actor.pending=true;data=true;}
  else if(path==='/auth/v1/factors')data={id:uid(n+30),type:'totp',totp:{secret:SECRET,qr_code:'x'.repeat(qrLength)}};
  else if(path==='/auth/v1/factors/'+uid(n+30)+'/challenge')data={id:uid(n+40)};
  else if(path==='/auth/v1/factors/'+uid(n+30)+'/verify'){
   assert.equal(body.code,totp(SECRET,clock()));actor.mfa=true;
   data={access_token:token(alias,'aal2',clock()),refresh_token:'OFFLINE_REFRESH_SENTINEL'};
  }else if(path==='/auth/v1/logout?scope=local'){status=204;data=null;}
  else if(['list_pending_family_adult_reviews','review_family_adult_eligibility'].some(p=>path==='/rest/v1/rpc/'+p)){
   if(alias==='applicant'||aal==='aal1'){status=403;data={code:'42501',message:alias==='applicant'?'app_owner_required':'mfa_required',hint:'OFFLINE_PROVIDER_PRIVATE_SENTINEL'};}
   else if(path.endsWith('list_pending_family_adult_reviews'))data=[{membership_id:uid(21),account_id:uid(1),requested_at:new Date(NOW).toISOString()}];
   else data=false;
  }else throw new Error('offline_route_not_modeled');
  const call={path,method:options.method,body,alias,aal,status,data};calls.push(call);
  const change=mutate?.(call,state,calls);
  if(change instanceof Response)return change;
  if(change){status=change.status??status;data=Object.hasOwn(change,'data')?change.data:data;}
  return new Response(status===204?null:JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
 };
 return {fetchImpl,calls,state};
}
async function run(options={}){
 const clock=options.clock??(()=>NOW),p=provider({...options,clock}),environment=options.env??env();
 const report=await qualify({env:environment,now:clock,fetchImpl:p.fetchImpl,
  currentCommit:()=>options.commit??SHA,pause:options.pause??(async()=>{})});
 return {report,environment,...p};
}
test('strict fixed staging configuration accepts only the two named disposable accounts',()=>{
 assert.equal(validateConfig(JSON.stringify(config()),NOW).projectRef,PROJECT_REF);
 const variations=[
  c=>{c.projectRef='tmdozaxdvammarxsxjai';},
  c=>{c.origin='https://example.invalid';},
  c=>{c.accounts.applicant.email=FIXTURES.reviewer;},
  c=>{c.accounts.reviewer.password=passwordA;},
  c=>{c.accounts.applicant.password='short';},
  c=>{c.accounts.reviewer.secret='sb_secret_OFFLINE';},
  c=>{c.accounts.third={email:'someone@example.invalid',password:passwordA};},
  c=>{c.preflight.authHooksAbsent=false;},
  c=>{c.preflight.checkedAt=new Date(NOW-86400000).toISOString();},
  c=>{c.preflight.checkedAt=new Date(NOW+300001).toISOString();},
 ];
 for(const mutate of variations){const c=config();mutate(c);assert.throws(()=>validateConfig(JSON.stringify(c),NOW));}
 for(const raw of ['',null,'invalid','[]'])assert.throws(()=>validateConfig(raw,NOW));
});
test('live execution requires one explicit dispatch, isolated branch and the exact reviewed commit',async()=>{
 const changes={GITHUB_EVENT_NAME:'push',GITHUB_REPOSITORY:'other/repository',GITHUB_REF:'refs/heads/main',
  GITHUB_JOB:'manual-expired-token',GITHUB_RUN_ATTEMPT:'2',GITHUB_RUN_ID:'untrusted',GITHUB_SHA:'c'.repeat(40),
  SOLAPATH_A14_REVIEWED_SHA:'c'.repeat(40),SOLAPATH_RUN_A14:'false',SOLAPATH_RUN_EXPIRY:'true',RUNNER_TEMP:'relative'};
 validateContext(env(),SHA);
 for(const [key,value] of Object.entries(changes)){
  const environment={...env(),[key]:value};assert.throws(()=>validateContext(environment,SHA));
  const result=await run({env:environment});assert.equal(result.calls.length,0);assert.equal(result.report.status,'blocked');
  assert.equal(result.environment.SOLAPATH_STAGING_A14_CONFIG_JSON,undefined);
 }
 assert.throws(()=>validateContext(env(),'d'.repeat(40)));
});
test('decoded claims reject unsigned, wrong-project, wrong-identity and expired tokens without pretending to verify signatures',()=>{
 assert.equal(claimsOf(token('applicant','aal1'),uid(1),'aal1',NOW).sub,uid(1));
 for(const extra of [{iss:'https://tmdozaxdvammarxsxjai.supabase.co/auth/v1'},{sub:uid(2)},{session_id:'bad'},
  {role:'service_role'},{aal:'aal2'},{exp:Math.floor(NOW/1000)+60},{exp:Math.floor(NOW/1000)+5401}]){
  assert.throws(()=>claimsOf(token('applicant','aal1',NOW,extra),uid(1),'aal1',NOW));
 }
 assert.throws(()=>claimsOf(token('applicant','aal1',NOW,{}, {alg:'none'}),uid(1),'aal1',NOW));
 for(const value of ['bad','a.bad.c','a'.repeat(8192)])assert.throws(()=>claimsOf(value,uid(1),'aal1',NOW));
});
test('TOTP matches the RFC test vector and rejects malformed secrets',()=>{
 assert.equal(totp(SECRET,59000),'287082');
 assert.equal(totp(SECRET,1111111109000),'081804');
 assert.notEqual(totp(SECRET,29999),totp(SECRET,30000));
 for(const secret of ['',null,'!'.repeat(32),'a'.repeat(200)])assert.throws(()=>totp(secret,NOW));
});
test('routes cannot refresh, administer accounts, send email, select production or perform checkout',()=>{
 for(const [path,method,body] of [
  ['/auth/v1/token?grant_type=refresh_token','POST',{}],['/auth/v1/admin/users','POST',{}],
  ['/auth/v1/invite','POST',{}],['/auth/v1/signup','POST',{}],['/auth/v1/recover','POST',{}],
  ['/auth/v1/user','PUT',{password:'OFFLINE'}],['/functions/v1/'+FUNCTION,'POST',{action:'claim'}],
  ['/rest/v1/rpc/billing_check_active_session','POST',{}],['/rest/v1/rpc/billing_bind_purchase','POST',{}],
  ['/auth/v1/factors','POST',{factor_type:'phone',phone:'OFFLINE'}],
  ['https://tmdozaxdvammarxsxjai.supabase.co/auth/v1/user','GET',undefined],
  ['/auth/v1/user?x=1','GET',undefined],['/auth/v1/user#x','GET',undefined],
  ['/auth/v1/logout?scope=global','POST',undefined],
 ])assert.throws(()=>validateRequest(path,method,body));
});
test('review requests are restricted to owned membership and positive approval can only target self',()=>{
 const scope={ownMembership:uid(21),otherMembership:uid(22),factorId:uid(31)};
 assert.equal(validateRequest('/rest/v1/rpc/review_family_adult_eligibility','POST',
  {p_membership:uid(21),p_decision:'approved',p_independent_check:true},scope),ORIGIN+'/rest/v1/rpc/review_family_adult_eligibility');
 for(const independent of [false,null])assert.ok(validateRequest('/rest/v1/rpc/review_family_adult_eligibility','POST',
  {p_membership:uid(22),p_decision:'approved',p_independent_check:independent},scope));
 for(const body of [
  {p_membership:uid(22),p_decision:'approved',p_independent_check:true},
  {p_membership:uid(999),p_decision:'approved',p_independent_check:false},
  {p_membership:uid(21),p_decision:'revoked',p_independent_check:true},
  {p_membership:uid(21),p_decision:'approved',p_independent_check:'true'},
 ])assert.throws(()=>validateRequest('/rest/v1/rpc/review_family_adult_eligibility','POST',body,scope));
 assert.throws(()=>validateRequest('/rest/v1/rpc/request_family_adult_review','POST',{p_membership:uid(22)},scope));
 assert.throws(()=>validateRequest('/auth/v1/factors/'+uid(32)+'/challenge','POST',{},scope));
});
test('response reader bounds private payloads, rejects redirects and strips transport errors',async()=>{
 for(const [response,expected] of [
  [new Response('bad'), 'response_invalid'],
  [new Response('"'+ 'x'.repeat(65536)+'"'),'response_too_large'],
  [new Response(null,{status:302,headers:{location:'https://example.invalid'}}),'redirect_blocked'],
  [new Response(null,{status:200}),'response_unreadable'],
 ]){
  await assert.rejects(requestJson('/auth/v1/user','GET',undefined,{fetchImpl:async()=>response}),{fixedCode:expected});
 }
 await assert.rejects(requestJson('/auth/v1/user','GET',undefined,{fetchImpl:async()=>{throw new Error(passwordA);}}),{fixedCode:'network_failure',message:'fixed_a14_failure'});
});
test('complete offline simulation retains immutable AAL1, genuinely modeled MFA and sanitized pending qualification',async()=>{
 const {report,calls,environment}=await run();
 assert.equal(report.status,'client_checks_passed_pending_inventory');
 assert.equal(report.cases.length,30);assert.equal(report.cases.filter(c=>c.pass).length,30);
 assert.deepEqual(validateReceipt(report,'123456',SHA),{clientBoundaryChecksPassed:true,fullA14Qualified:false,independentInventoryRequired:true,cleanupVerified:false});
 assert.equal(environment.SOLAPATH_STAGING_A14_CONFIG_JSON,undefined);
 assert.equal(calls.filter(c=>c.path.includes('grant_type=password')).length,2);
 assert.equal(calls.filter(c=>c.path.includes('/verify')).length,2);
 assert.equal(calls.filter(c=>c.path==='/auth/v1/logout?scope=local').length,2);
 assert.ok(calls.some(c=>c.alias==='reviewer'&&c.aal==='aal1'&&c.path.endsWith('list_pending_family_adult_reviews')));
 assert.ok(!calls.some(c=>/refresh|\/auth\/v1\/admin(?:\/|$)|checkout|billing_bind|invite|signup/.test(c.path)));
 const text=JSON.stringify(report);
 for(const sensitive of [passwordA,passwordR,SECRET,'OFFLINE_REFRESH_SENTINEL','OFFLINE_PROVIDER_PRIVATE_SENTINEL',FIXTURES.applicant,FIXTURES.reviewer,uid(1),uid(21),token('applicant','aal1')]){
  assert.ok(!text.includes(sensitive),'receipt exposes offline private sentinel');
 }
});
test('large MFA QR responses fit only the dedicated enrollment bound',async()=>{
 assert.equal((await run({qrLength:180000})).report.clientBoundaryChecksPassed,true);
 const result=await run({qrLength:530000});
 assert.equal(result.report.status,'blocked');assert.ok(result.report.cases.some(c=>c.reason==='response_too_large'));
 assert.equal(result.calls.filter(c=>c.path==='/auth/v1/logout?scope=local').length,2);
});
test('near-boundary TOTP waits only until the next step',async()=>{
 let now=NOW+29100;let pauseCount=0;
 const result=await run({clock:()=>now,pause:async ms=>{pauseCount++;assert.ok(ms<=4100);now+=ms;}});
 assert.equal(pauseCount,1);assert.equal(result.report.clientBoundaryChecksPassed,true);
});
for(const [name,mutate] of [
 ['non-owner unexpected success',c=>c.alias==='applicant'&&c.aal==='aal2'&&c.path.endsWith('list_pending_family_adult_reviews')?{status:200,data:[]}:null],
 ['wrong MFA error',c=>c.alias==='reviewer'&&c.aal==='aal1'&&c.path.endsWith('list_pending_family_adult_reviews')?{status:403,data:{code:'42501',message:'app_owner_required'}}:null],
 ['generic 403',c=>c.alias==='applicant'&&c.path.endsWith('review_family_adult_eligibility')?{status:403,data:{message:'Forbidden'}}:null],
 ['self-approval unexpectedly true',c=>c.alias==='reviewer'&&c.aal==='aal2'&&c.body?.p_independent_check===true?{data:true}:null],
 ['independent false unexpectedly true',c=>c.alias==='reviewer'&&c.body?.p_independent_check===false?{data:true}:null],
 ['independent null malformed',c=>c.alias==='reviewer'&&c.body?.p_independent_check===null?{data:{ok:false}}:null],
 ['list returns self',c=>c.alias==='reviewer'&&c.aal==='aal2'&&c.path.endsWith('list_pending_family_adult_reviews')?{data:[{membership_id:uid(22),account_id:uid(2),requested_at:new Date(NOW).toISOString()}]}:null],
 ['pending state changed',c=>c.alias==='applicant'&&c.aal==='aal2'&&c.path.endsWith('get_my_family_adult_review')?{data:{membership_id:uid(21),state:'approved'}}:null],
 ['network failure on negative check',c=>{if(c.alias==='applicant'&&c.aal==='aal2'&&c.path.endsWith('list_pending_family_adult_reviews'))throw new Error(passwordA);}],
 ['signout failure',c=>c.alias==='applicant'&&c.path.includes('/logout')?{status:500,data:{message:SECRET}}:null],
 ]){
 test('fails closed and continues safe independent checks: '+name,async()=>{
  const {report,calls}=await run({mutate});assert.equal(report.status,'blocked');assert.equal(report.clientBoundaryChecksPassed,false);
  assert.equal(report.fullA14Qualified,false);assert.equal(report.cases.length,30);
  assert.ok(report.cases.some(c=>c.name==='reviewer_independent_null'));
  assert.equal(calls.filter(c=>c.path.includes('/logout')).length,2);
  assert.throws(()=>validateReceipt(report,'123456',SHA));
 });
}
for(const [name,mutate] of [
 ['login malformed JSON',c=>c.path.includes('grant_type=password')?new Response('bad'):null],
 ['unsigned token',c=>c.path.includes('grant_type=password')?{data:{access_token:token(c.alias,'aal1',NOW,{}, {alg:'none'}),user:{id:uid(1)}}}:null],
 ['wrong server identity',c=>c.path==='/auth/v1/user'&&c.aal==='aal1'?{data:{id:uid(999),email:FIXTURES[c.alias],email_confirmed_at:new Date(NOW).toISOString(),factors:[]}}:null],
 ['existing MFA factor',c=>c.path==='/auth/v1/user'&&c.aal==='aal1'?{data:{...c.data,factors:[{id:uid(99),status:'verified'}]}}:null],
 ['wrong registry role',c=>c.alias==='reviewer'&&c.path.endsWith('get_app_admin_role')?{data:null}:null],
 ['checkout unexpectedly enabled',c=>c.path.startsWith('/functions/')?{data:{status:'active',checkoutEnabled:true}}:null],
 ['MFA returned AAL1',c=>c.path.endsWith('/verify')?{data:{access_token:token(c.alias,'aal1')}}:null],
 ['MFA crossed session',c=>c.path.endsWith('/verify')?{data:{access_token:token(c.alias,'aal2',NOW,{session_id:uid(999)})}}:null],
 ['MFA missing TOTP method',c=>c.path.endsWith('/verify')?{data:{access_token:token(c.alias,'aal2',NOW,{amr:[]})}}:null],
 ['MFA factor not verified',c=>c.path==='/auth/v1/user'&&c.aal==='aal2'?{data:{...c.data,factors:[]}}:null],
 ]){
 test('stops dependent work after prerequisite failure: '+name,async()=>{
  const {report}=await run({mutate});assert.equal(report.status,'blocked');assert.equal(report.clientBoundaryChecksPassed,false);
  assert.ok(!report.cases.some(c=>c.name==='reviewer_independent_false'));assert.throws(()=>validateReceipt(report,'123456',SHA));
 });
}
test('strict receipt rejects missing, duplicate, forged status, private fields and premature qualification flags',async()=>{
 const good=(await run()).report;
 for(const mutate of [
  r=>{r.cases.pop();},r=>{r.cases[1]=r.cases[0];},r=>{r.fullA14Qualified=true;},
  r=>{r.cleanupVerified=true;},r=>{r.sourceCommit='d'.repeat(40);},r=>{r.runAttempt=2;},
  r=>{r.cases[0].httpStatus=403;},r=>{r.cases[0].providerCode='mfa_required';},
  r=>{r.cases[0].rawBody=passwordA;},r=>{r.password=passwordA;},r=>{r.cases[0].pass='true';},
 ]){
  const report=structuredClone(good);mutate(report);assert.throws(()=>validateReceipt(report,'123456',SHA));
 }
});
test('receipt output rejects repository subdirectories including names beginning with two dots',()=>{
 for(const path of ['/repo','/repo/output','/repo/..receipt'])assert.throws(()=>receiptRootOutsideRepo('/repo',path));
 for(const path of ['/tmp','/outside/receipt','/'])assert.doesNotThrow(()=>receiptRootOutsideRepo('/repo',path));
});
test('CLI emits only fixed diagnostics when encrypted configuration is malformed',()=>{
 const directory=mkdtempSync(join(tmpdir(),'solapath-a14-offline-'));
 try{
  const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  const result=spawnSync(process.execPath,['scripts/run-staging-a14-ci.mjs'],{encoding:'utf8',
   env:{...process.env,...env(),GITHUB_SHA:sha,SOLAPATH_A14_REVIEWED_SHA:sha,RUNNER_TEMP:directory,
    SOLAPATH_STAGING_A14_CONFIG_JSON:passwordA}});
  assert.equal(result.status,1);
  assert.ok(!(result.stdout+result.stderr).includes(passwordA));
  const receipt=readFileSync(join(directory,'solapath-staging-a14-evidence','receipt.json'),'utf8');
  assert.ok(!receipt.includes(passwordA));assert.equal(JSON.parse(receipt).code,'configuration_invalid');
 }finally{rmSync(directory,{recursive:true,force:true});}
});
test('workflow keeps A-14 opt-in, exact-commit isolated dispatch separate from expiry',()=>{
 const workflow=readFileSync('.github/workflows/staging-expired-token.yml','utf8');
 const a14=workflow.split('  manual-a14:')[1];
 assert.match(a14,/inputs\.a14_reviewed_sha == github\.sha/);
 assert.match(a14,/github\.run_attempt == 1/);
 assert.match(a14,/refs\/heads\/codex\/staging-v2-security/);
 assert.match(a14,/inputs\.run_staging_a14 == true && inputs\.run_staging_expiry != true/);
 assert.match(a14,/secrets\.SOLAPATH_STAGING_A14_CONFIG/);
 assert.doesNotMatch(a14,/service_role|sb_secret_|curl|npm (?:ci|install)|ACTIONS_STEP_DEBUG/);
 assert.match(workflow,/inputs\.run_staging_expiry == true && inputs\.run_staging_a14 != true/);
});
