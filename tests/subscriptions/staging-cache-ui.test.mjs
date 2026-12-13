import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {JSDOM,VirtualConsole} from 'jsdom';

const errors=[],channel=new VirtualConsole();channel.on('jsdomError',e=>errors.push(e));
const dom=new JSDOM('<div id="root"></div>',{url:'https://offline.invalid',virtualConsole:channel});
for(const k of ['window','document','HTMLElement','Node'])Object.defineProperty(globalThis,k,{value:dom.window[k],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {createElement,act}=await import('react');const {createRoot}=await import('react-dom/client');
const require=createRequire(import.meta.url),host=document.getElementById('root');
async function component(es,listenerFails=false,allowLogin=false){
 const s=globalThis.__cacheUi={es,listenerFails,allowLogin,events:[],raw:null,count:0,control:false,ids:0,auth:0,collected:[]};
 const mocks={
  './client':'export const config={actorIds:{A:"A",B:"B",C:"C"}};export const supabase={auth:{signInWithPassword:async()=>{const s=globalThis.__cacheUi;s.auth++;if(!s.allowLogin)throw Error("no auth allowed");return{error:null};},getUser:async()=>({data:{user:{id:"A"}},error:null}),signOut:async()=>({error:null})},from:()=>{const q={select:()=>q,eq:()=>q,order:()=>q,range:async()=>({data:[{id:"A"}],count:1,error:null})};return q;}};',
  './transport':'export const LABELS=["A","B","C"];export const emailFor=x=>x;',
  '@/lib/i18n':'import {useState} from "react";export const useLanguage=()=>{const [language,setLanguage]=useState(globalThis.__cacheUi.es?"es":"en");return{language,setLanguage};};',
  '@/screens/PrivacyCenterScreen':'import {createElement} from "react";export default props=>createElement("button",{onClick:()=>props.exportCollector(props.profile.id)},"Collect fixture");',
  '@/lib/dataExportFile':'export const cleanupDataExportCache=async()=>{};',
  '@/lib/dataExportEmailHistory':'export const exportAccountDataWithEmailHistory=async actor=>{globalThis.__cacheUi.collected.push({version:9,actor});};',
  'virtual:staging-export-config':'export default {sourceCommit:"'+'a'.repeat(40)+'"};',
  '@capacitor/app':'export const App={addListener:async(_n,fn)=>{const s=globalThis.__cacheUi;if(s.listenerFails)throw Error("PRIVATE_LISTENER_ERROR");s.events.push(fn);return{remove:async()=>{}};}};',
  './cacheCheckNative':`const s=globalThis.__cacheUi;export const nativeCachePort={nativeIos:()=>true,appInfo:async()=>({id:'com.rfgforge.solapath.staging',version:'0.3.1',build:'300'}),load:()=>s.raw,store:v=>{s.raw=v;},clear:()=>{s.raw=null;},plant:async()=>{s.count=2;s.control=true;},seedCount:async()=>s.count,observe:async()=>({exports:s.count,cacheControl:s.control,documentControl:s.control}),discard:async()=>{s.count=0;s.control=false;},invalidate:async()=>{s.control=false;},saveReport:async()=>{},now:()=>new Date().toISOString(),randomId:()=>String(++s.ids).padStart(32,'0'),pause:async()=>{}};`,
 };
 const b=await build({entryPoints:['src/stagingExport/App.tsx'],tsconfig:'tsconfig.app.json',bundle:true,write:false,format:'esm',platform:'node',jsx:'automatic',plugins:[{name:'cache-ui-boundaries',setup(p){
  p.onResolve({filter:/^react(?:\/|$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
  p.onResolve({filter:/.*/},a=>a.path in mocks?{path:a.path,namespace:'mock'}:undefined);
  p.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path]}));
 }}]});
 return {s,Component:(await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64')+'#'+Math.random())).default};
}
const button=label=>[...host.querySelectorAll('button')].find(b=>b.textContent===label);
for(const es of [false,true])test((es?'Spanish':'English')+' actual staging entry selects v9 and explains retained own-action scope',async()=>{
 const {s,Component}=await component(es,false,true),root=createRoot(host);
 try{
  await act(async()=>root.render(createElement(Component)));
  await act(async()=>host.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(s.auth,1);assert.ok(button('Collect fixture'));
  assert.ok(host.textContent.includes(es?'tus propias acciones de invitación fuera de tu hogar actual que siguen vinculadas a tu cuenta':'your own invitation actions outside your current household that remain linked to your account'));
  assert.ok(host.textContent.includes(es?'tus preferencias de comunicación guardadas':'your saved communication preferences'));
  assert.ok(host.textContent.includes(es?'las fechas conservadas de tu inscripción de correo y prueba de cancelación de suscripción':'retained email enrollment and unsubscribe-test dates'));
  await act(async()=>button('Collect fixture').click());assert.deepEqual(s.collected,[{version:9,actor:'A'}]);
 }finally{await act(async()=>root.unmount());}
});
for(const es of [false,true])test((es?'Spanish':'English')+' staging screen locks account sign-in during cache observation and supports reset',async()=>{
 const {s,Component}=await component(es),root=createRoot(host);
 try{
  await act(async()=>root.render(createElement(Component)));
  const login=()=>button(es?'Entrar':'Sign in');assert.equal(login().disabled,false);
  const arm=button(es?'Preparar prueba al volver':'Prepare resume check');assert.ok(arm);
  await act(async()=>arm.click());assert.equal(login().disabled,true);
  await act(async()=>host.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(s.auth,0);assert.equal(s.count,2);
  assert.ok(host.textContent.includes(es?'sin cerrarla':'without closing it'));
  await act(async()=>{s.events[0]({isActive:false});s.count=0;s.events[0]({isActive:true});});
  assert.ok(button(es?'Preparar prueba de reinicio':'Prepare restart check'));assert.equal(login().disabled,true);
  await act(async()=>button(es?'Restablecer prueba':'Reset check').click());assert.equal(login().disabled,false);assert.equal(s.raw,null);
 }finally{await act(async()=>root.unmount());}
});
test('failed native listener registration displays a safe error and reset can retry registration',async()=>{
 const {s,Component}=await component(false,true),root=createRoot(host);
 try{await act(async()=>root.render(createElement(Component)));assert.ok(host.textContent.includes('could not be verified'));assert.ok(!host.textContent.includes('PRIVATE'));assert.equal(button('Sign in').disabled,true);
  s.listenerFails=false;await act(async()=>button('Reset check').click());assert.ok(button('Prepare resume check'));assert.equal(button('Sign in').disabled,false);
 }finally{await act(async()=>root.unmount());}
});
after(()=>{dom.window.close();assert.deepEqual(errors,[]);});
