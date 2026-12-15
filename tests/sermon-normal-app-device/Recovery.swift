import Capacitor
import CryptoKit
import Foundation
import UIKit
import WebKit

private enum RecoveryFixture {
    static let host = "/*HOST*/"
    static let names = ["50000000-0000-4000-8000-000000000004.m4a", "50000000-0000-4000-8000-000000000005.m4a"]
    static let sample = Bundle.main.bundleURL.appendingPathComponent("public/sample-en.m4a")
    static let nonce = UUID().uuidString
    static var verifiedCopy: URL?

    #if targetEnvironment(simulator)
    static func documents() throws -> URL {
        let folder = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask,
                                                appropriateFor: nil, create: true)
        return folder
    }

    static func note(_ stage: String) throws {
        try Data().write(to: documents().appendingPathComponent("recovery-note-" + stage), options: .atomic)
    }
    #endif
}

extension SermonRecorderPlugin {
    @objc func probe(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            do {
                switch call.getString("command") {
                case "seed", "reopen":
                    #if targetEnvironment(simulator)
                    try RecoveryFixture.note("native-audio-started")
                    #endif
                    let audio = try Data(contentsOf: RecoveryFixture.sample)
                    for name in RecoveryFixture.names {
                        guard let path = self.fileURL(for: name) else { throw URLError(.badURL) }
                        if call.getString("command") == "seed" && !FileManager.default.fileExists(atPath: path.path) {
                            try audio.write(to: path, options: [.withoutOverwriting, .completeFileProtection])
                        }
                        let values = try path.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
                        guard values.isRegularFile == true, values.isSymbolicLink == false,
                              try Data(contentsOf: path) == audio else { throw URLError(.cannotDecodeContentData) }
                    }
                    #if targetEnvironment(simulator)
                    try RecoveryFixture.note("native-audio-ready")
                    let simulator = true
                    #else
                    let simulator = false
                    #endif
                    call.resolve(["pid": Int(ProcessInfo.processInfo.processIdentifier), "nonce": RecoveryFixture.nonce,
                                  "simulator": simulator])
                case "simulatorNote":
                    #if targetEnvironment(simulator)
                    guard let stage = call.getString("stage"), [
                        "html-start", "script-blocked", "module-load-error", "entry-start",
                        "js-timer-fired", "js-frame-fired",
                        "saved-recording-verified", "storage-ready", "app-import-start", "app-import-ready", "initialization-error",
                        "rehearsal-start", "open-explore", "open-church", "open-assistant", "open-recording",
                        "saved-recording-button-found", "open-transcript", "generate-insights", "confirm-insights",
                        "retry-insights", "view-saved-insights", "adopt-recording", "adoption-verified",
                        "runtime-error", "unhandled-rejection",
                        "deletion-recovery-started", "deletion-recovery-ready",
                        "deletion-list-started", "deletion-list-ready",
                        "capture-list-started", "capture-list-ready",
                        "recording-metadata-started", "recording-metadata-ready",
                        "recording-inspection-requested", "recording-inspection-returned"
                    ].contains(stage) else { call.reject("Unsupported simulator stage"); return }
                    try RecoveryFixture.note(stage)
                    call.resolve()
                    #else
                    call.reject("Simulator only")
                    #endif
                case "simulatorReport":
                    #if targetEnvironment(simulator)
                    guard let stage = call.getString("stage"), ["ready", "passed", "stopped"].contains(stage),
                          let detail = call.getString("detail") else {
                        call.reject("Invalid simulator report"); return
                    }
                    try RecoveryFixture.note("report-" + stage + "-requested")
                    let report: [String: Any] = ["stage": stage, "detail": String(detail.prefix(64)), "sourcePrefix": "/*SOURCE_PREFIX*/",
                                                 "pid": Int(ProcessInfo.processInfo.processIdentifier), "nonce": RecoveryFixture.nonce,
                                                 "simulator": true, "physicalQualified": false]
                    let folder = try RecoveryFixture.documents()
                    try JSONSerialization.data(withJSONObject: report).write(to: folder.appendingPathComponent("recovery-" + stage + ".json"), options: .atomic)
                    call.resolve()
                    #else
                    call.reject("Simulator only")
                    #endif
                case "shareResult":
                    guard let path = RecoveryFixture.verifiedCopy, UIApplication.shared.isProtectedDataAvailable else {
                        call.resolve(["verified": false]); return
                    }
                    do {
                        _ = try FileManager.default.attributesOfItem(atPath: path.path)
                        call.resolve(["verified": false])
                    } catch let error as NSError {
                        call.resolve(["verified": error.domain == NSCocoaErrorDomain &&
                            [NSFileNoSuchFileError, NSFileReadNoSuchFileError].contains(error.code)])
                    }
                default:
                    call.reject("Unsupported recovery check")
                }
            } catch { call.reject("Generated audio unavailable") }
        }
    }
}

// The bridge has a built-in HTTP plugin even when it is absent from includePlugins.
// Register an empty plugin under its JavaScript name in this generated target.
@objc(RecoveryBlockedHTTP)
public final class RecoveryBlockedHTTP: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RecoveryBlockedHTTP"
    public let jsName = "CapacitorHttp"
    public let pluginMethods: [CAPPluginMethod] = []
}

