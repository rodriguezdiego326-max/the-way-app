import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['supabase/functions/the-way-intelligence/subscriptionGate.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {authorizeAskRequest:run, verifiedBillingSessionId, requireActiveBillingSession}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const account='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7';
const sid='aa60bd46-25f0-4baa-abe0-bbd09ffb2bf7';
const bearer=claims=>['e30',Buffer.from(JSON.stringify(claims)).toString('base64url'),'fixture'].join('.');
const input={enabled:true,safetySupport:false,advanced:true,account,
 verifiedBearer:bearer({sub:account,session_id:sid,aal:'aal1'})};

test('disabled enforcement and detected safety support do not query billing',async()=>{
 for(const flags of [{enabled:false},{safetySupport:true}]){
  let calls=0;
  assert.equal(await run({...input,...flags,reserve:async()=>{calls++;return 'allowed'}}),'allowed');
  assert.equal(calls,0);
 }
});
test('only authenticated account, bound session, exact MFA and requested depth drive reservation',async()=>{
 for(const aal of ['aal1','aal2','AAL2',undefined]){
  const calls=[];
  const verifiedBearer=bearer({sub:account,session_id:sid,aal});
  assert.equal(await run({...input,verifiedBearer,owner:true,complimentary:true,
   reserve:async args=>{calls.push(args);return 'allowed'}}),'allowed');
  assert.deepEqual(calls,[{p_account:account,p_session:sid,p_aal2:aal==='aal2',p_advanced:true}]);
 }
});
test('quota and premium denial preserved, invalid replies and service failures close access',async()=>{
 for(const result of ['upgrade_required','limit_reached','disabled','bad',null,true,{allowed:true}]){
  const expected=['upgrade_required','limit_reached'].includes(result)?result:'unavailable';
  assert.equal(await run({...input,reserve:async()=>result}),expected);
 }
 assert.equal(await run({...input,reserve:async()=>{throw Error('unavailable')}}),'unavailable');
});
test('no reservation for a missing, mismatched or malformed session',async()=>{
 let calls=0;
 for(const verifiedBearer of [undefined,'bad',bearer({sub:sid,session_id:sid}),bearer({sub:account}),bearer({sub:account,session_id:'bad'})]){
  assert.equal(await run({...input,verifiedBearer,reserve:async()=>{calls++;return 'allowed'}}),'unavailable');
 }
 assert.equal(calls,0);
});

test('verified bearer must bind to authenticated account and valid session UUID',()=>{
 const token=bearer({sub:input.account,session_id:sid});
 assert.equal(verifiedBillingSessionId(token,input.account),sid);
 for(const t of ['not-a-token',bearer({sub:sid,session_id:sid}),bearer({sub:input.account}),bearer({sub:input.account,session_id:'bad'})])assert.equal(verifiedBillingSessionId(t,input.account),null);
});
test('billing session check fails closed before membership and quota work',async()=>{
 const token=bearer({sub:input.account,session_id:sid});
 await requireActiveBillingSession(token,input.account,async args=>{assert.deepEqual(args,{p_account:input.account,p_session:sid});return true});
 for(const check of [async()=>false,async()=>null,async()=>{throw Error('database unavailable')}])await assert.rejects(requireActiveBillingSession(token,input.account,check));
 await assert.rejects(requireActiveBillingSession('bad',input.account,async()=>assert.fail('must not query invalid session')));
});
