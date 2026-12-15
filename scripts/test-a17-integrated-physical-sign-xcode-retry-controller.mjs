import test from 'node:test';
import assert from 'node:assert/strict';
import {APP,REPO,BRANCH,COMMIT,WORKFLOW,payload,apiFor,validApp,validBuild,verifyFailed,existing,extract,distinct,FAILED_BUILD,FAILED_COMMIT} from './a17-integrated-physical-sign-xcode-retry-controller.mjs';
const id='a'.repeat(24), TOKEN='synthetic-token-only';
const row={id,app_id:APP,branch:BRANCH,workflow:{id:WORKFLOW,source:'file'},commit:{hash:COMMIT},status:'finished'};
test('fixed exact fixture workflow payload only; no ssh',()=>{assert.deepEqual(payload().inputs,{reviewed_commit:COMMIT});assert.equal(payload().workflow_id,WORKFLOW);assert.equal(payload().branch,BRANCH);assert.equal(payload().ssh_access_enabled,false)});
test('exact Codemagic app, source and terminal identity',()=>{const a={id:APP,team_id:'6a873b6283f29eaf6ae84119',archived:false,repository:{url:'https://github.com/'+REPO+'.git'}};validApp(a);assert.throws(()=>validApp({...a,archived:true}));validBuild(row,id);for(const x of [{branch:'main'},{commit:null},{remote_access_enabled:true},{workflow:{id:'other',source:'file'}},{commit:{hash:'b'.repeat(40)}}])assert.throws(()=>validBuild({...row,...x},id))});
const failed={...row,id:FAILED_BUILD,commit:{hash:FAILED_COMMIT},status:'failed'};
test('replacement requires exact verified terminal failed original and at most one corrected candidate',()=>{
 verifyFailed(failed);
 assert.equal(existing({data:[failed]}),null);
 assert.equal(existing({data:[failed,row]}).id,id);
 for(const data of [[],[row],[failed,failed],[failed,row,row],[{...failed,status:'waiting'}],[{...failed,commit:{hash:COMMIT}}],[failed,{...row,commit:{hash:FAILED_COMMIT}}]])assert.throws(()=>existing({data}));
 assert.throws(()=>existing({data:[failed],cursor:'next'}));
});
test('only exact API launch and already-reviewed read endpoints; uncertain launch never retried',async()=>{let attempts=0;const api=apiFor(TOKEN,async(url,opts)=>{attempts++;assert.equal(url,'https://codemagic.io/api/v3/apps/'+APP+'/builds');assert.equal(opts.redirect,'error');assert.equal(opts.headers['x-auth-token'],TOKEN);throw Error(TOKEN)});await assert.rejects(()=>api('GET','/api/v3/apps/other'),/wrong_api_path/);await assert.rejects(()=>api('GET','/api/v3/teams/other/builds'),/wrong_api_path/);await assert.rejects(()=>api('POST','/api/v3/apps/'+APP+'/builds',{...payload(),branch:'main'}),/wrong_post/);await assert.rejects(()=>api('POST','/api/v3/apps/'+APP+'/builds',payload()),/launch_uncertain/);assert.equal(attempts,1);assert.throws(()=>apiFor(''),/missing_token/)});
test('receipt extraction ignores extra logs and only de-duplicates identical receipts',()=>{const a={signedInternalOnly:true},b={status:'FIXTURE_OWNER_ONLY_TESTFLIGHT_DELIVERED'};assert.deepEqual(extract(TOKEN+'\n'+JSON.stringify(a)+'\n'+JSON.stringify(b)),[a,b]);assert.deepEqual(distinct([a,a,b]),[a,b])});