@objc(RecoverySharePlugin)
public final class RecoverySharePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RecoverySharePlugin"
    public let jsName = "Share"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "canShare", returnType: CAPPluginReturnPromise),
                                CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise)]

    public override func shouldOverrideLoad(_ navigationAction: WKNavigationAction) -> NSNumber? {
        guard let url = navigationAction.request.url else { return NSNumber(value: true) }
        let local = url.scheme == "capacitor" && url.host == RecoveryFixture.host
        #if targetEnvironment(simulator)
        try? RecoveryFixture.note(local ? "local-navigation" : "navigation-blocked")
        if local {
            DispatchQueue.main.asyncAfter(deadline: .now() + 45) { [weak self] in
                self?.snapshotSimulatorUI()
            }
        }
        #endif
        return NSNumber(value: !local)
    }

    #if targetEnvironment(simulator)
    @MainActor
    private func snapshotSimulatorUI() {
        try? RecoveryFixture.note(UIApplication.shared.applicationState == .active
                                  ? "native-app-active" : "native-app-inactive")
        guard let webView = bridge?.webView else {
            try? RecoveryFixture.note("webview-unavailable")
            return
        }
        try? RecoveryFixture.note(webView.window == nil ? "native-webview-detached" : "native-webview-attached")
        try? RecoveryFixture.note(webView.isHidden ? "native-webview-hidden" : "native-webview-visible")
        try? RecoveryFixture.note(webView.bounds.isEmpty ? "native-webview-empty" : "native-webview-sized")
        try? RecoveryFixture.note("snapshot-requested")
        // Retain fixed UI markers only. Never copy rendered text or a screenshot.
        let script = """
        (() => {
          const root = document.getElementById('root');
          const buttons = Array.from(root?.querySelectorAll('button') ?? [], button => button.textContent.trim());
          const heading = root?.querySelector('h1')?.textContent.trim();
          const visible = document.visibilityState === 'visible';
          return [
            visible ? 'snapshot-visible' : 'snapshot-hidden',
            root?.childElementCount ? 'snapshot-root-mounted' : 'snapshot-root-empty',
            buttons.includes('Explore') && 'snapshot-explore',
            buttons.some(label => label.startsWith('My Church')) && 'snapshot-church',
            buttons.some(label => label.startsWith('Sermon Assistant')) && 'snapshot-assistant',
            root?.textContent.includes('Tap to continue') && 'snapshot-splash',
            heading === 'Could not load your profile' && 'snapshot-profile-error',
            root?.textContent.includes('Loading...') && 'snapshot-loading',
            root?.textContent.includes('Loading recordings...') && 'snapshot-recordings-loading',
            Boolean(root?.querySelector('[role="alert"]')) && 'snapshot-render-error'
          ].filter(Boolean).join(',');
        })();
        """
        webView.evaluateJavaScript(script) { value, error in
            guard error == nil, let status = value as? String else {
                try? RecoveryFixture.note("snapshot-evaluation-failed")
                return
            }
            let allowed = ["snapshot-visible", "snapshot-hidden", "snapshot-root-mounted", "snapshot-root-empty",
                           "snapshot-explore", "snapshot-church", "snapshot-assistant", "snapshot-splash",
                           "snapshot-profile-error", "snapshot-loading", "snapshot-recordings-loading", "snapshot-render-error"]
            for flag in status.split(separator: ",").map(String.init) where allowed.contains(flag) {
                try? RecoveryFixture.note(flag)
            }
        }
    }
    #endif

    @objc public func canShare(_ call: CAPPluginCall) { call.resolve(["value": true]) }

    @objc public func share(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            RecoveryFixture.verifiedCopy = nil
            guard let files = call.getArray("files", String.self), files.count == 1,
                  let url = URL(string: files[0]), url.isFileURL,
                  call.getString("title") == "SOLAPATH", call.getString("text") == nil,
                  call.getString("url") == nil else { call.reject("Original audio unavailable"); return }
            let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("SermonAudioExports-/*SOURCE_PREFIX*/", isDirectory: true)
            guard url.deletingLastPathComponent().resolvingSymlinksInPath() == cache.resolvingSymlinksInPath(),
                  url.lastPathComponent.range(of: "^solapath-audio-[0-9a-f-]{36}\\.m4a$", options: .regularExpression) != nil,
                  let values = try? url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey]),
                  values.isRegularFile == true, values.isSymbolicLink == false,
                  let size = values.fileSize, size > 0, size < 5_500_000,
                  let view = self.bridge?.viewController, view.presentedViewController == nil else {
                call.reject("Original audio unavailable"); return
            }
            let local = RecoveryLocalActivity(copy: url)
            // UIKit receives only an empty marker as an activity item. The URL
            // stays in-process and is read solely by this local activity.
            let sheet = UIActivityViewController(activityItems: [RecoveryMarker()], applicationActivities: [local])
            sheet.popoverPresentationController?.sourceView = view.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: view.view.bounds.midX, y: view.view.bounds.midY, width: 1, height: 1)
            sheet.completionWithItemsHandler = { activity, completed, _, _ in
                if completed && activity == local.activityType && local.verified {
                    RecoveryFixture.verifiedCopy = url
                    call.resolve(["activityType": "org.solapath.recovery.verify-generated"])
                } else { call.reject("Share canceled") }
            }
            view.present(sheet, animated: true)
        }
    }
}

private final class RecoveryMarker: NSObject {}

@MainActor
private final class RecoveryLocalActivity: UIActivity {
    private let copy: URL
    private(set) var verified = false
    init(copy: URL) { self.copy = copy; super.init() }
    override var activityType: UIActivity.ActivityType? { UIActivity.ActivityType("org.solapath.recovery.verify-generated") }
    override var activityTitle: String? { "Verify generated audio" }
    override var activityImage: UIImage? { UIImage(systemName: "checkmark.shield") }
    override func canPerform(withActivityItems items: [Any]) -> Bool { items.count == 1 && items.first is RecoveryMarker }

    override func perform() {
        if let original = try? Data(contentsOf: RecoveryFixture.sample), let selected = try? Data(contentsOf: copy) {
            verified = SHA256.hash(data: original) == SHA256.hash(data: selected)
        }
        activityDidFinish(verified)
    }
}
