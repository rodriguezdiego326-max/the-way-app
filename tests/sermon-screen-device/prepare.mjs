import {readFileSync as read,writeFileSync as write,copyFileSync as copy} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {synthesize} from '../recorder-ios/longform/synth.mjs';
import {bundle} from './bundle.mjs';
const source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),number=Number(process.argv[2]);
assert.ok(Number.isSafeInteger(number)&&number>=339);
const dir='out/recorder-ios/',src=dir+'node_modules/sermon-recorder/ios/Sources/SermonRecorderPlugin/';
const here='tests/sermon-screen-device/';
function replace(s,needle,value){assert.equal(s.split(needle).length,2,needle);return s.replace(needle,()=>value);}
let plugin=read('plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/SermonRecorderPlugin.swift','utf8');
plugin=replace(plugin,', AVAudioRecorderDelegate {',' {');
for(const name of ['start','pause','resume','finish','discard','status','inspectInterruptedRecording'])plugin=replace(plugin,'        CAPPluginMethod(name: "'+name+'", returnType: CAPPluginReturnPromise),\n','');
plugin=replace(plugin,'public let pluginMethods: [CAPPluginMethod] = [','public let pluginMethods: [CAPPluginMethod] = [\n        CAPPluginMethod(name: "probe", returnType: CAPPluginReturnPromise),\n        CAPPluginMethod(name: "inspectInterruptedRecording", returnType: CAPPluginReturnPromise),');
plugin=replace(plugin,'private static let folderName = "SermonRecordings"','private static let folderName = "SermonScreenFixtures-'+source.slice(0,12)+'"');
plugin=replace(plugin,'private static let audioExportFolderName = "SermonAudioExports"','private static let audioExportFolderName = "SermonAudioExports-'+source.slice(0,12)+'"');
plugin=replace(plugin,'guard fileName.hasSuffix(".m4a"), !fileName.contains("/"), !fileName.contains("..") else { return nil }','guard ["a.m4a", "next.m4a", "peer.m4a", "50000000-0000-4000-8000-000000000001.m4a", "50000000-0000-4000-8000-000000000002.m4a", "50000000-0000-4000-8000-000000000003.m4a", "50000000-0000-4000-8000-000000000004.m4a", "50000000-0000-4000-8000-000000000005.m4a", "50000000-0000-4000-8000-000000000007.m4a", "50000000-0000-4000-8000-000000000008.m4a", "50000000-0000-4000-8000-000000000009.m4a"].contains(fileName) else { return nil }');
// Omit every microphone/recording method from this generated target. Playback
// methods and the shipping split/upload/cleanup implementations remain available.
plugin=plugin.slice(0,plugin.indexOf('    private var recorder:'))+plugin.slice(plugin.indexOf('    private var player:'));
plugin=plugin.slice(0,plugin.indexOf('    public override func load()'))+'    public override func load() { try? Self.cleanAbandonedTranscriptionCache(); try? audioExports.cleanupAbandoned() }\n    deinit { transcriptionUploads.cancelEverything() }\n    @objc func inspectInterruptedRecording(_ call: CAPPluginCall) {\n        guard let name = call.getString("fileName") else { call.reject("Invalid file"); return }\n        call.resolve(inspectOriginalRecording(name))\n    }\n\n'+plugin.slice(plugin.indexOf('    @objc func playRecording'));
plugin=replace(plugin,'        guard recorder == nil, recordingFileName == nil else {\n            call.reject("Finish the recording before playing it.", "recording_active")\n            return\n        }\n','');
plugin=replace(plugin,'        guard recordingFileName != fileName, startingFileName != fileName else {\n            call.reject("Finish the recording before deleting it.", "recording_active")\n            return\n        }\n','');
plugin=replace(plugin,'        guard recordingFileName != fileName, startingFileName != fileName else {\n            call.reject("Finish the recording before exporting it.", "recording_active")\n            return\n        }\n','');
plugin=plugin.slice(0,plugin.indexOf('    private func requestRecordPermission'))+plugin.slice(plugin.indexOf('    static func isCaptureFileName'));
assert.doesNotMatch(plugin,/AVAudioRecorder|requestRecordPermission|playAndRecord|recordingStatusPayload/);
// Generated-fixture diagnostics expose only a bounded error domain/code, never paths.
plugin=replace(plugin,'} catch { call.reject("Original audio export unavailable.", "export_failed") }','} catch { let e = error as NSError; let domain = [NSCocoaErrorDomain, NSPOSIXErrorDomain].contains(e.domain) ? e.domain : "other"; let stages = ["root-set", "root-read", "root-verify", "root-backup-set", "root-backup-verify", "copy-set", "copy-read", "copy-verify", "copy-backup-set", "copy-backup-verify"]; let stage = e.userInfo["fixtureStage"] as? String ?? "unknown"; let kinds = ["missing", "string-complete", "typed-complete", "string-none", "string-weaker", "other"]; let kind = e.userInfo["fixtureProtection"] as? String ?? "other"; call.reject("Original audio export unavailable [" + domain + ":" + String(e.code) + ";" + (stages.contains(stage) ? stage : "unknown") + ";" + (kinds.contains(kind) ? kind : "other") + "]", "export_failed") }');
write(src+'SermonRecorderPlugin.swift',plugin);
// Instrument only the generated target. Each shipping protection operation and
// fail-closed check stays intact; diagnostics contain fixed stage/category names.
let audioCache=read('plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift','utf8');
audioCache=replace(audioCache,'        #if os(iOS)\n',`        #if os(iOS)
        let fixturePrefix = input == root ? "root-" : "copy-"
        var fixtureStage = "set"
        var fixtureProtection = "missing"
        do {
`);
audioCache=replace(audioCache,'        let attributes = try FileManager.default.attributesOfItem(atPath: input.path)',`        fixtureStage = "read"
        let attributes = try FileManager.default.attributesOfItem(atPath: input.path)
        let raw = attributes[.protectionKey]
        if raw == nil { fixtureProtection = "missing" }
        else if raw as? String == FileProtectionType.complete.rawValue { fixtureProtection = "string-complete" }
        else if raw as? FileProtectionType == .complete { fixtureProtection = "typed-complete" }
        else if raw as? String == FileProtectionType.none.rawValue { fixtureProtection = "string-none" }
        else if [FileProtectionType.completeUnlessOpen.rawValue, FileProtectionType.completeUntilFirstUserAuthentication.rawValue].contains(raw as? String ?? "") { fixtureProtection = "string-weaker" }
        else { fixtureProtection = "other" }
        fixtureStage = "verify"`);
