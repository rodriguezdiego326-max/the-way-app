import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {runCi,validateCiReceipt,validateDispatch,PASSWORD_ENV,FIXTURE_ENV,PREFLIGHT_ENV} from './run-staging-personal-ci.mjs';
import {buildPersonalHostedPacket} from './prepare-staging-personal-hosted.mjs';
import {existingFixture,INPUT,record as originalRecord} from '../tests/subscriptions/staging-export/personal/hosted-offline-fixture.mjs';
import {sqlProvider} from '../tests/subscriptions/staging-export/personal/offline-provider.mjs';
import {allowRoute,transport,projection,primary} from '../tests/subscriptions/staging-export/personal/transport.mjs';
import {REPOSITORY,BRANCH,WORKFLOW} from '../tests/subscriptions/staging-export/personal/execution-context.mjs';
import {PROJECT,ORIGIN,LABELS} from '../tests/subscriptions/staging-export/hosted/model.mjs';
import {readFileSync} from 'node:fs';
let db,baseline,packet,record,successReceipt;
const source='b'.repeat(40),digest='c'.repeat(64),canary='DO_NOT_PRINT_PASSWORD_OR_PRIVATE_RESPONSE';
before(async()=>{({db,baseline}=await existingFixture());packet=buildPersonalHostedPacket(INPUT,baseline,source,{record:originalRecord});await db.exec(packet.sql);record={schemaVersion:3,projectRef:PROJECT,status:'SCHEMA_AND_FIXTURE_VERIFIED_CLIENT_NOT_RUN',fullA17Pass:false,packetReview:packet.manifest};});
after(async()=>await db?.close());
function configuration(){
 const preflight={checkedAt:new Date().toISOString(),apiSchemas:['public','graphql_public'],maxRows:1000,fixtureValuesVerified:true,controlsDisabled:true,securityNotificationsOff:true,authHooksAbsent:true,users:3,confirmedPreviouslySignedInUsers:3,emailIdentities:3,sessions:0,refreshTokenRows:0,mfaFactors:0,appAdmins:0,adultEligibility:0,fixtureRecordSha256:digest};
 const env={GITHUB_ACTIONS:'true',CI:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:REPOSITORY,GITHUB_REF:BRANCH,GITHUB_REF_TYPE:'branch',GITHUB_JOB:'manual-a17-personal',GITHUB_SHA:source,GITHUB_WORKFLOW_SHA:source,GITHUB_WORKFLOW_REF:REPOSITORY+'/'+WORKFLOW+'@'+BRANCH,GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'123',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Linux',RUNNER_ARCH:'X64',SOLAPATH_RUN_A17_PERSONAL:'true',SOLAPATH_RUN_A17:'false',SOLAPATH_RUN_A14:'false',SOLAPATH_RUN_EXPIRY:'false',SOLAPATH_A17_REVIEWED_SHA:source,SOLAPATH_A17_ALLOW_LIVE:'I_APPROVE_STAGING_EXPORT_CLIENT_CHECKS',[FIXTURE_ENV]:JSON.stringify(INPUT),[PREFLIGHT_ENV]:JSON.stringify(preflight),...Object.fromEntries(LABELS.map(a=>[PASSWORD_ENV[a],canary+'_'+a]))};
 const event={repository:{full_name:REPOSITORY},ref:BRANCH,inputs:{run_staging_a17_personal:'true',run_staging_a17:'false',run_staging_a14:'false',run_staging_expiry:'false',a17_reviewed_sha:source,a17_preflight_json:env[PREFLIGHT_ENV]}};
 return{env,event};
}
async function run({mutate,change,recordChange}={}){
 const{env,event}=configuration();change?.(env,event);const provider=sqlProvider(db,{mutate});const r=structuredClone(record);recordChange?.(r);
 const result=await runCi({env,fetchImpl:provider.fetchImpl,currentCommit:()=>source,workingTreeClean:()=>true,readEvent:()=>event,readInstallation:()=>r,readBaseline:()=>baseline,readDigest:()=>digest,originalRecord});
 validateCiReceipt(result,{expectedInstallationDigest:digest});assert.doesNotMatch(JSON.stringify(result),new RegExp(canary+'|OFFLINE_REFRESH|OFFLINE_SIGNATURE|'+Object.values(INPUT.actorIds).join('|')));
 for(const key of [FIXTURE_ENV,...Object.values(PASSWORD_ENV)])assert.equal(env[key],undefined);
 await db.exec(packet.verifySql);return {result,calls:provider.calls};
}
test('actual v3 collector and independent 48-category values pass all guarded client checks in local PostgreSQL simulation',async()=>{
 const{result,calls}=await run();const summary=validateCiReceipt(result,{expectedInstallationDigest:digest});successReceipt=structuredClone(result);assert.equal(summary.status,'client_checks_passed');assert.ok(summary.checks>280);assert.equal(summary.passed,summary.checks);
 assert.equal(result.qualification.counts.passwordSignins,3);assert.equal(result.qualification.counts.localSignouts,3);assert.equal(result.fullA17Pass,false);
 assert.ok(calls.some(c=>c.path.endsWith('/push_preferences')));assert.ok(calls.some(c=>c.query?.get('offset')==='1000'));assert.ok(calls.every(c=>c.method==='GET'||['/auth/v1/token','/auth/v1/logout'].includes(c.path)));
});
for(const [name,change]of[
 ['automatic event',e=>{e.GITHUB_EVENT_NAME='push';}],['rerun',e=>{e.GITHUB_RUN_ATTEMPT='2';}],['other branch',e=>{e.GITHUB_REF='refs/heads/main';}],['wrong source',e=>{e.GITHUB_SHA='a'.repeat(40);}],['debug enabled',e=>{e.RUNNER_DEBUG='1';}],['parallel old run',e=>{e.SOLAPATH_RUN_A17='true';}],['wrong job',e=>{e.GITHUB_JOB='manual-a17';}],['stale preflight',e=>{const p=JSON.parse(e[PREFLIGHT_ENV]);p.checkedAt=new Date(Date.now()-16*60000).toISOString();e[PREFLIGHT_ENV]=JSON.stringify(p);}],['missing password',e=>{delete e[PASSWORD_ENV.B];}],['invalid fixture',e=>{e[FIXTURE_ENV]='{"projectRef":"production"}';}],['unapproved event',(_,event)=>{event.inputs.run_staging_a17_personal='false';}]
])test(name+' prevents every HTTP request',async()=>{const{result,calls}=await run({change});assert.equal(calls.length,0);assert.equal(result.status,'blocked');});
test('altered installation hash prevents all network calls',async()=>{const{result,calls}=await run({recordChange:r=>{r.packetReview.expectedSha256='a'.repeat(64);}});assert.equal(result.status,'blocked');assert.equal(calls.length,0);});
for(const failure of ['network','malformed','private-field','wrong-value','denial-leak'])test(failure+' blocks overall qualification while independent checks and local signout finish',async()=>{
 let affected=false;const{result,calls}=await run({mutate:async(c,response)=>{
  const selected=failure==='denial-leak'?c.label==='A'&&c.path.endsWith('/bible_notes')&&c.query.get('id')?.startsWith('eq.'):c.label==='A'&&c.path.endsWith('/bible_notes')&&c.query.get('user_id')==='eq.'+INPUT.actorIds.A;
  if(!selected||affected)return;affected=true;
  if(failure==='network')throw Error(canary);
  if(failure==='malformed')return new Response('{'+canary,{status:200,headers:{'content-type':'application/json'}});
  if(failure==='denial-leak')return new Response(JSON.stringify([{id:'not-owned',content:canary}]),{status:200,headers:{'content-type':'application/json','content-range':'0-0/1'}});
  const body=await response.json();body[0][failure==='private-field'?'access_token':'content']=canary;
  return new Response(JSON.stringify(body),{status:response.status,headers:response.headers});
 }});
 assert.equal(affected,true);assert.equal(result.status,'blocked');assert.ok(result.qualification.cases.some(c=>c.name==='C_export_exact'&&c.pass));assert.equal(calls.filter(c=>c.path==='/auth/v1/logout').length,3);
});
for(const path of ['/auth/v1/token?grant_type=refresh_token','/auth/v1/admin/users','/functions/v1/subscriptions-api','/rest/v1/rpc/checkout','//production.example/rest/v1/bible_notes','/rest/v1/bible_notes?select=*&id=eq.10000000-0000-4000-8000-000000000001&order=id.asc&offset=0&limit=250'])test('restricted transport blocks '+path,()=>assert.throws(()=>allowRoute(path,'GET')));
test('manual workflow exposes secrets only to the guarded v3 step and keeps automatic branch excluded',()=>{
 const y=readFileSync('.github/workflows/staging-expired-token.yml','utf8');const job=y.split('  manual-a17-personal:')[1].split('  manual-a17:')[0];
 assert.match(job,/inputs.run_staging_a17_personal == true/);assert.match(job,/github.run_attempt == 1/);assert.match(job,/inputs.a17_reviewed_sha == github.sha/);assert.match(job,/persist-credentials: false/);assert.match(job,/cancel-in-progress: false/);assert.match(job,/npm ci --ignore-scripts/);assert.doesNotMatch(job,/run-staging-export-ci|service_role|workflow_run|repository_dispatch/);
 assert.match(y,/push:\n {4}branches: \[codex\/ios-subscription-release-integration\]/);
});
test('correct singleton projections are allowed but wildcard or privilege writes are blocked',()=>{
 for(const table of ['push_preferences','activity_preferences']){const q=new URLSearchParams({select:projection(table),profile_id:'eq.'+INPUT.actorIds.A,order:primary(table)+'.asc',offset:'0',limit:'250'});const path='/rest/v1/'+table+'?'+q;assert.equal(allowRoute(path,'GET'),ORIGIN+path);assert.throws(()=>allowRoute(path,'POST',{}));}
 assert.throws(()=>validateDispatch(configuration().event,configuration().env,'a'.repeat(40)));
});
test('blocked request never reaches the injected transport',async()=>{let calls=0;const c=transport({fetchImpl:async()=>{calls++;throw Error(canary);}});await assert.rejects(c.request('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:canary}));assert.equal(calls,0);assert.equal(c.counts.refreshRequests,0);assert.equal(c.counts.privilegedRequests,0);});

for(const [name,mutate]of[['unverified full pass',r=>{r.fullA17Pass=true;}],['raw error',r=>{r.code=canary;}],['extra receipt field',r=>{r.access_token=canary;}],['missing security check',r=>{r.qualification.cases.pop();}],['wrong inventory digest',r=>{r.fixtureRecordSha256='f'.repeat(64);}],['privileged request',r=>{r.qualification.counts.privilegedRequests=1;}],['refresh request',r=>{r.qualification.counts.refreshRequests=1;}],['false qualification',r=>{r.qualification.cases[0].pass=false;}]] )test('receipt rejects '+name,()=>{const r=structuredClone(successReceipt);mutate(r);assert.throws(()=>validateCiReceipt(r,{expectedInstallationDigest:digest}));});
