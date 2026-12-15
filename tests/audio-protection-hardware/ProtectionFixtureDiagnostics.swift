import Foundation
import UIKit
import SwiftUI
import CryptoKit
import Darwin

// Test-only app; intentionally independent of the signed SOLAPATH app,
// its account stores, native microphone plugin, capabilities and credentials.
private let sourceCommit = "SOURCE_COMMIT_PLACEHOLDER"
private let cacheSHA256 = "CACHE_SHA_PLACEHOLDER"
private let fixtureSHA256 = "FIXTURE_SHA_PLACEHOLDER"
private let diagnosticCacheSHA256 = "TRACE_DIGEST_PLACEHOLDER"
private let token = "60000000-0000-4000-8000-000000000021"
private let processNonce = UUID().uuidString
private let processID = ProcessInfo.processInfo.processIdentifier
private let receiverType = UIActivity.ActivityType("org.solapath.fixture.verify-generated-audio")

private enum FixtureError: Error { case invalid }
private func require(_ condition: Bool) throws { if !condition { throw FixtureError.invalid } }
private func digest(_ url: URL) throws -> String {
    let data = try Data(contentsOf: url)
    try require(!data.isEmpty && data.count <= 2 * 1024 * 1024)
    return SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}
private func permissionDenied(_ error: Error) -> Bool {
    let e = error as NSError
    if e.domain == NSCocoaErrorDomain && e.code == NSFileReadNoPermissionError { return true }
    if e.domain == NSPOSIXErrorDomain && [Int(EACCES), Int(EPERM)].contains(e.code) { return true }
    if let inner = e.userInfo[NSUnderlyingErrorKey] as? NSError, inner !== e {
        return inner.domain == NSPOSIXErrorDomain && [Int(EACCES), Int(EPERM)].contains(inner.code)
    }
    return false
}
private func completeAndExcluded(_ url: URL, _ type: FileAttributeType, trace: ((String) -> Void)? = nil) throws -> Bool {
    trace?("attributes")
    let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
    var fresh = url
    fresh.removeAllCachedResourceValues()
    trace?("backup_read")
    let excluded = try fresh.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true
    trace?("file_type")
    guard attributes[.type] as? FileAttributeType == type else { return false }
    trace?("complete_protection")
    guard OriginalAudioExportCache.isCompleteProtection(attributes[.protectionKey]) else { return false }
    trace?("backup_exclusion")
    return excluded
}
private struct Receipt: Codable {
    let sourceCommit: String
    let cacheSHA256: String
    let fixtureSHA256: String
    let diagnosticCacheSHA256: String
    let diagnosticOnly: Bool
    let initialProcessNonce: String
    let initialProcessID: Int32
    let simulator: Bool
    let realProviderCalls: Int
    let shareScope: String
    var finalProcessNonce: String? = nil
    var finalProcessID: Int32? = nil
    let directoryCompleteAndExcluded: Bool
    let copyCompleteAndExcluded: Bool
    let originalAndCopyHashMatch: Bool
    let protectedDataUnavailableObserved: Bool
    let freshOpenDeniedWhileUnavailable: Bool
    let readableAfterUnlock: Bool
    let localShareActivityCompleted: Bool
    var differentProcessObserved = false
    var abandonedCopyRemoved = false
    var originalAndUnrelatedPreserved = false
    var repeatedCleanupSafe = false
    var completed = false
}

@MainActor
private final class FixtureModel: ObservableObject {
    @Published var status = "Ready — generated audio only"
    @Published var instructions = "Tap Prepare, then follow the on-screen lock, unlock, share and restart steps."
    @Published var phase = "ready"
    @Published var diagnostic = ""
    @Published var shareURL: URL?
    @Published var showingShare = false
    private let fm = FileManager.default
    private let nonce = processNonce
    private let base: URL
    private let root: URL
    private let original: URL
    private let control: URL
    private let marker: URL
    private let output: URL
    private let cache: OriginalAudioExportCache
    private var timer: Timer?
    private var background: UIBackgroundTaskIdentifier = .invalid
    private var unavailableObserved = false
    private var denied = false
    private var deadline = Date.distantPast
    private var shareVerified = false

