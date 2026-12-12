// Manual, exact-source staging execution. Secrets exist in this process only.
// No secret files, command arguments, SQL, seed application, refresh or checkout.
import {execFileSync} from 'node:child_process';
import {mkdirSync,realpathSync,openSync,closeSync,writeFileSync,constants} from 'node:fs';
import {resolve,relative,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readExportFile} from './check-staging-export-file.mjs';
import {outsideDirectory,canonicalJson} from './prepare-staging-export-hosted.mjs';
import {qualify,validateConfig,validateReceipt,CASES} from './run-staging-personal-hosted.mjs';
import {ROOT,PROJECT,LABELS,EMAILS,SHA,exact,requireThat} from '../tests/subscriptions/staging-export/hosted/model.mjs';
import {strictJson} from '../tests/subscriptions/staging-export/hosted/json.mjs';
import {reasonOf} from '../tests/subscriptions/staging-export/personal/transport.mjs';
import {REPOSITORY,BRANCH,WORKFLOW,installedPersonalRecord,installedBaseline,installationDigest,validatePersonalInstalled,validateExecution} from '../tests/subscriptions/staging-export/personal/execution-context.mjs';
import {buildPersonalHostedPacket} from './prepare-staging-personal-hosted.mjs';
export const PASSWORD_ENV=Object.fromEntries(LABELS.map(a=>[a,'SOLAPATH_STAGING_A17_PASSWORD_'+a]));
export const FIXTURE_ENV='SOLAPATH_STAGING_A17_FIXTURE';
export const PREFLIGHT_ENV='SOLAPATH_A17_PREFLIGHT_JSON';
const coreFields=['checkedAt','apiSchemas','maxRows','fixtureValuesVerified','controlsDisabled','securityNotificationsOff','authHooksAbsent'];
const counts={users:3,confirmedPreviouslySignedInUsers:3,emailIdentities:3,sessions:0,refreshTokenRows:0,mfaFactors:0,appAdmins:0,adultEligibility:0};
const git=args=>execFileSync('git',args,{cwd:ROOT,encoding:'utf8',env:{PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}}).trim();
const boundedJson=(raw,max)=>{requireThat(typeof raw==='string'&&Buffer.byteLength(raw)<=max);return strictJson(raw);};
export function consumeSecrets(env){
  const fixture=env[FIXTURE_ENV],passwords=Object.fromEntries(LABELS.map(a=>[a,env[PASSWORD_ENV[a]]]));
  delete env[FIXTURE_ENV];for(const name of Object.values(PASSWORD_ENV))delete env[name];
  // A previous local-run config cannot accidentally reach a child process.
  delete env.SOLAPATH_STAGING_EXPORT_CONFIG_JSON;
  return {fixture,passwords};
}
export function validateDispatch(event,env,source){
  const yes=x=>x===true||x==='true',no=x=>x===false||x==='false';
  requireThat(event?.repository?.full_name===REPOSITORY&&[BRANCH,BRANCH.slice('refs/heads/'.length)].includes(event.ref)&&
    yes(event.inputs?.run_staging_a17_personal)&&no(event.inputs?.run_staging_a17)&&no(event.inputs?.run_staging_a14)&&no(event.inputs?.run_staging_expiry)&&
    event.inputs?.a17_reviewed_sha===source&&event.inputs?.a17_preflight_json===env[PREFLIGHT_ENV],'prerequisite_failed');
}
export function prepareCiInput(secrets,preflightRaw,source,now,{record=installedPersonalRecord(),baseline=installedBaseline(),digest=installationDigest(),originalRecord}={}){
  const input=boundedJson(secrets.fixture,4096),packet=buildPersonalHostedPacket(input,baseline,source,{record:originalRecord});
  validatePersonalInstalled(packet,record);
  const preflight=boundedJson(preflightRaw,4096);
  requireThat(exact(preflight,[...coreFields,...Object.keys(counts),'fixtureRecordSha256'])&&
    preflight.fixtureRecordSha256===digest&&Object.entries(counts).every(([k,v])=>preflight[k]===v),'prerequisite_failed');
  requireThat(typeof preflight.checkedAt==='string'&&Number.isFinite(Date.parse(preflight.checkedAt))&&
    new Date(preflight.checkedAt).toISOString()===preflight.checkedAt,'prerequisite_failed');
  requireThat(exact(secrets.passwords,LABELS));
  const accounts=Object.fromEntries(LABELS.map(a=>{
    const password=secrets.passwords[a];
    requireThat(typeof password==='string'&&password.length>=20&&password.length<=256&&
      !/[\r\n\0]/.test(password)&&!/^(?:REPLACE_|PASTE_|ENTER_YOUR_)/.test(password),'configuration_invalid');
    return [a,{email:EMAILS[a],password}];
  }));
  const config={projectRef:PROJECT,preflight:Object.fromEntries(coreFields.map(k=>[k,preflight[k]])),accounts};
  const raw=JSON.stringify(config,null,2)+'\n';validateConfig(raw,packet.manifest,now);
  return {manifest:packet.manifest,raw,preflightAt:preflight.checkedAt};
}
export async function runCi({env=process.env,now=Date.now,fetchImpl=fetch,
  currentCommit=()=>git(['rev-parse','HEAD']),workingTreeClean=()=>git(['status','--porcelain'])==='',
  readEvent=()=>boundedJson(readExportFile(env.GITHUB_EVENT_PATH),65536),readInstallation=installedPersonalRecord,readBaseline=installedBaseline,readDigest=installationDigest,originalRecord}={}){
  const secrets=consumeSecrets(env);
  const receipt={schemaVersion:3,kind:'a17_personal_manual_ci',projectRef:PROJECT,status:'blocked',code:null,
    startedAtUtc:new Date(now()).toISOString(),completedAtUtc:null,execution:null,preflightAtUtc:null,
    fixtureRecordSha256:null,qualification:null,independentInventoryRequired:true,
    fullA17Pass:false,fullStageAQualified:false,deviceQualified:false,productionReleaseReady:false};
  try{
    const source=currentCommit();validateExecution(env,source,workingTreeClean());
    validateDispatch(readEvent(),env,source);
    receipt.execution={repository:REPOSITORY,workflow:WORKFLOW,ref:BRANCH,job:'manual-a17-personal',runId:env.GITHUB_RUN_ID,runAttempt:1,sourceCommit:source};
    const record=readInstallation(),baseline=readBaseline(),digest=readDigest();
    const prepared=prepareCiInput(secrets,env[PREFLIGHT_ENV],source,now(),{record,baseline,digest,originalRecord});
    receipt.fixtureRecordSha256=digest;
    receipt.preflightAtUtc=prepared.preflightAt;
    secrets.fixture=undefined;secrets.passwords={};
    const childEnv={...env,SOLAPATH_STAGING_EXPORT_CONFIG_JSON:prepared.raw};prepared.raw=undefined;
    receipt.qualification=await qualify({manifest:prepared.manifest,env:childEnv,now,fetchImpl,currentCommit,
      workingTreeClean,readInstallation:()=>record,readBaseline:()=>baseline,originalRecord});
    const result=validateReceipt(receipt.qualification);receipt.status=result.status;
  }catch(e){receipt.code=reasonOf(e);}
  finally{secrets.fixture=undefined;secrets.passwords={};receipt.completedAtUtc=new Date(now()).toISOString();}
  return receipt;
}
export function validateCiReceipt(r,{expectedInstallationDigest}={}){
  if(r?.fixtureRecordSha256!==null)requireThat(r.fixtureRecordSha256===(expectedInstallationDigest??installationDigest()),'source_changed');
  requireThat(exact(r,['schemaVersion','kind','projectRef','status','code','startedAtUtc','completedAtUtc','execution','preflightAtUtc',
    'fixtureRecordSha256','qualification','independentInventoryRequired','fullA17Pass','fullStageAQualified','deviceQualified','productionReleaseReady']));
  requireThat(r.schemaVersion===3&&r.kind==='a17_personal_manual_ci'&&r.projectRef===PROJECT&&(r.fixtureRecordSha256===null||/^[a-f0-9]{64}$/.test(r.fixtureRecordSha256))&&
    ['blocked','client_checks_passed'].includes(r.status)&&r.independentInventoryRequired===true&&
    [r.fullA17Pass,r.fullStageAQualified,r.deviceQualified,r.productionReleaseReady].every(x=>x===false));
  const time=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
  requireThat(time(r.startedAtUtc)&&time(r.completedAtUtc)&&Date.parse(r.completedAtUtc)>=Date.parse(r.startedAtUtc));
  requireThat(r.code===null||reasonOf({code:r.code})===r.code);
  if(r.execution!==null){const e=r.execution;requireThat(exact(e,['repository','workflow','ref','job','runId','runAttempt','sourceCommit'])&&
    e.repository===REPOSITORY&&e.workflow===WORKFLOW&&e.ref===BRANCH&&e.job==='manual-a17-personal'&&e.runAttempt===1&&SHA.test(e.sourceCommit)&&/^[1-9]\d{0,19}$/.test(e.runId));}
  if(r.preflightAtUtc!==null)requireThat(time(r.preflightAtUtc)&&r.execution!==null&&
    Date.parse(r.preflightAtUtc)<=Date.parse(r.startedAtUtc)&&Date.parse(r.startedAtUtc)-Date.parse(r.preflightAtUtc)<=15*60000);
  let result;
  if(r.qualification!==null){requireThat(r.execution!==null&&r.preflightAtUtc!==null);result=validateReceipt(r.qualification);
    requireThat(r.qualification.sourceCommit===r.execution.sourceCommit||
      (r.qualification.sourceCommit===null&&r.qualification.status==='blocked'&&r.qualification.counts.requests===0));}
  const pass=r.code===null&&result?.status==='client_checks_passed';
  requireThat((r.status==='client_checks_passed')===pass&&(!pass||(r.execution!==null&&r.fixtureRecordSha256!==null)));
  requireThat(r.qualification!==null||r.code!==null);
  return {status:r.status,checks:result?.checks??CASES.length,passed:result?.passed??0,fullA17Pass:false};
}
export function reserveCiReceipt(temp){
  const base=outsideDirectory(temp);requireThat(realpathSync(temp)===resolve(temp));
  const dir=resolve(base,'solapath-staging-a17-personal-evidence');
  requireThat(relative(base,dir)==='solapath-staging-a17-personal-evidence'&&!relative(base,dir).startsWith('..'+sep));
  mkdirSync(dir,{mode:0o700});outsideDirectory(dir);
  return openSync(resolve(dir,'receipt.json'),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|(constants.O_NOFOLLOW??0),0o600);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  let fd;
  try{requireThat(process.argv.length===2);fd=reserveCiReceipt(process.env.RUNNER_TEMP);
    const receipt=await runCi();const summary=validateCiReceipt(receipt);writeFileSync(fd,JSON.stringify(receipt,null,2)+'\n');
    console.log(JSON.stringify(summary));if(summary.status!=='client_checks_passed')process.exitCode=1;
  }catch{consumeSecrets(process.env);console.error('a17_personal_ci_qualification_blocked');process.exitCode=1;}finally{if(fd!==undefined)closeSync(fd);}
}
export function checkCiReceiptText(raw){return validateCiReceipt(canonicalJson(raw));}
