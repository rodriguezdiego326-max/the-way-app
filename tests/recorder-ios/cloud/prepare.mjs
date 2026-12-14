import {readFileSync as read,writeFileSync as write,copyFileSync as copy} from 'node:fs';
import {resolve} from 'node:path';

import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {STAGING_PUBLISHABLE_KEY as key,ORIGIN} from '../../../scripts/run-staging-expired-token-ci.mjs';
import {origin,actor,bucket} from './fixtures.mjs';
assert.equal(origin,ORIGIN);
assert.ok(key.startsWith('sb_publishable_'));
const dir='out/recorder-ios/',src=dir+'node_modules/sermon-recorder/ios/Sources/SermonRecorderPlugin/';
const here='tests/recorder-ios/cloud/';
import {synthesize} from './synth.mjs';
const fixtures=synthesize();
write(dir+'speech.json',JSON.stringify(fixtures,(k,v)=>k==='data'?undefined:v));
const dict=key=>fixtures.map(f=>JSON.stringify(f.id)+':'+JSON.stringify(f.parts.map(part=>part[key]))).join(',\n');
write(src+'Probe.swift',read(here+'Probe.swift','utf8')
 .replace('/*BASE*/',origin+'/storage/v1/object/'+bucket+'/'+actor+'/')
 .replace('/*SAMPLES*/',dict('data'))
 .replace('/*HASHES*/',dict('hash')));
const file=read('plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/SermonTranscriptionParts.swift','utf8')
 .replace(/    @objc func prepareTranscriptionParts[^]+?(?=    @objc func cleanupTranscriptionParts)/,'')
 .replace('let size = Self.uploadableSize(of: file) else','let size = Self.uploadableSize(of: file), partIndex < 2, CloudFixture.valid(file, jobId, partIndex, uploadURLString) else')
 .replace('URLSession.shared.uploadTask','CloudFixture.shared.session.uploadTask')
 .replace('"SermonTranscription"','"RecorderProbeParts"');
assert.ok(file.includes('CloudFixture.valid')&&file.includes('CloudFixture.shared.session.uploadTask')&&!file.includes('prepareTranscriptionParts'));
write(src+'SermonTranscriptionParts.swift',file);
const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const number=Number(process.argv[2]);
assert.ok(Number.isSafeInteger(number)&&number>=324);
const backend=resolve(here+'multipart-adapter.mjs');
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
for(const name of ['main.js','screen.css','index.html'])copy(dir+'www/'+name,dir+'ios/App/App/public/'+name);
