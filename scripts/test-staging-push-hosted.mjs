import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {existingFixture,INPUT,record as originalRecord} from '../tests/subscriptions/staging-export/personal/hosted-offline-fixture.mjs';
import {sqlProvider} from '../tests/subscriptions/staging-export/personal/offline-provider.mjs';
import {sessionId} from '../tests/subscriptions/staging-export/hosted/offline-fixture.mjs';
import {buildPersonalHostedPacket} from './prepare-staging-personal-hosted.mjs';
import {buildPushHostedPacket} from './prepare-staging-push-hosted.mjs';
import {fingerprintsQuery} from '../tests/subscriptions/staging-export/push/hosted-model.mjs';
import {runCi,validateReceipt,sourceIdentity,REPOSITORY,BRANCH,WORKFLOW,PASSWORD_ENV,FIXTURE_ENV,PREFLIGHT_ENV} from './run-staging-push-ci.mjs';
import {allowPushRoute,RPC} from '../tests/subscriptions/staging-export/push/transport.mjs';
import {PROJECT,LABELS,hash} from '../tests/subscriptions/staging-export/hosted/model.mjs';
let db,baseline,personalBaseline,packet,record,success;
const source='b'.repeat(40),canary='DO_NOT_PRINT_PUSH_CREDENTIAL_OR_PRIVATE_DATA';
before(async()=>{
 ({db,baseline:personalBaseline}=await existingFixture());await db.exec(buildPersonalHostedPacket(INPUT,personalBaseline,source,{record:originalRecord}).sql);
 baseline={capturedAtUtc:new Date().toISOString(),fingerprints:(await db.query(fingerprintsQuery())).rows};
 packet=buildPushHostedPacket(INPUT,baseline,source,{record:originalRecord,personalBaseline});await db.exec(packet.sql);await db.exec(packet.verifySql);
 record={schemaVersion:4,projectRef:PROJECT,status:'SCHEMA_AND_FIXTURE_VERIFIED_CLIENT_NOT_RUN',sourceIdentity:sourceIdentity(),packetReview:packet.manifest,fullA17Pass:false};
});
after(async()=>await db?.close());
function configuration(){
 const preflight={checkedAt:new Date().toISOString(),installationSha256:hash(JSON.stringify(record)),apiSchemas:['public','graphql_public'],maxRows:1000,fixtureValuesVerified:true,controlsDisabled:true,securityNotificationsOff:true,authHooksAbsent:true,users:3,sessions:0,refreshTokenRows:0,mfaFactors:0,appAdmins:0};
 const env={GITHUB_ACTIONS:'true',CI:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:REPOSITORY,GITHUB_REF:BRANCH,GITHUB_REF_TYPE:'branch',GITHUB_JOB:'manual-a17-push',GITHUB_SHA:source,GITHUB_WORKFLOW_SHA:source,GITHUB_WORKFLOW_REF:REPOSITORY+'/'+WORKFLOW+'@'+BRANCH,GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'123',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Linux',RUNNER_ARCH:'X64',SOLAPATH_RUN_A17_PERSONAL:'true',SOLAPATH_RUN_A17:'false',SOLAPATH_RUN_A14:'false',SOLAPATH_RUN_EXPIRY:'false',SOLAPATH_A17_REVIEWED_SHA:source,SOLAPATH_A17_ALLOW_LIVE:'I_APPROVE_STAGING_EXPORT_CLIENT_CHECKS',[FIXTURE_ENV]:JSON.stringify(INPUT),[PREFLIGHT_ENV]:JSON.stringify(preflight),...Object.fromEntries(LABELS.map(a=>[PASSWORD_ENV[a],canary+'_'+a]))};
 return {env,event:{repository:{full_name:REPOSITORY},ref:BRANCH,inputs:{run_staging_a17_personal:'true',run_staging_a17:'false',run_staging_a14:'false',run_staging_expiry:'false',a17_reviewed_sha:source,a17_preflight_json:env[PREFLIGHT_ENV]}}};
}
function provider({mutate}={}){
 const original=sqlProvider(db),calls=[];
 async function fetchImpl(url,options){
  const u=new URL(url),isPush=['/rest/v1/push_devices','/rest/v1/push_deliveries',RPC].includes(u.pathname);
  const token=options.headers.authorization?.slice(7);const claims=token?JSON.parse(Buffer.from(token.split('.')[1],'base64url')):null;
  const label=LABELS.find(a=>INPUT.actorIds[a]===claims?.sub),body=options.body?JSON.parse(options.body):undefined;
  const call={path:u.pathname,query:u.searchParams,label,body,method:options.method};calls.push(call);
  let response;
  if(!isPush)response=await original.fetchImpl(url,options);
  else{
   let result,status=200;
   try{
    result=await db.transaction(async tx=>{
     await tx.exec('SET LOCAL ROLE '+(claims?'authenticated':'anon'));
     if(claims)await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[claims.sub,JSON.stringify({session_id:sessionId(label)})]);
     if(u.pathname===RPC){
      if(Object.keys(body).length)await tx.query('select public.export_my_push_records_v1($1::uuid)',[body.p_profile_id]);
      return (await tx.query('select public.export_my_push_records_v1() result')).rows[0].result;
     }
     assert.ok(['push_devices','push_deliveries'].includes(u.pathname.slice('/rest/v1/'.length)));
     return (await tx.query('select * from public.'+u.pathname.slice('/rest/v1/'.length)+' limit 0')).rows;
    });
   }catch(e){status=e.code==='42883'?404:claims?403:401;result={code:e.code==='42883'?'PGRST202':e.code,message:canary};}
   response=new Response(JSON.stringify(result),{status,headers:{'content-type':'application/json'}});
  }
  return mutate?await mutate(call,response)??response:response;
 }
 return {fetchImpl,calls};
}
async function run({change,mutate,recordChange}={}){
 const{env,event}=configuration();change?.(env,event);const p=provider({mutate}),r=structuredClone(record);recordChange?.(r);
 const result=await runCi({env,fetchImpl:p.fetchImpl,currentCommit:()=>source,workingTreeClean:()=>true,readEvent:()=>event,readInstallation:()=>r,readBaseline:()=>baseline,fixtureOptions:{record:originalRecord,personalBaseline}});
 validateReceipt(result);assert.doesNotMatch(JSON.stringify(result),new RegExp(canary+'|OFFLINE_REFRESH|OFFLINE_SIGNATURE|'+Object.values(INPUT.actorIds).join('|')));
 for(const name of [FIXTURE_ENV,...Object.values(PASSWORD_ENV)])assert.equal(env[name],undefined);
 await db.exec(packet.verifySql);return {result,calls:p.calls};
}
test('exact SQL and actual v4 collector pass all 26 checks including 1005 push rows and post-signout denial',async()=>{
 const {result,calls}=await run();success=structuredClone(result);assert.deepEqual(validateReceipt(result),{status:'client_checks_passed',checks:26,passed:26,fullA17Pass:false},JSON.stringify(result.cases.filter(c=>!c.pass)));
 assert.equal(result.counts.passwordSignins,3);assert.equal(result.counts.localSignouts,3);assert.equal(result.counts.pushRequests,19);
 assert.equal(calls.filter(c=>c.path===RPC&&!c.label).length,1);assert.equal(calls.filter(c=>c.path==='/auth/v1/logout').length,3);
});
test('packet binds 70 preexisting relations and seeds only two disabled synthetic tables',()=>{
 assert.equal(packet.manifest.preservedRows,1160);assert.equal(packet.manifest.newRegistrations,1007);assert.equal(packet.manifest.newDeliveries,1009);
 assert.equal((packet.sql.match(/INSERT INTO public\./g)||[]).length,2);assert.doesNotMatch(packet.sql,/(?:INSERT INTO|UPDATE|DELETE FROM) auth\.|CREATE TRIGGER|register_push_device\(/i);
 assert.equal(buildPushHostedPacket(INPUT,baseline,source,{record:originalRecord,personalBaseline}).sql,packet.sql);
});
for(const [name,change] of [
 ['automatic event',e=>{e.GITHUB_EVENT_NAME='push';}],['rerun',e=>{e.GITHUB_RUN_ATTEMPT='2';}],['wrong branch',e=>{e.GITHUB_REF='refs/heads/main';}],
 ['wrong commit',e=>{e.GITHUB_SHA='a'.repeat(40);}],['debug',e=>{e.ACTIONS_STEP_DEBUG='true';}],['wrong job',e=>{e.GITHUB_JOB='manual-a17';}],
 ['parallel workflow',e=>{e.SOLAPATH_RUN_A14='true';}],['unapproved dispatch',(_,e)=>{e.inputs.run_staging_a17_personal=false;}],['missing password',e=>{delete e[PASSWORD_ENV.B];}],
 ['wrong fixture',e=>{e[FIXTURE_ENV]='{"projectRef":"production"}';}],
 ['stale preflight',(e,event)=>{const p=JSON.parse(e[PREFLIGHT_ENV]);p.checkedAt=new Date(Date.now()-16*60000).toISOString();e[PREFLIGHT_ENV]=event.inputs.a17_preflight_json=JSON.stringify(p);}],
 ['active session',(e,event)=>{const p=JSON.parse(e[PREFLIGHT_ENV]);p.sessions=1;e[PREFLIGHT_ENV]=event.inputs.a17_preflight_json=JSON.stringify(p);}],
 ['unverified notification settings',(e,event)=>{const p=JSON.parse(e[PREFLIGHT_ENV]);p.securityNotificationsOff=false;e[PREFLIGHT_ENV]=event.inputs.a17_preflight_json=JSON.stringify(p);}],
])test(name+' blocks every network call',async()=>{const r=await run({change});assert.equal(r.result.status,'blocked');assert.equal(r.calls.length,0);});
test('altered installation or collector source blocks all requests',async()=>{const r=await run({recordChange:r=>{r.sourceIdentity['src/lib/dataExportPush.ts']='a'.repeat(64);}});assert.equal(r.calls.length,0);assert.equal(r.result.status,'blocked');});
for(const failure of ['network','private-field','wrong-value','missing-row','raw-table-leak','auth-read-failure'])test(failure+' prevents success and still closes all issued sessions',async()=>{
 let changed=false;const r=await run({mutate:async(c,response)=>{
  if(changed||c.label!=='A')return;
  const path=failure==='raw-table-leak'?'/rest/v1/push_devices':failure==='auth-read-failure'?'/auth/v1/user':RPC;
  if(c.path!==path||Object.keys(c.body??{}).length)return;changed=true;
  if(failure==='network')throw Error(canary);
  if(failure==='raw-table-leak')return new Response('[]',{status:200,headers:{'content-type':'application/json'}});
  if(failure==='auth-read-failure')return new Response(JSON.stringify({message:canary}),{status:401,headers:{'content-type':'application/json'}});
  const data=await response.json();if(failure==='private-field')data.push_devices[0].token=canary;
  else if(failure==='wrong-value')data.push_devices[0].app_build=999;else data.push_devices.pop();
  return new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});
 }});assert.equal(changed,true);assert.equal(r.result.status,'blocked');assert.equal(r.calls.filter(c=>c.path==='/auth/v1/logout').length,3);
});
for(const route of ['/auth/v1/admin/users','/auth/v1/token?grant_type=refresh_token','/rest/v1/rpc/register_push_device','//production.example/rpc/export_my_push_records_v1','/rest/v1/push_devices?select=*&limit=1'])test('rejects unreviewed route '+route,()=>assert.throws(()=>allowPushRoute(route,'POST',{})));
for(const [name,mutate] of [['false full pass',r=>{r.fullA17Pass=true;}],['credential field',r=>{r.password=canary;}],['unredacted reason',r=>{r.cases[0].reason=canary;}],['missing case',r=>{r.cases.pop();}],['missing logout',r=>{r.counts.localSignouts=2;}],['wrong source',r=>{r.sourceCommit=canary;}],['invalid date',r=>{r.startedAtUtc=canary;}]])test('receipt rejects '+name,()=>{const r=structuredClone(success);mutate(r);assert.throws(()=>validateReceipt(r));});
for(const [name,mutation] of [['old record',"UPDATE public.memories SET content='changed'"],['new row',"UPDATE public.push_deliveries SET attempt_count=4"],['direct grant','GRANT SELECT ON public.push_devices TO authenticated']])test('independent verification rejects '+name,async()=>{
 const stop=new Error('rollback');await assert.rejects(db.transaction(async tx=>{await tx.exec(mutation);await tx.exec('SAVEPOINT verify');await assert.rejects(tx.exec(packet.verifyBody),/a17_/);await tx.exec('ROLLBACK TO SAVEPOINT verify');throw stop;}),e=>e===stop);await db.exec(packet.verifySql);
});
test('workflow exposes test passwords only after offline checks in exact-source manual v4 job',()=>{
 const y=readFileSync('.github/workflows/staging-expired-token.yml','utf8'),job=y.split('  manual-a17-push:')[1].split('  manual-a17-personal:')[0];
 for(const pattern of [/refs\/heads\/codex\/a17-push-export-v4/,/inputs.a17_reviewed_sha == github.sha/,/github.run_attempt == 1/,/cancel-in-progress: false/,/npm ci --ignore-scripts/,/test-staging-push-hosted.mjs/,/run-staging-push-ci.mjs/,/persist-credentials: false/])assert.match(job,pattern);
 assert.doesNotMatch(job,/service_role|refresh_token|workflow_run/);assert.ok(job.indexOf('test-staging-push-hosted.mjs')<job.indexOf('secrets.SOLAPATH_STAGING_A17_PASSWORD_A'));
});
