import {build} from 'esbuild';
import {readFileSync as read,writeFileSync as write,copyFileSync as copy,readdirSync,unlinkSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const dir='out/recorder-ios/',src=dir+'node_modules/sermon-recorder/ios/Sources/SermonRecorderPlugin/';
const here='tests/recorder-ios/speech/';
const original=read('plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/SermonRecorderPlugin.swift','utf8');
const settings=original.match(/let settings: \[String: Any\] = \[[\s\S]*?\n +\]/)[0];
const activate=original.match(/private func activateRecordingSession\(\) throws \{[\s\S]*?\n    \}/)[0];
const swift=['Locales.swift','Spanish.swift','Speech.swift'].map(name=>read(here+name,'utf8')).join('\n').replace('// RECORDER_SETTINGS',settings).replace('// ACTIVATE_SESSION',activate);
assert.ok(swift.includes('AVEncoderBitRateKey: 96000') && swift.includes('request.requiresOnDeviceRecognition = true'));
for(const file of readdirSync(src))if(file.endsWith('.swift'))unlinkSync(src+file);
write(src+'SermonRecorderPlugin.swift',swift);
const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const number=Number(process.argv[2]);
assert.ok(Number.isSafeInteger(number) && number>=322);
await build({entryPoints:[here+'main.mjs'],bundle:true,platform:'browser',target:'safari15',outfile:dir+'www/main.js',
  define:{__SOURCE__:JSON.stringify(commit),__BUILD__:String(number)}});
copy(here+'index.html',dir+'www/index.html');
write(dir+'www/screen.css',read('tests/recorder-ios/screen.css','utf8')+`
button{display:block;box-sizing:border-box;width:100%;padding:.85rem;font:600 1rem system-ui;border-radius:.6rem;margin:.7rem 0;border:1px solid #efc884;background:#efc884;color:#10262c}
button+button{background:transparent;color:#efc884}section{margin:1.6rem 0}h1{font-size:2.1rem}
`);
assert.ok(!/supabase\.co|api\.openai|URLSession|uploadTranscriptionPart/.test(swift+read(dir+'www/main.js','utf8')));
for(const name of ['main.js','screen.css','index.html'])copy(dir+'www/'+name,dir+'ios/App/App/public/'+name);
