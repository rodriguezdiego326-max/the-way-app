import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {existingV5,INPUT} from '../tests/subscriptions/staging-export/community/hosted-offline-fixture.mjs';
import {sqlProvider} from '../tests/subscriptions/staging-export/personal/offline-provider.mjs';
import {sessionId} from '../tests/subscriptions/staging-export/hosted/offline-fixture.mjs';
import {buildCommunityHostedPacket} from './prepare-staging-community-hosted.mjs';
import {buildFormerHouseholdHostedPacket} from './prepare-staging-former-household-hosted.mjs';
import {buildCommunityFixture,fingerprintsQuery} from '../tests/subscriptions/staging-export/community/hosted-model.mjs';
import {buildFormerHouseholdFixture,CATEGORY} from '../tests/subscriptions/staging-export/former-household/hosted-model.mjs';
import {runCi,validateReceipt,sourceIdentity,REPOSITORY,BRANCH,WORKFLOW,PASSWORD_ENV,FIXTURE_ENV,PREFLIGHT_ENV} from './run-staging-former-household-ci.mjs';
import {allowFormerHouseholdRoute,RPC,PRIVATE_PROBE,ROLE_RPC,transport} from '../tests/subscriptions/staging-export/former-household/transport.mjs';
import {RPC as BILLING_RPC} from '../tests/subscriptions/staging-export/billing/transport.mjs';
import {RPC as PUSH_RPC} from '../tests/subscriptions/staging-export/push/transport.mjs';
import {PROJECT,LABELS,hash} from '../tests/subscriptions/staging-export/hosted/model.mjs';
let db,baseline,options,packet,record,success,priorFingerprints;
const COMMUNITY_RPC='/rest/v1/rpc/export_my_community_records_v1';
const source='b'.repeat(40),canary='DO_NOT_PRINT_FORMER_HOUSEHOLD_CREDENTIAL_OR_PRIVATE_DATA';
before(async()=>{
 ({db,baseline,options}=await existingV5());await db.exec(buildCommunityHostedPacket(INPUT,baseline,source,options).sql);
 priorFingerprints=(await db.query(fingerprintsQuery())).rows;packet=buildFormerHouseholdHostedPacket(INPUT,baseline,source,options);
 await db.exec(packet.sql);await db.exec(packet.verifySql);
 record={schemaVersion:7,projectRef:PROJECT,status:'SCHEMA_AND_FIXTURE_VERIFIED_CLIENT_NOT_RUN',sourceIdentity:sourceIdentity(),packetReview:packet.manifest,fullA17Pass:false};
});
after(async()=>await db?.close());
function configuration(){
 const p={checkedAt:new Date().toISOString(),installationSha256:hash(JSON.stringify(record)),apiSchemas:['public','graphql_public'],maxRows:1000,fixtureValuesVerified:true,controlsDisabled:true,securityNotificationsOff:true,authHooksAbsent:true,users:3,sessions:0,refreshTokenRows:0,mfaFactors:0,activeAppAdmins:0,inactiveAppRoles:2,activeAdultEligibility:0};
 const env={GITHUB_ACTIONS:'true',CI:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:REPOSITORY,GITHUB_REF:BRANCH,GITHUB_REF_TYPE:'branch',GITHUB_JOB:'former-household-export',GITHUB_SHA:source,GITHUB_WORKFLOW_SHA:source,GITHUB_WORKFLOW_REF:REPOSITORY+'/'+WORKFLOW+'@'+BRANCH,GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'123',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Linux',RUNNER_ARCH:'X64',SOLAPATH_RUN_FORMER_HOUSEHOLD_EXPORT:'true',SOLAPATH_A17_REVIEWED_SHA:source,SOLAPATH_A17_ALLOW_LIVE:'I_APPROVE_STAGING_FORMER_HOUSEHOLD_EXPORT_CHECKS',[FIXTURE_ENV]:JSON.stringify(INPUT),[PREFLIGHT_ENV]:JSON.stringify(p),...Object.fromEntries(LABELS.map(a=>[PASSWORD_ENV[a],canary+'_'+a]))};
 return {env,event:{repository:{full_name:REPOSITORY},ref:BRANCH,inputs:{run_billing_export:'true',reviewed_sha:source,preflight_json:env[PREFLIGHT_ENV]}}};
}
function provider({mutate}={}){
 const original=sqlProvider(db),calls=[];
 async function fetchImpl(url,o){
  const u=new URL(url),token=o.headers.authorization?.slice(7),claims=token?JSON.parse(Buffer.from(token.split('.')[1],'base64url')):null;
  const label=LABELS.find(a=>INPUT.actorIds[a]===claims?.sub),body=o.body?JSON.parse(o.body):undefined;
  const c={path:u.pathname,query:u.searchParams,label,body,method:o.method,headers:o.headers};calls.push(c);let response;
  if(u.pathname===PRIVATE_PROBE){
   assert.equal(o.headers['Content-Profile'],'private');assert.deepEqual(body,{});
   // PostgREST routing is simulated here; the live run must prove private-schema denial.
   response=new Response(JSON.stringify({code:'PGRST106',message:canary}),{status:406,headers:{'content-type':'application/json'}});
  }else if([RPC,COMMUNITY_RPC,PUSH_RPC,BILLING_RPC,ROLE_RPC].includes(u.pathname)){
   let data,status=200;
   try{data=await db.transaction(async tx=>{
    await tx.exec('SET LOCAL ROLE '+(claims?'authenticated':'anon'));
    if(claims)await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[claims.sub,JSON.stringify({session_id:sessionId(label)})]);
    const fn=u.pathname===RPC?'export_my_former_household_invitations_v1':u.pathname===COMMUNITY_RPC?'export_my_community_records_v1':u.pathname===BILLING_RPC?'export_my_billing_records_v1':u.pathname===ROLE_RPC?'get_app_admin_role':'export_my_push_records_v1';
    if(Object.keys(body).length)await tx.query('select public.'+fn+'($1::uuid)',[body.p_profile_id]);
    return (await tx.query('select public.'+fn+'() result')).rows[0].result;
   });}catch(e){status=e.code==='42883'?404:claims?403:401;data={code:e.code==='42883'?'PGRST202':e.code,message:canary};}
   response=new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
  }else response=await original.fetchImpl(url,o);
  return mutate?await mutate(c,response)??response:response;
 }
 return {fetchImpl,calls};
}
async function run({change,mutate,recordChange,clean=true}={}){
 const {env,event}=configuration();change?.(env,event);const p=provider({mutate}),r=structuredClone(record);recordChange?.(r);
 const result=await runCi({env,fetchImpl:p.fetchImpl,currentCommit:()=>source,workingTreeClean:()=>clean,readEvent:()=>event,readInstallation:()=>r,readBaseline:()=>baseline,fixtureOptions:options});
 validateReceipt(result);assert.doesNotMatch(JSON.stringify(result),new RegExp(canary+'|OFFLINE_REFRESH|OFFLINE_SIGNATURE|'+Object.values(INPUT.actorIds).join('|')));
 for(const name of [FIXTURE_ENV,...Object.values(PASSWORD_ENV)])assert.equal(env[name],undefined);
 await db.exec(packet.verifySql);return {result,calls:p.calls};
}
test('actual SQL and opt-in collector pass all 29 checks, full 69-category exports and revoked bearer denial',async()=>{
 const {result,calls}=await run();success=structuredClone(result);
 assert.deepEqual(validateReceipt(result),{status:'client_checks_passed',checks:29,passed:29,fullA17Pass:false},JSON.stringify(result.cases.filter(c=>!c.pass)));
 assert.equal(result.counts.formerHouseholdRequests,19);assert.equal(result.counts.pushRequests,3);assert.equal(result.counts.localSignouts,3);
 assert.equal(calls.filter(c=>c.path===RPC&&!c.label).length,1);
});
test('fixture preserves all 5235 v6 rows and all v6 exports while adding only 1017 expired invitations',()=>{
 assert.equal(packet.manifest.preservedRows,5235);assert.equal(packet.manifest.newRows,1017);
 assert.deepEqual(packet.manifest.counts,{A:6100,B:71,C:74});
 assert.doesNotMatch(packet.sql,/(?:INSERT INTO|UPDATE|DELETE FROM) auth\.|CREATE TRIGGER|SET enabled\s*=\s*true/i);
 assert.equal(buildFormerHouseholdHostedPacket(INPUT,baseline,source,options).sql,packet.sql);
 const fixture=buildFormerHouseholdFixture(INPUT,baseline,options);
 assert.deepEqual(fixture.priorExpected,buildCommunityFixture(INPUT,baseline,options).expected);
 assert.ok(fixture.raw.every(r=>r.expires_at==='2026-01-04T00:00:00+00:00'&&r.revoked_at!==null));
 assert.deepEqual(LABELS.map(a=>fixture.expected[a][CATEGORY].length),[1011,3,5]);
});

