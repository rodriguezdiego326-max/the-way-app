import { strict as assert } from 'node:assert';
import { Buffer } from 'node:buffer';
import { X509Certificate, createHash } from 'node:crypto';
import { Environment, SignedDataVerifier } from '@apple/app-store-server-library';
import test from 'node:test';
import fs from 'node:fs';
import ts from 'typescript';
async function loadTS(name) {
  const source = fs.readFileSync(new URL('../supabase/functions/apple-subscription-sandbox/' + name, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
  return import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
}
const { appleRootG3 } = await loadTS('appleRoot.ts');
const { describeVerifiedSample } = await loadTS('policy.ts');

const owner = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const now = 1800000000000;
const sample = {
  environment: 'Sandbox', bundleId: 'com.rfgforge.solapath', appAccountToken: owner,
  productId: 'com.rfgforge.solapath.plus.monthly', type: 'Auto-Renewable Subscription',
  inAppOwnershipType: 'PURCHASED', transactionId: '200000123456', expiresDate: now + 3600000, signedDate: now,
};
test('verified samples never grant access, even while active', () => {
  const result = describeVerifiedSample(sample, owner, now);
  assert.equal(result.state, 'active_sample'); assert.equal(result.grantsAccess, false);
  assert.equal(result.environment, 'Sandbox');
});
test('account binding, bundle, environment, product and ownership cannot be bypassed', () => {
  for (const change of [
    { appAccountToken: 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee' }, { appAccountToken: null },
    { environment: 'Production' }, { bundleId: 'other.app' },
    { productId: 'unapproved.product' }, { type: 'Consumable' },
    { inAppOwnershipType: 'FAMILY_SHARED' }, { transactionId: '../other' },
    { expiresDate: NaN }, { signedDate: now + 60001 },
  ]) assert.throws(() => describeVerifiedSample({ ...sample, ...change }, owner, now));
});
test('expired, revoked and superseded samples are distinct and never grants', () => {
  for (const [change, state] of [
    [{ expiresDate: now - 1 }, 'expired'], [{ revocationDate: now - 1 }, 'revoked'], [{ isUpgraded: true }, 'superseded'],
  ]) {
    const result = describeVerifiedSample({ ...sample, ...change }, owner, now);
    assert.equal(result.state, state); assert.equal(result.grantsAccess, false);
  }
});
test('bundled trust anchor matches Apple G3 and is a CA', () => {
  const root = Buffer.from(appleRootG3, 'base64');
  assert.equal(createHash('sha256').update(root).digest('hex'), '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179');
  assert.equal(new X509Certificate(root).ca, true);
});
test('real Apple verifier rejects a forged or unsigned transaction', async () => {
  const verifier = new SignedDataVerifier([Buffer.from(appleRootG3, 'base64')], true, Environment.SANDBOX, 'com.rfgforge.solapath');
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  for (const token of [
    'not-a-jws', `${encode({ alg: 'none' })}.${encode(sample)}.`,
    `${encode({ alg: 'ES256', x5c: [appleRootG3] })}.${encode(sample)}.${Buffer.alloc(64).toString('base64url')}`,
  ]) await assert.rejects(() => verifier.verifyAndDecodeTransaction(token));
});

async function clientHarness({ signedIn = true, role = 'APP_OWNER', platform = 'ios', status = 'purchased', verificationError = false, sandboxError = false, environment = 'Sandbox', persistenceOutcome = 'stored', internalEnabled = false, ack = {}, switchDuring = '', restoreProofs, catalog, authErrorAt } = {}) {
  const counts = { purchase: 0, finish: 0, verify: 0, products: 0, sandbox: 0, transactions: 0, restore: 0 };
  const purchaseArgs = [], finishArgs = [];
  let account = owner;
  const switchIf = phase => { if (switchDuring === phase) account = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeef'; };
  const proof = { transactionId: sample.transactionId, productId: sample.productId, signedTransaction: 'fixture.tx.signature' };
  const native = {
    products: async () => { counts.products++; switchIf('products'); return { products: catalog ?? [{ id: sample.productId, price: '$5.99' }] }; },
    checkSandbox: async () => { counts.sandbox++; if (sandboxError) throw { code: 'apple_sandbox_refresh_unknown:StoreKit.StoreKitError:1' }; return { environment }; },
    internalCheckoutStatus: async () => ({enabled:internalEnabled}),
    transactions: async () => { counts.transactions++; return { proofs: [] }; },
    restore: async () => { counts.restore++; switchIf('restore'); return { proofs: restoreProofs ?? [proof] }; },
    purchase: async (args) => { purchaseArgs.push(args); counts.purchase++; switchIf('purchase'); return { status, ...proof }; },
    finish: async args => { finishArgs.push(args); counts.finish++; },
  };
  const supabase = {
    auth: { getSession: async () => ({ error: counts.products === authErrorAt, data: { session: signedIn ? { user: { id: account } } : null } }) },
    functions: { invoke: async () => { counts.verify++; switchIf('verify'); return verificationError ? { error: new Error('rejected') } : { data: { ...describeVerifiedSample(sample, owner, now), ...ack, persistence: persistenceOutcome === null ? undefined : { outcome: persistenceOutcome } } }; } },
  };
  const key = `__appleTest${Math.random().toString(36).slice(2)}`;
  globalThis[key] = { Capacitor: { getPlatform: () => platform }, registerPlugin: () => native, supabase, getAppAdminRole: async () => role };
  let source = fs.readFileSync(new URL('../src/lib/appleSubscriptions.ts', import.meta.url), 'utf8');
  source = source.replace(/^import .*;\n/gm, '');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
  const module = await import('data:text/javascript;base64,' + Buffer.from(`const { Capacitor, registerPlugin, supabase, getAppAdminRole } = globalThis['${key}'];\n${outputText}`).toString('base64'));
  delete globalThis[key];
  return { module, counts, purchaseArgs, finishArgs, changeUser:()=>{ account='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeef'; } };
}
test('client blocks non-owner and non-iOS purchase attempts', async () => {
  for (const options of [{ role: 'APP_ADMIN' }, { role: null }, { platform: 'web' }]) {
    const { module, counts } = await clientHarness(options);
    await assert.rejects(() => module.testApplePurchase(sample.productId));
    assert.equal(counts.purchase, 0);
  }
});
test('cancelled and pending checkout are not verified or finished', async () => {
  for (const status of ['cancelled', 'pending']) {
    const { module, counts } = await clientHarness({ status });
    const result = await module.testApplePurchase(sample.productId);
    assert.equal(result.status, status); assert.equal(counts.verify, 0); assert.equal(counts.finish, 0);
  }
});
test('failed server verification leaves the transaction unfinished for retry', async () => {
  const { module, counts } = await clientHarness({ verificationError: true });
  await assert.rejects(() => module.testApplePurchase(sample.productId));
  assert.equal(counts.finish, 0);
});
test('verified sandbox sample is acknowledged and finished without granting access', async () => {
  const { module, counts } = await clientHarness();
  const result = await module.testApplePurchase(sample.productId);
  assert.equal(result.status, 'verified'); assert.equal(result.samples[0].grantsAccess, false);
  assert.equal(counts.finish, 1);
});
test('catalog can load independently while Apple app verification fails', async () => {
  const { module, counts } = await clientHarness({ sandboxError: true });
  await assert.rejects(() => module.verifyAppleTestEnvironment());
  const products = await module.loadAppleProducts();
  assert.equal(products[0].price, '$5.99');
  assert.equal(counts.sandbox, 1); assert.equal(counts.products, 1); assert.equal(counts.purchase, 0);
});
test('environment check rejects production and unknown responses', async () => {
  for (const environment of ['Production', '', 'Xcode']) {
    const { module } = await clientHarness({ environment });
    await assert.rejects(() => module.verifyAppleTestEnvironment(), /sandbox_required/);
  }
});
test('catalog, environment and history are all owner and iOS restricted', async () => {
  for (const options of [{ role: 'APP_ADMIN' }, { role: null }, { platform: 'web' }]) {
    const { module, counts } = await clientHarness(options);
    for (const action of [module.loadAppleProducts, module.verifyAppleTestEnvironment, () => module.restoreAppleSamples(false), () => module.restoreAppleSamples(true)]) await assert.rejects(action);
    assert.equal(counts.products + counts.sandbox + counts.transactions + counts.restore, 0);
  }
});
test('history refresh with no purchases does not claim a pending transaction', async () => {
  const { module, counts } = await clientHarness({ sandboxError: true });
  assert.deepEqual(await module.restoreAppleSamples(false), []);
  assert.equal(counts.sandbox + counts.purchase + counts.finish + counts.verify, 0);
});
test('restored samples must still pass server verification before finish', async () => {
  const { module, counts } = await clientHarness({ verificationError: true });
  await assert.rejects(() => module.restoreAppleSamples(true), /verification_failed/);
  assert.equal(counts.verify, 1); assert.equal(counts.finish, 0);
});
test('diagnostics accept bounded metadata but never arbitrary native text', async () => {
  const { module } = await clientHarness();
  const safe = 'apple_restore_system:StoreKit.StoreKitError:1:ASDErrorDomain:500';
  assert.equal(module.appleDiagnostic({ code: safe }), safe);
  for (const code of ['account=user@example.com', safe + '\nprivate text', 'apple_restore:' + 'a'.repeat(81) + ':1', 'apple_restore:Error:1:https://private.test:1']) {
    assert.equal(module.appleDiagnostic({ code }), 'apple_diagnostic_unavailable');
  }
});

test('regular members can preview prices without sandbox verification or purchases', async () => {
 const { module, counts } = await clientHarness({role:null, sandboxError:true});
 assert.equal((await module.loadMembershipProducts())[0].price, '$5.99');
 assert.deepEqual(counts, {purchase:0,finish:0,verify:0,products:1,sandbox:0,transactions:0,restore:0});
 await assert.rejects(() => module.testApplePurchase(sample.productId));
});
test('membership catalog requires signed-in iOS session', async () => {
 for (const options of [{signedIn:false}, {platform:'web'}]) {
  const {module,counts}=await clientHarness(options);
  await assert.rejects(() => module.loadMembershipProducts());
  assert.equal(counts.products,0);
 }
});

test('ambiguous, rejected, conflicting or missing persistence never finishes a purchase', async () => {
  for (const persistenceOutcome of ['unknown','rejected','conflict','failed',null]) {
    const { module, counts } = await clientHarness({ persistenceOutcome });
    await assert.rejects(() => module.testApplePurchase(sample.productId), /verification_failed_persistence/);
    assert.equal(counts.verify, 1); assert.equal(counts.finish, 0);
    await assert.rejects(() => module.restoreAppleSamples(true), /verification_failed_persistence/);
    assert.equal(counts.verify, 2); assert.equal(counts.finish, 0);
  }
});
test('idempotent previously stored transaction can safely finish on restore', async () => {
  const { module, counts } = await clientHarness({ persistenceOutcome: 'already_stored' });
  const samples = await module.restoreAppleSamples(true);
  assert.equal(samples[0].persistence.outcome,'already_stored');
  assert.equal(samples[0].grantsAccess,false);
  assert.equal(counts.finish,1);
});

test('offer availability and account eligibility are diagnosed independently', async () => {
  const {module}=await clientHarness();
  const base={id:sample.productId,name:'Personal Plus',price:'$5.99',eligibleForIntro:true};
  const trial={...base,introOfferPresent:true,introOfferIsFreeTrial:true,trialValue:1,trialUnit:'week'};
  assert.deepEqual(module.appleTrialStatus(trial),{offer:'seven_day',eligibility:'eligible',trialAvailable:true});
  assert.equal(module.appleTrialStatus({...trial,trialValue:7,trialUnit:'day'}).trialAvailable,true);
  assert.deepEqual(module.appleTrialStatus({...trial,eligibleForIntro:false}),{offer:'seven_day',eligibility:'ineligible',trialAvailable:false});
  assert.equal(module.appleTrialStatus({...base,introOfferPresent:false}).offer,'missing');
  assert.equal(module.appleTrialStatus({...base,introOfferPresent:true,introOfferIsFreeTrial:false}).offer,'not_free');
  assert.equal(module.appleTrialStatus({...trial,trialValue:2}).offer,'different_duration');
  assert.equal(module.appleTrialStatus({...base,eligibleForIntro:undefined}).offer,'unknown');
  assert.equal(module.appleTrialStatus({...base,eligibleForIntro:undefined}).eligibility,'unknown');
});
test('standard and trial modes pass only after verified sandbox preflight',async()=>{
 for(const mode of ['standard','trial']){
  for(const options of [{environment:'Production'},{environment:'Xcode'},{sandboxError:true},{role:null}]){
   const {module,counts}=await clientHarness(options);
   await assert.rejects(()=>module.testApplePurchase(sample.productId,mode));
   assert.equal(counts.purchase,0);assert.equal(counts.verify,0);assert.equal(counts.finish,0);
  }
  const {module,counts,purchaseArgs}=await clientHarness();
  assert.equal((await module.testApplePurchase(sample.productId,mode)).status,'verified');
  assert.equal(counts.sandbox,1);assert.equal(counts.finish,1);
  assert.deepEqual(purchaseArgs,[{productId:sample.productId,accountToken:owner,mode}]);
 }
});
test('standard test preserves unfinished purchase on persistence failure',async()=>{
 const {module,counts}=await clientHarness({persistenceOutcome:'unknown'});
 await assert.rejects(()=>module.testApplePurchase(sample.productId,'standard'),/verification_failed_persistence/);
 assert.equal(counts.purchase,1);assert.equal(counts.finish,0);
});
test('invalid purchase mode cannot open checkout',async()=>{
 const {module,counts}=await clientHarness();
 await assert.rejects(()=>module.testApplePurchase(sample.productId,'invalid'),/invalid_purchase_mode/);
 assert.equal(counts.purchase,0);
});
test('native source requires verified sandbox before checkout in either mode',()=>{
 const swift=fs.readFileSync(new URL('../plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift',import.meta.url),'utf8');
 const purchase=swift.slice(swift.indexOf('@objc func purchase'),swift.indexOf('private func transactionSamples'));
 assert.match(purchase,/\["trial", "standard", "internal_diagnostic"\]\.contains\(mode\)/);
 assert.ok(purchase.indexOf('try await requireSandbox()')<purchase.indexOf('if mode == "trial"'));
 assert.ok(purchase.indexOf('if mode == "trial"')<purchase.indexOf('product.purchase('));
 assert.match(purchase,/offer\.period\.unit == \.day && offer\.period\.value == 7/);
 assert.match(purchase,/transaction\.environment == \.sandbox/);
 assert.match(purchase,/transaction\.appAccountToken == token, transaction\.productID == id/);
 assert.doesNotMatch(purchase,/await transaction\.finish/);
});

test('unknown or malformed StoreKit period metadata never masquerades as a different duration',async()=>{
 const {module}=await clientHarness();
 const trial={id:sample.productId,name:'Personal Plus',price:'$5.99',eligibleForIntro:true,introOfferPresent:true,introOfferIsFreeTrial:true,trialValue:1,trialUnit:'week',trialPeriodCount:1};
 assert.equal(module.appleTrialStatus(trial).trialAvailable,true);
 for(const patch of [{trialUnit:'unknown'},{trialUnit:'debug description'},{trialValue:0},{trialValue:NaN},{trialValue:'1'},{trialPeriodCount:2},{trialPeriodCount:0}]){
  const result=module.appleTrialStatus({...trial,...patch});
  assert.equal(result.offer,'unknown');assert.equal(result.trialAvailable,false);
 }
 assert.equal(module.appleTrialStatus({...trial,trialValue:7,trialUnit:'day'}).trialAvailable,true);
 assert.equal(module.appleTrialStatus({...trial,trialValue:1,trialUnit:'month'}).offer,'different_duration');
});
test('native StoreKit duration uses explicit enum mapping instead of debug descriptions',()=>{
 const swift=fs.readFileSync(new URL('../plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift',import.meta.url),'utf8');
 assert.match(swift,/case \.week: return "week"/);
 assert.match(swift,/case \.day: return "day"/);
 assert.match(swift,/row\["trialUnit"\] = periodUnit\(offer.period.unit\)/);
 assert.match(swift,/row\["trialPeriodCount"\] = offer.periodCount/);
 assert.doesNotMatch(swift,/String\(describing: offer.period.unit\)/);
});

test('internal checkout is disabled by default and restricted to owner, iOS and one product',async()=>{
 for(const options of [{},{internalEnabled:true,role:null},{internalEnabled:true,platform:'web'},{internalEnabled:true,signedIn:false}]){
  const {module,counts}=await clientHarness(options);
  await assert.rejects(()=>module.testApplePurchase(sample.productId,'internal_diagnostic'));
  assert.equal(counts.purchase,0);
 }
 const {module,counts}=await clientHarness({internalEnabled:true});
 await assert.rejects(()=>module.testApplePurchase('com.rfgforge.solapath.family.monthly','internal_diagnostic'),/internal_checkout_disabled/);
 assert.equal(counts.purchase,0);
});
test('explicitly enabled internal diagnostic does not call failing AppTransaction preflight, but requires durable sandbox verification',async()=>{
 const {module,counts,purchaseArgs}=await clientHarness({internalEnabled:true,sandboxError:true});
 const result=await module.testApplePurchase(sample.productId,'internal_diagnostic');
 assert.equal(result.status,'verified');assert.equal(counts.sandbox,0);assert.equal(counts.verify,1);assert.equal(counts.finish,1);
 assert.deepEqual(purchaseArgs,[{productId:sample.productId,accountToken:owner,mode:'internal_diagnostic'}]);
 assert.equal(result.samples[0].grantsAccess,false);
 for(const options of [{persistenceOutcome:'unknown'},{verificationError:true}]){
  const f=await clientHarness({internalEnabled:true,sandboxError:true,...options});
  await assert.rejects(()=>f.module.testApplePurchase(sample.productId,'internal_diagnostic'));
  assert.equal(f.counts.finish,0);
 }
});
test('native internal diagnostic has default-off marker, signed plist gate and sandbox transaction check',()=>{
 const swift=fs.readFileSync(new URL('../plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift',import.meta.url),'utf8');
 const yaml=fs.readFileSync(new URL('../codemagic.yaml',import.meta.url),'utf8');
 assert.match(swift,/internalCheckoutCompiled = false/);
 assert.match(swift,/internalCheckoutCompiled && Bundle.main.bundleIdentifier/);
 assert.match(swift,/SolapathInternalCheckoutDiagnostic/);
 assert.match(swift,/guard internalCheckoutEnabled, id == "com.rfgforge.solapath.plus.monthly"/);
 assert.match(swift,/transaction\.environment == \.sandbox/);
 assert.match(yaml,/testFlightInternalTestingOnly": true/);
 assert.match(yaml,/enable-internal-checkout.py/);
});

test('internal diagnostic uses the active UIKit scene and cannot silently fall back to implicit presentation',()=>{
 const swift=fs.readFileSync(new URL('../plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift',import.meta.url),'utf8');
 const purchase=swift.slice(swift.indexOf('let purchaseResult: Product.PurchaseResult'),swift.indexOf('switch purchaseResult'));
 assert.match(swift,/let restrictConcurrentCheckout = stagingCheckout \|\| familyTest \|\| mode == "internal_diagnostic"\s+if restrictConcurrentCheckout \{\s+guard !internalAttemptInFlight/);
 assert.match(purchase,/let purchaseResult: Product\.PurchaseResult\s+if restrictConcurrentCheckout \{/);
 assert.match(purchase,/#available\(iOS 17.0, \*\)/);
 assert.match(purchase,/self\.bridge\?\.viewController\?\.viewIfLoaded\?\.window/);
 assert.match(purchase,/window\.isKeyWindow/);
 assert.match(purchase,/scene\.activationState == \.foregroundActive/);
 assert.match(purchase,/UIApplication\.shared\.applicationState == \.active/);
 assert.match(purchase,/throw Failure\("purchase_scene_unavailable"\)/);
 assert.match(purchase,/product\.purchase\(confirmIn: scene, options: \[\.appAccountToken\(token\)\]\)/);
 assert.match(purchase,/\} else \{\s*purchaseResult = try await product\.purchase\(options:/);
});
test('a cancelled internal diagnostic never verifies or finishes a transaction',async()=>{
 const {module,counts}=await clientHarness({internalEnabled:true,sandboxError:true,status:'cancelled'});
 const r=await module.testApplePurchase(sample.productId,'internal_diagnostic');
 assert.equal(r.status,'cancelled');
 assert.equal(counts.purchase,1);assert.equal(counts.verify,0);assert.equal(counts.finish,0);
});

test('Sandbox checkout and restore require the exact transaction, product and environment', async () => {
  for (const ack of [{transactionId: '200000123457'}, {productId: 'com.rfgforge.solapath.family.monthly'},
      {environment:'Production'}, {grantsAccess:true}]) {
    const f = await clientHarness({ack});
    await assert.rejects(f.module.testApplePurchase(sample.productId), /verification_failed/);
    await assert.rejects(f.module.restoreAppleSamples(true), /verification_failed/);
    assert.equal(f.counts.finish, 0);
  }
});
test('account changes during Apple or server work preserve unfinished transactions', async () => {
  for (const switchDuring of ['purchase','restore','verify']) {
    const f = await clientHarness({switchDuring});
    const action = switchDuring === 'restore' ? f.module.restoreAppleSamples(true) : f.module.testApplePurchase(sample.productId);
    await assert.rejects(action, /account_changed/);
    assert.equal(f.counts.verify, switchDuring === 'verify' ? 1 : 0);
    assert.equal(f.counts.finish, 0);
  }
});
test('unidentified or wrong-bundle restore results cannot reach the server', async () => {
  for (const restoreProofs of [['old-interface'],[null],Array(101).fill(null),
      [{transactionId:'9',productId:'com.rfgforge.solapath.staging.family.monthly',signedTransaction:'fixture.tx.signature'}]]) {
    const f = await clientHarness({restoreProofs});
    await assert.rejects(f.module.restoreAppleSamples(true), /invalid_sandbox_proof/);
    assert.equal(f.counts.verify + f.counts.finish, 0);
  }
});
test('native finish is scoped to the same account, product and StoreKit identifier', async () => {
  const f = await clientHarness();
  await f.module.testApplePurchase(sample.productId);
  await f.module.restoreAppleSamples(true);
  const expected = {accountToken: owner, productId: sample.productId, transactionId: sample.transactionId};
  assert.deepEqual(f.finishArgs, [expected,expected]);
  const swift = fs.readFileSync(new URL('../plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift',import.meta.url),'utf8');
  const read = swift.slice(swift.indexOf('private func transactionSamples'),swift.indexOf('@objc func transactions'));
  assert.equal(read.match(/tx.appAccountToken == owner/g)?.length,2);
  assert.ok(read.includes('return ["proofs": proofs]') && read.includes('return ["transactions": transactions]'));
  const finish = swift.slice(swift.indexOf('@objc func finish'),swift.indexOf('@objc func manage'));
  assert.match(finish,/tx\.id == id,[^]*tx\.environment == \.sandbox,[^]*tx\.appAccountToken == token, tx\.productID == product[^]*await tx\.finish/);
});

test('duration and eligibility alone cannot establish a free trial',async()=>{
  const {module}=await clientHarness();
  const trial={eligibleForIntro:true,trialValue:7,trialUnit:'day',trialPeriodCount:1,introOfferPresent:true,introOfferIsFreeTrial:true};
  for(const key of ['introOfferPresent','introOfferIsFreeTrial','eligibleForIntro']){
    for(const value of [undefined,null,0,1,'true',false]){
      assert.equal(module.appleTrialStatus({...trial,[key]:value}).trialAvailable,false,key);
    }
  }
});
test('membership catalog rejects ambiguous IDs and unusable prices without losing valid localized prices',async()=>{
  const key='com.rfgforge.solapath.';
  const valid=[{id:key+'family.annual',price:'49,99 €'},{id:key+'plus.annual',price:'‏٥٠٫٩٩ ر.س.'}];
  const plus={id:key+'plus.monthly',price:'$5.99'};
  for(const price of [null,0,undefined,'','  ','N/A','\n$4.99']){
    const catalog=[null,...valid,plus,{...plus,price:'$7.99'},{id:key+'family.monthly',price},{id:key+'staging.family.monthly',price:'$8.99'}];
    const {module,counts}=await clientHarness({catalog});
    assert.deepEqual(await module.loadMembershipProducts(),valid);
    assert.equal(counts.purchase,0);
  }
});
test('membership prices are discarded across a session switch or auth error',async()=>{
  for(const options of [{switchDuring:'products'},{authErrorAt:0},{authErrorAt:1}]){
    const {module,counts}=await clientHarness(options);
    await assert.rejects(module.loadMembershipProducts(),/account_changed|sign_in_required/);
    assert.equal(counts.products,options.authErrorAt===0?0:1);
  }
});
test('submission draft covers four regular SKUs with short localized names, intervals and descriptions',()=>{
  const draft=fs.readFileSync(new URL('../tests/subscriptions/APP-STORE-SUBMISSION-DRAFT.md',import.meta.url),'utf8');
  const rows=draft.split('\n').filter(line=>line.startsWith('| com.')).map(line=>line.split('|').slice(1,-1).map(s=>s.trim()));
  const ids=['plus','family'].flatMap(plan=>['annual','monthly'].map(interval=>'com.rfgforge.solapath.'+plan+'.'+interval));
  assert.deepEqual(rows.map(row=>row[0]).sort(),ids.sort());
  for(const row of rows){
    assert.equal(row.length,5);
    const [id,en,es,...descriptions]=row;
    const monthly=id.endsWith('.monthly');
    assert.match(en,monthly?/ Monthly$/:/ Yearly$/);
    assert.match(es,monthly?/ mensual$/:/ anual$/);
    for(const name of [en,es])assert.ok(name.length>=2 && name.length<=30,name);
    for(const description of descriptions)assert.ok(description.length>0 && description.length<=45,description);
  }
});

test('storefront drafts meet field limits in both languages and explain shared usage and renewal',()=>{
 const versions=JSON.parse(fs.readFileSync(new URL('../tests/subscriptions/app-store-listing.draft.json',import.meta.url),'utf8'));
 assert.deepEqual(Object.keys(versions),['en-US','es-MX']);
 for(const [locale,copy] of Object.entries(versions)){
  const {name,subtitle,promotionalText,keywords,description}=copy;
  assert.equal(name,'SOLAPATH');
  for(const [field,max] of [[name,30],[subtitle,30],[promotionalText,170],[description,4000]]){
   assert.ok(field.trim()===field&&field.length>=2&&field.length<=max);
  }
  assert.ok(Buffer.byteLength(keywords,'utf8')<=100);
  const words=keywords.toLowerCase().split(',');
  assert.equal(new Set(words).size,words.length);
  assert.ok(words.every(w=>w.length>=3&&w.trim()===w&&w!=='solapath'));
  for(const path of ['/privacy','/terms'])assert.ok(description.includes('https://solapath.app'+path));
  assert.match(description,locale==='en-US'?/share a daily limit/:/comparten un límite diario/);
  assert.match(description,locale==='en-US'?/renew automatically/:/renuevan automáticamente/);
  assert.match(description,locale==='en-US'?/does not cancel renewal/:/no cancela la renovación/);
  assert.doesNotMatch(JSON.stringify(copy),/sandbox|testflight|unlimited|sin límite|free trial|prueba gratis|\$\d/i);
 }
});

test('all four regular quotes require the same account, price, offer and duration on a fresh read',async()=>{
 for(const plan of ['plus','family'])for(const interval of ['monthly','annual']){
  const id='com.rfgforge.solapath.'+plan+'.'+interval;
  const record={id,price:'49,99 €',eligibleForIntro:true,introOfferPresent:true,introOfferIsFreeTrial:true,
   trialUnit:'week',trialValue:1,trialPeriodCount:1};
  const catalog=[record];
  const {module,counts,changeUser}=await clientHarness({catalog});
  const [shown]=await module.loadMembershipProducts();
  assert.equal(await module.recheckMembershipQuote(shown),owner);
  assert.ok(!JSON.stringify(shown).includes(owner));
  await assert.rejects(module.recheckMembershipQuote({...shown}),/account_changed/);
  for(const patch of [{price:'59,99 €'},{eligibleForIntro:false},{introOfferPresent:false},
   {introOfferIsFreeTrial:false,trialUnit:undefined,trialValue:undefined,trialPeriodCount:undefined,
    introMode:'payUpFront',introPrice:'2,49 €',introUnit:'month',introValue:1,introPeriodCount:1},
   {trialUnit:'month'},{trialValue:3},{trialPeriodCount:2}]){
   catalog[0]={...record,...patch};
   await assert.rejects(module.recheckMembershipQuote(shown),/quote_changed/);
  }
  catalog.length=0;
  await assert.rejects(module.recheckMembershipQuote(shown),/quote_unavailable/);
  catalog.push({...record},{...record});
  await assert.rejects(module.recheckMembershipQuote(shown),/quote_unavailable/);
  catalog.pop();changeUser();
  await assert.rejects(module.recheckMembershipQuote(shown),/account_changed/);
  assert.equal(counts.purchase,0);assert.equal(counts.finish,0);
 }
});

test('review links bind both languages to the recorded Apple product, tier and native duration',async()=>{
 const {verifyProductMap}=await import('./verify-membership-bundle.mjs');
 const read=path=>fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');
 const swift=read('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift');
 const draft=read('tests/subscriptions/APP-STORE-SUBMISSION-DRAFT.md');
 const record=JSON.parse(read('tests/subscriptions/evidence/APPLE-LAUNCH-READBACK-2026-12-15.json'));
 assert.equal(verifyProductMap(swift,draft,record).length,4);
 for(const [from,to] of [['Anual → Familia','Mensual → Familia'],['Monthly → Personal Plus','Monthly → Family'],
  ['subscriptions/6840272143','subscriptions/6840272973']]){
  assert.throws(()=>verifyProductMap(swift,draft.replaceAll(from,to),record));
 }
 assert.throws(()=>verifyProductMap(swift.replaceAll('.plus.annual','.plus.monthly'),draft,record));
 for(const change of [{duration:'1 year'},{level:1},{appleId:'6840272973'}]){
  const wrong=structuredClone(record);
  Object.assign(wrong.products.find(p=>p.productId.endsWith('.plus.monthly')),change);
  assert.throws(()=>verifyProductMap(swift,draft,wrong));
 }
});

test('both deletion drafts use the help and renewal destinations available before account closure',()=>{
 const read=path=>fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');
 const screen=read('src/screens/AccountDeletionScreen.tsx');
 const privacy=read('tests/subscriptions/APP-PRIVACY-REVIEW.md');
 const submission=read('tests/subscriptions/APP-STORE-SUBMISSION-DRAFT.md');
 const links=['https://solapath.app/support','https://apps.apple.com/account/subscriptions'];
 for(const url of links) assert.ok(screen.includes("Browser.open({ url: '"+url+"' })"));
 const copies=privacy.split('## Copy for the privacy and deletion pages')[1].split('## Support review')[0]
  .split('\n').filter(line=>/^\*\*(English|Español)\*\*/.test(line));
 assert.equal(copies.length,2);
 for(const copy of copies)for(const url of links)assert.ok(copy.includes(']('+url+')'));
 for(const title of ['English account help','Ayuda en español']){
  const section=submission.split('### '+title)[1].split('### ')[0];
  assert.ok(section.includes(']('+links[0]+')'));
 }
 for(const [,href] of privacy.matchAll(/\]\(([^)]+)\)/g)){
  if(href.startsWith('https://'))continue;
  assert.ok(fs.statSync(new URL('../tests/subscriptions/'+href,import.meta.url)).isFile(),href);
 }
});

test('paid terms must be complete and unchanged at checkout for every product',async()=>{
 for(const plan of ['plus','family'])for(const interval of ['monthly','annual']){
  const record={id:'com.rfgforge.solapath.'+plan+'.'+interval,price:'49,99 €',eligibleForIntro:true,
   introOfferPresent:true,introOfferIsFreeTrial:false,introMode:'payAsYouGo',introPrice:'2,49 €',
   introUnit:'month',introValue:1,introPeriodCount:3};
  const catalog=[record],{module,counts}=await clientHarness({catalog});
  const [shown]=await module.loadMembershipProducts();
  assert.equal(await module.recheckMembershipQuote(shown),owner);
  for(const patch of [{introPrice:'2,59 €'},{introPeriodCount:2},{introUnit:'week'},{introValue:2},
   {introMode:'payUpFront',introPeriodCount:1}]){
   catalog[0]={...record,...patch};
   await assert.rejects(module.recheckMembershipQuote(shown),/quote_changed/);
  }
  for(const patch of [{introPrice:' '},{introMode:'unknown'},{introMode:'payUpFront'},{introPeriodCount:0},
   {introValue:0.5},{introUnit:'days'},{introOfferIsFreeTrial:true},{trialValue:1},{introPrice:undefined}]){
   catalog[0]={...record,...patch};
   assert.deepEqual(await module.loadMembershipProducts(),[]);
  }
  assert.equal(counts.purchase,0);
 }
});
