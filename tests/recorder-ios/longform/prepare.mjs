import {readFileSync as read,writeFileSync as write,copyFileSync as copy} from 'node:fs';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {STAGING_PUBLISHABLE_KEY as key,ORIGIN} from '../../../scripts/run-staging-expired-token-ci.mjs';
import {origin,actor,bucket} from '../cloud/fixtures.mjs';
import {synthesize} from './synth.mjs';
assert.equal(origin,ORIGIN);
const dir='out/recorder-ios/',src=dir+'node_modules/sermon-recorder/ios/Sources/SermonRecorderPlugin/';
const here='tests/recorder-ios/longform/';
const fixtures=synthesize(dir+'www');
write(dir+'speech.json',JSON.stringify(fixtures));
function replace(s,needle,value){assert.equal(s.split(needle).length,2,needle);return s.replace(needle,()=>value);}
write(src+'Probe.swift',read(here+'Probe.swift','utf8')
 .replace('/*BASE*/',origin+'/storage/v1/object/'+bucket+'/'+actor+'/')
 .replace('/*SOURCES*/',fixtures.map(f=>JSON.stringify(f.id)+': ('+JSON.stringify(f.lang)+','+JSON.stringify(f.hash)+')').join(',\n')));
write(src+'SermonRecorderPlugin.swift',replace(read('tests/recorder-ios/Bridge.swift','utf8'),
 'guard fileName == "probe.m4a" else { return nil }','if fileName != "probe.m4a" { return CloudFixture.source(fileName) }'));
let swift=read('plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/SermonTranscriptionParts.swift','utf8');
swift=replace(swift,'self.resolvePreparedParts(call, token: token, exported: exported)',`if CloudFixture.register(token, fileName, exported) {
                        self.resolvePreparedParts(call, token: token, exported: exported)
                    } else {
                        try? FileManager.default.removeItem(at: folder)
                        call.reject("Native split validation failed", "fixture_split")
                    }`);
swift=replace(swift,'let size = Self.uploadableSize(of: file) else','let size = Self.uploadableSize(of: file), CloudFixture.valid(file, jobId, partIndex, token, uploadURLString) else');
swift=replace(swift,'URLSession.shared.uploadTask','CloudFixture.shared.session.uploadTask');
swift=replace(swift,'"SermonTranscription"','"RecorderProbeParts"');
swift=replace(swift,'try? FileManager.default.removeItem(at: Self.transcriptionCacheFolder(token: token))',
 'try? FileManager.default.removeItem(at: Self.transcriptionCacheFolder(token: token))\n        CloudFixture.forget(token)');
write(src+'SermonTranscriptionParts.swift',swift);
const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),number=Number(process.argv[2]);
assert.ok(Number.isSafeInteger(number)&&number>=333);
const backend=resolve(here+'adapter.mjs');
await build({entryPoints:[here+'main.mjs'],bundle:true,platform:'browser',target:'safari15',outfile:dir+'www/main.js',
 alias:{'@/lib/supabase':backend,'@/lib/sermonRecordingStore':backend},inject:['tests/recorder-ios/store.mjs'],
 tsconfig:'tsconfig.app.json',define:{__SOURCE__:JSON.stringify(commit),__BUILD__:String(number),__KEY__:JSON.stringify(key),
 'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(origin),'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify(key)}});
assert.doesNotMatch(read(dir+'www/main.js','utf8'),/OPENAI_API_KEY|api\.openai\.com|sk-proj-|service_role_key/i);
copy(here+'index.html',dir+'www/index.html');
write(dir+'www/screen.css',read('tests/recorder-ios/screen.css','utf8')+`
input,button{display:block;box-sizing:border-box;width:100%;padding:.8rem;font:inherit;border-radius:.55rem;margin:.6rem 0;border:1px solid #efc884}
input{background:#172e34;color:#fff}button{background:#efc884;color:#10262c;font-weight:650}
`);
for(const name of ['main.js','screen.css','index.html','sample-en.m4a','sample-es.m4a'])copy(dir+'www/'+name,dir+'ios/App/App/public/'+name);
