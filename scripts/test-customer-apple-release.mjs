import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
const account='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',other='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf8';
const product='com.rfgforge.solapath.plus.monthly';
async function harness(patch={}){
 const f={storage:new Map(),plan:'personal_plus',account,nativeEnabled:false,serverEnabled:false,checkoutEnabled:true,platform:'ios',claim:{status:'bound',transactionId:'8001',environment:'Production'},purchase:{status:'purchased',transactionId:'8001',signedTransaction:'fixture.purchase.signature'},restored:[{transactionId:'8001',signedTransaction:'fixture.purchase.signature'}],calls:[],...patch};
 globalThis.__customerRelease=f;
 const mocks={
 '@/lib/secureStorage':`const f=globalThis.__customerRelease;
 export const checkoutStorage={
  read:async k=>{if(f.readError)throw Error('locked');return f.storage.get(k)??null},
  write:async (k,v)=>{if(f.writeError)throw Error('full');if(!f.dropWrites)f.storage.set(k,v);if(f.switchOnSave)f.account=f.switchOnSave},
  remove:async k=>{if(f.removeError)throw Error('locked');f.storage.delete(k)}
 };`,
 '@capacitor/core':`const f=globalThis.__customerRelease;export const Capacitor={getPlatform:()=>f.platform};export const registerPlugin=()=>({productionCheckoutStatus:async()=>({enabled:f.nativeEnabled}),productionPurchase:async x=>{f.calls.push(['purchase',x]);if(f.onSheet)await f.onSheet();if(f.pauseOnSheet)f.checkoutEnabled=false;if(f.switchOnSheet)f.account=f.switchOnSheet;return f.purchase},productionRestore:async x=>{f.calls.push(['restore',x]);if(f.syncError)throw f.syncError;if(f.switchOnRead)f.account=f.switchOnRead;return {transactions:f.restored}},productionTransactions:async x=>{f.calls.push(['transactions',x]);if(f.switchOnRead)f.account=f.switchOnRead;return {transactions:f.restored}},productionFinish:async x=>{f.calls.push(['finish',x]);if(f.switchOnFinish)f.account=f.switchOnFinish}});`,
 '@/lib/supabase':`const f=globalThis.__customerRelease;export const supabase={auth:{getSession:async()=>({data:{session:{user:{id:f.account},access_token:'fixture-token'}}})},functions:{invoke:async(name,{body})=>{f.calls.push([body.action,name]);if(body.action==='status'&&f.statusOverride)return f.statusOverride;if(body.action==='status')return {data:f.serverEnabled?{status:'available',checkoutEnabled:f.checkoutEnabled,plan:f.plan}:{status:'disabled',checkoutEnabled:false}};if(f.switchOnClaim)f.account=f.switchOnClaim;return {data:f.claim,error:f.claimError}}}};`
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
  if(status!=='cancelled'){
   await assert.rejects(m.purchaseCustomerMembership(product),/checkout_review/);
   assert.equal(f.calls.filter(c=>c[0]==='purchase').length,1);
   await m.dismissCheckoutReview((await m.loadCustomerBillingStatus()).review.id);
  }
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

const live={nativeEnabled:true,serverEnabled:true};
const family='com.rfgforge.solapath.family.annual';
for(const outcome of ['pending','purchased','interrupted','failedClaim']){
 test('new app instance honors '+outcome+' before allowing either plan',async()=>{
  const storage=new Map();
  const {module:m,f}=await harness({...live,storage});
  if(outcome==='pending')f.purchase.status='pending';
  if(outcome==='interrupted')f.onSheet=()=>{throw Error('app interrupted')};
  if(outcome==='failedClaim')f.claimError=new Error('fixture offline');
  if(['pending','purchased'].includes(outcome))await m.purchaseCustomerMembership(family);
  else await assert.rejects(m.purchaseCustomerMembership(family));
  assert.equal(storage.size,1);
  for(const [key,value] of storage){
   for(const privateValue of [account,other,'fixture-token','fixture.purchase.signature','"8001"'])assert.ok(!(key+value).includes(privateValue));
  }
  const next=await harness({...live,storage});
  const status=await next.module.loadCustomerBillingStatus();
  assert.equal(status.plan,'personal_plus');assert.equal(status.review.target,'family');
  assert.equal(status.review.outcome,outcome==='purchased'?'verified':outcome==='pending'?'pending':'unconfirmed');
  for(const id of [product,family])await assert.rejects(next.module.purchaseCustomerMembership(id),/checkout_review/);
  assert.ok(!next.f.calls.some(c=>c[0]==='purchase'));
  assert.deepEqual(await next.module.restoreCustomerMembership(false),{verified:1,unresolved:0});
  assert.equal((await next.module.loadCustomerBillingStatus()).review.id,status.review.id);
  next.f.plan='family';next.f.checkoutEnabled=false;
  assert.deepEqual(await next.module.loadCustomerBillingStatus(),{enabled:true,checkoutEnabled:false,plan:'family'});
  assert.equal(storage.size,0);
  await assert.rejects(next.module.purchaseCustomerMembership(family),/checkout_paused/);
 });
}
test('proof of a saved review precedes the native sheet and cancellation removes it',async()=>{
 const {module:m,f}=await harness(live);
 let atSheet;
 f.onSheet=()=>{atSheet=[...f.storage.values()]};
 f.purchase.status='cancelled';assert.equal(await m.purchaseCustomerMembership(family),'cancelled');
 assert.equal(atSheet.length,1);assert.equal(JSON.parse(atSheet[0]).outcome,'unconfirmed');
 assert.equal(f.storage.size,0);
});
test('two accounts keep independent checkout reviews even after a change during the sheet',async()=>{
 const {module:m,f}=await harness({...live,switchOnSheet:other,purchase:{status:'pending'}});
 await assert.rejects(m.purchaseCustomerMembership(family),/account_changed/);
 assert.equal((await m.loadCustomerBillingStatus()).review,undefined);
 f.switchOnSheet=null;await m.purchaseCustomerMembership(product);
 const second=(await m.loadCustomerBillingStatus()).review;
 assert.equal(second.target,'personal_plus');assert.equal(f.storage.size,2);
 f.account=account;
 const first=(await m.loadCustomerBillingStatus()).review;
 assert.notEqual(first.id,second.id);
 await assert.rejects(m.dismissCheckoutReview(second.id),/review_changed/);
 assert.equal(f.storage.size,2);
});
for(const failure of ['writeError','readError','dropWrites'])test('storage '+failure+' prevents checkout and preserves receipt checks',async()=>{
 const {module:m,f}=await harness({...live,[failure]:true});
 await assert.rejects(m.purchaseCustomerMembership(product),/review_unavailable/);
 assert.ok(!f.calls.some(c=>c[0]==='purchase'));
 assert.deepEqual(await m.restoreCustomerMembership(false),{verified:1,unresolved:0});
 assert.equal((await m.loadCustomerBillingStatus()).plan,'personal_plus');
});
test('same-tier pending survives old receipts, an outage and a pause until explicit review',async()=>{
 const storage=new Map(),a=await harness({...live,storage,purchase:{status:'pending'}});
 await a.module.purchaseCustomerMembership(product);
 const {module:m,f}=await harness({...live,storage,checkoutEnabled:false});
 const {review}=await m.loadCustomerBillingStatus();assert.equal(review.changingTier,false);
 f.statusOverride={error:Error('offline')};assert.equal((await m.loadCustomerBillingStatus()).enabled,false);
 assert.equal(storage.size,1);f.statusOverride=null;
 assert.deepEqual(await m.restoreCustomerMembership(true),{verified:1,unresolved:0});
 assert.equal((await m.loadCustomerBillingStatus()).review.id,review.id);
 await m.dismissCheckoutReview(review.id);
 assert.equal(storage.size,0);assert.equal((await m.loadCustomerBillingStatus()).checkoutEnabled,false);
 assert.ok(!f.calls.some(c=>c[0]==='purchase'));
 f.checkoutEnabled=true;f.purchase.status='pending';await m.purchaseCustomerMembership(product);
 await assert.rejects(m.dismissCheckoutReview(review.id),/review_changed/);assert.equal(storage.size,1);
});

test('an unreadable record prevents a new purchase and cannot grant a plan',async()=>{
 const {module:m,f}=await harness({...live,purchase:{status:'pending'},plan:'free'});
 await m.purchaseCustomerMembership(product);
 const [k]=f.storage.keys();
 for(const raw of ['invalid','null','{}',JSON.stringify({id:other,target:'family',changingTier:true,outcome:'paid'})]){
  f.storage.set(k,raw);const status=await m.loadCustomerBillingStatus();
  assert.equal(status.reviewUnavailable,true);assert.equal(status.plan,'free');
  await assert.rejects(m.purchaseCustomerMembership(product),/review_unavailable/);
 }
 assert.equal(f.calls.filter(c=>c[0]==='purchase').length,1);
});
test('a failed reminder deletion does not remove login data or enable a second purchase',async()=>{
 const storage=new Map([['session','untouched']]);
 const {module:m,f}=await harness({...live,storage,purchase:{status:'pending'}});
 await m.purchaseCustomerMembership(product);const review=(await m.loadCustomerBillingStatus()).review;
 f.removeError=true;
 await assert.rejects(m.dismissCheckoutReview(review.id));
 await assert.rejects(m.purchaseCustomerMembership(product),/checkout_review/);
 assert.equal(storage.get('session'),'untouched');assert.equal(storage.size,2);
});
test('a slow pre-purchase lookup cannot clear a new review using stale Family status',async()=>{
 const {module:m,f}=await harness(live);
 let release;const wait=new Promise(resolve=>{release=resolve});
 let started;const reading=new Promise(resolve=>{started=resolve});
 f.statusOverride={then(resolve){started();wait.then(()=>resolve({data:{status:'available',plan:'family',checkoutEnabled:true}}))}};
 const old=m.loadCustomerBillingStatus();await reading;f.statusOverride=null;
 f.purchase.status='pending';await m.purchaseCustomerMembership(family);
 release();await old;
 assert.equal(f.storage.size,1);await assert.rejects(m.purchaseCustomerMembership(product),/checkout_review/);
});
test('the storage adapter uses a separate device-only key and never clears unrelated keys',async()=>{
 const code=readFileSync('src/lib/secureStorage.ts','utf8');
 const saved=new Map([['session','safe']]),ops=[];
 const plugin={setKeyPrefix:async p=>ops.push(p),setDefaultKeychainAccess:async v=>ops.push(v),
  setSynchronize:async v=>ops.push(v),getItem:async k=>saved.get(k)??null,setItem:async(k,v)=>saved.set(k,v),
  removeItem:async()=>{throw Error('device locked')},clear:async()=>saved.clear()};
 globalThis.__testKeys=plugin;
 try{
  const bundle=await build({stdin:{contents:code,loader:'ts'},bundle:true,write:false,platform:'node',format:'esm',
   plugins:[{name:'keys',setup(b){
    b.onResolve({filter:/^@aparajita/},args=>({path:args.path,namespace:'fake'}));
    b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:"export const SecureStorage=globalThis.__testKeys,KeychainAccess={whenUnlockedThisDeviceOnly:'this-device'}"}));
   }}]});
  const {checkoutStorage:store}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
  await assert.rejects(store.write('session','oops'));
  const key='a'.repeat(64);await store.write(key,'pending');
  assert.equal(await store.read(key),'pending');
  await assert.rejects(store.remove(key));
  assert.equal(saved.get('session'),'safe');assert.equal(saved.size,2);
  assert.deepEqual(ops,['solapath_auth_','this-device',false]);
 }finally{delete globalThis.__testKeys}
});

test('account switch before handoff cancels this attempt without leaving a false reminder',async()=>{
 const {module:m,f}=await harness({...live,switchOnSave:other});
 await assert.rejects(m.purchaseCustomerMembership(product),/account_changed/);
 assert.equal(f.storage.size,0);assert.ok(!f.calls.some(c=>c[0]==='purchase'));
});
test('device locking after the sheet preserves the preflight reminder and allows recovery',async()=>{
 const {module:m,f}=await harness({...live,purchase:{status:'pending'}});
 f.onSheet=()=>{f.writeError=true};
 await assert.rejects(m.purchaseCustomerMembership(family),/review_update_failed/);
 assert.equal((await m.loadCustomerBillingStatus()).review.outcome,'unconfirmed');
 await assert.rejects(m.purchaseCustomerMembership(product),/checkout_review/);
 assert.equal(f.calls.filter(c=>c[0]==='purchase').length,1);
 assert.equal((await m.restoreCustomerMembership(false)).verified,1);
});
