import Foundation
func require(_ condition: Bool, _ message: String) { if !condition { fatalError(message) } }
func rejected(_ body: () throws -> Void) { do { try body(); fatalError("Expected rejection") } catch {} }
require(OriginalAudioExportCache.isCompleteProtection(NSString(string: "NSFileProtectionComplete")), "Documented NSString protection value")
require(OriginalAudioExportCache.isCompleteProtection("NSFileProtectionComplete"), "Swift bridged protection value")
let rejectedProtection: [Any?] = [nil, NSNumber(value: 1), "NSFileProtectionNone", "NSFileProtectionCompleteUntilFirstUserAuthentication", "NSFileProtectionCompleteUnlessOpen", "NSFileProtectionComplete "]
for value in rejectedProtection {
    require(!OriginalAudioExportCache.isCompleteProtection(value), "Weak, absent and malformed protection rejected")
}
print("PASS exact NSString protection attribute; weaker values rejected")
let fm = FileManager.default
let base = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try fm.createDirectory(at: base, withIntermediateDirectories: false)
defer { try? fm.removeItem(at: base) }
let source = base.appendingPathComponent("original.m4a")
let bytes = Data(repeating: 42, count: 4096)
try bytes.write(to: source)
let root = base.appendingPathComponent("SermonAudioExports")
let cache = OriginalAudioExportCache(root: root, maximum: 16384)
let token = "60000000-0000-4000-8000-000000000001"
let peer = "60000000-0000-4000-8000-000000000002"
let prepared = try cache.prepare(source: source, token: token)
require(prepared.sizeBytes == 4096, "Size")
require(try Data(contentsOf: prepared.url) == bytes, "Exact copy")
let unknown = root.appendingPathComponent("other-file.m4a")
try bytes.write(to: unknown)
try cache.cleanupAbandoned()
require(fm.fileExists(atPath: prepared.url.path), "Active copy swept")
rejected { _ = try cache.prepare(source: source, token: peer) }
try cache.cleanup(token: token)
try cache.cleanup(token: token)
require(!fm.fileExists(atPath: prepared.url.path), "Cleanup")
_ = try cache.prepare(source: source, token: token)
try OriginalAudioExportCache(root: root).cleanupAbandoned()
require(!fm.fileExists(atPath: prepared.url.path), "Relaunch sweep")
require(try Data(contentsOf: unknown) == bytes, "Unrelated cache")
require(try Data(contentsOf: source) == bytes, "Original preserved")
let fresh = OriginalAudioExportCache(root: root, maximum: 16384)
let large = base.appendingPathComponent("large.m4a")
try Data(repeating: 7, count: 20000).write(to: large)
rejected { _ = try fresh.prepare(source: large, token: token) }
rejected { _ = try fresh.prepare(source: source, token: "../escape") }
let linked = base.appendingPathComponent("linked.m4a")
try fm.createSymbolicLink(at: linked, withDestinationURL: source)
rejected { _ = try fresh.prepare(source: linked, token: token) }
let linkedRoot = base.appendingPathComponent("linkedRoot")
try fm.createSymbolicLink(at: linkedRoot, withDestinationURL: root)
rejected { _ = try OriginalAudioExportCache(root: linkedRoot).prepare(source: source, token: token) }
try fm.createSymbolicLink(at: prepared.url, withDestinationURL: source)
rejected { try fresh.cleanupAbandoned() }
require(try Data(contentsOf: source) == bytes, "Symlink target untouched")
print("Original audio native export safety checks passed")
