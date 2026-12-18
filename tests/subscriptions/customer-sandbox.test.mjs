import {test,before,after,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {build} from 'esbuild';

const db=new PGlite();
const owner='38bd8279-0a13-462b-9563-45d5c830ea5d',sid='71000000-0000-4000-8000-000000000001',other='71000000-0000-4000-8000-000000000002';
const url='https://axlfbhiedcrefyffmfvs.supabase.co',bundle='com.rfgforge.solapath';
const product=bundle+'.family.monthly';
const script=readFileSync(new URL('./customer-sandbox/install.sql',import.meta.url),'utf8');
const run=async sql=>db.exec(sql);
const rows=async (sql,values=[])=>(await db.query(sql,values)).rows;
async function compile(path,mode='customer-sandbox',host=url,familyTest=false){
  const built=await build({entryPoints:[path],bundle:true,platform:'node',target:'es2022',format:'esm',write:false,
    define:{'import.meta.env.VITE_CUSTOMER_FAMILY_TEST':JSON.stringify(familyTest?'362':''),
      'import.meta.env.MODE':JSON.stringify(mode),'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(host),
      'import.meta.env.VITE_SUPABASE_ANON_KEY':'"fixture"','fetch':'globalThis.mockTransport'},
    plugins:[{name:'local',setup(b){
      b.onResolve({filter:/^(@capacitor\/core|\.\/customerSandboxSession)$/},a=>({path:a.path,namespace:'local'}));
      b.onLoad({filter:/.*/,namespace:'local'},a=>({contents:a.path.startsWith('@capacitor')?
        "export const Capacitor={getPlatform:()=>'ios'},registerPlugin=()=>globalThis.fakeNative;":
        "export const publicKey='fixture',supabase={auth:{getSession:async()=>({data:{session:{user:{id:globalThis.activeOwner},access_token:'test'}}})}};"}));
    }}]});
  return import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
}
const clientFile='src/lib/customerSandbox.ts';
let client,familyClient,handler,tx,flow,proof,fx;
const pause=()=>run('delete from billing_candidate.customer_sandbox_window');
const resume=()=>run("insert into billing_candidate.customer_sandbox_window(opens_at,closes_at) values(now()-interval '1 minute', now()+interval '15 minutes')");
const http=(body,token='test')=>handler(new Request(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)}));
const claim=()=>http({action:'claim',signedTransaction:proof.signedTransaction});
const count=async()=>Number((await rows('select count(*) n from billing_candidate.customer_sandbox_receipts'))[0].n);
async function asRole(role,action){
  await run('set role '+role);
  try{return await action()}finally{await run('reset role')}
}
before(async()=>{
  await run(`
    create role anon;create role authenticated;create role service_role;
    create schema auth; create schema billing_candidate;
    grant usage on schema billing_candidate to service_role;
    create table auth.users(id uuid primary key,raw_app_meta_data jsonb);
    insert into auth.users values ('${owner}','{"solapath_fixture":"staging-family-expiry-v1"}');
    create table billing_candidate.staging_sandbox_membership_fixture(account_id uuid,singleton boolean);
    insert into billing_candidate.staging_sandbox_membership_fixture values ('${owner}',true);
    create table billing_candidate.purchase_binding_config as select true as singleton,false as enabled;
    create table billing_candidate.feature_enforcement_config as table billing_candidate.purchase_binding_config;
    create table billing_candidate.grace_config as table billing_candidate.purchase_binding_config;
    create table billing_candidate.notification_inbox(environment text,original_transaction_id text,transaction_id text,
      notification_type text,signed_at timestamptz default now());
    create function billing_candidate.release_enabled() returns boolean language sql as 'select false';
    create function billing_candidate.check_active_session(uuid,uuid) returns boolean language sql as $$
      select $1='${owner}' and $2='${sid}' $$;
  `);
  await run(script);
  const {customerSandbox}=await compile('tests/subscriptions/customer-sandbox/handler.ts');
  handler=customerSandbox({
    authenticate:async token=>token==='test'?{account:owner,session:sid}:token==='other'?{account:other,session:sid}:null,
    verify:async value=>{
      flow.push('verify');
      if(fx.expiredProof && value===fx.expiredProof.signedTransaction && !fx.badSignature){
        return {...tx,transactionId:fx.expiredProof.transactionId,purchaseDate:tx.purchaseDate-1800000,
          signedDate:tx.purchaseDate-1799000,expiresDate:tx.purchaseDate};
      }
      if(value!==proof.signedTransaction||fx.badSignature)throw Error('private verifier detail');
      if(fx.revoke)await run('update billing_candidate.purchase_binding_config set enabled=true');
      return tx;
    },
    ledger:async(actor,payload)=>asRole('service_role',async()=>{
      flow.push(payload?'write':'status');
      const result=(await rows('select public.billing_customer_sandbox($1,$2,$3) as result',
        [actor.account,actor.session,payload===null?null:JSON.stringify(payload)]))[0].result;
      if(payload&&fx.interrupt)throw Error('lost response');
      return result;
    }),
  });
  globalThis.fakeNative={
    customerFamilyStatus:async()=>{
      flow.push('family-gate');
      if(fx.pause)await pause();
      if(fx.switchAtGate)globalThis.activeOwner=other;
      return {enabled:fx.familyGate};
    },
    checkSandbox:async()=>{flow.push('sandbox');if(fx.checkError)throw fx.checkError;if(fx.pause)await pause();return {environment:fx.env??'Sandbox'}},
    products:async()=>({products:fx.catalog??[{id:product,price:'test'},{id:bundle+'.staging.family.monthly',price:'test'}]}),
    purchase:async input=>{
      assert.deepEqual(input,{accountToken:owner,productId:tx.productId,mode:'standard',
        ...(fx.familyGate===true?{customerFamilyTest:true}:{})});
      flow.push('buy');return {...proof,status:fx.purchase??'purchased'};
    },
    restore:async input=>{
      assert.deepEqual(input,{accountToken:owner});
      flow.push('restore');
      if(fx.switchAtRead)globalThis.activeOwner=other;
      if(fx.readError)throw fx.readError;
      return {proofs:fx.proofs??[proof]};
    },
    transactions:async input=>{
      assert.deepEqual(input,fx.refund?{accountToken:owner,refundOnly:true}:{accountToken:owner});
      flow.push('refresh');
      if(fx.readError)throw fx.readError;
      if(fx.switchAtRead)globalThis.activeOwner=other;
      return {proofs:fx.proofs??[proof]};
    },
    finish:async input=>{
      assert.deepEqual(input,{transactionId:proof.transactionId,accountToken:owner,productId:proof.productId});
      assert.equal(await count(),fx.expectedCount??1);flow.push('finish');
    }
  };
  globalThis.mockTransport=async (address,init)=>{
    assert.equal(address,url+'/functions/v1/apple-customer-sandbox');
    assert.equal(init.headers.Authorization,'Bearer test');
    const body=JSON.parse(init.body);
    const response=await http(body);
    if(body.action==='claim')fx.claimCodes?.push(response.status);
    if(body.action==='claim'&&fx.accountSwitch)globalThis.activeOwner=other;
    if(body.action==='claim'&&fx.alter)return Response.json({...await response.json(),...fx.alter});
    return response;
  };
  client=await compile(clientFile);
  familyClient=await compile(clientFile,'customer-sandbox',url,true);
});
after(async()=>{await db.close();delete globalThis.mockTransport;delete globalThis.fakeNative;delete globalThis.activeOwner});
beforeEach(async()=>{
  await run('truncate billing_candidate.customer_sandbox_receipts,billing_candidate.customer_sandbox_window,billing_candidate.notification_inbox;update billing_candidate.purchase_binding_config set enabled=false');
  const now=Date.now();
  tx={environment:'Sandbox',bundleId:bundle,productId:product,type:'Auto-Renewable Subscription',
    appAccountToken:owner,inAppOwnershipType:'PURCHASED',transactionId:'123',originalTransactionId:'100',
    purchaseDate:now-120000,expiresDate:now+1800000,signedDate:now-1000};
  proof={productId:product,transactionId:'123',signedTransaction:'fixture.tx.signature'};
  flow=[];fx={};globalThis.activeOwner=owner;
});
test('only service RPCs can touch receipts, and even service has no direct table rights',async()=>{
  for(const role of ['anon','authenticated','service_role'])await asRole(role,async()=>{
    await assert.rejects(rows('select * from billing_candidate.customer_sandbox_receipts'),/permission denied/);
    await assert.rejects(rows('select * from billing_candidate.customer_sandbox_window'),/permission denied/);
    if(role!=='service_role')await assert.rejects(rows('select public.billing_customer_sandbox(null,null,null)'),/permission denied/);
  });
  const denied=await rows("select public.billing_customer_sandbox($1,$2,null)->>'status' as state",[owner,other]);
  assert.equal(denied[0].state,'denied');
});
test('account, request shape, environment and verified fields are required before storage',async()=>{
  for(const token of ['other','invalid'])assert.ok([401,403].includes((await http({action:'status'},token)).status));
  assert.equal((await http({action:'status',account:owner})).status,400);
  assert.equal((await http({action:'claim',signedTransaction:'a.b.c',plan:'family'})).status,400);
  assert.equal((await http({action:'claim',signedTransaction:'a'.repeat(70000)})).status,400);
  const clean=tx;
  for(const patch of [{appAccountToken:other},{environment:'Production'},{bundleId:bundle+'.staging'},
    {productId:bundle+'.staging.family.monthly'},{inAppOwnershipType:'FAMILY_SHARED'},{multiSeatInfo:{}},
    {purchaseDate:Date.now()+30000},{signedDate:Date.now()+90000},{expiresDate:Date.now()-1000},{transactionId:'oops'}]){
    tx={...clean,...patch};assert.equal((await claim()).status,409);
  }
  tx=clean;fx.badSignature=true;
  assert.equal((await claim()).status,503);assert.equal(await count(),0);
});
test('all four catalog items record the matching plan before native finish',async()=>{
  assert.equal((await client.sandboxProducts()).length,1);
  await resume();
  for(const tier of ['family','plus'])for(const period of ['monthly','annual']){
    await run('truncate billing_candidate.customer_sandbox_receipts');flow=[];
    tx.productId=proof.productId=bundle+'.'+tier+'.'+period;
    assert.equal(await client.sandboxAction('buy',tx.productId),'recorded');
    assert.deepEqual(flow,['status','sandbox','status','buy','status','verify','write','finish']);
    assert.equal((await client.sandboxStatus()).sandboxPlan,tier==='family'?'family':'personal_plus');
  }
});
test('pause defaults closed, rechecks after Sandbox confirmation, preserves Restore and refresh',async()=>{
  await assert.rejects(client.sandboxAction('buy',product),/paused/);
  await resume();fx.pause=true;
  await assert.rejects(client.sandboxAction('buy',product),/paused/);
  assert.ok(!flow.includes('buy'));
  assert.equal(await client.sandboxAction('restore'),'recorded');
  assert.equal(await client.sandboxAction('refresh'),'recorded');
  assert.equal(await count(),1);assert.equal((await client.sandboxStatus()).checkoutEnabled,false);
  await resume();assert.equal((await client.sandboxStatus()).checkoutEnabled,true);
  await run("update billing_candidate.customer_sandbox_window set opens_at=now()-interval '2 minutes',closes_at=now()-interval '1 minute'");
  assert.equal((await client.sandboxStatus()).checkoutEnabled,false);
});
test('app receipt refresh failure and non-Sandbox environments still stop checkout',async()=>{
  await resume();
  fx={checkError:{code:'apple_sandbox_refresh_system:StoreKit.StoreKitError:0:SKInternalErrorDomain:14',message:proof.signedTransaction}};
  await assert.rejects(client.sandboxAction('buy',product),e=>{
    assert.equal(client.sandboxStepNotice(e,false),'Apple app receipt refresh failed. (SKInternalErrorDomain:14)');
    assert.match(client.sandboxStepNotice(e,true),/^No se pudo actualizar .*SKInternalErrorDomain:14\)$/);
    return true;
  });
  assert.deepEqual(flow,['status','sandbox']);
  flow=[];fx={env:'Production'};
  await assert.rejects(client.sandboxAction('buy',product),e=>client.sandboxStepNotice(e,false)==='Could not confirm Apple Sandbox.');
  assert.deepEqual(flow,['status','sandbox']);
  assert.equal(await count(),0);
});
test('native lookups return only verified Sandbox proofs matching the product and account',()=>{
  const swift=readFileSync('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift','utf8');
  const reader=swift.slice(swift.indexOf('private func transactionSamples('),swift.indexOf('@objc func restore('));
  assert.match(reader,/Transaction\.currentEntitlements/);
  assert.match(reader,/Transaction\.unfinished/);
  assert.equal(reader.match(/if case \.verified\(let tx\) = result, productIDs\.contains\(tx\.productID\), tx\.environment == \.sandbox,\s+tx\.appAccountToken == owner/g)?.length,2);
  assert.doesNotMatch(reader,/AppTransaction\.|AppStore\.sync|\.finish\(|\.purchase\(/);
});
test('Build 357 regression: Verify can read without refreshing AppTransaction or syncing',async()=>{
  fx={checkError:{code:'apple_sandbox_refresh_system:StoreKit.StoreKitError:0:SKInternalErrorDomain:14'},proofs:[]};
  assert.equal(await client.sandboxAction('refresh'),'empty');
  assert.deepEqual(flow,['status','refresh']);
  assert.equal(await count(),0);
  flow=[];fx.proofs=[proof];
  assert.equal(await client.sandboxAction('refresh'),'recorded');
  assert.deepEqual(flow,['status','refresh','status','verify','write','finish']);
  assert.equal(await count(),1);
  assert.equal((await client.sandboxStatus()).checkoutEnabled,false);
});
test('Build 358 regression: only explicit Restore syncs and it does not refresh the app receipt',async()=>{
  fx={checkError:{code:'apple_sandbox_refresh_system:SKInternalErrorDomain:14'},proofs:[]};
  assert.equal(await client.sandboxAction('refresh'),'empty');
  assert.deepEqual(flow,['status','refresh']);
  flow=[];
  assert.equal(await client.sandboxAction('restore'),'empty');
  assert.deepEqual(flow,['status','restore']);
  const status=await client.sandboxStatus();
  assert.equal(status.sandboxPlan,'free');
  assert.equal(status.checkoutEnabled,false);
  assert.equal(await count(),0);
  flow=[];fx.proofs=[proof];
  assert.equal(await client.sandboxAction('restore'),'recorded');
  assert.deepEqual(flow,['status','restore','status','verify','write','finish']);
  assert.equal(await count(),1);
});
test('Restore is single-flight and rejects a changed account before claims',async()=>{
  fx={switchAtRead:true};
  const pending=client.sandboxAction('restore');
  await assert.rejects(client.sandboxAction('restore'),/busy/);
  await assert.rejects(pending,/sandbox_account_required/);
  assert.deepEqual(flow,['status','restore']);
  assert.equal(await count(),0);
});
test('Restore rejects foreign or invalid proofs while checkout is paused',async()=>{
  const good=tx;
  for(const patch of [{environment:'Production'},{environment:'Xcode'},{bundleId:bundle+'.staging'},
    {appAccountToken:other},{appAccountToken:null},{productId:bundle+'.foreign.monthly'},{}]){
    flow=[];tx={...good,...patch};fx={badSignature:!Object.keys(patch).length};
    await assert.rejects(client.sandboxAction('restore'),/unconfirmed/);
    assert.deepEqual(flow,['status','restore','status','verify']);
    assert.equal(await count(),0);
  }
});
test('native Restore calls Apple sync once before reading the filtered transaction list',()=>{
  const swift=readFileSync('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift','utf8');
  const restore=swift.slice(swift.indexOf('@objc func restore('),swift.indexOf('@objc func finish('));
  assert.equal(restore.split('try await AppStore.sync()').length,2);
  assert.ok(restore.indexOf('transactionSamples(token)')>restore.indexOf('AppStore.sync()'));
  assert.doesNotMatch(restore,/AppTransaction|requireSandbox|\.purchase\(|\.finish\(/);
});
test('Verify rejects wrong environment, bundle, account, product or signature before finish',async()=>{
  const good=tx;
  for(const patch of [{environment:'Production'},{environment:'Xcode'},{bundleId:bundle+'.staging'},
    {appAccountToken:other},{appAccountToken:null},{productId:bundle+'.foreign.monthly'},{}]){
    flow=[];tx={...good,...patch};fx={badSignature:!Object.keys(patch).length};
    await assert.rejects(client.sandboxAction('refresh'),/unconfirmed/);
    assert.deepEqual(flow,['status','refresh','status','verify']);
    assert.equal(await count(),0);
  }
});
test('Verify stops on an account change during collection or a malformed proof',async()=>{
  fx={switchAtRead:true};
  await assert.rejects(client.sandboxAction('refresh'),/sandbox_account_required/);
  assert.deepEqual(flow,['status','refresh']);
  globalThis.activeOwner=owner;
  for(const proofs of [[null],[{...proof,signedTransaction:'malformed'}],Array(101).fill(proof)]){
    flow=[];fx={proofs};
    await assert.rejects(client.sandboxAction('refresh'));
    assert.deepEqual(flow,['status','refresh']);
  }
  assert.equal(await count(),0);
});
for(const initialPlan of ['free','family']){
  test('Build 359: sync error 21 preserves '+initialPlan+' and allows a separate lookup without another sync',async()=>{
    if(initialPlan==='family')assert.equal((await claim()).status,200);
    const before=await client.sandboxStatus();
    assert.equal(before.sandboxPlan,initialPlan);
    assert.equal(before.checkoutEnabled,false);
    const snapshot=()=>rows('select * from billing_candidate.customer_sandbox_receipts');
    const ledger=await snapshot();
    flow=[];
    fx={readError:{code:'apple_restore_system:StoreKit.StoreKitError:1:SKInternalErrorDomain:21',message:proof.signedTransaction}};
    await assert.rejects(client.sandboxAction('restore'),e=>{
      assert.equal(client.sandboxStepNotice(e,false),'Apple restore failed. (SKInternalErrorDomain:21)');
      assert.equal(client.sandboxStepNotice(e,true),'No se pudieron restaurar las compras de Apple. (SKInternalErrorDomain:21)');
      return true;
    });
    assert.deepEqual(flow,['status','restore']);
    fx={proofs:[]};
    assert.equal(await client.sandboxAction('refresh'),'empty');
    const after=await client.sandboxStatus();
    assert.deepEqual(flow,['status','restore','status','refresh','status']);
    assert.equal(after.sandboxPlan,initialPlan);
    assert.equal(after.expiresAt,before.expiresAt);
    assert.equal(after.checkoutEnabled,false);
    assert.deepEqual(await snapshot(),ledger);
  });
}
test('Restore cancellation requires an explicit StoreKit cancellation from the Restore bridge',async()=>{
  const swift=readFileSync('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift','utf8');
  assert.match(swift,/case \.userCancelled: reason = "cancelled"/);
  for(const [code,en,es] of [
    ['apple_restore_cancelled:StoreKit.StoreKitError:2','Apple restore canceled.','Se canceló la restauración de Apple.'],
    ['apple_restore_cancelled:StoreKit.StoreKitError:2:SKInternalErrorDomain:21','Apple restore canceled. (SKInternalErrorDomain:21)','Se canceló la restauración de Apple. (SKInternalErrorDomain:21)'],
    ['apple_restore_system:StoreKit.StoreKitError:1:SKInternalErrorDomain:21','Apple restore failed. (SKInternalErrorDomain:21)','No se pudieron restaurar las compras de Apple. (SKInternalErrorDomain:21)'],
    ['apple_transactions_cancelled:StoreKit.StoreKitError:2','Apple restore failed.','No se pudieron restaurar las compras de Apple.'],
    ['apple_restore_cancelled:private text','Apple restore failed.','No se pudieron restaurar las compras de Apple.'],
    ['apple_restore_cancelled:StoreKit.StoreKitError:2\nprivate','Apple restore failed.','No se pudieron restaurar las compras de Apple.'],
  ]){
    flow=[];
    fx={readError:{code,message:proof.signedTransaction}};
    await assert.rejects(client.sandboxAction('restore'),e=>{
      assert.equal(client.sandboxStepNotice(e,false),en);
      assert.equal(client.sandboxStepNotice(e,true),es);
      return true;
    });
    assert.deepEqual(flow,['status','restore']);
  }
  assert.equal(await count(),0);
  assert.equal((await client.sandboxStatus()).checkoutEnabled,false);
});
test('Restore and receipt reading have distinct diagnostics and never print arbitrary bridge data',async()=>{
  fx={readError:{code:'apple_restore_system:StoreKit.StoreKitError:0:SKInternalErrorDomain:21'}};
  await assert.rejects(client.sandboxAction('restore'),e=>client.sandboxStepNotice(e,false)==='Apple restore failed. (SKInternalErrorDomain:21)');
  assert.deepEqual(flow,['status','restore']);
  for(const code of [undefined,'apple_transactions_native:private:1234','apple_transactions_native:SKErrorDomain:12345678',
    'apple_restore_system:SKErrorDomain:1','apple_transactions_system:SKErrorDomain:1'+owner.repeat(10)]){
    fx={readError:{code,message:proof.signedTransaction}};
    await assert.rejects(client.sandboxAction('refresh'),e=>client.sandboxStepNotice(e,false)==='Could not read Apple receipts.');
  }
  fx={proofs:[]};
  assert.equal(await client.sandboxAction('refresh'),'empty');
  assert.equal(client.sandboxStepNotice(new Error(proof.signedTransaction),false),null);
  assert.equal(await count(),0);
  assert.ok(!flow.includes('finish')&&!flow.includes('verify'));
});
test('unconfirmed or changed account stays unfinished and retry is idempotent',async()=>{
  fx.interrupt=true;
  await assert.rejects(client.sandboxAction('restore'),/unconfirmed/);
  assert.equal(await count(),1);
  fx={accountSwitch:true};
  await assert.rejects(client.sandboxAction('restore'),/unconfirmed/);
  globalThis.activeOwner=owner;
  for(const alter of [{transactionId:'999'},{productId:bundle+'.plus.annual'},{environment:'Production'},{grantsAccess:true}]){
    fx={alter};await assert.rejects(client.sandboxAction('refresh'),/unconfirmed/);
  }
  assert.ok(!flow.includes('finish'));fx={};
  assert.equal(await client.sandboxAction('refresh'),'recorded');
  assert.equal(await count(),1);
});
test('revocation mid-request, cancelled and pending purchases cannot grant access',async()=>{
  await resume();
  for(const purchase of ['pending','cancelled']){
    fx={purchase};assert.equal(await client.sandboxAction('buy',product),purchase);
  }
  fx={revoke:true};await assert.rejects(client.sandboxAction('restore'));
  assert.equal(await count(),0);assert.ok(!flow.includes('finish'));
});
test('same-ID conflicts, signed invalidation and delayed replays fail closed',async()=>{
  assert.equal((await claim()).status,200);
  const clean={...tx};tx.productId=bundle+'.plus.annual';
  assert.equal((await claim()).status,409);
  tx={...clean,revocationDate:Date.now()};
  assert.equal((await (await claim()).json()).sandboxPlan,'free');
  tx=clean;assert.equal((await (await claim()).json()).sandboxPlan,'free');
});
test('renewal requires proof and refund or expiry never restores the earlier term',async()=>{
  await claim();
  await run("update billing_candidate.customer_sandbox_receipts set expires_at=now()-interval '1 second' where transaction_id='123'");
  await run("insert into billing_candidate.notification_inbox values('Sandbox','100','124','DID_RENEW',now()-interval '2 seconds')");
  assert.equal((await client.sandboxStatus()).sandboxPlan,'free');
  tx.transactionId='124';tx.purchaseDate=Date.now()-3000;tx.signedDate=Date.now()-1000;
  assert.equal((await (await claim()).json()).sandboxPlan,'family');
  await run("update billing_candidate.customer_sandbox_receipts set expires_at=now()-interval '1 second' where transaction_id='124'");
  assert.equal((await client.sandboxStatus()).sandboxPlan,'free');
  await run("update billing_candidate.customer_sandbox_receipts set expires_at=now()+interval '15 minutes' where transaction_id='124';insert into billing_candidate.notification_inbox values('Sandbox','100','124','REFUND',now())");
  assert.equal((await client.sandboxStatus()).sandboxPlan,'free');
});
test('production and wrong-project builds cannot send a request or start checkout',async()=>{
  for(const args of [['production',url],['customer-sandbox','https://example.invalid']]){
    const app=await compile(clientFile,...args);
    await assert.rejects(app.sandboxAction('buy',product),/sandbox_build_required/);
    await assert.rejects(app.sandboxAction('restore'),/sandbox_build_required/);
  }
  assert.deepEqual(flow,[]);
});

test('after failed sync a separate Verify can record active Family, without reviving a refund',async()=>{
  fx={readError:{code:'apple_restore_system:StoreKit.StoreKitError:1:SKInternalErrorDomain:21'}};
  await assert.rejects(client.sandboxAction('restore'),e=>client.sandboxStepNotice(e,false)==='Apple restore failed. (SKInternalErrorDomain:21)');
  assert.deepEqual(flow,['status','restore']);
  assert.equal(await count(),0);
  fx={proofs:[proof]};
  assert.equal(await client.sandboxAction('refresh'),'recorded');
  assert.deepEqual(flow,['status','restore','status','refresh','status','verify','write','finish']);
  assert.equal((await client.sandboxStatus()).sandboxPlan,'family');
  assert.equal(await count(),1);
  await run("insert into billing_candidate.notification_inbox values('Sandbox','100','123','REFUND',now())");
  assert.equal(await client.sandboxAction('refresh'),'recorded');
  const state=await client.sandboxStatus();
  assert.equal(state.sandboxPlan,'free');
  assert.equal(state.checkoutEnabled,false);
  assert.equal(await count(),1);
  assert.equal(flow.filter(x=>x==='restore').length,1);
  assert.ok(!flow.includes('buy')&&!flow.includes('sandbox'));
});

test('Sandbox catalog keeps the same price and product order across all 24 StoreKit permutations',async()=>{
  const rows=[
    {id:bundle+'.family.monthly',price:'$9.99'},
    {id:bundle+'.family.annual',price:'$89.99'},
    {id:bundle+'.plus.monthly',price:'5,99 €'},
    {id:bundle+'.plus.annual',price:'49,99 €'},
  ];
  const permutations=items=>items.length===0?[[]]:items.flatMap((row,i)=>
    permutations(items.filter((_,j)=>j!==i)).map(rest=>[row,...rest]));
  const all=permutations(rows);
  assert.equal(all.length,24);
  for(const catalog of all){
    fx.catalog=Object.freeze(catalog);
    assert.deepEqual(await client.sandboxProducts(),rows);
  }
  assert.deepEqual(flow,[]);
});
test('Sandbox catalog suppresses conflicting prices, wrong bundles and blank prices',async()=>{
  const annual={id:bundle+'.plus.annual',price:'$49.99'};
  fx.catalog=[annual,{id:product,price:'$9.99'},{id:product,price:'$89.99'},
    {id:bundle+'.family.annual',price:'  '},{id:bundle+'.staging.family.monthly',price:'$9.99'},null];
  assert.deepEqual(await client.sandboxProducts(),[annual]);
  assert.deepEqual(flow,[]);
});

test('362 Family Monthly requires an explicit native gate and never retries app refresh',async()=>{
  fx={familyGate:true,checkError:{code:'apple_sandbox_refresh_system:SKInternalErrorDomain:14'},
    catalog:[{id:product,price:'$9.99'},{id:bundle+'.family.annual',price:'$89.99'}]};
  assert.deepEqual(await familyClient.sandboxProducts(),[fx.catalog[0]]);
  for(const id of ['family.annual','plus.monthly','plus.annual','staging.family.monthly']){
    await assert.rejects(familyClient.sandboxAction('buy',bundle+'.'+id),/invalid_product/);
  }
  assert.deepEqual(flow,[]);
  await assert.rejects(familyClient.sandboxAction('buy',product),/paused/);
  assert.deepEqual(flow,['status']);
  await resume();
  for(const gate of [undefined,false,'true',1]){
    flow=[];fx.familyGate=gate;
    await assert.rejects(familyClient.sandboxAction('buy',product),/sandbox_step_failed/);
    assert.deepEqual(flow,['status','family-gate']);
  }
  flow=[];fx.familyGate=true;
  assert.equal(await familyClient.sandboxAction('buy',product),'recorded');
  assert.deepEqual(flow,['status','family-gate','status','buy','status','verify','write','finish']);
  assert.equal(await count(),1);
  assert.equal((await familyClient.sandboxStatus()).sandboxPlan,'family');
});
test('362 fails closed on a pause or account change between the gate and the sheet',async()=>{
  await resume();fx={familyGate:true,switchAtGate:true};
  await assert.rejects(familyClient.sandboxAction('buy',product),/sandbox_account_required/);
  assert.deepEqual(flow,['status','family-gate']);
  globalThis.activeOwner=owner;flow=[];fx={familyGate:true,pause:true};
  await assert.rejects(familyClient.sandboxAction('buy',product),/paused/);
  assert.deepEqual(flow,['status','family-gate','status']);
  assert.equal(await count(),0);
});
test('362 never finishes cancellation, pending, an invalid proof or a mismatched acknowledgement',async()=>{
  await resume();
  for(const purchase of ['pending','cancelled']){
    fx={familyGate:true,purchase};
    assert.equal(await familyClient.sandboxAction('buy',product),purchase);
  }
  const valid=tx;
  for(const patch of [{appAccountToken:other},{environment:'Production'},{bundleId:bundle+'.staging'},{}]){
    tx={...valid,...patch};fx={familyGate:true,badSignature:!Object.keys(patch).length};
    await assert.rejects(familyClient.sandboxAction('buy',product));
    assert.equal(await count(),0);
  }
  tx=valid;fx={familyGate:true,alter:{transactionId:'666'}};
  await assert.rejects(familyClient.sandboxAction('buy',product),/unconfirmed/);
  assert.ok(!flow.includes('finish'));
  await pause();fx={};
  assert.equal(await familyClient.sandboxAction('refresh'),'recorded');
  assert.equal(await count(),1);
  assert.equal(flow.filter(x=>x==='finish').length,1);
});
test('362 native purchase is isolated, restricted to one SKU and retains signed transaction checks',()=>{
  const src=readFileSync('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift','utf8');
  for(const fragment of ['self.notifyListeners("transactionsChanged", data: [:])','as? String) == "362"','customerFamilyCompiled = false // CUSTOMER_FAMILY_BUILD_MARKER',
    'customerFamilyCompiled && !productionCheckoutCompiled && !internalCheckoutCompiled',
    'Bundle.main.bundleIdentifier == "com.rfgforge.solapath"','SolapathCustomerSandboxOnly',
    'guard familyTest == customerFamilyCompiled','customerFamilyEnabled && mode == "standard"',
    'id == "com.rfgforge.solapath.family.monthly" && token == stagingAccountToken',
    'else if !stagingCheckout && !familyTest','guard case .verified(let transaction) = result',
    'transaction.environment == .sandbox','transaction.appAccountToken == token, transaction.productID == id',
    'transaction.revocationDate == nil, !transaction.isUpgraded','transaction.ownershipType == .purchased',
    'let expiry = transaction.expirationDate, expiry > Date()'])assert.ok(src.includes(fragment),fragment);
});

test('paused Family renewal is verified against a new period before native finish, once per transaction',async()=>{
  await run(`insert into billing_candidate.customer_sandbox_receipts
      (transaction_id,original_id,account_id,product_id,purchased_at,expires_at,signed_at,invalidated)
      values('100','100','${owner}','${product}',now()-interval '40 minutes',now()-interval '2 minutes',now()-interval '39 minutes',false);
    insert into billing_candidate.notification_inbox values('Sandbox','100','123','DID_RENEW',now())`);
  fx={familyGate:true,proofs:[]};
  assert.equal((await familyClient.sandboxRenewalStatus(()=>true)).sandboxPlan,'free');
  assert.equal(await count(),1);
  fx={familyGate:true,proofs:[proof,proof],expectedCount:2};
  for(let round=0;round<2;round++){
    flow=[];
    const status=await familyClient.sandboxRenewalStatus(()=>true);
    assert.equal(status.sandboxPlan,'family');
    assert.equal(status.checkoutEnabled,false);
    assert.equal(await count(),2);
    assert.deepEqual(flow,['status','family-gate','refresh','status','verify','write','finish','status']);
  }
});
test('automatic read requires the test marker, closed checkout, live screen and matching account',async()=>{
  await client.sandboxRenewalStatus(()=>true);
  await familyClient.sandboxRenewalStatus(()=>true);
  await resume();fx={familyGate:true};
  await familyClient.sandboxRenewalStatus(()=>true);
  assert.ok(!flow.includes('refresh'));
  await pause();
  await assert.rejects(familyClient.sandboxRenewalStatus(()=>false),/stale_check/);
  fx={familyGate:true,switchAtRead:true};
  await assert.rejects(familyClient.sandboxRenewalStatus(()=>true),/sandbox_account_required/);
  assert.ok(!flow.includes('write')&&!flow.includes('finish'));
});
test('invalid or unrelated automatic proofs cannot grant access or finish, and never prompt Restore',async()=>{
  for(const variant of [{readError:Error('offline')},{badSignature:true},{proofs:[{...proof,productId:bundle+'.plus.monthly'}]},{proofs:Array(101).fill(proof)}]){
    fx={familyGate:true,...variant};
    assert.equal((await familyClient.sandboxRenewalStatus(()=>true)).sandboxPlan,'free');
    assert.equal(await count(),0);
  }
  fx={familyGate:true,alter:{transactionId:'111'}};
  await familyClient.sandboxRenewalStatus(()=>true);
  assert.ok(!flow.some(stage=>['finish','restore','buy','sandbox'].includes(stage)));
});
test('a listener removed before registration resolves ignores later signals and removes its handle',async()=>{
  let resolveHandle,signal,calls=0,removed=0;
  globalThis.fakeNative.addListener=(name,cb)=>{
    assert.equal(name,'transactionsChanged');
    signal=cb;
    return new Promise(resolve=>{resolveHandle=resolve;});
  };
  const stop=familyClient.watchSandboxTransactions(()=>calls++);
  signal();stop();signal();
  resolveHandle({remove:async()=>{removed++}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,1);
  assert.equal(removed,1);
  delete globalThis.fakeNative.addListener;
});

test('a foreground check that supersedes an in-flight read is serialized and cannot finish stale work',async()=>{
  fx={familyGate:true};
  let active=true,ready,release;
  const started=new Promise(resolve=>{ready=resolve});
  const paused=new Promise(resolve=>{release=resolve});
  const native=globalThis.fakeNative;
  const original=native.transactions;
  native.transactions=async input=>{ready();await paused;return original(input)};
  try{
    const stale=familyClient.sandboxRenewalStatus(()=>active);
    await started;
    active=false;
    const current=familyClient.sandboxRenewalStatus(()=>true);
    release();
    const results=await Promise.all([stale,current]);
    assert.equal(results[1].sandboxPlan,'family');
    assert.equal(flow.filter(e=>e==='write').length,1);
    assert.equal(flow.filter(e=>e==='finish').length,1);
  }finally{native.transactions=original;}
});
test('a late renewal read cannot re-enable a refunded Family period',async()=>{
  fx={familyGate:true};
  const first=tx;
  assert.equal((await familyClient.sandboxRenewalStatus(()=>true)).sandboxPlan,'family');
  tx={...first,revocationDate:Date.now()};
  assert.equal((await familyClient.sandboxRenewalStatus(()=>true)).sandboxPlan,'free');
  tx=first;
  assert.equal((await familyClient.sandboxRenewalStatus(()=>true)).sandboxPlan,'free');
  assert.equal(await count(),1);
});

for(const expiredFirst of [false,true]){
  test('automatic recovery keeps the matching renewal with an unrecorded expired receipt '+(expiredFirst?'first':'last'),async()=>{
    const expiredProof={...proof,transactionId:'122',signedTransaction:'fixture.expired.signature'};
    await run(`insert into billing_candidate.notification_inbox values
      ('Sandbox','100','122','DID_RENEW',now()-interval '32 minutes'),
      ('Sandbox','100','123','DID_RENEW',now()-interval '2 minutes')`);
    fx={familyGate:true,expiredProof,claimCodes:[],
      proofs:expiredFirst?[expiredProof,proof]:[proof,expiredProof]};
    for(let i=0;i<2;i++){
      flow=[];
      fx.claimCodes=[];
      const status=await familyClient.sandboxRenewalStatus(()=>true);
      assert.deepEqual(fx.claimCodes,expiredFirst?[409,200]:[200,409]);
      assert.equal(status.sandboxPlan,'family');
      assert.equal(status.checkoutEnabled,false);
      assert.equal(Date.parse(status.expiresAt),tx.expiresDate);
      assert.deepEqual(await rows('select transaction_id from billing_candidate.customer_sandbox_receipts'),[{transaction_id:'123'}]);
      assert.equal(flow.filter(stage=>stage==='finish').length,1);
      assert.ok(!flow.some(stage=>['restore','buy','sandbox'].includes(stage)));
    }
  });
}

test('an early renewal preserves only the verified Family Monthly period through its original expiry',async()=>{
  tx.expiresDate=Date.now()+55000;
  assert.equal((await claim()).status,200);
  await run("insert into billing_candidate.notification_inbox values('Sandbox','100','124','DID_RENEW',now())");
  const current=await client.sandboxStatus();
  assert.equal(current.sandboxPlan,'family');
  assert.equal(Date.parse(current.expiresAt),tx.expiresDate);
  assert.equal(current.checkoutEnabled,false);
  assert.equal(await count(),1);
  await run("update billing_candidate.customer_sandbox_receipts set expires_at=statement_timestamp() where transaction_id='123'");
  const elapsed=await client.sandboxStatus();
  assert.equal(elapsed.sandboxPlan,'free');
  assert.equal(elapsed.expiresAt,null);
  assert.equal(await count(),1);
});
test('a renewal event alone cannot grant a period or mask a terminal event',async()=>{
  await run("insert into billing_candidate.notification_inbox values('Sandbox','100','124','DID_RENEW',now())");
  assert.equal((await client.sandboxStatus()).sandboxPlan,'free');
  await claim();
  for(const type of ['REFUND','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED']){
    await rows("insert into billing_candidate.notification_inbox values('Sandbox','100','123',$1,now())",[type]);
    assert.equal((await client.sandboxStatus()).sandboxPlan,'free');
    await run("delete from billing_candidate.notification_inbox where transaction_id='123'");
  }
  for(const type of ['SUBSCRIBED','REVOKE','EXPIRED']){
    await rows("insert into billing_candidate.notification_inbox values('Sandbox','100','125',$1,now())",[type]);
    assert.equal((await client.sandboxStatus()).sandboxPlan,'free');
    await run("delete from billing_candidate.notification_inbox where transaction_id='125'");
  }
});
test('the other Sandbox products retain conservative handling of unmatched renewal signals',async()=>{
  for(const suffix of ['plus.monthly','plus.annual','family.annual']){
    await run("truncate billing_candidate.customer_sandbox_receipts,billing_candidate.notification_inbox");
    tx.productId=bundle+'.'+suffix;
    assert.equal((await claim()).status,200);
    await run("insert into billing_candidate.notification_inbox values('Sandbox','100','124','DID_RENEW',now())");
    assert.equal((await client.sandboxStatus()).sandboxPlan,'free');
  }
});

async function activeRefund(){
  fx.refund=true;
  fx.familyGate=true;
  assert.equal((await claim()).status,200);
  const status=await familyClient.sandboxStatus();
  const calls=[];
  globalThis.fakeNative.customerFamilyRefund=async input=>{
    calls.push(input);
    return {status:fx.refundStatus??'cancelled'};
  };
  return {status,calls};
}
test('362 asks about the one active acknowledged monthly transaction while paused',async()=>{
  const {status,calls}=await activeRefund();
  flow=[];
  assert.equal(await familyClient.requestFamilyRefund(status),'cancelled');
  assert.deepEqual(calls,[{transactionId:tx.transactionId,accountToken:owner,expiresMs:String(tx.expiresDate)}]);
  assert.deepEqual(flow,['status','family-gate','refresh','status','verify','write','status']);
  assert.equal(await count(),1);
  assert.equal((await familyClient.sandboxStatus()).sandboxPlan,'family');
});
for(const reason of ['wrong build','personal','stale','new purchases enabled','gate disabled','account changed',
  'no proof','two proofs','wrong product','invalid signature','wrong transaction','revoked','unknown response']){
  test('362 refund guard: '+reason,async()=>{
    const {status,calls}=await activeRefund();
    const api=reason==='wrong build'?client:familyClient;
    if(reason==='personal')status.sandboxPlan='personal_plus';
    if(reason==='stale')status.expiresAt=new Date(tx.expiresDate+1000).toISOString();
    if(reason==='new purchases enabled')await resume();
    if(reason==='gate disabled')fx.familyGate=false;
    if(reason==='account changed')fx.switchAtGate=true;
    if(reason==='no proof')fx.proofs=[];
    if(reason==='two proofs')fx.proofs=[proof,proof];
    if(reason==='wrong product')fx.proofs=[{...proof,productId:bundle+'.family.annual'}];
    if(reason==='invalid signature')fx.badSignature=true;
    if(reason==='wrong transaction')fx.alter={transactionId:'456'};
    if(reason==='revoked')tx.revocationDate=Date.now();
    if(reason==='unknown response')fx.refundStatus='approved';
    await assert.rejects(api.requestFamilyRefund(status));
    assert.equal(calls.length,reason==='unknown response'?1:0);
    assert.equal(await count(),1);
  });
}
test('362 submission is pending Apple confirmation and blocks duplicate submission',async()=>{
  const {status,calls}=await activeRefund();
  fx.refundStatus='submitted';
  const first=familyClient.requestFamilyRefund(status);
  await assert.rejects(familyClient.requestFamilyRefund(status),/busy/);
  assert.equal(await first,'submitted');
  assert.equal((await familyClient.sandboxStatus()).sandboxPlan,'family');
  await assert.rejects(familyClient.requestFamilyRefund(status));
  assert.equal(calls.length,1);
  await run("insert into billing_candidate.notification_inbox values('Sandbox','100','123','REFUND',now())");
  assert.equal((await familyClient.sandboxStatus()).sandboxPlan,'free');
});
test('362 refund requires an active matching Sandbox entitlement before presentation',()=>{
  const swift=readFileSync('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift','utf8');
  const block=swift.split('@objc func customerFamilyRefund')[1].split('@objc func stagingRefund')[0];
  for(const gate of ['customerFamilyEnabled','token == stagingAccountToken','!internalAttemptInFlight',
    'Transaction.currentEntitlements','case .verified(let tx)','tx.id == expected','tx.environment == .sandbox',
    'tx.appAccountToken == token','tx.productID == "com.rfgforge.solapath.family.monthly"',
    'tx.revocationDate == nil','!tx.isUpgraded','tx.ownershipType == .purchased','expiry.timeIntervalSinceNow > 60',
    'scene.activationState == .foregroundActive','tx.beginRefundRequest(in: scene)','submittedFamilyRefund = expected'])
    assert.ok(block.includes(gate),gate);
  assert.doesNotMatch(block,/AppStore.sync|\.finish\(|\.purchase\(|Transaction.unfinished/);
});

test('362 old proofs only: two unmatched expired renewals leave Free without acknowledging either',async()=>{
  const end=Date.now()-3600000;
  for(let i=0;i<12;i++){
    const start=end-(12-i)*1800000;
    const id=String(100+i);
    await rows("insert into billing_candidate.notification_inbox values ('Sandbox','100',$1,$2,$3)",[id,i?'DID_RENEW':'SUBSCRIBED',new Date(start-5000)]);
    if(i!==2&&i!==10) await rows(`insert into billing_candidate.customer_sandbox_receipts
    (transaction_id,original_id,account_id,product_id,purchased_at,expires_at,signed_at,invalidated)
    values ($1,'100',$2,$3,$4,$5,$6,false)`,[id,owner,product,new Date(start),new Date(start+1800000),new Date(start+500)]);
  }
  await rows("insert into billing_candidate.notification_inbox values ('Sandbox','100','111','EXPIRED',$1)",[new Date(end+3000)]);
  const oldProofs=[2,10].map(i=>({productId:product,transactionId:String(100+i),signedTransaction:'old.'+i+'.proof'}));
  const prior=handler;
  try{
    handler=(await compile('tests/subscriptions/customer-sandbox/handler.ts')).customerSandbox({
      authenticate:async()=>({account:owner,session:sid}),
      verify:async v=>{
        const i=Number(v.split('.')[1]),start=end-(12-i)*1800000;
        return {...tx,transactionId:String(100+i),purchaseDate:start,signedDate:start+500,expiresDate:start+1800000};
      },
      ledger:async(actor,payload)=>asRole('service_role',async()=>{
        const r=(await rows('select public.billing_customer_sandbox($1,$2,$3) as result',[actor.account,actor.session,payload?JSON.stringify(payload):null]))[0].result;
        if(payload)flow.push(r.status);
        return r;
      })
    });
    fx={familyGate:true,claimCodes:[],proofs:oldProofs};
    await resume();
    assert.equal((await familyClient.sandboxRenewalStatus(()=>true)).sandboxPlan,'free');
    assert.deepEqual(fx.claimCodes,[]);
    await pause();
    await assert.rejects(familyClient.sandboxAction('refresh'),/unconfirmed/);
    assert.deepEqual(fx.claimCodes,[409,409]);
    assert.equal(flow.filter(x=>x==='expired').length,2);
    assert.equal((await familyClient.sandboxStatus()).sandboxPlan,'free');
    assert.equal(await count(),10);
    assert.ok(!flow.some(x=>['finish','restore','buy'].includes(x)));
  }finally{handler=prior;}
});

test('Family checkout diagnostics separate lookup, presentation, StoreKit and device verification without exposing raw errors',async()=>{
  await resume();
  fx.familyGate=true;
  const original=globalThis.fakeNative.purchase;
  try{
    for(const [stage,message,english,spanish] of [
      ['purchase_product_lookup','product_unavailable','Apple product lookup','consultar el producto'],
      ['purchase_scene','purchase_scene_unavailable','prepare the purchase sheet','preparar la pantalla'],
      ['purchase_scene_checkout','system','StoreKit could not complete','StoreKit no pudo completar'],
      ['purchase_verification','account_mismatch','device could not verify','dispositivo no pudo verificar'],
      ['purchase_verification','inactive_family_transaction','inactive Family transaction','transacción familiar inactiva'],
      ['unexpected','private','Purchase result unavailable','Resultado de compra no disponible'],
    ]){
      flow=[];
      globalThis.fakeNative.purchase=async()=>{
        flow.push('native');
        throw {message,code:'apple_'+stage+'_system:PrivateDomain:9:SKInternalErrorDomain:14'};
      };
      await assert.rejects(familyClient.sandboxAction('buy',product),error=>{
        const en=familyClient.sandboxStepNotice(error,false),es=familyClient.sandboxStepNotice(error,true);
        assert.ok(en.includes(english) && es.includes(spanish));
        assert.doesNotMatch(en+es,/PrivateDomain|private|account_mismatch|product_unavailable|inactive_family_transaction/);
        if(stage==='purchase_scene_checkout')assert.ok(en.endsWith('(SKInternalErrorDomain:14)'));
        return true;
      });
      assert.deepEqual(flow,['status','family-gate','status','native']);
      assert.equal(await count(),0);
    }
  }finally{globalThis.fakeNative.purchase=original;}
});
test('a rejected Family claim is separate from failure to present the purchase sheet',async()=>{
  await resume();
  fx.familyGate=true;
  tx={...tx,appAccountToken:other};
  await assert.rejects(familyClient.sandboxAction('buy',product),error=>
    familyClient.sandboxStepNotice(error,false)?.includes('not confirmed by the server') &&
    familyClient.sandboxStepNotice(error,true)?.includes('servidor no confirmó'));
  assert.ok(flow.includes('verify') && !flow.includes('finish'));
  assert.equal(await count(),0);
});
