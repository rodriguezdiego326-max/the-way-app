import Foundation
import UIKit
import CryptoKit
import Capacitor

private struct Fixture: Codable {
    let lang: String
    let seconds: Double
    let size: Int
    let hash: String
}
private struct FixtureManifest: Codable {
    let sourceCommit: String
    let shippingSourceSha256: String
    let fixtures: [Fixture]
}
private struct SavedProbe: Codable {
    var evidence: ProtectionEvidence
    var restartToken: String
    var lockToken: String?
}

@objc(SermonRecorderPlugin)
public final class SermonRecorderPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SermonRecorderPlugin"
    public let jsName = "SermonRecorder"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "armLock", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restart", returnType: CAPPluginReturnPromise)
    ]
    private let files = FileManager.default
    private let process = UUID().uuidString.lowercased()
    private var saved: SavedProbe?
    private var manifest: FixtureManifest?
    private var cache: OriginalAudioExportCache?
    private var initialized = false
    private var busy = false
    private var timer: Timer?
    private var task: UIBackgroundTaskIdentifier = .invalid
    private var lockObservation: (control: Bool, read: Bool, write: Bool)?
    private var lockExpired = false
    private var lockStartedAt: TimeInterval?
    private var firstByte = Data()
    private var observers = [NSObjectProtocol]()
    private var stageError: String?
    private var simulated: Bool {
        #if targetEnvironment(simulator)
        return true
        #else
        return false
        #endif
    }
    private var number: Int { Int(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "") ?? 0 }
    private var support: URL { files.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("SOLAPATHFileProtectionProbe", isDirectory: true).appendingPathComponent(ProbeIdentity.source, isDirectory: true).appendingPathComponent(String(number), isDirectory: true) }
    private var stateURL: URL { support.appendingPathComponent("state.json") }
    private var originals: URL { support.appendingPathComponent(saved!.evidence.run, isDirectory: true) }
    private var root: URL { files.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("SOLAPATHProtectionProbe-" + ProbeIdentity.source + "-" + saved!.evidence.run, isDirectory: true) }
    private func original(_ lang: String) -> URL { originals.appendingPathComponent("sample-" + lang + ".m4a") }
    private func copy(_ token: String) -> URL { root.appendingPathComponent("solapath-audio-" + token + ".m4a") }
    private var marker: URL { root.appendingPathComponent("unrelated-control.txt") }
    private var publicRoot: URL { Bundle.main.bundleURL.appendingPathComponent("public", isDirectory: true) }
    private func must(_ ok: Bool) throws { if !ok { throw ProtectionEvidence.Failure.invalidEvidence } }
    private func digest(_ url: URL) throws -> String {
        let h = try FileHandle(forReadingFrom: url); defer { try? h.close() }
        var hash = SHA256(); var bytes = 0
        while let part = try h.read(upToCount: 1024 * 1024), !part.isEmpty {
            bytes += part.count; try must(bytes <= 4 * 1024 * 1024); hash.update(data: part)
        }
        return hash.finalize().map { String(format: "%02x", $0) }.joined()
    }
    private func regular(_ url: URL) throws -> Bool {
        (try files.attributesOfItem(atPath: url.path)[.type] as? FileAttributeType) == .typeRegular
    }
    private func attributes(_ url: URL) throws -> Bool {
        let a = try files.attributesOfItem(atPath: url.path)
        let excluded = try url.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup
        return OriginalAudioExportCache.isCompleteProtection(a[.protectionKey]) && excluded == true
    }
    private func protectScaffold(_ url: URL) throws {
        // Diagnostic fixture/state files only. Shipping export protection is
        // tested by the unchanged cache implementation, not by this helper.
        if simulated { return }
        try files.setAttributes([.protectionKey: FileProtectionType.complete.rawValue], ofItemAtPath: url.path)
        var path = url; var v = URLResourceValues(); v.isExcludedFromBackup = true
        try path.setResourceValues(v); try must(try attributes(path))
    }
    private func persist() throws {
        guard let saved else { return }
        try saved.evidence.validate(source: ProbeIdentity.source, build: number, simulated: simulated)
        try files.createDirectory(at: support, withIntermediateDirectories: true)
        try protectScaffold(support)
        try JSONEncoder().encode(saved).write(to: stateURL, options: .atomic)
        try protectScaffold(stateURL)
        try report()
    }
    private func snapshot() -> [String: Any] {
        var out: [String: Any] = ["schemaVersion": 1, "sourceCommit": ProbeIdentity.source,
            "shippingSourceSha256": ProbeIdentity.shipping, "buildNumber": number,
            "simulator": simulated, "realProviderCalls": 0, "releaseReady": false,
            "deviceQualified": false, "stage": "stopped", "status": "STOPPED", "lockArmed": timer != nil]
        if let e = saved?.evidence,
           let bytes = try? JSONEncoder().encode(e), let fields = try? JSONSerialization.jsonObject(with: bytes) as? [String: Any] {
            out.merge(fields) { _, value in value }; out["deviceQualified"] = e.deviceQualified
            out["status"] = e.deviceQualified ? "PASS" : e.stage == .deviceRequired ? "DEVICE_REQUIRED" : e.stage == .stopped ? "STOPPED" : "INCOMPLETE"
        }
        if let stageError { out["failure"] = stageError }
        if let manifest { out["fixtures"] = manifest.fixtures.map { ["lang": $0.lang, "sha256": $0.hash, "seconds": $0.seconds, "size": $0.size] as [String: Any] } }
        return out
    }
    private func report() throws {
        let folder = files.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("FileProtectionDeviceEvidence", isDirectory: true)
        try files.createDirectory(at: folder, withIntermediateDirectories: true)
        try protectScaffold(folder)
        let url = folder.appendingPathComponent("result.json")
        try JSONSerialization.data(withJSONObject: snapshot(), options: [.sortedKeys]).write(to: url, options: .atomic)
        try protectScaffold(url)
    }
    private func failed(_ error: Error) {
        finishBackground()
        let ns = error as NSError
        stageError = "verification_incomplete:" + ns.domain + ":" + String(ns.code)
        saved?.evidence.stop(stageError!)
        // Failure to save evidence never creates a pass or removes original data.
        do { try persist(); if saved == nil { try report() } } catch { stageError = "evidence_write_incomplete" }
    }
    private func originalsMatch() throws -> Bool {
        guard let manifest else { return false }
        for f in manifest.fixtures {
            try must(try regular(original(f.lang)))
            if try digest(original(f.lang)) != f.hash { return false }
        }
        return true
    }
    private func validateInputs() throws {
        let bytes = try Data(contentsOf: publicRoot.appendingPathComponent("fixtures.json"))
        try must(bytes.count < 10000)
        let m = try JSONDecoder().decode(FixtureManifest.self, from: bytes)
        try must(m.sourceCommit == ProbeIdentity.source && m.shippingSourceSha256 == ProbeIdentity.shipping &&
            ProtectionEvidence.hex(m.sourceCommit, count: 40) && ProtectionEvidence.hex(m.shippingSourceSha256, count: 64) && number > 0)
        try must(m.fixtures.count == 2 && m.fixtures.map(\.lang).sorted() == ["en", "es"])
        for f in m.fixtures {
            try must(abs(f.seconds - 390) <= 0.05 && f.size > 1024 && f.size <= 4 * 1024 * 1024 && ProtectionEvidence.hex(f.hash, count: 64))
            let url = publicRoot.appendingPathComponent("sample-" + f.lang + ".m4a")
            try must(try regular(url)); try must(try digest(url) == f.hash)
            try must((try files.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.intValue == f.size)
        }
        manifest = m
    }
    private func start() throws {
        let e = ProtectionEvidence(sourceCommit: ProbeIdentity.source, buildNumber: number, simulator: simulated,
            run: UUID().uuidString.lowercased(), firstProcess: process, firstPid: ProcessInfo.processInfo.processIdentifier)
        saved = SavedProbe(evidence: e, restartToken: UUID().uuidString.lowercased())
        try persist()
        try files.createDirectory(at: originals, withIntermediateDirectories: false)
        // Simulator still invokes the unchanged cache; no attribute injection.
        for f in manifest!.fixtures { try files.copyItem(at: publicRoot.appendingPathComponent("sample-" + f.lang + ".m4a"), to: original(f.lang)) }
        cache = OriginalAudioExportCache(root: root)
        do {
            for f in manifest!.fixtures {
                let token = UUID().uuidString.lowercased()
                let result = try cache!.prepare(source: original(f.lang), token: token)
                try must(result.sizeBytes == Int64(f.size) && (try digest(result.url)) == f.hash)
                try must(try attributes(root)); try must(try attributes(result.url))
                try cache!.cleanupAbandoned(); try must(files.fileExists(atPath: result.url.path))
                var rejected = false
                do { _ = try cache!.prepare(source: original(f.lang), token: UUID().uuidString.lowercased()) } catch { rejected = true }
                try must(rejected)
                try cache!.cleanup(token: token); try cache!.cleanup(token: token)
                try must(!files.fileExists(atPath: result.url.path) && (try originalsMatch()))
            }
        } catch {
            if simulated {
                let ns = error as NSError
                let a = try files.attributesOfItem(atPath: root.path)
                // Qualify only this known fail-closed simulator limitation, not
                // an arbitrary build/runtime failure and not physical protection.
                if ns.domain == NSCocoaErrorDomain && ns.code == NSFileWriteNoPermissionError && a[.protectionKey] == nil {
                    saved!.evidence.stop("simulator_missing_protection_attribute", deviceRequired: true)
                    try persist(); return
                }
            }
            throw error
        }
        try must(!simulated)
        try protectScaffold(originals)
        for f in manifest!.fixtures { try protectScaffold(original(f.lang)) }
        try Data("independent-fixture-control".utf8).write(to: marker, options: .withoutOverwriting)
        let restart = try cache!.prepare(source: original("en"), token: saved!.restartToken)
        try cache!.cleanupAbandoned()
        try must(files.fileExists(atPath: restart.url.path) && (try Data(contentsOf: marker)) == Data("independent-fixture-control".utf8))
        try saved!.evidence.prepared(Dictionary(uniqueKeysWithValues: ProtectionEvidence.required[0..<8].map { ($0, true) }))
        try persist()
    }
    private func initialize() throws {
        guard !initialized else { return }
        initialized = true
        try validateInputs()
        for name in [UIApplication.protectedDataWillBecomeUnavailableNotification, UIApplication.protectedDataDidBecomeAvailableNotification, UIApplication.didBecomeActiveNotification] {
            observers.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in self?.tick() })
        }
        if !files.fileExists(atPath: stateURL.path) { try start(); return }
        try must(try regular(stateURL))
        let data = try Data(contentsOf: stateURL); try must(data.count < 20000)
        let s = try JSONDecoder().decode(SavedProbe.self, from: data)
        try s.evidence.validate(source: ProbeIdentity.source, build: number, simulated: simulated)
        try must(ProtectionEvidence.uuid(s.restartToken) && (s.lockToken == nil || ProtectionEvidence.uuid(s.lockToken!)))
        saved = s; cache = OriginalAudioExportCache(root: root)
        if s.evidence.stage == .relaunch && s.evidence.firstProcess != process {
            let exists = files.fileExists(atPath: copy(s.restartToken).path)
            if exists { try must(try digest(copy(s.restartToken)) == manifest!.fixtures.first(where: { $0.lang == "en" })!.hash) }
            try cache!.cleanupAbandoned()
            try must((try Data(contentsOf: marker)) == Data("independent-fixture-control".utf8))
            try saved!.evidence.relaunched(process: process, pid: ProcessInfo.processInfo.processIdentifier,
                present: exists, removed: !files.fileExists(atPath: copy(s.restartToken).path), originals: try originalsMatch())
            try persist()
        } else if s.evidence.stage == .lock || s.evidence.stage == .share || s.evidence.stage == .ready {
            // No evidence survives an unobserved interruption of a lock/share.
            try cache!.cleanupAbandoned(); throw ProtectionEvidence.Failure.invalidEvidence
        }
    }
    private func finishBackground() {
        timer?.invalidate(); timer = nil
        if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
    }
    private func denied(_ action: () throws -> Void) -> Bool {
        do { try action(); return false } catch { return protectionPermissionDenied(error) }
    }
    private func tick() {
        guard timer != nil || lockExpired else { return }
        guard let token = saved?.lockToken, saved?.evidence.stage == .lock else { return }
        let url = copy(token)
        if let started = lockStartedAt, ProcessInfo.processInfo.systemUptime - started >= 45 {
            lockExpired = true; finishBackground()
        }
        if !UIApplication.shared.isProtectedDataAvailable {
            if lockObservation == nil && !lockExpired {
                let control = (try? Data(contentsOf: publicRoot.appendingPathComponent("index.html")))?.isEmpty == false
                let read = denied { let h = try FileHandle(forReadingFrom: url); defer { try? h.close() }; _ = try h.read(upToCount: 1) }
                let write = denied { let h = try FileHandle(forWritingTo: url); defer { try? h.close() }; try h.seek(toOffset: 0); try h.write(contentsOf: firstByte); try h.synchronize() }
                lockObservation = (control, read, write)
            }
            return
        }
        guard lockObservation != nil || lockExpired else { return }
        finishBackground()
        do {
            guard let proof = lockObservation, !lockExpired else { throw ProtectionEvidence.Failure.invalidEvidence }
            let fixture = manifest!.fixtures.first(where: { $0.lang == "en" })!
            let restored = try digest(url) == fixture.hash && originalsMatch()
            let retained = try attributes(root) && attributes(url)
            try cache!.cleanup(token: token); try must(!files.fileExists(atPath: url.path))
            try saved!.evidence.unlocked(unavailable: true, control: proof.control, readDenied: proof.read,
                writeDenied: proof.write, restored: restored, attributes: retained)
            saved!.lockToken = nil; try persist()
        } catch { failed(error) }
    }
    private func perform(_ call: CAPPluginCall, _ action: @escaping () throws -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            do { try action() } catch { self.failed(error) }
            call.resolve(self.snapshot())
        }
    }
    @objc public func status(_ call: CAPPluginCall) {
        perform(call) { try self.initialize(); self.tick() }
    }
    @objc public func armLock(_ call: CAPPluginCall) {
        perform(call) {
            try self.initialize()
            try self.must(!self.simulated && !self.busy && self.timer == nil && self.saved?.evidence.stage == .lock && UIApplication.shared.isProtectedDataAvailable)
            let token = UUID().uuidString.lowercased()
            let result = try self.cache!.prepare(source: self.original("en"), token: token)
            try self.must(try self.attributes(result.url)); try self.must(try self.attributes(self.root))
            let reader = try FileHandle(forReadingFrom: result.url); defer { try? reader.close() }
            self.firstByte = try reader.read(upToCount: 1) ?? Data(); try self.must(self.firstByte.count == 1)
            self.saved!.lockToken = token; self.lockExpired = false; self.lockObservation = nil
            self.lockStartedAt = ProcessInfo.processInfo.systemUptime
            try self.persist()
            self.task = UIApplication.shared.beginBackgroundTask(withName: "OfflineProtectionCheck") { [weak self] in
                self?.lockExpired = true; self?.finishBackground()
            }
            try self.must(self.task != .invalid)
            self.timer = Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { [weak self] _ in self?.tick() }
            try self.report()
        }
    }
    @objc public func share(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            do {
                try self.initialize(); try self.must(!self.simulated && !self.busy && self.saved?.evidence.stage == .share)
                guard let presenter = self.bridge?.viewController, presenter.presentedViewController == nil else { throw ProtectionEvidence.Failure.invalidEvidence }
                let token = UUID().uuidString.lowercased()
                let result = try self.cache!.prepare(source: self.original("es"), token: token)
                try self.must(try self.attributes(result.url)); try self.must(try self.originalsMatch())
                self.busy = true
                let controller = UIActivityViewController(activityItems: [result.url], applicationActivities: nil)
                controller.excludedActivityTypes = [.assignToContact, .postToFacebook, .postToTwitter, .postToWeibo, .print]
                controller.popoverPresentationController?.sourceView = presenter.view
                controller.popoverPresentationController?.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
                controller.completionWithItemsHandler = { [weak self] _, completed, _, error in
                    DispatchQueue.main.async {
                        guard let self else { return }; self.busy = false
                        do {
                            try self.cache!.cleanup(token: token)
                            try self.saved!.evidence.shared(completed: completed, error: error != nil,
                                removed: !self.files.fileExists(atPath: result.url.path), originals: self.originalsMatch())
                            try self.persist()
                            // Destination-owned files are outside the app's control.
                            // A completed callback proves OS handoff, not later destination contents.
                        } catch { self.failed(error) }
                        call.resolve(self.snapshot())
                    }
                }
                presenter.present(controller, animated: true)
            } catch { self.failed(error); call.resolve(self.snapshot()) }
        }
    }
    @objc public func restart(_ call: CAPPluginCall) {
        perform(call) {
            try self.initialize(); try self.must(!self.busy && self.timer == nil && UIApplication.shared.isProtectedDataAvailable)
            guard let s = self.saved else { throw ProtectionEvidence.Failure.invalidEvidence }
            try s.evidence.validate(source: ProbeIdentity.source, build: self.number, simulated: self.simulated)
            // Delete only this validated generated fixture namespace, with no
            // recursive delete and no access to the app's real recordings/store.
            try OriginalAudioExportCache(root: self.root).cleanupAbandoned()
            if self.files.fileExists(atPath: self.marker.path) { try self.must(try self.regular(self.marker)); try self.files.removeItem(at: self.marker) }
            for f in self.manifest!.fixtures {
                let url = self.original(f.lang)
                if self.files.fileExists(atPath: url.path) { try self.must(try self.regular(url)); try self.files.removeItem(at: url) }
            }
            for directory in [self.originals, self.root] {
                if self.files.fileExists(atPath: directory.path) {
                    try self.must(try self.files.contentsOfDirectory(atPath: directory.path).isEmpty)
                    try self.files.removeItem(at: directory)
                }
            }
            try self.files.removeItem(at: self.stateURL)
            self.stageError = nil; self.lockExpired = false; self.lockObservation = nil
            try self.start()
        }
    }
}
