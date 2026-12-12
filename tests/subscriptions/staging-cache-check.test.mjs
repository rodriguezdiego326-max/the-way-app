import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {cacheModel,verifyCacheObservation} from '../../scripts/check-staging-cache-check-file.mjs';
const {CacheCheck,parseJournal}=await cacheModel();
const source='a'.repeat(40),base=Date.now();
function fixture(){
 const s={raw:null,exports:0,cacheControl:false,documentControl:false,report:null,time:base,ids:0,plants:0,pauses:0,native:true,app:{id:'com.rfgforge.solapath.staging',version:'0.3.1',build:'300'}};
 const port={nativeIos:()=>s.native,appInfo:async()=>s.app,load:()=>s.raw,store:v=>{s.raw=v;},clear:()=>{s.raw=null;},
  plant:async()=>{s.plants++;if(s.exports!==0)throw Error('existing');s.exports=2;s.cacheControl=true;s.documentControl=true;},
  seedCount:async()=>s.exports,observe:async()=>({exports:s.exports,cacheControl:s.cacheControl,documentControl:s.documentControl}),
  discard:async()=>{s.exports=0;s.cacheControl=false;s.documentControl=false;},invalidate:async()=>{s.cacheControl=false;},
  saveReport:async r=>{s.report=r;},now:()=>new Date(s.time++).toISOString(),randomId:()=>String(++s.ids).padStart(32,'0'),pause:async()=>{s.pauses++;}};
 return {s,port,check:new CacheCheck(port,source)};
}
async function foreground(f){await f.check.initialize();await f.check.arm('foreground');await f.check.appState(false);f.s.exports=0;await f.check.appState(true);assert.equal(f.check.snapshot().phase,'foreground_pass');}
async function complete(){const f=fixture();await foreground(f);await f.check.arm('relaunch');await f.check.appState(false);f.s.exports=0;f.check=new CacheCheck(f.port,source);await f.check.initialize();assert.equal(f.check.snapshot().phase,'complete');await f.check.save();return f;}

