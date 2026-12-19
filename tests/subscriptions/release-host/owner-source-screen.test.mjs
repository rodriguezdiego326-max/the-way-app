// Local render test, no network. Real snapshot parser and React component.
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<div id="app"></div>',{pretendToBeVisual:true,url:'https://offline.invalid'});
for(const key of ['window','document','HTMLElement','Node'])
 Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {act,createElement}=await import('react');
const {createRoot}=await import('react-dom/client');
const host=document.querySelector('#app');
const entry={id:'1',kind:'scripture',level:1,author:'Fixture',section:null,title:'Example',tags:['faith']};
const mocks={
 '@/lib/supabase':'export const supabase=api',
 './supabase':'export const supabase=api',
 '@/lib/i18n':'export const useLanguage=()=>({language:api.language})',
 '@/lib/utils':'export const vibrate=()=>{}',
 '@/lib/libraryEngine':'export const authorityLevelLabels={},sourceTypeLabels={}',
 '@/components/States':'export const LoadingState=p=>p.message,EmptyState=LoadingState,ErrorState=p=><button onClick={p.onRetry}>{p.message}</button>'
};
async function compile(mode){
 const out=await build({entryPoints:['src/screens/AdminSourceScreen.tsx'],write:false,bundle:true,
  format:'cjs',platform:'node',jsx:'automatic',external:['react','react/*','lucide-react'],
  define:{'import.meta.env':JSON.stringify({VITE_SOLAPATH_OWNER_READS:mode})},
  plugins:[{name:'local',setup(b){
   b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'fake'}:undefined);
   b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:mocks[a.path],loader:'tsx'}));
  }}]});
 return api=>{
  const m={exports:{}};
  new Function('api','module','require',out.outputFiles[0].text)(api,m,createRequire(import.meta.url));
  return m.exports.default;
 };
}
const pilot=await compile('metadata-v1'),editor=await compile('');
async function mounted(View,api,check){
 const root=createRoot(host);
 try{
  await act(async()=>root.render(createElement(View(api),{onBack(){}})));
  await check();
 }finally{await act(async()=>root.unmount());}
}
for(const language of ['en','es'])test('catalog only with immediate session clearing / '+language,async()=>{
 let changed,unsubscribed=false,blocked=false,reads=0,denied=false;
 const api={language,auth:{
  getSession:async()=>({data:{session:{user:{id:'one'},access_token:'local'}}}),
  onAuthStateChange(fn){changed=fn;return {data:{subscription:{unsubscribe(){unsubscribed=true;}}}}}
 },from(){blocked=true;throw Error('unexpected table read');},
 rpc(name,params){
  assert.equal(name,'solapath_owner_snapshot');assert.deepEqual(params,{p_view:'catalog'});reads++;
  return {abortSignal:async()=>denied?{error:{message:'private'}}:{data:[entry]}};
 }};
 await mounted(pilot,api,async()=>{
  assert.match(host.textContent,/Example/);
  assert.match(host.textContent,language==='es'?/solo lectura/:/Read-only/);
  assert.equal(host.querySelectorAll('button').length,1);
  await act(async()=>changed('SIGNED_OUT'));
  assert.doesNotMatch(host.textContent,/Example/);
  denied=true;
  await act(async()=>host.querySelectorAll('button')[1].click());
  assert.equal(reads,2);
  assert.doesNotMatch(host.textContent,/Example|private/);
  assert.equal(blocked,false);
 });
 assert.equal(unsubscribed,true);
});
for(const event of ['SIGNED_OUT','TOKEN_REFRESHED','hidden'])test('discard late catalog after '+event,async()=>{
 let notify,requested=0,raw=0;
 const delayed=Promise.withResolvers();
 const api={language:'en',auth:{
  getSession:async()=>({data:{session:{user:{id:'one'},access_token:'local'}}}),
  onAuthStateChange(fn){notify=fn;return {data:{subscription:{unsubscribe(){}}}}}
 },from(){raw++;throw Error('unexpected table read')},rpc(){
   requested++;return {abortSignal:()=>delayed.promise};
 }};
 await mounted(pilot,api,async()=>{
  assert.equal(requested,1);
  await act(async()=>{
   if(event==='hidden'){
    Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});
    try{document.dispatchEvent(new window.Event('visibilitychange'))}finally{delete document.visibilityState}
   }else notify(event);
  });
  await act(async()=>delayed.resolve({data:[entry]}));
  assert.doesNotMatch(host.textContent,/Example/);
  assert.match(host.textContent,/Could not confirm access/);
  assert.equal(raw,0);
 });
});
for(const outcome of ['denied','zero','different','ok'])test('source edit confirmation / '+outcome,async()=>{
 let reads=0,writes=0;
 const api={from(name){
  assert.equal(name,'library_sources');
  return {select:()=>({order:()=>({limit:async()=>{
   reads++;
   return {data:[{id:'one',title:'Draft',source_type:'scripture',authority_level:1,content_status:'draft',verified:false}]};
  }})}),update:row=>({eq:()=>({select:()=>({single:async()=>{
   writes++;
   if(outcome==='denied')return {error:{message:'private'}};
   return {data:outcome==='zero'?null:{...row,id:outcome==='different'?'two':'one'}};
  }})})})};
 }};
 await mounted(editor,api,async()=>{
  await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent.includes('Verify')).click());
  assert.equal(writes,1);
  assert.equal(reads,outcome==='ok'?2:1);
  assert.equal(host.textContent.includes('Could not confirm the update'),outcome!=='ok');
  assert.doesNotMatch(host.textContent,/private/);
 });
});
after(()=>dom.window.close());
