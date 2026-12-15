// Included only in the generated physical fixture's Probe.swift.
// Test-only, fixed source-specific filenames; no user-provided URL or path.
import UIKit
import Darwin

@MainActor
private final class PhysicalProofSession {
    static let shared = PhysicalProofSession()
    private let fm = FileManager.default
    private var phase = "initial"
    private var preparation: [String: Any] = [:]
    private var lockProof: [String: Any] = [:]
    private var unlockProof: [String: Any] = [:]
    private var shareProof: [String: Any] = [:]
    private var timer: Timer?
    private var background: UIBackgroundTaskIdentifier = .invalid
    private var deadline: Date = .distantPast
    private var waiting: CAPPluginCall?

    private var folder: URL {
        fm.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("PhysicalEvidence-/*SOURCE_PREFIX*/", isDirectory: true)
    }
    private var output: URL {
        fm.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("SermonAudioExports-/*SOURCE_PREFIX*/", isDirectory: true)
            .appendingPathComponent("solapath-audio-60000000-0000-4000-8000-000000000001.m4a")
    }
    private var marker: URL { folder.appendingPathComponent("restart-ready.json") }
    private var hashMarker: URL { folder.appendingPathComponent("restart-ready.sha256") }
    private var final: URL { folder.appendingPathComponent("physical-result.json") }
    private var fixture: URL { Bundle.main.bundleURL.appendingPathComponent("public/sample-en.m4a") }
    private var binding: URL { Bundle.main.bundleURL.appendingPathComponent("public/physical-binding.json") }
    private var process: [String: Any] { ["pid": ProcessInfo.processInfo.processIdentifier, "nonce": ScreenRestartFixture.processNonce] }

