import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createRequire} from 'node:module';
import {BRANCH,BUNDLE,CLASSES,PLUGINS,QUALIFIED_SOURCE,CLEANUP_SOURCE,capConfig,validateCI,readBuildInput,
 digest,paths,verifyWeb,verifyConfig,verifyPackages,verifyInputs,projectDigest} from './build-staging-export-ios.mjs';
import {policy} from './build-staging-export-device.mjs';
import {INPUT} from '../tests/subscriptions/staging-export/hosted/offline-fixture.mjs';

const commit='a'.repeat(40),root=resolve('.');
const env={CM_BRANCH:BRANCH,CM_COMMIT:commit,SOLAPATH_EXPORT_REVIEWED_COMMIT:commit,CM_BUILD_DIR:root,
 BUNDLE_ID:BUNDLE,SOLAPATH_STAGING_PROJECT:'axlfbhiedcrefyffmfvs',EXPECTED_MARKETING_VERSION:'0.3.1',
 SOLAPATH_STAGING_APPLE_ID:'12345',CM_ENV:'/tmp/fixture-env'};
const config={publishableKey:'sb_publishable_OFFLINE_SYNTHETIC_VALUE',actorIds:INPUT.actorIds,sourceCommit:commit};
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64');
// Reuse ESLint's lockfile-pinned YAML parser; no system Python packages needed.
const require=createRequire(import.meta.url);
const yaml=createRequire(require.resolve('eslint/package.json'))('js-yaml');
const packageSource=()=>`// fixture\n.package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.5.3")\n`+
 ['CapacitorApp','CapacitorFilesystem','CapacitorShare','CapacitorSplashScreen'].map((p,i)=>`.package(name: "${p}", path: "../../../node_modules/${PLUGINS[i]}")`).join('\n')+
 '\n.product(name: "Capacitor", package: "capacitor-swift-pm")\n.product(name: "Cordova", package: "capacitor-swift-pm")\n'+
 ['CapacitorApp','CapacitorFilesystem','CapacitorShare','CapacitorSplashScreen'].map(p=>`.product(name: "${p}", package: "${p}")`).join('\n');

