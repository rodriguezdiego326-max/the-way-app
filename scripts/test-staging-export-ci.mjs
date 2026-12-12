import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,statSync,symlinkSync,closeSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runCi,validateCiReceipt,prepareCiInput,consumeSecrets,validateDispatch,reserveCiReceipt,checkCiReceiptText,
  PASSWORD_ENV,FIXTURE_ENV,PREFLIGHT_ENV} from './run-staging-export-ci.mjs';
import {qualify} from './run-staging-export-hosted.mjs';
import {REPOSITORY,BRANCH,WORKFLOW,INSTALLATION_SHA256,installedRecord,validateInstalledPacket,validateExecution} from '../tests/subscriptions/staging-export/hosted/execution-context.mjs';
import {INPUT,COMMIT,packet,target,openHostedFixture,sqlProvider,fakeToken} from '../tests/subscriptions/staging-export/hosted/offline-fixture.mjs';
import {PROJECT,ORIGIN,LABELS,EMAILS,ROOT} from '../tests/subscriptions/staging-export/hosted/model.mjs';
import {transport} from '../tests/subscriptions/staging-export/hosted/transport.mjs';
const NOW=Date.now();
const passwords=()=>Object.fromEntries(LABELS.map(a=>[a,'OFFLINE_CI_PASSWORD_NEVER_LOG_'+a]));
const proof=()=>({fixtureNonce:INPUT.nonce,packetReview:packet.manifest});
const preflight=()=>({checkedAt:new Date(NOW-1000).toISOString(),apiSchemas:['graphql_public','public'],maxRows:1000,
  fixtureValuesVerified:true,controlsDisabled:true,securityNotificationsOff:true,authHooksAbsent:true,
  users:3,confirmedFreshUsers:3,emailIdentities:3,sessions:0,refreshTokenRows:0,mfaFactors:0,appAdmins:0,adultEligibility:0,fixtureRecordSha256:INSTALLATION_SHA256});
const environment=()=>({GITHUB_ACTIONS:'true',CI:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:REPOSITORY,
  GITHUB_REF:BRANCH,GITHUB_REF_TYPE:'branch',GITHUB_JOB:'manual-a17',GITHUB_SHA:COMMIT,GITHUB_WORKFLOW_SHA:COMMIT,
  GITHUB_WORKFLOW_REF:REPOSITORY+'/'+WORKFLOW+'@'+BRANCH,GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'123456789',
  SOLAPATH_A17_REVIEWED_SHA:COMMIT,SOLAPATH_A17_ALLOW_LIVE:'I_APPROVE_STAGING_EXPORT_CLIENT_CHECKS',
  SOLAPATH_RUN_A17:'true',SOLAPATH_RUN_A14:'false',SOLAPATH_RUN_EXPIRY:'false',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Linux',RUNNER_ARCH:'X64',
  [FIXTURE_ENV]:JSON.stringify(INPUT),[PREFLIGHT_ENV]:JSON.stringify(preflight()),
  ...Object.fromEntries(LABELS.map(a=>[PASSWORD_ENV[a],passwords()[a]]))});
const event=env=>({repository:{full_name:REPOSITORY},ref:BRANCH.slice('refs/heads/'.length),inputs:{run_staging_a17:'true',run_staging_a14:'false',run_staging_expiry:'false',a17_reviewed_sha:COMMIT,a17_preflight_json:env[PREFLIGHT_ENV]}});
const run=options=>{const env=options?.env??environment();return runCi({env,now:()=>NOW,readEvent:()=>event(env),readInstallation:proof,
  currentCommit:()=>COMMIT,workingTreeClean:()=>true,...options});};
function noLeak(receipt){const raw=JSON.stringify(receipt);for(const forbidden of [...Object.values(passwords()),...Object.values(INPUT.actorIds),
  ...Object.values(EMAILS),'OFFLINE_SIGNATURE','OFFLINE_REFRESH','A17_HOSTED_PRIVATE_CANARY'])assert.ok(!raw.includes(forbidden));}
