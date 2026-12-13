import {buildFormerHouseholdFixture} from '../tests/subscriptions/staging-export/former-household/hosted-model.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {runQualification} from '../tests/subscriptions/communication-preferences/combined-runner.mjs';
export const REPO='rodriguezdiego326-max/the-way-app',BRANCH='refs/heads/codex/a17-communication-preference-export',WORKFLOW='.github/workflows/validate-solapath.yml';
const fail=()=>{throw Error('preference_ci_blocked');};
export function validateExecution(env,event,source,clean) {
 if(!/^[a-f0-9]{40}$/.test(source)||!clean||env.GITHUB_ACTIONS!=='true'||env.CI!=='true'
 ||env.GITHUB_EVENT_NAME!=='workflow_dispatch'||env.GITHUB_REPOSITORY!==REPO||env.GITHUB_REF!==BRANCH
 ||env.GITHUB_REF_TYPE!=='branch'||env.GITHUB_JOB!=='preference-export'||env.GITHUB_SHA!==source||env.GITHUB_WORKFLOW_SHA!==source
 ||env.GITHUB_WORKFLOW_REF!==REPO+'/'+WORKFLOW+'@'+BRANCH||env.GITHUB_RUN_ATTEMPT!=='1'
 ||! /^[1-9]\d{0,19}$/.test(env.GITHUB_RUN_ID??'')||env.RUNNER_ENVIRONMENT!=='github-hosted'||env.RUNNER_OS!=='Linux'||env.RUNNER_ARCH!=='X64'
 ||[env.RUNNER_DEBUG,env.ACTIONS_STEP_DEBUG,env.ACTIONS_RUNNER_DEBUG].some(x=>['1','true'].includes(x))
 ||env.SOLAPATH_A17_REVIEWED_SHA!==source||env.SOLAPATH_RUN_PREFERENCE_EXPORT!=='true'
 ||env.SOLAPATH_A17_ALLOW_LIVE!=='STAGING_PREFERENCE_QUALIFICATION'
 ||event?.repository?.full_name!==REPO||![BRANCH,BRANCH.slice(11)].includes(event.ref)
 ||event.inputs?.reviewed_sha!==source||![true,'true'].includes(event.inputs?.run_billing_export)
 ||event.inputs?.preflight_json!==env.SOLAPATH_A17_PREFERENCE_PREFLIGHT_JSON)fail();
}
export async function main(env=process.env) {
 const secrets={fixture:env.SOLAPATH_STAGING_A17_FIXTURE,passwords:{}};
 delete env.SOLAPATH_STAGING_A17_FIXTURE;
 for(const a of ['A','B','C']) {const k='SOLAPATH_STAGING_A17_PASSWORD_'+a;secrets.passwords[a]=env[k];delete env[k];}
 let receipt={status:'blocked',hostedAuthEstablished:false,independentPostcheckRequired:true};
 try {
 const git=args=>execFileSync('git',args,{encoding:'utf8',env:{PATH:env.PATH,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}}).trim();
 const source=git(['rev-parse','HEAD']);const event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
 validateExecution(env,event,source,git(['status','--porcelain'])==='');
 const installation=JSON.parse(readFileSync('tests/subscriptions/communication-preferences/installation.json','utf8'));
 const preflight=JSON.parse(env.SOLAPATH_A17_PREFERENCE_PREFLIGHT_JSON);
 if(installation.status!=='INDEPENDENTLY_VERIFIED'||installation.projectRef!=='axlfbhiedcrefyffmfvs'
 ||preflight.installationSha256!==createHash('sha256').update(JSON.stringify(installation)).digest('hex'))fail();
 const input=JSON.parse(secrets.fixture);secrets.fixture=undefined;
 const accounts=Object.fromEntries(['A','B','C'].map(a=>[a,{id:input.actorIds[a],email:`solapath-qualification-v2-a17-${a.toLowerCase()}@example.invalid`,password:secrets.passwords[a]}]));
 const expectedRecords=buildFormerHouseholdFixture(input,JSON.parse(readFileSync('tests/subscriptions/evidence/A17-COMMUNITY-PREINSTALL-BASELINE-2026-12-12.json','utf8'))).expected;
 const formerInstallation=JSON.parse(readFileSync('tests/subscriptions/evidence/A17-FORMER-HOUSEHOLD-CLIENT-PLAN-2026-12-13.json','utf8'));
 if(createHash('sha256').update(JSON.stringify(expectedRecords)).digest('hex')!==formerInstallation.packetReview.expectedSha256)fail();
 receipt=await runQualification({expectedRecords,config:{projectRef:installation.projectRef,installationVerified:true,packetSha256:installation.packetSha256,sourceCommit:source,reviewedCommit:source,branch:BRANCH.slice(11),allowLive:env.SOLAPATH_A17_ALLOW_LIVE,checkedAt:preflight.checkedAt,sessions:preflight.sessions},accounts});
 for(const a of ['A','B','C'])accounts[a].password=undefined;
 receipt.runId=env.GITHUB_RUN_ID;
 if(receipt.status==='client_checks_passed_postcheck_pending')receipt.hostedAuthEstablished=true;
 } catch {receipt.status='blocked_or_failed';}
 finally {secrets.fixture=undefined;for(const a of ['A','B','C'])secrets.passwords[a]=undefined;}
 const dir=resolve(env.RUNNER_TEMP??'.','solapath-staging-preference-evidence');mkdirSync(dir,{recursive:true,mode:0o700});
 writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n',{mode:0o600});
 process.stdout.write(JSON.stringify({status:receipt.status,cases:receipt.cases?.length??0})+'\n');
 return receipt.status==='client_checks_passed_postcheck_pending'?0:1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)process.exitCode=await main();
