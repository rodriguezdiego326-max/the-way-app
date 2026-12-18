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
    async addListener(){return {remove(){}}},
    async customerFamilyStatus(){return {enabled:true}},
    async products(){return {products:[{id:'com.rfgforge.solapath.family.monthly',price:'$9.99'}]}},
    async transactions(){fx.lookups++;return {proofs:[]}},
    async purchase(){fx.forbidden++},
    async restore(){fx.forbidden++}
  },
  async transport(url,init){
    fx.calls.push(JSON.parse(init.body).action);
    if(fx.plan==='offline')throw Error('synthetic timeout');
    return Response.json({environment:'Sandbox',bundleId:'com.rfgforge.solapath',
      status:'available',sandboxPlan:fx.plan,checkoutEnabled:false,grantsAccess:false,
      evaluatedAt:new Date(fx.time).toISOString(),
      expiresAt:fx.plan==='free'?null:new Date(fx.time+30000).toISOString()});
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
      assert.equal(timers.size,result==='family'?1:0);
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
