import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
const account='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',other='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf8';
const product='com.rfgforge.solapath.plus.monthly';
const limits={free:3,personal_plus:17,family:29};
async function harness(patch={}){
 const f={dailyAsk:limits,unfinished:[],storage:new Map(),plan:'personal_plus',account,nativeEnabled:false,serverEnabled:false,checkoutEnabled:true,platform:'ios',claim:{status:'bound',transactionId:'8001',environment:'Production'},purchase:{status:'purchased',transactionId:'8001',signedTransaction:'fixture.purchase.signature'},restored:[{transactionId:'8001',signedTransaction:'fixture.purchase.signature'}],calls:[],...patch};
 globalThis.__customerRelease=f;
 const mocks={
 '@/lib/secureStorage':`const f=globalThis.__customerRelease;
 export const checkoutStorage={
  read:async k=>{if(f.readError)throw Error('locked');return f.storage.get(k)??null},
  write:async (k,v)=>{if(f.writeError)throw Error('full');if(!f.dropWrites)f.storage.set(k,v);if(f.switchOnSave)f.account=f.switchOnSave;if(f.onSave)f.onSave()},
  remove:async k=>{if(f.removeError)throw Error('locked');f.storage.delete(k)}
 };`,
 '@capacitor/core':`const f=globalThis.__customerRelease;export const Capacitor={getPlatform:()=>f.platform};export const registerPlugin=()=>({productionCheckoutStatus:async()=>({enabled:f.nativeEnabled}),
  addListener:async(name,cb)=>{if(name!=='transactionsChanged')throw Error('unexpected listener');f.notify=cb;if(f.listenWait)await f.listenWait;return {remove:async()=>{f.removed=true}}},
  productionUnfinished:async x=>{f.calls.push(['unfinished',x]);if(f.readWait)await f.readWait;if(f.readErrorNative)throw Error('unavailable');return {transactions:f.followRestored?f.restored:f.unfinished}},productionPurchase:async x=>{f.calls.push(['purchase',x]);if(f.onSheet)await f.onSheet();if(f.pauseOnSheet)f.checkoutEnabled=false;if(f.switchOnSheet)f.account=f.switchOnSheet;return f.purchase},productionRestore:async x=>{f.calls.push(['restore',x]);if(f.syncError)throw f.syncError;if(f.switchOnRead)f.account=f.switchOnRead;return {transactions:f.restored}},productionTransactions:async x=>{f.calls.push(['transactions',x]);if(f.switchOnRead)f.account=f.switchOnRead;return {transactions:f.restored}},productionFinish:async x=>{f.calls.push(['finish',x]);if(f.switchOnFinish)f.account=f.switchOnFinish;return 'finishResult' in f?f.finishResult:{status:'finished',transactionId:x.transactionId}}});`,
 '@/lib/supabase':`const f=globalThis.__customerRelease;export const supabase={auth:{getSession:async()=>({data:{session:{user:{id:f.account},access_token:f.token??'fixture-token'}}})},functions:{invoke:async(name,{body})=>{f.calls.push([body.action,name]);if(body.action==='status'&&f.statusOverride)return f.statusOverride;if(body.action==='status')return {data:f.serverEnabled?{status:'available',checkoutEnabled:f.checkoutEnabled,dailyAsk:f.dailyAsk,plan:f.plan}:{status:'disabled',checkoutEnabled:false}};if(f.claimWait)await f.claimWait;if(f.switchOnClaim)f.account=f.switchOnClaim;return {data:f.claim,error:f.claimError}}}};`
 };
 const b=await build({entryPoints:['src/lib/customerAppleSubscriptions.ts'],bundle:true,write:false,format:'esm',platform:'node',
  banner:{js:"const setTimeout=(cb,ms,...args)=>globalThis.setTimeout(cb,ms===15000&&globalThis.__customerRelease.fastClock?40:ms,...args);"},
  plugins:[{name:'fixture',setup(b){b.onResolve({filter:/^(@\/|@capacitor\/)/},args=>mocks[args.path]?{path:args.path,namespace:'fixture'}:undefined);b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:mocks[args.path],loader:'js'}))}}]});
 const module=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64')+'#'+Math.random());
 return {module,f};
}
test('native release lock blocks purchase and server access even if server is enabled',async()=>{
 const {module,f}=await harness({serverEnabled:true});
 assert.deepEqual(await module.loadCustomerBillingStatus(),{enabled:false});
 await assert.rejects(module.purchaseCustomerMembership(product,limits),/billing_disabled/);
 assert.deepEqual(f.calls,[]);
});
test('server release lock blocks native checkout and restore',async()=>{
 const {module,f}=await harness({nativeEnabled:true});
 await assert.rejects(module.purchaseCustomerMembership(product,limits),/billing_disabled/);
 await assert.rejects(module.restoreCustomerMembership(true),/billing_disabled/);
 assert.ok(f.calls.every(c=>c[0]==='status'));
});
test('exact durable acknowledgement required before native finish',async()=>{
 const {module,f}=await harness({nativeEnabled:true,serverEnabled:true});
 assert.equal(await module.purchaseCustomerMembership(product,limits),'verified');
 assert.deepEqual(f.calls.map(c=>c[0]),['status','unfinished','status','purchase','claim','finish']);
 assert.deepEqual(f.calls.at(-1)[1],{accountToken:account,transactionId:'8001'});
});
test('unconfirmed, mismatched, sandbox or cancelled purchase never finishes',async()=>{
 for(const claim of [{status:'bound',transactionId:'9999',environment:'Production'},{status:'bound',transactionId:'8001',environment:'Sandbox'},{status:'retry'}]){
  const {module,f}=await harness({nativeEnabled:true,serverEnabled:true,claim});
  await assert.rejects(module.purchaseCustomerMembership(product,limits),/verification_unconfirmed/);
  assert.ok(!f.calls.some(c=>c[0]==='finish'));
 }
 for(const status of ['cancelled','pending']){
  const {module,f}=await harness({nativeEnabled:true,serverEnabled:true,purchase:{status}});
  assert.equal(await module.purchaseCustomerMembership(product,limits),status);
  assert.ok(!f.calls.some(c=>['claim','finish'].includes(c[0])));
 }
});
test('account switch during verification leaves transaction unfinished',async()=>{
 const {module,f}=await harness({nativeEnabled:true,serverEnabled:true,switchOnClaim:other});
 await assert.rejects(module.purchaseCustomerMembership(product,limits),/account_changed/);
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
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/checkout_paused/);
 assert.deepEqual(await m.loadCustomerBillingStatus(),{enabled:true,checkoutEnabled:false,plan:'personal_plus'});
 assert.deepEqual(await m.restoreCustomerMembership(true),{verified:1,unresolved:0});
 assert.deepEqual(await m.restoreCustomerMembership(false),{verified:1,unresolved:0});
 assert.ok(!f.calls.some(c=>c[0]==='purchase'));
 assert.equal(f.calls.filter(c=>c[0]==='finish').length,2);
 f.checkoutEnabled=true;
 assert.equal(await m.purchaseCustomerMembership(product,limits),'verified');
});
test('a pause after StoreKit opens does not strand a durably acknowledged transaction',async()=>{
 const {module:m,f}=await harness({nativeEnabled:true,serverEnabled:true,pauseOnSheet:true});
 assert.equal(await m.purchaseCustomerMembership(product,limits),'verified');
 assert.deepEqual(f.calls.map(c=>c[0]),['status','unfinished','status','purchase','claim','finish']);
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/checkout_paused/);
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
  await assert.rejects(m.purchaseCustomerMembership(product,limits),/plan_unavailable/);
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
  await assert.rejects(m.purchaseCustomerMembership(product,limits),/account_changed/);
  assert.deepEqual(f.calls.map(c=>c[0]),['status','unfinished','status','purchase']);
  assert.equal(f.calls[3][1].accountToken,account);
  f.account=account;f.switchOnSheet=null;f.purchase.status='cancelled';
  if(status!=='cancelled'){
   await assert.rejects(m.purchaseCustomerMembership(product,limits),/checkout_review/);
   assert.equal(f.calls.filter(c=>c[0]==='purchase').length,1);
   await m.dismissCheckoutReview((await m.loadCustomerBillingStatus()).review.id);
  }
  assert.equal(await m.purchaseCustomerMembership(product,limits),'cancelled');
 });
}
test('a purchase finished during an account switch never reports success to the new account',async()=>{
 const {module:m,f}=await harness({nativeEnabled:true,serverEnabled:true,switchOnFinish:other});
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/account_changed/);
 assert.deepEqual(f.calls.map(c=>c[0]),['status','unfinished','status','purchase','claim','finish']);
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
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/plan_unavailable/);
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
  if(['pending','purchased'].includes(outcome))await m.purchaseCustomerMembership(family,limits);
  else await assert.rejects(m.purchaseCustomerMembership(family,limits));
  assert.equal(storage.size,1);
  for(const [key,value] of storage){
   for(const privateValue of [account,other,'fixture-token','fixture.purchase.signature','"8001"'])assert.ok(!(key+value).includes(privateValue));
  }
  const next=await harness({...live,storage});
  const status=await next.module.loadCustomerBillingStatus();
  assert.equal(status.plan,'personal_plus');assert.equal(status.review.target,'family');
  assert.equal(status.review.outcome,outcome==='purchased'?'verified':outcome==='pending'?'pending':'unconfirmed');
  for(const id of [product,family])await assert.rejects(next.module.purchaseCustomerMembership(id,limits),/checkout_review/);
  assert.ok(!next.f.calls.some(c=>c[0]==='purchase'));
  assert.deepEqual(await next.module.restoreCustomerMembership(false),{verified:1,unresolved:0});
  assert.equal((await next.module.loadCustomerBillingStatus()).review.id,status.review.id);
  next.f.plan='family';next.f.checkoutEnabled=false;
  assert.deepEqual(await next.module.loadCustomerBillingStatus(),{enabled:true,checkoutEnabled:false,plan:'family'});
  assert.equal(storage.size,0);
  await assert.rejects(next.module.purchaseCustomerMembership(family,limits),/checkout_paused/);
 });
}
test('proof of a saved review precedes the native sheet and cancellation removes it',async()=>{
 const {module:m,f}=await harness(live);
 let atSheet;
 f.onSheet=()=>{atSheet=[...f.storage.values()]};
 f.purchase.status='cancelled';assert.equal(await m.purchaseCustomerMembership(family,limits),'cancelled');
 assert.equal(atSheet.length,1);assert.equal(JSON.parse(atSheet[0]).outcome,'unconfirmed');
 assert.equal(f.storage.size,0);
});
test('two accounts keep independent checkout reviews even after a change during the sheet',async()=>{
 const {module:m,f}=await harness({...live,switchOnSheet:other,purchase:{status:'pending'}});
 await assert.rejects(m.purchaseCustomerMembership(family,limits),/account_changed/);
 assert.equal((await m.loadCustomerBillingStatus()).review,undefined);
 f.switchOnSheet=null;await m.purchaseCustomerMembership(product,limits);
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
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/review_unavailable/);
 assert.ok(!f.calls.some(c=>c[0]==='purchase'));
 assert.deepEqual(await m.restoreCustomerMembership(false),{verified:1,unresolved:0});
 assert.equal((await m.loadCustomerBillingStatus()).plan,'personal_plus');
});
test('same-tier pending survives old receipts, an outage and a pause until explicit review',async()=>{
 const storage=new Map(),a=await harness({...live,storage,purchase:{status:'pending'}});
 await a.module.purchaseCustomerMembership(product,limits);
 const {module:m,f}=await harness({...live,storage,checkoutEnabled:false});
 const {review}=await m.loadCustomerBillingStatus();assert.equal(review.changingTier,false);
 f.statusOverride={error:Error('offline')};assert.equal((await m.loadCustomerBillingStatus()).enabled,false);
 assert.equal(storage.size,1);f.statusOverride=null;
 assert.deepEqual(await m.restoreCustomerMembership(true),{verified:1,unresolved:0});
 assert.equal((await m.loadCustomerBillingStatus()).review.id,review.id);
 await m.dismissCheckoutReview(review.id);
 assert.equal(storage.size,0);assert.equal((await m.loadCustomerBillingStatus()).checkoutEnabled,false);
 assert.ok(!f.calls.some(c=>c[0]==='purchase'));
 f.checkoutEnabled=true;f.purchase.status='pending';await m.purchaseCustomerMembership(product,limits);
 await assert.rejects(m.dismissCheckoutReview(review.id),/review_changed/);assert.equal(storage.size,1);
});

