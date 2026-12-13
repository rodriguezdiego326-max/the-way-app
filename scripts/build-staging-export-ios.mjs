// Manual, isolated export target. Run only in a disposable checkout.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,readdirSync,existsSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {buildDeviceWeb,validateConfig,policy} from './build-staging-export-device.mjs';
import {checkKey,checkBytes} from './build-staging-ios.mjs';

export const BRANCH='codex/a17-v9-cleanup-integration';
export const QUALIFIED_SOURCE='86669f1ebafa500bf10f5140a540c95be55090ec';
export const QUALIFIED_INPUTS=['src/lib/dataExport.ts','src/lib/dataExportSanitizer.ts','src/lib/dataExportPersonal.ts','src/lib/dataExportPush.ts','src/lib/dataExportBilling.ts','src/lib/dataExportCommunity.ts','src/lib/dataExportFormerHousehold.ts','src/lib/dataExportPreferences.ts','src/lib/dataExportEmailHistory.ts'];
export const CLEANUP_SOURCE='52037ad4b5586e74b3685237d557dadb653f14df';
export const CLEANUP_INPUTS=['src/lib/dataExportFile.ts','src/stagingExport/main.tsx'];
// The dependency override was retained unchanged through Run 115; native packaging is checked again.
export const TOOLCHAIN_INPUTS=['package.json','package-lock.json'];
export const BUNDLE='com.rfgforge.solapath.staging';
export const OUT='out/staging-export';
export const PLUGINS=['@capacitor/app','@capacitor/filesystem','@capacitor/share','@capacitor/splash-screen'];
export const CLASSES=['AppPlugin','FilesystemPlugin','SharePlugin','SplashScreenPlugin'];
const PACKAGES=['CapacitorApp','CapacitorFilesystem','CapacitorShare','CapacitorSplashScreen'];
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const git=(...args)=>execFileSync('git',args,{stdio:['ignore','pipe','pipe']});
const head=()=>git('rev-parse','HEAD').toString().trim();
const readJSON=path=>JSON.parse(readFileSync(path,'utf8'));
let verificationStage='context';
export function projectDigest(source){
 // Load only after npm ci: --check-context also runs before dependencies exist.
 // Use Capacitor's lockfile-pinned OpenStep parser, without a new dependency.
 const require=createRequire(import.meta.url),nativeRequire=createRequire(require.resolve('@capacitor/cli/package.json'));
 const project=nativeRequire('xcode/lib/parser/pbxproj').parse(source).project;
 const unquote=value=>value.startsWith('"')?JSON.parse(value):value;
 const signing=/^(?:CODE_SIGN_IDENTITY(?:\[sdk=iphoneos\*\])?|DEVELOPMENT_TEAM|PROVISIONING_PROFILE_SPECIFIER|PROVISIONING_PROFILE|CODE_SIGN_STYLE)$/;
 for(const entry of Object.values(project.objects.XCBuildConfiguration)){
  if(typeof entry==='string')continue;
  for(const key of Object.keys(entry.buildSettings))if(signing.test(unquote(key)))delete entry.buildSettings[key];
 }
 // use-profiles also sets these two target attributes. The final IPA signer,
 // profile, team and entitlements are verified separately by the Python gate.
 for(const entry of Object.values(project.objects.PBXProject)){
  if(typeof entry==='string')continue;
  for(const attributes of Object.values(entry.attributes.TargetAttributes)){
   delete attributes.DevelopmentTeam;delete attributes.ProvisioningStyle;
  }
 }
 const canonical=(value,literal=false)=>{
  if(typeof value==='string')return unquote(value);
  if(typeof value==='number')return String(value);
  if(Array.isArray(value))return value.map(item=>canonical(item,literal));
  assert.ok(value&&typeof value==='object');
  const entries=Object.entries(value).filter(([key])=>literal||(!key.endsWith('_comment')&&key!=='comment'))
   .map(([key,item])=>[unquote(key),canonical(item,literal||key==='buildSettings'||key==='attributes')])
   .sort(([a],[b])=>a.localeCompare(b));
  assert.equal(new Set(entries.map(([key])=>key)).size,entries.length);
  return Object.fromEntries(entries);
 };
 return digest(JSON.stringify(canonical(project)));
}
export const capConfig=()=>({
 appId:BUNDLE,appName:'SOLAPATH Staging',webDir:OUT+'/web',includePlugins:[...PLUGINS],
 server:{hostname:'localhost',iosScheme:'capacitor',androidScheme:'https'},
 ios:{webContentsDebuggingEnabled:false},loggingBehavior:'none',
 plugins:{CapacitorHttp:{enabled:false},CapacitorCookies:{enabled:false},
  SplashScreen:{launchShowDuration:1800,launchAutoHide:true,showSpinner:false,backgroundColor:'#0a0a0f'}},
});
export function validateCI(env,commit,root){
 assert.equal(env.CM_BRANCH,BRANCH);assert.equal(env.CM_COMMIT,commit);
 assert.equal(env.SOLAPATH_EXPORT_REVIEWED_COMMIT,commit);assert.match(commit,/^[0-9a-f]{40}$/);
 assert.equal(resolve(env.CM_BUILD_DIR??''),root);assert.equal(env.BUNDLE_ID,BUNDLE);
 assert.equal(env.SOLAPATH_STAGING_PROJECT,'axlfbhiedcrefyffmfvs');
 assert.equal(env.EXPECTED_MARKETING_VERSION,'0.3.1');
 assert.match(env.SOLAPATH_STAGING_APPLE_ID??'',/^[1-9][0-9]+$/);
 assert.ok(env.CM_ENV);assert.equal(resolve(env.CM_ENV),env.CM_ENV);assert.ok(!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER);
 assert.ok(!Object.keys(env).some(k=>/^(VITE_|SUPABASE_)/.test(k)),'Shared backend settings are forbidden');
}
export function readBuildInput(encoded,commit){
 assert.equal(typeof encoded,'string');assert.ok(encoded.length<4096);
 assert.match(encoded,/^[A-Za-z0-9+/]+={0,2}$/);
 const bytes=Buffer.from(encoded,'base64');assert.equal(bytes.toString('base64'),encoded);
 const config=JSON.parse(bytes.toString('utf8'));validateConfig(config);
 assert.equal(config.sourceCommit,commit);return config;
}
export function paths(root,prefix=''){
 return readdirSync(join(root,prefix),{withFileTypes:true}).flatMap(entry=>{
  const path=prefix+entry.name;if(entry.isDirectory())return paths(root,path+'/');
  assert.ok(entry.isFile(),'Links are forbidden in packaged resources');return [path];
 }).sort();
}
export function verifyInputs(manifest,commit,lookup=(ref,path)=>git('show',ref+':'+path)){
 assert.equal(manifest.sourceCommitClaim,commit);assert.equal(manifest.status,'OFFLINE_WEB_CANDIDATE_NOT_SIGNED');
 assert.equal(manifest.exportVersion,9);assert.equal(manifest.categories,72);assert.equal(manifest.allowedFields,528);assert.ok(manifest.inputs.length>10);
 assert.equal(new Set(manifest.inputs.map(x=>x.path)).size,manifest.inputs.length);
 for(const path of [...QUALIFIED_INPUTS,...CLEANUP_INPUTS,...TOOLCHAIN_INPUTS,'src/lib/dataExportCleanup.ts','src/lib/transcriptionCleanupQueue.ts','src/screens/PrivacyCenterScreen.tsx','src/stagingExport/App.tsx','src/stagingExport/transport.ts',
  'src/stagingExport/cacheCheck.ts','src/stagingExport/cacheCheckNative.ts','src/stagingExport/cacheCheckRuntime.ts','src/stagingExport/CacheVerification.tsx'])
  assert.ok(manifest.inputs.some(x=>x.path===path),'Required reviewed input is absent');
 for(const input of manifest.inputs){
  assert.match(input.path,/^(src\/|scripts\/|package(?:-lock)?\.json$)/);assert.ok(!input.path.includes('..'));
  assert.equal(digest(readFileSync(input.path)),input.sha256,'Input changed after web build');
  assert.equal(digest(lookup(commit,input.path)),input.sha256,'Input is not in reviewed commit');
  if(QUALIFIED_INPUTS.includes(input.path)||TOOLCHAIN_INPUTS.includes(input.path))assert.equal(digest(lookup(QUALIFIED_SOURCE,input.path)),input.sha256,'Export source changed since qualification');
  if(CLEANUP_INPUTS.includes(input.path))assert.equal(digest(lookup(CLEANUP_SOURCE,input.path)),input.sha256,'Delivery or lifecycle changed since Build 296');
 }
}
export function verifyWeb(root,manifest,key){
 const expected=manifest.files.map(x=>x.path).sort();
 assert.equal(new Set(expected).size,expected.length);assert.ok(expected.includes('index.html'));
 const names=paths(root);const extra=names.filter(x=>!expected.includes(x));
 // Capacitor adds these two empty compatibility files during copy.
 assert.ok(extra.every(x=>x==='cordova.js'||x==='cordova_plugins.js'));
 for(const name of extra)assert.equal(readFileSync(join(root,name)).length,0);
 assert.deepEqual(names.filter(x=>expected.includes(x)),expected);
 for(const f of manifest.files){
  assert.ok(!f.path.startsWith('/')&&!f.path.split('/').includes('..'));
  const bytes=readFileSync(join(root,f.path));assert.equal(digest(bytes),f.sha256,'Packaged web asset changed');checkBytes(bytes,key);
 }
 const html=readFileSync(join(root,'index.html'),'utf8');assert.ok(html.includes(policy));
}
export function verifyConfig(config){assert.deepEqual(config,{...capConfig(),packageClassList:[...CLASSES]});}
export function verifyPackages(source){
 const packages=[...source.matchAll(/\.package\(name: "([^"]+)", path: "([^"]+)"\)/g)].map(x=>[x[1],x[2]]);
 assert.deepEqual(packages,PACKAGES.map((p,i)=>[p,'../../../node_modules/'+PLUGINS[i]]));
 assert.deepEqual([...source.matchAll(/\.package\(url: "([^"]+)", exact: "([^"]+)"\)/g)].map(x=>[x[1],x[2]]),
  [['https://github.com/ionic-team/capacitor-swift-pm.git','8.5.3']]);
 assert.equal((source.match(/\.package\(/g)??[]).length,5);
 assert.deepEqual([...source.matchAll(/\.product\(name: "([^"]+)", package: "([^"]+)"\)/g)].map(x=>[x[1],x[2]]),
  [['Capacitor','capacitor-swift-pm'],['Cordova','capacitor-swift-pm'],...PACKAGES.map(p=>[p,p])]);
}
export function inspectNative(app,config,manifest){
 verifyConfig(readJSON(join(app,'capacitor.config.json')));verifyWeb(join(app,'public'),manifest,config.publishableKey);
 for(const name of paths(app))if(!name.startsWith('public/'))checkBytes(readFileSync(join(app,name)),config.publishableKey);
}
export function verifiedRecord(){
 verificationStage='prepared-source';
 const record=readJSON(OUT+'/preparation.json');assert.equal(record.sourceCommit,head());
 assert.equal(record.qualifiedExportSource,QUALIFIED_SOURCE);
 verificationStage='web-manifest';
 assert.equal(digest(readFileSync(OUT+'/web-manifest.json')),record.webManifestSha256);
 verificationStage='xcode-project';
 assert.equal(projectDigest(readFileSync('ios/App/App.xcodeproj/project.pbxproj','utf8')),record.projectWithoutSigningSha256);
 verificationStage='prepared-inputs';
 for(const f of record.nativeInputs)assert.equal(digest(readFileSync(f.path)),f.sha256,'Prepared native input changed');
 return record;
}
export async function prepare(config,number,live){
 validateConfig(config);assert.equal(config.sourceCommit,head());
 assert.equal(git('status','--porcelain','--untracked-files=normal').toString(),'','Use a clean disposable checkout');
 assert.equal(existsSync(OUT),false,'Build output already exists');
 assert.ok(Number.isSafeInteger(number)&&number>=286);
 if(live)await checkKey(config.publishableKey,fetch);
 mkdirSync(OUT,{recursive:true});
 const manifest=await buildDeviceWeb(config,OUT+'/web');verifyInputs(manifest,head());
 // Keep source provenance outside app resources; package only actual web assets.
 const {renameSync}=await import('node:fs');renameSync(OUT+'/web/candidate-manifest.json',OUT+'/web-manifest.json');
 writeFileSync('capacitor.config.ts','export default '+JSON.stringify(capConfig(),null,2)+';\n');
 execFileSync(process.execPath,['node_modules/@capacitor/cli/bin/capacitor','sync','ios'],{stdio:'inherit'});
 execFileSync('python3',['scripts/verify-staging-export-ios.py','--prepare-native',String(number)],{stdio:'inherit'});
 verifyPackages(readFileSync('ios/App/CapApp-SPM/Package.swift','utf8'));
 inspectNative('ios/App/App',config,manifest);
 const nativeNames=['capacitor.config.ts','ios/App/CapApp-SPM/Package.swift','ios/App/CapApp-SPM/Sources/CapApp-SPM/CapApp-SPM.swift',
  ...paths('ios/App/App').map(p=>'ios/App/App/'+p)];
 const record={schemaVersion:1,status:'NATIVE_SOURCE_PREPARED_NOT_COMPILED',sourceCommit:head(),qualifiedExportSource:QUALIFIED_SOURCE,
  bundleId:BUNDLE,buildNumber:number,keyAcceptanceVerified:live,configurationSha256:digest(JSON.stringify(config)),
  webManifestSha256:digest(readFileSync(OUT+'/web-manifest.json')),
  projectWithoutSigningSha256:projectDigest(readFileSync('ios/App/App.xcodeproj/project.pbxproj','utf8')),
  nativeInputs:nativeNames.sort().map(path=>({path,sha256:digest(readFileSync(path))})),
  nativeCompileVerified:false,signedIpaVerified:false,deviceQualified:false,releaseReady:false};
 writeFileSync(OUT+'/preparation.json',JSON.stringify(record,null,2)+'\n',{flag:'wx'});return record;
}
async function main(){
 const [mode,...args]=process.argv.slice(2);let record;
 if(mode==='--prepare-offline'){
  assert.equal(process.env.SOLAPATH_EXPORT_DISPOSABLE_CHECKOUT,'YES');assert.equal(args.length,2);
  record=await prepare(readJSON(args[0]),Number(args[1]),false);
 }else{
  validateCI(process.env,head(),resolve('.'));
  if(mode==='--check-context'){assert.equal(args.length,0);readBuildInput(process.env.SOLAPATH_EXPORT_CONFIG_B64,head());return;}
  const config=readBuildInput(process.env.SOLAPATH_EXPORT_CONFIG_B64,head());
  if(mode==='--prepare-ci'){
   assert.equal(args.length,0);
   const number=Number(execFileSync('python3',['scripts/verify-staging-export-ios.py','--allocate'],{encoding:'utf8'}).trim());
   record=await prepare(config,number,true);
   writeFileSync(process.env.CM_ENV,'EXPECTED_BUILD_NUMBER='+number+'\n',{flag:'a'});
  }else{
   assert.equal(mode,'--verify-package');assert.equal(args.length,1);assert.ok(args[0].endsWith('.app'));
   record=verifiedRecord();assert.equal(record.keyAcceptanceVerified,true);
   verificationStage='configuration-binding';
   assert.equal(record.configurationSha256,digest(JSON.stringify(config)));
   assert.equal(record.buildNumber,Number(process.env.EXPECTED_BUILD_NUMBER));
   verificationStage='qualified-inputs';
   const manifest=readJSON(OUT+'/web-manifest.json');verifyInputs(manifest,head());
   verificationStage='native-packages';
   verifyPackages(readFileSync('ios/App/CapApp-SPM/Package.swift','utf8'));
   verificationStage='prepared-native-resources';inspectNative('ios/App/App',config,manifest);
   verificationStage='compiled-native-resources';inspectNative(args[0],config,manifest);
  }
 }
 console.log(JSON.stringify({status:record.status,sourceCommit:record.sourceCommit,buildNumber:record.buildNumber,
  keyAcceptanceVerified:record.keyAcceptanceVerified,deviceQualified:false,releaseReady:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().catch(()=>{console.error('Staging export native verification failed at '+verificationStage+'. No upload permitted.');process.exitCode=1;});
}
