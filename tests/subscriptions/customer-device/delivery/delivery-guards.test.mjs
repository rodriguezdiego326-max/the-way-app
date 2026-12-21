import test from 'node:test';
import assert from 'node:assert/strict';
import {APP,BUNDLE,GROUP} from '../../../sermon-normal-app-delivery/owner.mjs';
import {verifyUploadEvidence,verifyCandidate,exactAssignment,relationship} from './delivery-guards.mjs';
const source='a'.repeat(40),hash='b'.repeat(64),id='00000000-0000-4000-8000-000000000001',prior='00000000-0000-4000-8000-000000000002',now=Date.now();
const before={status:'STAGING_OWNER_READ_ONLY_PREFLIGHT',app:APP,bundle:BUNDLE,group:GROUP,ownerCount:1,automaticDistribution:false,marketingVersion:'0.3.1',sourceCommit:source,proposedBuild:364,inventoryDigest:'c'.repeat(64)};
const signed={status:'LOCAL_SIGNED_STAGING_REVIEW',sourceCommit:source,bundle:BUNDLE,buildNumber:364,signedInternalOnly:true,signedResourcesMatchUnsigned:true,upload:false,assignment:false,physicalQualified:false,ipaSha256:hash};
const upload={priorBuild:prior,buildNumber:364,uploadStartedAt:new Date(now-1000).toISOString()};
const row={type:'builds',id,attributes:{version:'364',processingState:'VALID',buildAudienceType:'INTERNAL_ONLY',expired:false,uploadedDate:new Date(now).toISOString()}};
const details={app:{type:'apps',id:APP},version:{type:'preReleaseVersions',attributes:{version:'0.3.1',platform:'IOS'}},testers:[],beta:{attributes:{internalBuildState:'READY_FOR_BETA_TESTING'}}};
test('only exact fresh preflight and local signed digest may be handed to single-attempt operator',()=>{
 assert.equal(verifyUploadEvidence(before,before,signed,hash,source).oneAttempt,true);
 for(const changed of [{...signed,bundle:'com.rfgforge.solapath'},{...signed,buildNumber:365},{...signed,signedInternalOnly:false},{...signed,ipaSha256:'0'.repeat(64)},{...signed,upload:true}])assert.throws(()=>verifyUploadEvidence(before,before,changed,hash,source));
 assert.throws(()=>verifyUploadEvidence(before,{...before,inventoryDigest:'d'.repeat(64)},signed,hash,source));
});
test('processed build must be new exact internal iOS candidate and no individual testers',()=>{
 assert.equal(verifyCandidate(row,details,upload,now),id);
 for(const attr of [{version:'365'},{processingState:'PROCESSING'},{buildAudienceType:'APP_STORE_ELIGIBLE'},{expired:true},{uploadedDate:new Date(now-1000000).toISOString()}])assert.throws(()=>verifyCandidate({...row,attributes:{...row.attributes,...attr}},details,upload,now));
 for(const d of [{...details,app:{type:'apps',id:'6803636196'}},{...details,testers:[{}]},{...details,version:{type:'preReleaseVersions',attributes:{version:'0.3.0',platform:'IOS'}}}])assert.throws(()=>verifyCandidate(row,d,upload,now));
});
test('only one exact owner group relation and no retry on ambiguity',()=>{
 const body={data:[{type:'builds',id}]};
 exactAssignment(relationship,'POST',body,id,false,false);
 for(const [p,m,b,assigned,attempted] of [[relationship,'DELETE',body,false,false],['/v1/betaGroups/other/relationships/builds','POST',body,false,false],[relationship,'POST',{data:[...body.data,{type:'builds',id:prior}]},false,false],[relationship,'POST',body,true,false],[relationship,'POST',body,false,true]])assert.throws(()=>exactAssignment(p,m,b,id,assigned,attempted));
});
