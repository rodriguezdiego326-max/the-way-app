import test from 'node:test';
import assert from 'node:assert/strict';
import {checkBuilds,guardRequest,readInventory} from './owner-inventory.mjs';
const A='a54596bf-7248-4e60-a144-2312b631bfb0',B='b54596bf-7248-4e60-a144-2312b631bfb0',C='c54596bf-7248-4e60-a144-2312b631bfb0';
const build=(id,n,audience='INTERNAL_ONLY',state='VALID')=>({type:'builds',id,attributes:{version:String(n),buildAudienceType:audience,processingState:state}});
const old=build(A,354),latest=build(B,355);
test('candidate number is separate from regular app number and exact last assigned Staging record is validated',()=>{
 assert.equal(checkBuilds([old,latest],[latest],[]).buildNumber,364);
 assert.equal(checkBuilds([old,latest],[latest],[]).previousBuildId,B);
});
test('reject target already used, changed prior, and pending uploads',()=>{
 for(const builds of [[old,latest,build(C,364)],[old,latest,build(C,356)],[old],[old,build(B,355,'APP_STORE_ELIGIBLE')],[old,build(B,355,'INTERNAL_ONLY','PROCESSING')]])
  assert.throws(()=>checkBuilds(builds,[builds.at(-1)],[]));
 assert.throws(()=>checkBuilds([old,latest],[latest],[{id:C}]));
});
test('reject unassigned previous, foreign assignment and duplicates',()=>{
 for(const [builds,assigned] of [[[old,latest],[old]],[[old,latest],[latest,build(C,350)]],[[old,latest,latest],[latest]],[[old,latest],[latest,latest]]])
  assert.throws(()=>checkBuilds(builds,assigned,[]));
});
test('request guard forbids every mutation and unapproved reads',()=>{
 for(const [method,path,body] of [['POST','/v1/apps/6845691284'],['GET','/v1/apps/6803636196'],['GET','/v1/apps/6845691284',{}],['GET','/v1/betaTesters']])
  assert.throws(()=>guardRequest(method,path,body));
 guardRequest('GET','/v1/apps/6845691284');
});
test('read inventory fails closed on pagination, malformed documents or audience rejection',async()=>{
 const reader=async path=>({data:path.includes('relationships/builds')?[latest]:path.includes('/v1/builds?')?[old,latest]:path==='/v1/apps/6845691284'?{}:[]});
 const result=await readInventory(reader,()=>({ownerOnly:true}));assert.equal(result.audience.ownerOnly,true);
 await assert.rejects(readInventory(async path=>({...await reader(path),links:{next:'synthetic'}}),()=>({})));
 await assert.rejects(readInventory(async()=>({data:null}),()=>({})));
 await assert.rejects(readInventory(reader,()=>{throw Error('wrong audience')}));
});
