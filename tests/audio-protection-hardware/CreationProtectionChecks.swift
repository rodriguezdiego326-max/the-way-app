import Foundation

// Pure strict policy and ordinary cache behavior on macOS, NOT physical protection.
@main
struct CreationProtectionChecks {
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
                let actual = OriginalAudioExportCache.acceptsFileProtectionReadback(legacy: legacy, urlComplete: url)
                let expected = (legacy as? String) == complete && url == true
                check(actual == expected); count += 1
            }
        }
        check(!OriginalAudioExportCache.acceptsFileProtectionReadback(legacy: nil, urlComplete: nil))
        check(!OriginalAudioExportCache.acceptsFileProtectionReadback(legacy: nil, urlComplete: true))
        check(!OriginalAudioExportCache.acceptsFileProtectionReadback(legacy: weak[0], urlComplete: true))
        check(!OriginalAudioExportCache.acceptsFileProtectionReadback(legacy: complete, urlComplete: false))
        check(!OriginalAudioExportCache.acceptsFileProtectionReadback(legacy: complete, urlComplete: nil))
        let fm = FileManager.default
        let base = fm.temporaryDirectory.appendingPathComponent("fixture-candidate-" + UUID().uuidString, isDirectory: true)
        try fm.createDirectory(at: base, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: base) }
        let root = base.appendingPathComponent("SermonAudioExports", isDirectory: true)
        let source = base.appendingPathComponent("generated.m4a")
        let bytes = Data(repeating: 31, count: 2 * 1024 * 1024 + 17)
        try bytes.write(to: source, options: .withoutOverwriting)
        let token = "60000000-0000-4000-8000-000000000021"
        let cache = OriginalAudioExportCache(root: root, maximum: 3 * 1024 * 1024)
        do { _ = try cache.prepare(source: source, token: "invalid"); fatalError("invalid token") } catch {}
        let output = try cache.prepare(source: source, token: token)
        let copied = try Data(contentsOf: output.url)
        check(copied == bytes && output.sizeBytes == Int64(bytes.count))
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
        print("CREATION_POLICY_PASS — \(count) strict protection readback combinations; active/abandoned copy isolation, multi-chunk exact bytes and repeated cleanup; macOS only")
    }
}
