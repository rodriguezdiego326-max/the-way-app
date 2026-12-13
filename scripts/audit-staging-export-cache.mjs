// Unsigned simulator only. No credentials, hosted sessions, signing or upload.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync,mkdirSync,readdirSync,statSync,cpSync,rmSync,renameSync} from 'node:fs';
import {resolve,join,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {INPUT} from '../tests/subscriptions/staging-export/hosted/offline-fixture.mjs';
import {BRANCH,BUNDLE,OUT,prepare,verifiedRecord,inspectNative,verifyInputs,digest,paths,QUALIFIED_SOURCE} from './build-staging-export-ios.mjs';
import {buildNativePayload} from '../tests/subscriptions/email-history/app-fixture.mjs';

export const AUDIT='out/staging-cache';
export const SIGNED_SOURCE='52037ad4b5586e74b3685237d557dadb653f14df';
export const CSP="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";
export const EXPORT_NAME=/^solapath-data-export-\d{4}-\d{2}-\d{2}(?:-[0-9a-f]{32})?\.json$/;
const MODES=['completion','cancel','share_error','partial_write','stat_error','abort_share','active_sweep','cleanup_failure'];
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const json=path=>JSON.parse(readFileSync(path,'utf8'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const save=(path,value)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n');
export function validateContext(env,commit,root){
 assert.equal(env.GITHUB_REPOSITORY,'rodriguezdiego326-max/the-way-app');
 assert.equal(env.GITHUB_EVENT_NAME,'push');assert.equal(env.GITHUB_REF,'refs/heads/'+BRANCH);
 assert.equal(env.GITHUB_SHA,commit);assert.equal(env.GITHUB_WORKSPACE,root);assert.equal(env.GITHUB_JOB,'native-cache');
 assert.match(commit,/^[0-9a-f]{40}$/);
 assert.ok(!Object.keys(env).some(k=>/^(CM_|VITE_|SUPABASE_|APP_STORE_CONNECT_|SOLAPATH_STAGING_APPLE_ID$|SOLAPATH_EXPORT_CONFIG_B64$)/.test(k)));
}
export function verifyUnchangedCleanup(lookup=(ref,path)=>execFileSync('git',['show',ref+':'+path])){
 const names=['src/lib/dataExportFile.ts','src/stagingExport/main.tsx'];
 return names.map(path=>{const sha256=digest(readFileSync(path));assert.equal(sha256,digest(lookup(SIGNED_SOURCE,path)));return{path,sha256};});
}
export function verifyToolchain(lookup=(ref,path)=>execFileSync('git',['show',ref+':'+path])){
 return ['package.json','package-lock.json'].map(path=>{const sha256=digest(readFileSync(path));assert.equal(sha256,digest(lookup(QUALIFIED_SOURCE,path)));return{path,sha256};});
}
export async function buildAuditWeb(destination){
 assert.equal(existsSync(destination),false);mkdirSync(destination,{recursive:true});
 const payload=await buildNativePayload(),payloadText=JSON.stringify(payload,null,2);
 const base=resolve('tests/subscriptions/native-cache-audit');
 const result=await build({entryPoints:[join(base,'entry.ts')],outfile:join(destination,'audit.js'),bundle:true,
  platform:'browser',format:'esm',target:'es2022',metafile:true,sourcemap:false,minify:false,tsconfig:'tsconfig.app.json',
  plugins:[{name:'explicit-offline-fault-boundaries',setup(b){
   b.onResolve({filter:/^virtual:staging-export-audit-payload$/},()=>({path:'payload',namespace:'audit-payload'}));
   b.onLoad({filter:/.*/,namespace:'audit-payload'},()=>({contents:'export default '+JSON.stringify(payload)+';'}));
   b.onResolve({filter:/^@capacitor\/filesystem$/},a=>a.importer===join(base,'control.ts')?undefined:{path:join(base,'filesystem.ts')});
   b.onResolve({filter:/^@capacitor\/share$/},()=>({path:join(base,'share.ts')}));
  }}]});
 const inputNames=Object.keys(result.metafile.inputs).filter(p=>!p.startsWith('audit-payload:'));
 inputNames.push('src/stagingExport/transport.ts','src/lib/dataExport.ts','src/lib/dataExportSanitizer.ts','src/lib/dataExportPersonal.ts','src/lib/dataExportPush.ts','src/lib/dataExportBilling.ts','src/lib/dataExportCommunity.ts','src/lib/dataExportFormerHousehold.ts','src/lib/dataExportPreferences.ts','src/lib/dataExportEmailHistory.ts',
  'tests/subscriptions/email-history/app-fixture.mjs','tests/subscriptions/email-history/collector.mjs','tests/subscriptions/communication-preferences/app-fixture.mjs','tests/subscriptions/communication-preferences/collector.mjs',
  'tests/subscriptions/staging-export/community/device-offline.mjs','tests/subscriptions/staging-export/community/collector.mjs',
  'tests/subscriptions/staging-export/former-household/device-offline.mjs','tests/subscriptions/staging-export/former-household/collector.mjs',
  'tests/subscriptions/staging-export/billing/device-offline.mjs','tests/subscriptions/staging-export/billing/collector.mjs',
  'tests/subscriptions/staging-export/push/device-offline.mjs','tests/subscriptions/staging-export/push/collector.mjs',
  'tests/subscriptions/data-export-fixture.mjs','tests/subscriptions/staging-export/personal/synthetic-fixture.mjs',
  'tests/subscriptions/staging-export/personal/projection-contract.json','tests/subscriptions/staging-export/hosted/offline-fixture.mjs','tests/subscriptions/staging-export/hosted/model.mjs');
 assert.ok(inputNames.includes('src/lib/dataExportFile.ts'));
 assert.ok(!inputNames.some(p=>p.includes('supabase')||p.includes('stagingExport/client')||p.includes('apple-subscriptions')));
 const html='<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="'+CSP+'"></head><body><p>Offline native cache audit</p><script type="module" src="audit.js"></script></body></html>';
 writeFileSync(join(destination,'index.html'),html);
 const files=paths(destination).map(path=>({path,sha256:digest(readFileSync(join(destination,path)))}));
 return{schemaVersion:2,configuration:'OFFLINE_SYNTHETIC_NATIVE_FILESYSTEM',shareBoundary:'SIMULATED_CALLBACKS',
  exportVersion:9,categories:72,allowedFields:528,formerHouseholdInvitations:1005,communityCircles:1005,billingDailyUsage:1005,pushRegistrations:1005,pushDeliveries:1005,exportPayloadSha256:digest(payloadText),exportPayload:payload,
  signedCleanupIdentity:verifyUnchangedCleanup(),qualifiedToolchainIdentity:verifyToolchain(),inputs:inputNames.sort().map(path=>({path,sha256:digest(readFileSync(path))})),files};
}
export function exportFiles(cache){
 return readdirSync(cache).filter(n=>EXPORT_NAME.test(n)&&statSync(join(cache,n)).isFile()).sort();
}
export function checkSource(cache,fileName,expected){
 assert.equal(basename(fileName),fileName);assert.ok(EXPORT_NAME.test(fileName));
 assert.deepEqual(exportFiles(cache),[fileName]);
 assert.equal(readFileSync(join(cache,fileName),'utf8'),JSON.stringify(expected,null,2));
}
export function checkPreservedFiles(container,entries){
 for(const item of entries){
  assert.ok(!item.path.startsWith('/')&&!item.path.split('/').includes('..'));
  assert.equal(digest(readFileSync(join(container,item.path))),item.sha256);
 }
}
async function until(check,ms=30000){
 const end=Date.now()+ms;let last;
 while(Date.now()<end){try{const result=check();if(result)return result;}catch(error){last=error;}await sleep(200);}
 throw last??Error('native_cache_audit_timeout');
}
function sim(...args){
 const timeout=['bootstatus','install'].includes(args[0])?300000:120000;
 const target=['launch','terminate'].includes(args[0])?args[2]:undefined;
 console.log(JSON.stringify({simulatorOperation:args[0],target}));
 const started=Date.now();
 try{return execFileSync('xcrun',['simctl',...args],{encoding:'utf8',timeout}).trim();}
 catch(error){
  // These commands control a disposable, synthetic-only simulator. Preserve
  // bounded simctl diagnostics instead of discarding the underlying failure.
  const clipped=value=>String(value??'').replace(/\u001b\[[0-9;]*m/g,'').slice(0,4000);
  error.simulatorFailure={operation:args[0],target:target??null,elapsedMs:Date.now()-started,
   timeoutMs:timeout,code:error.code??null,signal:error.signal??null,status:error.status??null,
   stdout:clipped(error.stdout),stderr:clipped(error.stderr)};
  console.error(JSON.stringify({simulatorFailure:error.simulatorFailure}));throw error;
 }
}
function copyHarness(app,manifest){
 const target=resolve(AUDIT+'/CacheAudit.app');assert.ok(!existsSync(target));cpSync(app,target,{recursive:true});
 rmSync(join(target,'public'),{recursive:true});cpSync(AUDIT+'/web',join(target,'public'),{recursive:true});
 for(const item of manifest.files)assert.equal(digest(readFileSync(join(target,'public',item.path))),item.sha256);
 const before=paths(app).filter(p=>!p.startsWith('public/'));const after=paths(target).filter(p=>!p.startsWith('public/'));
 assert.deepEqual(after,before);for(const name of before)assert.equal(digest(readFileSync(join(target,name))),digest(readFileSync(join(app,name))));
 return target;
}
export function verifyAuditPayload(manifest){
 const DATA=manifest.exportPayload;assert.equal(digest(JSON.stringify(DATA,null,2)),manifest.exportPayloadSha256);
 assert.deepEqual(DATA.local_device_data,{schema_version:1,scope:'this_device_only',pending_completed_transcription_cleanup:[{job_id:'30000000-0000-4000-8000-000000000001'}]});
 assert.equal(DATA.export_manifest.schema_version,9);assert.equal(Object.keys(DATA.export_manifest.table_counts).length,72);
 assert.equal(DATA.communication_preferences.length,3);assert.equal(DATA.communication_email_enrollments.length,1);assert.equal(DATA.communication_email_unsubscribe_tests.length,1);assert.equal(DATA.community_circles.length,1005);assert.equal(DATA.former_household_invitation_history.length,1005);
 assert.equal(DATA.billing_daily_usage.length,1005);assert.equal(DATA.push_devices.length,1005);assert.equal(DATA.push_deliveries.length,1005);
 return DATA;
}
async function run(app,device,config,record,manifest){
 assert.ok(app.endsWith('.app'));assert.match(device,/^[0-9A-F-]{36}$/i);
 const DATA=verifyAuditPayload(manifest);
 const web=json(OUT+'/web-manifest.json');verifyInputs(web,config.sourceCommit);
 inspectNative(app,config,web);inspectNative('ios/App/App',config,web);
 execFileSync('python3',['scripts/verify-staging-export-ios.py','--check-simulator',app,'286'],{stdio:'inherit'});
 assert.equal(existsSync(join(app,'embedded.mobileprovision')),false);
 const receipt={schemaVersion:2,status:'RUNNING',sourceCommit:config.sourceCommit,signedSourceCommit:SIGNED_SOURCE,
  exportVersion:9,categories:72,allowedFields:528,formerHouseholdInvitations:1005,communityCircles:1005,billingDailyUsage:1005,pushRegistrations:1005,pushDeliveries:1005,exportPayloadSha256:manifest.exportPayloadSha256,
  signedCleanupIdentity:manifest.signedCleanupIdentity,qualifiedExportSource:QUALIFIED_SOURCE,qualifiedToolchainIdentity:manifest.qualifiedToolchainIdentity,bundleId:BUNDLE,platform:'ios-simulator',
  configuration:'OFFLINE_SYNTHETIC_ONLY',nativeFilesystem:'REAL_CAPACITOR_IOS_PLUGIN',shareBoundary:'SIMULATED_CALLBACKS',
  actualApplicationLifecycle:'V9_ENTRY_WITH_UNCHANGED_CLEANUP',executableSha256:digest(readFileSync(join(app,'App'))),
  actualWebManifestSha256:record.webManifestSha256,harnessManifestSha256:digest(readFileSync(AUDIT+'/web-manifest.json')),
  cases:[],auditResourceSwaps:0,simulatorSystemAppLaunchVerified:false,hostedSessionsStarted:0,appleUploadPerformed:false,physicalDeviceCacheVerified:false,fullA17Pass:false,releaseReady:false};
 const recordCase=(name,details={})=>{receipt.cases.push({name,pass:true,...details});save(AUDIT+'/verification.json',receipt);console.log(JSON.stringify({case:name,pass:true}));};
 try{
  sim('bootstatus',device,'-b');
  // Verify SpringBoard can launch an unrelated system app before installing the
  // candidate or creating any cleanup fixture. This is not a cleanup test pass.
  const systemPid=Number(sim('launch',device,'com.apple.Preferences').split(':').at(-1).trim());
  assert.ok(Number.isSafeInteger(systemPid)&&systemPid>0);
  receipt.simulatorSystemAppLaunchVerified=true;save(AUDIT+'/verification.json',receipt);
  sim('terminate',device,'com.apple.Preferences');sim('install',device,app);
  const container=sim('get_app_container',device,BUNDLE,'data'),cache=join(container,'Library/Caches'),documents=join(container,'Documents');
  const installed=sim('get_app_container',device,BUNDLE,'app');
  assert.equal(digest(readFileSync(join(installed,'App'))),receipt.executableSha256);
  mkdirSync(cache,{recursive:true});mkdirSync(documents,{recursive:true});
  const keep=[join(cache,'unrelated-cache.txt'),join(cache,'solapath-data-export-not-a-date.json'),join(cache,'recordings/solapath-data-export-2026-12-12.json'),
   join(cache,'solapath-data-export-2026-12-10.json/keep.txt'),join(documents,'saved-user-copy.json')];
  const canaries=keep.map((p,i)=>{mkdirSync(resolve(p,'..'),{recursive:true});writeFileSync(p,'SYNTHETIC_KEEP_'+i);return{path:p.slice(container.length+1),sha256:digest(readFileSync(p))};});
  const preserved=()=>checkPreservedFiles(container,canaries);
  const swapWeb=(source,expectedFiles)=>{
   // An unsigned, disposable simulator bundle only. Keep its data container intact
   // so reinstall/migration cannot erase a fixture and masquerade as cleanup.
   assert.ok(installed.endsWith('.app'));assert.equal(digest(readFileSync(join(installed,'App'))),receipt.executableSha256);
   rmSync(join(installed,'public'),{recursive:true});cpSync(source,join(installed,'public'),{recursive:true});
   for(const f of expectedFiles)assert.equal(digest(readFileSync(join(installed,'public',f.path))),f.sha256);
   assert.equal(digest(readFileSync(join(installed,'App'))),receipt.executableSha256);
   receipt.auditResourceSwaps++;preserved();
  };
  const seed=(suffix)=>{const name='solapath-data-export-2026-12-12'+suffix+'.json';assert.ok(EXPORT_NAME.test(name));writeFileSync(join(cache,name),'SYNTHETIC_ORPHAN');return name;};
  const launch=()=>{const output=sim('launch',device,BUNDLE),pid=Number(output.split(':').at(-1).trim());assert.ok(Number.isSafeInteger(pid)&&pid>0);return pid;};
  const swept=async()=>{await until(()=>exportFiles(cache).length===0);preserved();};
  seed('');seed('-'+'a'.repeat(32));let pid=launch();await swept();recordCase('actual_startup_sweeps_legacy_and_nonce_files');
  sim('launch',device,'com.apple.Preferences');await sleep(1000);seed('-'+'b'.repeat(32));await sleep(600);assert.equal(exportFiles(cache).length,1);
  assert.equal(launch(),pid);await swept();recordCase('actual_foreground_resume_sweeps_without_relaunch');
  sim('terminate',device,BUNDLE);seed('-'+'c'.repeat(32));pid=launch();await swept();recordCase('actual_relaunch_sweeps_orphan');sim('terminate',device,BUNDLE);
  const harness=copyHarness(app,manifest);swapWeb(join(harness,'public'),manifest.files);
  const control=join(documents,'cache-audit');mkdirSync(control,{recursive:true});
  launch();let sequence=0;
  const next=async stage=>{
   const state=await until(()=>{const p=join(control,'state.json');if(!existsSync(p))return false;const s=json(p);if(s.stage==='FAILED')throw Error('native_cache_harness_failed');return s.sequence>sequence?s:false;},65000);
   assert.equal(state.sequence,sequence+1);assert.equal(state.stage,stage);sequence=state.sequence;preserved();return state;
  };
  const ack=()=>{save(join(control,'ack-next.json'),{sequence});renameSync(join(control,'ack-next.json'),join(control,'ack.json'));};
  const ready=await next('ready');assert.equal(ready.nativePlatform,'ios');assert.equal(ready.network,'disabled');assert.deepEqual(exportFiles(cache),[]);ack();
  for(const mode of MODES){
   const pending=await next(mode+'_source');checkSource(cache,pending.fileName,DATA);ack();
   const settled=await next(mode+'_settled');assert.equal(settled.fileName,pending.fileName);
   if(mode==='cleanup_failure'){
    assert.equal(settled.result,'cleanup_error');assert.equal(settled.code,'export_cache_cleanup_failed');checkSource(cache,settled.fileName,DATA);
   }else{
    assert.deepEqual(exportFiles(cache),[]);
    assert.equal(settled.result,mode==='completion'||mode==='active_sweep'?'completed':mode==='cancel'?'cancelled':'error');
   }
   if(mode==='completion')assert.equal(readFileSync(join(control,'saved-copy.json'),'utf8'),JSON.stringify(DATA,null,2));
   recordCase(mode,{sourcePresentBeforeCallback:true,rootExportFilesAfterSettlement:exportFiles(cache).length});ack();
   if(mode==='cleanup_failure'){
    await next('cleanup_recovery_settled');assert.deepEqual(exportFiles(cache),[]);recordCase('cleanup_failure_retry_removes_retained_source');ack();
   }
  }
  const interrupted=await next('interrupted_source');checkSource(cache,interrupted.fileName,DATA);
  sim('terminate',device,BUNDLE);checkSource(cache,interrupted.fileName,DATA);
  swapWeb(join(app,'public'),web.files);checkSource(cache,interrupted.fileName,DATA);
  launch();await swept();recordCase('interrupted_native_write_removed_by_actual_app_relaunch');
  assert.equal(readFileSync(join(control,'saved-copy.json'),'utf8'),JSON.stringify(DATA,null,2));
  preserved();recordCase('unrelated_nested_directory_and_saved_copies_preserved');
  sim('terminate',device,BUNDLE);receipt.status='NATIVE_SIMULATOR_CACHE_CHECKS_PASSED';receipt.completedAtUtc=new Date().toISOString();
  assert.equal(receipt.cases.length,14);save(AUDIT+'/verification.json',receipt);
 }catch(error){receipt.status='FAILED';receipt.completedAtUtc=new Date().toISOString();
  if(error.simulatorFailure)receipt.simulatorFailure=error.simulatorFailure;
  save(AUDIT+'/verification.json',receipt);throw error;}
 return receipt;
}
async function main(){
 const commit=git('rev-parse','HEAD');validateContext(process.env,commit,resolve('.'));
 const config={publishableKey:'sb_publishable_OFFLINE_SYNTHETIC_VALUE',actorIds:INPUT.actorIds,sourceCommit:commit};
 const [mode,app,device]=process.argv.slice(2);
 if(mode==='--prepare'){
  assert.equal(app,undefined);verifyUnchangedCleanup();verifyToolchain();await prepare(config,286,false);
  mkdirSync(AUDIT,{recursive:true});const manifest=await buildAuditWeb(AUDIT+'/web');save(AUDIT+'/web-manifest.json',manifest);return;
 }
 assert.equal(mode,'--run');const record=verifiedRecord();assert.equal(record.keyAcceptanceVerified,false);
 assert.equal(record.configurationSha256,digest(JSON.stringify(config)));
 const manifest=json(AUDIT+'/web-manifest.json');assert.deepEqual(manifest.signedCleanupIdentity,verifyUnchangedCleanup());assert.deepEqual(manifest.qualifiedToolchainIdentity,verifyToolchain());
 const receipt=await run(app,device,config,record,manifest);console.log(JSON.stringify({status:receipt.status,cases:receipt.cases.length}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){main().catch(error=>{console.error('Offline native cache verification failed:',error.message);process.exitCode=1;});}