audioCache=replace(audioCache,'        try url.setResourceValues(values)','        fixtureStage = "backup-set"\n        try url.setResourceValues(values)\n        fixtureStage = "backup-verify"');
audioCache=replace(audioCache,'        #endif\n',`        } catch {
            let e = error as NSError
            throw NSError(domain: e.domain, code: e.code, userInfo: ["fixtureStage": fixturePrefix + fixtureStage, "fixtureProtection": fixtureProtection])
        }
        #endif
`);
write(src+'OriginalAudioExportCache.swift',audioCache);
let parts=read('plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/SermonTranscriptionParts.swift','utf8');
parts=replace(parts,'"SermonTranscription"','"SermonScreenParts-'+source.slice(0,12)+'"');
parts=replace(parts,'URLSession.shared.uploadTask','ScreenTransport.session.uploadTask');
parts=replace(parts,'uploadURL.scheme == "https",','uploadURL.scheme == "https", uploadURL.host == "recorder.invalid", call.getString("accessToken") == "synthetic", call.getString("apiKey") == "synthetic",');
write(src+'SermonTranscriptionParts.swift',parts);
write(src+'Probe.swift',read(here+'Probe.swift','utf8').replaceAll('/*SOURCE_PREFIX*/',source.slice(0,12)).replaceAll('/*SOURCE*/',source).replaceAll('/*BUILD*/0',String(number)));
const audio=synthesize(dir+'www');write(dir+'speech.json',JSON.stringify(audio));
const record=await bundle(dir+'www',source,number);
record.nativeSourceHashes=Object.fromEntries(['SermonRecorderPlugin.swift','SermonTranscriptionParts.swift','TranscriptionUploadRegistry.swift','TranscriptionCacheCleanup.swift','OriginalAudioExportCache.swift','Probe.swift'].map(file=>[file,createHash('sha256').update(read(src+file)).digest('hex')]));
write(dir+'screen-check.json',JSON.stringify(record,null,2));
for(const name of ['main.js','screen.css','index.html','sample-en.m4a','sample-es.m4a'])copy(dir+'www/'+name,dir+'ios/App/App/public/'+name);