test('an unreadable record prevents a new purchase and cannot grant a plan',async()=>{
 const {module:m,f}=await harness({...live,purchase:{status:'pending'},plan:'free'});
 await m.purchaseCustomerMembership(product,limits);
 const [k]=f.storage.keys();
 for(const raw of ['invalid','null','{}',JSON.stringify({id:other,target:'family',changingTier:true,outcome:'paid'})]){
  f.storage.set(k,raw);const status=await m.loadCustomerBillingStatus();
  assert.equal(status.reviewUnavailable,true);assert.equal(status.plan,'free');
  await assert.rejects(m.purchaseCustomerMembership(product,limits),/review_unavailable/);
 }
 assert.equal(f.calls.filter(c=>c[0]==='purchase').length,1);
});
test('a failed reminder deletion does not remove login data or enable a second purchase',async()=>{
 const storage=new Map([['session','untouched']]);
 const {module:m,f}=await harness({...live,storage,purchase:{status:'pending'}});
 await m.purchaseCustomerMembership(product,limits);const review=(await m.loadCustomerBillingStatus()).review;
 f.removeError=true;
 await assert.rejects(m.dismissCheckoutReview(review.id));
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/checkout_review/);
 assert.equal(storage.get('session'),'untouched');assert.equal(storage.size,2);
});
test('a slow pre-purchase lookup cannot clear a new review using stale Family status',async()=>{
 const {module:m,f}=await harness(live);
 let release;const wait=new Promise(resolve=>{release=resolve});
 let started;const reading=new Promise(resolve=>{started=resolve});
 f.statusOverride={then(resolve){started();wait.then(()=>resolve({data:{status:'available',dailyAsk:limits,plan:'family',checkoutEnabled:true}}))}};
 const old=m.loadCustomerBillingStatus();await reading;f.statusOverride=null;
 f.purchase.status='pending';await m.purchaseCustomerMembership(family,limits);
 release();await old;
 assert.equal(f.storage.size,1);await assert.rejects(m.purchaseCustomerMembership(product,limits),/checkout_review/);
});
async function withStorageAdapter(run){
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
  const {checkoutStorage:store,secureStorageAdapter:auth}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64')+'#'+Math.random());
  await run({store,auth,plugin,saved,ops});
 }finally{delete globalThis.__testKeys}
}
test('the storage adapter uses a separate device-only key and never clears unrelated keys',()=>withStorageAdapter(async({store,saved,ops})=>{
  await assert.rejects(store.write('session','oops'));
  const key='a'.repeat(64);await store.write(key,'pending');
  assert.equal(await store.read(key),'pending');
  await assert.rejects(store.remove(key));
  assert.equal(saved.get('session'),'safe');assert.equal(saved.size,2);
  assert.deepEqual(ops,['solapath_auth_','this-device',false]);
}));
for(const mode of ['temporary','persistent','silent','absent'])test('session removal protects both accounts’ reminders on '+mode+' storage result',()=>withStorageAdapter(async({store,auth,plugin,saved})=>{
 const first='a'.repeat(64),second='b'.repeat(64),calls=[];
 await store.write(first,'pending');await store.write(second,'unconfirmed');
 if(mode==='absent')saved.delete('session');
 plugin.removeItem=async key=>{
  calls.push(key);
  if(mode==='persistent'||(mode==='temporary'&&calls.length===1))throw Error('private device details');
  if(mode!=='silent')saved.delete(key);
 };
 let clears=0;plugin.clear=async()=>{clears++;saved.clear()};
 if(mode==='persistent'||mode==='silent'){
  await assert.rejects(auth.removeItem('session'),{message:'Auth session could not be removed'});
  assert.equal(saved.get('session'),'safe');
 }else{
  await auth.removeItem('session');
  assert.equal(saved.has('session'),false);
 }
 assert.equal(clears,0);
 assert.deepEqual(calls,mode==='absent'?['session']:['session','session']);
 assert.equal(await store.read(first),'pending');assert.equal(await store.read(second),'unconfirmed');
}));