    private func check(_ condition: Bool) throws {
        guard condition else { throw URLError(.cannotDecodeContentData) }
    }
    private func hash(_ data: Data) -> String { SHA256.hash(data: data).map { String(format:"%02x",$0) }.joined() }
    private func hashFile(_ url: URL) throws -> String {
        let attributes = try fm.attributesOfItem(atPath: url.path)
        try check(attributes[.type] as? FileAttributeType == .typeRegular)
        let size = (attributes[.size] as? NSNumber)?.int64Value ?? -1
        try check(size > 0 && size <= 32 * 1024 * 1024)
        let reader = try FileHandle(forReadingFrom: url)
        defer { try? reader.close() }
        let data = try reader.readToEnd() ?? Data()
        try check(Int64(data.count) == size)
        return hash(data)
    }
    private func metadata(_ url: URL, directory: Bool = false) throws {
        let attrs = try fm.attributesOfItem(atPath: url.path)
        try check(attrs[.type] as? FileAttributeType == (directory ? .typeDirectory : .typeRegular))
        var fresh = url
        fresh.removeAllCachedResourceValues()
        let flags = try fresh.resourceValues(forKeys: directory ? [.isExcludedFromBackupKey] : [.fileProtectionKey,.isExcludedFromBackupKey])
        try check(flags.isExcludedFromBackup == true)
        if !directory {
            try check((attrs[.protectionKey] as? String) == FileProtectionType.complete.rawValue)
            try check(flags.fileProtection == .complete)
        }
    }
    private func exclude(_ url: URL) throws {
        var fresh = url
        var flags = URLResourceValues()
        flags.isExcludedFromBackup = true
        try fresh.setResourceValues(flags)
    }
    private func safeFolder() throws {
        try fm.createDirectory(at: folder, withIntermediateDirectories: true)
        try check(try fm.attributesOfItem(atPath: folder.path)[.type] as? FileAttributeType == .typeDirectory)
        try exclude(folder)
        try metadata(folder, directory: true)
    }
    private func writeProtected(_ data: Data, to url: URL) throws {
        try safeFolder()
        // Do not overwrite a partial or prior receipt. Crash here must stop.
        try data.write(to: url, options: [.withoutOverwriting,.completeFileProtection])
        try exclude(url)
        try metadata(url)
        try check(try Data(contentsOf:url) == data)
    }
    private func bindingValues() throws -> [String: Any] {
        let bytes = try Data(contentsOf: binding)
        guard let value = try JSONSerialization.jsonObject(with: bytes) as? [String:Any] else { throw URLError(.badURL) }
        let expectedHash = try hashFile(fixture)
        try check(value["sourceCommit"] as? String == "/*SOURCE*/")
        try check(value["buildNumber"] as? Int == /*BUILD*/0)
        try check(Bundle.main.bundleIdentifier == "org.solapath.fixture.audioprotection")
        try check(Bundle.main.object(forInfoDictionaryKey:"CFBundleVersion") as? String == String(/*BUILD*/0))
        try check(value["fixtureSha256"] as? String == expectedHash)
        try check(value["cacheSha256"] as? String == "333a7bae45eaa88fbddfa68d0e9d6f0f6bc2fa889f748d0b666aa51d314f04fd")
        return ["sourceCommit":"/*SOURCE*/","buildNumber":/*BUILD*/0,"bundleId":"org.solapath.fixture.audioprotection",
                "cacheSha256":value["cacheSha256"] as! String,"generatedModuleManifestSha256":hash(bytes),"fixtureSha256":expectedHash]
    }
    private func verifyCopy(_ original: URL) throws -> [String: Any] {
        try metadata(output.deletingLastPathComponent(),directory:true)
        try metadata(output)
        let expected = try hashFile(fixture)
        let copyHash = try hashFile(output), originalHash = try hashFile(original)
        try check(copyHash == expected && originalHash == expected)
        return ["legacyComplete":true,"freshURLComplete":true,"regularFile":true,"fileBackupExcluded":true,
                "directoryType":true,"directoryBackupExcluded":true,"directoryProtectionClaimed":false,
                "activeTokenPreserved":true,"copySha256":copyHash,"originalSha256":originalHash]
    }
    private func stopTimer() {
        timer?.invalidate()
        timer = nil
        if background != .invalid { UIApplication.shared.endBackgroundTask(background); background = .invalid }
    }
    private func stop(_ message: String) {
        phase = "stopped"
        stopTimer()
        waiting?.reject(message,"physical_fixture")
        waiting = nil
    }
    private func beginLock(_ call: CAPPluginCall, original: URL) throws {
        try check(phase == "prepared" && UIApplication.shared.isProtectedDataAvailable)
        phase = "locking"
        waiting = call
        deadline = Date().addingTimeInterval(45)
        background = UIApplication.shared.beginBackgroundTask(withName:"Generated physical denial check") { [weak self] in
            Task { @MainActor in if self?.phase == "locking" { self?.stop("Lock observation expired") } }
        }
        guard background != .invalid else { stop("Background observation unavailable"); return }
        timer = Timer.scheduledTimer(withTimeInterval:0.25,repeats:true) { [weak self] _ in
            Task { @MainActor in self?.tick(original:original) }
        }
    }
    private func tick(original: URL) {
        guard phase == "locking" else { return }
        guard Date() <= deadline else { stop("Lock observation timed out"); return }
        if !UIApplication.shared.isProtectedDataAvailable {
            if !lockProof.isEmpty { return }
            // O_NOFOLLOW and a fresh descriptor; neither cached Data nor a pre-lock handle.
            let fd = Darwin.open(output.path, O_RDONLY | O_NOFOLLOW)
            var denial = errno
            if fd >= 0 {
                var byte: UInt8 = 0
                let result = Darwin.read(fd,&byte,1)
                denial = errno
                _ = Darwin.close(fd)
                guard result < 0 else { stop("Fresh protected read unexpectedly succeeded"); return }
            }
            guard denial == EACCES || denial == EPERM else { stop("Fresh read failed for unverified reason"); return }
            lockProof = ["protectedDataUnavailable":true,"freshDescriptorAttempted":true,"freshDescriptorDenied":true,
                         "denialCategory":denial == EACCES ? "permission_denied" : "operation_not_permitted"]
            return
        }
        guard !lockProof.isEmpty else { return }
        do {
            let again = try verifyCopy(original)
            unlockProof = ["protectedDataAvailable":true,"freshDescriptorReadable":true,
               "legacyComplete":true,"freshURLComplete":true,"fileBackupExcluded":true,
               "copySha256":again["copySha256"]!,"originalSha256":again["originalSha256"]!]
            phase = "unlocked"
            stopTimer()
            waiting?.resolve(["lock":lockProof,"unlock":unlockProof])
            waiting = nil
        } catch { stop("Unlock byte or attribute verification failed") }
    }
    private func localActivity(original: URL) throws -> [String:Any] {
        try check(phase == "unlocked" && UIApplication.shared.isProtectedDataAvailable)
        let proof = try verifyCopy(original)
        let expected = proof["copySha256"] as! String
        // Explicit selected local UIKit activity, invoked directly. No share
        // sheet, UIActivityViewController, external apps, or network destinations.
        let verifier = PhysicalLocalActivity(expectedURL:output,expectedHash:expected)
        let items: [Any] = [output]
        try check(verifier.canPerform(withActivityItems:items))
        verifier.prepare(withActivityItems:items)
        verifier.perform()
        try check(verifier.completed && verifier.observedHash == expected)
        shareProof = ["selectedLocalVerifier":true,"completed":true,"selectedCopyOnly":true,"sha256":expected]
        phase = "shared"
        return shareProof
    }
    private func persistReady(original: URL) throws -> [String:Any] {
        try check(phase == "shared")
        _ = try verifyCopy(original)
        var seed = try bindingValues()
        seed["processNonce"] = ScreenRestartFixture.processNonce
        seed["pid"] = ProcessInfo.processInfo.processIdentifier
        seed["first"] = process
        seed["preparation"] = preparation
        seed["lock"] = lockProof
        seed["unlock"] = unlockProof
        seed["localShare"] = shareProof
        seed["abandonedCopyExistedBeforeTermination"] = true
        // Fixed synthetic owner/recording bindings for independently checked JS journals.
        seed["recordingNames"] = ScreenRestartFixture.names + ScreenRestartFixture.accountFiles
        seed["syntheticOwners"] = ["6193edc1-4755-45af-97a4-01011ba076d1","b17e9d73-8204-4d38-ade7-2ca81daedb33","60000000-0000-4000-8000-000000000011"]
        let bytes = try JSONSerialization.data(withJSONObject:seed,options:[.sortedKeys])
        let digest = hash(bytes)
        try writeProtected(bytes,to:marker)
        try writeProtected(Data(digest.utf8),to:hashMarker)
        phase = "restart"
        return ["seedSha256":digest]
    }
    private func reopen() throws -> [String:Any] {
        try check(UIApplication.shared.isProtectedDataAvailable)
        try metadata(folder,directory:true)
        try metadata(marker)
        try metadata(hashMarker)
        let bytes = try Data(contentsOf:marker)
        let saved = try String(contentsOf:hashMarker,encoding:.utf8)
        try check(saved == hash(bytes))
        guard let seed = try JSONSerialization.jsonObject(with:bytes) as? [String:Any],
              let first = seed["first"] as? [String:Any], let oldPid = first["pid"] as? Int,
              let oldNonce = first["nonce"] as? String else { throw URLError(.badURL) }
        try check(oldPid > 0 && oldPid != Int(ProcessInfo.processInfo.processIdentifier))
        try check(UUID(uuidString:oldNonce) != nil && oldNonce != ScreenRestartFixture.processNonce)
        try check(seed["processNonce"] as? String == oldNonce && seed["pid"] as? Int == oldPid)
        let expectedBinding = try bindingValues()
        for key in ["sourceCommit","bundleId","cacheSha256","generatedModuleManifestSha256","fixtureSha256"] {
            try check(seed[key] as? String == expectedBinding[key] as? String)
        }
        try check(seed["buildNumber"] as? Int == /*BUILD*/0)
        try check(seed["recordingNames"] as? [String] == ScreenRestartFixture.names + ScreenRestartFixture.accountFiles)
        try check(seed["syntheticOwners"] as? [String] == ["6193edc1-4755-45af-97a4-01011ba076d1","b17e9d73-8204-4d38-ade7-2ca81daedb33","60000000-0000-4000-8000-000000000011"])
        try check(seed["abandonedCopyExistedBeforeTermination"] as? Bool == true)
        // The shipping plugin.load() already ran the abandoned-cache sweep.
        // Distinguish not-found from an unreadable/unobservable path.
        do { _ = try fm.attributesOfItem(atPath:output.path); throw URLError(.fileIsDirectory) }
        catch let error as NSError {
            try check((error.domain == NSCocoaErrorDomain && [NSFileReadNoSuchFileError,NSFileNoSuchFileError].contains(error.code)) ||
                (error.domain == NSPOSIXErrorDomain && error.code == Int(ENOENT)))
        }
        phase = "reopened"
        return ["seed":seed,"restart":["first":first,"second":process,"persistedSeedSha256":saved,
          "reopenedSeedSha256":hash(bytes),"abandonedCopyExistedBeforeTermination":true,"seedProtectedAndExcluded":true,"sourceBoundSeed":true]]
    }
    func handle(_ name: String, call: CAPPluginCall, original: URL?) {
        #if targetEnvironment(simulator)
        if name == "simulatorBoundary" {
            do {
                // Negative-only simulator receipt; never a physical receipt.
                guard call.getString("status") == "ALL_PHYSICAL_PHASES_REJECTED" else { throw URLError(.badURL) }
                let target = fm.urls(for:.documentDirectory,in:.userDomainMask)[0].appendingPathComponent("PhysicalSimulatorBlocked-/*SOURCE_PREFIX*/.json")
                let report: [String:Any] = ["sourceCommit":"/*SOURCE*/","buildNumber":/*BUILD*/0,"simulator":true,
                    "status":"ALL_PHYSICAL_PHASES_REJECTED","physicalQualified":false,"signingEligible":false,"releaseReady":false]
                try JSONSerialization.data(withJSONObject:report,options:[.sortedKeys]).write(to:target,options:.withoutOverwriting)
                call.resolve()
            } catch { call.reject("Negative simulator receipt failed","physical_fixture") }
        } else { call.reject("Physical device required","physical_fixture") }
        #else
        do {
            switch name {
            case "binding": call.resolve(try bindingValues())
            case "state":
                if fm.fileExists(atPath:final.path) {
                    try metadata(final)
                    guard let record = try JSONSerialization.jsonObject(with:Data(contentsOf:final)) as? [String:Any] else { throw URLError(.badURL) }
                    call.resolve(["terminal":record]); return
                }
                call.resolve(["hasSeed":fm.fileExists(atPath:marker.path)])
            case "prepared":
                try check(phase == "initial")
                guard let original = original else { throw URLError(.badURL) }
                preparation = try verifyCopy(original)
                phase = "prepared"
                call.resolve(preparation)
            case "lock":
                guard let original = original else { throw URLError(.badURL) }
                try beginLock(call,original:original)
            case "localActivity":
                guard let original = original else { throw URLError(.badURL) }
                call.resolve(try localActivity(original:original))
            case "persistReady":
                guard let original = original else { throw URLError(.badURL) }
                call.resolve(try persistReady(original:original))
            case "reopen": call.resolve(try reopen())
            case "terminal":
                guard let report = call.getString("report"), report.utf8.count < 20000,
                    let data = report.data(using:.utf8),
                    let decoded = try JSONSerialization.jsonObject(with:data) as? [String:Any],
                    let status = decoded["status"] as? String,
                    status == "STOPPED" || (status == "PHYSICAL_FIXTURE_TEST_PASS" && phase == "reopened") else { throw URLError(.badURL) }
                try check(decoded["sourceCommit"] as? String == "/*SOURCE*/")
                try check(decoded["buildNumber"] as? Int == /*BUILD*/0)
                try check(decoded["signingEligible"] as? Bool == false && decoded["releaseReady"] as? Bool == false)
                try writeProtected(data,to:final)
                phase = "terminal"
                call.resolve(["receiptSha256":hash(data)])
            default: throw URLError(.unsupportedURL)
            }
        } catch { call.reject("Physical fixture phase failed: "+name,"physical_fixture") }
        #endif
    }
}

@MainActor
private final class PhysicalLocalActivity: UIActivity {
    private let expectedURL: URL
    private let expectedHash: String
    private var selected: URL?
    private(set) var observedHash: String?
    private(set) var completed = false
    init(expectedURL: URL, expectedHash: String) { self.expectedURL = expectedURL; self.expectedHash = expectedHash; super.init() }
    override var activityType: UIActivity.ActivityType? { UIActivity.ActivityType("org.solapath.fixture.integrated-local") }
    override var activityTitle: String? { "Verify generated copy locally" }
    override func canPerform(withActivityItems activityItems: [Any]) -> Bool {
        activityItems.count == 1 && (activityItems.first as? URL) == expectedURL
    }
    override func prepare(withActivityItems activityItems: [Any]) {
        selected = canPerform(withActivityItems:activityItems) ? activityItems.first as? URL : nil
    }
    override func perform() {
        if let url = selected, url == expectedURL,
           let reader = try? FileHandle(forReadingFrom:url) {
            defer { try? reader.close() }
            if let data = try? reader.readToEnd() {
                observedHash = SHA256.hash(data:data).map { String(format:"%02x",$0) }.joined()
                completed = observedHash == expectedHash
            }
        }
        activityDidFinish(completed)
    }
}
