import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkContext,checkOwner,inspectScreenshotSku,paths,receipt,verifyScreenshotUpload,branch,activation,SKU,BUILD,PRIOR_BUILD,PRIOR_ID} from './contract.mjs';
import {APP,BUNDLE,GROUP} from '../../../sermon-normal-app-delivery/owner.mjs';
import {inspectSku} from '../native-family-integration-20261221/inventory-contract.mjs';
import {runOneAttempt} from './one-attempt.mjs';

const source='a'.repeat(40),tree='b'.repeat(40),hash='c'.repeat(64);
const owner={status:'STAGING_OWNER_READ_ONLY_PREFLIGHT',app:APP,bundle:BUNDLE,group:GROUP,ownerCount:1,automaticDistribution:false,marketingVersion:'0.3.1',highest:PRIOR_BUILD,proposedBuild:BUILD,priorBuild:PRIOR_ID,inventoryDigest:hash,readOnly:true,upload:false,assignment:false};
const groups=[{type:'subscriptionGroups',id:'22716149'}], products=[{type:'subscriptions',id:'6848367423',attributes:{productId:SKU,subscriptionPeriod:'ONE_MONTH',familySharable:false,state:'MISSING_METADATA'}}];
const responses={[paths.groups]:groups,[paths.products]:products,[paths.offers]:[]};
const read=(over={})=>async path=>{assert(path in responses);return structuredClone({...responses,...over}[path]);};
const sku=await inspectScreenshotSku(read());
const before=receipt(owner,sku,source,tree),signed={status:'LOCAL_SIGNED_STAGING_SCREENSHOT_ONLY',sourceCommit:source,sourceTree:tree,bundle:BUNDLE,buildNumber:BUILD,signedInternalOnly:true,signedResourcesMatchUnsigned:true,noCommerce:true,upload:false,assignment:false,physicalQualified:false,ipaSha256:hash};
const env={CM_BRANCH:branch,CM_COMMIT:source,SCREENSHOT_COMMIT:source,SCREENSHOT_TREE:tree,CM_BUILD_DIR:'/r',CM_BUILD_ID:'only',SCREENSHOT_ACTIVATION:activation};
test('exact activation',()=>checkContext(env,source,tree,'/r'));
for(const [name,patch] of Object.entries({branch:{CM_BRANCH:'main'},tree:{SCREENSHOT_TREE:'other'},activation:{SCREENSHOT_ACTIVATION:''},pr:{CM_PULL_REQUEST_NUMBER:'1'},tag:{CM_TAG:'release'}})) test('deny '+name,()=>assert.throws(()=>checkContext({...env,...patch},source,tree,'/r')));
test('exact owner and selected unused build',()=>checkOwner(owner));
for(const [name,patch] of Object.entries({external:{ownerCount:2},auto:{automaticDistribution:true},prior:{highest:365},priorIdentity:{priorBuild:'7623bc22-04d2-4198-b0df-eefe49178c98'},proposed:{proposedBuild:368},bundle:{bundle:'com.rfgforge.solapath'},writes:{upload:true}})) test('deny '+name,()=>assert.throws(()=>checkOwner({...owner,...patch})));
test('exact missing metadata screenshot product only',()=>assert.equal(sku.state,'MISSING_METADATA'));
test('normal commerce gate still denies missing metadata',async()=>assert.rejects(()=>inspectSku(read()),/staging_sku_not_standard_monthly/));
test('deny unexpected group',async()=>assert.rejects(()=>inspectScreenshotSku(read({[paths.groups]:[...groups,{id:'other',type:'subscriptionGroups'}]}))));
for(const [name,patch] of Object.entries({period:{subscriptionPeriod:'ONE_YEAR'},sharing:{familySharable:true},state:{state:'READY_TO_SUBMIT'},sku:{productId:'com.rfgforge.solapath.family.monthly'}})) test('deny wrong '+name,async()=>assert.rejects(()=>inspectScreenshotSku(read({[paths.products]:[{...products[0],attributes:{...products[0].attributes,...patch}}]}))));
test('deny intro offer',async()=>assert.rejects(()=>inspectScreenshotSku(read({[paths.offers]:[{id:'offer'}]}))));
test('exact signed screenshot evidence',()=>assert.equal(verifyScreenshotUpload(before,before,signed,hash,source).buildNumber,367));
for(const [name,patch] of Object.entries({purchase:{noCommerce:false},wrongBuild:{buildNumber:366},public:{signedInternalOnly:false},wrongStatus:{status:'LOCAL_SIGNED_STAGING_REVIEW'},wrongDigest:{ipaSha256:'d'.repeat(64)}})) test('deny '+name,()=>assert.throws(()=>verifyScreenshotUpload(before,before,{...signed,...patch},hash,source)));
test('deny changed inventory or SKU',()=>{assert.throws(()=>verifyScreenshotUpload(before,{...before,inventoryDigest:'d'.repeat(64)},signed,hash,source));assert.throws(()=>verifyScreenshotUpload(before,{...before,skuDigest:'d'.repeat(64)},signed,hash,source));});
test('uncertain upload journaled once, never retries or assigns',async()=>{
 let publishes=0,assigns=0;const journal=[];
 const result=await runOneAttempt({before,signed,ipaSha:hash,source,deadline:Date.now()+600000},{now:Date.now,journal:async(n)=>journal.push(n),preflight:async()=>before,publish:async()=>{publishes++;throw Error('uncertain')},assign:async()=>{assigns++}});
 assert.equal(result.status,'UPLOAD_UNCERTAIN_READ_ONLY_RECONCILIATION_REQUIRED');assert.equal(publishes,1);assert.equal(assigns,0);assert.deepEqual(journal,['upload-attempt']);
});
test('inventory drift prevents publish',async()=>{
 let publishes=0;
 await assert.rejects(()=>runOneAttempt({before,signed,ipaSha:hash,source,deadline:Date.now()+600000},{now:Date.now,journal:async()=>{},preflight:async()=>({...before,inventoryDigest:'d'.repeat(64)}),publish:async()=>{publishes++}}));
 assert.equal(publishes,0);
});
test('processed candidate gets one assignment and owner-confirmed readback',async()=>{
 const id='12345678-1234-1234-1234-123456789abc',start=Date.now();
 let clock=start,publishes=0,assigns=0,assigned=false;
 const logs=[],candidate={type:'builds',id,attributes:{version:String(BUILD),processingState:'VALID',buildAudienceType:'INTERNAL_ONLY',expired:false,uploadedDate:new Date(start).toISOString()}};
 const details=()=>({app:{id:APP,type:'apps'},version:{type:'preReleaseVersions',attributes:{version:'0.3.1',platform:'IOS'}},testers:[],beta:{attributes:{internalBuildState:assigned?'IN_BETA_TESTING':'READY_FOR_BETA_TESTING'}}});
 const result=await runOneAttempt({before,signed,ipaSha:hash,source,deadline:start+600000},{
  now:()=>clock,sleep:async ms=>{clock+=ms},journal:async(n)=>logs.push(n),preflight:async()=>before,publish:async()=>{publishes++},
  inventory:async()=>({builds:[candidate]}),details:async()=>details(),
  uploads:async()=>[{type:'buildUploads',id:'12345678-1234-1234-1234-123456789abd',attributes:{cfBundleVersion:String(BUILD),cfBundleShortVersionString:'0.3.1',platform:'IOS',state:'COMPLETE',uploadedDate:new Date(start).toISOString()},relationships:{build:{data:{type:'builds',id}}}}],
  verifyPrior:()=>({alreadyAssigned:assigned}),
  assign:async(path,body)=>{assert.equal(path,'/v1/betaGroups/'+GROUP+'/relationships/builds');assert.deepEqual(body,{data:[{type:'builds',id}]});assigns++;assigned=true;}
 });
 assert.equal(result.status,'OWNER_STAGING_SCREENSHOT_AVAILABLE');assert.equal(result.purpose,'SCREENSHOT_ONLY');assert.equal(publishes,1);assert.equal(assigns,1);assert.deepEqual(logs,['upload-attempt','upload-accepted','assignment-attempt','delivery-confirmed']);
});
