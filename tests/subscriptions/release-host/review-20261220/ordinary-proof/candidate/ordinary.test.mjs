import test from 'node:test';
import assert from 'node:assert/strict';
import {recoveryReceiver} from './recovery.ts';
const bundle='com.rfgforge.solapath',product=bundle+'.family.monthly', now=Date.now(),
 account='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',notification='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
function fixture(){
 const tx={environment:'Sandbox',bundleId:bundle,productId:product,type:'Auto-Renewable Subscription',
 inAppOwnershipType:'PURCHASED',transactionReason:'RENEWAL',appAccountToken:account,transactionId:'123',
 originalTransactionId:'122',purchaseDate:now+40000,expiresDate:now+40000+1800000,signedDate:now,price:9990};
 const outer={version:'2.0',notificationUUID:notification,notificationType:'DID_RENEW',signedDate:now,
 data:{environment:'Sandbox',bundleId:bundle,appAppleId:6803636196,status:1,signedTransactionInfo:'private.inner.jws'}};
 return {tx,outer};
}
async function call(f, outcome='stored',error=false){
 const calls=[];
 const handler=recoveryReceiver({
  verifyAndDecodeNotification:async()=>f.outer,
  verifyAndDecodeTransaction:async()=>{if(error)throw Error('unverified');return f.tx;},
  verifyAndDecodeRenewalInfo:async()=>{throw Error('not ordinary');}
 },async(name,args)=>{calls.push({name,args});return outcome;});
 const res=await handler(new Request('https://local.invalid',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({signedPayload:'private.outer.jws'})}));
 return {code:res.status,calls};
}
test('verified paid ordinary renewal captures pre-boundary proof without exposing raw JWS',async()=>{
 const f=fixture(),r=await call(f);assert.equal(r.code,200);assert.equal(r.calls.length,1);
 const {name,args}=r.calls[0];assert.equal(name,'billing_record_sandbox_ordinary_proof');
 assert.equal(args.p_account,account);assert.equal(args.p_purchase,new Date(f.tx.purchaseDate).toISOString());
 assert.equal(args.p_expires,new Date(f.tx.expiresDate).toISOString());assert.match(args.p_tx_hash,/^[0-9a-f]{64}$/);
 assert(!JSON.stringify(args).includes('private.inner.jws'));assert(!JSON.stringify(args).includes('private.outer.jws'));
});
test('replayed identical verified event acknowledges already stored evidence',async()=>{
 const r=await call(fixture(),'already_stored');assert.equal(r.code,200);assert.equal(r.calls[0].name,'billing_record_sandbox_ordinary_proof');
});
test('conflicting or unconfirmed persistence stays retryable',async()=>{
 for(const outcome of ['conflict','unknown'])assert.equal((await call(fixture(),outcome)).code,503);
});
for(const [label,mutate] of Object.entries({
 'not ordinary subtype':f=>f.outer.subtype='BILLING_RECOVERY',
 'wrong status':f=>f.outer.data.status=4,
 'absent status':f=>delete f.outer.data.status,
 'wrong product':f=>f.tx.productId=bundle+'.plus.monthly',
 'wrong ownership':f=>f.tx.inAppOwnershipType='FAMILY_SHARED',
 'multiseat':f=>f.tx.multiSeatInfo={},
 'revoked':f=>f.tx.revocationDate=now,
 'revocation reason':f=>f.tx.revocationReason=0,
 'upgraded':f=>f.tx.isUpgraded=true,
 'trial':f=>f.tx.offerDiscountType='FREE_TRIAL',
 'no price':f=>delete f.tx.price,
 'zero price':f=>f.tx.price=0,
 'not renewal':f=>f.tx.transactionReason='PURCHASE',
 'missing account':f=>delete f.tx.appAccountToken,
 'invalid account':f=>f.tx.appAccountToken='not-an-account',
 'unexpected paid interval':f=>f.tx.expiresDate+=1,
 'future period':f=>{f.tx.purchaseDate=now+120000;f.tx.expiresDate=f.tx.purchaseDate+1800000;},
 'expired period':f=>{f.tx.purchaseDate=now-1800001;f.tx.expiresDate=now-1;},
 'old signature':f=>f.tx.signedDate=now-120000,
 'future signature':f=>f.tx.signedDate=now+120000,
 'wrong environment':f=>f.tx.environment='Production',
 'wrong bundle':f=>f.tx.bundleId='other',
 'invalid notification ID':f=>f.outer.notificationUUID='bad',
 'unverified format':f=>f.outer.data.signedTransactionInfo='bad',
})){
 test('no ordinary proof for '+label,async()=>{
  const f=fixture();mutate(f);const r=await call(f);assert(!r.calls.some(c=>c.name==='billing_record_sandbox_ordinary_proof'));
 });
}
test('unverified inner signature makes no write',async()=>{const r=await call(fixture(),'stored',true);assert.equal(r.code,503);assert.equal(r.calls.length,0);});
test('concurrent requests retain independent proof and account',async()=>{
 const f=fixture(),g=fixture();g.tx.transactionId='124';g.tx.appAccountToken='cccccccc-cccc-cccc-cccc-cccccccccccc';g.outer.notificationUUID='dddddddd-dddd-dddd-dddd-dddddddddddd';
 const writes=[];
 const handler=recoveryReceiver({verifyAndDecodeNotification:async j=>{await Promise.resolve();return j.endsWith('one')?f.outer:g.outer;},
 verifyAndDecodeTransaction:async j=>{await Promise.resolve();return j.endsWith('one')?f.tx:g.tx;},verifyAndDecodeRenewalInfo:async()=>{throw Error('unexpected');}},
 async(name,args)=>{writes.push({name,args});return 'stored';});
 f.outer.data.signedTransactionInfo='signed.inner.one';g.outer.data.signedTransactionInfo='signed.inner.two';
 const requests=['one','two'].map(x=>new Request('https://local.invalid',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({signedPayload:'signed.outer.'+x})}));
 assert.deepEqual((await Promise.all(requests.map(handler))).map(r=>r.status),[200,200]);
 assert.equal(writes.length,2);assert(writes.every(w=>w.name==='billing_record_sandbox_ordinary_proof'));
 assert.equal(writes.find(w=>w.args.p_transaction==='123').args.p_account,account);
 assert.equal(writes.find(w=>w.args.p_transaction==='124').args.p_account,g.tx.appAccountToken);
});
