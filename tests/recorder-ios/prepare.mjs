import {build} from 'esbuild';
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
patch('SermonRecorderPlugin.swift','public let pluginMethods: [CAPPluginMethod] = [',
  'public let pluginMethods: [CAPPluginMethod] = [\n        CAPPluginMethod(name: "probe", returnType: CAPPluginReturnPromise),');
patch('SermonTranscriptionParts.swift','URLSession.shared.uploadTask','ProbeTransport.session.uploadTask');
patch('SermonTranscriptionParts.swift','uploadURL.scheme == "https",',
  'uploadURL.scheme == "https", uploadURL.host == "recorder.invalid", call.getString("accessToken") == "synthetic",');
const backend=resolve('tests/recorder-ios/backend.mjs');
const result=await build({entryPoints:['tests/recorder-ios/main.mjs'],bundle:true,platform:'browser',
  target:'safari15',outfile:cwd+'/www/main.js',tsconfig:'tsconfig.app.json',metafile:true,
  alias:{'@/lib/supabase':backend,'@/lib/sermonRecordingStore':backend},
  define:{'import.meta.env.VITE_SUPABASE_URL':'"https://recorder.invalid"','import.meta.env.VITE_SUPABASE_ANON_KEY':'"synthetic"'}});
const inputs=Object.keys(result.metafile.inputs);
for(const file of ['sermonTranscription','sermonRecorderNative','watchAudioCleanup','transcriptionCleanupQueue','transcriptionCleanupRetry','transcriptionTempCleanup'])
  assert.ok(inputs.includes('src/lib/'+file+'.ts'));
assert.ok(!inputs.some(i=>i.includes('supabase') || i.includes('sermonRecordingStore')));
assert.ok(!readFileSync(cwd+'/www/main.js','utf8').includes('supabase.co'));
writeFileSync(cwd+'/www/index.html',`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; connect-src 'none'"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>Starting offline check<script src="main.js"></script></body></html>`);
const plugins=['@capacitor/app','sermon-recorder'];
writeFileSync(cwd+'/package.json',JSON.stringify({name:'recorder-check',version:'1.0.0',private:true,
  dependencies:Object.fromEntries([...plugins,'@capacitor/core','@capacitor/ios'].map(x=>[x,'*']))}));
writeFileSync(cwd+'/capacitor.config.json',JSON.stringify({appId:'com.rfgforge.solapath.recordercheck',
  appName:'Recorder Check',webDir:'www',includePlugins:plugins,loggingBehavior:'none'}));
execFileSync(resolve('node_modules/.bin/cap'),['add','ios'],{cwd,stdio:'inherit',env:{...process.env,CI:'true'}});
const config=JSON.parse(readFileSync(cwd+'/ios/App/App/capacitor.config.json'));
assert.deepEqual(config.packageClassList.sort(),['AppPlugin','SermonRecorderPlugin']);
const spm=readFileSync(cwd+'/ios/App/CapApp-SPM/Package.swift','utf8');
assert.match(spm,/path: "\.\.\/\.\.\/\.\.\/node_modules\/sermon-recorder"/);