    init() {
        let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let fixtureBase = documents.appendingPathComponent("ProtectionFixture-" + String(sourceCommit.prefix(12)), isDirectory: true)
        let fixtureRoot = fixtureBase.appendingPathComponent("SermonAudioExports", isDirectory: true)
        base = fixtureBase
        root = fixtureRoot
        original = fixtureBase.appendingPathComponent("generated.m4a")
        control = fixtureRoot.appendingPathComponent("unrelated-control.m4a")
        marker = fixtureBase.appendingPathComponent("receipt.json")
        output = fixtureRoot.appendingPathComponent("solapath-audio-" + token + ".m4a")
        cache = OriginalAudioExportCache(root: fixtureRoot, maximum: 2 * 1024 * 1024)
        #if targetEnvironment(simulator)
        phase = "blocked"
        status = "Hardware required — not qualified"
        instructions = "Simulator does not satisfy file-protection enforcement. No test will run."
        #else
        if fm.fileExists(atPath: marker.path) { resume() }
        #endif
    }
    private func stop(_ message: String) {
        stopTimer()
        phase = "blocked"
        status = "STOPPED — " + message
        instructions = "Keep the fixture installed for review. No production or hardware PASS is recorded."
    }
    private func stopTimer() {
        timer?.invalidate()
        timer = nil
        if background != .invalid {
            UIApplication.shared.endBackgroundTask(background)
            background = .invalid
        }
    }
    private func verifyBytes(trace: ((String) -> Void)? = nil) throws {
        trace?("original_digest")
        try require(try digest(original) == fixtureSHA256)
        trace?("output_digest")
        try require(try digest(output) == fixtureSHA256)
        trace?("control_digest")
        try require(try digest(control) == fixtureSHA256)
    }
    func prepare() {
        guard phase == "ready" else { return }
        #if targetEnvironment(simulator)
        stop("hardware required")
        #else
        var stage = "protected_data_available"
        do {
            try require(UIApplication.shared.isProtectedDataAvailable)
            // Never overwrite or sweep an existing unknown fixture directory.
            stage = "fresh_fixture_directory"
            try require(!fm.fileExists(atPath: base.path))
            stage = "create_fixture_directory"
            try fm.createDirectory(at: base, withIntermediateDirectories: false)
            stage = "generated_resource"
            guard let sample = Bundle.main.url(forResource: "generated", withExtension: "m4a") else { throw FixtureError.invalid }
            stage = "generated_resource_digest"
            try require(try digest(sample) == fixtureSHA256)
            stage = "copy_original"
            try fm.copyItem(at: sample, to: original)
            stage = "cache_prepare"
            let prepared = try cache.prepare(source: original, token: token)
            stage = "prepared_url_identity"
            try require(prepared.url == output)
            stage = "copy_control"
            try fm.copyItem(at: sample, to: control)
            stage = "directory_attributes"
            try require(try completeAndExcluded(root, .typeDirectory, trace: { stage = "directory_" + $0 }))
            stage = "copy_attributes"
            try require(try completeAndExcluded(output, .typeRegular, trace: { stage = "copy_" + $0 }))
            try verifyBytes(trace: { stage = "before_cleanup_" + $0 })
            // Exercise real active-token exclusion before locking.
            stage = "active_token_cleanup"
            try cache.cleanupAbandoned()
            try verifyBytes(trace: { stage = "after_cleanup_" + $0 })
            phase = "prepared"
            status = "Complete protection and backup exclusion verified"
            instructions = "Tap Begin lock check, immediately lock your iPhone, wait about 12 seconds, then unlock and reopen. Use a passcode-protected device."
        } catch {
            let reason = error is FixtureError ? "assertion" : OriginalAudioExportCache.fixtureDiagnosticError(error)
            diagnostic = "Stage: " + stage + "\nError: " + reason
            if stage == "cache_prepare" || stage == "active_token_cleanup" {
                diagnostic += "\nCache step: " + cache.fixtureDiagnosticPhase
                if let first = cache.fixtureDiagnosticFirstPhase { diagnostic += "\nFirst failing cache step: " + first }
                if let first = cache.fixtureDiagnosticFirstError { diagnostic += "\nFirst error: " + first }
                diagnostic += "\nProtection: " + cache.fixtureDiagnosticProtection + "\nBackup: " + cache.fixtureDiagnosticBackup
            }
            stop("preparation diagnostic")
            instructions = "Send a screenshot of this diagnostic now. Do not retry, force-close or uninstall. No hardware PASS is recorded."
        }
        #endif
    }
    func beginLockCheck() {
        guard phase == "prepared", UIApplication.shared.isProtectedDataAvailable else { return }
        phase = "locking"
        status = "Waiting for protected data to become unavailable"
        instructions = "Lock now. Wait about 12 seconds, then unlock. If iOS suspends the test or never reports denial, the gate remains blocked."
        deadline = Date().addingTimeInterval(45)
        background = UIApplication.shared.beginBackgroundTask(withName: "Generated protection verification") { [weak self] in
            Task { @MainActor in if self?.phase == "locking" { self?.stop("background execution expired; lock enforcement unverified") } }
        }
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.tick() }
        }
    }
    private func tick() {
        guard phase == "locking" else { return }
        guard Date() <= deadline else { stop("lock observation timed out"); return }
        if !UIApplication.shared.isProtectedDataAvailable {
            unavailableObserved = true
            if denied { return }
            // Fresh descriptor, never a pre-lock descriptor or cached bytes.
            do {
                let reader = try FileHandle(forReadingFrom: output)
                defer { try? reader.close() }
                _ = try reader.read(upToCount: 1)
                stop("fresh read succeeded while protected data was unavailable")
            } catch {
                guard permissionDenied(error) else { stop("fresh read failed for an unverified reason"); return }
                denied = true
            }
            return
        }
        guard unavailableObserved && denied else { return }
        do {
            try verifyBytes()
            try require(try completeAndExcluded(root, .typeDirectory))
            try require(try completeAndExcluded(output, .typeRegular))
            stopTimer()
            phase = "unlocked"
            status = "Lock denial and unlock byte identity verified"
            instructions = "Tap Share generated audio. Select only Verify generated audio in the system share sheet; no external upload is needed."
        } catch { stop("unlock re-read or attributes failed") }
    }
    func openShare() {
        guard phase == "unlocked", UIApplication.shared.isProtectedDataAvailable else { return }
        shareVerified = false
        shareURL = output
        showingShare = true
    }
    func receive(_ url: URL) -> Bool {
        guard phase == "unlocked", url == output else { return false }
        shareVerified = (try? digest(url)) == fixtureSHA256
        return shareVerified
    }
    func finishShare(_ type: UIActivity.ActivityType?, _ completed: Bool) {
        showingShare = false
        shareURL = nil
        guard phase == "unlocked" else { return }
        guard type == receiverType, completed, shareVerified else {
            shareVerified = false
            instructions = "Share was not verified. Retry and choose the local Verify generated audio activity only."
            return
        }
        do {
            try verifyBytes()
            try require(try completeAndExcluded(root, .typeDirectory))
            try require(try completeAndExcluded(output, .typeRegular))
            let receipt = Receipt(sourceCommit: sourceCommit, cacheSHA256: cacheSHA256, fixtureSHA256: fixtureSHA256,
                diagnosticCacheSHA256: diagnosticCacheSHA256, diagnosticOnly: true, initialProcessNonce: nonce, initialProcessID: processID, simulator: false, realProviderCalls: 0, shareScope: "local-custom-activity", directoryCompleteAndExcluded: true, copyCompleteAndExcluded: true,
                originalAndCopyHashMatch: true, protectedDataUnavailableObserved: unavailableObserved,
                freshOpenDeniedWhileUnavailable: denied, readableAfterUnlock: true, localShareActivityCompleted: true)
            try JSONEncoder().encode(receipt).write(to: marker, options: .atomic)
            phase = "restart"
            status = "Local UIKit share activity verified — restart required"
            instructions = "Force-close this fixture app from the app switcher, then reopen it. Do not uninstall. The generated copy must be recovered and removed on relaunch."
        } catch { stop("share evidence persistence failed") }
    }
    private func resume() {
        do {
            var record = try JSONDecoder().decode(Receipt.self, from: Data(contentsOf: marker))
            try require(record.sourceCommit == sourceCommit && record.cacheSHA256 == cacheSHA256 && record.fixtureSHA256 == fixtureSHA256 && record.diagnosticCacheSHA256 == diagnosticCacheSHA256 && record.diagnosticOnly)
            try require(record.directoryCompleteAndExcluded && record.copyCompleteAndExcluded && record.originalAndCopyHashMatch &&
                record.protectedDataUnavailableObserved && record.freshOpenDeniedWhileUnavailable && record.readableAfterUnlock && record.localShareActivityCompleted)
            try require(!record.simulator && record.realProviderCalls == 0 && record.shareScope == "local-custom-activity")
            try require(record.initialProcessNonce != nonce && record.initialProcessID != processID)
            if !record.completed {
                try verifyBytes()
                try require(try completeAndExcluded(root, .typeDirectory))
                try require(try completeAndExcluded(output, .typeRegular))
                try cache.cleanupAbandoned()
                try require(!fm.fileExists(atPath: output.path))
                try require(try digest(original) == fixtureSHA256)
                try require(try digest(control) == fixtureSHA256)
                try cache.cleanup(token: token)
                try cache.cleanup(token: token)
                try require(!fm.fileExists(atPath: output.path))
                record.finalProcessNonce = nonce
                record.finalProcessID = processID
                record.differentProcessObserved = true
                record.abandonedCopyRemoved = true
                record.originalAndUnrelatedPreserved = true
                record.repeatedCleanupSafe = true
                record.completed = true
                try JSONEncoder().encode(record).write(to: marker, options: .atomic)
            } else {
                try require(record.finalProcessNonce != nil && record.finalProcessNonce != record.initialProcessNonce && record.finalProcessID != nil && record.finalProcessID != record.initialProcessID)
                try require(record.differentProcessObserved && record.abandonedCopyRemoved && record.originalAndUnrelatedPreserved && record.repeatedCleanupSafe)
                try require(!fm.fileExists(atPath: output.path))
                try require(try digest(original) == fixtureSHA256)
                try require(try digest(control) == fixtureSHA256)
            }
            phase = "passed"
            status = "Diagnostic fixture checks passed (instrumented cache only)"
            instructions = "Send a screenshot for review. Instrumented diagnostic only; no shipping-cache hardware or SOLAPATH release qualification."
        } catch { stop("relaunch evidence or cleanup not verified") }
    }
}