test('resume and a different WebView launch produce a bounded observation without invoking cleanup',async()=>{
 const f=await complete();const r=f.s.report;
 assert.deepEqual(r.observations.map(o=>[o.kind,o.before,o.after,o.sameWebView,o.backgroundObserved]),[['foreground',2,0,true,true],['relaunch',2,0,false,false]]);
 assert.equal(r.diagnosticInvokedCleanup,false);assert.equal(r.accountDataIncluded,false);
 const result=await verifyCacheObservation(JSON.stringify(r,null,2),{sourceCommit:source,build:'300',now:f.s.time});
 assert.equal(result.status,'NATIVE_CACHE_OBSERVATION_CONSISTENT');assert.equal(result.fullA17Pass,false);
});
test('web and Android-like contexts cannot seed or qualify native checks',async()=>{const f=fixture();f.s.native=false;await f.check.initialize();await f.check.arm('foreground');assert.equal(f.check.snapshot().phase,'unsupported');assert.equal(f.s.plants,0);});
test('production bundle and malformed app identity are blocked',async()=>{for(const change of [a=>a.id='com.rfgforge.solapath',a=>a.build='unknown',a=>a.version='9']){const f=fixture();change(f.s.app);await f.check.initialize();assert.equal(f.check.snapshot().phase,'failed');assert.equal(f.s.plants,0);}});
test('duplicate initialization and overlapping arm actions only plant once',async()=>{const f=fixture();await Promise.all([f.check.initialize(),f.check.initialize()]);await Promise.all([f.check.arm('foreground'),f.check.arm('foreground')]);assert.equal(f.s.plants,1);});
test('relaunch cannot be armed before a successful foreground observation',async()=>{const f=fixture();await f.check.arm('relaunch');assert.equal(f.s.plants,0);await f.check.save();assert.equal(f.s.report,null);});
test('foreground activation without a preceding background event invalidates the attempt',async()=>{const f=fixture();await f.check.arm('foreground');f.s.exports=0;await f.check.appState(true);assert.equal(f.check.snapshot().phase,'failed');await f.check.appState(false);await f.check.appState(true);assert.equal(f.check.snapshot().phase,'failed');});
test('a lifecycle transition during file preparation cannot be credited later',async()=>{const f=fixture(),plant=f.port.plant;f.port.plant=async(...args)=>{await plant(...args);await f.check.appState(false);};await f.check.arm('foreground');assert.equal(f.check.snapshot().phase,'failed');assert.equal(JSON.parse(f.s.raw).pending,null);assert.equal(f.s.cacheControl,false);});
test('an active event alone invalidates a pending same-WebView restart',async()=>{const f=fixture();await foreground(f);await f.check.arm('relaunch');f.s.exports=0;await f.check.appState(true);assert.equal(f.check.snapshot().phase,'failed');f.check=new CacheCheck(f.port,source);await f.check.initialize();assert.notEqual(f.check.snapshot().phase,'complete');});
test('observer cannot delete files to manufacture its own success',async()=>{const f=fixture();await f.check.arm('foreground');await f.check.appState(false);await f.check.appState(true);assert.equal(f.s.exports,2);assert.equal(f.s.pauses,20);assert.equal(f.check.snapshot().phase,'failed');assert.equal(f.s.report,null);});
for(const key of ['cacheControl','documentControl'])test('missing '+key+' rejects a cache purge masquerading as targeted cleanup',async()=>{const f=fixture();await f.check.arm('foreground');await f.check.appState(false);f.s.exports=0;f.s[key]=false;await f.check.appState(true);assert.equal(f.check.snapshot().phase,'failed');});
test('process restart cannot satisfy the same-WebView foreground case',async()=>{const f=fixture();await f.check.arm('foreground');f.s.exports=0;f.check=new CacheCheck(f.port,source);await f.check.initialize();assert.equal(f.check.snapshot().phase,'failed');});
test('resume without termination cannot satisfy relaunch, even after a later restart',async()=>{const f=fixture();await foreground(f);await f.check.arm('relaunch');await f.check.appState(false);f.s.exports=0;await f.check.appState(true);assert.equal(f.check.snapshot().phase,'failed');f.check=new CacheCheck(f.port,source);await f.check.initialize();assert.notEqual(f.check.snapshot().phase,'complete');});
test('partial preparation and pre-existing export files cannot count as armed',async()=>{for(const partial of [false,true]){const f=fixture();if(partial)f.port.plant=async()=>{f.s.exports=1;throw Error('PRIVATE');};else f.s.exports=1;await f.check.arm('foreground');assert.equal(f.check.snapshot().phase,'failed');assert.equal(f.s.exports,1);assert.equal(f.s.report,null);}});
test('journal write failure blocks preparation without exposing an error payload',async()=>{const f=fixture();f.port.store=()=>{throw Error('PRIVATE_PASSWORD');};await f.check.arm('foreground');assert.equal(f.s.plants,0);assert.equal(f.check.snapshot().phase,'failed');assert.ok(!JSON.stringify(f.check.snapshot()).includes('PRIVATE'));});
test('stale journal, source changes and build changes cannot inherit a pass',async()=>{for(const change of [f=>f.s.time+=86400001,f=>f.s.raw=f.s.raw.replace(source,'b'.repeat(40)),f=>f.s.app={...f.s.app,build:'301'}]){const f=await complete();change(f);f.check=new CacheCheck(f.port,source);await f.check.initialize();assert.equal(f.check.snapshot().phase,'failed');}});
test('malformed or extra-field journal never seeds a file or inherits completion',async()=>{const f=fixture();f.s.raw='{"private":"SENTINEL"}';await f.check.initialize();assert.equal(f.check.snapshot().phase,'failed');assert.equal(f.s.plants,0);await f.check.reset();assert.equal(f.check.snapshot().phase,'ready');});
test('failed reset stays failed and cannot silently enable a new test',async()=>{const f=fixture();await f.check.arm('foreground');f.port.discard=async()=>{throw Error('private');};await f.check.reset();assert.equal(f.check.snapshot().phase,'failed');});
test('completed receipt is rechecked before sharing and reset removes only fixture state',async()=>{const f=await complete();f.s.report=null;f.s.documentControl=false;await f.check.save();assert.equal(f.s.report,null);assert.equal(f.check.snapshot().phase,'failed');await f.check.reset();assert.equal(f.s.raw,null);assert.equal(f.check.snapshot().phase,'ready');});
test('failure to register native lifecycle observation blocks the check',async()=>{const f=fixture();await f.check.initialize();await f.check.unavailable();assert.equal(f.check.snapshot().phase,'failed');});
for(const [name,change] of [
 ['extra private field',r=>r.token='PRIVATE_CANARY'],['wrong build',r=>r.app.build='299'],['wrong source',r=>r.sourceCommit='b'.repeat(40)],
 ['one case',r=>r.observations.pop()],['leftover export',r=>r.observations[0].after=1],['unverified setup',r=>r.observations[0].before=0],
 ['wrong process',r=>r.observations[1].sameWebView=true],['missing background',r=>r.observations[0].backgroundObserved=false],
 ['wrong order',r=>r.observations.reverse()],['missing control',r=>r.observations[1].documentControlPreserved=false],
 ['self cleanup',r=>r.diagnosticInvokedCleanup=true],['fabricated release pass',r=>r.fullA17Pass=true],['false attestation',r=>r.cryptographicDeviceAttestation=true],
 ['backward time',r=>r.observations[1].observedAt=r.startedAt],['future time',r=>r.savedAt='2099-01-01T00:00:00.000Z'],
])test('returned-file checker rejects '+name,async()=>{const f=await complete();change(f.s.report);await assert.rejects(()=>verifyCacheObservation(JSON.stringify(f.s.report,null,2),{sourceCommit:source,build:'300',now:f.s.time}),e=>e.message==='staging_cache_observation_invalid');});
test('noncanonical and duplicate-key reports cannot pass',async()=>{const f=await complete();const raw=JSON.stringify(f.s.report,null,2);for(const bad of [raw+'\n',JSON.stringify(f.s.report),raw.replace('"schemaVersion": 1','"schemaVersion": 0, "schemaVersion": 1')])await assert.rejects(()=>verifyCacheObservation(bad,{sourceCommit:source,build:'300',now:f.s.time}));});
test('raw journal parser rejects arbitrary paths and extra pending fields',async()=>{const f=fixture();await f.check.arm('foreground');const j=JSON.parse(f.s.raw);j.pending.path='../private';assert.throws(()=>parseJournal(JSON.stringify(j),source,f.s.app,f.port.now()));});

