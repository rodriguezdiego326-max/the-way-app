// Build the offline target first, then replace transport only in the disposable copy.
import {readFileSync as read,writeFileSync as write,copyFileSync as copy} from 'node:fs';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
const dir='out/recorder-ios/',src=dir+'node_modules/sermon-recorder/ios/Sources/SermonRecorderPlugin/';
const runner='tests/recorder-ios/live/';
const original='plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/';
const probe=read('tests/recorder-ios/Probe.swift','utf8');
let swift=probe.slice(0,probe.indexOf('// Compiled'))+probe.slice(probe.indexOf('extension SermonRecorderPlugin'));
swift=swift.slice(0,swift.indexOf('            ProbeTransport.lock.lock()'))+swift.slice(swift.indexOf('            let token ='));
swift=swift.replace('"attempts": count, "stopped": stopped','"confirmed": LiveProbe.shared.confirmed()');
assert.ok(!swift.includes('ProbeTransport'));
swift=swift.replace('let removed = UUID',`if !token.isEmpty, UUID(uuidString: token) != nil, let part = Self.transcriptionPartFile(token: token, index: 0) {
                let digest = SHA256.hash(data: try Data(contentsOf: part)).map { String(format: "%02x", $0) }.joined()
                try Data(digest.utf8).write(to: source.deletingLastPathComponent().appendingPathComponent("part.sha256"), options: .atomic)
            }
            let removed = UUID`);
write(src+'Probe.swift',swift);
copy(runner+'Transport.swift',src+'Transport.swift');
let file=read(original+'SermonTranscriptionParts.swift','utf8');
const before=file.indexOf('              uploadURL.scheme');
const after=file.indexOf('              let file = Self.transcriptionPartFile');
assert.ok(before>0 && after>before);
file=file.slice(0,before)+`              jobId == LiveProbe.job, partIndex == 0, uploadURLString == LiveProbe.destination,
              let values = LiveProbe.shared.authorize(transcriptionUploads),
`+file.slice(after);
file=file.replace('var request = URLRequest(url: uploadURL)','let accessToken = values[0], apiKey = values[1]\n        var request = URLRequest(url: uploadURL)')
  .replace('URLSession.shared.uploadTask','LiveProbe.shared.session.uploadTask')
  .replace('"SermonTranscription"','"RecorderProbeParts"');
assert.ok(!file.includes('URLSession.shared') && file.includes('LiveProbe.shared.session.uploadTask'));
write(src+'SermonTranscriptionParts.swift',file);
const output=dir+'www/main.js';
await build({entryPoints:[runner+'run-app.mjs'],bundle:true,platform:'browser',target:'safari15',outfile:output,tsconfig:'tsconfig.app.json'});
const js=read(output,'utf8');
assert.deepEqual(js.match(/[a-z]+\.supabase\.co/g),['axlfbhiedcrefyffmfvs.supabase.co']);
assert.ok(!js.includes('sb_publishable_') && !js.includes('access_token'));
copy(output,dir+'ios/App/App/public/main.js');
