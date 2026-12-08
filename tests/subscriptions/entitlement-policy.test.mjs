import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

const source=readFileSync(new URL('./entitlement-policy.ts',import.meta.url),'utf8');
const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}});
const {evaluatePurchaserSnapshot:evaluate}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
const now=Date.UTC(2026,11,7,20);
const accountId='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7';
const context={accountId,boundOriginalTransactionId:'1000000000001',appleStatus:1,observedAtMs:now-1000,nowMs:now,maximumSnapshotAgeMs:900000};
const tx={environment:'Production',bundleId:'com.rfgforge.solapath',type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',transactionId:'1000000000002',originalTransactionId:context.boundOriginalTransactionId,appAccountToken:accountId,productId:'com.rfgforge.solapath.plus.monthly',purchaseDate:now-86400000,signedDate:now-1000,expiresDate:now+86400000};
const verdict=(patch={},ctx={})=>evaluate({...tx,...patch},{...context,...ctx});
const rejected=(patch,ctx,reason)=>assert.deepEqual(verdict(patch,ctx),{eligible:false,reason});
for(const [suffix,plan] of [['plus.monthly','personal_plus'],['plus.annual','personal_plus'],['family.monthly','family'],['family.annual','family']]){
 test('verified active purchaser: '+suffix,()=>assert.deepEqual(verdict({productId:'com.rfgforge.solapath.'+suffix}),{eligible:true,plan,expiresAtMs:tx.expiresDate}));
}
test('cancellation does not remove an active purchased period',()=>assert.equal(verdict({autoRenewStatus:0}).eligible,true));
test('expired boundary and explicit expired status deny',()=>{
 rejected({expiresDate:now},{},'expired');
 rejected({},{appleStatus:2},'expired');
});
test('refund and revocation override an active status',()=>{
 rejected({revocationDate:now-10},{},'revoked');
 rejected({},{appleStatus:5},'revoked');
});
test('superseded subscription does not grant access',()=>rejected({isUpgraded:true},{},'superseded'));
test('retry, grace, and unknown status are separate non-grant decisions',()=>{
 rejected({},{appleStatus:3},'billing_retry');
 rejected({},{appleStatus:4},'grace_requires_reconciliation');
 rejected({},{appleStatus:0},'unknown_status');
 rejected({},{appleStatus:'1'},'unknown_status');
});
test('sandbox and local test receipts cannot grant paid access',()=>{
 for(const environment of ['Sandbox','Xcode','LocalTesting',undefined])rejected({environment},{},'invalid_transaction');
});
test('wrong bundle, wrong type, and unsupported ownership deny',()=>{
 for(const patch of [{bundleId:'other.app'},{type:'Consumable'},{inAppOwnershipType:'FAMILY_SHARED'},{inAppOwnershipType:'ASSIGNED'},{isUpgraded:'false'}])rejected(patch,{},'invalid_transaction');
});
test('account and original transaction binding cannot be bypassed',()=>{
 rejected({appAccountToken:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'},{},'account_mismatch');
 rejected({appAccountToken:undefined},{},'account_mismatch');
 rejected({originalTransactionId:'1000000000003'},{},'account_mismatch');
});
test('unknown product and inherited property names deny',()=>{
 for(const productId of ['other.product','constructor','__proto__',undefined])rejected({productId},{},'unsupported_product');
});
test('malformed IDs or timestamps cannot grant access',()=>{
 for(const patch of [{transactionId:'bad'},{signedDate:NaN},{expiresDate:Infinity},{purchaseDate:now+1},{signedDate:now+60001},{expiresDate:tx.purchaseDate}])rejected(patch,{},'invalid_transaction');
});
test('invalid or stale reconciliation context cannot grant access',()=>{
 rejected({},{observedAtMs:now+1},'invalid_context');
 rejected({},{maximumSnapshotAgeMs:0},'invalid_context');
 rejected({},{observedAtMs:now-900001},'stale_snapshot');
 rejected({},{boundOriginalTransactionId:''},'invalid_context');
});
