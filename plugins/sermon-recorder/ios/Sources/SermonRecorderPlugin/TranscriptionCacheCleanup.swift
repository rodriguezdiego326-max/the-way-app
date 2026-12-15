import Foundation

enum TranscriptionCacheCleanup {
    // Only at native process startup, before any part export can run. The
    // root is exclusively disposable transcription parts; never recordings.
    static func removeAbandonedDirectories(_ root: URL) throws {
        let files = FileManager.default
        let keys: Set<URLResourceKey> = [.isDirectoryKey, .isSymbolicLinkKey]
        let children: [URL]
        do {
            let attributes = try files.attributesOfItem(atPath: root.path)
            guard attributes[.type] as? FileAttributeType == .typeDirectory else {
                throw CocoaError(.fileReadInvalidFileName)
            }
            children = try files.contentsOfDirectory(at: root, includingPropertiesForKeys: Array(keys))
        } catch {
            let failure = error as NSError
            if failure.domain == NSCocoaErrorDomain &&
                [NSFileNoSuchFileError, NSFileReadNoSuchFileError].contains(failure.code) { return }
            throw error
        }
        for child in children where UUID(uuidString: child.lastPathComponent) != nil {
            let values = try child.resourceValues(forKeys: keys)
            guard values.isDirectory == true, values.isSymbolicLink != true else { continue }
            try remove(child)
        }
    }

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