test('account switch before handoff cancels this attempt without leaving a false reminder',async()=>{
 const {module:m,f}=await harness({...live,switchOnSave:other});
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/account_changed/);
 assert.equal(f.storage.size,0);assert.ok(!f.calls.some(c=>c[0]==='purchase'));
});
test('device locking after the sheet preserves the preflight reminder and allows recovery',async()=>{
 const {module:m,f}=await harness({...live,purchase:{status:'pending'}});
 f.onSheet=()=>{f.writeError=true};
 await assert.rejects(m.purchaseCustomerMembership(family,limits),/review_update_failed/);
 assert.equal((await m.loadCustomerBillingStatus()).review.outcome,'unconfirmed');
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/checkout_review/);
 assert.equal(f.calls.filter(c=>c[0]==='purchase').length,1);
 assert.equal((await m.restoreCustomerMembership(false)).verified,1);
});

const row={transactionId:'8001',signedTransaction:'fixture.purchase.signature'};
for(const sync of [false,true])test('receipt replay is deduplicated before '+(sync?'Restore':'Check receipts')+' acknowledges it',async()=>{
 const {module:m,f}=await harness({...live,restored:[row,{...row}]});
 assert.deepEqual(await m.restoreCustomerMembership(sync),{verified:1,unresolved:0});
 assert.deepEqual(f.calls.map(c=>c[0]),['status',sync?'restore':'transactions','claim','finish']);
});
test('conflicting proofs for one transaction never finish either version',async()=>{
 const {module:m,f}=await harness({...live,restored:[row,{...row,signedTransaction:'other.proof.signature'}]});
 assert.deepEqual(await m.restoreCustomerMembership(false),{verified:0,unresolved:1});
 assert.deepEqual(f.calls.map(c=>c[0]),['status','transactions']);
});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const until=async predicate=>{
 for(let i=0;i<200;i++){if(predicate())return;await pause(10)}
 assert.fail('expected recovery step was not reached');
};
const count=(f,key)=>f.calls.filter(c=>c[0]===key).length;
function deferred(){
 let resume;const wait=new Promise(resolve=>{resume=resolve});return {wait,resume};
}
async function observe(t,patch={}){
 const {module:m,f}=await harness({...live,followRestored:true,checkoutEnabled:false,...patch});
 const surface=new EventTarget();surface.visibilityState='visible';
 globalThis.document=surface;globalThis.window=new EventTarget();
 let refresh=0;
 const off=m.onCustomerBillingRefresh(()=>{refresh++});
 const stop=m.watchCustomerRecovery(account);
 t.after(()=>{stop();off();delete globalThis.document;delete globalThis.window});
 return {m,f,stop,surface,countRefresh:()=>refresh};
}
test('startup recovers unfinished purchases during a checkout pause without any interactive action',async t=>{
 const {f,countRefresh}=await observe(t,{restored:[row,row]});
 await until(()=>countRefresh()===1);
 assert.equal(count(f,'claim'),1);assert.equal(count(f,'finish'),1);
 assert.deepEqual(f.calls.find(c=>c[0]==='unfinished')[1],{accountToken:account});
 assert.deepEqual(f.calls.find(c=>c[0]==='finish')[1],{accountToken:account,transactionId:'8001'});
 assert.equal(count(f,'purchase')+count(f,'restore')+count(f,'transactions'),0);
});
test('a burst of events ignores payloads, coalesces scans and never repeats a finished transaction',async t=>{
 const {f}=await observe(t,{restored:[]});
 await until(()=>count(f,'unfinished')===1);
 for(let n=0;n<12;n++)f.notify({transactionId:'7777',signedTransaction:'forged.payload.signature'});
 await until(()=>count(f,'unfinished')===2);
 assert.equal(count(f,'claim'),0);
 f.restored=[row];for(let n=0;n<12;n++)f.notify();
 await until(()=>count(f,'finish')===1);
 f.notify();await until(()=>count(f,'unfinished')===4);await pause(40);
 assert.equal(count(f,'claim'),1);assert.equal(count(f,'finish'),1);
});
test('foreground retries a failed proof while a hidden app does no recovery work',async t=>{
 const {f,surface}=await observe(t,{claim:{status:'retry'}});
 await until(()=>count(f,'claim')===1);
 surface.visibilityState='hidden';surface.dispatchEvent(new Event('visibilitychange'));f.notify();
 await pause(350);assert.equal(count(f,'unfinished'),1);assert.equal(count(f,'finish'),0);
 f.claim={status:'bound',transactionId:'8001',environment:'Production'};
 surface.visibilityState='visible';surface.dispatchEvent(new Event('visibilitychange'));
 await until(()=>count(f,'finish')===1);assert.equal(count(f,'claim'),2);
});
test('stopping the listener during verification prevents finish and stale UI updates',async t=>{
 const gate=deferred();const {f,stop,countRefresh}=await observe(t,{claimWait:gate.wait});
 await until(()=>count(f,'claim')===1);stop();gate.resume();await pause(50);
 assert.equal(count(f,'finish'),0);assert.equal(countRefresh(),0);assert.equal(f.removed,true);
});
test('a switch during native lookup cannot bind a receipt for either account',async t=>{
 const gate=deferred();const {f}=await observe(t,{readWait:gate.wait});
 await until(()=>count(f,'unfinished')===1);f.account=other;gate.resume();await pause(50);
 assert.equal(count(f,'claim')+count(f,'finish'),0);
});
test('late listener registration is removed and cannot restart a stopped account',async t=>{
 const gate=deferred();const {f,stop}=await observe(t,{listenWait:gate.wait});
 await until(()=>!!f.notify);stop();gate.resume();f.notify();await pause(350);
 assert.equal(f.removed,true);assert.equal(count(f,'unfinished'),0);
});
for(const [key,patch] of [['web',{platform:'web'}],['native lock',{nativeEnabled:false}],['release lock',{serverEnabled:false}],['other login',{account:other}]]){
 test('automatic checks honor '+key,async t=>{
  const {f}=await observe(t,patch);await pause(350);
  assert.ok(f.calls.every(c=>c[0]==='status'));
 });
}

test('an update during checkout waits for the sheet and skips its completed transaction',async t=>{
 const gate=deferred();
 const {m,f}=await observe(t,{checkoutEnabled:true,restored:[],onSheet:()=>gate.wait});
 const payment=m.purchaseCustomerMembership(product,limits);
 await until(()=>!!f.notify&&count(f,'purchase')===1);
 f.notify();await pause(300);
 assert.equal(count(f,'unfinished'),1);f.restored=[row];gate.resume();
 assert.equal(await payment,'verified');
 await until(()=>count(f,'unfinished')===2);await pause(40);
 assert.equal(count(f,'claim'),1);assert.equal(count(f,'finish'),1);
});
test('a late status update clears an interrupted reminder only after the requested tier is confirmed',async t=>{
 const storage=new Map();
 const prev=await harness({...live,storage,purchase:{status:'pending'}});
 await prev.module.purchaseCustomerMembership(family,limits);
 const {m,f,countRefresh}=await observe(t,{storage});
 await until(()=>countRefresh()===1);
 assert.equal(count(f,'finish'),1);assert.equal(storage.size,1);
 f.plan='family';f.notify();
 await until(()=>countRefresh()===2);
 assert.equal(storage.size,0);assert.equal(count(f,'finish'),1);
 assert.deepEqual(await m.loadCustomerBillingStatus(),{enabled:true,checkoutEnabled:false,plan:'family'});
});
test('conflicting copies remain unresolved but an independent receipt still finishes',async t=>{
 const {f,countRefresh}=await observe(t,{restored:[row,{...row,transactionId:'8002'},{transactionId:'8002',signedTransaction:'other.proof.signature'}]});
 await until(()=>countRefresh()===1);
 assert.equal(count(f,'claim'),1);assert.equal(count(f,'finish'),1);
 assert.equal(f.calls.find(c=>c[0]==='finish')[1].transactionId,'8001');
});
test('a retryable outage never starts a timer loop or finishes an unacknowledged receipt',async t=>{
 const {f,countRefresh}=await observe(t,{claimError:Error('fixture outage')});
 await until(()=>countRefresh()===1);await pause(420);
 assert.equal(count(f,'unfinished'),1);assert.equal(count(f,'finish'),0);
 f.claimError=null;f.notify();await until(()=>count(f,'finish')===1);
 assert.equal(count(f,'restore'),0);
});
test('startup is scoped to a signed-in regular session and the Swift passive path excludes interactive methods',async()=>{
 const app=readFileSync('src/App.tsx','utf8');
 await build({stdin:{contents:app,loader:'tsx'},bundle:false,write:false,format:'esm'});
 assert.ok(app.includes('if (stagingRecovery || !signedInUserId) return;'));
 assert.ok(app.includes('return watchCustomerRecovery(signedInUserId);'));
 const swift=readFileSync('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift','utf8');
 assert.ok(swift.includes('CAPPluginMethod(name: "productionUnfinished"'));
 const portion=swift.slice(swift.indexOf('private func productionSamples'),swift.indexOf('@objc func productionTransactions'));
 assert.ok(portion.includes('productionSamples(token, unfinishedOnly: true)'));
 assert.ok(portion.includes('if !unfinishedOnly {'));
 assert.ok(portion.indexOf('Transaction.unfinished')>portion.indexOf('Transaction.currentEntitlements'));
 assert.ok(!portion.includes('rows[tx.id] ='));
 for(const forbidden of ['AppStore.sync','AppTransaction.refresh','.finish()','.purchase('])assert.ok(!portion.includes(forbidden));
});

