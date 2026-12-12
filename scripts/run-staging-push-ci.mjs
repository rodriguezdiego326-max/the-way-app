// One exact-source manual CI run; existing synthetic accounts only. No refresh,
// provider sends, admin API, seed application, user deletion or credential files.
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdirSync,writeFileSync,realpathSync} from 'node:fs';
import {resolve,relative,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {ROOT,PROJECT,EMAILS,LABELS,SHA,read,hash,exact,requireThat} from '../tests/subscriptions/staging-export/hosted/model.mjs';
import {buildPushHostedPacket} from './prepare-staging-push-hosted.mjs';
import {collectorFor} from '../tests/subscriptions/staging-export/push/collector.mjs';
import {matchPushExport} from '../tests/subscriptions/staging-export/push/hosted-model.mjs';
import {transport,pushClient,inspectBearer,reasonOf,RPC} from '../tests/subscriptions/staging-export/push/transport.mjs';
export const REPOSITORY='rodriguezdiego326-max/the-way-app',BRANCH='refs/heads/codex/a17-push-export-v4',WORKFLOW='.github/workflows/staging-expired-token.yml';
export const INSTALLATION='tests/subscriptions/evidence/A17-PUSH-INSTALLATION-2026-12-12.json';
export const BASELINE='tests/subscriptions/evidence/A17-PUSH-PREINSTALL-BASELINE-2026-12-12.json';
export const PASSWORD_ENV=Object.fromEntries(LABELS.map(a=>[a,'SOLAPATH_STAGING_A17_PASSWORD_'+a]));
export const FIXTURE_ENV='SOLAPATH_STAGING_A17_FIXTURE',PREFLIGHT_ENV='SOLAPATH_A17_PREFLIGHT_JSON';
export const SOURCE_FILES=['src/lib/dataExport.ts','src/lib/dataExportSanitizer.ts','src/lib/dataExportPersonal.ts','src/lib/dataExportPush.ts',
 'scripts/assemble-staging-push-export.mjs','scripts/prepare-staging-push-hosted.mjs','scripts/run-staging-push-ci.mjs',
 'tests/subscriptions/staging-export/push/hosted-model.mjs','tests/subscriptions/staging-export/push/transport.mjs','tests/subscriptions/staging-export/push/collector.mjs',
 'tests/subscriptions/staging-export/push/projection.sql','tests/subscriptions/staging-export/push/projection-contract.json',
 'tests/subscriptions/staging-export/personal/transport.mjs','tests/subscriptions/staging-export/personal/hosted-model.mjs',
 'tests/subscriptions/staging-export/personal/synthetic-fixture.mjs','tests/subscriptions/staging-export/hosted/row-specs.json',
 'tests/subscriptions/staging-export/hosted/model.mjs','tests/subscriptions/staging-export/hosted/json.mjs',
 'scripts/check-staging-personal-export-file.mjs','scripts/run-staging-expired-token-ci.mjs','.github/workflows/staging-expired-token.yml'];
export const sourceIdentity=()=>Object.fromEntries(SOURCE_FILES.map(p=>[p,hash(read(p))]));
export const CASES=['anonymous_rpc_denied',...LABELS.flatMap(a=>[a+'_issued_bearer',a+'_export_exact_50',...(a==='A'?['A_push_over_1000']:[]),a+'_push_devices_direct_denied',a+'_push_deliveries_direct_denied',...LABELS.filter(b=>b!==a).map(b=>a+'_'+b+'_argument_denied'),a+'_local_signout',a+'_revoked_bearer_denied'])];
const git=args=>execFileSync('git',args,{cwd:ROOT,encoding:'utf8',env:{PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}}).trim();
const parse=(text,max)=>{requireThat(typeof text==='string'&&Buffer.byteLength(text)<=max);return JSON.parse(text);};
export function consumeSecrets(env){const fixture=env[FIXTURE_ENV],passwords=Object.fromEntries(LABELS.map(a=>[a,env[PASSWORD_ENV[a]]]));delete env[FIXTURE_ENV];for(const k of Object.values(PASSWORD_ENV))delete env[k];return{fixture,passwords};}
export function validateExecution(env,event,source,clean){
 requireThat(SHA.test(source)&&clean===true&&env.GITHUB_ACTIONS==='true'&&env.CI==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
  env.GITHUB_REPOSITORY===REPOSITORY&&env.GITHUB_REF===BRANCH&&env.GITHUB_REF_TYPE==='branch'&&env.GITHUB_JOB==='manual-a17-push'&&
  env.GITHUB_SHA===source&&env.GITHUB_WORKFLOW_SHA===source&&env.GITHUB_WORKFLOW_REF===REPOSITORY+'/'+WORKFLOW+'@'+BRANCH&&
  env.GITHUB_RUN_ATTEMPT==='1'&&/^[1-9]\d{0,19}$/.test(env.GITHUB_RUN_ID??'')&&env.RUNNER_ENVIRONMENT==='github-hosted'&&env.RUNNER_OS==='Linux'&&env.RUNNER_ARCH==='X64'&&
  !['1','true'].includes(env.RUNNER_DEBUG)&&!['1','true'].includes(env.ACTIONS_STEP_DEBUG)&&!['1','true'].includes(env.ACTIONS_RUNNER_DEBUG)&&
  env.SOLAPATH_RUN_A17_PERSONAL==='true'&&env.SOLAPATH_RUN_A17==='false'&&env.SOLAPATH_RUN_A14==='false'&&env.SOLAPATH_RUN_EXPIRY==='false'&&
  env.SOLAPATH_A17_REVIEWED_SHA===source&&env.SOLAPATH_A17_ALLOW_LIVE==='I_APPROVE_STAGING_EXPORT_CLIENT_CHECKS','prerequisite_failed');
 const yes=x=>x===true||x==='true',no=x=>x===false||x==='false';
 requireThat(event?.repository?.full_name===REPOSITORY&&[BRANCH,BRANCH.slice(11)].includes(event.ref)&&yes(event.inputs?.run_staging_a17_personal)&&
  no(event.inputs?.run_staging_a17)&&no(event.inputs?.run_staging_a14)&&no(event.inputs?.run_staging_expiry)&&event.inputs?.a17_reviewed_sha===source&&event.inputs?.a17_preflight_json===env[PREFLIGHT_ENV],'prerequisite_failed');
}
export async function runCi({env=process.env,now=Date.now,fetchImpl=fetch,currentCommit=()=>git(['rev-parse','HEAD']),workingTreeClean=()=>git(['status','--porcelain'])==='',
 readEvent=()=>parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'),65536),readInstallation=()=>JSON.parse(read(INSTALLATION)),readBaseline=()=>JSON.parse(read(BASELINE)),fixtureOptions={}}={}){
 const secrets=consumeSecrets(env),channel=transport({fetchImpl,now}),sessions={};
 const r={schemaVersion:4,kind:'a17_push_manual_ci',projectRef:PROJECT,status:'blocked',sourceCommit:null,runId:null,startedAtUtc:new Date(now()).toISOString(),completedAtUtc:null,
  installationSha256:null,code:null,cases:[],counts:null,genuineAuthEvidence:'not_established',independentInventoryRequired:true,fullA17Pass:false,deviceQualified:false,productionReleaseReady:false};
 const check=async(name,fn)=>{try{await fn();r.cases.push({name,pass:true,reason:'matched'});return true;}catch(e){r.cases.push({name,pass:false,reason:reasonOf(e)});return false;}};
 try{
  const source=currentCommit();validateExecution(env,readEvent(),source,workingTreeClean());r.sourceCommit=source;r.runId=env.GITHUB_RUN_ID;
  const record=readInstallation(),baseline=readBaseline(),input=parse(secrets.fixture,4096),packet=buildPushHostedPacket(input,baseline,source,fixtureOptions);
  requireThat(record.schemaVersion===4&&record.projectRef===PROJECT&&record.status==='SCHEMA_AND_FIXTURE_VERIFIED_CLIENT_NOT_RUN'&&record.fullA17Pass===false&&isDeepStrictEqual(record.sourceIdentity,sourceIdentity()),'source_changed');
  for(const k of ['inputSha256','baselineSha256','schemaSqlSha256','applySqlSha256','verifySqlSha256','expectedSha256'])requireThat(record.packetReview[k]===packet.manifest[k],'source_changed');
  r.installationSha256=hash(JSON.stringify(record));
  const p=parse(env[PREFLIGHT_ENV],4096),keys=['checkedAt','installationSha256','apiSchemas','maxRows','fixtureValuesVerified','controlsDisabled','securityNotificationsOff','authHooksAbsent','users','sessions','refreshTokenRows','mfaFactors','appAdmins'];
  requireThat(exact(p,keys)&&p.installationSha256===r.installationSha256&&typeof p.checkedAt==='string'&&new Date(p.checkedAt).toISOString()===p.checkedAt&&Date.parse(p.checkedAt)<=now()&&now()-Date.parse(p.checkedAt)<=15*60000&&
   isDeepStrictEqual([...p.apiSchemas].sort(),['graphql_public','public'])&&p.maxRows===1000&&['fixtureValuesVerified','controlsDisabled','securityNotificationsOff','authHooksAbsent'].every(k=>p[k]===true)&&p.users===3&&['sessions','refreshTokenRows','mfaFactors','appAdmins'].every(k=>p[k]===0),'prerequisite_failed');
  for(const a of LABELS)requireThat(typeof secrets.passwords[a]==='string'&&secrets.passwords[a].length>=20&&secrets.passwords[a].length<=256&&!/[\r\n\0]/.test(secrets.passwords[a]),'configuration_invalid');
  requireThat(new Set(Object.values(secrets.passwords)).size===3);secrets.fixture=undefined;
  await check('anonymous_rpc_denied',async()=>{const v=await channel.push();requireThat([401,403].includes(v.status)&&v.body?.code==='42501','expected_records_mismatch');});
  for(const a of LABELS){
   const ok=await check(a+'_issued_bearer',async()=>{
    const v=await channel.request('/auth/v1/token?grant_type=password','POST',{email:EMAILS[a],password:secrets.passwords[a]});secrets.passwords[a]=undefined;
    requireThat(v.status===200&&v.body?.user?.id===input.actorIds[a]&&v.body.token_type==='bearer','identity_mismatch');
    const ctx={id:input.actorIds[a],email:EMAILS[a],token:v.body.access_token};inspectBearer(ctx.token,ctx.id,now());sessions[a]=ctx;await pushClient(channel,ctx).auth.getUser();
   });
   if(!ok)continue;
   const ctx=sessions[a];let value;
   await check(a+'_export_exact_50',async()=>{value=await collectorFor(pushClient(channel,ctx))(ctx.id);requireThat(matchPushExport(value,packet.expected[a],now())===packet.manifest.counts[a],'expected_records_mismatch');});
   if(a==='A')await check('A_push_over_1000',async()=>{requireThat(value?.push_devices?.length===1005&&value?.push_deliveries?.length===1005,'expected_records_mismatch');});
   value=undefined;
   for(const table of ['push_devices','push_deliveries'])await check(a+'_'+table+'_direct_denied',async()=>{const v=await channel.push('/rest/v1/'+table+'?select=*&limit=0','GET',undefined,ctx);requireThat(v.status===403&&v.body?.code==='42501','expected_records_mismatch');});
   for(const b of LABELS.filter(x=>x!==a))await check(a+'_'+b+'_argument_denied',async()=>{const v=await channel.push(RPC,'POST',{p_profile_id:input.actorIds[b]},ctx);requireThat(v.status===404&&v.body?.code==='PGRST202','expected_records_mismatch');});
  }
 }catch(e){r.code=reasonOf(e);}
 finally{
  secrets.fixture=undefined;secrets.passwords={};
  for(const a of LABELS)if(sessions[a]){
   const ctx=sessions[a];const loggedOut=await check(a+'_local_signout',async()=>{const v=await channel.request('/auth/v1/logout?scope=local','POST',undefined,ctx);requireThat(v.status===204,'response_invalid');});
   if(loggedOut)await check(a+'_revoked_bearer_denied',async()=>{const v=await channel.push(RPC,'POST',{},ctx);requireThat([401,403].includes(v.status)&&v.body?.code==='42501','expected_records_mismatch');});
   delete sessions[a];
  }
  for(const name of CASES)if(!r.cases.some(c=>c.name===name))r.cases.push({name,pass:false,reason:'not_run'});
  r.cases.sort((a,b)=>CASES.indexOf(a.name)-CASES.indexOf(b.name));r.counts=channel.getCounts();r.completedAtUtc=new Date(now()).toISOString();
  if(r.code===null&&r.cases.every(c=>c.pass)){r.status='client_checks_passed';r.genuineAuthEvidence='provider_issued_and_auth_accepted';}
 }
 return r;
}
export function validateReceipt(r){
 requireThat(exact(r,['schemaVersion','kind','projectRef','status','sourceCommit','runId','startedAtUtc','completedAtUtc','installationSha256','code','cases','counts','genuineAuthEvidence','independentInventoryRequired','fullA17Pass','deviceQualified','productionReleaseReady']));
 requireThat(r.schemaVersion===4&&r.kind==='a17_push_manual_ci'&&r.projectRef===PROJECT&&['blocked','client_checks_passed'].includes(r.status)&&r.independentInventoryRequired===true&&[r.fullA17Pass,r.deviceQualified,r.productionReleaseReady].every(x=>x===false));
 requireThat(r.code===null||reasonOf({code:r.code})===r.code);
 for(const t of [r.startedAtUtc,r.completedAtUtc])requireThat(typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t);
 requireThat(Date.parse(r.completedAtUtc)>=Date.parse(r.startedAtUtc)&&(r.sourceCommit===null||SHA.test(r.sourceCommit))&&(r.runId===null||/^[1-9]\d{0,19}$/.test(r.runId))&&(r.installationSha256===null||/^[a-f0-9]{64}$/.test(r.installationSha256)));
 requireThat(Array.isArray(r.cases)&&r.cases.length===CASES.length&&r.cases.every((c,i)=>exact(c,['name','pass','reason'])&&c.name===CASES[i]&&typeof c.pass==='boolean'&&(c.pass?c.reason==='matched':c.reason==='not_run'||reasonOf({code:c.reason})===c.reason)));
 requireThat(exact(r.counts,['requests','passwordSignins','authReads','tableReads','localSignouts','refreshRequests','privilegedRequests','pushRequests'])&&Object.values(r.counts).every(n=>Number.isSafeInteger(n)&&n>=0&&n<=640)&&r.counts.passwordSignins<=3&&r.counts.localSignouts<=3&&r.counts.pushRequests<=40&&r.counts.refreshRequests===0&&r.counts.privilegedRequests===0);
 requireThat(r.counts.requests===r.counts.passwordSignins+r.counts.authReads+r.counts.tableReads+r.counts.localSignouts+r.counts.pushRequests);
 const pass=r.code===null&&r.cases.every(c=>c.pass);requireThat((r.status==='client_checks_passed')===pass&&r.genuineAuthEvidence===(pass?'provider_issued_and_auth_accepted':'not_established')&&(!pass||(r.counts.passwordSignins===3&&r.counts.localSignouts===3&&r.counts.pushRequests===19&&SHA.test(r.sourceCommit)&&/^[a-f0-9]{64}$/.test(r.installationSha256))));
 return {status:r.status,checks:CASES.length,passed:r.cases.filter(c=>c.pass).length,fullA17Pass:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{requireThat(process.argv.length===2);const root=realpathSync(process.env.RUNNER_TEMP),rel=relative(realpathSync(ROOT),root);requireThat(rel==='..'||rel.startsWith('..'+sep));
  const dir=resolve(root,'solapath-staging-a17-push-evidence');mkdirSync(dir,{mode:0o700});
  const r=await runCi();const summary=validateReceipt(r);writeFileSync(dir+'/receipt.json',JSON.stringify(r,null,2)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify(summary));if(summary.status!=='client_checks_passed')process.exitCode=1;
 }catch{consumeSecrets(process.env);console.error('a17_push_ci_blocked');process.exitCode=1;}
}
