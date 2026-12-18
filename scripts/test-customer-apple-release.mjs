import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
const account='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',other='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf8';
const product='com.rfgforge.solapath.plus.monthly';
async function harness(patch={}){
 const f={account,nativeEnabled:false,serverEnabled:false,checkoutEnabled:true,platform:'ios',claim:{status:'bound',transactionId:'8001',environment:'Production'},purchase:{status:'purchased',transactionId:'8001',signedTransaction:'fixture.purchase.signature'},restored:[{transactionId:'8001',signedTransaction:'fixture.purchase.signature'}],calls:[],...patch};
 globalThis.__customerRelease=f;
 const mocks={
 '@capacitor/core':`const f=globalThis.__customerRelease;export const Capacitor={getPlatform:()=>f.platform};export const registerPlugin=()=>({productionCheckoutStatus:async()=>({enabled:f.nativeEnabled}),productionPurchase:async x=>{f.calls.push(['purchase',x]);if(f.pauseOnSheet)f.checkoutEnabled=false;if(f.switchOnSheet)f.account=f.switchOnSheet;return f.purchase},productionRestore:async x=>{f.calls.push(['restore',x]);if(f.syncError)throw f.syncError;if(f.switchOnRead)f.account=f.switchOnRead;return {transactions:f.restored}},productionTransactions:async x=>{f.calls.push(['transactions',x]);if(f.switchOnRead)f.account=f.switchOnRead;return {transactions:f.restored}},productionFinish:async x=>{f.calls.push(['finish',x]);if(f.switchOnFinish)f.account=f.switchOnFinish}});`,
 '@/lib/supabase':`const f=globalThis.__customerRelease;export const supabase={auth:{getSession:async()=>({data:{session:{user:{id:f.account},access_token:'fixture-token'}}})},functions:{invoke:async(name,{body})=>{f.calls.push([body.action,name]);if(body.action==='status'&&f.statusOverride)return f.statusOverride;if(body.action==='status')return {data:f.serverEnabled?{status:'available',checkoutEnabled:f.checkoutEnabled,plan:'personal_plus'}:{status:'disabled',checkoutEnabled:false}};if(f.switchOnClaim)f.account=f.switchOnClaim;return {data:f.claim,error:f.claimError}}}};`
 };
 const b=await build({entryPoints:['src/lib/customerAppleSubscriptions.ts'],bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'fixture',setup(b){b.onResolve({filter:/^(@\/|@capacitor\/)/},args=>mocks[args.path]?{path:args.path,namespace:'fixture'}:undefined);b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:mocks[args.path],loader:'js'}))}}]});
 const module=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64')+'#'+Math.random());
 return {module,f};
}
test('native release lock blocks purchase and server access even if server is enabled',async()=>{
 const {module,f}=await harness({serverEnabled:true});
 assert.deepEqual(await module.loadCustomerBillingStatus(),{enabled:false});
 await assert.rejects(module.purchaseCustomerMembership(product),/billing_disabled/);
 assert.deepEqual(f.calls,[]);
});
test('server release lock blocks native checkout and restore',async()=>{
 const {module,f}=await harness({nativeEnabled:true});
 await assert.rejects(module.purchaseCustomerMembership(product),/billing_disabled/);
 await assert.rejects(module.restoreCustomerMembership(true),/billing_disabled/);
 assert.ok(f.calls.every(c=>c[0]==='status'));
});
test('exact durable acknowledgement required before native finish',async()=>{
 const {module,f}=await harness({nativeEnabled:true,serverEnabled:true});
 assert.equal(await module.purchaseCustomerMembership(product),'verified');
 assert.deepEqual(f.calls.map(c=>c[0]),['status','purchase','claim','finish']);
 assert.deepEqual(f.calls.at(-1)[1],{accountToken:account,transactionId:'8001'});
});
test('unconfirmed, mismatched, sandbox or cancelled purchase never finishes',async()=>{
 for(const claim of [{status:'bound',transactionId:'9999',environment:'Production'},{status:'bound',transactionId:'8001',environment:'Sandbox'},{status:'retry'}]){
  const {module,f}=await harness({nativeEnabled:true,serverEnabled:true,claim});
  await assert.rejects(module.purchaseCustomerMembership(product),/verification_unconfirmed/);
  assert.ok(!f.calls.some(c=>c[0]==='finish'));
 }
 for(const status of ['cancelled','pending']){
  const {module,f}=await harness({nativeEnabled:true,serverEnabled:true,purchase:{status}});
  assert.equal(await module.purchaseCustomerMembership(product),status);
  assert.ok(!f.calls.some(c=>['claim','finish'].includes(c[0])));
 }
});
test('account switch during verification leaves transaction unfinished',async()=>{
 const {module,f}=await harness({nativeEnabled:true,serverEnabled:true,switchOnClaim:other});
 await assert.rejects(module.purchaseCustomerMembership(product),/account_changed/);
 assert.ok(!f.calls.some(c=>c[0]==='finish'));
});
test('restore is explicit; unresolved transactions remain unfinished',async()=>{
 const {module,f}=await harness({nativeEnabled:true,serverEnabled:true,claim:{status:'retry'}});
 assert.deepEqual(await module.restoreCustomerMembership(true),{verified:0,unresolved:1});
 assert.ok(f.calls.some(c=>c[0]==='restore'));
 assert.ok(!f.calls.some(c=>c[0]==='finish'));
 const g=await harness({nativeEnabled:true,serverEnabled:true});
 assert.deepEqual(await g.module.restoreCustomerMembership(false),{verified:1,unresolved:0});
 assert.ok(!g.f.calls.some(c=>c[0]==='restore'));
});
test('status is refreshed before purchase and pause preserves Restore and transaction recovery',async()=>{
 const {module:m,f}=await harness({nativeEnabled:true,serverEnabled:true});
 assert.equal((await m.loadCustomerBillingStatus()).checkoutEnabled,true);
 f.checkoutEnabled=false;
 await assert.rejects(m.purchaseCustomerMembership(product),/checkout_paused/);
 assert.deepEqual(await m.loadCustomerBillingStatus(),{enabled:true,checkoutEnabled:false,plan:'personal_plus'});
 assert.deepEqual(await m.restoreCustomerMembership(true),{verified:1,unresolved:0});
 assert.deepEqual(await m.restoreCustomerMembership(false),{verified:1,unresolved:0});
 assert.ok(!f.calls.some(c=>c[0]==='purchase'));
 assert.equal(f.calls.filter(c=>c[0]==='finish').length,2);
 f.checkoutEnabled=true;
 assert.equal(await m.purchaseCustomerMembership(product),'verified');
});
test('a pause after StoreKit opens does not strand a durably acknowledged transaction',async()=>{
 const {module:m,f}=await harness({nativeEnabled:true,serverEnabled:true,pauseOnSheet:true});
 assert.equal(await m.purchaseCustomerMembership(product),'verified');
 assert.deepEqual(f.calls.map(c=>c[0]),['status','purchase','claim','finish']);
 await assert.rejects(m.purchaseCustomerMembership(product),/checkout_paused/);
 assert.equal(f.calls.filter(c=>c[0]==='purchase').length,1);
});
test('paused Restore cannot finish a transaction for a different signed-in user',async()=>{
 const {module:m,f}=await harness({nativeEnabled:true,serverEnabled:true,checkoutEnabled:false,switchOnClaim:other});
 await assert.rejects(m.restoreCustomerMembership(true),/account_changed/);
 assert.ok(!f.calls.some(c=>c[0]==='finish'));
});
test('empty results belong only to the account that started Restore or transaction recovery',async()=>{
 for(const explicit of [true,false]){
  const opts={nativeEnabled:true,serverEnabled:true,checkoutEnabled:false,restored:[]};
  const {module:m,f}=await harness({...opts,switchOnRead:other});
  await assert.rejects(m.restoreCustomerMembership(explicit),/account_changed/);
  assert.deepEqual(f.calls.map(c=>c[0]),['status',explicit?'restore':'transactions']);
  f.switchOnRead=null;
  f.account=account;
  assert.deepEqual(await m.restoreCustomerMembership(explicit),{verified:0,unresolved:0});
 }
});
test('a switch during the last finish cannot display the old account’s verified result',async()=>{
 const {module:m,f}=await harness({nativeEnabled:true,serverEnabled:true,checkoutEnabled:false,switchOnFinish:other});
 await assert.rejects(m.restoreCustomerMembership(true),/account_changed/);
 assert.deepEqual(f.calls.map(c=>c[0]),['status','restore','claim','finish']);
 assert.equal(f.calls.at(-1)[1].accountToken,account);
});
test('missing or non-boolean checkout permission never opens Apple',async()=>{
 for(const checkoutEnabled of [null,undefined,1,'true']){
  const {module:m,f}=await harness({nativeEnabled:true,serverEnabled:true,checkoutEnabled});
  await assert.rejects(m.purchaseCustomerMembership(product),/plan_unavailable/);
  assert.deepEqual(f.calls.map(c=>c[0]),['status']);
 }
});
test('native release lock is false and production methods do not weaken sandbox guards',()=>{
 const source=readFileSync('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift','utf8');
 assert.match(source,/productionCheckoutCompiled = false/);
 assert.match(source,/SolapathProductionCheckout/);
 assert.match(source,/app\.environment == \.production/);
 assert.match(source,/transaction\.environment == \.sandbox/);
 const purchase=source.slice(source.indexOf('@objc func productionPurchase'),source.indexOf('private func productionSamples'));
 assert.ok(purchase.indexOf('try await productionAppVerified()')<purchase.indexOf('product.purchase('));
 assert.doesNotMatch(purchase,/await tx\.finish/);
});

