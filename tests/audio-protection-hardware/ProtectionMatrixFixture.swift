import SwiftUI
import UIKit
import CryptoKit

private let matrixSource = "SOURCE_COMMIT_PLACEHOLDER"
private let engineHash = "CACHE_SHA_PLACEHOLDER"
private let fixtureHash = "FIXTURE_SHA_PLACEHOLDER"

@main
@MainActor
struct ProtectionMatrixFixture: App {
    @State private var status = "Ready — diagnostic only"
    @State private var details = ""
    @State private var started = false
    var body: some Scene {
        WindowGroup {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    Text("SOLAPATH · GENERATED METADATA MATRIX").font(.caption)
                    Text(status).font(.title.bold())
                    Text("Directory and regular-file metadata only. No hardware protection PASS, no microphone, no cloud, no sharing.")
                    if !started {
                        Button("Run metadata matrix once") { run() }.buttonStyle(.borderedProminent)
                    }
                    if !details.isEmpty {
                        Text("ID | create / set | legacy / URL | backup set / read | bytes").font(.caption.monospaced())
                        Text(details).font(.body.monospaced()).textSelection(.enabled)
                        Text("D0 default directory · D1 directory post-set · D2 directory create attributes · F0 default file · F1 file post-set · F2 protected write · F3 file creation attributes").font(.caption)
                        Text("Send screenshots of all seven rows. Do not retry, force-close, uninstall or share externally.")
                    }
                    Text("Diagnostic only · source " + String(matrixSource.prefix(12)) + " · engine " + String(engineHash.prefix(12)) + " · generated fixture " + String(fixtureHash.prefix(12))).font(.caption)
                }.padding(24)
            }
        }
    }
    private func run() {
        guard !started else { return }
        started = true
        #if targetEnvironment(simulator)
        status = "STOPPED — physical iPhone required"
        #else
        guard UIApplication.shared.isProtectedDataAvailable else {
            status = "STOPPED — protected data unavailable"
            return
        }
        do {
            // Independently verify package resource identity. Matrix writes only fixed synthetic bytes.
            guard let resource = Bundle.main.url(forResource: "generated", withExtension: "m4a"),
                  let bytes = try? Data(contentsOf: resource),
                  SHA256.hash(data: bytes).map({ String(format: "%02x", $0) }).joined() == fixtureHash else {
                status = "STOPPED — generated resource mismatch"
                return
            }
            let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            let base = documents.appendingPathComponent("ProtectionMatrix-" + String(matrixSource.prefix(12)), isDirectory: true)
            let rows = try MatrixProbe.run(base: base)
            details = rows.map(\.line).joined(separator: "\n\n")
            status = "Metadata observations collected — NOT a hardware PASS"
        } catch { status = "STOPPED — matrix initialization"; details = MatrixAction.classify(error).rawValue }
        #endif
    }
}
