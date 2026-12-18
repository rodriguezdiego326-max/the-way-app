import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<div id="root"></div>',{url:'https://offline.invalid'});
for(const key of ['window','document','HTMLElement','Node'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {createElement,act}=await import('react');
const {createRoot}=await import('react-dom/client');
const require=createRequire(import.meta.url);
const bundle=await build({
 stdin:{resolveDir:process.cwd(),contents:`
 export {default as Dashboard} from './src/screens/AIUsageDashboardScreen.tsx';
 export {default as System} from './src/screens/SystemHealthScreen.tsx';
 export {default as Intelligence} from './src/screens/ProductionStatusScreen.tsx';
 export * from './src/lib/serviceDiagnostics.ts';`},
 tsconfig:'tsconfig.app.json',bundle:true,write:false,format:'esm',platform:'node',jsx:'automatic',
 define:{'import.meta.env.VITE_SUPABASE_URL':'"https://offline.invalid"','import.meta.env.VITE_SUPABASE_ANON_KEY':'"fixture"',
  'import.meta.env.MODE':'"test"',fetch:'globalThis.__diagnosticFetch'},
 plugins:[{name:'local-diagnostics',setup(b){
  b.onResolve({filter:/^(?:lucide-react|react)(?:\/|$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
  b.onResolve({filter:/^(?:@\/lib|\.)\/(supabase|i18n)$/},a=>({path:a.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
    export const useLanguage=()=>({language:globalThis.__diag.lang});
    export const supabase={from:table=>globalThis.__diag.query(table),auth:{
      getSession:async()=>({data:{session:globalThis.__diag.session}}),
      onAuthStateChange:fn=>{globalThis.__diag.listener=fn;return {data:{subscription:{unsubscribe(){}}}}}
    }};`}));
 }}]
});
const {System,Intelligence,Dashboard,checkAskStatus,getAiUsageStats,getUsageDetails}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const host=document.getElementById('root');
after(()=>{delete globalThis.__diag;delete globalThis.__diagnosticFetch;dom.window.close()});
function setup(lang='en'){
 const s=globalThis.__diag={lang,session:{access_token:'fixture-session'},calls:[],reads:[],
  health:()=>Response.json({status:'ok',provider_check:'not_run'}),
  result:table=>table==='library_sources'?{count:7}:{data:[]},
  query(table){
   const args={table};s.reads.push(args);
   const q={select(columns,opts){Object.assign(args,{columns,opts});return q},
    eq(k,v){args[k]=v;return q},order(){return q},limit(n){args.limit=n;return q},
    abortSignal(){return q},then(ok,fail){return Promise.resolve().then(()=>s.result(table,args)).then(ok,fail)}};
   return q;
  }};
 globalThis.__diagnosticFetch=async(url,options)=>{s.calls.push({url:String(url),options});return s.health()};
 return s;
}
async function mount(t,screen){
 const root=createRoot(host);
 t.after(async()=>act(async()=>{root.unmount()}));
 await act(async()=>{root.render(createElement(screen,{onBack(){}}))});
}
test('Diagnostics never contact a paid health route or assume connectivity from an older response',async()=>{
 const s=setup(),signal=new AbortController().signal;
 assert.equal(await checkAskStatus('',signal),'not_checked');assert.equal(s.calls.length,0);
 for(const [code,body,expected] of [
  [200,{status:'ok',provider_check:'not_run'},'responded'],
  [200,{configured:true,connected:true,detail:'private'},'unavailable'],
  [404,{},'not_checked'],[405,{},'not_checked'],[503,{},'unavailable']
 ]){
  s.health=()=>Response.json(body,{status:code});
  assert.equal(await checkAskStatus('session',signal),expected);
 }
 assert.equal(s.calls.length,5);
 for(const {url,options} of s.calls){
  assert.equal(url,'https://offline.invalid/functions/v1/the-way-intelligence/status');
  assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');
 }
});
test('Usage measures only visible provider attempts and ignores absent latency samples',async()=>{
 const s=setup();
 s.result=()=>({data:[{success:true,request_latency_ms:0},{success:false,request_latency_ms:200},
  {success:true,request_latency_ms:null},{success:false,request_latency_ms:-1}]});
 assert.deepEqual(await getAiUsageStats(),{totalRequests:4,failureRate:.5,avgLatency:100,latencySamples:2});
 assert.equal(s.reads[0].columns,'success,request_latency_ms');
 assert.equal(s.reads[0].provider,'openai');assert.equal(s.reads[0].limit,500);
 s.result=()=>({data:[{success:null}]});
 assert.equal(await getAiUsageStats(),null);
 s.result=()=>({data:[]});
 assert.deepEqual(await getAiUsageStats(),{totalRequests:0,failureRate:null,avgLatency:null,latencySamples:0});
});
test('Column fallback applies to older schemas only and never retries permission failures',async()=>{
 const s=setup();
 s.result=(_,r)=>r.columns.includes('request_latency_ms')?{error:{code:'42703'}}:{data:[{success:true,latency_ms:287}]};
 assert.equal((await getAiUsageStats()).avgLatency,287);assert.equal(s.reads.length,2);
 s.result=()=>({error:{code:'42501',message:'private'}});
 assert.equal(await getAiUsageStats(),null);assert.equal(s.reads.length,3);
 s.result=()=>{throw Error('fixture-only')};
 assert.equal(await getAiUsageStats(),null);assert.equal(s.reads.length,4);
});
for(const lang of ['en','es']){
 const es=lang==='es';
 test(lang+' system view separates passive status, empty activity and inaccessible telemetry',async t=>{
  const s=setup(lang);await mount(t,System);
  assert.match(host.textContent,es?/Ask SOLAPATHRespondióConexión con el proveedor de IASin comprobar/:/Ask SOLAPATHRespondedAI provider connectionNot checked/);
  assert.match(host.textContent,es?/Fuentes verificadas visibles7/:/Visible verified sources7/);
  assert.match(host.textContent,es?/Intentos recientes del proveedorNo hay registros visibles/:/Recent provider attemptsNo visible records/);
  assert.equal(s.reads.find(r=>r.table==='library_sources').opts.head,true);
  assert.ok(!s.reads.some(r=>r.columns.includes('*')||r.table==='source_chunks'));
  s.result=()=>({error:{code:'42501',message:'fixture-only'}});
  s.health=()=>Response.json({configured:true,connected:true,detail:'fixture-only'});
  await act(async()=>host.querySelectorAll('button')[1].click());
  assert.match(host.textContent,es?/Intentos recientes del proveedorSin datos disponibles/:/Recent provider attemptsUnavailable/);
  assert.doesNotMatch(host.textContent,/fixture-only|38 sources|Storage active|0 requests|NaN|undefined/);
  assert.equal(s.calls.length,2);
 });
 test(lang+' intelligence view clears late results after sign-out',async t=>{
  const s=setup(lang),pending=Promise.withResolvers();
  s.health=()=>pending.promise;
  await mount(t,Intelligence);
  assert.equal(s.calls.length,1);
  await act(async()=>{s.session=null;s.listener('SIGNED_OUT')});
  assert.equal(s.calls[0].options.signal.aborted,true);
  await act(async()=>pending.resolve(Response.json({status:'ok',provider_check:'not_run'})));
  assert.match(host.textContent,es?/Revisa tu sesión/:/Check your session/);
  assert.doesNotMatch(host.textContent,/Responded|Respondió/);
 });
 test(lang+' intelligence view distinguishes local checks from live safety evidence',async t=>{
  const s=setup(lang);
  s.result=table=>table==='ai_usage_log'?{data:[{success:true,request_latency_ms:87}]}:{data:[]};
  await mount(t,Intelligence);
  assert.match(host.textContent,/87 ms \(1\)/);
  assert.match(host.textContent,es?/Formato y seguridad de la respuestaSin comprobar/:/Answer format and safetyNot checked/);
  assert.ok(!s.reads.some(r=>['regression_tests','audit_trail','source_chunks'].includes(r.table)));
  assert.equal(s.calls.length,1);
 });
}
test('Dashboard prevents partial usage and missing costs from appearing as zero',async()=>{
 const s=setup();
 s.result=()=>({data:[
  {success:false,input_tokens:7,output_tokens:0,estimated_cost:0,model:'fixtureA',request_latency_ms:100},
  {success:true,input_tokens:null,output_tokens:10,estimated_cost:null,model:'fixtureB',request_latency_ms:null}
 ]});
 const data=await getUsageDetails(new AbortController().signal);
 assert.equal(data.totalInputTokens,null);assert.equal(data.totalOutputTokens,10);
 assert.equal(data.avgLatency,100);assert.equal(data.totalCost,null);
 assert.equal(data.byModel[0].cost,0);assert.equal(data.byModel[1].cost,null);
 assert.equal(s.reads.length,1);
 assert.doesNotMatch(s.reads[0].columns,/\*|session|user|profile|error|prompt/);
});
for(const lang of ['en','es'])test(lang+' dashboard recovers from unavailable data and supports older timing fields',async t=>{
 const s=setup(lang),es=lang==='es';
 s.result=()=>({error:{code:'42501',message:'sensitive-fixture'}});
 await mount(t,Dashboard);
 assert.match(host.textContent,es?/Datos de uso no disponibles/:/Usage is unavailable/);
 assert.doesNotMatch(host.textContent,/sensitive-fixture|\$0/);
 assert.equal(s.reads.length,1);
 s.result=(_,q)=>q.columns.includes('request_latency_ms')||q.columns.includes('estimated_cost')?
  {error:{code:'42703'}}:{data:[{model:'fixture1',success:true,latency_ms:51,output_tokens:1,input_tokens:9}]};
 await act(async()=>host.querySelectorAll('button')[1].click());
 assert.match(host.textContent,/51 ms \(1\)/);
 assert.match(host.textContent,/fixture1/);
 assert.doesNotMatch(host.textContent,/NaN|undefined|\$0\.0000/);
 assert.equal(s.calls.length,0);
 await act(async()=>s.listener('SIGNED_OUT'));
 assert.doesNotMatch(host.textContent,/fixture1/);
});
