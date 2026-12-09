import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['supabase/functions/the-way-intelligence/subscriptionGate.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {authorizeAskRequest:run, verifiedBillingSessionId, requireActiveBillingSession}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const input={enabled:true,safetySupport:false,advanced:true,account:'bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',preview:async()=>({owner:false,subscription:true}),reserve:async args=>{assert.deepEqual(args,{p_account:input.account,p_owner:false,p_complimentary:true,p_advanced:true});return 'allowed'}};
test('disabled enforcement and detected safety support do not query billing',async()=>{
 const p=async()=>assert.fail('must not access billing');
 for(const flags of [{enabled:false},{safetySupport:true}])assert.equal(await run({...input,...flags,preview:p,reserve:p}),'allowed');
});
test('server preview flags and authenticated account drive quota',async()=>{
 assert.equal(await run(input),'allowed');
});
test('quota and premium denial preserved; invalid or unavailable state fails closed',async()=>{
 for(const r of ['upgrade_required','limit_reached','disabled','bad'])assert.equal(await run({...input,reserve:async()=>r}),r==='disabled'||r==='bad'?'unavailable':r);
 assert.equal(await run({...input,preview:async()=>({owner:true})}),'unavailable');
 assert.equal(await run({...input,preview:async()=>{throw Error('unavailable')}}),'unavailable');
});

const sid='aa60bd46-25f0-4baa-abe0-bbd09ffb2bf7';
const bearer=(claims)=>['e30',Buffer.from(JSON.stringify(claims)).toString('base64url'),'signature'].join('.');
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
 assert.equal(await run({...input,preview:async()=>{await requireActiveBillingSession(token,input.account,async()=>false);return input.preview()},reserve:async()=>assert.fail('must not reserve quota')}),'unavailable');
});
