import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {APP,BUNDLE,GROUP,BUILD,PRIOR,validateAudience,validateInventory,validateDetails,validateAssignment} from './integrated-physical-inventory.mjs';
const id='11111111-1111-4111-8111-111111111111', sha=v=>createHash('sha256').update(v).digest('hex');
const app={id:APP,type:'apps',attributes:{bundleId:BUNDLE,name:'SOLAPATH Protection Fixture'}};
const group={id:GROUP,type:'betaGroups',attributes:{name:'SOLAPATH Protection Fixture Owner Only',isInternalGroup:true,hasAccessToAllBuilds:false,publicLinkEnabled:false}};
const tester={id,type:'betaTesters',attributes:{email:'synthetic@example.invalid'}};
const hashes={id:sha(id),email:sha(tester.attributes.email)};
const build=(id,number)=>({id,type:'builds',attributes:{version:number,processingState:'VALID',expired:false,buildAudienceType:'INTERNAL_ONLY',usesNonExemptEncryption:false}});
const prior=PRIOR.map((id,i)=>build(id,String(i+1))), next=build(id,BUILD);
const assigned=prior.map(({id})=>({id,type:'builds'})), nextAssignment={id,type:'builds'};
const version={type:'preReleaseVersions',attributes:{platform:'IOS',version:'1.0'}};
const beta={type:'buildBetaDetails',attributes:{externalBuildState:'NOT_APPLICABLE',internalBuildState:'IN_BETA_TESTING'}};
test('exact owner-only audience requires both identity hashes',()=>{
 assert.equal(validateAudience(app,[group],[tester],hashes).testerCount,1);
 for(const bad of [[],[tester,tester],[{...tester,id:PRIOR[0]}],[{...tester,attributes:{email:'other@example.invalid'}}]])assert.throws(()=>validateAudience(app,[group],bad,hashes));
 assert.throws(()=>validateAudience(app,[group],[tester]));
});
test('no alternate app, group, public link or automatic future builds',()=>{
 assert.throws(()=>validateAudience({...app,id:'6845691284'},[group],[tester],hashes));
 for(const attributes of [{hasAccessToAllBuilds:true},{isInternalGroup:false},{publicLinkEnabled:true}])assert.throws(()=>validateAudience(app,[{...group,attributes:{...group.attributes,...attributes}}],[tester],hashes));
 assert.throws(()=>validateAudience(app,[group,group],[tester],hashes));
});
test('exact five immutable prior build records and group assignments',()=>{
 validateInventory(prior,assigned);
 for(let n=0;n<5;n++){
  assert.throws(()=>validateInventory(prior.filter((_,i)=>i!==n),assigned));
  assert.throws(()=>validateInventory(prior,assigned.filter((_,i)=>i!==n)));
  for(const change of [{version:'9'},{expired:true},{processingState:'PROCESSING'},{buildAudienceType:'APP_STORE_ELIGIBLE'},{usesNonExemptEncryption:true}]){
   assert.throws(()=>validateInventory(prior.map((b,i)=>i===n?{...b,attributes:{...b.attributes,...change}}:b),assigned));
  }
 }
});
test('existing Build 6 blocks preflight; exact new record and assignment required',()=>{
 assert.throws(()=>validateInventory([...prior,next],assigned));
 validateInventory([...prior,next],assigned,'processed',id);
 validateInventory([...prior,next],[...assigned,nextAssignment],'assigned',id);
 assert.throws(()=>validateInventory([...prior,next],[...assigned,nextAssignment],'processed',id));
 assert.throws(()=>validateInventory([...prior,next],assigned,'assigned',id));
 assert.throws(()=>validateInventory([...prior,next],assigned,'processed',PRIOR[0]));
 assert.throws(()=>validateInventory([...prior,{...next,attributes:{...next.attributes,version:'7'}}],assigned,'processed',id));
});
test('each build detail valid internal-only and no direct individual assignments',()=>{
 for(const b of [...prior,next]){
  validateDetails(b,app,version,[],beta,b.id,b.attributes.version,true);
  assert.throws(()=>validateDetails(b,app,version,[tester],beta,b.id,b.attributes.version,true));
  assert.throws(()=>validateDetails(b,app,version,[],{...beta,attributes:{...beta.attributes,externalBuildState:'READY_FOR_BETA_TESTING'}},b.id,b.attributes.version,true));
  assert.throws(()=>validateDetails(b,app,version,[],{...beta,attributes:{...beta.attributes,internalBuildState:'PROCESSING'}},b.id,b.attributes.version,true));
 }
});
test('only one exact fixture group assignment for the verified new build',()=>{
 const path=`/v1/betaGroups/${GROUP}/relationships/builds`;
 validateAssignment('POST',path,{data:[nextAssignment]},id);
 for(const old of PRIOR)assert.throws(()=>validateAssignment('POST',path,{data:[{id:old,type:'builds'}]},old));
 assert.throws(()=>validateAssignment('POST',path,{data:[nextAssignment,...assigned]},id));
 assert.throws(()=>validateAssignment('DELETE',path,{data:[nextAssignment]},id));
 assert.throws(()=>validateAssignment('POST','/v1/apps/6845691284',{data:[nextAssignment]},id));
});
