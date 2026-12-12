import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {APP,GROUP,BUNDLE,TESTER_HASH,ACCEPTED_BUILD_ID,createClient,validateAudience,executeCompletion} from './deliver-staging-299.mjs';
const OLD='30000000-0000-4000-8000-000000000296';
function flow(options={}){
 const state={posts:[],reads:0,audienceReads:0,waits:0,receipts:[]};
 const owner=()=>({app:{type:'apps',id:APP,attributes:{bundleId:BUNDLE,name:'SOLAPATH Staging'}},
  groups:[{type:'betaGroups',id:GROUP,attributes:{name:'SOLAPATH Staging - Owner',isInternalGroup:true,hasAccessToAllBuilds:false,publicLinkEnabled:false}}],
  testers:[{type:'betaTesters',idSha256:TESTER_HASH}]});
 const send=async(method,path,body)=>{
  const assigned=!!options.assigned||state.posts.length>0;
  if(method==='POST'){state.posts.push({path,body});if(options.postFailure)throw Error('post_uncertain');return null;}
  const b={type:'builds',id:ACCEPTED_BUILD_ID,attributes:{version:'299',processingState:'VALID',expired:false,buildAudienceType:'INTERNAL_ONLY',usesNonExemptEncryption:false}};
  const f={build:b,app:{type:'apps',id:APP,attributes:{bundleId:BUNDLE}},version:{type:'preReleaseVersions',attributes:{version:'0.3.1',platform:'IOS'}},
   individual:[],beta:{type:'buildBetaDetails',attributes:{externalBuildState:'NOT_APPLICABLE',internalBuildState:assigned?'IN_BETA_TESTING':'READY_FOR_BETA_TESTING'}}};
  options.change?.(f,state);
  if(path===`/v1/builds?filter[app]=${APP}&limit=200`){state.reads++;return{data:options.absent?[]:[b]};}
  if(path===`/v1/betaGroups/${GROUP}/relationships/builds?limit=200`){
   const rows=[{type:'builds',id:OLD},...(assigned?[{type:'builds',id:ACCEPTED_BUILD_ID}]:[])];
   if(options.groupDrift&&state.reads===2)rows.splice(0,1);
   return{data:rows};
  }
  const map={'':f.build,'/app':f.app,'/preReleaseVersion':f.version,'/individualTesters?limit=200':f.individual,'/buildBetaDetail':f.beta};
  const prefix=`/v1/builds/${ACCEPTED_BUILD_ID}`,key=path.slice(prefix.length);
  assert.ok(path.startsWith(prefix)&&Object.hasOwn(map,key));return{data:map[key]};
 };
 const deps={readAudience:async()=>{state.audienceReads++;const f=owner();options.audienceChange?.(f,state);return validateAudience(f);},
  wait:async()=>{state.waits++;},saveReceipt:(name,value)=>state.receipts.push({name,value})};
 return{state,run:()=>executeCompletion(createClient(send),deps)};
}
test('accepted build completion makes only one owner relationship update',async()=>{
 const f=flow(),r=await f.run();assert.equal(r.status,'OWNER_ONLY_TESTFLIGHT_DELIVERED');
 assert.equal(r.appleUploadsThisRun,0);assert.equal(r.totalAppleUploads,1);assert.equal(r.newSignedBuilds,0);
 assert.deepEqual(f.state.posts,[{path:`/v1/betaGroups/${GROUP}/relationships/builds`,body:{data:[{type:'builds',id:ACCEPTED_BUILD_ID}]}}]);
 assert.equal(r.deviceQualified,false);assert.equal(r.releaseReady,false);
});
test('already assigned accepted build is verified without repeating its mutation',async()=>{
 const f=flow({assigned:true}),r=await f.run();assert.equal(f.state.posts.length,0);assert.equal(r.ownerAssignmentsThisRun,0);
});
test('absent or different Apple build cannot be assigned',async()=>{
 for(const options of [{absent:true},{change:f=>{f.build.id=OLD;}}]){
  const f=flow(options);await assert.rejects(f.run,/wrong_accepted_build/);assert.equal(f.state.posts.length,0);
 }
});
test('invalid processing, external eligibility or individual testers prevent assignment',async()=>{
 for(const change of [f=>{f.build.attributes.processingState='PROCESSING';},f=>{f.build.attributes.buildAudienceType='APP_STORE_ELIGIBLE';},f=>{f.individual=[{}];},f=>{f.beta.attributes.internalBuildState='EXPIRED';}]){
  const f=flow({change});await assert.rejects(f.run);assert.equal(f.state.posts.length,0);
 }
});
test('owner changes before assignment prevent mutation',async()=>{
 const f=flow({audienceChange:(a,s)=>{if(s.audienceReads===2)a.testers=[];}});
 await assert.rejects(f.run,/owner_tester_changed/);assert.equal(f.state.posts.length,0);
});
test('prior group build membership must stay unchanged before assignment',async()=>{
 const f=flow({groupDrift:true});await assert.rejects(f.run);assert.equal(f.state.posts.length,0);
});
test('uncertain assignment response stops without retry or success receipt',async()=>{
 const f=flow({postFailure:true});await assert.rejects(f.run,/post_uncertain/);assert.equal(f.state.posts.length,1);
 assert.ok(!f.state.receipts.some(x=>x.name==='completion'));
});
test('owner drift after assignment prevents a success receipt',async()=>{
 const f=flow({audienceChange:(a,s)=>{if(s.posts.length)a.groups[0].attributes.hasAccessToAllBuilds=true;}});
 await assert.rejects(f.run,/expanded_group_access/);assert.equal(f.state.posts.length,1);
 assert.ok(!f.state.receipts.some(x=>x.name==='completion'));
});
test('owner availability wait uses reads and never repeats assignment',async()=>{
 const f=flow({change:(a,s)=>{if(s.posts.length&&!s.waits)a.beta.attributes.internalBuildState='READY_FOR_BETA_TESTING';}});
 await f.run();assert.equal(f.state.waits,1);assert.equal(f.state.posts.length,1);
});
test('completion workflow requires no transfer key, signing or upload command',()=>{
 const y=readFileSync('codemagic.yaml','utf8').split('  # Temporary read-only check')[0];
 assert.ok(y.includes('node scripts/deliver-staging-299.mjs --complete'));
 assert.ok(!/signed_artifact|ios_signing:|publishing:|triggering:|app-store-connect publish|build-ipa|--deliver/.test(y));
});