for(const [name,patch,reason] of [
 ['unfinished transaction',{unfinished:[row]},'unfinished'],
 ['unreadable Apple queue',{readErrorNative:true},'unavailable'],
 ['malformed Apple result',{unfinished:null},'unavailable'],
 ['incomplete proof',{unfinished:[{}]},'unfinished']
])test(name+' without a saved reminder blocks both tiers before the sheet',async()=>{
 const {module:m,f}=await harness({...live,...patch});
 const status=await m.loadCustomerBillingStatus();
 assert.equal(status.plan,'personal_plus');assert.equal(status.receiptCheck,reason);
 for(const id of [product,family])await assert.rejects(m.purchaseCustomerMembership(id,limits),/receipt_check_required/);
 assert.equal(f.storage.size,0);
 assert.ok(f.calls.every(c=>['status','unfinished'].includes(c[0])));
 assert.ok(f.calls.filter(c=>c[0]==='unfinished').every(c=>c[1].accountToken===account));
 f.readErrorNative=false;f.unfinished=[];f.purchase.status='cancelled';
 assert.equal(await m.purchaseCustomerMembership(family,limits),'cancelled');
});
test('a receipt appearing after render blocks the next tap but allows a manual check',async()=>{
 const {module:m,f}=await harness(live);
 assert.equal((await m.loadCustomerBillingStatus()).receiptCheck,undefined);
 f.unfinished=[row];
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/receipt_check_required/);
 assert.equal(count(f,'purchase'),0);assert.equal(count(f,'finish'),0);
 assert.deepEqual(await m.restoreCustomerMembership(false),{verified:1,unresolved:0});
 assert.equal(count(f,'finish'),1);assert.equal(count(f,'restore'),0);
});
for(const reason of ['pause','account switch'])test(reason+' during the final queue read prevents handoff',async()=>{
 const gate=deferred(),{module:m,f}=await harness({...live,readWait:gate.wait});
 const attempt=m.purchaseCustomerMembership(product,limits);
 await until(()=>count(f,'unfinished')===1);
 if(reason==='pause')f.checkoutEnabled=false;else f.account=other;
 gate.resume();await assert.rejects(attempt,/checkout_paused|account_changed|plan_unavailable/);
 assert.equal(count(f,'purchase'),0);assert.equal(f.storage.size,0);
});
test('a stalled queue leaves the verified plan and manual receipt check available',async()=>{
 const gate=deferred(),{module:m,f}=await harness({...live,fastClock:true,readWait:gate.wait});
 const status=await m.loadCustomerBillingStatus();
 assert.equal(status.plan,'personal_plus');assert.equal(status.receiptCheck,'unavailable');
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/receipt_check_required/);
 gate.resume();await pause(10);assert.equal(count(f,'purchase'),0);
 assert.equal((await m.restoreCustomerMembership(false)).verified,1);
});
test('a stalled plan request cannot permanently lock checkout or act on a late result',async()=>{
 const gate=deferred(),{module:m,f}=await harness({...live,fastClock:true,statusOverride:gate.wait.then(()=>({data:{status:'available',dailyAsk:limits,plan:'family',checkoutEnabled:true}}))});
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/plan_unavailable/);
 f.statusOverride=null;gate.resume();await pause(10);assert.equal(count(f,'purchase'),0);
 assert.equal((await m.loadCustomerBillingStatus()).plan,'personal_plus');
});
test('a claim timeout stops a batch, ignores the late answer and permits explicit retry',async()=>{
 const gate=deferred(),{module:m,f}=await harness({...live,fastClock:true,claimWait:gate.wait,restored:[row,{...row,transactionId:'8002'}]});
 assert.deepEqual(await m.restoreCustomerMembership(false),{verified:0,unresolved:2});
 assert.equal(count(f,'claim'),1);
 gate.resume();await pause(10);assert.equal(count(f,'finish'),0);
 f.restored=[row];f.claim.status='already_bound';
 assert.deepEqual(await m.restoreCustomerMembership(false),{verified:1,unresolved:0});
 assert.equal(count(f,'finish'),1);
});
test('late purchase confirmation cannot finish or erase the reminder after timeout',async()=>{
 const gate=deferred(),{module:m,f}=await harness({...live,fastClock:true,claimWait:gate.wait});
 await assert.rejects(m.purchaseCustomerMembership(family,limits),/billing_timeout/);
 gate.resume();await pause(10);assert.equal(count(f,'finish'),0);
 assert.equal((await m.loadCustomerBillingStatus()).review.outcome,'unconfirmed');
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/checkout_review/);
 assert.equal(count(f,'purchase'),1);
});
test('online resumes a failed scan once and detaches on logout',async t=>{
 const {f,stop,countRefresh}=await observe(t,{statusOverride:{error:Error('offline')}});
 await until(()=>count(f,'status')===1);await pause(30);
 assert.equal(countRefresh(),1);
 f.statusOverride=null;
 for(let i=0;i<10;i++)window.dispatchEvent(new Event('online'));
 await until(()=>count(f,'finish')===1);
 assert.equal(count(f,'unfinished'),1);assert.equal(count(f,'restore')+count(f,'purchase'),0);
 stop();window.dispatchEvent(new Event('online'));await pause(300);assert.equal(count(f,'unfinished'),1);
});
test('a late passive read cannot claim after timeout and a reconnect can retry',async t=>{
 const gate=deferred(),{f,countRefresh}=await observe(t,{fastClock:true,readWait:gate.wait});
 await until(()=>countRefresh()===1);
 gate.resume();await pause(30);assert.equal(count(f,'claim'),0);
 window.dispatchEvent(new Event('online'));await until(()=>count(f,'finish')===1);
 assert.equal(count(f,'claim'),1);
});

test('an Apple update while saving the reminder interrupts checkout before StoreKit handoff',async t=>{
 const {m,f}=await observe(t,{checkoutEnabled:true,restored:[]});
 await until(()=>!!f.notify);
 f.onSave=()=>{f.restored=[row];f.notify({transactionId:'7777'})};
 await assert.rejects(m.purchaseCustomerMembership(family,limits),/receipt_check_required/);
 assert.equal(f.storage.size,0);assert.equal(count(f,'purchase'),0);
 await until(()=>count(f,'finish')===1);
 assert.equal(f.calls.find(c=>c[0]==='finish')[1].transactionId,'8001');
 assert.equal(count(f,'claim'),1);assert.equal(count(f,'restore'),0);
});
test('a stopped listener cannot interrupt a later login during checkout',async t=>{
 const {m,f,stop}=await observe(t,{checkoutEnabled:true,restored:[],purchase:{status:'cancelled'}});
 await until(()=>!!f.notify);stop();f.account=other;
 f.onSave=()=>f.notify();
 assert.equal(await m.purchaseCustomerMembership(product,limits),'cancelled');
 assert.equal(count(f,'purchase'),1);assert.equal(f.storage.size,0);
});

