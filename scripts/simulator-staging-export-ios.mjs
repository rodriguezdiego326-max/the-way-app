// Fake configuration only. No hosted sign-in, Apple signing or upload.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {INPUT} from '../tests/subscriptions/staging-export/hosted/offline-fixture.mjs';
import {BRANCH,BUNDLE,OUT,prepare,verifiedRecord,inspectNative,verifyInputs,digest} from './build-staging-export-ios.mjs';

async function main(){
 const env=process.env,commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 assert.equal(env.GITHUB_REF,'refs/heads/'+BRANCH);assert.equal(env.GITHUB_SHA,commit);
 assert.equal(env.GITHUB_EVENT_NAME,'push');assert.equal(env.GITHUB_WORKSPACE,resolve('.'));
 assert.equal(env.GITHUB_REPOSITORY,'rodriguezdiego326-max/the-way-app');
 assert.ok(!env.CM_ENV&&!env.SOLAPATH_STAGING_APPLE_ID&&!env.SOLAPATH_EXPORT_CONFIG_B64);
 const config={publishableKey:'sb_publishable_OFFLINE_SYNTHETIC_VALUE',actorIds:INPUT.actorIds,sourceCommit:commit};
 const [mode,app,launched]=process.argv.slice(2);
 if(mode==='--prepare'){
  assert.equal(app,undefined);await prepare(config,286,false);return;
 }
 assert.equal(mode,'--verify');assert.ok(app?.endsWith('.app'));assert.ok(launched===undefined||launched==='--launched');
 const record=verifiedRecord();assert.equal(record.keyAcceptanceVerified,false);
 assert.equal(record.configurationSha256,digest(JSON.stringify(config)));
 const manifest=JSON.parse(readFileSync(OUT+'/web-manifest.json','utf8'));verifyInputs(manifest,commit);
 inspectNative('ios/App/App',config,manifest);inspectNative(app,config,manifest);
 execFileSync('python3',['scripts/verify-staging-export-ios.py','--check-simulator',app,'286'],{stdio:'inherit'});
 assert.equal(existsSync(join(app,'embedded.mobileprovision')),false);
 const summary={schemaVersion:1,status:launched?'UNSIGNED_SIMULATOR_LAUNCH_PASSED':'UNSIGNED_SIMULATOR_COMPILE_PASSED',
  sourceCommit:commit,bundleId:BUNDLE,syntheticBuildNumber:286,configuration:'OFFLINE_SYNTHETIC_ONLY',
  executableSha256:digest(readFileSync(join(app,'App'))),webManifestSha256:record.webManifestSha256,
  nativeCompileVerified:true,simulatorLaunchPassed:!!launched,keyAcceptanceVerified:false,
  signedIpaVerified:false,deviceQualified:false,releaseReady:false};
 writeFileSync(OUT+'/simulator-verification.json',JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));
}
main().catch(()=>{console.error('Offline export simulator verification failed.');process.exitCode=1;});
