// Render the actual owner screen and client with a controllable timer, session,
// native transaction source and HTTP transport. No contact with a live service.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<div id="root"></div>',{pretendToBeVisual:true});
globalThis.window=dom.window;
globalThis.document=window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {act,createElement}=await import('react');
const {createRoot}=await import('react-dom/client');
const require=createRequire(import.meta.url);
const owner=readFileSync(new URL('install.sql',import.meta.url),'utf8')
  .match(/p_account is distinct from '([0-9a-f-]{36})'::uuid/)[1];
const timers=new Map();
const fx=globalThis.__expiryFixture={
  owner,
  schedule(fn,delay){timers.set(fn,delay);return fn},
  cancel(fn){timers.delete(fn)},
  native:{
    async addListener(name,notify){
      if(name==='transactionsChanged')fx.changed=notify;
      return {remove(){if(fx.changed===notify)delete fx.changed}};
    },
    async customerFamilyStatus(){return {enabled:true}},
    async products(){return {products:[{id:'com.rfgforge.solapath.family.monthly',price:'$9.99'}]}},
    async transactions(options){
      fx.lookups++;
      return {proofs:options.refundOnly?[fx.proof]:(fx.renewals??[])};
    },
    async customerFamilyRefund(){fx.submissions++;return {status:fx.result}},
    async finish(input){
      if(fx.finished)fx.finished.push(input);
      else fx.forbidden++;
    },
    async purchase(){fx.forbidden++},
    async restore(){fx.forbidden++}
  },
  async transport(url,init){
    const {action,signedTransaction}=JSON.parse(init.body);
    fx.calls.push(action);
    if(action==='claim' && fx.renewals){
      if(signedTransaction!==fx.proof.signedTransaction || fx.rejectProof)return new Response(null,{status:409});
      if(fx.acceptProof)fx.plan='family';
    }
    if(fx.plan==='offline')throw Error('synthetic timeout');
    const response=Response.json({environment:'Sandbox',bundleId:'com.rfgforge.solapath',
      ...(action==='claim'?{...fx.proof,status:'already_recorded'}:{status:'available'}),sandboxPlan:fx.plan,checkoutEnabled:false,grantsAccess:false,
      evaluatedAt:new Date(fx.time).toISOString(),
      expiresAt:fx.plan==='free'?null:new Date(fx.end??(fx.time+30000)).toISOString()});
    if(fx.defer){
      fx.defer=false;
      await new Promise(resolve=>{fx.release=resolve});
    }
    return response;
  }
};
const built=await build({
  entryPoints:['src/screens/CustomerSandboxMembership.tsx'],bundle:true,write:false,
  jsx:'automatic',platform:'node',format:'esm',
  define:{
    'import.meta.env.MODE':'"customer-sandbox"',
    'import.meta.env.VITE_CUSTOMER_FAMILY_TEST':'"362"',
    'import.meta.env.VITE_SUPABASE_URL':'"https://axlfbhiedcrefyffmfvs.supabase.co"',
    fetch:'globalThis.__expiryFixture.transport',setTimeout:'globalThis.__expiryFixture.schedule',
    clearTimeout:'globalThis.__expiryFixture.cancel'
  },
  plugins:[{name:'isolate',setup(b){
    b.onResolve({filter:/^react(\/|$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
    b.onResolve({filter:/(@capacitor\/core|customerSandboxSession)$/},a=>({path:a.path,namespace:'mock'}));
    b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path.startsWith('@capacitor')?
      "export const Capacitor={getPlatform:()=> 'ios'},registerPlugin=()=>globalThis.__expiryFixture.native;":
      `export const publicKey='fixture',supabase={auth:{
        getSession:async()=>({data:{session:{user:{id:globalThis.__expiryFixture.owner},access_token:'test'}}}),
        onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})
      }};`}));
  }}]
});
const {default:Screen}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
after(()=>{dom.window.close();delete globalThis.__expiryFixture});
for(const es of [false,true]) for(const result of ['free','family','offline']){
  test((es?'ES':'EN')+' automatic expiry check with '+result+' response',async()=>{
    Object.assign(fx,{time:Date.parse('2026-12-18T06:59:21Z'),plan:'family',lookups:0,calls:[],forbidden:0});
    const host=document.getElementById('root');
    const root=createRoot(host);
    const label=()=>host.querySelector('h2').textContent;
    const family=es?'Plan de prueba · Familia':'Test plan · Family';
    try{
      await act(async()=>root.render(createElement(Screen,{es,onBack(){}})));
      assert.equal(label(),family);
      assert.deepEqual([...timers.values()],[30100]);
      const [fire]=timers.keys();
      timers.delete(fire);
      fx.time+=30100;
      fx.plan=result;
      await act(async()=>fire());
      assert.equal(label(),result==='free'?(es?'Plan de prueba · Gratis':'Test plan · Free'):
        result==='family'?family:(es?'Cuenta de prueba no disponible.':'Test account unavailable.'));
      assert.deepEqual([...timers.values()],result==='family'?[30100]:result==='free'?[3000]:[]);
      assert.equal(fx.lookups,result==='offline'?1:2);
      assert.deepEqual(fx.calls,Array(result==='offline'?3:4).fill('status'));
      assert.equal(fx.forbidden,0);
      const price=[...host.querySelectorAll('button')].find(b=>b.textContent.includes('$9.99'));
      if(result==='offline')assert.equal(price,undefined);
      else assert.equal(price.disabled,true);
    }finally{
      await act(async()=>root.unmount());
      assert.equal(timers.size,0);
    }
  });
}

