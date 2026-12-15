// Exercise the actual screen, consent panel and translations; device/storage boundaries are offline fakes.
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<div id="root"></div>',{url:'https://offline.invalid'});
for(const key of ['window','document','HTMLElement','Node','NodeFilter','MutationObserver','localStorage'])
 Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {createElement:h,act}=await import('react');
const {createRoot}=await import('react-dom/client');
const require=createRequire(import.meta.url);
const mocks={
 '@/lib/utils':`export const vibrate=()=>{};export const formatDate=()=>'';export const formatDuration=()=>'';`,
 '@/components/States':`import {createElement as h} from 'react';export const ErrorState=({message})=>h('p',{role:'alert'},message);export const LoadingState=({message})=>h('p',null,message);`,
 '@/components/sermon/SermonPlaybackPanel':`import {createElement as h} from 'react';export default ({meta})=>h('p',{'data-playback':meta.id},meta.fileName);`,
 '@/hooks/useSermonInsights':`export const useSermonInsights=()=>({});`,
 '@/hooks/useSermonTranscription':`export const useSermonTranscription=(...args)=>{globalThis.__detail.scopes.push(args);return globalThis.__detail.transcription;};`,
 '@/lib/sermonRecordingStore':`export const getSermonRecording=(...a)=>globalThis.__detail.read(...a);export const updateSermonRecordingDetails=async()=>{};export const listSermonDeletions=async()=>[];export const listSermonCaptureIntents=async()=>[];export const beginSermonDeletion=async(owner,id,kind)=>({profileId:owner,id,kind,fileName:id+'.m4a',remoteClosed:globalThis.__detail.remoteClosed===true});export const markSermonDeletionRemoteClosed=async()=>{globalThis.__detail.remoteClosed=true};export const completeSermonDeletion=(intent)=>globalThis.__detail.remove(intent.id);`,
 '@/lib/supabase':`export const supabase={auth:{getSession:async()=>({data:{session:{user:{id:globalThis.__detail.actor}}}})}};`,
 '@/lib/transcriptionRecovery':`export const recoverRecording=async()=>true;`,
 '@/lib/sermonTranscription':`export const discardServerTranscript=(...a)=>globalThis.__detail.discard(...a);export const hasTranscriptionConsent=()=>globalThis.__detail.consented;export const grantTranscriptionConsent=(id)=>{globalThis.__detail.consented=true;globalThis.__detail.consentOwners.push(id);};`,
 '@/lib/originalAudioExport':`export class OriginalAudioExportError extends Error {constructor(code){super(code);this.code=code}};export const shareOriginalAudio=(...args)=>globalThis.__detail.shareAudio(...args);`,
 '@/lib/sermonRecorderNative':`export const isSermonRecorderAvailable=()=>true;export const sermonRecorderNative={deleteRecording:(args)=>globalThis.__detail.deleteAudio(args)};`,
 '@/screens/SermonTranscriptScreen':`import {createElement as h} from 'react';export default ({meta})=>h('p',null,'Transcript for '+meta.id);`,
 '@/screens/SermonInsightsScreen':`export default ()=>null;`,
 '@/screens/SermonStudyScreen':`export default ()=>null;`,
};
const bundle=await build({stdin:{contents:"export {default as Screen} from './src/screens/SermonRecordingDetailScreen.tsx';export {default as Panel} from './src/components/sermon/SermonTranscriptionPanel.tsx';export {LanguageProvider} from './src/lib/i18n.tsx';",resolveDir:process.cwd()},tsconfig:'tsconfig.app.json',bundle:true,write:false,format:'esm',platform:'node',jsx:'automatic',plugins:[{name:'offline-detail',setup(b){
 b.onResolve({filter:/^(react(?:\/|$)|lucide-react$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
 b.onResolve({filter:/^@\//},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'fixture'}:undefined);
 b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:mocks[a.path]}));
}}]});
const {Screen,Panel,LanguageProvider}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const later=()=>Promise.withResolvers();
const record=(id='a',owner='owner-a')=>({meta:{id,profileId:owner,title:'Private '+id,fileName:id+'.m4a',durationMs:390000,startedAt:'2026-12-14T20:00:00Z'},legacyBlob:null});
const cleanupError='Temporary transcription cleanup is incomplete. Your original recording is safe. Please retry cleanup.';
async function fixture(t,{language='en',read=async id=>record(id)}={}){
 localStorage.clear();localStorage.setItem('solapath_ui_language',language);
 const state={scopes:[],reads:[],events:[],done:0,opened:0,starts:0,cancels:0,consented:false,consentOwners:[],
  async read(id){this.reads.push(id);return read(id);},
  async discard(id,owner){this.events.push(['remote',id,owner]);},
  async shareAudio(owner,id,signal){this.events.push(["share",owner,id,signal.aborted]);return "completed";},
  async deleteAudio({fileName}){this.events.push(['audio',fileName]);},async remove(id){this.events.push(['metadata',id]);}};
 state.transcription={loaded:true,status:'idle',progress:null,error:null,transcript:null,canRetry:false,
  async start(){state.starts++;},async retry(){state.starts++;},async cancel(){state.cancels++;state.events.push(['cancel']);},async removeTranscript(){}};
 globalThis.__detail=state;
 const host=document.getElementById('root'),root=createRoot(host);
 t.after(async()=>act(async()=>root.unmount()));
 const render=async(id='a',owner='owner-a')=>{state.actor=owner;return act(async()=>root.render(h(LanguageProvider,null,h(Screen,{recordingId:id,fresh:false,interrupted:false,profile:owner?{id:owner}:null,onDone:()=>state.done++,onOpenBible(){},onContinueInAsk(){},onViewSharedDiscussion(){},onOpenFamilyDiscussion(){}}))));};
 const panel=async()=>act(async()=>root.render(h(LanguageProvider,null,h(Panel,{meta:record().meta,transcription:state.transcription,onOpenTranscript:()=>state.opened++}))));
 const click=async text=>{const button=[...host.querySelectorAll('button')].find(b=>text instanceof RegExp?text.test(b.textContent):b.textContent.trim()===text);assert.ok(button,'button '+text);await act(async()=>button.click());};
 const confirmDelete=async()=>{await click('Delete');const button=host.querySelector('[role=dialog] button');assert.ok(button);await act(async()=>button.click());};
 return {state,host,render,panel,click,confirmDelete};
}
after(()=>dom.window.close());
test('signed-out detail cannot read recordings or expose playback',async t=>{
 const f=await fixture(t);await f.render('a',null);assert.deepEqual(f.state.reads,[]);assert.equal(f.host.querySelector('[data-playback]'),null);assert.match(f.host.textContent,/sign in again/);
});
for(const bad of [record('a','peer'),record('a',null),record('other')])test('foreign, unowned or mismatched metadata is refused: '+JSON.stringify(bad.meta.profileId)+'/'+bad.meta.id,async t=>{
 const f=await fixture(t,{read:async()=>bad});await f.render();assert.equal(f.host.querySelector('[data-playback]'),null);assert.ok(f.host.querySelector('[role=alert]'));assert.ok(f.state.scopes.every(args=>args[2]===null));assert.ok(!f.host.textContent.includes('Private'));
});
test('switching recording clears the previous transcript view and ignores its delayed metadata',async t=>{
 const b=later();const f=await fixture(t,{read:id=>id==='b'?b.promise:Promise.resolve(record(id))});
 f.state.transcription.transcript={text:'own transcript',createdAt:'2026-12-14'};
 await f.render();assert.deepEqual(f.state.scopes.at(-1),['a','a.m4a','owner-a']);await f.click(/^Transcript ready/);assert.match(f.host.textContent,/Transcript for a/);
 await f.render('b');assert.ok(!f.host.textContent.includes('Transcript for a'));await f.render('c');
 await act(async()=>b.resolve(record('b')));assert.match(f.host.textContent,/Private c/);assert.ok(!f.host.textContent.includes('Private b'));
});
test('switching account and signing out cannot reuse the previous recording metadata',async t=>{
 const late=later();const f=await fixture(t,{read:()=>late.promise});await f.render();await f.render('a','owner-b');await f.render('a',null);
 await act(async()=>late.resolve(record()));assert.ok(!f.host.textContent.includes('Private a'));assert.equal(f.host.querySelector('[data-playback]'),null);
});
test('recording deletion waits for cancellation and server closure before removing original audio',async t=>{
 const f=await fixture(t);f.state.transcription.status='failed';await f.render();await f.confirmDelete();
 assert.deepEqual(f.state.events,[['cancel'],['remote','a','owner-a'],['audio','a.m4a'],['metadata','a']]);assert.equal(f.state.done,1);
});
for(const phase of ['cancel','remote'])test('failed '+phase+' cleanup leaves the original recording available',async t=>{
 const f=await fixture(t);if(phase==='cancel'){f.state.transcription.status='cleanup_failed';f.state.transcription.cancel=async()=>{throw Error('incomplete');};}else f.state.discard=async()=>{throw Error('offline');};
 await f.render();await f.confirmDelete();assert.deepEqual(f.state.events,[]);assert.equal(f.state.done,0);assert.ok(f.host.querySelector('[data-playback]'));assert.match(f.host.textContent,/could not be deleted/);
});
test('changing account during deletion stops before original audio removal and navigation',async t=>{
 const f=await fixture(t),pending=later();f.state.discard=()=>pending.promise;await f.render();await f.confirmDelete();await f.render('a','owner-b');await act(async()=>pending.resolve());assert.deepEqual(f.state.events,[]);assert.equal(f.state.done,0);
});
for(const language of ['en','es']){
 test(language+' cleanup failure offers only cleanup retry and preserves original-recording guidance',async t=>{
  const f=await fixture(t,{language});Object.assign(f.state.transcription,{status:'cleanup_failed',error:cleanupError,cancel:async()=>{f.state.cancels++;throw Error('offline');}});await f.panel();
  const label=language==='es'?'Reintentar limpieza':'Retry cleanup';assert.match(f.host.textContent,language==='es'?/Tu grabación original está a salvo/:/Your original recording is safe/);
  assert.deepEqual([...f.host.querySelectorAll('button')].map(b=>b.textContent),[label]);await f.click(label);assert.equal(f.state.cancels,1);assert.equal(f.state.starts,0);
 });
 test(language+' consent requires explicit confirmation before starting transcription',async t=>{
  const f=await fixture(t,{language});await f.panel();await f.click(language==='es'?'Transcribir sermón':'Transcribe Sermon');assert.equal(f.state.starts,0);assert.ok(f.host.querySelector('[role=dialog]'));
  await f.click(language==='es'?'Continuar y transcribir':'Continue & Transcribe');assert.equal(f.state.starts,1);assert.deepEqual(f.state.consentOwners,['owner-a']);
 });
}

for(const language of ['en','es'])test(language+' completed transcript remains accessible while cleanup is incomplete',async t=>{
 const f=await fixture(t,{language});Object.assign(f.state.transcription,{status:'cleanup_failed',error:'Your transcript is saved. Temporary audio cleanup is incomplete. Retry cleanup without transcribing again.',transcript:{recordingId:'a',text:'saved text',createdAt:'2026-12-14'}});
 await f.panel();assert.match(f.host.textContent,language==='es'?/Tu transcripción está guardada/:/Your transcript is saved/);
 const ready=[...f.host.querySelectorAll('button')].find(b=>/Transcript ready|Transcripción lista/.test(b.textContent));assert.ok(ready);
 await act(async()=>ready.click());assert.equal(f.state.opened,1);assert.equal(f.state.starts,0);
 await f.click(language==='es'?'Reintentar limpieza':'Retry cleanup');assert.equal(f.state.cancels,1);assert.equal(f.state.starts,0);
});
for(const language of ['en','es'])test(language+' audio export requires explicit selection and confirmation',async t=>{
 const f=await fixture(t,{language});await f.render();
 await f.click(language==='es'?'Exportar audio original':'Export original audio');
 assert.deepEqual(f.state.events,[]);assert.match(f.host.textContent,/250 MiB/);
 await f.click(language==='es'?'Compartir audio':'Share audio');
 assert.deepEqual(f.state.events,[['share','owner-a','a',false]]);
});
test('leaving selected recording aborts pending export without reopening another owner detail',async t=>{
 const f=await fixture(t),pending=later();let signal;
 f.state.shareAudio=async(_owner,_id,s)=>{signal=s;await pending.promise;return 'completed'};
 await f.render();await f.click('Export original audio');await f.click('Share audio');
 assert.equal(signal.aborted,false);
 await f.render('a','owner-b');assert.equal(signal.aborted,true);
 await act(async()=>pending.resolve());assert.equal(f.host.querySelector('[role=dialog]'),null);
});
