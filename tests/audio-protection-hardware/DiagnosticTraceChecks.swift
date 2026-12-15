import Foundation

// macOS trace-stage smoke tests only. os(iOS) protection branch cannot be
// qualified here; actual unsigned iPhone app compilation is a separate step.
@main
struct DiagnosticTraceChecks {
    static func check(_ ok: Bool) {
        guard ok else { fatalError("diagnostic smoke assertion failed") }
    }

    static func main() throws {
        let fm = FileManager.default
        let base = fm.temporaryDirectory.appendingPathComponent("fixture-trace-" + UUID().uuidString, isDirectory: true)
        try fm.createDirectory(at: base, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: base) }
        let root = base.appendingPathComponent("SermonAudioExports", isDirectory: true)
        let source = base.appendingPathComponent("generated.m4a")
        let token = "60000000-0000-4000-8000-000000000021"
        let bytes = Data(repeating: 27, count: 2048)
        try bytes.write(to: source, options: .withoutOverwriting)
        let cache = OriginalAudioExportCache(root: root, maximum: 4096)
        do {
            _ = try cache.prepare(source: source, token: "invalid")
            fatalError("invalid token accepted")
        } catch {
            check(cache.fixtureDiagnosticPhase == "destination")
            check(OriginalAudioExportCache.fixtureDiagnosticError(error).hasPrefix("cocoa:"))
            check(cache.fixtureDiagnosticFirstPhase == nil)
        }
        do {
            _ = try cache.prepare(source: base.appendingPathComponent("missing"), token: token)
            fatalError("missing source accepted")
        } catch {
            check(cache.fixtureDiagnosticPhase == "source_attributes")
            check(!fm.fileExists(atPath: root.path))
        }
        let output = try cache.prepare(source: source, token: token)
        check(cache.fixtureDiagnosticPhase == "complete")
        check(cache.fixtureDiagnosticProtection == "not_observed")
        check(cache.fixtureDiagnosticBackup == "not_observed")
        let copied = try Data(contentsOf: output.url)
        check(copied == bytes)
        try cache.cleanupAbandoned()
        check(fm.fileExists(atPath: output.url.path))
        do {
            _ = try cache.prepare(source: source, token: token)
            fatalError("active token bypassed")
        } catch {
            check(cache.fixtureDiagnosticPhase == "active_token_check")
        }
        try cache.cleanup(token: token)
        try cache.cleanup(token: token)
        check(!fm.fileExists(atPath: output.url.path))
        let original = try Data(contentsOf: source)
        check(original == bytes)
        let invalidRoot = base.appendingPathComponent("not-a-directory")
        try bytes.write(to: invalidRoot, options: .withoutOverwriting)
        let invalidCache = OriginalAudioExportCache(root: invalidRoot)
        do {
            _ = try invalidCache.prepare(source: source, token: token)
            fatalError("invalid cache directory accepted")
        } catch {
            check(invalidCache.fixtureDiagnosticPhase == "initial_sweep.root.read_existing")
            let preserved = try Data(contentsOf: invalidRoot)
            check(preserved == bytes)
        }
        check(OriginalAudioExportCache.fixtureDiagnosticError(NSError(domain: "unknown-private-value", code: 123)) == "other")
        print("DIAGNOSTIC_TRACE_SMOKE_PASS — 4 failure-stage observations, active-copy preservation and cleanup; macOS only, no iPhone protection or physical PASS")
    }
}
