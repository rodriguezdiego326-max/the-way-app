// Render the welcome page and real sign-in form together. No phone, network,
// customer credentials or signed-in Apple/SOLAPATH account involved.
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const dom=new JSDOM('<div id="app"></div>',{url:'https://offline.invalid'});
for(const name of ['document','window','HTMLElement','Node'])Object.defineProperty(globalThis,name,{value:dom.window[name],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {act,createElement}=await import('react');
const {createRoot}=await import('react-dom/client');
const require=createRequire(import.meta.url);
const fixture=globalThis.__entryHelp={};
const mocks={
 '@/lib/i18n':'export const useLanguage=()=>({language:globalThis.__entryHelp.lang,setLanguage(){}})',
 '@/lib/supabase':'export const supabase={auth:new Proxy({}, {get(){globalThis.__entryHelp.auth++;throw Error("Unexpected auth")}})}',
 '@/lib/signInLanguage':'export function selectWelcomeLanguage(){} export function beginSignInLanguage(){} export function cancelSignInLanguage(){}',
 '@/lib/utils':'export function vibrate(){}',
 '@capacitor/core':'export const Capacitor={getPlatform:()=>globalThis.__entryHelp.platform,isNativePlatform:()=>false}',
 '@capacitor/keyboard':'export const Keyboard={},KeyboardResize={}',
 '@capacitor/browser':'export const Browser={open:args=>globalThis.__entryHelp.open(args)}',
};
async function compile(mode){
 const output=await build({entryPoints:['src/components/WelcomeScreen.tsx'],bundle:true,format:'esm',write:false,platform:'node',jsx:'automatic',
  tsconfig:'tsconfig.app.json',define:{'import.meta.env.MODE':JSON.stringify(mode)},
  plugins:[{name:'entry',setup(b){
   b.onResolve({filter:/^(react(\/|$)|lucide-react$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
   b.onResolve({filter:/^@/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'fake'}:undefined);
   b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:mocks[a.path]}));
  }}]});
 return (await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64'))).default;
}
after(()=>{dom.window.close();delete globalThis.__entryHelp});
const host=document.querySelector('#app');
const button=label=>[...host.querySelectorAll('button')].find(el=>el.textContent.trim()===label);
for(const [platform,mode,lang,visible] of [
 ['ios','production','en',true],['ios','production','es',true],['web','production','en',false],
 ['android','production','es',false],['ios','staging-recovery','en',false],['ios','owner-apple-diagnostics','en',false]
])test('signed-out billing help '+[platform,mode,lang].join(' '),async t=>{
 const es=lang==='es',calls=[];
 Object.assign(fixture,{lang,platform,auth:0,open:async args=>{calls.push(args);if(fixture.fail)throw Error('offline detail')}});
 const Welcome=await compile(mode);
 const root=createRoot(host);
 try{
  await act(async()=>root.render(createElement(Welcome,{onAuthed(){fixture.auth++}})));
  await act(async()=>button(es?'Ya tengo una cuenta':'I Already Have an Account').click());
  const details=host.querySelector('details');
  assert.equal(Boolean(details),visible);
  if(!visible)return;
  const set=Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set;
  const inputs=[...host.querySelectorAll('input')];
  const values=['entry@example.invalid','synthetic-pass'];
  for(const [i,field] of inputs.entries())await act(async()=>{
   set.call(field,values[i]);field.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  });
  await act(async()=>details.querySelector('summary').click());
  assert.equal(details.open,true);
  assert.match(details.textContent,es?/no transfiere la compra/:/won’t transfer your purchase/);
  assert.match(details.textContent,es?/no cancela la suscripción/:/does not cancel your subscription/);
  assert.match(details.textContent,es?/Verificar recibos.*Restaurar compras/:/Check receipts.*Restore purchases/);
  const links=details.querySelectorAll('button');
  const urls=['https://apps.apple.com/account/subscriptions','https://support.apple.com/billing','https://solapath.app/support'];
  assert.equal(links.length,urls.length);
  assert.deepEqual(calls,[]);
  for(const [i,link] of links.entries()){
   for(const fail of [true,false]){
    fixture.fail=fail;
    await act(async()=>link.click());
    assert.deepEqual(calls.splice(0),[{url:urls[i]}]);
    const alert=details.querySelector('[role=alert]');
    assert.equal(Boolean(alert),fail);
    if(alert)assert.ok(alert.textContent.includes(urls[i]));
    assert.ok(!details.textContent.includes('offline detail'));
    assert.deepEqual(inputs.map(input=>input.value),values);
    assert.equal(host.querySelector('button[type=submit]').disabled,false);
   }
  }
  assert.match(details.textContent,es?/nueva invitación/:/new invitation and acceptance/);
  assert.match(details.textContent,es?/contraseñas ni códigos/:/passwords or verification codes/);
  t.mock.timers.enable({apis:['setTimeout']});
  const late=Promise.withResolvers();
  fixture.open=args=>{calls.push(args);return late.promise};
  await act(async()=>{links[0].click();links[0].click()});
  assert.equal(calls.length,1);
  assert.ok([...links].every(b=>b.disabled));
  await act(async()=>t.mock.timers.tick(12000));
  assert.ok([...links].every(b=>!b.disabled));
  const message=()=>details.querySelector('[role=alert]').textContent;
  assert.ok(message().includes(urls[0]));
  assert.match(message(),/Safari/);
  fixture.open=async args=>{calls.push(args);throw Error('private failure')};
  await act(async()=>links[1].click());
  await act(async()=>late.resolve());
  assert.ok(message().includes(urls[1]));
  assert.ok(!message().includes(urls[0]));
  assert.deepEqual(calls,[{url:urls[0]},{url:urls[1]}]);
  assert.deepEqual(inputs.map(input=>input.value),values);
  assert.ok(!details.textContent.includes('private failure'));
  const copied=[],copy=()=>button(es?'Copiar dirección':'Copy address');
  const status=()=>details.querySelector('[role=status]').textContent;
  const setClipboard=value=>Object.defineProperty(window.navigator,'clipboard',{configurable:true,value});
  setClipboard({writeText:async url=>{copied.push(url)}});
  await act(async()=>copy().click());
  assert.deepEqual(copied,[urls[1]]);
  assert.match(status(),es?/Dirección copiada/:/Address copied/);
  setClipboard(undefined);
  await act(async()=>copy().click());
  assert.match(status(),es?/Mantén presionada/:/Touch and hold/);
  const stuck=Promise.withResolvers();
  setClipboard({writeText:url=>{copied.push(url);return stuck.promise}});
  await act(async()=>{copy().click();copy().click()});
  assert.equal(copy().disabled,true);
  await act(async()=>t.mock.timers.tick(4000));
  assert.equal(copy().disabled,false);
  assert.match(status(),es?/Mantén presionada/:/Touch and hold/);
  await act(async()=>links[2].click());
  await act(async()=>stuck.resolve());
  assert.equal(status(),'');
  assert.ok(message().includes(urls[2]));
  setClipboard({writeText:async url=>{copied.push(url);throw Error('private clipboard result')}});
  await act(async()=>copy().click());
  assert.match(status(),es?/Mantén presionada/:/Touch and hold/);
  assert.ok(!details.textContent.includes('private clipboard result'));
  assert.deepEqual(copied,[urls[1],urls[1],urls[2]]);
  assert.deepEqual(inputs.map(i=>i.value),values);
  assert.equal(fixture.auth,0);
 }finally{await act(async()=>root.unmount())}
});
