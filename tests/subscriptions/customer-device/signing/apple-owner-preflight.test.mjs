import test from 'node:test';
import assert from 'node:assert/strict';
import {planBuilds,planInventory,guardRead,inventoryPaths,uploadLookup,verifySameInventory,inspectInventory} from './apple-owner-preflight.mjs';
import {APP,BUNDLE,GROUP} from '../../../sermon-normal-app-delivery/owner.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const row=(n,v,state='VALID',audience='INTERNAL_ONLY')=>({id:id(n),type:'builds',attributes:{version:String(v),processingState:state,buildAudienceType:audience}});
const link=x=>({id:x.id,type:'builds'});
test('unsigned placeholder is never treated as allocated Apple number',()=>{
 const prior=row(1,355);
 const p=planBuilds([prior],[link(prior)]);
 assert.equal(p.highest,355);assert.equal(p.proposedBuild,364);
 assert.equal(planBuilds([row(2,370)],[link(row(2,370))]).proposedBuild,371);
});
test('newest must be valid, internal and assigned to exact existing group',()=>{
 const prior=row(1,355);
 for(const latest of [row(2,356,'PROCESSING'),row(2,356,'VALID','APP_STORE_ELIGIBLE'),row(2,356)])assert.throws(()=>planBuilds([prior,latest],[link(prior)]),/not_owner_ready/);
 assert.throws(()=>planBuilds([prior,row(2,355)],[link(prior)]),/not_owner_ready/);
});
test('duplicates, unknown relationships and malformed versions deny',()=>{
 const a=row(1,355),b=row(2,356);
 assert.throws(()=>planBuilds([a,a],[link(a)]),/duplicate/);
 assert.throws(()=>planBuilds([a],[link(a),link(a)]),/duplicate/);
 assert.throws(()=>planBuilds([a],[link(b)]),/relationship/);
 assert.throws(()=>planBuilds([row(1,'3.4')],[link(a)]),/invalid_build_number/);
});
test('only six exact approved reads; all assignment and upload writes refuse',()=>{
 for(const path of Object.values(inventoryPaths))guardRead('GET',path);
 guardRead('GET',uploadLookup(364),364);
 for(const path of [...Object.values(inventoryPaths),uploadLookup(364)])for(const method of ['POST','PATCH','DELETE'])assert.throws(()=>guardRead(method,path,364),/unapproved/);
 assert.throws(()=>guardRead('GET',uploadLookup(365),364),/unapproved/);
 assert.throws(()=>guardRead('GET','/v1/apps/6803636196'),/unapproved/);
});
test('owner audience cannot expand or substitute tester',()=>{
 const app={id:APP,type:'apps',attributes:{bundleId:BUNDLE,name:'SOLAPATH Staging'}};
 const group={id:GROUP,type:'betaGroups',attributes:{name:'SOLAPATH Staging - Owner',isInternalGroup:true,hasAccessToAllBuilds:false}};
 const a=row(1,355);const x={app,groups:[group],testers:[],builds:[a],assigned:[link(a)]};
 assert.throws(()=>planInventory(x),/wrong_owner_tester/);
 assert.throws(()=>planInventory({...x,groups:[group,group]}),/wrong_owner_group/);
 assert.throws(()=>planInventory({...x,groups:[{...group,attributes:{...group.attributes,hasAccessToAllBuilds:true}}]}),/wrong_owner_scope/);
 assert.throws(()=>planInventory({...x,app:{...app,id:'6803636196'}}),/wrong_staging_app/);
});
test('incomplete API pagination and non-success are fail closed',async()=>{
 await assert.rejects(inspectInventory(async()=>new Response(JSON.stringify({data:[],links:{next:'https://example.invalid'}}))),/invalid_apple_record|incomplete_apple_inventory/);
 await assert.rejects(inspectInventory(async()=>new Response('',{status:401})),/apple_http_denied/);
});
test('inventory and exact source drift prevent recheck',()=>{
 const a={status:'STAGING_OWNER_READ_ONLY_PREFLIGHT',inventoryDigest:'a',proposedBuild:364,sourceCommit:'one'};
 verifySameInventory(a,{...a});
 for(const change of [{inventoryDigest:'b'},{proposedBuild:365},{sourceCommit:'two'},{status:'other'}])assert.throws(()=>verifySameInventory(a,{...a,...change}),/drift/);
});
