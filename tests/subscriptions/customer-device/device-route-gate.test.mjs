import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDeviceRoute} from './device-route-gate.mjs';
const project='https://axlfbhiedcrefyffmfvs.supabase.co',native='capacitor://localhost',now=1780000000000;
const email='solapath-owner-features-20261221-ownera@example.invalid',peer='solapath-owner-features-20261221-adultb@example.invalid',id='11111111-1111-1111-1111-111111111111',id2='22222222-2222-2222-2222-222222222222';
const route='the-way-intelligence',url=project+'/functions/v1/'+route;
const config=()=>({project:'axlfbhiedcrefyffmfvs',marker:'customer-device-qualification-v1',issuedAt:now-500,expiresAt:now+300000,route,releaseEnabled:false,providerCalls:0,familyMutations:false,fixtures:[{email,id,createdAt:now-800},{email:peer,id:id2,createdAt:now-800}]});
const user=()=>({id,email,created_at:new Date(now-800).toISOString(),app_metadata:{solapath_fixture:'customer-device-qualification-v1'}});
function fixture(overrides={}){
 const calls={auth:0,handler:0};
 const opts={project,authKey:'sb_publishable_review_mock_only_key',binding:config(),clock:()=>now,async request(u,init){
  calls.auth++;assert.equal(u,project+'/auth/v1/user');assert.equal(init.redirect,'error');assert.equal(init.headers.authorization,'Bearer aa.bb.cc');
  return {status:200,url:u,redirected:false,json:async()=>user()};
 },async handle(req){calls.handler++;assert.deepEqual(await req.json(),{question:'synthetic'});
  return Response.json({ok:true},{headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Credentials':'true','set-cookie':'bad=1'}})},...overrides};
 return {calls,gate:createDeviceRoute(opts)};
}
const request=(method='POST',headers={},u=url,body=JSON.stringify({question:'synthetic'}))=>new Request(u,{method,headers:{origin:native,authorization:'Bearer aa.bb.cc','content-type':'application/json',...headers},...(method==='POST'?{body}:{})});
test('native OPTIONS only approves fixed CORS headers, no auth or handler call',async()=>{
 const {calls,gate}=fixture();
 const res=await gate(request('OPTIONS',{'access-control-request-method':'POST','access-control-request-headers':'authorization,apikey,x-client-info,content-type'}));
 assert.equal(res.status,204);assert.equal(res.headers.get('access-control-allow-origin'),native);assert.equal(res.headers.get('access-control-max-age'),'0');assert.deepEqual(calls,{auth:0,handler:0});
});
test('wrong origin, requested method, header or query denied',async()=>{
 for(const r of [request('OPTIONS',{origin:'https://evil.invalid','access-control-request-method':'POST','access-control-request-headers':'authorization,apikey'}),request('OPTIONS',{'access-control-request-method':'DELETE','access-control-request-headers':'authorization,apikey'}),request('OPTIONS',{'access-control-request-method':'POST','access-control-request-headers':'authorization,apikey,arbitrary'}),request('POST',{},url+'?spoof=true')]){
  const {gate,calls}=fixture();assert.equal((await gate(r)).status,403);assert.deepEqual(calls,{auth:0,handler:0});
 }
});
test('verified exact fixture reaches handler and wildcard credentials are stripped',async()=>{
 const {gate,calls}=fixture();const res=await gate(request());
 assert.equal(res.status,200);assert.deepEqual(await res.json(),{ok:true});assert.equal(res.headers.get('access-control-allow-origin'),native);assert.equal(res.headers.get('access-control-allow-credentials'),null);assert.equal(res.headers.get('set-cookie'),null);assert.deepEqual(calls,{auth:1,handler:1});
});
test('wrong verified user id, marker, email, stale creation, no handler',async()=>{
 for(const mutate of [u=>({...u,id:id2}),u=>({...u,email:'unknown@example.invalid'}),u=>({...u,app_metadata:{},user_metadata:{solapath_fixture:'customer-device-qualification-v1'}}),u=>({...u,created_at:new Date(now-50000).toISOString()})]){
  const {gate,calls}=fixture({request:async u=>({status:200,url:u,redirected:false,json:async()=>mutate(user())})});
  assert.equal((await gate(request())).status,403);assert.equal(calls.handler,0);
 }
});
test('invalid binding, route, body or bearer never reaches handler',async()=>{
 const {gate,calls}=fixture();
 assert.equal((await gate(request('POST',{authorization:'Bearer bad'}))).status,401);
 assert.equal((await gate(request('POST',{},project+'/functions/v1/delete-account'))).status,403);
 assert.equal((await gate(request('POST',{},url,'[]'))).status,400);
 assert.equal((await gate(request('POST',{},url,JSON.stringify({body:'x'.repeat(64001)})))).status,413);
 for(const binding of [{...config(),expiresAt:now},{...config(),releaseEnabled:true},{...config(),providerCalls:1},{...config(),familyMutations:true}]){
  const changed=fixture({binding});assert.equal((await changed.gate(request())).status,403);
 }
 assert.deepEqual(calls,{auth:0,handler:0});
});
test('expired after authorization, redirect or handler failure refuses response',async()=>{
 let ticks=0;
 const expired=fixture({clock:()=>++ticks<2?now:now+300001});
 assert.equal((await expired.gate(request())).status,403);assert.equal(expired.calls.handler,0);
 ticks=0;const duringHandler=fixture({clock:()=>++ticks<3?now:now+300001});assert.equal((await duringHandler.gate(request())).status,403);assert.equal(duringHandler.calls.handler,1);
 const redirected=fixture({request:async u=>({status:200,url:u,redirected:true,json:async()=>user()})});assert.equal((await redirected.gate(request())).status,401);
 const failure=fixture({handle:()=>{throw Error('private')}});const res=await failure.gate(request());assert.equal(res.status,503);assert.deepEqual(await res.json(),{error:'qualification_closed'});
});

