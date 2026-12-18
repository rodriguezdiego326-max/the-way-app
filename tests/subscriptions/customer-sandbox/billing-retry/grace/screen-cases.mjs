import {lifecycleFlows,rehearseGrace} from './grace-screen.mjs';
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

export function registerScreen({db,owner,session,status,inspect,query,receipts,iso,now,tx,uuid,event,send,grace,source}){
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
  const refundFlows=['refundNotice','refundPrevious','refundCancel','refundMismatch','refundDevice',
    'refundDelayed','refundAfterPolls','refundNoDecision'];
  for(const es of [false,true])for(const flow of [...lifecycleFlows,...refundFlows,'ordinary','declined','retry','grace','unsigned','expired','oldFirst','currentFirst']){
   test((es?'ES ':'EN ')+flow,async t=>{
    const refund=refundFlows.includes(flow);
    // The client scopes submission to an expiry. Use a unique end for each case.
    const end=now+1770000+(refund?(1+refundFlows.indexOf(flow)+(es?10:0))*1000:0);
    const sheets=[];
    let revoked=false;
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
      async transactions(options){
        lookups++;
        if(options.refundOnly && refund)return {proofs:[flow==='refundMismatch'?old:proof]};
        return {proofs:samples};
      },
      async finish(item){finished.push(item.transactionId)},
      purchase:block,restore:block,customerFamilyRefund:refund?async args=>{
        sheets.push(args);
        return {status:flow==='refundCancel'?'cancelled':'submitted'};
      }:block
    });
    const handler=customerSandbox({
      authenticate:async t=>t==='fixture'?{account:owner,session}:null,
      verify:async jws=>jws===old.signedTransaction?
        {...tx,transactionId:'14',purchaseDate:now-1830000,signedDate:now-1829000,expiresDate:now-30000}:
        jws===proof.signedTransaction&&flow!=='declined'?
        {...tx,purchaseDate:now-30000,signedDate:now-27500,expiresDate:end,...(revoked?{revocationDate:now}: {})}:null,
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
      if(refund){
        clock=now;
        await query("insert into billing_candidate.customer_sandbox_receipts values('13','11',$1,$2,$3,$4,$5,false,$5)",
          [owner,tx.productId,iso(-30000),new Date(end).toISOString(),iso(-27500)]);
        await query("select public.billing_record_sandbox_lifecycle($1,$2,$3,'DID_RENEW','reconcile','11','13')",
          [uuid(4),'c'.repeat(64),iso(-73000)]);
      }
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
      if(lifecycleFlows.includes(flow)){
        await rehearseGrace({t,flow,db,query,source,receipts,now,clock:()=>clock,
          advance:async ms=>{clock+=ms;await sync()},grace,send,tick,render,notify,
          expectPlan,calls,answers,finished,timers,forbidden:()=>forbidden});
        return;
      }
      if(refund){
        const button=()=>[...host.querySelectorAll('button')].find(b=>b.textContent===
          (es?'Solicitar reembolso de prueba':'Request Sandbox refund'));
        const message=()=>host.textContent.includes(es?'No vuelvas a enviar':'No need to submit again');
        const polls=()=>[...timers].filter(([,delay])=>delay===30000);
        await render(()=>button().click());
        expectPlan(true);
        const submitted=flow!=='refundCancel'&&flow!=='refundMismatch';
        assert.equal(message(),submitted);
        assert.equal(Boolean(button()),!submitted);
        assert.equal(polls().length,submitted?1:0);
        assert.deepEqual(sheets,flow==='refundMismatch'?[]:[
          {accountToken:owner,transactionId:proof.transactionId,expiresMs:String(end)}]);
        assert.deepEqual(finished,[]);
        if(submitted){
          await render(()=>document.dispatchEvent(new window.Event('visibilitychange')));
          assert.equal(message(),true);assert.equal(button(),undefined);
          assert.equal(polls().length,1);
          if(['refundDelayed','refundAfterPolls','refundNoDecision'].includes(flow)){
            // Only advance delivery and UI time. Synthetic signed timestamps
            // stay fixed inside the verifier's real-time safety window.
            const deliver=(notificationType,id)=>send(
              {purchaseDate:now-30000,expiresDate:end,signedDate:now-1200},
              {notificationType,subtype:undefined,signedDate:now-1000},'',id);
            assert.equal(await deliver('DID_CHANGE_RENEWAL_STATUS',61),200);
            assert.equal(await deliver('CONSUMPTION_REQUEST',62),200);
            const fireStatus=async()=>{
              assert.equal(polls().length,1);
              const [[fire]]=polls();timers.delete(fire);
              const start=calls.length;
              clock+=30000;await sync();await render(fire);
              assert.deepEqual(calls.slice(start),['status']);
            };
            const n=flow==='refundDelayed'?18:20;
            const initialLookups=lookups;
            for(let i=0;i<n;i++){
              await fireStatus();expectPlan(true);
              assert.equal(message(),true);assert.equal(button(),undefined);
              assert.equal(sheets.length,1);assert.equal(lookups,initialLookups);
            }
            if(flow==='refundDelayed'){
              assert.equal(await deliver('REFUND',63),200);
              assert.equal(await deliver('REFUND',63),200);
              await fireStatus();
              assert.equal(lookups,initialLookups);
            }else{
              assert.equal(polls().length,0);
              if(flow==='refundAfterPolls'){
                assert.equal(await deliver('REFUND',63),200);
                await render(()=>document.dispatchEvent(new window.Event('visibilitychange')));
              }else{
                // Expiration may produce Free without a refund decision.
                assert.equal(timers.size,1);
                await tick(end-clock+100);
              }
            }
            expectPlan(false);
            assert.equal(message(),false);assert.equal(button(),undefined);
            assert.equal(polls().length,0);assert.equal(sheets.length,1);
            assert.deepEqual(finished,[]);
            await db.exec('reset role');
            const counts=await query(`select
              count(*) filter(where notification_type='CONSUMPTION_REQUEST' and kind='manual_review'
                and original_transaction_id is null and transaction_id is null)::int as unbound,
              count(*) filter(where notification_type='REFUND' and kind='reconcile'
                and transaction_id='13')::int as decisions
              from billing_candidate.notification_inbox`);
            assert.deepEqual(counts,{unbound:1,decisions:flow==='refundNoDecision'?0:1});
            await db.exec('set role service_role');
          }else if(flow==='refundDevice'){
            samples=[proof];revoked=true;
            await render(notify);
          }else{
            await event('REFUND',flow==='refundNotice'?'13':'12');
            const [[fire]]=polls();timers.delete(fire);
            clock+=30000;await sync();
            const start=calls.length;
            await render(fire);
            assert.deepEqual(calls.slice(start),['status']);
          }
          const retained=flow==='refundPrevious';
          expectPlan(retained);assert.equal(message(),retained);
          assert.equal(polls().length,retained?1:0);
          // An old unrevoked proof cannot undo a refund or device revocation.
          samples=[proof];revoked=false;
          await render(notify);
          expectPlan(retained);assert.equal(message(),retained);
          assert.equal(sheets.length,1);assert.equal(button(),undefined);
        }
        for(const [code,body] of answers){
          if(flow==='refundMismatch'&&code===409)continue;
          assert.equal(code,200);assert.equal(body.grantsAccess,false);assert.equal(body.checkoutEnabled,false);
        }
        await db.exec('reset role');
        assert.equal(await receipts(),2);assert.equal(forbidden,0);
        return;
      }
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
