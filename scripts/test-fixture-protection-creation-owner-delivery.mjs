import test from 'node:test';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {APP,GROUP,BUNDLE,NAME,GROUP_NAME,PRIOR,PRIOR2,PRIOR3,PRIOR4,validateAudience,validateInventory,validateBuildSet,validateRequest,validateProcessed,clientFor} from './fixture-protection-creation-owner-delivery.mjs';
const id='11111111-1111-4111-8111-111111111111';
const app={id:APP,type:'apps',attributes:{name:NAME,bundleId:BUNDLE}};
const group={id:GROUP,type:'betaGroups',attributes:{name:GROUP_NAME,isInternalGroup:true,hasAccessToAllBuilds:false,publicLinkEnabled:false}};
// Wrong synthetic identity intentionally must be rejected; never embed actual address in tests.
const fake=[{id,type:'betaTesters',attributes:{email:'synthetic@example.invalid'}}];
test('exact app/group and owner identity fail closed',()=>{for(const x of [app,{...app,id:'other'}])assert.throws(()=>validateAudience(x,[group],fake),/wrong_fixture/);for(const a of [{hasAccessToAllBuilds:true},{isInternalGroup:false},{publicLinkEnabled:true}])assert.throws(()=>validateAudience(app,[{...group,attributes:{...group.attributes,...a}}],fake),/unexpected_group/);assert.throws(()=>validateAudience(app,[group,group],fake),/wrong_fixture_groups/);assert.throws(()=>validateAudience(app,[group],[]),/wrong_fixture_owner/)});
const prior={type:'builds',id:PRIOR,attributes:{version:'1',processingState:'VALID',expired:false,buildAudienceType:'INTERNAL_ONLY',usesNonExemptEncryption:false}};
const prior2={...prior,id:PRIOR2,attributes:{...prior.attributes,version:'2'}};
const prior3={...prior,id:PRIOR3,attributes:{...prior.attributes,version:'3'}};
const prior4={...prior,id:PRIOR4,attributes:{...prior.attributes,version:'4'}};
const assignment4={type:'builds',id:PRIOR4};
const assignment3={type:'builds',id:PRIOR3};
const assignment={type:'builds',id:PRIOR}, assignment2={type:'builds',id:PRIOR2};
const next={type:'builds',id,attributes:{version:'5',processingState:'VALID'}};
test('all four exact prior builds required and preserved across Build 5 assignment',()=>{
 const old=[prior,prior2,prior3,prior4], assignments=[assignment,assignment2,assignment3,assignment4], all=[...old,next];
 validateInventory(old,assignments);
 for(let n=0;n<4;n++){assert.throws(()=>validateInventory(old.filter((_,i)=>i!==n),assignments));assert.throws(()=>validateInventory(old,assignments.filter((_,i)=>i!==n)));assert.throws(()=>validateInventory(all,[...assignments.filter((_,i)=>i!==n),{type:'builds',id}],id,true));}
 assert.throws(()=>validateInventory(all,assignments));assert.equal(validateBuildSet(all,true),next);
 validateInventory(all,assignments,id);validateInventory(all,[...assignments,{type:'builds',id}],id,true);
 assert.throws(()=>validateBuildSet([...old,prior4],true));
 for(const b of old) for(const a of [{expired:true},{processingState:'PROCESSING'},{buildAudienceType:'APP_STORE_ELIGIBLE'},{usesNonExemptEncryption:true},{version:'9'}]) assert.throws(()=>validateBuildSet(old.map(o=>o===b?{...o,attributes:{...o.attributes,...a}}:o)));
});
test('only exact fixture endpoints and one build group mutation',()=>{validateRequest('GET',`/v1/apps/${APP}`);validateRequest('POST',`/v1/betaGroups/${GROUP}/relationships/builds`,{data:[{type:'builds',id}]},id);for(const p of ['/v1/apps/6845691284','/v1/betaGroups/other/relationships/builds','/v1/builds'])assert.throws(()=>validateRequest('POST',p,{data:[{type:'builds',id}]},id));assert.throws(()=>validateRequest('GET','/v1/apps/6845691284'));assert.throws(()=>validateRequest('POST',`/v1/betaGroups/${GROUP}/relationships/builds`,{data:[{type:'builds',id:PRIOR}]},PRIOR));assert.throws(()=>validateRequest('POST',`/v1/betaGroups/${GROUP}/relationships/builds`,{data:[{type:'builds',id:PRIOR2}]},PRIOR2));assert.throws(()=>validateRequest('POST',`/v1/betaGroups/${GROUP}/relationships/builds`,{data:[{type:'builds',id:PRIOR3}]},PRIOR3));assert.throws(()=>validateRequest('POST',`/v1/betaGroups/${GROUP}/relationships/builds`,{data:[{type:'builds',id:PRIOR4}]},PRIOR4));assert.throws(()=>validateRequest('DELETE',`/v1/apps/${APP}`))});
const build={type:'builds',id,attributes:{version:'5',processingState:'VALID',expired:false,buildAudienceType:'INTERNAL_ONLY',usesNonExemptEncryption:false}}, version={type:'preReleaseVersions',attributes:{version:'1.0',platform:'IOS'}},beta={type:'buildBetaDetails',attributes:{externalBuildState:'NOT_APPLICABLE'}};
test('processed fixture must be internal valid exact version with no individual audience',()=>{validateProcessed(build,app,version,[],beta);for(const change of [{buildAudienceType:'APP_STORE_ELIGIBLE'},{processingState:'PROCESSING'},{usesNonExemptEncryption:true},{version:'1'}])assert.throws(()=>validateProcessed({...build,attributes:{...build.attributes,...change}},app,version,[],beta));assert.throws(()=>validateProcessed(build,app,version,[{id}],beta));assert.throws(()=>validateProcessed(build,app,version,[],{...beta,attributes:{externalBuildState:'READY_FOR_BETA_TESTING'}}))});
test('assignment uncertainty never retried and secret omitted',async()=>{let calls=0;const client=clientFor(async(url,opts)=>{calls++;assert.equal(url,'https://api.appstoreconnect.apple.com/v1/betaGroups/'+GROUP+'/relationships/builds');assert.equal(opts.redirect,'error');throw Error('secret-value')},()=> 'synthetic-secret',async()=>{});await assert.rejects(()=>client.api('POST',`/v1/betaGroups/${GROUP}/relationships/builds`,{data:[{type:'builds',id}]},id),/assignment_uncertain/);assert.equal(calls,1)});
test('paginated or invalid inventory stops',async()=>{const c=clientFor(async()=>new Response(JSON.stringify({data:[],links:{next:'other'}})),()=> 'fake',async()=>{});await assert.rejects(()=>c.list(`/v1/apps/${APP}/betaGroups?limit=200`),/paginated_or_invalid_inventory/)});

