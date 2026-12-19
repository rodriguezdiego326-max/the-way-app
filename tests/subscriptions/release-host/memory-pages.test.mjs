// Exercise the real You screen and memory readers with a controlled REST adapter.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const require=createRequire(import.meta.url);
const dom=new JSDOM('<div id="root"></div>',{url:'https://offline.invalid'});
for(const key of ['window','document','navigator','HTMLElement','Node'])
 Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {act,createElement}=await import('react');
const {createRoot}=await import('react-dom/client');
const mocks={
 '@/lib/i18n':'export const useLanguage=()=>({language:globalThis.pageTest.lang,t:x=>x})',
 '@/lib/supabase':'export const supabase={get auth(){return globalThis.pageTest.auth},from:t=>globalThis.pageTest.from(t)}',
 '@/lib/appAdminEngine':'export const getAppAdminRole=async()=>null',
 '@/lib/utils':'export const vibrate=()=>{},formatDate=x=>x',
 '@/components/DeleteAllMemoriesDialog':'export default function Dialog(){return null}'
};
const source=await build({tsconfig:'tsconfig.app.json',stdin:{contents:"export {default as Screen} from './src/screens/YouScreen';export * from './src/lib/ownedMemories';",
 resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',jsx:'automatic',define:{'import.meta.env.DEV':'false'},
 plugins:[{name:'test',setup(ctx){
  ctx.onResolve({filter:/^(react(\/.*)?|lucide-react)$/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
  ctx.onResolve({filter:/^@\//},a=>mocks[a.path]?{path:a.path,namespace:'fixture'}:undefined);
  ctx.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:mocks[a.path]}));
 }}]});
const {Screen,readOwnedMemoryPage}=await import('data:text/javascript;base64,'+Buffer.from(source.outputFiles[0].text).toString('base64'));
function fixture(lang){
 const f=globalThis.pageTest={lang,actor:'A',items:Array.from({length:51},(_,i)=>({
  id:'id'+i,user_id:'A',category:'prayer',content:'row-'+i+'!',active:true,source:'user_input',
  sensitivity:'low',user_confirmed:true,created_at:'2026-12-12T00:00:00Z'
 })),auth:{
  getUser:async()=>({data:{user:{id:f.actor}}}),
  getSession:async()=>({data:{session:{user:{id:f.actor}}}})
 },from(table){
  assert.equal(table,'memories');
  const where={},orders=[];
  let change;
  return {
   select(columns,options){if(!change){assert.equal(options.count,'exact');assert.ok(!columns.includes('*'))}return this},
   eq(column,value){where[column]=value;return this},
   order(column,opts){orders.push([column,opts.ascending]);return this},
   async range(start,end){
    assert.deepEqual(orders,[['created_at',false],['id',false]]);assert.equal(end-start,49);
    assert.deepEqual(where,{user_id:'A'});
    const response={data:f.items.slice(start,end+1),count:f.items.length};
    if(f.wait)await f.wait;
    return f.alter?f.alter(response):response;
   },
   delete(){change='delete';return this},
   update(input){change=input;return this},
   async maybeSingle(){
    assert.equal(where.user_id,'A');
    const data=f.items.find(item=>item.id===where.id);
    if(f.filtered||!data)return {data:null};
    if(change==='delete')f.items=f.items.filter(row=>row!==data);
    else Object.assign(data,change);
    return {data};
   }
  };
 }};
 return f;
}
const host=document.getElementById('root');
const button=text=>[...host.querySelectorAll('button')].find(el=>el.textContent.includes(text));
const click=el=>act(async()=>el.click());
for(const lang of ['en','es']){
 const es=lang==='es',open=es?'Lo que SOLAPATH recuerda':'What SOLAPATH Remembers',next=es?'Siguiente':'Next';
 const render=(root,id)=>act(async()=>root.render(createElement(Screen,{profile:{id},session:{user:{id}},ownerLibraryAllowed:false})));
 test(lang+' memory page navigation, rejected toggle, retry and removal of last page',async t=>{
  const f=fixture(lang),root=createRoot(host);
  t.after(()=>act(async()=>root.unmount()));
  await render(root,'A');await click(button(open));
  assert.ok(host.textContent.includes(es?'1–50 de 51':'1–50 of 51'));
  assert.ok(!host.textContent.includes('row-50!'));
  await click(button(next));assert.ok(button(next).disabled);
  assert.ok(host.textContent.includes('row-50!'));
  await click(button(es?'Anterior':'Previous'));
  assert.ok(host.textContent.includes('row-0!'));
  f.filtered=true;await click(host.querySelector('[aria-pressed]'));
  assert.ok(host.querySelector('[role=alert]'));
  f.filtered=false;await click(button(es?'Volver a cargar':'Reload memories'));
  await click(button(next));await click(host.querySelector('[aria-pressed]'));
  assert.equal(host.querySelector('[aria-pressed]').getAttribute('aria-pressed'),'false');
  await click(host.querySelector(es?'[aria-label="Eliminar este recuerdo"]':'[aria-label="Delete this memory"]'));
  assert.equal(f.items.length,50);assert.ok(!button(next));assert.ok(host.textContent.includes('row-0!'));
 });
 test(lang+' a delayed page cannot appear after an account switch',async t=>{
  const f=fixture(lang),root=createRoot(host);
  t.after(()=>act(async()=>root.unmount()));
  await render(root,'A');await click(button(open));
  let release;f.wait=new Promise(resolve=>{release=resolve});
  await click(button(next));
  assert.ok(!host.textContent.includes('row-'));
  f.actor='B';await render(root,'B');await act(async()=>release());
  assert.ok(!host.textContent.includes('row-'));assert.ok(button(open));
 });
}
test('a missing count, incomplete, duplicate, foreign, stale or out-of-range page never reports success',async()=>{
 const f=fixture('en');
 for(const alter of [r=>({...r,count:null}),r=>({...r,data:r.data.slice(1)}),
  r=>({...r,data:r.data.map(()=>r.data[0])}),r=>({...r,data:r.data.map(x=>({...x,user_id:'B'}))}),
  r=>({...r,error:true})]){
  f.alter=alter;await assert.rejects(readOwnedMemoryPage('A',0),/memory_page_unavailable/);
 }
 delete f.alter;
 await assert.rejects(readOwnedMemoryPage('A',1,52),/memory_page_unavailable/);
 await assert.rejects(readOwnedMemoryPage('A',2),/memory_page_unavailable/);
 await assert.rejects(readOwnedMemoryPage('A',-1),/invalid_page/);
 f.alter=r=>{f.actor='B';return r};
 await assert.rejects(readOwnedMemoryPage('A',0),/account_changed/);
 f.actor='A';delete f.alter;f.items=[];
 assert.deepEqual(await readOwnedMemoryPage('A',0),{rows:[],total:0});
});
