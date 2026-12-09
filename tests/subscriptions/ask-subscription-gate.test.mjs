import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['supabase/functions/the-way-intelligence/subscriptionGate.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {authorizeAskRequest:run}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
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