test('explicit sync failure permits a separate receipt check without another sync or a purchase',async()=>{
 for(const claim of [{status:'bound',transactionId:'8001',environment:'Production'},
   {status:'already_bound',transactionId:'8001',environment:'Production'},
   {status:'bound',transactionId:'8001',environment:'Sandbox'}]){
  const syncError=Error('SKInternalErrorDomain:21');
  const {module:m,f}=await harness({nativeEnabled:true,serverEnabled:true,checkoutEnabled:false,claim,syncError});
  await assert.rejects(m.restoreCustomerMembership(true),e=>e===syncError);
  assert.deepEqual(f.calls.map(c=>c[0]),['status','restore']);
  const accepted=claim.environment==='Production';
  assert.deepEqual(await m.restoreCustomerMembership(false),accepted?{verified:1,unresolved:0}:{verified:0,unresolved:1});
  assert.deepEqual(f.calls.map(c=>c[0]),['status','restore','status','transactions','claim',...(accepted?['finish']:[])]);
  assert.equal(f.calls[3][1].accountToken,account);
 }
});
test('receipt checks require release authorization and use only verified account-scoped transactions',async()=>{
 for(const flags of [{nativeEnabled:false,serverEnabled:true},{nativeEnabled:true,serverEnabled:false}]){
  const {module:m,f}=await harness(flags);
  await assert.rejects(m.restoreCustomerMembership(false),/billing_disabled/);
  assert.ok(f.calls.every(c=>c[0]==='status'));
 }
 const swift=readFileSync('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift','utf8');
 const reader=swift.slice(swift.indexOf('private func productionSamples('),swift.indexOf('@objc func productionRestore('));
 assert.match(reader,/try await productionAppVerified\(\)/);
 assert.match(reader,/Transaction\.currentEntitlements/);
 assert.match(reader,/Transaction\.unfinished/);
 assert.equal(reader.match(/case \.verified\(let tx\) = result, tx\.environment == \.production, tx\.appAccountToken == token, productIDs\.contains\(tx\.productID\)/g)?.length,2);
 assert.doesNotMatch(reader,/AppStore\.sync|AppTransaction\.refresh|\.purchase\(|\.finish\(/);
});

for(const status of ['cancelled','pending','purchased']){
 test('checkout result '+status+' stays with the account that opened the sheet',async()=>{
  const {module:m,f}=await harness({nativeEnabled:true,serverEnabled:true,switchOnSheet:other});
  f.purchase.status=status;
  await assert.rejects(m.purchaseCustomerMembership(product),/account_changed/);
  assert.deepEqual(f.calls.map(c=>c[0]),['status','purchase']);
  assert.equal(f.calls[1][1].accountToken,account);
  f.account=account;f.switchOnSheet=null;f.purchase.status='cancelled';
  assert.equal(await m.purchaseCustomerMembership(product),'cancelled');
 });
}
test('a purchase finished during an account switch never reports success to the new account',async()=>{
 const {module:m,f}=await harness({nativeEnabled:true,serverEnabled:true,switchOnFinish:other});
 await assert.rejects(m.purchaseCustomerMembership(product),/account_changed/);
 assert.deepEqual(f.calls.map(c=>c[0]),['status','purchase','claim','finish']);
 assert.deepEqual(f.calls.at(-1)[1],{accountToken:account,transactionId:'8001'});
 f.account=account;f.switchOnFinish=null;f.restored=[];
 assert.deepEqual(await m.restoreCustomerMembership(false),{verified:0,unresolved:0});
 assert.equal(f.calls.filter(c=>c[0]==='finish').length,1);
});

for(const [name,response] of [
 ['offline',{error:new Error('private')}],['partial status',{data:{status:'available',plan:'family'}}],
 ['invalid plan',{data:{status:'available',plan:'invalid',checkoutEnabled:true}}],
 ['server unavailable',{data:{status:'unavailable'}}]
])test(name+' keeps checkout closed and reports that plan lookup can be retried',async()=>{
 const {module:m,f}=await harness({nativeEnabled:true,serverEnabled:true,statusOverride:response});
 assert.deepEqual(await m.loadCustomerBillingStatus(),{enabled:false,unavailable:true});
 await assert.rejects(m.purchaseCustomerMembership(product),/plan_unavailable/);
 assert.deepEqual(f.calls.map(c=>c[0]),['status','status']);
 f.statusOverride=null;
 assert.equal((await m.loadCustomerBillingStatus()).plan,'personal_plus');
});
test('the explicit release lock stays distinct from a failed lookup',async()=>{
 const {module:m}=await harness({nativeEnabled:true,serverEnabled:false});
 assert.deepEqual(await m.loadCustomerBillingStatus(),{enabled:false});
});