// Reproduce the foreground event that previously erased the submission notice.
// Use a different period per case because the client keeps a per-period guard.
let period=0;
for(const es of [false,true])for(const outcome of ['free','cancelled','offline','successor','bounded','hidden','stale']){
  test((es?'ES':'EN')+' refund status after foreground: '+outcome,async()=>{
    const time=Date.parse('2026-12-18T08:41:59Z')+(++period)*3600000;
    Object.assign(fx,{time,end:time+1800000,plan:'family',calls:[],lookups:0,submissions:0,forbidden:0,
      result:outcome==='cancelled'?'cancelled':'submitted',
      proof:{transactionId:'123',productId:'com.rfgforge.solapath.family.monthly',signedTransaction:'mock.signed.proof'}});
    const host=document.getElementById('root'),root=createRoot(host);
    const button=()=>[...host.querySelectorAll('button')].find(b=>b.textContent===(es?'Solicitar reembolso de prueba':'Request Sandbox refund'));
    const pending=()=>host.textContent.includes(es?'No vuelvas a enviar':'No need to submit again');
    const scheduled=()=>[...timers.keys()].filter(fn=>timers.get(fn)===30000);
    const tick=async()=>{
      assert.equal(scheduled().length,1);
      const [fire]=scheduled();
      timers.delete(fire);fx.time+=30000;
      await act(async()=>{await fire()});
    };
    try{
      await act(async()=>root.render(createElement(Screen,{es,onBack(){}})));
      await act(async()=>button().click());
      assert.equal(fx.submissions,1);
      if(outcome==='cancelled'){
        assert.ok(button());assert.equal(pending(),false);assert.equal(scheduled().length,0);
        return;
      }
      assert.equal(pending(),true);
      await act(async()=>{document.dispatchEvent(new window.Event('visibilitychange'))});
      assert.equal(pending(),true);
      assert.equal(button(),undefined);
      const requests=fx.calls.length,lookups=fx.lookups;
      if(outcome==='hidden'){
        Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
        await tick();
        assert.equal(fx.calls.length,requests);
        return;
      }
      if(outcome==='stale'){
        fx.defer=true;
        const [fire]=scheduled();
        timers.delete(fire);
        let late;
        await act(async()=>{late=fire()});
        assert.equal(typeof fx.release,'function');
        fx.plan='free';
        const reload=[...host.querySelectorAll('button')].find(b=>b.textContent===(es?'Actualizar estado':'Reload status'));
        await act(async()=>reload.click());
        await act(async()=>{fx.release();await late;delete fx.release});
        assert.equal(host.querySelector('h2').textContent,es?'Plan de prueba · Gratis':'Test plan · Free');
        assert.equal(pending(),false);
        assert.equal(timers.size,0);
        assert.deepEqual(fx.calls.slice(requests),['status','status']);
        return;
      }
      const n=outcome==='bounded'?20:1;
      if(outcome==='successor')fx.end+=1800000;
      if(['free','offline'].includes(outcome))fx.plan=outcome;
      for(let i=0;i<n;i++)await tick();
      assert.deepEqual(fx.calls.slice(requests),Array(n).fill('status'));
      assert.equal(fx.lookups,lookups);
      assert.equal(pending(),outcome==='bounded');
      assert.equal(scheduled().length,0);
      assert.equal(!!button(),outcome==='successor');
      const label=host.querySelector('h2').textContent;
      if(outcome==='free')assert.equal(label,es?'Plan de prueba · Gratis':'Test plan · Free');
      if(outcome==='offline')assert.equal(label,es?'Cuenta de prueba no disponible.':'Test account unavailable.');
    }finally{
      delete document.visibilityState;
      await act(async()=>root.unmount());
      assert.equal(fx.submissions,1);assert.equal(fx.forbidden,0);assert.equal(timers.size,0);
    }
  });
}

