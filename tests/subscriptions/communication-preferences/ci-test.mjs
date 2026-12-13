import {test} from 'node:test';import assert from 'node:assert/strict';
import {validateExecution,REPO,BRANCH,WORKFLOW} from '../../../scripts/run-staging-preferences-ci.mjs';
const source='a'.repeat(40),env={GITHUB_ACTIONS:'true',CI:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:REPO,GITHUB_REF:BRANCH,GITHUB_REF_TYPE:'branch',GITHUB_JOB:'preference-export',GITHUB_SHA:source,GITHUB_WORKFLOW_SHA:source,GITHUB_WORKFLOW_REF:REPO+'/'+WORKFLOW+'@'+BRANCH,GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'123',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Linux',RUNNER_ARCH:'X64',SOLAPATH_A17_REVIEWED_SHA:source,SOLAPATH_RUN_PREFERENCE_EXPORT:'true',SOLAPATH_A17_ALLOW_LIVE:'STAGING_PREFERENCE_QUALIFICATION',SOLAPATH_A17_PREFERENCE_PREFLIGHT_JSON:'{}'};
const event={repository:{full_name:REPO},ref:BRANCH,inputs:{reviewed_sha:source,run_billing_export:true,preflight_json:'{}'}};
test('exact protected CI context accepted; dirty, foreign, debug and retry contexts denied',()=>{
 validateExecution(env,event,source,true);
 for(const patch of [{GITHUB_REPOSITORY:'other/repo'},{GITHUB_REF:'refs/heads/main'},{GITHUB_SHA:'b'.repeat(40)},{GITHUB_RUN_ATTEMPT:'2'},{RUNNER_ENVIRONMENT:'self-hosted'},{RUNNER_DEBUG:'1'},{SOLAPATH_A17_ALLOW_LIVE:''}])assert.throws(()=>validateExecution({...env,...patch},event,source,true));
 assert.throws(()=>validateExecution(env,event,source,false));assert.throws(()=>validateExecution(env,{...event,inputs:{...event.inputs,reviewed_sha:'b'.repeat(40)}},source,true));
});
