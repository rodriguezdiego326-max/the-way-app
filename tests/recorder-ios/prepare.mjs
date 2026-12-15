import {bundleLegacyRecorder} from './bundle.mjs';
import {readFileSync, writeFileSync, mkdirSync, cpSync, existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';

const cwd=resolve('out/recorder-ios');
assert.ok(!existsSync(cwd),'Use a fresh generated directory');
mkdirSync(cwd+'/www',{recursive:true});
const plugin=cwd+'/node_modules/sermon-recorder';
cpSync('plugins/sermon-recorder',plugin,{recursive:true,filter:path=>!path.includes('/.build')});
const src=plugin+'/ios/Sources/SermonRecorderPlugin/';
function patch(file,match,replacement) {
  const original=readFileSync(src+file,'utf8');
  assert.equal(original.split(match).length,2);
  writeFileSync(src+file,original.replace(match,replacement));
}
cpSync('tests/recorder-ios/Probe.swift',src+'Probe.swift');
cpSync('tests/recorder-ios/Bridge.swift',src+'SermonRecorderPlugin.swift');
patch('SermonTranscriptionParts.swift','"SermonTranscription"', '"RecorderProbeParts"');
patch('SermonTranscriptionParts.swift','URLSession.shared.uploadTask','ProbeTransport.session.uploadTask');
patch('SermonTranscriptionParts.swift','uploadURL.scheme == "https",',
  'uploadURL.scheme == "https", uploadURL.host == "recorder.invalid", call.getString("accessToken") == "synthetic",');
await bundleLegacyRecorder({source:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),outfile:cwd+'/www/main.js'});
for(const file of ['index.html','screen.css']) cpSync('tests/recorder-ios/'+file,cwd+'/www/'+file);
const plugins=['@capacitor/app','sermon-recorder'];
writeFileSync(cwd+'/package.json',JSON.stringify({name:'recorder-check',version:'1.0.0',private:true,
  dependencies:Object.fromEntries([...plugins,'@capacitor/core','@capacitor/ios'].map(x=>[x,'*']))}));
writeFileSync(cwd+'/capacitor.config.json',JSON.stringify({appId:'com.rfgforge.solapath.staging',
  appName:'SOLAPATH Staging',webDir:'www',includePlugins:plugins,loggingBehavior:'none'}));
execFileSync(resolve('node_modules/.bin/cap'),['add','ios'],{cwd,stdio:'inherit',env:{...process.env,CI:'true'}});
const config=JSON.parse(readFileSync(cwd+'/ios/App/App/capacitor.config.json'));
assert.deepEqual(config.packageClassList.sort(),['AppPlugin','SermonRecorderPlugin']);
const spm=readFileSync(cwd+'/ios/App/CapApp-SPM/Package.swift','utf8');
assert.match(spm,/path: "\.\.\/\.\.\/\.\.\/node_modules\/sermon-recorder"/);
