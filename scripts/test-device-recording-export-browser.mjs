// Offline browser qualification of the shipping Privacy Center, IndexedDB
// reader, projection and real browser download. Auth is synthetic; this does
// not qualify native share sheets, iOS WebKit, hosted services or an iPhone.
// Host requirements: playwright-core and Chromium (or CHROMIUM_BIN). No profile reused.
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const {chromium} = createRequire(import.meta.url)('playwright-core');
const origin = 'https://device-export.invalid';
const required = ['src/screens/PrivacyCenterScreen.tsx', 'src/lib/deviceSermonExport.ts',
  'src/lib/sermonRecordingStore.ts', 'src/lib/dataExportFile.ts'];
const mocks = {
  '@/lib/supabase': 'export const supabase=globalThis.__exportApi;',
  '@/lib/i18n': 'export const useLanguage=()=>({language:globalThis.__deviceExport.language});',
  '@/lib/utils': 'export function vibrate(){}',
  '@/lib/privacyConfig': 'export function openPrivacyPolicy(){}',
  '@/lib/aiConsent': 'export function grantAiConsent(){} export function withdrawAiConsent(){} export function hasCurrentAiConsent(){return false}',
  '@/components/AIProcessingConsentDialog': 'export default ()=>null',
  '@/components/DeleteAllMemoriesDialog': 'export default ()=>null',
  '@/screens/AccountDeletionScreen': 'export default ()=>null',
};
const entry = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import Screen from './src/screens/PrivacyCenterScreen.tsx';
import * as store from './src/lib/sermonRecordingStore.ts';
const id=n=>'50000000-0000-4000-8000-'+String(n).padStart(12,'0');
const state=globalThis.__deviceExport;
const owner=id(11),peer=id(12),record=id(21),foreign=id(22),orphan=id(23),pending=id(24);
const stamp='2026-12-14T23:00:00Z';
const text='Saved owner transcript — texto guardado';
const listeners=new Set();
Object.assign(state,{owner,peer,record,foreign,pending,actor:owner,authChecks:0,waiting:false,dbVersion:store.SERMON_RECORDING_DB_VERSION});
globalThis.__exportApi.auth={
 getUser:async()=>{
  state.authChecks++;
  if(state.pauseAt===state.authChecks){state.waiting=true;await new Promise(resolve=>state.release=resolve);state.waiting=false;}
  return {data:{user:state.actor?{id:state.actor}:null},error:null};
 },
 onAuthStateChange:fn=>{listeners.add(fn);return{data:{subscription:{unsubscribe:()=>listeners.delete(fn)}}};},
};
state.change=actor=>{state.actor=actor;for(const fn of listeners)fn(actor?'SIGNED_IN':'SIGNED_OUT',actor?{user:{id:actor}}:null);};
state.store=store;
state.corrupt=async enabled=>store.saveSermonTranscript({recordingId:record,text:enabled?{private:'PRIVATE_BAD_VALUE'}:text,createdAt:stamp});
state.count=async()=>({owner:(await store.listSermonRecordings(owner)).length,peer:(await store.listSermonRecordings(peer)).length,
 pending:(await store.listSermonCaptureIntents(owner)).length});
