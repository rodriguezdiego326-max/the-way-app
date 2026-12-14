import {readFileSync as read,writeFileSync as write,copyFileSync as copy} from 'node:fs';
import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {STAGING_PUBLISHABLE_KEY as key,ORIGIN} from '../../../scripts/run-staging-expired-token-ci.mjs';
import {origin,jobId,user} from './exercise.mjs';
assert.equal(origin,ORIGIN);
assert.ok(key.startsWith('sb_publishable_'));
const dir='out/recorder-ios/',src=dir+'node_modules/sermon-recorder/ios/Sources/SermonRecorderPlugin/';
const here='tests/recorder-ios/device/';
const transport=read(here+'Transport.swift','utf8');
assert.ok(transport.includes(jobId) && transport.replace('" + job + "',jobId).includes(origin+'/storage/v1/object/sermon-transcription-temp/'+user+'/'+jobId+'/part-0.m4a'));
copy(here+'Transport.swift',src+'Transport.swift');
const probe=read('tests/recorder-ios/Probe.swift','utf8');
let swift=probe.slice(0,probe.indexOf('// Compiled'))+probe.slice(probe.indexOf('extension SermonRecorderPlugin'));
swift=swift.slice(0,swift.indexOf('            ProbeTransport.lock.lock()'))+swift.slice(swift.indexOf('            let token ='));
swift=swift.replace('let removed = UUID',`var matches = false
            if let comparison = call.getString("comparison"), comparison.utf8.count <= 87384,
               let bytes = Data(base64Encoded: comparison), UUID(uuidString: token) != nil,
               let part = Self.transcriptionPartFile(token: token, index: 0) {
                matches = try Data(contentsOf: part) == bytes
            }
            let removed = UUID`).replace('"attempts": count, "stopped": stopped','"confirmed": LiveProbe.shared.confirmed(), "matches": matches');
assert.ok(!swift.includes('ProbeTransport') && swift.includes('matches = try'));
write(src+'Probe.swift',swift);
let file=read('plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/SermonTranscriptionParts.swift','utf8')
  .replace('uploadURL.scheme == "https",','jobId == LiveProbe.job, partIndex == 0, uploadURLString == LiveProbe.destination,')
  .replace('let size = Self.uploadableSize(of: file) else','let size = Self.uploadableSize(of: file), size <= 65536, LiveProbe.shared.begin(transcriptionUploads) else')
  .replace('URLSession.shared.uploadTask','LiveProbe.shared.session.uploadTask')
  .replace('"SermonTranscription"','"RecorderProbeParts"');
assert.equal(file.split('LiveProbe.shared.begin').length,2);
assert.ok(file.includes('LiveProbe.destination') && file.includes('LiveProbe.shared.session.uploadTask'));
write(src+'SermonTranscriptionParts.swift',file);
const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const number=Number(process.argv[2]);
assert.ok(Number.isSafeInteger(number) && number>=317);
await build({entryPoints:[here+'main.mjs'],bundle:true,platform:'browser',target:'safari15',outfile:dir+'www/main.js',
  tsconfig:'tsconfig.app.json',define:{__SOURCE__:JSON.stringify(commit),__BUILD__:String(number),__KEY__:JSON.stringify(key)}});
copy(here+'index.html',dir+'www/index.html');
write(dir+'www/screen.css',read('tests/recorder-ios/screen.css','utf8')+`
input,button{display:block;box-sizing:border-box;width:100%;padding:.8rem;font:inherit;border-radius:.55rem;margin:.6rem 0;border:1px solid #efc884}
input{background:#172e34;color:#fff}button{background:#efc884;color:#10262c;font-weight:650}
`);
for(const name of ['main.js','screen.css','index.html'])copy(dir+'www/'+name,dir+'ios/App/App/public/'+name);
