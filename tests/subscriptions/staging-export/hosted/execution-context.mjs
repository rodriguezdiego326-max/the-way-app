// Explicit execution boundaries. Local invocation never opts itself into CI.
import {PROJECT,SHA,read,hash,requireThat} from './model.mjs';
export const REPOSITORY='rodriguezdiego326-max/the-way-app';
export const BRANCH='refs/heads/codex/staging-v2-security';
export const WORKFLOW='.github/workflows/staging-expired-token.yml';
export const INSTALLATION_PATH='tests/subscriptions/evidence/A17-FIXTURE-INSTALLATION-2026-12-11.json';
export const INSTALLATION_SHA256='67ad8e30aa49db3d329a930ddc73d0190d8187798c0a142bda576b2943b7dd34';
export function installedRecord(){
  const raw=read(INSTALLATION_PATH);requireThat(hash(raw)===INSTALLATION_SHA256,'source_changed');
  const r=JSON.parse(raw);requireThat(r.projectRef===PROJECT&&r.status==='FIXTURES_INSTALLED_CLIENT_NOT_RUN','source_changed');return r;
}
export function validateInstalledPacket(manifest,record=installedRecord()){
  requireThat(manifest.projectRef===PROJECT&&manifest.input.nonce===record.fixtureNonce&&
    ['seedSqlSha256','verifySqlSha256','expectedSha256'].every(k=>manifest[k]===record.packetReview[k]),'source_changed');
}
export function validateExecution(env,source,clean,mode='local'){
  requireThat(SHA.test(source)&&env.SOLAPATH_A17_REVIEWED_SHA===source&&clean===true&&
    env.SOLAPATH_A17_ALLOW_LIVE==='I_APPROVE_STAGING_EXPORT_CLIENT_CHECKS','prerequisite_failed');
  if(mode==='local'){requireThat(env.GITHUB_ACTIONS!=='true','prerequisite_failed');return;}
  requireThat(mode==='approved_ci'&&env.GITHUB_ACTIONS==='true'&&env.CI==='true'&&
    env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_REPOSITORY===REPOSITORY&&
    env.GITHUB_REF===BRANCH&&env.GITHUB_REF_TYPE==='branch'&&env.GITHUB_JOB==='manual-a17'&&
    env.GITHUB_SHA===source&&env.GITHUB_WORKFLOW_SHA===source&&
    env.GITHUB_WORKFLOW_REF===REPOSITORY+'/'+WORKFLOW+'@'+BRANCH&&
    env.GITHUB_RUN_ATTEMPT==='1'&&/^[1-9]\d{0,19}$/.test(env.GITHUB_RUN_ID??'')&&
    env.SOLAPATH_RUN_A17==='true'&&env.SOLAPATH_RUN_A14==='false'&&env.SOLAPATH_RUN_EXPIRY==='false'&&
    env.RUNNER_ENVIRONMENT==='github-hosted'&&env.RUNNER_OS==='Linux'&&env.RUNNER_ARCH==='X64'&&
    !['1','true'].includes(env.RUNNER_DEBUG)&&!['1','true'].includes(env.ACTIONS_STEP_DEBUG)&&
    !['1','true'].includes(env.ACTIONS_RUNNER_DEBUG),'prerequisite_failed');
}
