// Exercise the actual customer service, Auth, gateway, release handler and
// database using the one-use local stack. StoreKit and device storage are fakes.
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';

export async function exerciseCheckout({sql,createAccount,signIn,ask,used,checkBalance,sharedBuyer}){
 assert.equal(process.env.API_URL,'http://127.0.0.1:54321');
 assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
 const buyer=sharedBuyer?.buyer??await createAccount(),other=sharedBuyer?null:await createAccount();
 const login=sharedBuyer?.login??await signIn(buyer),stranger=sharedBuyer?null:await signIn(other);
 assert.ok((await login.c.from('checkout_cases').select('sku')).error);
 const source=(await build({entryPoints:['src/lib/customerAppleSubscriptions.ts'],bundle:true,
  format:'iife',globalName:'checkoutApp',write:false,platform:'neutral',plugins:[{name:'fixtures',setup(b){
   const mocks={'@/lib/supabase':'export const supabase=currentClient',
    '@/lib/secureStorage':'export const checkoutStorage=storage',
    '@capacitor/core':"export const Capacitor={getPlatform:()=> 'ios'}, registerPlugin=()=>nativeBridge"};
   b.onResolve({filter:/^@/},a=>({path:a.path,namespace:'local'}));
   b.onLoad({filter:/.*/,namespace:'local'},a=>({contents:mocks[a.path]}));
  }}]})).outputFiles[0].text;
 const prefix='com.rfgforge.solapath.',caps={free:2,personal_plus:7,family:11};
 const reminders=new Map(),finished=[],presented=[];
 let pauseOnSave=false,afterReminder,onRestore,restoreCalls=0;
 const storage={read:async k=>reminders.get(k)??null,write:async(k,v)=>{reminders.set(k,v);if(pauseOnSave)paused=true;if(afterReminder)await afterReminder();},remove:async k=>reminders.delete(k)};
 const proof=tx=>({transactionId:tx,signedTransaction:'sample.'+tx+'.local'});
 let pending=[],restorable=[],offer,loseReply=false,paused=false;
 const ownerRows=()=>Number(sql(`select count(*) from billing_candidate.lineages where account_id='${buyer.id}'`));
 const nativeBridge={
  productionCheckoutStatus:async()=>({enabled:true}),
  productionUnfinished:async()=>({transactions:pending}),
  productionTransactions:async()=>({transactions:pending}),
  productionRestore:async()=>{
   restoreCalls++;
   if(onRestore)await onRestore();
   return {transactions:restorable};
  },
  productionPurchase:async({productId,accountToken})=>{
   assert.equal(accountToken,buyer.id);
   assert.equal(productId,prefix+offer.sku);
   presented.push(offer.status);
   if(offer.status==='purchased')pending=[proof(offer.tx)];
   return {status:offer.status,...pending[0]};
  },
  productionFinish:async({accountToken,transactionId})=>{
   assert.equal(accountToken,buyer.id);
   assert.match(transactionId,/^[0-9]+$/);
   // A separate connection must see a committed transaction before native finish.
   assert.equal(sql(`select exists(select from billing_candidate.observations
    where account_id='${buyer.id}' and transaction_id='${transactionId}' and eligible)`),'t');
   const found=pending.some(x=>x.transactionId===transactionId);
   pending=pending.filter(x=>x.transactionId!==transactionId);
   finished.push(transactionId);
   return {transactionId,status:found?'finished':'not_pending'};
  }
 };
 const open=device=>{
  const currentClient={auth:{getSession:()=>device.c.auth.getSession()},functions:{invoke:async(name,opts)=>{
   assert.equal(name,'apple-subscription-production');
   const route=paused&&opts.body.action==='status'?name:'checkout-local';
   const response=await device.c.functions.invoke(route,opts);
   if(loseReply&&opts.body.action==='claim'&&!response.error){
    loseReply=false;
    throw Error('simulated lost acknowledgement');
   }
   return response;
  }}};
  return runInNewContext(source+'\ncheckoutApp',{currentClient,nativeBridge,storage,crypto,TextEncoder,atob,setTimeout,clearTimeout});
 };
 let app=open(login);
 if(sharedBuyer){
  const initial=await app.loadCustomerBillingStatus();
  assert.equal(initial.checkoutEnabled,true);
  assert.equal(initial.plan,'free');
  const before=initial.askAllowance;
  assert.equal(before.viaFamily,true);
  assert.equal(before.remaining,5);
  const buyShared=()=>app.purchaseCustomerMembership(prefix+'plus.monthly',caps,buyer.id,()=>true,undefined,
   {plan:'free',shared:true,balanceDay:before.day,balanceLimit:before.limit});
  offer={sku:'plus.monthly',status:'cancelled'};
  for(const membership of sharedBuyer.memberships){
   assert.match(membership,/^[a-f0-9-]{36}$/);
   const times=sql(`select verified_at::text||'|'||expires_at::text from billing_candidate.family_adult_eligibility where membership_id='${membership}'`);
   assert.match(times,/^[0-9. :+-]+\|[0-9. :+-]+$/);
   const [start,end]=times.split('|');
   afterReminder=async()=>sql(`update billing_candidate.family_adult_eligibility set verified_at=now()-interval '2 days',expires_at=now()-interval '1 day' where membership_id='${membership}'`);
   await assert.rejects(buyShared(),/checkout_access_changed/);
   afterReminder=undefined;
   assert.equal(presented.length+finished.length+pending.length+reminders.size+ownerRows(),0);
   const stopped=await app.loadCustomerBillingStatus();
   assert.equal(stopped.askAllowance?.viaFamily,undefined);
   assert.equal(stopped.askAllowance?.remaining,0);
   assert.equal(stopped.review,undefined);
   sql(`update billing_candidate.family_adult_eligibility set verified_at='${start}',expires_at='${end}' where membership_id='${membership}'`);
   assert.deepEqual((await app.loadCustomerBillingStatus()).askAllowance,before);
  }
  assert.equal(await buyShared(),'cancelled');
  assert.deepEqual(presented,['cancelled']);
  assert.equal(used(buyer.id),2);
  assert.equal(reminders.size+finished.length+ownerRows(),0);
  console.log('PASS real Family eligibility loss after saving stopped both handoffs and fresh cancellation retained two uses');
  return;
 }
 let spent=0,displayed;
 const verify=async(plan,limit)=>{
  const status=await app.loadCustomerBillingStatus();
  assert.equal(status.plan,plan);
  assert.equal(status.checkoutEnabled,!paused);
  assert.equal(status.askAllowance?.remaining,Math.max(0,limit-spent));
  assert.equal(used(buyer.id),spent);
  assert.equal(used(other.id),0);
  assert.equal(status.review,undefined);
  displayed={plan:status.plan,shared:status.askAllowance?.viaFamily===true,
   balanceDay:status.askAllowance.day,balanceLimit:status.askAllowance.limit};
 };
 async function buy(sku,status,tx){
  offer={sku,status,tx};
  assert.ok(displayed);
  return app.purchaseCustomerMembership(prefix+sku,caps,buyer.id,()=>true,undefined,displayed);
 }
 // Each state change is made by this runner, independent of the signed-in caller.
 const seed=(id,sku,original='8100',state=1,environment='Production')=>{
  assert.match(id,/^[0-9]+$/);
  const issued=Date.now()-1000;
  sql(`begin;update public.checkout_cases set latest=false where original='${original}';
   insert into public.checkout_cases values('${id}','${original}','${buyer.id}','${sku}',${issued},
    ${state===2?issued-1:issued+3600000},'${environment}',${state},true);commit;`);
 };
 const restore=async(client,explicit,expected,unresolved=0)=>{
  const result=await client.restoreCustomerMembership(explicit);
  assert.equal(result.verified,expected);
  assert.equal(result.unresolved,unresolved);
 };
 // Both new requests must stop if another session confirms deletion
 // while this device is saving a purchase reminder. Keep the profile
 // present here to test the marker even against stale profile state.
 const closing=await createAccount();
 const first=await signIn(closing),alternate=await signIn(closing);
 const closingApp=open(first),alternateApp=open(alternate);
 const initial=await closingApp.loadCustomerBillingStatus();
 assert.equal(initial.checkoutEnabled,true);
 assert.equal(initial.askAllowance.remaining,2);
 const target=closing.id;
 assert.match(target,/^[a-f0-9-]{36}$/);
 afterReminder=async()=>sql(`insert into account_closure.pending_auth(account_id) values('${target}')`);
 offer={sku:'plus.monthly',status:'cancelled'};
 await assert.rejects(closingApp.purchaseCustomerMembership(prefix+offer.sku,caps,target,()=>true,undefined,
  {plan:'free',shared:false,balanceDay:initial.askAllowance.day,balanceLimit:initial.askAllowance.limit}),
  /plan_unavailable|billing_disabled/);
 afterReminder=undefined;
 assert.equal(sql(`select count(*) from account_closure.pending_auth where account_id='${target}'`),'1');
 assert.equal(presented.length+pending.length+finished.length+reminders.size,0);
 for(const client of [closingApp,alternateApp]){
  const status=await client.loadCustomerBillingStatus();
  assert.equal(status.enabled,false);
  assert.equal(status.askAllowance,undefined);
 }
 await ask(first,'closing');
 await ask(alternate,'closing','',false,'Spanish');
 assert.equal(used(target),0);
 assert.equal(sql(`select count(*) from billing_candidate.lineages where account_id='${target}'`),'0');
 console.log('PASS pending removal at checkout denied both sessions, EN and ES Ask, no handoff, reminder, charge record or usage');
 const plus='plus.monthly';
 await verify('free',2);
 // Change only the local status route after the client saves its reminder.
 // Both routes use the disposable Auth session. No StoreKit sheet should open.
 pauseOnSave=true;
 await assert.rejects(buy(plus,'cancelled'),/checkout_paused/);
 assert.equal(paused,true);
 assert.equal(reminders.size+presented.length+finished.length+pending.length+ownerRows(),0);
 await verify('free',2);
 pauseOnSave=paused=false;
 await verify('free',2);
 console.log('PASS checkout pause after local reminder write reached the real handler and stopped before native handoff');
 // Replace the active client with a separate real login to the same
 // account at the storage boundary, before the native purchase call.
 const holder={c:login.c};
 app=open(holder);
 afterReminder=async()=>{holder.c=(await signIn(buyer)).c};
 await assert.rejects(buy(plus,'cancelled'),/account_changed/);
 afterReminder=undefined;
 assert.notEqual(holder.c,login.c);
 await verify('free',2);
 assert.equal(reminders.size+presented.length+finished.length+pending.length+ownerRows(),0);
 assert.equal((await holder.c.auth.signOut({scope:'local'})).error,null);
 app=open(login);
 await verify('free',2);
 console.log('PASS replacement login with the same account blocked the saved checkout before native handoff');
 await ask(login,200,'',false,'Spanish');
 spent++;
 await verify('free',2);
 assert.equal(await buy(plus,'cancelled'),'cancelled');
 assert.equal(reminders.size,0);
 await assert.rejects(buy(plus,'interrupted'),/checkout_interrupted/);
 assert.equal(await buy(plus,'pending'),'pending');
 await assert.rejects(buy(plus,'purchased','8101'),/checkout_review/);
 assert.equal(presented.length,3);
 assert.equal(ownerRows(),0);
 const review=(await app.loadCustomerBillingStatus()).review;
 assert.equal(review.outcome,'pending');
 await app.dismissCheckoutReview(review.id);
 console.log('PASS signed-in cancellation, pre-sheet interruption and pending review with zero paid rows');
 seed('8101',plus);
 loseReply=true;
 await assert.rejects(buy(plus,'purchased','8101'),/simulated lost acknowledgement/);
 assert.equal(loseReply,false);
 assert.equal(ownerRows(),1);
 assert.equal(finished.length,0);
 assert.equal(pending.length,1);
 paused=true;
 const recovered=await signIn(buyer);
 app=open(recovered);
 await restore(app,false,1);
 await verify('personal_plus',7);
 assert.equal(reminders.size,0);
 await assert.rejects(buy(plus,'purchased','8101'),/checkout_paused/);
 assert.equal(presented.length,4);
 assert.deepEqual(finished,['8101']);
 console.log('PASS lost server reply, fresh login, queued receipt recovery through a checkout pause and finish after durable binding');
 paused=false;
 for(const [tx,sku,plan,limit] of [
  ['8102','plus.annual','personal_plus',7],['8103','family.monthly','family',11],
  ['8104','family.annual','family',11],['8105','plus.monthly','personal_plus',7]
 ]){
  seed(tx,sku);
  assert.equal(await buy(sku,'purchased',tx),'verified');
  await verify(plan,limit);
  // Spend across two actual logins. Continue across an interval change
  // and consume more than the lower tier allows before a downgrade.
  const spend=tx==='8102'?2:tx==='8103'?3:tx==='8104'?2:0;
  for(let i=0;i<spend;i++){
   await ask(i%2?login:recovered,200,'',true,i%2?'Spanish':'English');
   spent++;
  }
  await verify(plan,limit);
  await checkBalance(login,buyer,plan,limit,Math.max(0,limit-spent));
  if(tx==='8105'){
   assert.equal(spent,8);
   await ask(login,429,'daily limit',true);
   await ask(recovered,429,'límite diario',true,'Spanish');
   await verify(plan,limit);
   await checkBalance(stranger,other,'free',2,2);
   console.log('PASS checkout across four products retained eight Ask uses, clamped the downgrade to zero, preserved the peer and denied both logins');
  }
  assert.equal(finished.at(-1),tx);
  assert.equal(ownerRows(),1);
  assert.equal(sql("select product_id from billing_candidate.observations where original_transaction_id='8100' order by observed_at desc limit 1"),prefix+sku);
 }
 assert.equal(reminders.size,0);
 console.log('PASS four simulated products, interval changes, upgrade and effective downgrade on a single purchaser lineage');
 restorable=[proof('8105'),proof('8105')];
 const second=open(stranger);
 const count=finished.length;
 await restore(second,true,0,1);
 assert.equal(finished.length,count);
 assert.equal((await second.loadCustomerBillingStatus()).plan,'free');
 await restore(app,true,1);
 await verify('personal_plus',7);
 assert.equal(finished.length,count+1);
 assert.equal(ownerRows(),1);
 assert.equal(sql("select count(*) from billing_candidate.transaction_owners where original_transaction_id='8100'"),'5');
 assert.equal(sql(`select count(*) from billing_candidate.lineages where account_id='${other.id}'`),'0');
 console.log('PASS duplicate Restore collapsed, wrong-account Restore rejected and same-account Restore verified');
 seed('8201',plus,'8201',2);
 seed('8202',plus,'8202',5);
 seed('8203',plus,'8203',1,'Sandbox');
 restorable=['8201','8202','8203'].map(proof);
 await restore(app,true,0,3);
 assert.equal(finished.length,count+1);
 assert.equal(ownerRows(),1);
 await verify('personal_plus',7);
 console.log('PASS expired, revoked and Sandbox proofs left unresolved with the existing paid plan preserved');
 // A second device begins removal while the native Restore UI is open.
 // The returned proof is otherwise eligible, on a known paid account.
 seed('8106','family.annual');
 restorable=[proof('8106')];
 const restoresBefore=restoreCalls,finishesBefore=finished.length;
 const owned=()=>sql("select count(*) from billing_candidate.transaction_owners where original_transaction_id='8100'");
 assert.equal(owned(),'5');
 onRestore=async()=>sql(`insert into account_closure.pending_auth(account_id) values('${buyer.id}')`);
 await restore(app,true,0,1);
 onRestore=undefined;
 assert.equal(restoreCalls,restoresBefore+1);
 assert.equal(finished.length,finishesBefore);
 assert.equal(owned(),'5');
 assert.equal(sql("select count(*) from billing_candidate.observations where transaction_id='8106'"),'0');
 assert.equal(ownerRows(),1);
 assert.equal(used(buyer.id),8);
 for(const device of [login,recovered]){
  const stale=open(device);
  assert.equal((await stale.loadCustomerBillingStatus()).enabled,false);
  await assert.rejects(stale.restoreCustomerMembership(true),/plan_unavailable|billing_disabled/);
  await assert.rejects(stale.restoreCustomerMembership(false),/plan_unavailable|billing_disabled/);
 }
 assert.equal(restoreCalls,restoresBefore+1);
 assert.equal(finished.length,finishesBefore);
 assert.equal(used(buyer.id),8);
 await checkBalance(stranger,other,'free',2,2);
 console.log('PASS pending removal during Restore kept new Family receipt unfinished and unbound, preserved five prior bindings and eight uses, denied both logins on retry');
}
