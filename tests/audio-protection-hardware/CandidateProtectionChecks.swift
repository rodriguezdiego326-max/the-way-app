import Foundation

// Pure strict policy and ordinary cache behavior on macOS, NOT physical protection.
@main
struct CandidateProtectionChecks {
    static func check(_ ok: Bool) {
        guard ok else { fatalError("candidate protection regression") }
    }
    static func main() throws {
        let complete = "NSFileProtectionComplete"
        let weak = ["NSFileProtectionNone", "NSFileProtectionCompleteUnlessOpen", "NSFileProtectionCompleteUntilFirstUserAuthentication", "unknown", ""]
        let eligible: [Any?] = [nil, complete, complete as NSString, weak[0], weak[1], weak[2], weak[3], weak[4], 7, FileAttributeType.typeDirectory]
        var count = 0
        let alternatives: [Bool?] = [nil, true, false]
        for legacy in eligible {
            for url in alternatives {
                for isDirectory in [true, false] {
                    let actual = OriginalAudioExportCache.acceptsProtectionReadback(legacy: legacy, urlComplete: url, isDirectory: isDirectory)
                    let exactLegacy = (legacy as? String) == complete
                    let expected = isDirectory ? (legacy == nil ? url == true : exactLegacy && url != false) : exactLegacy
                    check(actual == expected); count += 1
                }
            }
        }
        check(!OriginalAudioExportCache.acceptsProtectionReadback(legacy: nil, urlComplete: nil, isDirectory: true))
        check(!OriginalAudioExportCache.acceptsProtectionReadback(legacy: nil, urlComplete: true, isDirectory: false))
        check(!OriginalAudioExportCache.acceptsProtectionReadback(legacy: weak[0], urlComplete: true, isDirectory: true))
        check(!OriginalAudioExportCache.acceptsProtectionReadback(legacy: complete, urlComplete: false, isDirectory: true))
        let fm = FileManager.default
        let base = fm.temporaryDirectory.appendingPathComponent("fixture-candidate-" + UUID().uuidString, isDirectory: true)
        try fm.createDirectory(at: base, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: base) }
        let root = base.appendingPathComponent("SermonAudioExports", isDirectory: true)
        let source = base.appendingPathComponent("generated.m4a")
        let bytes = Data(repeating: 31, count: 2048)
        try bytes.write(to: source, options: .withoutOverwriting)
        let token = "60000000-0000-4000-8000-000000000021"
        let cache = OriginalAudioExportCache(root: root, maximum: 4096)
        do { _ = try cache.prepare(source: source, token: "invalid"); fatalError("invalid token") } catch {}
        let output = try cache.prepare(source: source, token: token)
        let control = root.appendingPathComponent("unrelated.m4a")
        try bytes.write(to: control, options: .withoutOverwriting)
        try cache.cleanupAbandoned()
        check(fm.fileExists(atPath: output.url.path))
        do { _ = try cache.prepare(source: source, token: token); fatalError("duplicate active") } catch {}
        try cache.cleanup(token: token)
        try cache.cleanup(token: token)
        check(!fm.fileExists(atPath: output.url.path))
        let copy = try Data(contentsOf: source)
        let preserved = try Data(contentsOf: control)
        check(copy == bytes && preserved == bytes)
        let orphan = root.appendingPathComponent("solapath-audio-" + token + ".m4a")
        try bytes.write(to: orphan, options: .withoutOverwriting)
        try OriginalAudioExportCache(root: root).cleanupAbandoned()
        check(!fm.fileExists(atPath: orphan.path) && fm.fileExists(atPath: control.path))
        print("CANDIDATE_POLICY_PASS — \(count) strict protection readback combinations; active/abandoned copy isolation, exact bytes and repeated cleanup; macOS only")
    }
}
