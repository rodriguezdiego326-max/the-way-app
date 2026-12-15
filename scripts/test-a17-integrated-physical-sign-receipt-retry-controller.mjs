import test from 'node:test';
import assert from 'node:assert/strict';
import {APP,REPO,BRANCH,COMMIT,WORKFLOW,payload,apiFor,validApp,validBuild,verifyFailed,existing,extract,distinct,FAILED_RUNS} from './a17-integrated-physical-sign-receipt-retry-controller.mjs';
const id='a'.repeat(24), TOKEN='synthetic-token-only';
const row={id,app_id:APP,branch:BRANCH,workflow:{id:WORKFLOW,source:'file'},commit:{hash:COMMIT},status:'finished'};
test('fixed exact fixture workflow payload only; no ssh',()=>{assert.deepEqual(payload().inputs,{reviewed_commit:COMMIT});assert.equal(payload().workflow_id,WORKFLOW);assert.equal(payload().branch,BRANCH);assert.equal(payload().ssh_access_enabled,false)});
test('exact Codemagic app, source and terminal identity',()=>{const a={id:APP,team_id:'6a873b6283f29eaf6ae84119',archived:false,repository:{url:'https://github.com/'+REPO+'.git'}};validApp(a);assert.throws(()=>validApp({...a,archived:true}));validBuild(row,id);for(const x of [{branch:'main'},{commit:null},{remote_access_enabled:true},{workflow:{id:'other',source:'file'}},{commit:{hash:'b'.repeat(40)}}])assert.throws(()=>validBuild({...row,...x},id))});
const failures=Object.entries(FAILED_RUNS).map(([id,hash])=>({...row,id,commit:{hash},status:'failed'}));
test('both known terminal failures and at most one corrected build are required',()=>{
 const [first,second]=failures;
 for(const failure of failures)verifyFailed(failure,failure.id);
 assert.equal(existing({data:failures}),null);
 assert.equal(existing({data:[...failures,row]}).id,id);
 for(const data of [[],[first],[second,row],[first,first],[...failures,row,row],[first,{...second,status:'waiting'}],[first,{...second,commit:{hash:COMMIT}}],[...failures,{...row,commit:first.commit}]])assert.throws(()=>existing({data}));
 assert.throws(()=>existing({data:failures,cursor:'next'}));
 assert.throws(()=>verifyFailed(row,row.id),/previous_unknown/);
});
test('only exact API launch and already-reviewed read endpoints; uncertain launch never retried',async()=>{let attempts=0;const api=apiFor(TOKEN,async(url,opts)=>{attempts++;assert.equal(url,'https://codemagic.io/api/v3/apps/'+APP+'/builds');assert.equal(opts.redirect,'error');assert.equal(opts.headers['x-auth-token'],TOKEN);throw Error(TOKEN)});await assert.rejects(()=>api('GET','/api/v3/apps/other'),/wrong_api_path/);await assert.rejects(()=>api('GET','/api/v3/teams/other/builds'),/wrong_api_path/);await assert.rejects(()=>api('POST','/api/v3/apps/'+APP+'/builds',{...payload(),branch:'main'}),/wrong_post/);await assert.rejects(()=>api('POST','/api/v3/apps/'+APP+'/builds',payload()),/launch_uncertain/);assert.equal(attempts,1);assert.throws(()=>apiFor(''),/missing_token/)});
test('receipt extraction ignores extra logs and only de-duplicates identical receipts',()=>{const a={signedInternalOnly:true},b={status:'FIXTURE_OWNER_ONLY_TESTFLIGHT_DELIVERED'};assert.deepEqual(extract(TOKEN+'\n'+JSON.stringify(a)+'\n'+JSON.stringify(b)),[a,b]);assert.deepEqual(distinct([a,a,b]),[a,b])});
