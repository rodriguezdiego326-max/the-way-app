// Read exactly one sanitized SQL result on stdin. No live credentials or network.
// Use the deployed RPC response as input to both real client modules.
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const rows=JSON.parse(readFileSync(0,'utf8'));
assert.ok(Array.isArray(rows)&&rows.length===1);
const {membership}=rows[0];
assert.deepEqual(Object.keys(membership).sort(),['evaluatedAt','expiresAt','familyAccess','plan','renewalCheckUntil','verifiedApplePurchase']);
assert.equal(membership.verifiedApplePurchase,true);
assert.equal(membership.familyAccess,Date.parse(membership.expiresAt)>Date.parse(membership.evaluatedAt));
assert.equal(membership.plan,membership.familyAccess?'family':'free');
const modules={
  '@/lib/secureStorage':'export const checkoutStorage={read:async()=>null}',
  '@/lib/supabase':`
    export const supabase={
      auth:{getSession:async()=>({data:{session:{user:{id:'71000000-0000-4000-8000-000000000001'}}}})},
      rpc:name=>({abortSignal:async signal=>{
        if(name!=='get_my_staging_sandbox_membership'||signal.aborted)throw Error('unexpected RPC');
        return {data:globalThis.responseFixture};
      }}),
      functions:{invoke:async(name,{body})=>{
        if(name!=='apple-subscription-production'||body.action!=='status')throw Error('unexpected action');
        globalThis.statusReads++;
        return {data:globalThis.responseFixture};
      }}
    }`,
  '@capacitor/core':`
    export const Capacitor={getPlatform:()=>'ios'};
    export const registerPlugin=()=>({
      productionCheckoutStatus:async()=>({enabled:true}),
      productionPurchase:async()=>{globalThis.sheetCalls++;throw Error('unexpected checkout')}
    })`
};
const built=await build({stdin:{contents:`export * from "./src/lib/stagingSandboxPlan.ts";
  export * from "./src/lib/customerAppleSubscriptions.ts";`,resolveDir:process.cwd()},
  write:false,bundle:true,format:'esm',platform:'node',
  define:{'import.meta.env.MODE':'"staging-recovery"','import.meta.env.VITE_STAGING_FAMILY_EXPIRY_TEST':'"true"'},
  plugins:[{name:'isolated',setup(b){
    b.onResolve({filter:/^@/},({path})=>Object.hasOwn(modules,path)?{path,namespace:'test'}:undefined);
    b.onLoad({filter:/.*/,namespace:'test'},({path})=>({contents:modules[path]}));
  }}]});
const client=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
globalThis.responseFixture=membership;
globalThis.statusReads=0;
globalThis.sheetCalls=0;
const staged=await client.loadStagingSandboxPlan();
assert.deepEqual(staged,membership);
const delay=client.stagingMembershipRecheckDelay(staged);
if(membership.familyAccess||membership.renewalCheckUntil)assert.ok(Number.isFinite(delay)&&delay>=100);
else assert.equal(delay,null);
assert.deepEqual(await client.loadCustomerBillingStatus(),{enabled:false,unavailable:true});
await assert.rejects(client.purchaseCustomerMembership('com.rfgforge.solapath.family.monthly'),/plan_unavailable/);
assert.equal(globalThis.statusReads,2);
assert.equal(globalThis.sheetCalls,0);
console.log(JSON.stringify({staging:staged.plan,customerBilling:false,sheetCalls:0,reevaluation:delay!==null}));
