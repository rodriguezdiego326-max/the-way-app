import Foundation
import Capacitor

// No recording, playback or arbitrary file access in the staging bridge.
@objc(SermonRecorderPlugin)
public class SermonRecorderPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SermonRecorderPlugin"
    public let jsName = "SermonRecorder"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "probe", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "prepareTranscriptionParts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cleanupTranscriptionParts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "uploadTranscriptionPart", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelTranscriptionUploads", returnType: CAPPluginReturnPromise)
    ]
    let transcriptionUploads = TranscriptionUploadRegistry()
    func fileURL(for fileName: String) -> URL? {
        guard fileName == "probe.m4a" else { return nil }
        let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("RecorderProbe", isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var directory = folder
            var flags = URLResourceValues()
            flags.isExcludedFromBackup = true
            try directory.setResourceValues(flags)
            return folder.appendingPathComponent(fileName)
        } catch { return nil }
    }
}