for(const [name,change] of [
 ['automatic push',e=>{e.GITHUB_EVENT_NAME='push';}],['rerun',e=>{e.GITHUB_RUN_ATTEMPT='2';}],['production branch',e=>{e.GITHUB_REF='refs/heads/main';}],
 ['wrong source',e=>{e.GITHUB_SHA='a'.repeat(40);}],['debug logging',e=>{e.ACTIONS_STEP_DEBUG='true';}],['wrong job',e=>{e.GITHUB_JOB='offline';}],
 ['retired launcher',e=>{e.GITHUB_WORKFLOW_REF=REPOSITORY+'/.github/workflows/release-four-areas-offline.yml@'+BRANCH;}],
 ['unapproved dispatch',(_,e)=>{e.inputs.run_billing_export=false;}],['extra dispatch key',(_,e)=>{e.inputs.run_staging_a14=true;}],
 ['missing password',e=>{delete e[PASSWORD_ENV.B];}],['duplicate passwords',e=>{e[PASSWORD_ENV.B]=e[PASSWORD_ENV.A];}],['placeholder password',e=>{e[PASSWORD_ENV.A]='REPLACE_'+canary;}],
 ['wrong fixture',e=>{e[FIXTURE_ENV]='{"projectRef":"production"}';}],['duplicate JSON key',e=>{e[FIXTURE_ENV]='{"nonce":"a","nonce":"b"}';}],
 ...['sessions','activeAdultEligibility','mfaFactors','activeAppAdmins'].map(k=>[k,(e,event)=>{const p=JSON.parse(e[PREFLIGHT_ENV]);p[k]=1;e[PREFLIGHT_ENV]=event.inputs.preflight_json=JSON.stringify(p);}]),
 ['stale preflight',(e,event)=>{const p=JSON.parse(e[PREFLIGHT_ENV]);p.checkedAt=new Date(Date.now()-16*60000).toISOString();e[PREFLIGHT_ENV]=event.inputs.preflight_json=JSON.stringify(p);}],
 ['notification settings unverified',(e,event)=>{const p=JSON.parse(e[PREFLIGHT_ENV]);p.securityNotificationsOff=false;e[PREFLIGHT_ENV]=event.inputs.preflight_json=JSON.stringify(p);}],
 ['private schema exposed',(e,event)=>{const p=JSON.parse(e[PREFLIGHT_ENV]);p.apiSchemas.push('private');e[PREFLIGHT_ENV]=event.inputs.preflight_json=JSON.stringify(p);}],
])test(name+' blocks all network calls',async()=>{const r=await run({change});assert.equal(r.result.status,'blocked');assert.equal(r.calls.length,0);});
test('dirty checkout blocks all network calls',async()=>assert.equal((await run({clean:false})).calls.length,0));
test('equivalent fixture JSON ordering preserves the installed identity',async()=>{
 const r=await run({change:e=>{e[FIXTURE_ENV]=JSON.stringify({nonce:INPUT.nonce,actorIds:{C:INPUT.actorIds.C,B:INPUT.actorIds.B,A:INPUT.actorIds.A},projectRef:INPUT.projectRef});}});
 assert.equal(r.result.status,'client_checks_passed');
});
test('altered installation source blocks all requests',async()=>{const r=await run({recordChange:r=>{r.sourceIdentity['src/lib/dataExportFormerHousehold.ts']='a'.repeat(64);}});assert.equal(r.calls.length,0);});
for(const failure of ['network','private-field','wrong-value','missing-row','foreign-lineage','raw-schema-leak','auth-read-failure','wrong-user-response'])test(failure+' prevents success and still signs out all three issued sessions',async()=>{
 let changed=false;const r=await run({mutate:async(c,response)=>{
  const wanted=failure==='raw-schema-leak'?PRIVATE_PROBE:failure==='auth-read-failure'?'/auth/v1/user':failure==='wrong-user-response'?'/auth/v1/token':RPC;
  const actor=c.label??(c.body?.email?.includes('-a@')?'A':undefined);
  if(changed||actor!=='A'||c.path!==wanted||(wanted===RPC&&Object.keys(c.body??{}).length))return;changed=true;
  if(failure==='network')throw Error(canary);
  if(failure==='raw-schema-leak')return new Response('[]',{status:200,headers:{'content-type':'application/json'}});
  if(failure==='auth-read-failure')return new Response(JSON.stringify({message:canary}),{status:401,headers:{'content-type':'application/json'}});
  const data=await response.json();
  if(failure==='private-field')data.former_household_invitation_history[0].invite_code=canary;
  else if(failure==='wrong-value')data.former_household_invitation_history[0].issued_at='2026-01-05T00:00:00+00:00';
  else if(failure==='missing-row')data.former_household_invitation_history.pop();
  else if(failure==='foreign-lineage')data.profile_id=INPUT.actorIds.B;
  else data.user.id=INPUT.actorIds.B;
  return new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});
 }});assert.equal(changed,true);assert.equal(r.result.status,'blocked');assert.equal(r.calls.filter(c=>c.path==='/auth/v1/logout').length,3);
});
for(const route of ['/auth/v1/admin/users','/auth/v1/token?grant_type=refresh_token','/rest/v1/rpc/bind_purchase','//production.example/rpc/export_my_community_records_v1','/rest/v1/app_admins?select=*&limit=1'])test('transport blocks unreviewed route '+route,()=>assert.throws(()=>allowFormerHouseholdRoute(route,'POST',{})));
test('oversized and redirected responses are rejected before use',async()=>{
 for(const response of [()=>new Response(' '.repeat(2*1024*1024+1),{headers:{'content-type':'application/json'}}),()=>new Response('{}',{status:302,headers:{'content-type':'application/json'}})])await assert.rejects(transport({fetchImpl:async()=>response()}).formerHousehold(),/a17_blocked/);
});
for(const [name,mutate] of [['false full pass',r=>{r.fullA17Pass=true;}],['credential field',r=>{r.password=canary;}],['unredacted reason',r=>{r.cases[0].reason=canary;}],['missing case',r=>{r.cases.pop();}],['missing logout',r=>{r.counts.localSignouts=2;}],['missing community check',r=>{r.counts.communityRequests=18;}],['false device pass',r=>{r.deviceQualified=true;}]])test('receipt rejects '+name,()=>{const r=structuredClone(success);mutate(r);assert.throws(()=>validateReceipt(r));});
for(const [name,mutation] of [
 ['preexisting row',"UPDATE public.memories SET content='changed'"],['new community row',"UPDATE public.circles SET name='changed'"],
 ['new anonymous grant','GRANT EXECUTE ON FUNCTION public.export_my_community_records_v1() TO anon'],
 ['direct community grant','GRANT SELECT ON private.app_admins TO authenticated'],
 ['role activated',"UPDATE private.app_admins SET active=true"],
 ['new own-action date',"UPDATE public.family_invitations SET created_at=created_at+interval '1 minute' WHERE created_at='2026-01-03T00:00:00Z'"],
 ['v7 anonymous grant','GRANT EXECUTE ON FUNCTION public.export_my_former_household_invitations_v1() TO anon'],
 ['v7 overload',"CREATE FUNCTION public.export_my_former_household_invitations_v1(uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$"],
 ['additional overload',"CREATE FUNCTION public.export_my_community_records_v1(uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$"],
])test('independent verifier rejects '+name,async()=>{
 const stop=new Error('rollback');await assert.rejects(db.transaction(async tx=>{await tx.exec(mutation);await tx.exec('SAVEPOINT verify');await assert.rejects(tx.exec(packet.verifyBody),/a17_/);await tx.exec('ROLLBACK TO SAVEPOINT verify');throw stop;}),e=>e===stop);await db.exec(packet.verifySql);
});
test('a repeat install cannot overwrite retained data or duplicate the RPC',async()=>{await assert.rejects(db.exec(packet.sql),/a17_/);await db.exec('ROLLBACK');await db.exec(packet.verifySql);});
test('ordinary accounts cannot read raw app roles',async()=>{
 for(const role of ['anon','authenticated','service_role'])await assert.rejects(db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE '+role);await tx.query('select * from private.app_admins limit 0');}),e=>e.code==='42501');
});
test('row-preservation fingerprints remain the original rows plus exactly the inactive fixture',async()=>{
 const rows=(await db.query(fingerprintsQuery())).rows;assert.equal(rows.reduce((n,r)=>n+r.rows,0),4221+1014+1017);
});
test('workflow exposes only existing test secrets after offline checks and serializes staging Auth',()=>{
 const y=readFileSync(WORKFLOW,'utf8'),job=y.split('  former-household-export:')[1];
 for(const p of [/needs: former-household-offline/,/inputs.reviewed_sha == github.sha/,/github.run_attempt == 1/,/cancel-in-progress: false/,/solapath-staging-auth-axlfbhiedcrefyffmfvs/,/persist-credentials: false/,/run-staging-former-household-ci.mjs/,/if: always\(\)/])assert.match(job,p);
 assert.doesNotMatch(job,/service_role|refresh_token|apply_migration|workflow_run/);assert.ok(job.indexOf('npm ci --ignore-scripts')<job.indexOf('secrets.SOLAPATH_STAGING_A17_PASSWORD_A'));

 assert.doesNotMatch(readFileSync('.github/workflows/release-four-areas-offline.yml','utf8'),/secrets\.|run-staging-community-ci/);
});

test('guarded fixture cleanup restores every v6 row without removing the v7 functions',async()=>{
 await db.exec(packet.cleanupSql);
 assert.deepEqual((await db.query(fingerprintsQuery())).rows,priorFingerprints);
 assert.notEqual((await db.query("select to_regprocedure('public.export_my_former_household_invitations_v1()') f")).rows[0].f,null);
});
