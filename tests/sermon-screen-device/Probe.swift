import Foundation
import CryptoKit
import Capacitor

// Isolated staging fixture transport: every request is intercepted; no fallback.
final class ScreenTransport: URLProtocol {
    static let lock = NSLock()
    static var hold = false
    static var pending = 0
    static var started = 0
    static var stopped = 0
    private var held = false
    static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ScreenTransport.self]
        return URLSession(configuration: config)
    }()
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url, url.scheme == "https", url.host == "recorder.invalid",
              request.httpMethod == "POST",
              url.path.range(of: "^/storage/v1/object/sermon-transcription-temp/[0-9a-f-]{36}/[0-9a-f-]{36}/part-[01]\\.m4a$", options: [.regularExpression, .caseInsensitive]) != nil else {
            client?.urlProtocol(self, didFailWithError: URLError(.badURL)); return
        }
        Self.lock.lock()
        Self.started += 1
        held = Self.hold
        if held { Self.pending += 1 }
        Self.lock.unlock()
        if held { return }
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {
        Self.lock.lock()
        if held { held = false; Self.pending -= 1; Self.stopped += 1 }
        Self.lock.unlock()
    }
}

// Test-only generated files, confined to the source-specific fixture directory.
private enum ScreenRestartFixture {
    static let names = [1,2,3,4,5,7].map { "50000000-0000-4000-8000-00000000000\($0).m4a" }
    static let accountFiles = [8,9].map { "50000000-0000-4000-8000-00000000000\($0).m4a" }
    static let processNonce = UUID().uuidString
}
extension SermonRecorderPlugin {
    func restartEvidence(_ request: String) throws -> [String: Any] {
        #if targetEnvironment(simulator)
        let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let evidence = documents.appendingPathComponent("ScreenCheckEvidence", isDirectory: true)
        try FileManager.default.createDirectory(at: evidence, withIntermediateDirectories: true)
        let marker = evidence.appendingPathComponent("restart-ready.json")
        let ids = ScreenRestartFixture.names
        let sample = Bundle.main.bundleURL.appendingPathComponent("public/sample-en.m4a")
        let sourceBytes = try Data(contentsOf: sample)
        let corrupt = Data("bounded unreadable fixture".utf8)
        var audioProtection: [String: Any] = [:]
        switch request {
        case "seedFiles":
            guard !FileManager.default.fileExists(atPath: marker.path) else { throw URLError(.badURL) }
            for (index, name) in ids.enumerated() {
                guard let dest = fileURL(for: name), !FileManager.default.fileExists(atPath: dest.path) else { throw URLError(.badURL) }
                try (index == 1 ? corrupt : sourceBytes).write(to: dest, options: .withoutOverwriting)
            }
            for name in ScreenRestartFixture.accountFiles {
                guard let dest = fileURL(for: name), !FileManager.default.fileExists(atPath: dest.path) else { throw URLError(.badURL) }
                try sourceBytes.write(to: dest, options: .withoutOverwriting)
            }
        case "verifyAccountIntact", "verifyAccountErased":
            for name in ScreenRestartFixture.accountFiles {
                guard let dest = fileURL(for: name) else { throw URLError(.badURL) }
                if request == "verifyAccountErased" {
                    guard !FileManager.default.fileExists(atPath: dest.path) else { throw URLError(.badURL) }
                } else {
                    guard try Data(contentsOf: dest) == sourceBytes else { throw URLError(.badURL) }
                }
            }
        case "audioExportPrepared", "audioExportAbsent":
            let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("SermonAudioExports-/*SOURCE_PREFIX*/", isDirectory: true)
            let copy = cache.appendingPathComponent("solapath-audio-60000000-0000-4000-8000-000000000001.m4a")
            guard let original = fileURL(for: ids[4]), try Data(contentsOf: original) == sourceBytes else { throw URLError(.badURL) }
            if request == "audioExportPrepared" {
                guard try Data(contentsOf: copy) == sourceBytes else { throw URLError(.badURL) }
                // Directories are type/exclusion boundaries only. Independently
                // read both regular-file protection APIs using fresh resources.
                let directory = try FileManager.default.attributesOfItem(atPath: cache.path)
                let attributes = try FileManager.default.attributesOfItem(atPath: copy.path)
                var freshDirectory = cache
                var freshCopy = copy
                freshDirectory.removeAllCachedResourceValues()
                freshCopy.removeAllCachedResourceValues()
                let folderValues = try freshDirectory.resourceValues(forKeys: [.isExcludedFromBackupKey])
                let fileValues = try freshCopy.resourceValues(forKeys: [.fileProtectionKey, .isExcludedFromBackupKey])
                guard directory[.type] as? FileAttributeType == .typeDirectory,
                      folderValues.isExcludedFromBackup == true,
                      attributes[.type] as? FileAttributeType == .typeRegular,
                      (attributes[.protectionKey] as? String) == FileProtectionType.complete.rawValue,
                      fileValues.fileProtection == .complete,
                      fileValues.isExcludedFromBackup == true else { throw URLError(.noPermissionsToReadFile) }
                audioProtection = ["completeRawValue": true, "completeURLValue": true, "excludedFromBackup": true,
                                   "directoryTypeAndExcluded": true, "directoryProtectionClaimed": false,
                                   "previousTypedCastAccepted": attributes[.protectionKey] as? FileProtectionType == .complete]
            } else {
                guard !FileManager.default.fileExists(atPath: copy.path) else { throw URLError(.badURL) }
            }
        case "ready":
            let details: [String: Any] = ["sourceCommit": "/*SOURCE*/", "buildNumber": /*BUILD*/0, "processNonce": ScreenRestartFixture.processNonce, "pid": ProcessInfo.processInfo.processIdentifier]
            try JSONSerialization.data(withJSONObject: details).write(to: marker, options: .atomic)
        case "verify", "verifyDeleted", "cleanup":
            for (index, name) in ids.enumerated() {
                guard let dest = fileURL(for: name) else { throw URLError(.badURL) }
                if index == 5 && request != "verify" {
                    guard !FileManager.default.fileExists(atPath: dest.path) else { throw URLError(.badURL) }
                    continue
                }
                guard try Data(contentsOf: dest) == (index == 1 ? corrupt : sourceBytes) else { throw URLError(.badURL) }
            }
            if request == "cleanup" {
                for name in ids.dropLast() {
                    guard let dest = fileURL(for: name) else { throw URLError(.badURL) }
                    try FileManager.default.removeItem(at: dest)
                }
            }
        case "state": break
        default: throw URLError(.badURL)
        }
        var prior: [String: Any] = [:]
        if FileManager.default.fileExists(atPath: marker.path) {
            guard let decoded = try JSONSerialization.jsonObject(with: Data(contentsOf: marker)) as? [String: Any],
                decoded["sourceCommit"] as? String == "/*SOURCE*/", decoded["buildNumber"] as? Int == /*BUILD*/0 else { throw URLError(.badURL) }
            prior = decoded
        }
        return ["prior": prior, "processNonce": ScreenRestartFixture.processNonce, "pid": ProcessInfo.processInfo.processIdentifier, "audioProtection": audioProtection]
        #else
        throw URLError(.unsupportedURL)
        #endif
    }