test('native interruption clears only the unsent attempt and never claims the interrupted result',async()=>{
 const {module:m,f}=await harness({...live,purchase:{status:'interrupted',...row}});
 await assert.rejects(m.purchaseCustomerMembership(family,limits),/checkout_interrupted/);
 assert.equal(f.storage.size,0);
 assert.equal(count(f,'claim')+count(f,'finish')+count(f,'restore'),0);
 f.purchase={status:'cancelled'};
 assert.equal(await m.purchaseCustomerMembership(product,limits),'cancelled');
});
test('native interruption cannot discard a new login reminder',async()=>{
 const {module:m,f}=await harness({...live,purchase:{status:'pending'}});
 f.account=other;await m.purchaseCustomerMembership(family,limits);
 const saved=(await m.loadCustomerBillingStatus()).review.id;
 f.account=account;f.switchOnSheet=other;f.purchase={status:'interrupted'};
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/account_changed/);
 assert.equal(f.storage.size,1);
 assert.equal((await m.loadCustomerBillingStatus()).review.id,saved);
});
test('a queued native interruption recovers the actual receipt once without reopening checkout',async t=>{
 const {m,f}=await observe(t,{checkoutEnabled:true,restored:[],purchase:{status:'interrupted'}});
 await until(()=>!!f.notify);
 f.onSheet=()=>{f.restored=[row];f.notify();f.notify()};
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/checkout_interrupted/);
 await until(()=>count(f,'finish')===1);
 assert.equal(count(f,'purchase'),1);assert.equal(count(f,'claim'),1);
 assert.equal(f.storage.size,0);
});
for(const [label,result] of [
 ['no matching native item',{status:'not_pending',transactionId:'8001'}],
 ['no response',undefined],['wrong transaction',{status:'finished',transactionId:'8002'}],
 ['malformed disposition',{status:'unknown',transactionId:'8001'}]
])test(label+' does not suppress a later verified unfinished transaction',async t=>{
 const {f,countRefresh}=await observe(t,{finishResult:result});
 await until(()=>countRefresh()===1);assert.equal(count(f,'finish'),1);
 delete f.finishResult;f.notify();await until(()=>countRefresh()===2);
 assert.equal(count(f,'finish'),2);assert.equal(count(f,'claim'),2);
 f.notify();await until(()=>countRefresh()===3);assert.equal(count(f,'finish'),2);
});
test('a checked current entitlement need not be unfinished but a mismatched finish remains unresolved',async()=>{
 const {module:m,f}=await harness({...live,finishResult:{status:'not_pending',transactionId:'8001'}});
 assert.deepEqual(await m.restoreCustomerMembership(false),{verified:1,unresolved:0});
 f.finishResult={status:'finished',transactionId:'8002'};
 assert.deepEqual(await m.restoreCustomerMembership(true),{verified:0,unresolved:1});
});
test('missing finish response after payment leaves the same-tier reminder in place',async()=>{
 const {module:m,f}=await harness({...live,finishResult:undefined});
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/finish_unconfirmed/);
 assert.equal((await m.loadCustomerBillingStatus()).review.outcome,'unconfirmed');
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/checkout_review/);
 assert.equal(count(f,'purchase'),1);
});
test('native checkout checks the queue after product lookup and reports finish only on an exact match',()=>{
 const swift=readFileSync('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift','utf8');
 const purchase=swift.slice(swift.indexOf('@objc func productionPurchase'),swift.indexOf('private func productionSamples'));
 let cursor=-1;
 for(const fragment of ['let revision = productionRevision','try await productionAppVerified()','Product.products(for:',
   'productionSamples(token, unfinishedOnly: true)','revision == productionRevision','"status": "interrupted"',
   'UIApplication.shared.applicationState == .active','product.purchase(confirmIn:']){
  const pos=purchase.indexOf(fragment);assert.ok(pos>cursor,fragment);cursor=pos;
 }
 assert.match(swift,/Transaction\.updates[\s\S]*?productionRevision &\+= 1[\s\S]*?notifyListeners/);
 const finish=swift.slice(swift.indexOf('@objc func productionFinish'));
 assert.match(finish,/tx\.id == id[\s\S]*?tx\.environment == \.production[\s\S]*?tx\.appAccountToken == token[\s\S]*?productIDs\.contains\(tx\.productID\)[\s\S]*?await tx\.finish\(\)[\s\S]*?"status": "finished"[\s\S]*?return[\s\S]*?"status": "not_pending"/);
 assert.doesNotMatch(finish,/call\.resolve\(\)/);
});

test('a superseded status response cannot remove a pending reminder after a newer plan lookup',async()=>{
 const {module:m,f}=await harness({...live,purchase:{status:'pending'}});
 await m.purchaseCustomerMembership(family,limits);
 const gate=deferred();f.statusOverride=gate.wait.then(()=>({data:{status:'available',checkoutEnabled:true,dailyAsk:limits,plan:'family'}}));
 const earlier=count(f,'status');
 const slow=m.loadCustomerBillingStatus();await until(()=>count(f,'status')>earlier);
 f.statusOverride=null;
 assert.equal((await m.loadCustomerBillingStatus()).plan,'personal_plus');
 gate.resume();await slow;
 assert.equal(f.storage.size,1);
 await assert.rejects(m.purchaseCustomerMembership(family,limits),/checkout_review/);
});
test('a hidden screen cannot retire its pending review on a late reply',async()=>{
 const {module:m,f}=await harness({...live,purchase:{status:'pending'}});
 await m.purchaseCustomerMembership(family,limits);
 const gate=deferred();f.statusOverride=gate.wait.then(()=>({data:{status:'available',checkoutEnabled:true,dailyAsk:limits,plan:'family'}}));
 let visible=true;
 const earlier=count(f,'status');
 const slow=m.loadCustomerBillingStatus(()=>visible);
 await until(()=>count(f,'status')>earlier);visible=false;
 gate.resume();await slow;
 assert.equal(f.storage.size,1);
});

test('Supabase sign-out removes only auth keys and can retry after storage failure',async t=>{
 const {createClient}=await import('@supabase/supabase-js');
 const items=new Map(),key='offline-session',first='a'.repeat(64),second='b'.repeat(64);
 let failures=0;
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 t.after(()=>{
  if(original)Object.defineProperty(globalThis,'localStorage',original);
  else delete globalThis.localStorage;
 });
 // Use the installed Capacitor web adapter. Only its backing store and
 // the Supabase logout endpoint are simulated.
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,v),
  removeItem:k=>{
   if(k.endsWith(key)&&failures>0){failures--;throw Error('offline')}
   items.delete(k);
  },
  key:i=>Array.from(items.keys())[i],get length(){return items.size}
 }});
 const bundle=await build({entryPoints:['src/lib/secureStorage.ts'],write:false,platform:'node',
  format:'esm',bundle:true,mainFields:['module','main']});
 const {secureStorageAdapter:auth,checkoutStorage:store}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
 await store.write(first,'pending');await store.write(second,'unconfirmed');
 for(const n of [0,1,2]){
  let requests=0;
  await auth.setItem(key,JSON.stringify({access_token:'synthetic',refresh_token:'fixture',
   expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'test'}}));
  const client=createClient('https://offline.invalid','test',{
   auth:{persistSession:true,autoRefreshToken:false,detectSessionInUrl:false,storageKey:key,storage:auth},
   global:{fetch:async url=>{
    assert.equal(new URL(url).pathname,'/auth/v1/logout');requests++;
    return new Response(null,{status:204});
   }}
  });
  assert.equal((await client.auth.getSession()).data.session?.user.id,'test');
  await auth.setItem(key+'-code-verifier','fixture');await auth.setItem(key+'-user','fixture');
  failures=n;
  if(n===2){
   await assert.rejects(client.auth.signOut({scope:'local'}),/Auth session could not be removed/);
   assert.ok(await auth.getItem(key));
  }
  assert.equal((await client.auth.signOut({scope:'local'})).error,null);
  for(const suffix of ['','-code-verifier','-user'])assert.equal(await auth.getItem(key+suffix),null);
  assert.equal(await store.read(first),'pending');assert.equal(await store.read(second),'unconfirmed');
  assert.equal(items.size,2);assert.equal(requests,n===2?2:1);
 }
});

