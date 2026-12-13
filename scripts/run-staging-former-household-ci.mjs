// Exact-source, manual staging run. Only existing synthetic credentials, reads
// and current-session sign-out. No seed, admin API, refresh, purchase or sends.
// Reuses the registered launcher's run_billing_export input, but requires this
// exact v7 branch, former-household job, source, preflight and explicit flag.
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdirSync,writeFileSync,realpathSync} from 'node:fs';
import {resolve,relative,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {ROOT,PROJECT,EMAILS,LABELS,SHA,read,hash,exact,requireThat} from '../tests/subscriptions/staging-export/hosted/model.mjs';
import {strictJson} from '../tests/subscriptions/staging-export/hosted/json.mjs';
import {buildFormerHouseholdHostedPacket} from './prepare-staging-former-household-hosted.mjs';
import {collectorFor} from '../tests/subscriptions/staging-export/former-household/collector.mjs';
import {matchFormerHouseholdExport,CATEGORY} from '../tests/subscriptions/staging-export/former-household/hosted-model.mjs';
import {matchCommunityExport} from '../tests/subscriptions/staging-export/community/hosted-model.mjs';
import {transport,formerHouseholdClient,inspectBearer,reasonOf,RPC,PRIVATE_PROBE,ROLE_RPC} from '../tests/subscriptions/staging-export/former-household/transport.mjs';
import {SOURCE_FILES as V6_FILES} from './run-staging-community-ci.mjs';
export const REPOSITORY='rodriguezdiego326-max/the-way-app',BRANCH='refs/heads/codex/a17-former-household-export-v7',WORKFLOW='.github/workflows/validate-solapath.yml';
export const INSTALLATION='tests/subscriptions/evidence/A17-FORMER-HOUSEHOLD-CLIENT-PLAN-2026-12-13.json';
export const BASELINE='tests/subscriptions/evidence/A17-COMMUNITY-PREINSTALL-BASELINE-2026-12-12.json';
export const PASSWORD_ENV=Object.fromEntries(LABELS.map(a=>[a,'SOLAPATH_STAGING_A17_PASSWORD_'+a]));
export const FIXTURE_ENV='SOLAPATH_STAGING_A17_FIXTURE',PREFLIGHT_ENV='SOLAPATH_A17_FORMER_HOUSEHOLD_PREFLIGHT_JSON';
export const SOURCE_FILES=[...new Set([...V6_FILES,'src/lib/dataExportFormerHousehold.ts',
 'scripts/assemble-staging-former-household-export.mjs','scripts/prepare-staging-former-household-hosted.mjs','scripts/run-staging-former-household-ci.mjs',
 'tests/subscriptions/staging-export/former-household/projection.mjs','tests/subscriptions/staging-export/former-household/hosted-model.mjs',
 'tests/subscriptions/staging-export/former-household/collector.mjs','tests/subscriptions/staging-export/former-household/transport.mjs',
 'tests/subscriptions/staging-export/former-household/projection-contract.json'])];
export const sourceIdentity=()=>Object.fromEntries(SOURCE_FILES.map(p=>[p,hash(read(p))]));
export const CASES=['anonymous_former_household_denied',...LABELS.flatMap(a=>[a+'_issued_bearer',a+'_export_exact_69',a+'_v6_unchanged',...(a==='A'?['A_former_household_over_1000']:[]),a+'_inactive_role_no_authority',a+'_private_former_household_schema_denied',...LABELS.filter(b=>b!==a).map(b=>a+'_'+b+'_argument_denied'),a+'_local_signout',a+'_revoked_bearer_denied'])];
const git=args=>execFileSync('git',args,{cwd:ROOT,encoding:'utf8',env:{PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}}).trim();
const parse=(text,max)=>{requireThat(typeof text==='string'&&Buffer.byteLength(text)<=max);return strictJson(text);};
export function consumeSecrets(env){
 const fixture=env[FIXTURE_ENV],passwords=Object.fromEntries(LABELS.map(a=>[a,env[PASSWORD_ENV[a]]]));
 delete env[FIXTURE_ENV];delete env.SOLAPATH_STAGING_EXPORT_CONFIG_JSON;for(const k of Object.values(PASSWORD_ENV))delete env[k];return{fixture,passwords};
}
export function validateExecution(env,event,source,clean){
 requireThat(SHA.test(source)&&clean===true&&env.GITHUB_ACTIONS==='true'&&env.CI==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
  env.GITHUB_REPOSITORY===REPOSITORY&&env.GITHUB_REF===BRANCH&&env.GITHUB_REF_TYPE==='branch'&&env.GITHUB_JOB==='former-household-export'&&
  env.GITHUB_SHA===source&&env.GITHUB_WORKFLOW_SHA===source&&env.GITHUB_WORKFLOW_REF===REPOSITORY+'/'+WORKFLOW+'@'+BRANCH&&
  env.GITHUB_RUN_ATTEMPT==='1'&&/^[1-9]\d{0,19}$/.test(env.GITHUB_RUN_ID??'')&&env.RUNNER_ENVIRONMENT==='github-hosted'&&env.RUNNER_OS==='Linux'&&env.RUNNER_ARCH==='X64'&&
  !['1','true'].includes(env.RUNNER_DEBUG)&&!['1','true'].includes(env.ACTIONS_STEP_DEBUG)&&!['1','true'].includes(env.ACTIONS_RUNNER_DEBUG)&&
  env.SOLAPATH_RUN_FORMER_HOUSEHOLD_EXPORT==='true'&&env.SOLAPATH_A17_REVIEWED_SHA===source&&env.SOLAPATH_A17_ALLOW_LIVE==='I_APPROVE_STAGING_FORMER_HOUSEHOLD_EXPORT_CHECKS','prerequisite_failed');
 requireThat(event?.repository?.full_name===REPOSITORY&&[BRANCH,BRANCH.slice(11)].includes(event.ref)&&exact(event.inputs,['run_billing_export','reviewed_sha','preflight_json'])&&
  [true,'true'].includes(event.inputs.run_billing_export)&&event.inputs.reviewed_sha===source&&event.inputs.preflight_json===env[PREFLIGHT_ENV],'prerequisite_failed');
}
export async function runCi({env=process.env,now=Date.now,fetchImpl=fetch,currentCommit=()=>git(['rev-parse','HEAD']),workingTreeClean=()=>git(['status','--porcelain'])==='',
 readEvent=()=>parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'),65536),readInstallation=()=>JSON.parse(read(INSTALLATION)),readBaseline=()=>JSON.parse(read(BASELINE)),fixtureOptions={}}={}){
 const secrets=consumeSecrets(env),channel=transport({fetchImpl,now}),sessions={};
 const r={schemaVersion:7,kind:'a17_former_household_manual_ci',projectRef:PROJECT,status:'blocked',sourceCommit:null,runId:null,startedAtUtc:new Date(now()).toISOString(),completedAtUtc:null,
  installationSha256:null,code:null,cases:[],counts:null,genuineAuthEvidence:'not_established',independentInventoryRequired:true,fullA17Pass:false,deviceQualified:false,productionReleaseReady:false};
 const check=async(name,fn)=>{requireThat(CASES.includes(name)&&!r.cases.some(c=>c.name===name));try{await fn();r.cases.push({name,pass:true,reason:'matched'});return true;}catch(e){r.cases.push({name,pass:false,reason:reasonOf(e)});return false;}};
 try{
  const source=currentCommit();validateExecution(env,readEvent(),source,workingTreeClean());r.sourceCommit=source;r.runId=env.GITHUB_RUN_ID;
  const record=readInstallation(),baseline=readBaseline(),input=parse(secrets.fixture,4096),packet=buildFormerHouseholdHostedPacket(input,baseline,source,fixtureOptions);
  requireThat(record.schemaVersion===7&&record.projectRef===PROJECT&&record.status==='SCHEMA_AND_FIXTURE_VERIFIED_CLIENT_NOT_RUN'&&record.fullA17Pass===false&&isDeepStrictEqual(record.sourceIdentity,sourceIdentity()),'source_changed');
  for(const k of ['inputSha256','baselineSha256','schemaSqlSha256','applySqlSha256','verifySqlSha256','cleanupSqlSha256','expectedSha256'])requireThat(record.packetReview[k]===packet.manifest[k],'source_changed');
  r.installationSha256=hash(JSON.stringify(record));
  const p=parse(env[PREFLIGHT_ENV],4096),keys=['checkedAt','installationSha256','apiSchemas','maxRows','fixtureValuesVerified','controlsDisabled','securityNotificationsOff','authHooksAbsent','users','sessions','refreshTokenRows','mfaFactors','activeAppAdmins','inactiveAppRoles','activeAdultEligibility'];
  requireThat(exact(p,keys)&&p.installationSha256===r.installationSha256&&typeof p.checkedAt==='string'&&new Date(p.checkedAt).toISOString()===p.checkedAt&&Date.parse(p.checkedAt)<=now()&&now()-Date.parse(p.checkedAt)<=15*60000&&
   isDeepStrictEqual([...p.apiSchemas].sort(),['graphql_public','public'])&&p.maxRows===1000&&['fixtureValuesVerified','controlsDisabled','securityNotificationsOff','authHooksAbsent'].every(k=>p[k]===true)&&p.users===3&&p.inactiveAppRoles===2&&['sessions','refreshTokenRows','mfaFactors','activeAppAdmins','activeAdultEligibility'].every(k=>p[k]===0),'prerequisite_failed');
  for(const a of LABELS)requireThat(typeof secrets.passwords[a]==='string'&&secrets.passwords[a].length>=20&&secrets.passwords[a].length<=256&&!/[\r\n\0]/.test(secrets.passwords[a])&&!/^(REPLACE_|PASTE_|ENTER_YOUR_)/.test(secrets.passwords[a]),'configuration_invalid');
  requireThat(new Set(Object.values(secrets.passwords)).size===3);secrets.fixture=undefined;
  await check('anonymous_former_household_denied',async()=>{const v=await channel.formerHousehold();requireThat([401,403].includes(v.status)&&v.body?.code==='42501','expected_records_mismatch');});
  for(const a of LABELS){
   const ok=await check(a+'_issued_bearer',async()=>{
    const v=await channel.request('/auth/v1/token?grant_type=password','POST',{email:EMAILS[a],password:secrets.passwords[a]});secrets.passwords[a]=undefined;
    requireThat(v.status===200,'identity_mismatch');
    const ctx={id:input.actorIds[a],email:EMAILS[a],token:v.body?.access_token};inspectBearer(ctx.token,ctx.id,now());sessions[a]=ctx;
    requireThat(v.body?.user?.id===ctx.id&&v.body.token_type==='bearer','identity_mismatch');await formerHouseholdClient(channel,ctx).auth.getUser();
   });
   if(!ok)continue;
   const ctx=sessions[a];let value;
   await check(a+'_export_exact_69',async()=>{value=await collectorFor(formerHouseholdClient(channel,ctx))(ctx.id);requireThat(matchFormerHouseholdExport(value,packet.expected[a],now())===packet.manifest.counts[a],'expected_records_mismatch');});
   await check(a+'_v6_unchanged',async()=>{
    requireThat(value,'expected_records_mismatch');const prior={...value,export_manifest:{...value.export_manifest,schema_version:6,table_counts:{...value.export_manifest.table_counts}}};
    delete prior[CATEGORY];delete prior.export_manifest.table_counts[CATEGORY];delete prior.export_manifest.former_household_scope;
    matchCommunityExport(prior,packet.priorExpected[a],now());
   });
   if(a==='A')await check('A_former_household_over_1000',async()=>{requireThat(value?.former_household_invitation_history?.length===1011&&value?.community_circles?.length===1005&&value?.billing_daily_usage?.length===1005&&value?.push_devices?.length===1005&&value?.memories?.length===1005,'expected_records_mismatch');});
   value=undefined;
   await check(a+'_inactive_role_no_authority',async()=>{const v=await channel.formerHousehold(ROLE_RPC,'POST',{},ctx);requireThat(v.status===200&&v.body===null,'expected_records_mismatch');});
   await check(a+'_private_former_household_schema_denied',async()=>{const v=await channel.formerHousehold(PRIVATE_PROBE,'POST',{},ctx);requireThat(v.status===406&&v.body?.code==='PGRST106','expected_records_mismatch');});
   for(const b of LABELS.filter(x=>x!==a))await check(a+'_'+b+'_argument_denied',async()=>{const v=await channel.formerHousehold(RPC,'POST',{p_profile_id:input.actorIds[b]},ctx);requireThat(v.status===404&&v.body?.code==='PGRST202','expected_records_mismatch');});
  }
 }catch(e){r.code=reasonOf(e);}
 finally{
  secrets.fixture=undefined;secrets.passwords={};
  for(const a of LABELS)if(sessions[a]){
   const ctx=sessions[a],loggedOut=await check(a+'_local_signout',async()=>{const v=await channel.request('/auth/v1/logout?scope=local','POST',undefined,ctx);requireThat(v.status===204,'response_invalid');});
   if(loggedOut)await check(a+'_revoked_bearer_denied',async()=>{const v=await channel.formerHousehold(RPC,'POST',{},ctx);requireThat([401,403].includes(v.status)&&v.body?.code==='42501','expected_records_mismatch');});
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
 requireThat(r.schemaVersion===7&&r.kind==='a17_former_household_manual_ci'&&r.projectRef===PROJECT&&['blocked','client_checks_passed'].includes(r.status)&&r.independentInventoryRequired===true&&[r.fullA17Pass,r.deviceQualified,r.productionReleaseReady].every(x=>x===false));
 requireThat(r.code===null||reasonOf({code:r.code})===r.code);
 for(const t of [r.startedAtUtc,r.completedAtUtc])requireThat(typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t);
 requireThat(Date.parse(r.completedAtUtc)>=Date.parse(r.startedAtUtc)&&(r.sourceCommit===null||SHA.test(r.sourceCommit))&&(r.runId===null||/^[1-9]\d{0,19}$/.test(r.runId))&&(r.installationSha256===null||/^[a-f0-9]{64}$/.test(r.installationSha256)));
 requireThat(Array.isArray(r.cases)&&r.cases.length===CASES.length&&r.cases.every((c,i)=>exact(c,['name','pass','reason'])&&c.name===CASES[i]&&typeof c.pass==='boolean'&&(c.pass?c.reason==='matched':c.reason==='not_run'||reasonOf({code:c.reason})===c.reason)));
 requireThat(exact(r.counts,['requests','passwordSignins','authReads','tableReads','localSignouts','refreshRequests','privilegedRequests','pushRequests','billingRequests','communityRequests','formerHouseholdRequests'])&&Object.values(r.counts).every(n=>Number.isSafeInteger(n)&&n>=0&&n<=670)&&r.counts.passwordSignins<=3&&r.counts.localSignouts<=3&&r.counts.pushRequests<=40&&r.counts.communityRequests<=30&&r.counts.formerHouseholdRequests<=30&&r.counts.billingRequests<=30&&r.counts.refreshRequests===0&&r.counts.privilegedRequests===0);
 requireThat(r.counts.requests===r.counts.passwordSignins+r.counts.authReads+r.counts.tableReads+r.counts.localSignouts+r.counts.pushRequests+r.counts.billingRequests+r.counts.communityRequests+r.counts.formerHouseholdRequests);
 const pass=r.code===null&&r.cases.every(c=>c.pass);requireThat((r.status==='client_checks_passed')===pass&&r.genuineAuthEvidence===(pass?'provider_issued_and_auth_accepted':'not_established')&&(!pass||(r.counts.passwordSignins===3&&r.counts.localSignouts===3&&r.counts.pushRequests===3&&r.counts.billingRequests===3&&r.counts.communityRequests===3&&r.counts.formerHouseholdRequests===19&&SHA.test(r.sourceCommit)&&/^[a-f0-9]{64}$/.test(r.installationSha256))));
 return {status:r.status,checks:CASES.length,passed:r.cases.filter(c=>c.pass).length,fullA17Pass:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{requireThat(process.argv.length===2);const root=realpathSync(process.env.RUNNER_TEMP),rel=relative(realpathSync(ROOT),root);requireThat(rel==='..'||rel.startsWith('..'+sep));
  const dir=resolve(root,'solapath-staging-a17-former-household-evidence');mkdirSync(dir,{mode:0o700});
  const r=await runCi();const summary=validateReceipt(r);writeFileSync(dir+'/receipt.json',JSON.stringify(r,null,2)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify(summary));if(summary.status!=='client_checks_passed')process.exitCode=1;
 }catch{consumeSecrets(process.env);console.error('a17_former_household_ci_blocked');process.exitCode=1;}
}
