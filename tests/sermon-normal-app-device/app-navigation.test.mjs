// Rehearse the actual application routes offline before spending a Mac build.
import assert from 'node:assert/strict';
import {after, test} from 'node:test';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import 'fake-indexeddb/auto';
import { createInsightsFetch, failureMessage, recordingTitle, summary, transcript } from './insights-fixture.mjs';

const dom = new JSDOM('<div id="root"></div>', {url:'https://offline.invalid', pretendToBeVisual:true});
for (const key of ['window','document','navigator','HTMLElement','Element','Node','NodeFilter','MutationObserver','localStorage','sessionStorage','CustomEvent']) {
  Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
}
window.matchMedia = () => ({matches:false,addEventListener(){},removeEventListener(){}});
window.scrollTo = () => {};
HTMLElement.prototype.scrollIntoView = () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const {createElement,act} = await import('react');
const {createRoot} = await import('react-dom/client');
const require = createRequire(import.meta.url);
const nativeCalls = [];
const native = globalThis.__recoveryNative = {
  status:async()=>({state:'idle',elapsedMs:0,interrupted:false,startedAt:''}),
  inspectInterruptedRecording:async options=>{nativeCalls.push(options.fileName);return {state:'readable',durationMs:390000};},
  cleanupAbandonedOriginalAudioExports:async()=>{},
  stopPlayback:async()=>{},
  playbackStatus:async()=>({loaded:false,playing:false,positionMs:0,durationMs:390000}),
};
const bundle=await build({
  stdin:{contents:"export {default as App} from './src/App.tsx'; export {default as Provider} from './src/components/SermonRecordingProvider.tsx'; export * as store from './src/lib/sermonRecordingStore';",resolveDir:process.cwd()},
  tsconfig:'tsconfig.app.json',bundle:true,write:false,format:'esm',platform:'node',jsx:'automatic',
  define:{'import.meta.env.DEV':'false','import.meta.env.MODE':'"staging-recovery"','import.meta.env.VITE_SUPABASE_URL':'"https://offline.invalid"','import.meta.env.VITE_SUPABASE_ANON_KEY':'"synthetic"'},
  plugins:[{name:'offline-normal-routes',setup(b){
    b.onResolve({filter:/^(react(?:\/|$)|react-dom(?:\/|$)|lucide-react$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
    b.onResolve({filter:/^(?:@\/lib\/supabase|@supabase\/supabase-js)$/},()=>({path:resolve('tests/sermon-normal-app-device/services.mjs')}));
    b.onResolve({filter:/^@capacitor\/core$/},()=>({path:'core',namespace:'native-boundary'}));
    b.onLoad({filter:/.*/,namespace:'native-boundary'},()=>({contents:`
      export const Capacitor={getPlatform:()=> 'ios',isNativePlatform:()=>true,isPluginAvailable:()=>false,convertFileSrc:x=>x};
      export class WebPlugin{};
      export class CapacitorException extends Error{};
      export const CapacitorHttp={request:async()=>{throw Error('offline')}};
      export const registerPlugin=name=>name==='SermonRecorder'?globalThis.__recoveryNative:{
        addListener:async()=>({remove:async()=>{}}),getLaunchUrl:async()=>({}),getInfo:async()=>({version:'offline',build:'unsigned'})
      };
    `}));
  }}],
});
const scratch=await mkdtemp(resolve(tmpdir(),'solapath-normal-ui-'));
const compiled=resolve(scratch,'app.mjs');
await writeFile(compiled,bundle.outputFiles[0].text);
const {App,Provider,store}=await import(pathToFileURL(compiled).href);
const owner='6193edc1-4755-45af-97a4-01011ba076d1';
const completed='50000000-0000-4000-8000-000000000004';
const interrupted='50000000-0000-4000-8000-000000000005';
const host=document.getElementById('root');
let root;
after(async()=>{if(root)await act(async()=>root.unmount());dom.window.close();delete globalThis.__recoveryNative;await rm(scratch,{recursive:true});});
const find=(label,prefix=false)=>[...host.querySelectorAll('button')].find(b=>!b.disabled&&(prefix?b.textContent.trim().startsWith(label):b.textContent.trim()===label));
async function waitFor(check,label){
  const deadline=Date.now()+15000;
  while(Date.now()<deadline){
    if(check())return;
    await act(async()=>{await new Promise(r=>setTimeout(r,50));});
  }
  assert.fail('Missing '+label+'; UI: '+host.textContent.slice(0,500));
}
async function click(label,prefix=false){await waitFor(()=>find(label,prefix),label);await act(async()=>find(label,prefix).click());}

test('normal application retries Insights, reopens its saved result, and explicitly adopts the interrupted capture', {timeout:25000}, async t=>{
  const originalFetch = globalThis.fetch;
  globalThis.fetch = createInsightsFetch(originalFetch, () => true);
  t.after(() => { globalThis.fetch = originalFetch; });
  await store.finishSermonCapture(await store.beginSermonCapture(owner,completed),390000);
  await store.updateSermonRecordingDetails(completed,{title:recordingTitle,preacher:null,serviceName:null});
  await store.saveSermonTranscript({recordingId:completed,text:transcript,createdAt:new Date().toISOString()});
  await store.beginSermonCapture(owner,interrupted);
  root=createRoot(host);
  await act(async()=>root.render(createElement(Provider,null,createElement(App))));
  await click('Explore');
  await click('My Church',true);
  await click('Sermon Assistant',true);
  await click(recordingTitle,true);
  await click('Transcript ready',true);
  assert.ok(host.textContent.includes(transcript));
  await act(async()=>assert.equal((await store.listSermonRecordings(owner)).length,1,'List inspection must not adopt a capture'));
  await click('Generate Sermon Insights');
  await click('Continue & Generate');
  await waitFor(() => host.textContent.includes(failureMessage) && host.textContent.includes(transcript), 'transcript after failure');
  await click('Try Again');
  await waitFor(() => host.textContent.includes(summary), 'generated Insights');
  await act(async()=>host.querySelector('button[aria-label="Back"]').click());
  await act(async()=>host.querySelector('button[aria-label="Back"]').click());
  await act(async()=>host.querySelector('button[aria-label="Close"]').click());
  await click(recordingTitle,true);
  await click('Transcript ready',true);
  await click('View Sermon Insights');
  assert.ok(host.textContent.includes(summary));
  await act(async()=>host.querySelector('button[aria-label="Back"]').click());
  await act(async()=>host.querySelector('button[aria-label="Back"]').click());
  await act(async()=>host.querySelector('button[aria-label="Close"]').click());
  await click('Recover recording');
  await waitFor(()=>find('Save details')||host.querySelector('button[aria-label="Close"]'),'recovered detail');
  await act(async()=>assert.ok((await store.listSermonRecordings(owner)).some(row=>row.id===interrupted)));
  assert.ok(nativeCalls.length>0);
});