// A retry can leave no expiry timer running. Verify that a native update or
// foreground transition recovers the plan without any manual membership action.
for(const es of [false,true])for(const event of ['native','foreground','rejected','stale','hidden','delayed','server']){
  test((es?'ES':'EN')+' automatic recovery after failed renewal via '+event,async()=>{
    const time=Date.parse('2026-12-19T08:00:00Z');
    const proof={transactionId:'987',productId:'com.rfgforge.solapath.family.monthly',signedTransaction:'new.signed.proof'};
    Object.assign(fx,{time,end:time+1800000,plan:'family',calls:[],lookups:0,submissions:0,forbidden:0,
      proof,finished:[],renewals:[],rejectProof:event==='rejected',acceptProof:event!=='stale'});
    const host=document.getElementById('root'),root=createRoot(host);
    const expectPlan=(family,waiting=false)=>{
      const label=family?(es?'Familia':'Family'):(es?'Gratis':'Free');
      assert.equal(host.querySelector('h2').textContent,(es?'Plan de prueba · ':'Test plan · ')+label);
      assert.equal([...host.querySelectorAll('button')].find(b=>b.textContent.includes('$9.99')).disabled,true);
      if(waiting)assert.deepEqual([...timers.values()],[3000]);
      else assert.equal(timers.size,family?1:0);
    };
    try{
      await act(async()=>root.render(createElement(Screen,{es,onBack(){}})));
      expectPlan(true);
      const [expire]=timers.keys();
      timers.delete(expire);
      fx.time=fx.end+100;
      fx.plan='free';
      await act(async()=>expire());
      expectPlan(false,true);
      fx.calls=[];
      fx.time+=60000;
      fx.end=fx.time+1800000;
      if(event==='delayed'){
        // A recovery notice can precede local StoreKit availability. A status
        // read alone must not grant Family or start a second checkout.
        await act(async()=>document.dispatchEvent(new window.Event('visibilitychange')));
        expectPlan(false);
        assert.deepEqual(fx.calls,['status','status']);
        assert.deepEqual(fx.finished,[]);
        fx.calls=[];
      }
      if(event==='server'){
        // Status now reflects an independently verified recovery. This device
        // still has no eligible proofs. It may neither buy nor finish anything.
        fx.plan='family';
        await act(async()=>document.dispatchEvent(new window.Event('visibilitychange')));
        expectPlan(true);
        assert.deepEqual(fx.calls,['status','status']);
        assert.deepEqual(fx.finished,[]);
        assert.equal(fx.forbidden,0);
        assert.equal(fx.submissions,0);
        return;
      }
      fx.renewals=[{...proof,transactionId:'986',signedTransaction:'old.signed.proof'},proof,proof];
      assert.equal(typeof fx.changed,'function');
      if(event==='hidden'){
        Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
        await act(async()=>fx.changed());
        assert.deepEqual(fx.calls,[]);
        expectPlan(false,true);
        delete document.visibilityState;
      }
      await act(async()=>{
        if(event==='foreground'||event==='hidden')document.dispatchEvent(new window.Event('visibilitychange'));
        else fx.changed();
      });
      expectPlan(!fx.rejectProof && fx.acceptProof);
      assert.deepEqual(fx.calls,['status','claim','claim','status']);
      assert.deepEqual(fx.finished,fx.rejectProof?[]:[{accountToken:owner,transactionId:proof.transactionId,productId:proof.productId}]);
      assert.equal(fx.forbidden,0);
      assert.equal(fx.submissions,0);
    }finally{
      delete document.visibilityState;
      await act(async()=>root.unmount());
      assert.equal(timers.size,0);
      assert.equal(fx.changed,undefined);
      delete fx.renewals;
      delete fx.finished;
    }
  });
}

