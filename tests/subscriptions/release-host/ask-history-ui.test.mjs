import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const require=createRequire(import.meta.url);
const dom=new JSDOM('<div id="root"></div>',{url:'https://offline.invalid'});
for(const k of ['window','document','navigator','HTMLElement','Node','localStorage'])
 Object.defineProperty(globalThis,k,{value:dom.window[k],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
globalThis.confirm=()=>true;
const {act,createElement}=await import('react');
const {createRoot}=await import('react-dom/client');
const mocks={
 '@/lib/utils':'export const vibrate=()=>{}',
 '@/lib/supabase':'export const supabase={auth:{getSession:async()=>({data:{session:{user:{id:globalThis.f.owner},access_token:"synthetic-login-"+globalThis.f.owner}},error:null})}}',
 '@capacitor/core':'export const Capacitor={isNativePlatform:()=>false}',
 '@/hooks/useAiConsentGate':'export const useAiConsentGate=()=>({ensureAiConsent:async()=>true,consentDialog:null})',
 '@/lib/intelligenceService':'export const isMemoryEnabled=async()=>false, fetchIntelligenceResponse=(...x)=>globalThis.f.answer(...x)',
 '@/lib/ownedAskHistory':['saveTurn','startAskChat','changeConversation','recentConversations','readConversation']
  .map(name=>'export const '+name+'=(...x)=>globalThis.f.'+name+'(...x)').join(';')+
  ';export {confirmAskLogin,isRestorableAskPayload} from "./src/lib/ownedAskHistory.ts";',
};
const result=await build({entryPoints:['src/screens/AskScreen.tsx'],bundle:true,write:false,format:'esm',
 platform:'node',jsx:'automatic',tsconfig:'tsconfig.app.json',plugins:[{name:'offline',setup(b){
  b.onResolve({filter:/^(react(\/.*)?|lucide-react)$/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
  b.onResolve({filter:/.*/},a=>mocks[a.path]||a.path.startsWith('@/components/')?{path:a.path,namespace:'mock'}:undefined);
  b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path]??'export default function Empty(){return null}',resolveDir:process.cwd()}));
 }}]});