@MainActor
private final class VerifyActivity: UIActivity {
    private var url: URL?
    private let verify: (URL) -> Bool
    init(verify: @escaping (URL) -> Bool) { self.verify = verify; super.init() }
    override var activityType: UIActivity.ActivityType? { receiverType }
    override var activityTitle: String? { "Verify generated audio" }
    override var activityImage: UIImage? { UIImage(systemName: "checkmark.shield") }
    override func canPerform(withActivityItems activityItems: [Any]) -> Bool {
        activityItems.count == 1 && activityItems.first is URL
    }
    override func prepare(withActivityItems activityItems: [Any]) { url = activityItems.first as? URL }
    override func perform() { activityDidFinish(url.map(verify) ?? false) }
}
@MainActor
private struct ShareSheet: UIViewControllerRepresentable {
    let url: URL
    let model: FixtureModel
    func makeUIViewController(context: Context) -> UIActivityViewController {
        let activity = VerifyActivity { model.receive($0) }
        let controller = UIActivityViewController(activityItems: [url], applicationActivities: [activity])
        controller.completionWithItemsHandler = { type, completed, _, _ in
            Task { @MainActor in model.finishShare(type, completed) }
        }
        return controller
    }
    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}

@main
@MainActor
struct HardwareProtectionFixture: App {
    @StateObject private var model = FixtureModel()
    var body: some Scene {
        WindowGroup {
            ScrollView { VStack(alignment: .leading, spacing: 20) {
                Text("SOLAPATH · GENERATED HARDWARE FIXTURE").font(.caption)
                Text(model.status).font(.title.bold()).accessibilityIdentifier("result")
                Text(model.instructions)
                if !model.diagnostic.isEmpty { Text(model.diagnostic).font(.body.monospaced()).textSelection(.enabled) }
                if model.phase == "ready" { Button("Prepare generated audio") { model.prepare() }.buttonStyle(.borderedProminent) }
                if model.phase == "prepared" { Button("Begin lock check") { model.beginLockCheck() }.buttonStyle(.borderedProminent) }
                if model.phase == "unlocked" { Button("Share generated audio") { model.openShare() }.buttonStyle(.borderedProminent) }
                Text("Diagnostic only · source " + String(sourceCommit.prefix(12)) + " · trace cache " + String(diagnosticCacheSHA256.prefix(12)) + " · no microphone · no cloud").font(.caption)
                Spacer()
            }.padding(28) }
            .sheet(isPresented: $model.showingShare) {
                if let url = model.shareURL { ShareSheet(url: url, model: model) }
            }
        }
    }
}