    @objc func probe(_ call: CAPPluginCall) {
        do {
            if let phase = call.getString("restartPhase") {
                call.resolve(try restartEvidence(phase))
                return
            }
            let names = ["a.m4a", "next.m4a", "peer.m4a"]
            let cache = Self.transcriptionCacheFolder(token: "marker").deletingLastPathComponent()
            func temporaryCount() -> Int {
                let items = FileManager.default.enumerator(at: cache, includingPropertiesForKeys: [.isRegularFileKey])
                return (items?.allObjects as? [URL] ?? []).filter { (try? $0.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true }.count
            }
            if call.getBool("prepare") == true {
                guard temporaryCount() == 0, let language = call.getString("language"), ["en", "es"].contains(language) else { throw URLError(.badURL) }
                for name in names {
                    let selected = name == "a.m4a" ? language : "en"
                    let source = Bundle.main.bundleURL.appendingPathComponent("public/sample-\(selected).m4a")
                    guard let destination = fileURL(for: name) else { throw URLError(.badURL) }
                    try Data(contentsOf: source).write(to: destination, options: .atomic)
                    try Data(selected.utf8).write(to: destination.appendingPathExtension("language"), options: .atomic)
                }
                ScreenTransport.lock.lock()
                ScreenTransport.hold = false
                ScreenTransport.started = 0
                ScreenTransport.stopped = 0
                ScreenTransport.lock.unlock()
            }
            if let hold = call.getBool("holdUploads") {
                ScreenTransport.lock.lock(); ScreenTransport.hold = hold; ScreenTransport.lock.unlock()
            }
            var intact = true
            if let expected = call.getArray("expected", String.self) {
                guard Set(expected).isSubset(of: Set(names)) else { throw URLError(.badURL) }
                for name in names {
                    guard let file = fileURL(for: name) else { throw URLError(.badURL) }
                    if expected.contains(name) {
                        let language = String(data: try Data(contentsOf: file.appendingPathExtension("language")), encoding: .utf8)!
                        guard ["en", "es"].contains(language) else { throw URLError(.badURL) }
                        let source = Bundle.main.bundleURL.appendingPathComponent("public/sample-\(language).m4a")
                        let expectedHash = SHA256.hash(data: try Data(contentsOf: source))
                        let actualHash = SHA256.hash(data: try Data(contentsOf: file))
                        intact = intact && expectedHash == actualHash
                    } else { intact = intact && !FileManager.default.fileExists(atPath: file.path) }
                }
            }
            if call.getBool("finish") == true {
                guard temporaryCount() == 0 else { throw URLError(.cannotRemoveFile) }
                for name in names {
                    guard let file = fileURL(for: name) else { throw URLError(.badURL) }
                    if FileManager.default.fileExists(atPath: file.path) { try FileManager.default.removeItem(at: file) }
                    let marker = file.appendingPathExtension("language")
                    if FileManager.default.fileExists(atPath: marker.path) { try FileManager.default.removeItem(at: marker) }
                }
            }
            if let report = call.getString("report") {
                guard report.utf8.count < 20000, let data = report.data(using: .utf8),
                      let object = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                      object["sourceCommit"] as? String == "/*SOURCE*/",
                      object["buildNumber"] as? Int == /*BUILD*/0,
                      ["PASS", "STOPPED"].contains(object["status"] as? String ?? "") else { throw URLError(.badURL) }
                let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("ScreenCheckEvidence", isDirectory: true)
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                var safe = folder; var flags = URLResourceValues(); flags.isExcludedFromBackup = true; try safe.setResourceValues(flags)
                try data.write(to: folder.appendingPathComponent("result.json"), options: .atomic)
            }
            let token = call.getString("token") ?? ""
            let removed = UUID(uuidString: token) != nil && !FileManager.default.fileExists(atPath: Self.transcriptionCacheFolder(token: token).path)
            ScreenTransport.lock.lock()
            let pending = ScreenTransport.pending, started = ScreenTransport.started, stopped = ScreenTransport.stopped
            ScreenTransport.lock.unlock()
            #if targetEnvironment(simulator)
            let simulator = true
            #else
            let simulator = false
            #endif
            call.resolve(["simulator": simulator, "removed": removed, "originalsIntact": intact,
                          "temporaryFiles": temporaryCount(), "pendingUploads": pending, "startedUploads": started, "stoppedUploads": stopped])
        } catch { call.reject("Generated screen fixture verification failed", "screen_fixture") }
    }
}