state.ready=(async()=>{
 if(!(await store.getSermonRecording(record))){
  const a=await store.beginSermonCapture(owner,record),b=await store.beginSermonCapture(peer,foreign);
  await store.finishSermonCapture(a,390000);await store.finishSermonCapture(b,390000);
  await store.updateSermonRecordingDetails(record,{title:'Owner recording',preacher:null,serviceName:'Evening'});
  await store.saveSermonTranscript({recordingId:record,text,createdAt:stamp});
  await store.saveSermonTranscript({recordingId:foreign,text:'PEER_PRIVATE_TEXT',createdAt:stamp});
  // Seed a historical unbound row through IndexedDB. New shipping writers
  // reject such rows; export must still exclude leftovers from older versions.
  await new Promise((resolve,reject)=>{
   const request=indexedDB.open('solapath-sermon-assistant');request.onerror=()=>reject(request.error);
   request.onsuccess=()=>{const db=request.result,tx=db.transaction('transcripts','readwrite');
    tx.objectStore('transcripts').put({recordingId:orphan,text:'UNBOUND_PRIVATE_TEXT',createdAt:stamp});
    tx.oncomplete=()=>{db.close();resolve();};tx.onabort=tx.onerror=()=>{db.close();reject(tx.error);};};
  });
  await store.saveSermonInsights({recordingId:record,transcriptFingerprint:'PRIVATE_FINGERPRINT',language:'en',createdAt:stamp,
   insights:{summary:'Owner summary',mainPoints:[{title:'Point',summary:'Explain',secret:'PRIVATE_NESTED'}],
    scriptureReferences:[{reference:'John 1:1',context:'Context',confidence:'explicit'}],applicationTakeaways:['Apply'],
    reflectionQuestions:['Reflect'],limitations:[],generatedAt:stamp,modelVersion:'fixture'}});
  await store.beginSermonCapture(owner,pending);await store.beginSermonCapture(peer,id(25));
 }
 state.root=createRoot(document.getElementById('root'));
 state.root.render(React.createElement(Screen,{profile:{id:owner},onBack(){state.root.unmount();}}));
 return true;
})();
`;
const bundle = await build({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,write:false,
  metafile:true,format:'esm',platform:'browser',jsx:'automatic',tsconfig:'tsconfig.app.json',
  define:{'process.env.NODE_ENV':'"production"','import.meta.env.VITE_SUPABASE_URL':'"https://device-export.invalid"',
    'import.meta.env.VITE_SUPABASE_ANON_KEY':'"synthetic"'},
  plugins:[{name:'synthetic-auth-and-unrelated-screens',setup(b){
    b.onResolve({filter:/^@\//},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'fixture'}:undefined);
    b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:mocks[a.path]}));
  }}]});
for (const file of required) assert.ok(Object.hasOwn(bundle.metafile.inputs,file), 'Missing shipping module '+file);
assert.ok(!Object.keys(bundle.metafile.inputs).some(x=>/fake-indexeddb|jsdom|@supabase/.test(x)));
const source = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
if(process.env.DEVICE_EXPORT_BROWSER_REPORT)writeFileSync(process.env.DEVICE_EXPORT_BROWSER_REPORT,
  JSON.stringify({schemaVersion:1,status:'IN_PROGRESS',sourceCommit:source})+'\n');
const code = bundle.outputFiles[0].text;
const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>';
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_BIN,headless:true,
  args:process.env.CHROMIUM_ARGS ? JSON.parse(process.env.CHROMIUM_ARGS) : []});
const passed=[];
let databaseVersion;
try {
  for (const language of ['en','es']) {
    const es=language==='es';
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,
      acceptDownloads:true,serviceWorkers:'block'});
    const unexpected=[],errors=[],downloads=[];
    try {
      await context.route('**/*',async route=>{
        const request=route.request(),url=new URL(request.url());
        if(url.origin!==origin||request.method()!=='GET'||!['/','/fixture.js'].includes(url.pathname)){
          unexpected.push(request.method()+' '+url.origin+url.pathname);return route.abort();
        }
        return route.fulfill({status:200,contentType:url.pathname==='/'?'text/html':'text/javascript',
          body:url.pathname==='/'?html:code});
      });
      const page=await context.newPage();page.setDefaultTimeout(15000);
      page.on('pageerror',error=>errors.push(error.message));
      page.on('download',download=>downloads.push(download));
      await page.addInitScript(language=>{
        globalThis.__deviceExport={language};globalThis.__exportApi={};
        const block=()=>{throw Error('External access disabled in offline export fixture');};
        window.fetch=block;window.XMLHttpRequest=block;window.WebSocket=block;window.EventSource=block;
      },language);
      const button=name=>page.getByRole('button',{name,exact:true});
      const action=()=>button(es?'Exportar texto de grabaciones':'Export recording text');
      async function open(){
        await page.evaluate(()=>globalThis.__deviceExport.ready);
        await page.getByRole('button',{name:new RegExp('^'+(es?'Descargar mis datos':'Download My Data'))}).click();
        await action().waitFor();
      }
      async function verifyDownload({insights=true}={}){
        const [download]=await Promise.all([page.waitForEvent('download'),action().click()]);
        const bytes=readFileSync(await download.path()),payload=JSON.parse(bytes.toString('utf8'));
        assert.match(download.suggestedFilename(),/^solapath-data-export-\d{4}-\d{2}-\d{2}-[0-9a-f]{32}\.json$/);
        assert.deepEqual(payload.export_manifest,{schema_version:1,scope:'owner_recording_text_this_device_only',
          original_audio_included:false,other_devices_included:false,snapshot:'single_indexeddb_transaction',recording_count:1,pending_capture_count:1});
        assert.equal(payload.recordings.length,1);assert.equal(payload.recordings[0].title,'Owner recording');
        assert.equal(payload.recordings[0].transcript.text,'Saved owner transcript — texto guardado');
        if(insights)assert.equal(payload.recordings[0].insights.summary,'Owner summary');
        else assert.equal(payload.recordings[0].insights,null,'replacing transcript invalidates old insights');
        assert.equal(payload.pending_captures.length,1);
        assert.doesNotMatch(bytes.toString(),/PEER_PRIVATE|UNBOUND_PRIVATE|PRIVATE_FINGERPRINT|PRIVATE_NESTED|\.m4a|fileName|profileId/);
        assert.deepEqual(await page.evaluate(()=>globalThis.__deviceExport.count()),{owner:1,peer:1,pending:1});
        await download.delete();return payload;
      }
      await page.goto(origin);await open();
      databaseVersion=await page.evaluate(()=>globalThis.__deviceExport.dbVersion);
      assert.ok([4,5].includes(databaseVersion),'explicitly reviewed store schema');
      assert.match(await page.locator('body').innerText(),es?/No incluye archivos de audio originales/:/Original audio, other devices/);
      const first=await verifyDownload();passed.push(language+': real owner-only JSON download');
      await page.reload();await open();const second=await verifyDownload();
      assert.deepEqual(second.recordings,first.recordings);assert.deepEqual(second.pending_captures,first.pending_captures);
      passed.push(language+': real IndexedDB survives page reload');

      await page.evaluate(()=>globalThis.__deviceExport.corrupt(true));
      const beforeMalformed=downloads.length;await action().click();
      await page.getByRole('alert').waitFor();assert.equal(downloads.length,beforeMalformed);
      assert.doesNotMatch(await page.locator('body').innerText(),/PRIVATE_BAD_VALUE/);
      await page.evaluate(()=>globalThis.__deviceExport.corrupt(false));await verifyDownload({insights:false});
      assert.equal(await page.getByRole('alert').count(),0);passed.push(language+': invalid text blocks partial file and explicit retry succeeds');

      for (const mode of ['navigation','account_switch','signout']) {
        await page.evaluate(()=>{const s=globalThis.__deviceExport;s.pauseAt=s.authChecks+2;});
        const before=downloads.length;await action().click();await page.waitForFunction(()=>globalThis.__deviceExport.waiting);
        if(mode==='navigation')await button(es?'Volver':'Back').click();
        else await page.evaluate(mode=>{const s=globalThis.__deviceExport;s.change(mode==='signout'?null:s.peer);},mode);
        await page.evaluate(()=>globalThis.__deviceExport.release());
        if(mode==='navigation')await open();
        await page.waitForFunction(()=>!globalThis.__deviceExport.waiting);
        await page.waitForFunction(()=>![...document.querySelectorAll('button')].some(b=>/Preparing device export|Preparando exportación del dispositivo/.test(b.textContent)));
        // Drain completed UI/download tasks rather than relying on a timer.
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(downloads.length,before);passed.push(language+': '+mode+' cancels pending export');
        if(mode!=='navigation')await page.evaluate(()=>{const s=globalThis.__deviceExport;s.change(s.owner);});
      }
      if(databaseVersion===5){
        await page.evaluate(()=>{const s=globalThis.__deviceExport;return s.store.beginSermonDeletion(s.peer,s.foreign,'recording');});
        await verifyDownload({insights:false});
        assert.equal(await page.evaluate(async()=>{const s=globalThis.__deviceExport;return Boolean(await s.store.getSermonRecording(s.foreign));}),true);
        passed.push(language+': peer deletion does not block owner export or remove peer metadata');
        await page.evaluate(()=>{const s=globalThis.__deviceExport;return s.store.beginSermonDeletion(s.owner,s.record,'recording');});
        const before=downloads.length;
        for(const reload of [false,true]){
          if(reload){await page.reload();await open();}
          await action().click();await page.getByRole('alert').waitFor();
          assert.equal(downloads.length,before);
          const saved=await page.evaluate(async()=>{const s=globalThis.__deviceExport;return{
            ownerPending:(await s.store.listSermonDeletions(s.owner)).length,
            peerPending:(await s.store.listSermonDeletions(s.peer)).length,
            text:(await s.store.getSermonTranscript(s.record)).text};});
          assert.deepEqual(saved,{ownerPending:1,peerPending:1,text:'Saved owner transcript — texto guardado'});
        }
        passed.push(language+': own unfinished deletion blocks export after reload and preserves saved text');
      }
      assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    } finally { await context.close(); }
  }
  const report={schemaVersion:1,status:'PASS',sourceCommit:source,browser:browser.version(),platform:'Linux Chromium',
    passedCases:passed,databaseVersion,actualIndexedDB:true,actualBrowserDownloads:true,syntheticAuth:true,realProviderCalls:0,
    nativeShareQualified:false,iosQualified:false,physicalDeviceQualified:false,
    shippingModuleHashes:Object.fromEntries(required.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]))};
  if(process.env.DEVICE_EXPORT_BROWSER_REPORT)writeFileSync(process.env.DEVICE_EXPORT_BROWSER_REPORT,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
} finally { await browser.close(); }