test('requires exact reviewed commit, manual branch and separate staging context',()=>{
 validateCI(env,commit,root);
 for(const key of Object.keys(env))assert.throws(()=>validateCI({...env,[key]:'wrong'},commit,root),key);
 for(const key of ['CM_TAG','CM_PULL_REQUEST_NUMBER','VITE_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])
  assert.throws(()=>validateCI({...env,[key]:'forbidden'},commit,root),key);
});
test('configuration rejects password fields, privileged keys, duplicate actors and source drift',()=>{
 assert.deepEqual(readBuildInput(encode(config),commit),config);
 for(const value of [{...config,password:'do-not-accept'}, {...config,publishableKey:'sb_secret_forbidden'},
  {...config,actorIds:{...config.actorIds,B:config.actorIds.A}}, {...config,sourceCommit:'b'.repeat(40)}])
  assert.throws(()=>readBuildInput(encode(value),commit));
 for(const value of ['',encode(config)+'\n',encode(config).slice(1),'x'.repeat(4097)])assert.throws(()=>readBuildInput(value,commit));
});
test('native config rejects production identity, remote navigation, debug, HTTP patching and additional plugins',()=>{
 const good={...capConfig(),packageClassList:[...CLASSES]};verifyConfig(good);
 for(const change of [x=>x.appId='com.rfgforge.solapath',x=>x.server.url='https://example.invalid',
  x=>x.server.allowNavigation=['*'],x=>x.plugins.CapacitorHttp.enabled=true,
  x=>x.plugins.CapacitorCookies.enabled=true,x=>x.ios.webContentsDebuggingEnabled=true,
  x=>x.packageClassList.push('AppleSubscriptionsPlugin'),x=>x.includePlugins.push('@capacitor/browser'),
  x=>x.loggingBehavior='debug']){
  const altered=structuredClone(good);change(altered);assert.throws(()=>verifyConfig(altered));
 }
});
test('generated SPM package requires the four reviewed native plugins and exact Capacitor pin',()=>{
 const good=packageSource();verifyPackages(good);
 for(const bad of [good.replace('8.5.3','8.5.4'),good.replace('@capacitor/share','@capacitor/browser'),
  good+'\n.package(name: "AppleSubscriptions", path: "../../../plugins/apple-subscriptions")',
  good+'\n.product(name: "Other", package: "Other")',good.replace('CapacitorApp','Unknown')])assert.throws(()=>verifyPackages(bad));
});
test('packaged assets reject stale extras, symlinks, altered bytes and nonempty Cordova code',()=>{
 const dir=mkdtempSync(join(tmpdir(),'export-native-'));
 try{
  const html='<meta http-equiv="Content-Security-Policy" content="'+policy+'">';
  writeFileSync(join(dir,'index.html'),html);const manifest={files:[{path:'index.html',sha256:digest(html)}]};
  verifyWeb(dir,manifest,config.publishableKey);
  writeFileSync(join(dir,'cordova.js'),'');verifyWeb(dir,manifest,config.publishableKey);
  writeFileSync(join(dir,'cordova.js'),'unexpected');assert.throws(()=>verifyWeb(dir,manifest,config.publishableKey));rmSync(join(dir,'cordova.js'));
  writeFileSync(join(dir,'stale.js'),'');assert.throws(()=>verifyWeb(dir,manifest,config.publishableKey));rmSync(join(dir,'stale.js'));
  writeFileSync(join(dir,'index.html'),html+'changed');assert.throws(()=>verifyWeb(dir,manifest,config.publishableKey));
  symlinkSync('/tmp',join(dir,'link'));assert.throws(()=>paths(dir));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('source binding rejects changes since qualification even when current source matches the claimed commit',()=>{
 const names=['scripts/build-staging-export-device.mjs','scripts/build-staging-ios.mjs','package.json','package-lock.json',
  'src/stagingExport/main.tsx','src/stagingExport/App.tsx','src/stagingExport/client.ts','src/stagingExport/transport.ts',
  'src/stagingExport/cacheCheck.ts','src/stagingExport/cacheCheckNative.ts','src/stagingExport/cacheCheckRuntime.ts','src/stagingExport/CacheVerification.tsx','src/stagingExport/index.html','src/lib/dataExport.ts','src/lib/dataExportSanitizer.ts','src/lib/dataExportPersonal.ts','src/lib/dataExportPush.ts','src/lib/dataExportBilling.ts','src/lib/dataExportCommunity.ts','src/lib/dataExportFormerHousehold.ts','src/lib/dataExportPreferences.ts','src/lib/dataExportEmailHistory.ts','src/lib/dataExportFile.ts','src/lib/dataExportCleanup.ts','src/lib/transcriptionCleanupQueue.ts','src/screens/PrivacyCenterScreen.tsx'];
 const inputs=names.map(path=>({path,sha256:digest(readFileSync(path))}));
 const manifest={sourceCommitClaim:commit,status:'OFFLINE_WEB_CANDIDATE_NOT_SIGNED',exportVersion:9,categories:72,allowedFields:528,inputs};
 verifyInputs(manifest,commit,(_ref,path)=>readFileSync(path));
 assert.throws(()=>verifyInputs(manifest,commit,(ref,path)=>ref===QUALIFIED_SOURCE?Buffer.from('changed'):readFileSync(path)));
 assert.throws(()=>verifyInputs({...manifest,sourceCommitClaim:'b'.repeat(40)},commit));
 assert.throws(()=>verifyInputs({...manifest,inputs:[...inputs,inputs[0]]},commit));
 assert.throws(()=>verifyInputs({...manifest,inputs:inputs.filter(x=>x.path!=='src/lib/dataExportBilling.ts')},commit,(_ref,path)=>readFileSync(path)));
 assert.throws(()=>verifyInputs({...manifest,inputs:inputs.filter(x=>x.path!=='src/lib/dataExportCommunity.ts')},commit,(_ref,path)=>readFileSync(path)));
 assert.throws(()=>verifyInputs({...manifest,inputs:inputs.filter(x=>x.path!=='src/lib/dataExportFormerHousehold.ts')},commit,(_ref,path)=>readFileSync(path)));
 for(const altered of [{exportVersion:8},{categories:70},{allowedFields:523}])
  assert.throws(()=>verifyInputs({...manifest,...altered},commit,(_ref,path)=>readFileSync(path)));
 for(const module of ['src/lib/dataExportCommunity.ts','src/lib/dataExportFormerHousehold.ts','src/lib/dataExportPreferences.ts','src/lib/dataExportEmailHistory.ts'])
  assert.throws(()=>verifyInputs(manifest,commit,(ref,path)=>ref===QUALIFIED_SOURCE&&path===module?Buffer.from('changed qualified export'):readFileSync(path)));
 assert.throws(()=>verifyInputs(manifest,commit,(ref,path)=>ref===commit&&path==='src/stagingExport/transport.ts'?Buffer.from('unreviewed transport'):readFileSync(path)));
});
test('post-profile project comparison ignores signing assignments and rejects build source or identity changes',()=>{
 const source=readFileSync('ios/App/App.xcodeproj/project.pbxproj','utf8');
 // Codemagic 0.73.2 writes target attributes as well as build settings, then
 // xcodeproj reserializes the project. Neither change alters app resources.
 const nativeRequire=createRequire(require.resolve('@capacitor/cli/package.json'));
 const parser=nativeRequire('xcode/lib/parser/pbxproj'),Writer=nativeRequire('xcode/lib/pbxWriter');
 const parsed=parser.parse(source);
 const target=parsed.project.objects.PBXProject[parsed.project.rootObject].attributes.TargetAttributes;
 for(const attributes of Object.values(target)){
  attributes.DevelopmentTeam='TEST000000';attributes.ProvisioningStyle='Manual';
 }
 for(const entry of Object.values(parsed.project.objects.XCBuildConfiguration)){
  if(typeof entry==='string')continue;
  Object.assign(entry.buildSettings,{DEVELOPMENT_TEAM:'TEST000000',CODE_SIGN_STYLE:'Manual',
   CODE_SIGN_IDENTITY:'"Apple Distribution"','"CODE_SIGN_IDENTITY[sdk=iphoneos*]"':'"Apple Distribution"',
   PROVISIONING_PROFILE_SPECIFIER:'"Synthetic Staging Profile"'});
 }
 const signedSource=new Writer(parsed).writeSync();
 assert.equal(projectDigest(source),projectDigest(signedSource));
 assert.equal(projectDigest(source),projectDigest(source.replace('/* AppDelegate.swift */','/* Renamed comment */')));
 for(const replacement of [source.replace('MARKETING_VERSION = 0.3.1','MARKETING_VERSION = 0.3.2'),
  source.replace('path = AppDelegate.swift','path = Other.swift'),source.replace('com.rfgforge.solapath','org.other'),
  source.replace('App/App.entitlements','App/Other.entitlements'),
  source.replace('compatibilityVersion = "Xcode 8.0"','compatibilityVersion = "Xcode  8.0"'),
  source.replace('CreatedOnToolsVersion = 9.2','CreatedOnToolsVersion = 9.3')])
  assert.notEqual(projectDigest(source),projectDigest(replacement));
 assert.throws(()=>projectDigest('not a project'));
});
test('workflow is manual, isolated, uses bound inputs, and has no publishing or checkout enable step',()=>{
 // Parse YAML rather than checking comments or unrelated production workflows.
 const w=yaml.load(readFileSync('codemagic.yaml','utf8')).workflows['solapath-ios-staging-export'];assert.ok(w);
 assert.equal(w.triggering,undefined);assert.equal(w.publishing,undefined);
 assert.deepEqual(w.environment.groups,['solapath_staging_ios_client']);
 assert.equal(w.environment.ios_signing.bundle_identifier,BUNDLE);
 assert.deepEqual(w.artifacts,['verified-staging-export/SOLAPATH-Staging-Export.ipa','verified-staging-export/verification.json']);
 assert.equal(w.inputs.reviewed_commit.default,undefined);assert.equal(w.inputs.export_config_base64.default,undefined);
 const scripts=w.scripts.map(s=>s.script).join('\n');
 assert.ok(scripts.includes('git fetch --no-tags origin '+QUALIFIED_SOURCE+' '+CLEANUP_SOURCE));
 assert.ok(scripts.includes('build-staging-export-ios.mjs --prepare-ci'));
 assert.ok(scripts.includes('verify-staging-export-ios.py --verify'));
 assert.ok(!/enable-internal-checkout|app-store-connect publish|--upload|build-staging-ios.mjs --build/.test(scripts));
});
test('simulator workflow uses synthetic inputs without credentials, signing or backend mutation',()=>{
 const source=readFileSync('.github/workflows/staging-export-native.yml','utf8');
 assert.ok(source.includes('branches: [codex/staging-export-native-v3]'));
 assert.ok(source.includes('contents: read'));assert.ok(source.includes('persist-credentials: false'));
 assert.ok(source.includes('CODE_SIGNING_ALLOWED=NO'));assert.ok(source.includes('--launched'));
 assert.ok(!/secrets\.|app_store_connect|SOLAPATH_EXPORT_CONFIG_B64|run-staging-.*-ci|workflow_dispatch|publishing:/.test(source));
 const helper=readFileSync('scripts/simulator-staging-export-ios.mjs','utf8');
 assert.ok(helper.includes('sb_publishable_OFFLINE_SYNTHETIC_VALUE'));
 assert.ok(helper.includes('prepare(config,286,false)'));
});
