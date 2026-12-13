import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {existingV4,INPUT} from '../tests/subscriptions/staging-export/billing/hosted-offline-fixture.mjs';
import {sqlProvider} from '../tests/subscriptions/staging-export/personal/offline-provider.mjs';
import {sessionId} from '../tests/subscriptions/staging-export/hosted/offline-fixture.mjs';
import {buildBillingHostedPacket} from './prepare-staging-billing-hosted.mjs';
import {buildBillingFixture,CONTRACT,TABLES,fingerprintsQuery} from '../tests/subscriptions/staging-export/billing/hosted-model.mjs';
import {runCi,validateReceipt,sourceIdentity,REPOSITORY,BRANCH,WORKFLOW,PASSWORD_ENV,FIXTURE_ENV,PREFLIGHT_ENV} from './run-staging-billing-ci.mjs';
import {allowBillingRoute,RPC,PRIVATE_PROBE,transport} from '../tests/subscriptions/staging-export/billing/transport.mjs';
import {RPC as PUSH_RPC} from '../tests/subscriptions/staging-export/push/transport.mjs';
import {PROJECT,LABELS,hash} from '../tests/subscriptions/staging-export/hosted/model.mjs';
let db,baseline,options,packet,record,success;
const source='b'.repeat(40),canary='DO_NOT_PRINT_BILLING_CREDENTIAL_OR_PRIVATE_DATA';
before(async()=>{
 ({db,baseline,options}=await existingV4());packet=buildBillingHostedPacket(INPUT,baseline,source,options);
 await db.exec(packet.sql);await db.exec(packet.verifySql);
 record={schemaVersion:5,projectRef:PROJECT,status:'SCHEMA_AND_FIXTURE_VERIFIED_CLIENT_NOT_RUN',sourceIdentity:sourceIdentity(),packetReview:packet.manifest,fullA17Pass:false};
});
after(async()=>await db?.close());
function configuration(){
 const p={checkedAt:new Date().toISOString(),installationSha256:hash(JSON.stringify(record)),apiSchemas:['public','graphql_public'],maxRows:1000,fixtureValuesVerified:true,controlsDisabled:true,securityNotificationsOff:true,authHooksAbsent:true,users:3,sessions:0,refreshTokenRows:0,mfaFactors:0,appAdmins:0,activeAdultEligibility:0};
 const env={GITHUB_ACTIONS:'true',CI:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:REPOSITORY,GITHUB_REF:BRANCH,GITHUB_REF_TYPE:'branch',GITHUB_JOB:'billing-export',GITHUB_SHA:source,GITHUB_WORKFLOW_SHA:source,GITHUB_WORKFLOW_REF:REPOSITORY+'/'+WORKFLOW+'@'+BRANCH,GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'123',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Linux',RUNNER_ARCH:'X64',SOLAPATH_RUN_BILLING_EXPORT:'true',SOLAPATH_A17_REVIEWED_SHA:source,SOLAPATH_A17_ALLOW_LIVE:'I_APPROVE_STAGING_BILLING_EXPORT_CHECKS',[FIXTURE_ENV]:JSON.stringify(INPUT),[PREFLIGHT_ENV]:JSON.stringify(p),...Object.fromEntries(LABELS.map(a=>[PASSWORD_ENV[a],canary+'_'+a]))};
 return {env,event:{repository:{full_name:REPOSITORY},ref:BRANCH,inputs:{run_billing_export:'true',reviewed_sha:source,preflight_json:env[PREFLIGHT_ENV]}}};
}
function provider({mutate}={}){
 const original=sqlProvider(db),calls=[];
 async function fetchImpl(url,o){
  const u=new URL(url),token=o.headers.authorization?.slice(7),claims=token?JSON.parse(Buffer.from(token.split('.')[1],'base64url')):null;
  const label=LABELS.find(a=>INPUT.actorIds[a]===claims?.sub),body=o.body?JSON.parse(o.body):undefined;
  const c={path:u.pathname,query:u.searchParams,label,body,method:o.method,headers:o.headers};calls.push(c);let response;
  if(u.pathname==='/rest/v1/lineages'){
   assert.equal(o.headers['Accept-Profile'],'billing_candidate');assert.equal(u.searchParams.get('limit'),'0');
   // Local PostgreSQL verifies the underlying denial; PostgREST schema routing
   // remains a separate real-host assertion, modeled by its documented code.
   await assert.rejects(db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE authenticated');await tx.query('select * from billing_candidate.lineages limit 0');}),e=>e.code==='42501');
   response=new Response(JSON.stringify({code:'PGRST106',message:canary}),{status:406,headers:{'content-type':'application/json'}});
  }else if([RPC,PUSH_RPC].includes(u.pathname)){
   let data,status=200;
   try{data=await db.transaction(async tx=>{
    await tx.exec('SET LOCAL ROLE '+(claims?'authenticated':'anon'));
    if(claims)await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[claims.sub,JSON.stringify({session_id:sessionId(label)})]);
    const fn=u.pathname===RPC?'export_my_billing_records_v1':'export_my_push_records_v1';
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
test('actual SQL and opt-in collector pass all 23 checks, full 62-category exports and revoked bearer denial',async()=>{
 const {result,calls}=await run();success=structuredClone(result);
 assert.deepEqual(validateReceipt(result),{status:'client_checks_passed',checks:23,passed:23,fullA17Pass:false},JSON.stringify(result.cases.filter(c=>!c.pass)));
 assert.equal(result.counts.billingRequests,16);assert.equal(result.counts.pushRequests,3);assert.equal(result.counts.localSignouts,3);
 assert.equal(calls.filter(c=>c.path===RPC&&!c.label).length,1);
});
test('fixture is bounded inactive history and preserves all 3176 preexisting rows in 60 unchanged tables',()=>{
 assert.equal(packet.manifest.preservedRows,3176);assert.equal(packet.manifest.preservedRelations,60);assert.equal(packet.manifest.newRows,1045);
 assert.deepEqual(packet.manifest.counts,{A:4078,B:61,C:62});assert.equal(Object.values(CONTRACT).flat().length,46);
 assert.equal((packet.sql.match(/INSERT INTO billing_candidate\./g)||[]).length,12);
 assert.doesNotMatch(packet.sql,/(?:INSERT INTO|UPDATE|DELETE FROM) (?:auth|public)\.|CREATE TRIGGER|SET enabled\s*=\s*true/i);
 assert.equal(buildBillingHostedPacket(INPUT,baseline,source,options).sql,packet.sql);
 const fixture=buildBillingFixture(INPUT,options);assert.ok(fixture.raw.observations.every(r=>r.eligible===false));assert.ok(fixture.raw.refresh_jobs.every(r=>r.state==='review'));
 const grants=packet.sql.match(/GRANT .*;/g);assert.deepEqual(grants,['GRANT EXECUTE ON FUNCTION public.export_my_billing_records_v1() TO authenticated;']);
});
for(const [name,change] of [
 ['automatic push',e=>{e.GITHUB_EVENT_NAME='push';}],['rerun',e=>{e.GITHUB_RUN_ATTEMPT='2';}],['production branch',e=>{e.GITHUB_REF='refs/heads/main';}],
 ['wrong source',e=>{e.GITHUB_SHA='a'.repeat(40);}],['debug logging',e=>{e.ACTIONS_STEP_DEBUG='true';}],['wrong job',e=>{e.GITHUB_JOB='offline';}],
 ['retired launcher',e=>{e.GITHUB_WORKFLOW_REF=REPOSITORY+'/.github/workflows/release-four-areas-offline.yml@'+BRANCH;}],
 ['unapproved dispatch',(_,e)=>{e.inputs.run_billing_export=false;}],['extra dispatch key',(_,e)=>{e.inputs.run_staging_a14=true;}],
 ['missing password',e=>{delete e[PASSWORD_ENV.B];}],['duplicate passwords',e=>{e[PASSWORD_ENV.B]=e[PASSWORD_ENV.A];}],['placeholder password',e=>{e[PASSWORD_ENV.A]='REPLACE_'+canary;}],
 ['wrong fixture',e=>{e[FIXTURE_ENV]='{"projectRef":"production"}';}],['duplicate JSON key',e=>{e[FIXTURE_ENV]='{"nonce":"a","nonce":"b"}';}],
 ...['sessions','activeAdultEligibility','mfaFactors','appAdmins'].map(k=>[k,(e,event)=>{const p=JSON.parse(e[PREFLIGHT_ENV]);p[k]=1;e[PREFLIGHT_ENV]=event.inputs.preflight_json=JSON.stringify(p);}]),
 ['stale preflight',(e,event)=>{const p=JSON.parse(e[PREFLIGHT_ENV]);p.checkedAt=new Date(Date.now()-16*60000).toISOString();e[PREFLIGHT_ENV]=event.inputs.preflight_json=JSON.stringify(p);}],
 ['notification settings unverified',(e,event)=>{const p=JSON.parse(e[PREFLIGHT_ENV]);p.securityNotificationsOff=false;e[PREFLIGHT_ENV]=event.inputs.preflight_json=JSON.stringify(p);}],
 ['private schema exposed',(e,event)=>{const p=JSON.parse(e[PREFLIGHT_ENV]);p.apiSchemas.push('billing_candidate');e[PREFLIGHT_ENV]=event.inputs.preflight_json=JSON.stringify(p);}],
])test(name+' blocks all network calls',async()=>{const r=await run({change});assert.equal(r.result.status,'blocked');assert.equal(r.calls.length,0);});
test('dirty checkout blocks all network calls',async()=>assert.equal((await run({clean:false})).calls.length,0));
test('equivalent fixture JSON ordering preserves the installed identity',async()=>{
 const r=await run({change:e=>{e[FIXTURE_ENV]=JSON.stringify({nonce:INPUT.nonce,actorIds:{C:INPUT.actorIds.C,B:INPUT.actorIds.B,A:INPUT.actorIds.A},projectRef:INPUT.projectRef});}});
 assert.equal(r.result.status,'client_checks_passed');
});
test('altered installation source blocks all requests',async()=>{const r=await run({recordChange:r=>{r.sourceIdentity['src/lib/dataExportBilling.ts']='a'.repeat(64);}});assert.equal(r.calls.length,0);});
for(const failure of ['network','private-field','wrong-value','missing-row','foreign-lineage','raw-schema-leak','auth-read-failure','wrong-user-response'])test(failure+' prevents success and still signs out all three issued sessions',async()=>{
 let changed=false;const r=await run({mutate:async(c,response)=>{
  const wanted=failure==='raw-schema-leak'?'/rest/v1/lineages':failure==='auth-read-failure'?'/auth/v1/user':failure==='wrong-user-response'?'/auth/v1/token':RPC;
  const actor=c.label??(c.body?.email?.includes('-a@')?'A':undefined);
  if(changed||actor!=='A'||c.path!==wanted||(wanted===RPC&&Object.keys(c.body??{}).length))return;changed=true;
  if(failure==='network')throw Error(canary);
  if(failure==='raw-schema-leak')return new Response('[]',{status:200,headers:{'content-type':'application/json'}});
  if(failure==='auth-read-failure')return new Response(JSON.stringify({message:canary}),{status:401,headers:{'content-type':'application/json'}});
  const data=await response.json();
  if(failure==='private-field')data.billing_observations[0].payload=canary;
  else if(failure==='wrong-value')data.billing_daily_usage[0].used=99999;
  else if(failure==='missing-row')data.billing_daily_usage.pop();
  else if(failure==='foreign-lineage')data.billing_purchase_lineages[0].original_transaction_id=packet.expected.B.billing_purchase_lineages[0].original_transaction_id;
  else data.user.id=INPUT.actorIds.B;
  return new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});
 }});assert.equal(changed,true);assert.equal(r.result.status,'blocked');assert.equal(r.calls.filter(c=>c.path==='/auth/v1/logout').length,3);
});
for(const route of ['/auth/v1/admin/users','/auth/v1/token?grant_type=refresh_token','/rest/v1/rpc/bind_purchase','//production.example/rpc/export_my_billing_records_v1','/rest/v1/lineages?select=*&limit=1'])test('transport blocks unreviewed route '+route,()=>assert.throws(()=>allowBillingRoute(route,'POST',{})));
test('oversized and redirected responses are rejected before use',async()=>{
 for(const response of [()=>new Response(' '.repeat(2*1024*1024+1),{headers:{'content-type':'application/json'}}),()=>new Response('{}',{status:302,headers:{'content-type':'application/json'}})])await assert.rejects(transport({fetchImpl:async()=>response()}).billing(),/a17_blocked/);
});
for(const [name,mutate] of [['false full pass',r=>{r.fullA17Pass=true;}],['credential field',r=>{r.password=canary;}],['unredacted reason',r=>{r.cases[0].reason=canary;}],['missing case',r=>{r.cases.pop();}],['missing logout',r=>{r.counts.localSignouts=2;}],['missing billing check',r=>{r.counts.billingRequests=15;}],['false device pass',r=>{r.deviceQualified=true;}]])test('receipt rejects '+name,()=>{const r=structuredClone(success);mutate(r);assert.throws(()=>validateReceipt(r));});
for(const [name,mutation] of [
 ['preexisting row',"UPDATE public.memories SET content='changed'"],['new billing row',"UPDATE billing_candidate.daily_usage SET used=77"],
 ['new anonymous grant','GRANT EXECUTE ON FUNCTION public.export_my_billing_records_v1() TO anon'],
 ['direct billing grant','GRANT SELECT ON billing_candidate.lineages TO authenticated'],
 ['expired history activated',"UPDATE billing_candidate.observations SET eligible=true,expires_at=now()+interval '1 day',apple_status=1"],
 ['additional overload',"CREATE FUNCTION public.export_my_billing_records_v1(uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$"],
])test('independent verifier rejects '+name,async()=>{
 const stop=new Error('rollback');await assert.rejects(db.transaction(async tx=>{await tx.exec(mutation);await tx.exec('SAVEPOINT verify');await assert.rejects(tx.exec(packet.verifyBody),/a17_/);await tx.exec('ROLLBACK TO SAVEPOINT verify');throw stop;}),e=>e===stop);await db.exec(packet.verifySql);
});
test('a repeat install cannot overwrite retained data or duplicate the RPC',async()=>{await assert.rejects(db.exec(packet.sql),/a17_/);await db.exec('ROLLBACK');await db.exec(packet.verifySql);});
test('ordinary accounts cannot read any raw billing table',async()=>{
 for(const role of ['anon','authenticated','service_role'])for(const t of TABLES)await assert.rejects(db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE '+role);await tx.query('select * from billing_candidate.'+t+' limit 0');}),e=>e.code==='42501');
});
test('row-preservation fingerprints remain the original rows plus exactly the inactive fixture',async()=>{
 const rows=(await db.query(fingerprintsQuery())).rows;assert.equal(rows.reduce((n,r)=>n+r.rows,0),3176+1045);
});
test('workflow exposes only existing test secrets after offline checks and serializes staging Auth',()=>{
 const y=readFileSync(WORKFLOW,'utf8'),job=y.split('  billing-export:')[1];
 for(const p of [/needs: offline/,/inputs.reviewed_sha == github.sha/,/github.run_attempt == 1/,/cancel-in-progress: false/,/solapath-staging-auth-axlfbhiedcrefyffmfvs/,/persist-credentials: false/,/run-staging-billing-ci.mjs/,/if: always\(\)/])assert.match(job,p);
 assert.doesNotMatch(job,/service_role|refresh_token|apply_migration|workflow_run/);assert.ok(job.indexOf('npm ci --ignore-scripts')<job.indexOf('secrets.SOLAPATH_STAGING_A17_PASSWORD_A'));
 assert.ok(JSON.parse(readFileSync('tests/subscriptions/release-closure/offline-suite.json')).testFiles.includes('scripts/test-staging-billing-hosted.mjs'));
 assert.doesNotMatch(readFileSync('.github/workflows/release-four-areas-offline.yml','utf8'),/secrets\.|run-staging-billing-ci/);
});