test('identical normalized owner yields exact fixed audience with no distribution expansion',()=>{const hash=createHash('sha256').update('synthetic@example.invalid').digest('hex'); const expected=validateAudience(app,[group],fake,hash); assert.equal(expected.testerCount,1); assert.equal(expected.automaticDistribution,false); assert.equal(expected.appId,APP); assert.deepEqual(validateAudience(app,[group],[{...fake[0],attributes:{email:' Synthetic@Example.Invalid '}}],hash),expected); assert.throws(()=>validateAudience(app,[group],[...fake,...fake],hash));});

test('both prior exact details and no individual assignments',()=>{validateProcessed(prior,app,version,[],beta,'1');validateProcessed(prior2,app,version,[],beta,'2');assert.throws(()=>validateProcessed(prior2,app,version,[],beta,'1'));assert.throws(()=>validateProcessed(prior,app,version,[],beta,'2'));assert.throws(()=>validateProcessed(prior2,app,version,[{id}],beta,'2'));});

test('third prior detail must remain valid internal with no individual audience',()=>{validateProcessed(prior3,app,version,[],beta,'3');assert.throws(()=>validateProcessed(prior3,app,version,[{id}],beta,'3'));assert.throws(()=>validateProcessed(prior3,app,version,[],beta,'2'));assert.throws(()=>validateProcessed(prior3,app,version,[],beta));});

test('fourth prior detail must remain valid internal with no individual audience',()=>{validateProcessed(prior4,app,version,[],beta,'4');assert.throws(()=>validateProcessed(prior4,app,version,[{id}],beta,'4'));assert.throws(()=>validateProcessed(prior4,app,version,[],beta,'3'));assert.throws(()=>validateProcessed(prior4,app,version,[],beta));});