// A late verified server recovery can arrive after the expiry check returned
// Free, with no native event or foreground transition. Use a synthetic clock.
for(const es of [false,true])for(const scenario of ['late','expired','hidden','reload','stale','offline','immediate','cold','already_old','unmount','grace','old_reply','foreground']){
 test((es?'ES':'EN')+' delayed notice '+scenario,async()=>{
  const time=Date.parse('2026-12-22T10:00:00Z'),paidEnd=time+1800000;
  Object.assign(fx,{time,end:paidEnd,plan:scenario==='cold'?'free':'family',calls:[],lookups:0,
   submissions:0,forbidden:0,renewals:[],finished:[],rejectProof:false,acceptProof:false,defer:false});
  const host=document.getElementById('root'),root=createRoot(host);
  const label=()=>host.querySelector('h2').textContent;
  const family=es?'Plan de prueba · Familia':'Test plan · Family';
  const free=es?'Plan de prueba · Gratis':'Test plan · Free';
  const tick=async ms=>{
   assert.deepEqual([...timers.values()],[ms]);
   const [callback]=timers.keys();timers.delete(callback);fx.time+=ms;
   await act(async()=>{callback()});
  };
  const reload=async()=>act(async()=>[...host.querySelectorAll('button')].find(b=>
   b.textContent===(es?'Actualizar estado':'Reload status')).click());
  let mounted=true;
  try{
   await act(async()=>root.render(createElement(Screen,{es,onBack(){}})));
   if(scenario==='cold'){assert.equal(label(),free);assert.equal(timers.size,0);return}
   assert.equal(label(),family);
   if(scenario==='already_old')fx.time+=120000;
   fx.plan=scenario==='immediate'?'family':'free';fx.end=paidEnd+1800000;
   await tick(1800100);
   if(scenario==='immediate'){
    assert.equal(label(),family);assert.deepEqual([...timers.values()],[1800000]);return;
   }
   assert.equal(label(),free);
   if(scenario==='already_old'){assert.equal(timers.size,0);return}
   assert.deepEqual([...timers.values()],[3000]);
   const lookups=fx.lookups;fx.calls=[];
   if(scenario==='hidden'){
    Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});
    await tick(3000);assert.deepEqual(fx.calls,[]);assert.equal(timers.size,0);return;
   }
   if(scenario==='reload'){
    await reload();assert.deepEqual(fx.calls,['status']);assert.equal(timers.size,0);return;
   }
   if(scenario==='stale'||scenario==='unmount'){
    fx.defer=true;fx.plan='family';await tick(3000);assert.ok(fx.release);
    fx.plan='free';
    if(scenario==='stale')await reload();
    else {await act(async()=>root.unmount());mounted=false}
    await act(async()=>fx.release());
    if(mounted)assert.equal(label(),free);
    assert.equal(timers.size,0);return;
   }
   if(scenario==='foreground'){
    await act(async()=>document.dispatchEvent(new window.Event('visibilitychange')));
    assert.deepEqual(fx.calls,['status','status']);
    assert.equal(timers.size,0);assert.equal(label(),free);return;
   }
   if(scenario==='grace'){
    fx.plan='family';fx.end=paidEnd+1800000;
    await tick(3000);assert.equal(label(),family);
    assert.deepEqual(fx.calls,['status']);assert.equal(fx.lookups,lookups);
    fx.plan='free';await tick(1797000);assert.equal(label(),free);
    await tick(3000);await tick(12000);await tick(45000);
    assert.equal(timers.size,0);assert.equal(label(),free);return;
   }
   if(scenario==='old_reply'){
    await tick(3000);fx.time-=13000;fx.plan='family';await tick(12000);
    assert.equal(label(),free);assert.equal(timers.size,0);return;
   }
   if(scenario==='offline'){
    fx.plan='offline';await tick(3000);
    assert.equal(label(),es?'Cuenta de prueba no disponible.':'Test account unavailable.');
    assert.equal(timers.size,0);return;
   }
   await tick(3000);assert.equal(label(),free);
   await tick(12000);assert.equal(label(),free);
   if(scenario==='late')fx.plan='family';
   await tick(45000);
   assert.equal(label(),scenario==='late'?family:free);
   assert.deepEqual([...timers.values()],scenario==='late'?[1740000]:[]);
   assert.deepEqual(fx.calls,['status','status','status']);
   assert.equal(fx.lookups,lookups);
   assert.equal([...host.querySelectorAll('button')].find(b=>b.textContent.includes('$9.99')).disabled,true);
  }finally{
   delete document.visibilityState;
   if(mounted)await act(async()=>root.unmount());
   assert.equal(timers.size,0);assert.equal(fx.forbidden,0);assert.equal(fx.submissions,0);
   assert.deepEqual(fx.finished,[]);
   delete fx.renewals;delete fx.finished;delete fx.release;
  }
 });
}