async function adapter(){
 const s=globalThis.__nativeCacheCheck={files:new Map(),calls:[],shareError:null,deleteError:null,appId:'com.rfgforge.solapath.staging'};
 const mocks={
  '@capacitor/core':'export const Capacitor={isNativePlatform:()=>true,getPlatform:()=>"ios"};',
  '@capacitor/app':'export const App={getInfo:async()=>({id:globalThis.__nativeCacheCheck.appId,version:"0.3.1",build:"300"})};',
  '@capacitor/share':'export const Share={share:async()=>{const s=globalThis.__nativeCacheCheck;s.calls.push(["share"]);if(s.shareError)throw s.shareError;}};',
  '@capacitor/filesystem':`const s=globalThis.__nativeCacheCheck;export const Directory={Cache:'CACHE',Documents:'DOCUMENTS'};export const Encoding={UTF8:'utf8'};
   const key=o=>o.directory+'/'+o.path;const missing=()=>Object.assign(Error('PRIVATE'),{code:'OS-PLUG-FILE-0008'});
   export const Filesystem={readdir:async o=>{s.calls.push(['list',o]);return {files:[...s.files.keys()].filter(k=>k.startsWith(o.directory+'/')).map(k=>({name:k.slice(o.directory.length+1),type:'file'}))};},
   readFile:async o=>{s.calls.push(['read',o]);if(!s.files.has(key(o)))throw missing();return {data:s.files.get(key(o))};},
   writeFile:async o=>{s.calls.push(['write',o]);s.files.set(key(o),o.data);return {uri:'file://'+key(o)};},
   deleteFile:async o=>{s.calls.push(['delete',o]);if(s.deleteError)throw s.deleteError;if(!s.files.delete(key(o)))throw missing();}};`,
 };
 const b=await build({entryPoints:['src/stagingExport/cacheCheckNative.ts'],bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'native-boundaries',setup(p){p.onResolve({filter:/^@capacitor\//},a=>({path:a.path,namespace:'mock'}));p.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path]}));}}]});
 const {nativeCachePort:port}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64')+'#'+Math.random());
 return {s,port};
}
test('native adapter measures exact root export files and preserves its controls',async()=>{const {s,port}=await adapter();const id='1'.repeat(32);s.files.set('CACHE/unrelated.txt','PRIVATE_UNRELATED');s.files.set('CACHE/nested/solapath-data-export-2026-12-12.json','PRIVATE_NESTED');await port.plant(id,'2026-12-12');assert.equal(await port.seedCount(id,'2026-12-12'),2);const before=[...s.files];await port.observe(id);assert.deepEqual([...s.files],before);assert.ok(!s.calls.filter(c=>c[0]==='read').some(c=>c[1].path.includes('unrelated')||c[1].path.includes('nested')));await port.discard(id,'2026-12-12');assert.equal(s.files.size,2);});
test('native adapter will not overwrite a pre-existing account export',async()=>{const {s,port}=await adapter();s.files.set('CACHE/solapath-data-export-2026-12-12.json','PRIVATE_ACCOUNT');await assert.rejects(()=>port.plant('1'.repeat(32),'2026-12-12'));assert.equal(s.files.size,1);assert.ok(!s.calls.some(c=>c[0]==='write'||c[0]==='delete'||c[0]==='read'));});
test('native adapter refuses to overwrite an unexpected control file',async()=>{const {s,port}=await adapter();const id='1'.repeat(32),path='CACHE/solapath-cache-check-preserved-'+id+'.txt';s.files.set(path,'UNEXPECTED');await assert.rejects(()=>port.plant(id,'2026-12-12'));assert.equal(s.files.get(path),'UNEXPECTED');assert.equal(s.files.size,1);});
test('reset refuses to delete changed marker contents or accept path injection',async()=>{const {s,port}=await adapter();const id='1'.repeat(32);await port.plant(id,'2026-12-12');const key=[...s.files.keys()].find(k=>k.includes('solapath-data-export'));s.files.set(key,'UNEXPECTED');await assert.rejects(()=>port.discard(id,'2026-12-12'));assert.equal(s.files.get(key),'UNEXPECTED');await assert.rejects(()=>port.plant('../outside','2026-12-12'));});
for(const error of [null,Error('Share canceled'),Error('Share cancelled'),Error('PRIVATE_SHARE_ERROR')])test('native report sharing removes its temporary file after '+(error?.message??'completion'),async()=>{const {s,port}=await adapter();s.shareError=error;const action=port.saveReport({safe:'fixture'},'1'.repeat(32));if(error?.message==='PRIVATE_SHARE_ERROR')await assert.rejects(()=>action,/cache_check_unavailable/);else await action;assert.equal(s.files.size,0);});
test('stale report cleanup touches only exact diagnostic report names',async()=>{const {s,port}=await adapter();s.files.set('CACHE/solapath-cache-check-report-'+'1'.repeat(32)+'.json','SAFE');s.files.set('CACHE/solapath-data-export-2026-12-12.json','PRIVATE');s.files.set('CACHE/solapath-cache-check-report-keep.txt','KEEP');await port.appInfo();assert.equal(s.files.size,2);assert.ok([...s.files.values()].includes('PRIVATE'));});
test('native identity is checked before any diagnostic cache access',async()=>{const {s,port}=await adapter();s.appId='com.rfgforge.solapath';await port.appInfo();assert.equal(s.calls.length,0);});
test('observer is isolated from Auth, network requests and production entry imports',()=>{for(const path of ['cacheCheck.ts','cacheCheckNative.ts','CacheVerification.tsx']){const text=readFileSync('src/stagingExport/'+path,'utf8');assert.ok(!/fetch\(|supabase|signInWithPassword|cleanupDataExportCache|deliverDataExport/.test(text),path);}assert.ok(!readFileSync('src/main.tsx','utf8').includes('CacheVerification'));});
