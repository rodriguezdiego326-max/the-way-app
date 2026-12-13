import {test} from 'node:test';import assert from 'node:assert/strict';
import {validateExecution,REPO,BRANCH,WORKFLOW} from '../../../scripts/run-staging-email-history-ci.mjs';
const source='a'.repeat(40),env={GITHUB_ACTIONS:'true',CI:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:REPO,GITHUB_REF:BRANCH,GITHUB_REF_TYPE:'branch',GITHUB_JOB:'email-history-export',GITHUB_SHA:source,GITHUB_WORKFLOW_SHA:source,GITHUB_WORKFLOW_REF:REPO+'/'+WORKFLOW+'@'+BRANCH,GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'123',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Linux',RUNNER_ARCH:'X64',SOLAPATH_A17_REVIEWED_SHA:source,SOLAPATH_RUN_EMAIL_HISTORY_EXPORT:'true',SOLAPATH_A17_ALLOW_LIVE:'STAGING_EMAIL_HISTORY_QUALIFICATION',SOLAPATH_A17_EMAIL_HISTORY_PREFLIGHT_JSON:'{}'};
const event={repository:{full_name:REPO},ref:BRANCH,inputs:{reviewed_sha:source,run_billing_export:true,preflight_json:'{}'}};
test('exact protected CI context accepted; dirty, foreign, debug and retry contexts denied',()=>{
 validateExecution(env,event,source,true);
 for(const patch of [{GITHUB_REPOSITORY:'other/repo'},{GITHUB_REF:'refs/heads/main'},{GITHUB_SHA:'b'.repeat(40)},{GITHUB_RUN_ATTEMPT:'2'},{RUNNER_ENVIRONMENT:'self-hosted'},{RUNNER_DEBUG:'1'},{SOLAPATH_A17_ALLOW_LIVE:''}])assert.throws(()=>validateExecution({...env,...patch},event,source,true));
 assert.throws(()=>validateExecution(env,event,source,false));assert.throws(()=>validateExecution(env,{...event,inputs:{...event.inputs,reviewed_sha:'b'.repeat(40)}},source,true));
});
test('hosted workflow binds only reviewed email branch, serial Auth scope and sanitized receipt',async()=>{
 const {readFileSync}=await import('node:fs');const {createRequire}=await import('node:module');const require=createRequire(import.meta.url);
 const yaml=createRequire(require.resolve('eslint/package.json'))('js-yaml');
 const wf=yaml.load(readFileSync('.github/workflows/validate-solapath.yml','utf8'));
 assert.deepEqual(wf.permissions,{contents:'read'});
 for(const id of ['email-history-offline','email-history-export']){
  const job=wf.jobs[id];assert.ok(job.if.includes("github.ref == '"+BRANCH+"'"));assert.ok(job.if.includes('inputs.reviewed_sha == github.sha'));assert.ok(job.if.includes('github.run_attempt == 1'));
  assert.equal(job.steps[0].with.ref,'${{ github.sha }}');assert.equal(job.steps[0].with['persist-credentials'],false);
 }
 const job=wf.jobs['email-history-export'];assert.equal(job.needs,'email-history-offline');assert.equal(job.concurrency.group,'solapath-staging-auth-axlfbhiedcrefyffmfvs');assert.equal(job.concurrency['cancel-in-progress'],false);
 const run=job.steps.find(s=>s.env?.SOLAPATH_RUN_EMAIL_HISTORY_EXPORT);assert.ok(run.run.includes('set +x'));assert.ok(run.run.includes('node scripts/run-staging-email-history-ci.mjs'));
 const artifact=job.steps.find(s=>s.uses?.startsWith('actions/upload-artifact@'));assert.equal(artifact.with.path,'${{ runner.temp }}/solapath-staging-email-history-evidence/receipt.json');assert.equal(artifact.with['if-no-files-found'],'error');
});