for(const [field,value] of [
  ['GITHUB_ACTIONS','false'],['CI','false'],['GITHUB_EVENT_NAME','push'],['GITHUB_EVENT_NAME','pull_request_target'],
  ['GITHUB_REPOSITORY','untrusted/repository'],['GITHUB_REF','refs/heads/main'],['GITHUB_REF_TYPE','tag'],['GITHUB_JOB','manual-a14'],
  ['GITHUB_SHA','a'.repeat(40)],['GITHUB_WORKFLOW_SHA','a'.repeat(40)],['GITHUB_WORKFLOW_REF','untrusted/workflow'],
  ['GITHUB_RUN_ATTEMPT','2'],['GITHUB_RUN_ID','PRIVATE_PROVIDER_BODY'],['SOLAPATH_A17_REVIEWED_SHA','a'.repeat(40)],
  ['SOLAPATH_A17_ALLOW_LIVE',''],['SOLAPATH_RUN_A17','false'],['SOLAPATH_RUN_A14','true'],['SOLAPATH_RUN_EXPIRY','true'],
  ['RUNNER_ENVIRONMENT','self-hosted'],['RUNNER_OS','Windows'],['RUNNER_ARCH','ARM64'],['RUNNER_DEBUG','1'],
  ['ACTIONS_STEP_DEBUG','true'],['ACTIONS_RUNNER_DEBUG','true'],
])test(field+'='+value+' cannot send any client request',async()=>{
  const env=environment();env[field]=value;let calls=0;
  const result=await run({env,fetchImpl:async()=>{calls++;throw Error('PRIVATE_PROVIDER_BODY');}});
  assert.equal(calls,0);assert.equal(result.code,'prerequisite_failed');assert.equal(validateCiReceipt(result).status,'blocked');
  assert.ok([FIXTURE_ENV,...Object.values(PASSWORD_ENV)].every(k=>env[k]===undefined));noLeak(result);assert.ok(!JSON.stringify(result).includes('PRIVATE_PROVIDER_BODY'));
});
test('missing context, dirty tree and invalid mode stay closed; local CLI still rejects Actions',async()=>{
  assert.doesNotThrow(()=>validateExecution(environment(),COMMIT,true,'approved_ci'));
  for(const mode of ['local','automatic',''])assert.throws(()=>validateExecution(environment(),COMMIT,true,mode));
  assert.throws(()=>validateExecution({},COMMIT,true,'approved_ci'));
  const r=await run({workingTreeClean:()=>false,fetchImpl:()=>assert.fail('network')});assert.equal(validateCiReceipt(r).status,'blocked');
  const env=environment();env.SOLAPATH_STAGING_EXPORT_CONFIG_JSON='OFFLINE_SECRET';
  const local=await qualify({manifest:packet.manifest,env,currentCommit:()=>COMMIT,workingTreeClean:()=>true,fetchImpl:()=>assert.fail('network')});
  assert.equal(local.counts.requests,0);assert.equal(local.status,'blocked');
});
test('credentials are removed before source commands and never inherited by an event reader',async()=>{
  const env=environment();env.SOLAPATH_STAGING_EXPORT_CONFIG_JSON='OFFLINE_LOCAL_CONFIG';
  const assertGone=()=>{for(const name of [FIXTURE_ENV,...Object.values(PASSWORD_ENV),'SOLAPATH_STAGING_EXPORT_CONFIG_JSON'])assert.equal(env[name],undefined);};
  const r=await run({env,currentCommit:()=>{assertGone();throw Error('OFFLINE_LOCAL_CONFIG');},fetchImpl:()=>assert.fail('network')});
  assert.equal(r.code,'check_failed');noLeak(r);
});
test('dispatch payload must agree with environment and cannot select other qualification modes',()=>{
  const env=environment();assert.doesNotThrow(()=>validateDispatch(event(env),env,COMMIT));
  for(const change of [x=>x.repository.full_name='foreign/repo',x=>x.ref='main',x=>x.inputs.run_staging_a17=false,
    x=>x.inputs.run_staging_a14=true,x=>x.inputs.run_staging_expiry=true,x=>x.inputs.a17_reviewed_sha='a'.repeat(40),x=>x.inputs.a17_preflight_json='{}']){
    const e=event(env);change(e);assert.throws(()=>validateDispatch(e,env,COMMIT));
  }
  assert.doesNotThrow(()=>validateDispatch({...event(env),ref:BRANCH},env,COMMIT));
});
for(const [name,change] of [
  ['stale',p=>p.checkedAt=new Date(NOW-15*60000-1).toISOString()],['future',p=>p.checkedAt=new Date(NOW+1).toISOString()],
  ['invalid time',p=>p.checkedAt='not_a_time'],['noncanonical time',p=>p.checkedAt=new Date(NOW).toISOString().replace('Z','+00:00')],
  ['private API exposure',p=>p.apiSchemas.push('private')],['different cap',p=>p.maxRows=2000],
  ['unverified values',p=>p.fixtureValuesVerified=false],['billing enabled',p=>p.controlsDisabled=false],
  ['notifications',p=>p.securityNotificationsOff=false],['hook',p=>p.authHooksAbsent=false],
  ['extra user',p=>p.users=4],['prior sign-in',p=>p.confirmedFreshUsers=2],['missing identity',p=>p.emailIdentities=2],
  ['active session',p=>p.sessions=1],['refresh row',p=>p.refreshTokenRows=1],['MFA',p=>p.mfaFactors=1],
  ['App Owner',p=>p.appAdmins=1],['adult eligibility',p=>p.adultEligibility=1],['wrong proof',p=>p.fixtureRecordSha256='a'.repeat(64)],
  ['extra field',p=>p.password='OFFLINE_PRIVATE_PASSWORD'],
])test(name+' preflight blocks before sign-in',async()=>{
  const env=environment(),p=preflight();change(p);env[PREFLIGHT_ENV]=JSON.stringify(p);
  const r=await run({env,fetchImpl:()=>assert.fail('network')});assert.equal(validateCiReceipt(r).status,'blocked');assert.equal(r.qualification,null);noLeak(r);
});
test('fresh preflight boundary and independently bound packet are accepted offline',()=>{
  const p=preflight();p.checkedAt=new Date(NOW-15*60000).toISOString();
  const result=prepareCiInput({fixture:JSON.stringify(INPUT),passwords:passwords()},JSON.stringify(p),COMMIT,NOW,proof());
  assert.deepEqual(result.manifest,packet.manifest);assert.equal(JSON.parse(result.raw).accounts.A.email,EMAILS.A);
});
for(const [name,mutate] of [
  ['missing password',e=>delete e[PASSWORD_ENV.A]],['short password',e=>e[PASSWORD_ENV.A]='short'],
  ['oversized password',e=>e[PASSWORD_ENV.A]='x'.repeat(257)],['duplicate passwords',e=>e[PASSWORD_ENV.B]=e[PASSWORD_ENV.A]],
  ['control character in password',e=>e[PASSWORD_ENV.A]+='\n'],
  ['placeholder password',e=>e[PASSWORD_ENV.A]='REPLACE_A_WITH_YOUR_PRIVATE_PASSWORD'],
  ['missing fixture',e=>delete e[FIXTURE_ENV]],['malformed fixture',e=>e[FIXTURE_ENV]='{'],
  ['duplicate JSON keys',e=>e[FIXTURE_ENV]='{"projectRef":"wrong",'+e[FIXTURE_ENV].slice(1)],
  ['fixture too large',e=>e[FIXTURE_ENV]=' '.repeat(4097)],
  ['wrong user binding',e=>{const i=structuredClone(INPUT);i.actorIds.A='40000000-0000-4000-8000-000000000001';e[FIXTURE_ENV]=JSON.stringify(i);}],
  ['production',e=>{const i=structuredClone(INPUT);i.projectRef='tmdozaxdvammarxsxjai';e[FIXTURE_ENV]=JSON.stringify(i);}],
  ['extra privileged option',e=>{const i=structuredClone(INPUT);i.serviceRole='OFFLINE_NO_PRIVILEGED_KEY';e[FIXTURE_ENV]=JSON.stringify(i);}],
])test(name+' cannot reach Auth',async()=>{
  const env=environment();mutate(env);const r=await run({env,fetchImpl:()=>assert.fail('network')});assert.equal(validateCiReceipt(r).status,'blocked');assert.equal(r.qualification,null);noLeak(r);
});
test('installed record is pinned and arbitrary prepared fixtures cannot enter the CI collector',async()=>{
  const real=installedRecord();assert.equal(real.packetReview.totalRows,1072);assert.throws(()=>validateInstalledPacket(packet.manifest));
  const env=environment();env.SOLAPATH_STAGING_EXPORT_CONFIG_JSON='OFFLINE_NOT_USED';
  const r=await qualify({manifest:packet.manifest,env,executionMode:'approved_ci',currentCommit:()=>COMMIT,workingTreeClean:()=>true,fetchImpl:()=>assert.fail('network')});
  assert.equal(r.code,'source_changed');assert.equal(r.counts.requests,0);
});
test('a source change between entry checks retains a blocked zero-request receipt',async()=>{
  let calls=0;const r=await run({currentCommit:()=>++calls===1?COMMIT:'a'.repeat(40),fetchImpl:()=>assert.fail('network')});
  assert.equal(r.qualification.sourceCommit,null);assert.equal(r.qualification.counts.requests,0);
  assert.deepEqual(validateCiReceipt(r),{status:'blocked',checks:122,passed:0,fullA17Pass:false});noLeak(r);
});
test('CI adapter executes all 122 cases with real SQL and mocked provider and writes sanitized provenance',async()=>{
  const db=await openHostedFixture();
  try{
    await db.transaction(tx=>tx.exec(target+packet.body));const provider=sqlProvider(db);
    const r=await run({fetchImpl:provider.fetchImpl});assert.deepEqual(validateCiReceipt(r),{status:'client_checks_passed',checks:122,passed:122,fullA17Pass:false});
    assert.equal(r.execution.sourceCommit,COMMIT);assert.equal(r.execution.runAttempt,1);assert.equal(r.qualification.counts.passwordSignins,3);
    assert.equal(r.qualification.counts.localSignouts,3);assert.equal((await db.query('select count(*)::int n from auth.sessions')).rows[0].n,0);noLeak(r);
    assert.deepEqual(checkCiReceiptText(JSON.stringify(r,null,2)+'\n'),validateCiReceipt(r));
    for(const change of [x=>x.fullA17Pass=true,x=>x.productionReleaseReady=true,x=>x.execution.runAttempt=2,x=>x.execution.ref='refs/heads/main',
      x=>x.qualification.counts.refreshRequests=1,x=>x.qualification.cases[0].pass=false,x=>x.execution.sourceCommit='a'.repeat(40),
      x=>x.extra='OFFLINE_SECRET',x=>x.preflightAtUtc=new Date(NOW+1000).toISOString(),x=>x.completedAtUtc=new Date(NOW-1000).toISOString()]){
      const corrupt=structuredClone(r);change(corrupt);assert.throws(()=>validateCiReceipt(corrupt));
    }
    assert.throws(()=>checkCiReceiptText(JSON.stringify(r)));assert.throws(()=>checkCiReceiptText('{"status":"fake",'+JSON.stringify(r).slice(1)));
    const broken=sqlProvider(db,{mutate:(c,response)=>c.label==='A'&&c.path==='/rest/v1/prayers'?
      new Response('{',{status:200,headers:{'content-type':'application/json'}}):response});
    const failed=await run({fetchImpl:broken.fetchImpl});assert.equal(validateCiReceipt(failed).status,'blocked');
    for(const name of ['B_export_exact','C_export_exact','A_B_memories_denied','A_local_signout'])assert.equal(failed.qualification.cases.find(c=>c.name===name).pass,true);
    noLeak(failed);
  }finally{await db.close();}
});
test('monotonic deadline stops new requests but reserves one minute for original-bearer sign-out',async()=>{
  let elapsed=0,wall=NOW,calls=0;const ch=transport({now:()=>wall,monotonic:()=>elapsed,fetchImpl:async(url)=>{calls++;assert.equal(url,ORIGIN+'/auth/v1/logout?scope=local');return new Response(null,{status:204});}});
  elapsed=8*60000;await assert.rejects(ch.request('/auth/v1/token?grant_type=password','POST',{email:EMAILS.A,password:passwords().A}));
  wall-=60000;await assert.rejects(ch.request('/auth/v1/user','GET',undefined,{id:INPUT.actorIds.A,token:fakeToken('A',NOW)}));
  await ch.request('/auth/v1/logout?scope=local','POST',undefined,{id:INPUT.actorIds.A,token:fakeToken('A',NOW)});assert.equal(calls,1);
  elapsed=9*60000;await assert.rejects(ch.request('/auth/v1/logout?scope=local','POST',undefined,{id:INPUT.actorIds.A,token:fakeToken('A',NOW)}));assert.equal(calls,1);
});
test('receipt destination refuses repository paths, symlinks and overwrites',()=>{
  const dir=mkdtempSync(join(tmpdir(),'a17-ci-output-'));
  try{assert.throws(()=>reserveCiReceipt(ROOT));const link=join(dir,'link');symlinkSync(dir,link);assert.throws(()=>reserveCiReceipt(link));
    const fd=reserveCiReceipt(dir);closeSync(fd);assert.equal(statSync(join(dir,'solapath-staging-a17-evidence/receipt.json')).mode&0o777,0o600);assert.throws(()=>reserveCiReceipt(dir));
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('blocked CLI and checker expose only fixed summaries and never leak individual secrets',()=>{
  const dir=mkdtempSync(join(tmpdir(),'a17-ci-cli-'));
  try{
    const env={PATH:process.env.PATH,RUNNER_TEMP:dir,...environment()};env.GITHUB_EVENT_NAME='push';
    const run=spawnSync(process.execPath,['scripts/run-staging-export-ci.mjs'],{cwd:ROOT,env,encoding:'utf8'});assert.equal(run.status,1);
    const file=join(dir,'solapath-staging-a17-evidence/receipt.json'),raw=readFileSync(file,'utf8');noLeak(JSON.parse(raw));
    for(const password of Object.values(passwords()))assert.ok(!(raw+run.stdout+run.stderr).includes(password));
    assert.equal(validateCiReceipt(JSON.parse(raw)).status,'blocked');
    const checker=spawnSync(process.execPath,['scripts/check-staging-export-ci-receipt.mjs',file],{cwd:ROOT,encoding:'utf8'});assert.equal(checker.status,1);
    const again=spawnSync(process.execPath,['scripts/run-staging-export-ci.mjs'],{cwd:ROOT,env,encoding:'utf8'});assert.equal(again.status,1);assert.equal(readFileSync(file,'utf8'),raw);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('workflow exposes four fixed secrets only to the explicitly approved A-17 step',()=>{
  const workflow=readFileSync(join(ROOT,WORKFLOW),'utf8'),a17=workflow.split('  manual-a17:')[1].split('  manual-a14:')[0];
  for(const required of ["github.event_name == 'workflow_dispatch'",BRANCH,REPOSITORY,'inputs.a17_reviewed_sha == github.sha','github.run_attempt == 1',
    'inputs.run_staging_a17 == true && inputs.run_staging_expiry != true && inputs.run_staging_a14 != true','persist-credentials: false',
    'npm ci --ignore-scripts --no-audit --no-fund','node --test scripts/test-staging-export-hosted.mjs scripts/test-staging-export-ci.mjs','set +x'])assert.ok(a17.includes(required));
  const refs=[...a17.matchAll(/secrets\.([A-Z0-9_]+)/g)].map(m=>m[1]).sort();assert.deepEqual(refs,[FIXTURE_ENV,...Object.values(PASSWORD_ENV)].sort());
  assert.equal((a17.match(/path: \$\{\{ runner\.temp \}\}\/solapath-staging-a17-evidence\/receipt.json/g)||[]).length,1);
  assert.ok(a17.indexOf('npm ci')<a17.indexOf('secrets.'));assert.ok(a17.indexOf('node --test')<a17.indexOf('secrets.'));
  assert.doesNotMatch(a17,/service_role|sb_secret_|workflow_call|prepare-staging-export|curl|set -x|continue-on-error/);
  for(const line of workflow.split('\n').filter(x=>x.includes('uses:')))assert.match(line,/@[a-f0-9]{40}\b/);
  assert.match(workflow,/inputs\.run_staging_expiry == true && inputs\.run_staging_a14 != true && inputs\.run_staging_a17 != true/);
  assert.match(workflow,/inputs\.run_staging_a14 == true && inputs\.run_staging_expiry != true && inputs\.run_staging_a17 != true/);
});