// Use both client modules with a synthetic deletion endpoint and device store.
// A retry after a confirmed deletion must stay entirely on the device.
async function deletionHarness(t){
 const f=globalThis.__deletionCase={owner:account,keys:new Map(),deletes:0,exits:0};
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 f.local=new Map();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:new Proxy({
  get length(){return f.local.size},
  key:i=>[...f.local.keys()][i]??null,
  getItem:k=>f.local.get(k)??null,
  setItem:(k,v)=>f.local.set(k,v),
  removeItem:k=>{
   if(f.rejectKey===k)throw Error('device locked');
   if(f.keepKey!==k)f.local.delete(k);
  }
 },{
  ownKeys:()=>[...f.local.keys()],
  getOwnPropertyDescriptor:(_,k)=>f.local.has(k)?{configurable:true,enumerable:true}:undefined,
 })});
 t.after(()=>{delete globalThis.__deletionCase;if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);else delete globalThis.localStorage});
 const stubs={
  '@/lib/supabase':`export const supabase={auth:{
    getSession:async()=>{
     if(f.authReadFails){
      await f.auth.getItem('session');
      return {data:{session:null}};
     }
     return {data:{session:f.owner?{user:{id:f.owner},access_token:'test'}:null}};
    },
    getUser:async()=>({data:{user:{id:f.owner}}}),
    signOut:async({scope})=>{if(scope!=='local'||f.owner!==f.deleted)throw Error('wrong exit');if(f.logoutFails)return {error:true};f.exits++;f.owner=null;return {}}
   },functions:{invoke:async name=>{
    if(name!=='delete-account')throw Error('unexpected service');
    f.deletes++;if(f.denied)return {error:Error('denied')};
    f.deleted=f.owner;return {data:{ok:true}}
   }}}`,
  '@aparajita/capacitor-secure-storage':`
   export const KeychainAccess={whenUnlockedThisDeviceOnly:'device'};
   const prefix='production_checkout_v1_';
   export const SecureStorage={
    setKeyPrefix:async()=>{},setDefaultKeychainAccess:async()=>{},setSynchronize:async()=>{},
    getItem:async k=>{
     if(k.startsWith(prefix))return f.keys.get(k.slice(prefix.length))??null;
     if(k!=='closed_account_v1'||f.unreadable)throw Error('private key');
     return f.journal??null;
    },
    setItem:async(k,value)=>{
     if(k!=='closed_account_v1'||f.writeFails)throw Error('private key');
     if(!f.dropWrite)f.journal=value;
    },
    removeItem:async k=>{
     if(k==='closed_account_v1'){if(!f.dropClear)delete f.journal;return}
     if(!k.startsWith(prefix)||f.locked)throw Error('locked');
     if(!f.silent)f.keys.delete(k.slice(prefix.length));
     if(f.switchOnRemove)f.owner=f.switchOnRemove
    }}`,
  '@/lib/sermonAccountErasure':`export class SermonAccountErasureError extends Error{};export const withSermonAccountErasure=async(a,b,fn)=>fn()`,
  '@/lib/dataExport':'export const exportUserData=()=>{}',
  '@capacitor/core':"export const Capacitor={getPlatform:()=>f.platform??'ios'},registerPlugin=()=>({})",
  '@capacitor/app':"export const App={getInfo:async()=>({version:'test',build:'offline'})}"
 };
 const bundle=await build({stdin:{contents:"export * from './src/lib/productionEngine';export {secureStorageAdapter} from './src/lib/secureStorage'",resolveDir:process.cwd()},write:false,bundle:true,platform:'node',format:'esm',
  alias:Object.fromEntries(['customerAppleSubscriptions','secureStorage','transcriptionRecoveryJournal','transcriptionCleanupQueue'].map(name=>['@/lib/'+name,'./src/lib/'+name+'.ts'])),
  plugins:[{name:'deleted-device',setup(b){
   b.onResolve({filter:/^@/},a=>stubs[a.path]?{path:a.path,namespace:'isolated'}:undefined);
   b.onLoad({filter:/.*/,namespace:'isolated'},a=>({contents:'const f=globalThis.__deletionCase;'+stubs[a.path]}));
  }}]});
 const restart=async()=>{
  const mod=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64')+'#'+Math.random());
  f.auth=mod.secureStorageAdapter;
  return mod;
 };
 const m=await restart();
 const key=async owner=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('solapath-checkout-v1/'+owner))).toString('hex');
 const a=await key(account),b=await key(other);
 f.keys.set(a,'pending');f.keys.set(b,'other account');return {m,f,a,b,restart};
}
for(const mode of ['same','no session','changed','switch during removal','locked','silent','denied','missing','web']){
 test('confirmed deletion cleans only the original local checkout reminder / '+mode,async t=>{
  const {m,f,a,b}=await deletionHarness(t);
  if(mode==='denied')f.denied=true;
  if(mode==='missing')f.keys.delete(a);
  if(mode==='web')f.platform='web';
  const result=await m.deleteAccount(account);
  assert.equal(result.ok,!f.denied);assert.equal(f.deletes,1);
  if(mode==='denied'){assert.equal(f.keys.size,2);assert.equal(f.exits,0);return}
  if(mode==='no session')f.owner=null;
  if(mode==='changed')f.owner=other;
  if(mode==='switch during removal')f.switchOnRemove=other;
  if(mode==='locked'||mode==='silent'){
   f[mode]=true;
   assert.equal(await m.finishDeletedSession(account),'retry');
   assert.equal(f.exits,0);assert.equal(f.keys.size,2);f[mode]=false;
  }
  const changed=mode==='changed'||mode==='switch during removal';
  assert.equal(await m.finishDeletedSession(account),changed?'changed':'exited');
  assert.equal(f.owner,changed?other:null);assert.equal(f.exits,changed||mode==='no session'?0:1);
  assert.equal(f.keys.has(a),mode==='web');assert.equal(f.keys.get(b),'other account');assert.equal(f.deletes,1);
 });
}

for(const mode of ['same','missing session','other login','switch while cleaning','locked storage','silent removal','logout failed','marker retained','auth read failed','two callers']){
 test('device closure resumes after process loss / '+mode,async t=>{
  const {m,f,a,b,restart}=await deletionHarness(t);
  assert.equal((await m.deleteAccount(account)).ok,true);
  assert.equal(f.journal,account);
  if(mode==='other login')f.owner=other;
  if(mode==='missing session')f.owner=null;
  if(mode==='switch while cleaning')f.switchOnRemove=other;
  const fault={'locked storage':'locked','silent removal':'silent','logout failed':'logoutFails','marker retained':'dropClear','auth read failed':'authReadFails'}[mode];
  if(fault){
   f[fault]=true;
   const first=await restart();
   assert.equal(await first.resumeDeletedSession(),'retry');
   assert.equal(f.journal,account);
   if(f.locked||f.silent||f.authReadFails)assert.equal(f.exits,0);
   f[fault]=false;
  }
  const fresh=await restart();
  const count=mode==='two callers'?2:1;
  const results=await Promise.all(Array.from({length:count},()=>fresh.resumeDeletedSession()));
  assert.ok(results.every(r=>r==='ready'));
  assert.equal(f.keys.has(a),false);assert.equal(f.keys.get(b),'other account');
  const changed=mode==='other login'||mode==='switch while cleaning';
  assert.equal(f.owner,changed?other:null);
  assert.equal(f.exits,changed||mode==='missing session'?0:1);
  assert.equal(f.journal,undefined);assert.equal(f.deletes,1);
  assert.equal(await (await restart()).resumeDeletedSession(),'ready');
  assert.equal(f.deletes,1);
 });
}
for(const mode of ['missing','denied','web','corrupt','unreadable','wrong owner','writeFails','dropWrite']){
 test('device closure never assumes success or dispatches another server deletion / '+mode,async t=>{
  const {m,f,a,b,restart}=await deletionHarness(t);
  if(mode==='denied'){f.denied=true;assert.equal((await m.deleteAccount(account)).ok,false)}
  if(mode==='web'){f.platform='web';assert.equal((await m.deleteAccount(account)).ok,true)}
  if(mode==='corrupt')f.journal='bad record';
  if(mode==='unreadable')f.unreadable=true;
  if(mode==='wrong owner'){
   f.journal=other;f.deleted=other;
   assert.equal((await m.deleteAccount(account)).ok,false);
   assert.equal(f.deletes,0);assert.equal(f.journal,other);
  }
  if(mode==='writeFails'||mode==='dropWrite'){
   f[mode]=true;
   assert.equal((await m.deleteAccount(account)).ok,true);
   assert.equal(f.keys.has(a),false);
   assert.equal(await m.finishDeletedSession(account),'exited');
   assert.equal(f.deletes,1);assert.equal(f.exits,1);assert.ok(!f.keys.has(a));assert.equal(f.keys.get(b),'other account');
   return;
  }
  const attempts=f.deletes;
  const block=mode==='corrupt'||mode==='unreadable';
  assert.equal(await (await restart()).resumeDeletedSession(),block?'retry':'ready');
  assert.equal(f.deletes,attempts);assert.equal(f.exits,0);assert.equal(f.owner,account);
  assert.equal(f.keys.get(a),'pending');assert.equal(f.keys.has(b),mode!=='wrong owner');
 });
}
test('device closure requires proof even when called directly and rejects duplicate requests',async t=>{
 const {m,f,a,b}=await deletionHarness(t);
 assert.equal(await m.finishDeletedSession(account),'retry');
 const results=await Promise.all([m.deleteAccount(account),m.deleteAccount(account)]);
 assert.equal(results.filter(r=>r.ok).length,1);
 assert.equal(await m.finishDeletedSession(other),'retry');
 assert.equal(f.exits,0);assert.equal(f.deletes,1);assert.equal(f.keys.get(b),'other account');
 assert.equal(await m.finishDeletedSession(account),'exited');
 assert.equal(f.exits,1);assert.ok(!f.keys.has(a));assert.equal(f.keys.get(b),'other account');
});

