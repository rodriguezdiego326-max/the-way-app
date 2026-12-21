import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureRoute,authLookup} from './bound-route.mjs';
let now=100000;
const id='a54596bf-7248-4e60-a144-2312b631bfb0',email='solapath-owner-features-bound-owner@example.invalid',createdAt=90000;
const binding={project:'axlfbhiedcrefyffmfvs',route:'memory-retrieval',marker:'customer-device-qualification-v1',issuedAt:now,expiresAt:now+1000,fixtures:[{id,email,createdAt}],releaseEnabled:false,providerCalls:0,familyMutations:false};
const user={id,email,created_at:new Date(createdAt).toISOString(),app_metadata:{solapath_fixture:binding.marker}};
const req=(method='POST',token='Bearer a.b.c',url='https://axlfbhiedcrefyffmfvs.supabase.co/functions/v1/memory-retrieval')=>new Request(url,{method,headers:{authorization:token,'content-type':'application/json'},...(method==='POST'?{body:'{"question":"Synthetic"}'}:{})});
const opts=(u=user)=>({lookup:async()=>u,handle:async r=>Response.json(await r.json()),now:()=>now});
test('exact id email immutable server marker and created time pass unchanged',async()=>{
 const result=await fixtureRoute(binding,'memory-retrieval',opts())(req());assert.equal(result.status,200);assert.deepEqual(await result.json(),{question:'Synthetic'});
});
test('peer, user-editable marker, renamed and replaced fixture denied',async()=>{
 for(const u of [{...user,id:'b54596bf-7248-4e60-a144-2312b631bfb0'},{...user,email:'other@example.invalid'},{...user,app_metadata:{},user_metadata:user.app_metadata},{...user,created_at:new Date(createdAt+1).toISOString()}]){
  const result=await fixtureRoute(binding,'memory-retrieval',opts(u))(req());assert.equal(result.status,403);
 }
});
test('expiry/method/query/invalid token fail without lookup or handler',async()=>{
 let calls=0;const f=fixtureRoute(binding,'memory-retrieval',{lookup:async()=>{calls++;return user},handle:async()=>{calls++;return new Response()},now:()=>now});
 assert.equal((await f(req('GET'))).status,403);assert.equal((await f(req('POST','oops'))).status,401);assert.equal((await f(req('POST','Bearer a.b.c','https://example.invalid/?secret=1'))).status,403);
 now=binding.expiresAt;assert.equal((await f(req())).status,403);now=binding.issuedAt;assert.equal(calls,0);
});
test('expiry during Auth response denies before handler',async()=>{
 const f=fixtureRoute(binding,'memory-retrieval',{lookup:async()=>{now=binding.expiresAt;return user},handle:async()=>{throw Error('must not run')},now:()=>now});
 assert.equal((await f(req())).status,403);now=binding.issuedAt;
});
test('different project, wrong route, unsafe release flags and duplicate identities rejected',()=>{
 for(const b of [{...binding,project:'wrong'},{...binding,route:'delete-account'},{...binding,releaseEnabled:true},{...binding,providerCalls:1},{...binding,familyMutations:true},{...binding,fixtures:[binding.fixtures[0],binding.fixtures[0]]},{...binding,expiresAt:binding.issuedAt+25*3600000}])assert.throws(()=>fixtureRoute(b,'memory-retrieval',opts()),/closed/);
});
test('Auth lookup is exact origin, public key only, no redirect',async()=>{
 const url='https://axlfbhiedcrefyffmfvs.supabase.co/auth/v1/user';
 const key='sb_publishable_abcdefghijklmnop123456789';
 const fetcher=async(u,o)=>{assert.equal(u,url);assert.equal(o.redirect,'error');assert.equal(o.headers.authorization,'Bearer a.b.c');assert.equal(o.headers.apikey,key);return {url,status:200,redirected:false,json:async()=>user}};
 assert.deepEqual(await authLookup(key,fetcher)('Bearer a.b.c'),user);
 assert.equal(await authLookup(key,async()=>({status:200,redirected:true,url}))('Bearer a.b.c'),null);
 assert.throws(()=>authLookup('sb_secret_invalid'));
});