const {default:Screen}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const $=s=>document.querySelector(s);
const click=label=>act(async()=>{const b=$('button[aria-label="'+label+'"]');assert.ok(b,label);b.click()});
const type=text=>act(async()=>{
 const input=$('textarea');
 Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(input,text);
 input.dispatchEvent(new window.Event('input',{bubbles:true}));
});
const enter=()=> $('textarea').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
const answer={answer_summary:'Synthetic result',biblical_basis:[],recommended_scripture:[],validation_passed:true,validation_warnings:[]};
async function setup(t,translation='WEB'){
 localStorage.clear();
 const root=createRoot($('#root'));
 t.after(async()=>{await act(async()=>root.unmount());localStorage.clear()});
 const f=globalThis.f={
  calls:[],turns:[],opens:0,
  render:id=>{globalThis.f.owner=id;return act(async()=>root.render(createElement(Screen,{translation,profile:{id},theologicalDepth:'simple'})))},
  async startAskChat(owner,text,intent,language){
   const id=owner+(++this.opens);
   this.turns.push([owner,id,'user']);
   this.openArgs={text,intent,language};
   if(this.fail==='user')throw Error('do not display');
   return id;
  },
  async saveTurn(owner,id,turn){this.turns.push([owner,id,turn.role]);if(turn.role===this.fail)throw Error('do not display')},
  async answer(...args){this.calls.push(args);await this.pending;return answer},
  async recentConversations(){return [{id:'original',title:'Private example',updated_at:'2026-12-18T00:00:00Z'}]},
  async readConversation(){await this.loading;return [{id:'msg',role:'user',body:'Previous private question'}]},
  async changeConversation(){throw Error('do not display')}
 };
 await f.render('A');
 return f;
}
for(const [lang,send,failed,copy] of [['WEB','Send','Check History','Copy it'],['RV1909','Enviar','Revisa el historial','Cópiala']]){
 test('failed question save keeps the draft and uses no generation / '+lang,async t=>{
  const f=await setup(t,lang);f.fail='user';
  await type('draft text');await click(send);
  assert.equal(f.calls.length,0);assert.equal($('textarea').value,'draft text');
  assert.ok($('[role=alert]').textContent.includes(failed));
  assert.ok(!document.body.textContent.includes('do not display'));
 });
 test('late answer save failure keeps one visible answer and localized copy guidance / '+lang,async t=>{
  const f=await setup(t,lang);f.fail='assistant';
  await type('question');await act(async()=>{enter();enter()});
  assert.equal(f.calls.length,1);assert.equal(f.opens,1);
  assert.equal(f.calls[0][7],'A1');
  assert.deepEqual(f.openArgs,{text:'question',intent:'passage',language:lang==='WEB'?'en':'es'});
  assert.ok(document.body.textContent.includes(answer.answer_summary));
  assert.ok($('[role=alert]').textContent.includes(copy));
  assert.deepEqual(f.turns,[['A','A1','user'],['A','A1','assistant']]);
 });
}
test('an in-flight reply cannot enter another thread or clear its busy state',async t=>{
 const f=await setup(t),first=Promise.withResolvers(),second=Promise.withResolvers();
 f.pending=first.promise;await type('first');await click('Send');
 await click('Back');f.pending=second.promise;await type('second');await click('Send');
 await act(async()=>first.resolve());
 assert.ok(!document.body.textContent.includes(answer.answer_summary));
 await type('third');await act(async()=>enter());assert.equal(f.calls.length,2);
 await act(async()=>second.resolve());
 assert.deepEqual(f.turns,[['A','A1','user'],['A','A2','user'],['A','A1','assistant'],['A','A2','assistant']]);
 assert.equal($('textarea').value,'third');
});
test('opening another account clears draft and ignores delayed history',async t=>{
 const f=await setup(t),gate=Promise.withResolvers();f.loading=gate.promise;
 await type('private draft');await click('Chat History');
 await act(async()=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Private example')).click());
 await f.render('B');await act(async()=>gate.resolve());
 assert.equal($('textarea').value,'');
 assert.doesNotMatch(document.body.textContent,/Previous private|Private example/);
});
for(const action of ['Delete','Archive']){
 test('unconfirmed '+action+' keeps the current conversation and shows a warning',async t=>{
  await setup(t);await type('existing question');await click('Send');
  await click('Chat History');await click(action);
  assert.match($('[role=alert]').textContent,/confirm the change/);
  assert.ok(document.body.textContent.includes('existing question'));
  assert.equal(localStorage.getItem('solapath_active_ask_conv'),'A1');
 });
}

test('partial legacy answer metadata falls back to the saved text without a new request',async t=>{
 const f=await setup(t);
 f.readConversation=async()=>[{id:'msg',role:'assistant',body:'Original text',structured_payload:{answer_summary:'Partial metadata'}}];
 await click('Chat History');
 await act(async()=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Private example')).click());
 assert.match(document.body.textContent,/Original text/);
 assert.doesNotMatch(document.body.textContent,/Partial metadata/);
 assert.equal(f.calls.length,0);
});

test('a follow-up uses the existing chat and a denied save does not reserve another use',async t=>{
 const f=await setup(t);
 await type('first');await click('Send');
 f.fail='user';
 await type('unsaved follow-up');await act(async()=>enter());
 assert.equal(f.calls.length,1);assert.equal(f.opens,1);
 assert.equal($('textarea').value,'unsaved follow-up');
 assert.ok(document.body.textContent.includes(answer.answer_summary));
 f.fail=null;
 await act(async()=>enter());
 assert.equal(f.calls.length,2);assert.equal(f.opens,1);
 assert.equal(f.calls[1][3].length,2);
 assert.deepEqual(f.calls.map(args=>args[7]),['A1','A1']);
 assert.deepEqual(f.turns.at(-1),['A','A1','assistant']);
});

for(const [lang,send,warning] of [
 ['WEB','Send','This request may count toward your daily limit. Check Membership.'],
 ['RV1909','Enviar','La consulta podría contar para tu límite diario. Revisa Membresía.']
]){
 test('a missing reply keeps the question visible without a second send / '+lang,async t=>{
  const f=await setup(t,lang);
  f.answer=async(...args)=>{f.calls.push(args);throw Error(warning)};
  await type('saved question');await click(send);
  assert.equal(f.calls.length,1);
  assert.ok(document.body.textContent.includes('saved question'));
  assert.ok($('[role=alert]').textContent.includes(warning));
  assert.deepEqual(f.turns,[['A','A1','user']]);
  assert.equal($('textarea').value,'');
  assert.equal($('textarea').disabled,false);
  await act(async()=>enter());
  assert.equal(f.calls.length,1);
 });
}
