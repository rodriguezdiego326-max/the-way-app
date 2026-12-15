import test from 'node:test';
import assert from 'node:assert/strict';
import {APP,REPO,BRANCH,COMMIT,WORKFLOW} from './a17-integrated-physical-sign-xcode-retry-controller.mjs';
import {BUILD,getOnly,verifyExactRun} from './a17-integrated-physical-sign-recover-6-xcode.mjs';
const app='/api/v3/apps/'+APP,root='/api/v3/builds/'+BUILD,actions=root+'/actions?page_size=100',log=root+'/actions/abc/log?max_bytes=65536';
const TOKEN='synthetic-token-only';
const info={id:APP,team_id:'6a873b6283f29eaf6ae84119',archived:false,repository:{url:'https://github.com/'+REPO+'.git'}};
const build={id:BUILD,app_id:APP,branch:BRANCH,workflow:{id:WORKFLOW,source:'file'},commit:{hash:COMMIT},status:'finished'};
const mock=(obj,reads=[])=>async path=>{reads.push(path);assert.ok(Object.hasOwn(obj,path),path);return obj[path]};
test('exact fixed ID GET only: no create, alternate app/build, arbitrary paths, redirect, or body',async()=>{
 const calls=[];const get=getOnly(TOKEN,async(url,opts)=>{calls.push(url);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');assert.equal(opts.body,undefined);assert.equal(opts.headers['x-auth-token'],TOKEN);return {ok:true,text:async()=>'{}'}});
 for(const path of [app,root,actions,log])await get(path);
 for(const path of [app+'/builds',root+'/cancel','/api/v3/builds/'+'a'.repeat(24),root+'/actions/x/y/log?max_bytes=65536',root+'/actions/../log?max_bytes=65536',root+'/actions/a/log?max_bytes=999999',app+'?other=1'])await assert.rejects(()=>get(path),/wrong_recovery_path/);
 assert.equal(calls.length,4);
});
test('transport errors are bounded and do not leak the token',async()=>{
 const get=getOnly(TOKEN,async()=>{throw Error(TOKEN)});
 await assert.rejects(()=>get(root),err=>err.message==='recovery_transport_failed');assert.throws(()=>getOnly(''));
});
test('accepted active run preserved, zero unrelated reads or mutations',async()=>{
 const reads=[];const r=await verifyExactRun(mock({[app]:{data:info},[root]:{data:{...build,status:'waiting'}}},reads));
 assert.deepEqual(reads,[app,root]);assert.equal(r.status,'RECOVERY_ACTIVE');assert.equal(r.codemagicBuildId,BUILD);
});
test('terminal failure is not a signing or upload retry',async()=>{
 const reads=[];const r=await verifyExactRun(mock({[app]:{data:info},[root]:{data:{...build,status:'failed'}}},reads));
 assert.deepEqual(reads,[app,root]);assert.equal(r.status,'RECOVERY_TERMINAL_STOPPED');assert.equal(r.readOnlyAppleInventoryRequiredBeforeRetry,true);
});
test('wrong app, exact build, terminal commit or workflow fails closed',async()=>{
 for(const delta of [{id:'a'.repeat(24)},{commit:{hash:'f'.repeat(40)}},{commit:null},{workflow:{id:'other',source:'file'}}])await assert.rejects(()=>verifyExactRun(mock({[app]:{data:info},[root]:{data:{...build,...delta}}})));
 await assert.rejects(()=>verifyExactRun(mock({[app]:{data:{...info,archived:true}}})));
});
test('complete exact finished actions and receipts required; no inference from finished alone',async()=>{
 const rows={[app]:{data:info},[root]:{data:build},[actions]:{data:[{type:'script',finished_at:'present',id:'abc'}],total_pages:1},[log]:{data:{state:'available',text:'ordinary log'}}};
 assert.equal((await verifyExactRun(mock(rows))).status,'RECOVERY_RECEIPTS_PENDING');
 await assert.rejects(()=>verifyExactRun(mock({...rows,[actions]:{...rows[actions],total_pages:2}})),/incomplete_actions/);
 await assert.rejects(()=>verifyExactRun(mock({...rows,[log]:{data:{state:'available',text:'{"signedInternalOnly":true}\n{"signedInternalOnly":true,"a":1}'}}})),/ambiguous_receipts/);
 await assert.rejects(()=>verifyExactRun(mock({...rows,[log]:{data:{state:'available',text:'{"signedInternalOnly":true}\n{"status":"FIXTURE_OWNER_ONLY_TESTFLIGHT_DELIVERED"}'}}})));
});
