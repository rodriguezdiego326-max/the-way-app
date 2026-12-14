import Foundation

enum TranscriptionCacheCleanup {
    static func remove(
        _ folder: URL,
        removing: (URL) throws -> Void = { try FileManager.default.removeItem(at: $0) }
    ) throws {
        do {
            try removing(folder)
        } catch {
            let failure = error as NSError
            // Repeated cleanup is safe, but permission and I/O failures must reach the caller.
            guard failure.domain == NSCocoaErrorDomain,
                  failure.code == NSFileNoSuchFileError else { throw error }
        }
    }
}
