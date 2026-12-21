import test from 'node:test';
import assert from 'node:assert/strict';
import {runOneAttempt,completeUpload} from './one-attempt.mjs';
import {APP,BUNDLE,GROUP} from '../../../sermon-normal-app-delivery/owner.mjs';
const source='a'.repeat(40),sha='b'.repeat(64),id='00000000-0000-4000-8000-000000000001',prior='00000000-0000-4000-8000-000000000002',base=1700000000000;
const before={status:'STAGING_OWNER_READ_ONLY_PREFLIGHT',app:APP,bundle:BUNDLE,group:GROUP,ownerCount:1,automaticDistribution:false,marketingVersion:'0.3.1',sourceCommit:source,proposedBuild:364,highest:355,priorBuild:prior,inventoryDigest:'c'.repeat(64)};
const signed={status:'LOCAL_SIGNED_STAGING_REVIEW',sourceCommit:source,bundle:BUNDLE,buildNumber:364,signedInternalOnly:true,signedResourcesMatchUnsigned:true,upload:false,assignment:false,physicalQualified:false,ipaSha256:sha};
const candidate={type:'builds',id,attributes:{version:'364',processingState:'VALID',buildAudienceType:'INTERNAL_ONLY',expired:false,uploadedDate:new Date(base).toISOString()}};
const rows=[{id:prior,type:'builds',attributes:{version:'355'}}];
const complete={type:'buildUploads',id:'00000000-0000-4000-8000-000000000003',attributes:{cfBundleVersion:'364',cfBundleShortVersionString:'0.3.1',platform:'IOS',state:{state:'COMPLETE'},uploadedDate:new Date(base).toISOString()},relationships:{build:{data:{type:'builds',id}}}};
function harness({uploadFails=false,assignFails=false,drift=false,badAudience=false,alreadyAssigned=false,badLink=false,neverProcesses=false,journalFails=false}={}){
 let now=base,published=0,assigned=0,isAssigned=alreadyAssigned;
 const log=[];
 const deps={now:()=>now,sleep:async n=>{now+=Math.max(n,120000)},journal:async(name)=>{if(journalFails)throw Error('existing_attempt');assert.ok(!log.includes(name));log.push(name);},preflight:async()=>drift?{...before,inventoryDigest:'d'.repeat(64)}:before,publish:async()=>{published++;if(uploadFails)throw Error('timeout')},inventory:async()=>({builds:neverProcesses?rows:[...rows,candidate],assigned:isAssigned?[{id:prior},{id}]:[{id:prior}]}),
  // Pure owner guard is separately tested; this injected simulator reports
  // relationship state rather than pretending to know the real owner tester ID.
  verifyPrior:(inv,_receipt,candidateId)=>{if(badAudience)throw Error('wrong_owner_tester');return {alreadyAssigned:inv.assigned.some(x=>x.id===candidateId)}},
  details:async()=>({app:{id:APP,type:'apps'},version:{type:'preReleaseVersions',attributes:{version:'0.3.1',platform:'IOS'}},testers:[],beta:{attributes:{internalBuildState:isAssigned?'IN_BETA_TESTING':'READY_FOR_BETA_TESTING'}}}),uploads:async()=>[badLink?{...complete,relationships:{}}:complete],
  assign:async(_path,body)=>{assert.deepEqual(body,{data:[{type:'builds',id}]});assigned++;if(assignFails)throw Error('timeout');isAssigned=true;}};
 return {deps,counts:()=>({published,assigned,log}),run:()=>runOneAttempt({before,signed,ipaSha:sha,source,deadline:base+7*60000,hostExpiresAt:base+3600000},deps)};
}
test('exact existing owner relationship, one upload and one assignment with observed readiness',async()=>{
 const h=harness();assert.equal((await h.run()).status,'OWNER_INTERNAL_TESTFLIGHT_AVAILABLE');assert.deepEqual(h.counts(),{published:1,assigned:1,log:['upload-attempt','upload-accepted','assignment-attempt','delivery-confirmed']});
});
test('ambiguous upload never retries or assigns',async()=>{
 const h=harness({uploadFails:true});assert.equal((await h.run()).status,'UPLOAD_UNCERTAIN_READ_ONLY_RECONCILIATION_REQUIRED');assert.equal(h.counts().published,1);assert.equal(h.counts().assigned,0);
});
test('ambiguous assignment reads only until deadline and does not retry',async()=>{
 const h=harness({assignFails:true});assert.equal((await h.run()).status,'OWNER_ASSIGNMENT_UNVERIFIED');assert.equal(h.counts().assigned,1);assert.equal(h.counts().published,1);
});
test('drift before upload, existing journal or wrong scope after upload never assigns',async()=>{
 for(const opts of [{drift:true},{journalFails:true},{badAudience:true},{badLink:true}]){const h=harness(opts);await assert.rejects(h.run());assert.equal(h.counts().assigned,0);if(opts.drift||opts.journalFails)assert.equal(h.counts().published,0);}
});
test('existing assigned exact candidate is verified without a duplicate assignment, and processing timeout stops',async()=>{
 const a=harness({alreadyAssigned:true});assert.equal((await a.run()).status,'OWNER_INTERNAL_TESTFLIGHT_AVAILABLE');assert.equal(a.counts().assigned,0);
 const b=harness({neverProcesses:true});assert.equal((await b.run()).status,'OWNER_BUILD_PROCESSING_UNVERIFIED');assert.equal(b.counts().assigned,0);
});
test('upload processing record must match version, time and exact build link',()=>{
 assert.equal(completeUpload([complete],364,base,base,id),true);
 assert.equal(completeUpload([{...complete,attributes:{...complete.attributes,state:'PROCESSING'}}],364,base,base,id),false);
 for(const x of [{...complete,relationships:{}},{...complete,attributes:{...complete.attributes,state:'FAILED'}},{...complete,attributes:{...complete.attributes,cfBundleVersion:'365'}}])assert.throws(()=>completeUpload([x],364,base,base,id));
});