const closureKeys=id=>[
 'theway_draft_'+id+'_note','theway_draft_'+id+'_prayer','solapath.transcriptionConsent.'+id,
 'solapath.sermonInsightsConsent.v1.'+id,'solapath.transcriptionCleanup.v1.'+id,
 'solapath.transcriptionRecovery.v1.'+id
];
for(const fault of ['keepKey','rejectKey'])for(const [index,key] of closureKeys(account).entries()){
 test('closed account cache verifies removal and retries only on the device / '+fault+' '+index,async t=>{
  const {m,f,restart}=await deletionHarness(t);
  const keep=[...closureKeys(other),'theway_draft_global_prayer','theway_draft_'+account+'x_note','unrelated'];
  for(const item of [...keep,...closureKeys(account)])f.local.set(item,'fixture');
  f[fault]=key;
  assert.ok((await m.deleteAccount(account)).ok);
  assert.equal(await m.finishDeletedSession(account),'retry');
  assert.ok(f.local.has(key));assert.equal(f.journal,account);
  delete f[fault];
  const next=await restart();
  assert.equal(await next.resumeDeletedSession(),'ready');
  assert.deepEqual([...f.local.keys()],keep);
  assert.equal(f.deletes,1);assert.equal(f.exits,1);assert.equal(f.journal,undefined);
 });
}
for(const owner of [account,other,null]){
 test('closed account cache respects current login for shared navigation / '+(owner===account?'same':owner?'changed':'absent'),async t=>{
  const {m,f,restart}=await deletionHarness(t);
  const common=['solapath_active_ask_conv','solapath_ask_return_conv','solapath_pending_invite'];
  assert.ok((await m.deleteAccount(account)).ok);
  for(const item of [...common,...closureKeys(account),...closureKeys(other)])f.local.set(item,'fixture');
  f.owner=owner;
  assert.equal(await (await restart()).resumeDeletedSession(),'ready');
  assert.deepEqual([...f.local.keys()],owner===account?closureKeys(other):[...common,...closureKeys(other)]);
  assert.equal(f.deletes,1);assert.equal(f.exits,owner===account?1:0);
 });
}

test('missing or invalid disclosure pauses only checkout and still restores purchases',async()=>{
 const {module:m,f}=await harness({nativeEnabled:true,serverEnabled:true});
 for(const dailyAsk of [undefined,null,{}, {...limits,free:0},{...limits,family:1.5},{...limits,personal_plus:'17'},{...limits,owner:200},{...limits,free:10001}]){
  f.dailyAsk=dailyAsk;
  assert.deepEqual(await m.loadCustomerBillingStatus(),{enabled:true,plan:'personal_plus',checkoutEnabled:false});
  await assert.rejects(m.purchaseCustomerMembership(product,limits),/checkout_paused/);
 }
 assert.deepEqual(await m.restoreCustomerMembership(true),{verified:1,unresolved:0});
 assert.equal(count(f,'purchase'),0);
});
test('missing or stale displayed terms stop checkout before Apple and before saving a review',async()=>{
 const {module:m,f}=await harness({nativeEnabled:true,serverEnabled:true});
 for(const terms of [undefined,...Object.keys(limits).map(k=>({...limits,[k]:1}))]){
  await assert.rejects(m.purchaseCustomerMembership(product,terms),/checkout_terms_changed/);
 }
 assert.equal(count(f,'unfinished'),0);assert.equal(count(f,'purchase'),0);assert.equal(f.storage.size,0);
});
test('terms must still match after the unfinished transaction check',async()=>{
 const gate=deferred(),{module:m,f}=await harness({...live,readWait:gate.wait});
 const attempt=m.purchaseCustomerMembership(product,limits);
 await until(()=>count(f,'unfinished')===1);
 f.dailyAsk={...limits,personal_plus:13};
 gate.resume();await assert.rejects(attempt,/checkout_terms_changed/);
 assert.equal(count(f,'purchase'),0);assert.equal(f.storage.size,0);
 assert.deepEqual((await m.loadCustomerBillingStatus()).dailyAsk,f.dailyAsk);
});

test('the app shows a current, bounded account balance even during a purchase pause',async()=>{
 const {module:m,f}=await harness({...live});
 const day=new Date().toISOString().slice(0,10),value={day,remaining:0,limit:17};
 for(const askAllowance of [value,{...value,remaining:18},{...value,day:'2000-01-01'},
   {...value,limit:0},{...value,remaining:-1},{...value,remaining:1.5},{...value,limit:10001},null]){
  f.statusOverride={data:{status:'available',plan:'personal_plus',checkoutEnabled:false,askAllowance}};
  const result=await m.loadCustomerBillingStatus();
  assert.equal(result.checkoutEnabled,false);
  assert.equal(result.plan,'personal_plus');
  assert.deepEqual(result.askAllowance,askAllowance===value?value:undefined);
 }
});

test('an account change between catalog confirmation and checkout cannot open the sheet or save a reminder',async()=>{
 const {module,f}=await harness({nativeEnabled:true,serverEnabled:true});
 await assert.rejects(module.purchaseCustomerMembership(product,limits,other),/account_changed/);
 assert.deepEqual(f.calls,[]);assert.equal(f.storage.size,0);
});

test('a hidden or obsolete quote cannot hand off after a queue read or a durable review write',async()=>{
 for(const phase of ['start','queue','save']){
  let current=phase!=='start';
  const gate=deferred();
  const {module:m,f}=await harness({...live,readWait:gate.wait,onSave:()=>{if(phase==='save')current=false}});
  const attempt=m.purchaseCustomerMembership(product,limits,account,()=>current);
  if(phase==='queue'){await until(()=>count(f,'unfinished')===1);current=false}
  gate.resume();
  await assert.rejects(attempt,/quote_unavailable/);
  assert.equal(count(f,'purchase'),0);assert.equal(f.storage.size,0);
  if(phase==='start')assert.deepEqual(f.calls,[]);
  if(phase==='save')assert.equal(current,false);
 }
});
test('a visibility change inside the Apple sheet preserves verification and finish',async()=>{
 let current=true;
 const {module:m,f}=await harness({...live,onSheet:()=>{current=false}});
 assert.equal(await m.purchaseCustomerMembership(product,limits,account,()=>current),'verified');
 assert.equal(current,false);assert.equal(count(f,'claim'),1);assert.equal(count(f,'finish'),1);
});

test('Family source needs a current explicit flag and cannot change checkout or an individual purchase',async()=>{
 const {module:m,f}=await harness({...live});
 const day=new Date().toISOString().slice(0,10);
 for(const plan of ['free','personal_plus','family'])for(const viaFamily of [true,false,'true',1,undefined]){
  const balance={day,remaining:1,limit:17};
  f.statusOverride={data:{status:'available',plan,checkoutEnabled:false,askAllowance:{...balance,viaFamily,member:'hidden'}}};
  const result=await m.loadCustomerBillingStatus();
  assert.equal(result.plan,plan);
  assert.equal(result.checkoutEnabled,false);
  const conflict=viaFamily!==undefined&&viaFamily!==false&&(viaFamily!==true||plan!=='free');
  assert.equal(result.balanceConflict,conflict?true:undefined);
  assert.deepEqual(result.askAllowance,conflict?undefined:plan==='free'&&viaFamily===true?{...balance,viaFamily:true}:balance);
 }
});

