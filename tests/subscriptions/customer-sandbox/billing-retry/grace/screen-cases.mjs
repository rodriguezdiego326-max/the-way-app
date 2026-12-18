// Offline, in-process. Exercise the real screen, client, HTTP handler and SQL.
// The device bridge, user session and Apple verifier outputs are synthetic.
import {test,describe,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {customerSandbox} from '../../handler.ts';

async function compile(){
  const require=createRequire(import.meta.url);
  const client=readFileSync('src/lib/customerSandbox.ts','utf8');
  const marker=client.match(/VITE_CUSTOMER_FAMILY_TEST==='(362|363)'/)[1];
  const url=client.match(/const url='(https:\/\/[a-z0-9]+\.supabase\.co)'/)[1];
  const built=await build({
    entryPoints:['src/screens/CustomerSandboxMembership.tsx'],bundle:true,write:false,
    jsx:'automatic',platform:'node',format:'esm',
    define:{
      'import.meta.env.MODE':'"customer-sandbox"',
      'import.meta.env.VITE_CUSTOMER_FAMILY_TEST':JSON.stringify(marker),
      'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(url),
      fetch:'globalThis.__bridge.transport',setTimeout:'globalThis.__bridge.schedule',
      clearTimeout:'globalThis.__bridge.cancel'
    },
    plugins:[{name:'offline',setup(b){
      b.onResolve({filter:/^react(\/|$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
      b.onResolve({filter:/(@capacitor\/core|customerSandboxSession)$/},a=>({path:a.path,namespace:'mock'}));
      b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path.startsWith('@capacitor')?
        "export const Capacitor={getPlatform:()=> 'ios'},registerPlugin=()=>globalThis.__bridge.native;":
        "export const publicKey='fixture',supabase={auth:{getSession:async()=>({data:{session:{user:{id:globalThis.__bridge.owner},access_token:'fixture'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}};"}));
    }}]
  });
  return (await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'))).default;
}

export function registerScreen({db,owner,session,status,inspect,query,receipts,iso,now,tx,uuid,send,grace,source}){
 describe('Membership through HTTP and the combined Sandbox ledger',()=>{
  let dom,Screen,act,createElement,createRoot;
  const fx={owner,native:{}};
  before(async()=>{
    dom=new JSDOM('<div id="root"></div>',{pretendToBeVisual:true});
    Object.assign(globalThis,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true,__bridge:fx});
    ({act,createElement}=await import('react'));
    ({createRoot}=await import('react-dom/client'));
    Screen=await compile();
  });
  after(()=>{
    dom.window.close();
    for(const key of ['window','document','IS_REACT_ACT_ENVIRONMENT','__bridge'])delete globalThis[key];
  });
  for(const es of [false,true])for(const flow of ['ordinary','declined','retry','grace','unsigned','expired','oldFirst','currentFirst']){
   test((es?'ES ':'EN ')+flow,async()=>{
    const timers=new Map(),calls=[],finished=[],answers=[];
    const proof={productId:tx.productId,transactionId:tx.transactionId,signedTransaction:'synthetic.signed.proof'};
    const gapFlow=flow==='oldFirst'||flow==='currentFirst';
    const old={...proof,transactionId:'14',signedTransaction:'synthetic.old.proof'};
    let samples=gapFlow?(flow==='oldFirst'?[old,proof]:[proof,old]):[];
    let notify,lookups=0,forbidden=0,pending=0;
    const block=async()=>{forbidden++;throw Error('unexpected StoreKit action')};
    Object.assign(fx.native,{
      async addListener(_,fn){notify=fn;return {remove(){notify=undefined}}},
      async products(){return {products:[{id:tx.productId,price:'$9.99'}]}},
      async customerFamilyStatus(){return {enabled:true}},
      async transactions(){lookups++;return {proofs:samples}},
      async finish(item){finished.push(item.transactionId)},
      purchase:block,restore:block,customerFamilyRefund:block
    });
    const handler=customerSandbox({
      authenticate:async t=>t==='fixture'?{account:owner,session}:null,
      verify:async jws=>jws===old.signedTransaction?
        {...tx,transactionId:'14',purchaseDate:now-1830000,signedDate:now-1829000,expiresDate:now-30000}:
        jws===proof.signedTransaction&&flow!=='declined'?
        {...tx,purchaseDate:now-30000,signedDate:now-27500,expiresDate:now+1770000}:null,
      ledger:async(actor,sample)=>sample===null?status(actor.account,actor.session):inspect(sample)
    });
    fx.schedule=(fn,ms)=>{timers.set(fn,ms);return fn};
    fx.cancel=fn=>timers.delete(fn);
    fx.transport=async(_,init)=>{
      pending++;
      try{
        calls.push(JSON.parse(init.body).action);
        const res=await handler(new Request('https://fixture.invalid',init));
        answers.push([res.status,await res.clone().json()]);
        return res;
      }finally{pending--}
    };
    const host=document.getElementById('root'),root=createRoot(host);
    const render=async fn=>{
      await act(async()=>{await fn()});
      for(let n=0;pending && n<1000;n++)await act(async()=>{await nextTurn()});
      assert.equal(pending,0);
    };
    const expectPlan=family=>{
      const title=es?(family?'Plan de prueba · Familia':'Plan de prueba · Gratis'):(family?'Test plan · Family':'Test plan · Free');
      assert.equal(host.querySelector('h2')?.textContent,title);
      assert.equal([...host.querySelectorAll('button')].find(b=>b.textContent.includes('$9.99'))?.disabled,true);
    };
    let clock=now-60000;
    const sync=()=>query("select set_config('fixture.clock',$1,true)",[new Date(clock).toISOString()]);
    const tick=async delay=>{
      assert.equal(timers.size,1);
      const [[fn,ms]]=[...timers];timers.delete(fn);
      if(delay)assert.equal(ms,delay);
      clock+=ms;await sync();
      await render(fn);
    };
    await db.exec('begin');
    try{
      await db.exec(source('../grace/history-apply.sql'));
      // SQL time and screen delays advance together. Only the in-memory
      // transaction sees the clock override. Keep the receipt fixed.
      await query("update billing_candidate.customer_sandbox_receipts set expires_at=$1 where transaction_id='12'",[iso(-30000)]);
      await db.exec(`do $clock$
        declare f record;
        begin
          for f in select pg_get_functiondef(oid) as body from pg_proc
            where pronamespace='billing_candidate'::regnamespace
            and proname in ('customer_sandbox','recover_sandbox_status','family_grace_deadline')
          loop execute replace(f.body,'statement_timestamp()', 'current_setting(''fixture.clock'')::timestamptz'); end loop;
        end $clock$;`);
      if(gapFlow){
        clock=now;
        await query("update billing_candidate.customer_sandbox_receipts set expires_at=$1,purchased_at=$2,signed_at=$3 where transaction_id='12'",
          [iso(-1830000),iso(-3630000),iso(-3629000)]);
        for(const [id,offset] of [['14',-1873000],['13',-73000]])await query(
          "select public.billing_record_sandbox_lifecycle($1,$2,$3,'DID_RENEW','reconcile','11',$4)",
          [uuid(id),id.repeat(32),iso(offset),id]);
      }
      await sync();await db.exec('set role service_role');
      await render(()=>root.render(createElement(Screen,{es,onBack(){}})));
      expectPlan(true);
      if(gapFlow){
        assert.deepEqual(calls,['status','claim','claim','status']);
        assert.deepEqual(finished,flow==='oldFirst'?['13']:['13','14']);
        assert.equal(answers[1][0],flow==='oldFirst'?409:200);
        assert.equal(Date.parse(answers.at(-1)[1].expiresAt),now+1770000);
        samples=flow==='oldFirst'?[old,proof]:[proof];
        await render(()=>document.dispatchEvent(new window.Event('visibilitychange')));
        expectPlan(true);
        assert.equal(answers.at(-2)[1].status,'already_recorded');
        assert.equal(Date.parse(answers.at(-1)[1].expiresAt),now+1770000);
        assert.equal(finished.filter(id=>id==='14').length,1);
        assert.equal(answers.filter(([code])=>code!==200).length,flow==='oldFirst'?1:0);
        for(const [code,body] of answers)if(code===200){
          assert.equal(body.grantsAccess,false);assert.equal(body.checkoutEnabled,false);
        }
        await db.exec('reset role');
        assert.equal(await receipts(),3);
        assert.equal(forbidden,0);
        return;
      }
      await db.exec('reset role');
      if(flow==='ordinary'||flow==='declined')await query(
        "select public.billing_record_sandbox_lifecycle($1,$2,$3,'DID_RENEW','reconcile','11','13')",
        [uuid(3),'d'.repeat(64),iso(-73000)]);
      if(flow==='retry')await query("select public.billing_record_sandbox_retry($1,$2,$3,'DID_FAIL_TO_RENEW','reconcile','11','12','retry')",
        [uuid(1),'a'.repeat(64),iso(-30000)]);
      await db.exec('set role service_role');
      await tick(30100);expectPlan(false);
      assert.equal(lookups,2);assert.deepEqual(calls,['status','status','status','status']);
      if(flow==='ordinary'||flow==='declined'){
        await tick(3000);expectPlan(false);
        samples=[proof,proof];await render(notify);
        expectPlan(flow==='ordinary');
        assert.deepEqual(calls.slice(-3),['status','claim','status']);
        assert.equal(answers.at(-2)[0],flow==='ordinary'?200:409);
        assert.deepEqual(finished,flow==='ordinary'?[tx.transactionId]:[]);
      }else{
        if(flow==='grace'||flow==='unsigned'){
          assert.equal(await grace({transaction:{expiresDate:now-30000,signedDate:now-29900},
            renew:{renewalDate:now-30000,signedDate:now-29900},outer:{signedDate:now-29800},
            data:flow==='unsigned'?{signedRenewalInfo:null}:{}}),200);
        }
        await tick(3000);expectPlan(flow==='grace');
        if(flow==='grace')assert.equal(Date.parse(answers.at(-1)[1].expiresAt),now+1620000);
        else{
          await tick(12000);expectPlan(false);
          if(flow==='retry')assert.equal(await send(),200);
          await tick(45000);expectPlan(flow==='retry');
          if(flow!=='retry')assert.equal(timers.size,0);
        }
        assert.equal(lookups,2);assert.ok(calls.every(c=>c==='status'));assert.deepEqual(finished,[]);
      }
      for(const [code,response] of answers){
        if(code===409&&flow==='declined')continue;
        assert.equal(code,200);assert.equal(response.grantsAccess,false);assert.equal(response.checkoutEnabled,false);
      }
      await db.exec('reset role');
      assert.equal(await receipts(),['ordinary','retry'].includes(flow)?2:1);
      assert.equal(forbidden,0);
    }finally{
      await act(async()=>root.unmount());
      await db.exec('rollback');
      assert.equal(timers.size,0);
    }
   });
  }
 });
}
