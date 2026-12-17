import {readFileSync} from 'node:fs';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
const compiled=await build({entryPoints:[fileURLToPath(new URL('./authenticated-subscription-api.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
const {makeAuthenticatedSubscriptionHandler:make}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const db=new PGlite();await db.exec('create role anon;create role authenticated;create role service_role;');
for(const p of ['entitlement-storage.sql','purchase-ownership-binding.sql','authenticated-subscription-api.sql'])await db.exec(readFileSync(new URL(p,import.meta.url),'utf8'));
after(()=>db.close());
const uid='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',other='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf8',bundle='com.rfgforge.solapath',now=Date.now(),iso=t=>new Date(t).toISOString();
const tx={environment:'Production',bundleId:bundle,type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',originalTransactionId:'7001',transactionId:'8001',appAccountToken:uid,productId:bundle+'.plus.monthly',purchaseDate:now-86400000,expiresDate:now+86400000,signedDate:now-1000};
async function rpc(sql,args=[],role='service_role'){await db.exec('set role '+role);try{return (await db.query(sql,args)).rows}finally{await db.exec('reset role')}}
function fixture(){
 const calls=[];
 const deps={checkoutEnabled:()=>true,authenticate:async token=>token==='valid'?uid:token==='other'?other:null,enabled:async()=>{calls.push('gate');return (await rpc('select public.billing_release_enabled() enabled'))[0].enabled},
 apple:()=>{calls.push('apple');return {environment:'Production',appAppleId:6803636196,verifyAndDecodeTransaction:async jws=>({...tx,transactionId:jws==='old.proof.signature'?'7999':tx.transactionId}),getAllSubscriptionStatuses:async()=>({environment:'Production',appAppleId:6803636196,bundleId:bundle,data:[{lastTransactions:[{originalTransactionId:'7001',status:1,signedTransactionInfo:'current.tx.signature'}]}]})}},
 resolve:async id=>(await rpc('select public.billing_resolve_purchaser($1) p',[id]))[0].p,
 write:async o=>{calls.push('write');return (await rpc('select public.billing_bind_purchase($1,$2,$3,$4,$5,$6,$7) r',[o.originalTransactionId,o.accountId,o.transactionId,iso(o.observedAtMs),iso(o.signedAtMs),o.productId,iso(o.expiresAtMs)]))[0].r},now:()=>now};
 return {handler:make(deps),deps,calls};
}
const request=(body,token='valid',options={})=>new Request('https://example.invalid',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body),...options});
test('unauthenticated, oversized and injected account/status fields cannot reach Apple',async()=>{
 const f=fixture();
 for(const [r,status] of [[request({action:'status'},'invalid'),401],[request({action:'claim',signedTransaction:'a.b.c',accountId:other}),400],[request({action:'status',plan:'family'}),400],[request({action:'claim',signedTransaction:'a.b.c'},{},{headers:{authorization:'Bearer valid','content-type':'text/plain'}}),415],[request({action:'status' },'valid',{body:'x'.repeat(67585)}),413]])assert.equal((await f.handler(r)).status,status);
 assert.deepEqual(f.calls,[]);
});
test('release off by default; status is safe and claim cannot reach Apple',async()=>{
 const f=fixture();assert.deepEqual(await (await f.handler(request({action:'status'}))).json(),{status:'disabled',checkoutEnabled:false});
 assert.equal((await f.handler(request({action:'claim',signedTransaction:'a.b.c'}))).status,403);assert.ok(!f.calls.includes('apple'));
});
test('claim uses session owner and durable result; returned ID matches presented proof',async()=>{
 await db.exec('update billing_candidate.purchase_binding_config set enabled=true');
 const f=fixture();const res=await f.handler(request({action:'claim',signedTransaction:'old.proof.signature'}));
 assert.equal(res.status,200);assert.deepEqual(await res.json(),{status:'bound',transactionId:'7999',environment:'Production'});
 assert.deepEqual(await (await f.handler(request({action:'status'}))).json(),{status:'available',checkoutEnabled:true,plan:'personal_plus'});
 assert.equal((await f.handler(request({action:'claim',signedTransaction:'old.proof.signature'},'other'))).status,403);
 assert.deepEqual(await (await f.handler(request({action:'status'},'other'))).json(),{status:'available',checkoutEnabled:true,plan:'free'});
});
test('checkout pause preserves the ledger and allows verified receipt recovery only for its owner',async()=>{
 const f=fixture();
 const status=async(token='valid')=>(await f.handler(request({action:'status'},token))).json();
 const snapshot=async()=> (await db.query('select * from billing_candidate.observations order by observed_at')).rows;
 await db.exec('update billing_candidate.purchase_binding_config set enabled=true');
 const seed=await f.handler(request({action:'claim',signedTransaction:'old.proof.signature'}));
 assert.equal(seed.status,200);
 const initial=await snapshot();
 assert.equal(initial.length,1);
 const paused={status:'available',checkoutEnabled:false,plan:'personal_plus'};
 for(const signal of [undefined,()=>false,()=>{throw Error('configuration unavailable')}]) {
  f.deps.checkoutEnabled=signal;
  assert.deepEqual(await status(),paused);
 }
 assert.deepEqual(await status('other'),{...paused,plan:'free'});
 assert.equal((await f.handler(request({action:'status',checkoutEnabled:true}))).status,400);
 assert.equal((await f.handler(request({action:'claim',signedTransaction:'old.proof.signature'},'other'))).status,403);
 const receipt=await f.handler(request({action:'claim',signedTransaction:'old.proof.signature'}));
 assert.deepEqual(await receipt.json(),{status:'already_bound',transactionId:'7999',environment:'Production'});
 f.deps.checkoutEnabled=()=>true;
 assert.deepEqual(await status(),{...paused,checkoutEnabled:true});
 assert.deepEqual(await snapshot(),initial);
});
test('ambiguous storage or auth infrastructure failure never acknowledges a transaction',async()=>{
 const f=fixture();f.deps.write=async()=>{throw Error('private payload')};
 let r=await make(f.deps)(request({action:'claim',signedTransaction:'a.b.c'}));assert.equal(r.status,503);assert.deepEqual(await r.json(),{status:'retry'});
 f.deps.authenticate=async()=>{throw Error('auth unavailable')};
 r=await make(f.deps)(request({action:'status'}));assert.equal(r.status,503);
});
test('public database bridges require service role and use invoker rights',async()=>{
 for(const role of ['anon','authenticated'])for(const sql of ['select public.billing_release_enabled()','select public.billing_resolve_purchaser(null)','select public.billing_bind_purchase(null,null,null,null,null,null,null)'])await assert.rejects(rpc(sql,[],role),/permission denied/);
 const rows=(await db.query("select prosecdef from pg_proc where proname in ('billing_release_enabled','billing_resolve_purchaser','billing_bind_purchase')")).rows;
 assert.equal(rows.length,3);assert.ok(rows.every(r=>!r.prosecdef));
});

test('family action identity comes from verified session and rejects extra actor fields',async()=>{
 const f=fixture(),calls=[];
 f.deps.family=async(a,action)=>{calls.push([a,action]);return action.action==='family_list'?[]:true;};
 f.deps.enabled=async()=>true;
 const h=make(f.deps),invite={action:'family_invite',familyId:other,recipientId:other};
 assert.equal((await h(request({...invite,actorId:other}))).status,400);
 assert.equal((await h(request({action:'family_accept',invitationId:'bad'}))).status,400);
 assert.equal((await h(request({action:'family_list'},'invalid'))).status,401);
 assert.equal((await h(request(invite))).status,200);
 assert.deepEqual(calls,[[uid,invite]]);
 assert.equal((await h(request({action:'family_accept',invitationId:uid},'other'))).status,200);
 assert.equal(calls.at(-1)[0],other);
 f.deps.enabled=async()=>false;
 assert.equal((await h(request({action:'family_list'}))).status,403);
 assert.equal((await h(request({action:'family_revoke',invitationId:uid}))).status,200);
});
