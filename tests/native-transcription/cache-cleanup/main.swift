import Foundation

func check(_ value: @autoclosure () -> Bool, _ message: String) {
    guard value() else { fatalError(message) }
}
let files = FileManager.default
let root = files.temporaryDirectory.appendingPathComponent("solapath-cleanup-\(UUID().uuidString)")
try files.createDirectory(at: root, withIntermediateDirectories: true)
defer { try? files.removeItem(at: root) }
let original = root.appendingPathComponent("original.m4a")
let peer = root.appendingPathComponent("peer.m4a")
let bytes = Data("synthetic original".utf8)
try bytes.write(to: original)
try bytes.write(to: peer)
let folder = root.appendingPathComponent(UUID().uuidString)
try files.createDirectory(at: folder, withIntermediateDirectories: true)
try bytes.write(to: folder.appendingPathComponent("part-0.m4a"))
try bytes.write(to: folder.appendingPathComponent("part-1.m4a"))
try TranscriptionCacheCleanup.remove(folder)
check(!files.fileExists(atPath: folder.path), "temporary parts removed")
try TranscriptionCacheCleanup.remove(folder)
check((try? Data(contentsOf: original)) == bytes, "original preserved")
check((try? Data(contentsOf: peer)) == bytes, "peer preserved")
print("PASS actual directory removal, repeated cleanup, original and peer preservation")

for failure in [
    NSError(domain: NSCocoaErrorDomain, code: NSFileWriteNoPermissionError),
    NSError(domain: NSCocoaErrorDomain, code: NSFileWriteUnknownError),
    NSError(domain: NSPOSIXErrorDomain, code: 4),
] {
    var rejected = false
    do {
        try TranscriptionCacheCleanup.remove(folder, removing: { _ in throw failure })
    } catch {
        let received = error as NSError
        rejected = received.domain == failure.domain && received.code == failure.code
    }
    check(rejected, "cleanup must propagate the actual filesystem failure")
}
print("PASS permission, I/O and unrelated error propagation")

try files.createDirectory(at: folder, withIntermediateDirectories: true)
let first = folder.appendingPathComponent("part-0.m4a")
let second = folder.appendingPathComponent("part-1.m4a")
try bytes.write(to: first)
try bytes.write(to: second)
var partialRejected = false
do {
    try TranscriptionCacheCleanup.remove(folder, removing: { _ in
        try files.removeItem(at: first)
        throw NSError(domain: NSCocoaErrorDomain, code: NSFileWriteUnknownError)
    })
} catch { partialRejected = true }
check(partialRejected && files.fileExists(atPath: second.path), "partial failure remains retryable")
try TranscriptionCacheCleanup.remove(folder)
check(!files.fileExists(atPath: folder.path), "retry removes remaining parts")
check((try? Data(contentsOf: original)) == bytes, "retry preserves original")
check((try? Data(contentsOf: peer)) == bytes, "retry preserves peer")
print("PASS partial removal failure and successful retry")

// Startup cleanup is confined to UUID directories in the dedicated temp root.
let tempRoot = root.appendingPathComponent("SermonTranscription")
try files.createDirectory(at: tempRoot, withIntermediateDirectories: true)
let orphan = tempRoot.appendingPathComponent(UUID().uuidString)
let unknown = tempRoot.appendingPathComponent("not-a-job")
let link = tempRoot.appendingPathComponent(UUID().uuidString)
let plain = tempRoot.appendingPathComponent(UUID().uuidString)
try files.createDirectory(at: orphan, withIntermediateDirectories: true)
try files.createDirectory(at: unknown, withIntermediateDirectories: true)
try bytes.write(to: orphan.appendingPathComponent("part-0.m4a"))
try bytes.write(to: plain)
try files.createSymbolicLink(at: link, withDestinationURL: original)
try TranscriptionCacheCleanup.removeAbandonedDirectories(tempRoot)
check(!files.fileExists(atPath: orphan.path), "startup removes orphan parts")
check(files.fileExists(atPath: unknown.path), "startup preserves unknown directory")
check(files.fileExists(atPath: plain.path), "startup preserves regular file")
check(files.fileExists(atPath: link.path), "startup preserves symbolic link")
check((try? Data(contentsOf: original)) == bytes, "startup preserves original")
try TranscriptionCacheCleanup.removeAbandonedDirectories(tempRoot)
try TranscriptionCacheCleanup.removeAbandonedDirectories(root.appendingPathComponent("missing"))
print("PASS startup scope, orphan cleanup, repeat and absent root")

// Root symlink must not redirect enumeration into an unrelated directory.
let outside = root.appendingPathComponent("outside")
let outsideJob = outside.appendingPathComponent(UUID().uuidString)
try files.createDirectory(at: outsideJob, withIntermediateDirectories: true)
try bytes.write(to: outsideJob.appendingPathComponent("keep.m4a"))
let redirect = root.appendingPathComponent("redirect")
try files.createSymbolicLink(at: redirect, withDestinationURL: outside)
do { try TranscriptionCacheCleanup.removeAbandonedDirectories(redirect); fatalError("redirect accepted") }
catch { check(files.fileExists(atPath: outsideJob.path), "redirect cannot delete unrelated directory") }
print("PASS cache root symlink rejected")
