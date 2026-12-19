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
const dailyAsk={free:3,personal_plus:17,family:29};
function fixture(){
 const calls=[];
 const deps={checkoutLimits:async()=>dailyAsk,checkoutEnabled:()=>true,authenticate:async token=>token==='valid'?{account:uid,session:sid}:token==='other'?{account:other,session:secondSid}:null,
 sessionActive:async (account,session)=>(account===uid&&session===sid)||(account===other&&session===secondSid),enabled:async()=>{calls.push('gate');return (await rpc('select public.billing_release_enabled() enabled'))[0].enabled},
 apple:()=>{calls.push('apple');return {environment:'Production',appAppleId:6803636196,verifyAndDecodeTransaction:async jws=>({...tx,transactionId:jws==='old.proof.signature'?'7999':tx.transactionId}),getAllSubscriptionStatuses:async()=>({environment:'Production',appAppleId:6803636196,bundleId:bundle,data:[{lastTransactions:[{originalTransactionId:'7001',status:1,signedTransactionInfo:'current.tx.signature'}]}]})}},
 resolve:async id=>(await rpc('select public.billing_resolve_purchaser($1) p',[id]))[0].p,
 write:async o=>{calls.push('write');return (await rpc('select public.billing_bind_purchase($1,$2,$3,$4,$5,$6,$7) r',[o.originalTransactionId,o.accountId,o.transactionId,iso(o.observedAtMs),iso(o.signedAtMs),o.productId,iso(o.expiresAtMs)]))[0].r},now:()=>now};
 return {handler:make(deps),deps,calls};
}
const sid='bb60bd46-25f0-4baa-abe0-bbd09ffb2b99',secondSid='bb60bd46-25f0-4baa-abe0-bbd09ffb2b98';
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
 assert.deepEqual(await (await f.handler(request({action:'status',termsVersion:1}))).json(),{status:'available',checkoutEnabled:true,dailyAsk,plan:'personal_plus'});
 assert.equal((await f.handler(request({action:'claim',signedTransaction:'old.proof.signature'},'other'))).status,403);
 assert.deepEqual(await (await f.handler(request({action:'status',termsVersion:1},'other'))).json(),{status:'available',checkoutEnabled:true,dailyAsk,plan:'free'});
});
test('checkout pause preserves the ledger and allows verified receipt recovery only for its owner',async()=>{
 const f=fixture();
 const status=async(token='valid')=>(await f.handler(request({action:'status',termsVersion:1},token))).json();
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
 assert.deepEqual(await status(),{...paused,checkoutEnabled:true,dailyAsk});
 assert.deepEqual(await snapshot(),initial);
});
test('only clients supporting the disclosure with complete valid terms can start checkout',async()=>{
 const f=fixture(),paused={status:'available',checkoutEnabled:false,plan:'personal_plus'};
 const status=async body=>f.handler(request({action:'status',...body}));
 assert.deepEqual(await (await status({})).json(),paused);
 for(const body of [{termsVersion:'1'},{termsVersion:2},{termsVersion:1,dailyAsk}]){
  assert.equal((await status(body)).status,400);
 }
 for(const cap of [null,[],{}, {...dailyAsk,owner:100},...[0,1.2,10001,'3',null].map(free=>({...dailyAsk,free}))]){
  f.deps.checkoutLimits=async()=>cap;
  assert.deepEqual(await (await status({termsVersion:1})).json(),paused);
 }
 f.deps.checkoutLimits=async()=>{throw Error('unavailable')};
 assert.deepEqual(await (await status({termsVersion:1})).json(),paused);
 assert.ok(!f.calls.includes('apple'));
});
test('a stalled terms read cannot block plan recovery',async()=>{
 const f=fixture();
 f.deps.checkoutLimits=()=>new Promise(()=>{});
 const res=await f.handler(request({action:'status',termsVersion:1}));
 assert.deepEqual(await res.json(),{status:'available',checkoutEnabled:false,plan:'personal_plus'});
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

function sessionFixture(){
 const f=fixture();
 let active=true;
 const authenticate=f.deps.authenticate;
 f.deps.authenticate=async token=>active?authenticate(token):null;
 f.deps.sessionActive=async (account,session)=>active&&account===uid&&session===sid;
 f.end=()=>{active=false};
 return f;
}
for(const action of ['status','family_list'])test('sign-out during '+action+' suppresses the private response',async()=>{
 const f=sessionFixture();f.deps.enabled=async()=>true;
 f.deps.resolve=async()=>{f.end();return 'family'};
 f.deps.family=async()=>{f.end();return [{recipient_id:other}]};
 const r=await f.handler(request({action}));
 assert.equal(r.status,401);assert.deepEqual(await r.json(),{status:'unauthorized'});
 assert.equal(r.headers.get('cache-control'),'no-store');
});
for(const b of [{action:'family_invite',familyId:uid,recipientId:other},
 {action:'family_accept',invitationId:other},{action:'family_revoke',invitationId:other}]){
 test('sign-out during the release check prevents '+b.action,async()=>{
  const f=sessionFixture();let writes=0;
  f.deps.enabled=async()=>{f.end();return b.action!=='family_revoke'};
  f.deps.family=async()=>{writes++;return true};
  const r=await f.handler(request(b));
  assert.equal(writes,0);assert.equal(r.status,401);
 });
}
test('sign-out while Apple verifies a receipt prevents binding and acknowledgement',async()=>{
 const f=sessionFixture();f.deps.enabled=async()=>true;
 const apple=f.deps.apple(),verify=apple.verifyAndDecodeTransaction;
 apple.verifyAndDecodeTransaction=async jws=>{const row=await verify(jws);if(jws==='current.tx.signature')f.end();return row};
 f.deps.apple=()=>apple;f.deps.write=async()=>{f.calls.push('write');return 'stored'};
 const r=await f.handler(request({action:'claim',signedTransaction:'old.proof.signature'}));
 assert.ok(!f.calls.includes('write'));assert.equal(r.status,401);
 assert.deepEqual(await r.json(),{status:'unauthorized'});
});

test('a new login to the same account cannot inherit an in-flight request',async()=>{
 const f=fixture();let current=sid;const checks=[];
 f.deps.authenticate=async()=>({account:uid,session:current});
 f.deps.sessionActive=async (account,session)=>{checks.push([account,session]);return session===current};
 f.deps.enabled=async()=>true;
 f.deps.resolve=async()=>{current=secondSid;return 'family'};
 const r=await f.handler(request({action:'status'}));
 assert.equal(r.status,401);
 assert.deepEqual(checks,[[uid,sid],[uid,sid]]);
 assert.equal((await f.handler(request({action:'status'}))).status,200);
 assert.deepEqual(checks.slice(-2),[[uid,secondSid],[uid,secondSid]]);
});
test('parallel family reads stay bound to their separate accounts when one session ends',async()=>{
 const f=fixture();let close,started,ended=false;
 const pending=new Promise(resolve=>{close=resolve});
 const ready=new Promise(resolve=>{started=resolve});
 f.deps.enabled=async()=>true;
 f.deps.sessionActive=async (account,session)=>account===uid?session===sid&&!ended:account===other&&session===secondSid;
 f.deps.family=async account=>{
  if(account===uid){started();await pending;}
  return [{recipient_id:account}];
 };
 const old=f.handler(request({action:'family_list'}));
 await ready;ended=true;
 const fresh=await f.handler(request({action:'family_list'},'other'));
 close();const r=await old;
 assert.deepEqual(await fresh.json(),{status:'ok',result:[{recipient_id:other}]});
 assert.equal(r.status,401);assert.deepEqual(await r.json(),{status:'unauthorized'});
});
test('sign-out during a durable write withholds acknowledgement until an authenticated retry',async()=>{
 const f=sessionFixture();let writes=0;
 f.deps.enabled=async()=>true;
 f.deps.write=async()=>{writes++;f.end();return 'stored'};
 const claim={action:'claim',signedTransaction:'old.proof.signature'};
 const r=await f.handler(request(claim));
 assert.equal(writes,1);assert.equal(r.status,401);assert.deepEqual(await r.json(),{status:'unauthorized'});
 const fresh=fixture();
 fresh.deps.enabled=async()=>true;fresh.deps.write=async()=>{writes++;return 'already_stored'};
 const retry=await fresh.handler(request(claim));
 assert.deepEqual(await retry.json(),{status:'already_bound',transactionId:'7999',environment:'Production'});
 assert.equal(writes,2);
});
test('a session lookup outage cannot acknowledge a receipt or return a private plan',async()=>{
 for(const body of [{action:'status'},{action:'claim',signedTransaction:'old.proof.signature'}]){
  const f=fixture();let down=false;
  f.deps.enabled=async()=>true;f.deps.resolve=async()=>{down=true;return 'family'};
  const apple=f.deps.apple(),verify=apple.verifyAndDecodeTransaction;
  apple.verifyAndDecodeTransaction=async jws=>{down=true;return verify(jws)};
  f.deps.apple=()=>apple;
  f.deps.sessionActive=async()=>{if(down)throw Error('fixture outage');return true};
  const r=await f.handler(request(body));
  assert.equal(r.status,503);assert.ok(!f.calls.includes('write'));
  const parsed=await r.json();assert.deepEqual(Object.keys(parsed),['status']);
 }
});

test('a completed invitation cannot expose its identifier to a signed-out session',async()=>{
 const f=sessionFixture();let sent=0;
 f.deps.enabled=async()=>true;
 f.deps.family=async()=>{sent++;f.end();return other};
 const response=await f.handler(request({action:'family_invite',familyId:uid,recipientId:other}));
 assert.equal(sent,1);assert.equal(response.status,401);assert.deepEqual(await response.json(),{status:'unauthorized'});
});

test('a private balance cannot authorize checkout, leak a privileged tier or outlive the session',async()=>{
 const {deps}=fixture(),day=iso(now).slice(0,10),body={action:'status',termsVersion:1};
 const balance={plan:'free',tier:'personal_plus',day,caps:dailyAsk,remaining:5,account:other};
 let count=0,active=true;
 Object.assign(deps,{enabled:async()=>true,checkoutEnabled:()=>false,sessionActive:async()=>active,resolve:async()=>'free',
  askAllowance:async(...args)=>{assert.deepEqual(args,[uid,sid,false]);count++;return balance}});
 const handler=make(deps),read=async()=>await (await handler(request(body))).json();
 assert.equal((await handler(request({...body,account:other}))).status,400);
 await handler(request({action:'status'}));
 assert.equal(count,0);
 const paused={status:'available',checkoutEnabled:false,plan:'free'};
 assert.deepEqual(await read(),{...paused,askAllowance:{day,remaining:5,limit:17,viaFamily:true}});
 deps.askAllowance=async()=>({...balance,tier:'free',viaFamily:true,remaining:1});
 assert.deepEqual(await read(),{...paused,askAllowance:{day,remaining:1,limit:dailyAsk.free}});
 for(const patch of [{tier:'owner'},{tier:'family'},{day:'2000-01-01'},{remaining:-1},{remaining:18},{plan:'family'},{caps:null}]){
  deps.askAllowance=async()=>({...balance,...patch});
  assert.deepEqual(await read(),paused);
 }
 deps.askAllowance=async()=>{throw Error('unavailable')};
 deps.checkoutEnabled=()=>true;
 assert.deepEqual(await read(),{...paused,checkoutEnabled:true,dailyAsk});
 deps.askAllowance=async()=>{active=false;return balance};
 assert.equal((await handler(request(body))).status,401);
});