test('last native quote check uses only displayed fields and clears an unsent attempt',async()=>{
 const {module:m,f}=await harness({...live,purchase:{status:'quote_changed',...row}});
 const shown={id:family,name:'Not sent',price:'$9.99',eligibleForIntro:true,introOfferPresent:true,
  introOfferIsFreeTrial:true,trialUnit:'week',trialPeriodCount:1,trialValue:1,privateNote:'not a quote'};
 const work=m.purchaseCustomerMembership(family,limits,account,()=>true,shown);
 shown.price='$8.99';
 await assert.rejects(work,/quote_changed/);
 const handoffs=f.calls.filter(c=>c[0]==='purchase');
 assert.equal(handoffs.length,1);
 assert.deepEqual(JSON.parse(handoffs[0][1].displayedQuote),{
  id:family,price:'$9.99',eligibleForIntro:true,introOfferPresent:true,introOfferIsFreeTrial:true,
  trialUnit:'week',trialPeriodCount:1,trialValue:1});
 assert.equal(f.storage.size,0);
 assert.equal(f.calls.some(c=>['claim','finish','restore'].includes(c[0])),false);
});

test('paid offer fields reach native checkout intact without unrelated data',async()=>{
 const {module:m,f}=await harness({...live,purchase:{status:'quote_changed',...row}});
 const offer={id:family,price:'$9.99',eligibleForIntro:true,introOfferPresent:true,introOfferIsFreeTrial:false,
  introMode:'payAsYouGo',introPrice:'$2.49',introUnit:'month',introValue:1,introPeriodCount:3};
 await assert.rejects(m.purchaseCustomerMembership(family,limits,account,()=>true,{...offer,privateNote:'omit'}),/quote_changed/);
 assert.deepEqual(JSON.parse(f.calls.find(c=>c[0]==='purchase')[1].displayedQuote),offer);
 assert.equal(f.storage.size,0);
});

test('only a definite native preflight failure retires the unsent reminder',async()=>{
 const {module:m,f}=await harness({...live,purchase:{status:'checkout_not_started',...row}});
 await assert.rejects(m.purchaseCustomerMembership(family,limits),/checkout_not_started/);
 assert.equal(f.storage.size,0);
 assert.equal(count(f,'claim')+count(f,'finish')+count(f,'restore'),0);
 f.onSheet=()=>{throw Error('lost result')};
 await assert.rejects(m.purchaseCustomerMembership(family,limits),/lost result/);
 assert.equal((await m.loadCustomerBillingStatus()).review.outcome,'unconfirmed');
 await assert.rejects(m.purchaseCustomerMembership(family,limits),/checkout_review/);
 assert.equal(count(f,'purchase'),2);
});
test('retiring a preflight attempt cannot clear a reminder on the next account',async()=>{
 const {module:m,f}=await harness({...live,purchase:{status:'pending'}});
 f.account=other;await m.purchaseCustomerMembership(family,limits);
 const saved=(await m.loadCustomerBillingStatus()).review.id;
 f.account=account;f.switchOnSheet=other;f.purchase={status:'checkout_not_started'};
 await assert.rejects(m.purchaseCustomerMembership(product,limits),/account_changed/);
 assert.equal(f.storage.size,1);
 assert.equal((await m.loadCustomerBillingStatus()).review.id,saved);
});

for(const reason of ['personal upgrade','lost sharing','accepted sharing','usage alone']){
 test('membership snapshot after queue lookup / '+reason,async()=>{
  const gate=deferred();
  const {module:m,f}=await harness({...live,readWait:gate.wait,purchase:{status:'cancelled'}});
  const day=new Date().toISOString().slice(0,10);
  const current=(plan,shared,remaining)=>({data:{status:'available',checkoutEnabled:true,plan,dailyAsk:limits,
   askAllowance:{day,limit:shared?17:limits[plan],remaining,...(shared?{viaFamily:true}:{})}}});
  const shared=reason==='lost sharing';
  f.statusOverride=current('free',shared,2);
  const work=m.purchaseCustomerMembership(family,limits,account,()=>true,undefined,{plan:'free',shared});
  await until(()=>count(f,'unfinished')===1);
  f.statusOverride=current(reason==='personal upgrade'?'personal_plus':'free',reason==='accepted sharing',1);
  gate.resume();
  if(reason==='usage alone'){
   assert.equal(await work,'cancelled');
   assert.equal(count(f,'purchase'),1);
  }else{
   await assert.rejects(work,/checkout_access_changed/);
   assert.equal(count(f,'purchase'),0);
  }
  assert.equal(f.storage.size,0);
  assert.equal(count(f,'restore')+count(f,'claim')+count(f,'finish'),0);
 });
}
test('a new tier before the first check stops checkout before queue inspection',async()=>{
 const {module:m,f}=await harness({...live,plan:'family'});
 await assert.rejects(m.purchaseCustomerMembership(product,limits,account,()=>true,undefined,
  {plan:'personal_plus',shared:false}),/checkout_access_changed/);
 assert.equal(count(f,'unfinished')+count(f,'purchase')+f.storage.size,0);
});

for(const [change,reason] of [['pause','checkout_paused'],['tier','checkout_access_changed'],
 ['terms','checkout_terms_changed'],['offline','plan_unavailable'],['removed','review_unavailable'],['none','']]){
 test('fresh checkout read after storing the reminder / '+change,async()=>{
  const {module:m,f}=await harness({...live,purchase:{status:'cancelled'}});
  f.onSave=()=>{
   if(change==='pause')f.checkoutEnabled=false;
   if(change==='tier')f.plan='family';
   if(change==='terms')f.dailyAsk={...limits,family:81};
   if(change==='offline')f.statusOverride={error:{message:'no connection'}};
   if(change==='removed')f.storage.clear();
  };
  const work=m.purchaseCustomerMembership(family,limits,account,()=>true,undefined,{plan:'personal_plus',shared:false});
  if(reason)await assert.rejects(work,e=>e.message===reason);
  else assert.equal(await work,'cancelled');
  assert.equal(count(f,'purchase'),reason?0:1);
  assert.equal(f.storage.size,0);
  assert.equal(count(f,'finish')+count(f,'restore')+count(f,'claim'),0);
 });
}

for(const mode of ['missing','yesterday','different cap','invalid count','another use','same']){
 test('balance seen on screen is checked again before handoff / '+mode,async()=>{
  const {module:m,f}=await harness({...live,purchase:{status:'cancelled'}});
  const day=new Date().toISOString().slice(0,10);
  const balance={day,limit:limits.free,remaining:2};
  const status=askAllowance=>({data:{status:'available',checkoutEnabled:true,dailyAsk:limits,plan:'free',askAllowance}});
  f.statusOverride=status(balance);
  f.onSave=()=>{
   const next={...balance};
   if(mode==='yesterday')next.day='2000-01-01';
   if(mode==='different cap')next.limit=limits.personal_plus;
   if(mode==='invalid count')next.remaining=4;
   if(mode==='another use')next.remaining--;
   f.statusOverride=status(mode==='missing'?undefined:next);
  };
  const work=m.purchaseCustomerMembership(product,limits,account,()=>true,undefined,
   {plan:'free',shared:false,balanceDay:day,balanceLimit:limits.free});
  const proceed=['another use','same'].includes(mode);
  if(proceed)assert.equal(await work,'cancelled');
  else await assert.rejects(work,/checkout_balance_unconfirmed/);
  assert.equal(count(f,'purchase'),proceed?1:0);
  assert.equal(f.storage.size,0);
  assert.equal(count(f,'restore')+count(f,'claim')+count(f,'finish'),0);
 });
}

test('same account with a replaced session after saving needs a new checkout tap',async()=>{
 const {module:m,f}=await harness({...live,purchase:{status:'cancelled'}});
 const buy=()=>m.purchaseCustomerMembership(product,limits,account,()=>true,undefined,{plan:'personal_plus',shared:false});
 f.onSave=()=>{f.token='replacement-session'};
 await assert.rejects(buy(),/account_changed/);
 assert.equal(f.storage.size,0);
 assert.equal(count(f,'purchase')+count(f,'finish')+count(f,'claim'),0);
 delete f.onSave;
 assert.equal(await buy(),'cancelled');
 assert.equal(count(f,'purchase'),1);
 assert.equal(f.storage.size,0);
});

test('credential refresh in an open purchase sheet preserves receipt verification for the original account',async()=>{
 const {module:m,f}=await harness({...live});
 f.onSheet=()=>{f.token='refreshed-during-sheet'};
 assert.equal(await m.purchaseCustomerMembership(product,limits,account,()=>true,undefined,
  {plan:'personal_plus',shared:false}),'verified');
 for(const action of ['purchase','claim','finish'])assert.equal(count(f,action),1);
 assert.equal(f.storage.size,0);
 assert.equal(count(f,'restore'),0);
});
