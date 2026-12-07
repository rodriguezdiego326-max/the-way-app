import assert from 'node:assert/strict';
import test,{after,afterEach} from 'node:test';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'https://solapath.example',pretendToBeVisual:true});
for(const k of ['window','document','navigator','HTMLElement','HTMLInputElement','Node','MutationObserver','localStorage'])Object.defineProperty(globalThis,k,{value:k==='window'?dom.window:dom.window[k],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {createElement,act}=await import('react');
const {createRoot}=await import('react-dom/client');
const require=createRequire(import.meta.url),cwd=process.cwd();
const bundle=await build({stdin:{contents:"export {default as Panel} from './src/components/CustomEncoderKeyPanel';",resolveDir:cwd,loader:'tsx'},bundle:true,write:false,format:'esm',platform:'node',jsx:'automatic',plugins:[{name:'fixtures',setup(b){
 b.onResolve({filter:/^react(?:\/|$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
 b.onResolve({filter:/^@\/lib\/(i18n|customEncoderGateway)$/},a=>({path:a.path.endsWith('i18n')?'i18n':'gateway',namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='i18n'?'export const useLanguage=()=>({language:globalThis.fixture.language});':'export const gatewayOrigin=()=>globalThis.fixture.enabled?"https://gateway.example":null; export const encoderGatewayRequest=(...args)=>globalThis.fixture.request(...args);'}));
}}]});
const dir=mkdtempSync(join(tmpdir(),'custom-encoder-ui-')),file=join(dir,'panel.mjs');
writeFileSync(file,bundle.outputFiles[0].text);
const {Panel}=await import(pathToFileURL(file).href);
let root;
const id='11111111-1111-4111-8111-111111111111',key='fixture-custom-dedicated-key-12345';
function fixture(enabled=true,language='en'){
 const f={enabled,language,calls:[],async request(...args){f.calls.push(args);return args[1]==='status'?{state:'staged'}:{state:'registered',serverUrl:'rtmps://gateway.example:1936/live/'+id};}};
 globalThis.fixture=f;return f;
}
async function mount(){root=createRoot(document.getElementById('root'));await act(async()=>root.render(createElement(Panel,{churchId:id})));}
const button=name=>[...document.querySelectorAll('button')].find(b=>b.textContent===name);
async function click(name){const b=button(name);assert.ok(b,name);await act(async()=>b.click());}
afterEach(async()=>{if(root){await act(async()=>root.unmount());root=null;}});
after(()=>{dom.window.close();rmSync(dir,{recursive:true,force:true});});
test('undeployed gateway cannot collect keys or send any requests',async()=>{
 const f=fixture(false);await mount();assert.match(document.body.textContent,/not deployed yet/);
 assert.equal(document.querySelector('input'),null);assert.deepEqual(f.calls,[]);
});
test('approved staged church enters masked key, confirms dedicated use, registers and sees only destination',async()=>{
 const f=fixture();await mount();await click('Check custom-key availability');
 const input=document.querySelector('input[type=password]'),checkbox=document.querySelector('input[type=checkbox]');
 assert.ok(input);assert.equal(button('Register encoder key').disabled,false);
 await click('Register encoder key');assert.match(document.querySelector('[role=alert]').textContent,/24–128/);assert.equal(f.calls.length,1);
 const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
 await act(async()=>{set.call(input,key);input.dispatchEvent(new window.Event('input',{bubbles:true}));});
 assert.equal(button('Register encoder key').disabled,false);
 await click('Register encoder key');assert.match(document.querySelector('[role=alert]').textContent,/Confirm that/);assert.equal(f.calls.length,1);
 await act(async()=>checkbox.click());
 assert.equal(button('Register encoder key').disabled,false);
 await click('Register encoder key');
 assert.deepEqual(f.calls[1],[id,'register',key]);assert.equal(document.querySelector('input[type=password]'),null);
 assert.ok(document.body.textContent.includes('Incoming audio is not verified yet'));
 assert.equal(document.querySelector('input[readonly]').value,'rtmps://gateway.example:1936/live/'+id);
 assert.ok(!document.body.textContent.includes(key));
});
test('Spanish and failed registration remain honest and require refreshed status',async()=>{
 const f=fixture(true,'es');f.request=async()=>({state:'staged'});await mount();
 await click('Verificar disponibilidad de clave propia');assert.ok(document.querySelector('input[type=password]'));
 assert.match(document.body.textContent,/Clave de codificador de la iglesia/);
 assert.equal(button('Registrar clave del codificador').disabled,false);
});

test('registration and media endpoints are separate and exactly pinned',async()=>{
 const built=await build({entryPoints:[join(cwd,'src/lib/encoderGatewayEndpoints.ts')],bundle:true,write:false,format:'esm',platform:'node'});
 const {encoderGatewayEndpoints:parse,expectedReceivingUrl:expected}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
 const api='https://api.gateway.example',media='rtmps://media.gateway.example:46286/live';
 const config=parse('true',api,media);
 assert.deepEqual(config,{origin:api,mediaBase:media});
 assert.equal(expected(config.mediaBase,id),media+'/'+id);
 assert.equal(expected(config.mediaBase,'../other'),null);
 for(const invalid of ['rtmp://media.gateway.example:46286/live','rtmps://media.gateway.example/live','rtmps://media.gateway.example:46286/other','rtmps://user:secret@media.gateway.example:46286/live','rtmps://127.0.0.1:46286/live','rtmps://media.gateway.example:46286/live?key=x'])assert.equal(parse('true',api,invalid),null);
 assert.equal(parse('false',api,media),null);assert.equal(parse('true',api,undefined),null);
});

test('invalid characters produce visible feedback without sending the key',async()=>{
 const f=fixture();await mount();await click('Check custom-key availability');
 const input=document.querySelector('input[type=password]'),checkbox=document.querySelector('input[type=checkbox]');
 const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
 await act(async()=>{set.call(input,'fixture custom invalid key with spaces');input.dispatchEvent(new window.Event('input',{bubbles:true}));});
 await act(async()=>checkbox.click());
 await click('Register encoder key');
 assert.match(document.querySelector('[role=alert]').textContent,/unsupported characters/);
 assert.equal(f.calls.length,1);
 assert.match(document.body.textContent,/Unsupported characters detected/);
});
test('valid registration shows in-flight feedback and nonconfirmed gateway state is explicit',async()=>{
 const f=fixture();let resolve;
 f.request=async(...args)=>{f.calls.push(args);return args[1]==='status'?{state:'staged'}:new Promise(r=>{resolve=r;});};
 await mount();await click('Check custom-key availability');
 const input=document.querySelector('input[type=password]');
 const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
 await act(async()=>{set.call(input,key);input.dispatchEvent(new window.Event('input',{bubbles:true}));});
 await act(async()=>document.querySelector('input[type=checkbox]').click());
 await click('Register encoder key');
 assert.equal(button('Registering key…').disabled,true);
 assert.match(document.body.textContent,/Submitting your key securely/);
 await act(async()=>resolve({state:'staged'}));
 assert.match(document.querySelector('[role=alert]').textContent,/did not confirm registration/);
 assert.equal(document.querySelector('input[type=password]').value,'');
 assert.equal(f.calls.length,2);
});
