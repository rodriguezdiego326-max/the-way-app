import Foundation

// A process-local, exclusive cache for explicitly selected original audio.
// No original file is renamed, removed, uploaded or loaded wholly into memory.
final class OriginalAudioExportCache {
    static let maximumBytes: Int64 = 250 * 1024 * 1024
    private let root: URL
    private let maximum: Int64
    private let lock = NSLock()
    private var active = Set<String>()

    init(root: URL, maximum: Int64 = OriginalAudioExportCache.maximumBytes) {
        self.root = root
        self.maximum = maximum
    }

    // FileManager documents protectionKey values as NSString, not a boxed
    // FileProtectionType. Accept only the exact complete-protection raw value.
    // https://developer.apple.com/documentation/foundation/fileattributekey/protectionkey
    static func isCompleteProtection(_ value: Any?) -> Bool {
        return (value as? String) == "NSFileProtectionComplete"
    }

    private func missing(_ error: Error) -> Bool {
        let e = error as NSError
        return e.domain == NSCocoaErrorDomain &&
            [NSFileNoSuchFileError, NSFileReadNoSuchFileError].contains(e.code)
    }
    private func valid(_ token: String) -> Bool {
        guard let uuid = UUID(uuidString: token) else { return false }
        return uuid.uuidString.lowercased() == token
    }
    private func destination(_ token: String) throws -> URL {
        guard valid(token) else { throw CocoaError(.fileWriteInvalidFileName) }
        return root.appendingPathComponent("solapath-audio-\(token).m4a")
    }
    private func directory(_ url: URL, create: Bool) throws -> Bool {
        let files = FileManager.default
        do {
            let attributes = try files.attributesOfItem(atPath: url.path)
            guard attributes[.type] as? FileAttributeType == .typeDirectory else {
                throw CocoaError(.fileReadInvalidFileName)
            }
            return true
        } catch {
            guard missing(error) else { throw error }
            guard create else { return false }
            try files.createDirectory(at: url, withIntermediateDirectories: false)
            let attributes = try files.attributesOfItem(atPath: url.path)
            guard attributes[.type] as? FileAttributeType == .typeDirectory else { throw CocoaError(.fileReadInvalidFileName) }
            return true
        }
    }
    private func protect(_ input: URL) throws {
        #if os(iOS)
        // Fail closed on protection/backup-attribute failure, even on a cache file.
        try FileManager.default.setAttributes([.protectionKey: FileProtectionType.complete.rawValue], ofItemAtPath: input.path)
        let attributes = try FileManager.default.attributesOfItem(atPath: input.path)
        guard Self.isCompleteProtection(attributes[.protectionKey]) else { throw CocoaError(.fileWriteNoPermission) }
        var url = input
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try url.setResourceValues(values)
        guard try url.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true else { throw CocoaError(.fileWriteNoPermission) }
        #endif
    }
    private func remove(_ token: String) throws {
        let file = try destination(token)
        guard try directory(root, create: false) else { return }
        do {
            let attributes = try FileManager.default.attributesOfItem(atPath: file.path)
            guard attributes[.type] as? FileAttributeType == .typeRegular else { throw CocoaError(.fileWriteInvalidFileName) }
            try FileManager.default.removeItem(at: file)
        } catch {
            guard missing(error) else { throw error }
        }
    }
    private func sweep() throws {
        guard try directory(root, create: false) else { return }
        for item in try FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil) {
            let name = item.lastPathComponent
            guard name.hasPrefix("solapath-audio-"), name.hasSuffix(".m4a") else { continue }
            let token = String(name.dropFirst("solapath-audio-".count).dropLast(4))
            guard valid(token), !active.contains(token) else { continue }
            try remove(token)
        }
    }
    func cleanupAbandoned() throws {
        lock.lock(); defer { lock.unlock() }
        try sweep()
    }
    func cleanup(token: String) throws {
        lock.lock(); defer { lock.unlock() }
        defer { active.remove(token) }
        try remove(token)
    }
    func prepare(source: URL, token: String) throws -> (url: URL, sizeBytes: Int64) {
        lock.lock(); defer { lock.unlock() }
        let output = try destination(token)
        guard active.isEmpty else { throw CocoaError(.fileWriteUnknown) }
        try sweep()
        guard try directory(source.deletingLastPathComponent(), create: false) else { throw CocoaError(.fileNoSuchFile) }
        let files = FileManager.default
        let before = try files.attributesOfItem(atPath: source.path)
        guard before[.type] as? FileAttributeType == .typeRegular,
              let size = (before[.size] as? NSNumber)?.int64Value,
              size > 0, size <= maximum,
              let inode = before[.systemFileNumber] as? NSNumber,
              let device = before[.systemNumber] as? NSNumber else { throw CocoaError(.fileReadUnknown) }
        _ = try directory(root, create: true)
        try protect(root)
        // Only write an exclusive new pathname, never reuse an old export.
        do {
            _ = try files.attributesOfItem(atPath: output.path)
            throw CocoaError(.fileWriteFileExists)
        } catch { guard missing(error) else { throw error } }
        active.insert(token)
        var created = false
        do {
            try Data().write(to: output, options: .withoutOverwriting)
            created = true
            try protect(output)
            let input = try FileHandle(forReadingFrom: source)
            defer { try? input.close() }
            let writer = try FileHandle(forWritingTo: output)
            defer { try? writer.close() }
            var copied: Int64 = 0
            while let bytes = try input.read(upToCount: 1024 * 1024), !bytes.isEmpty {
                copied += Int64(bytes.count)
                guard copied <= size, copied <= maximum else { throw CocoaError(.fileReadTooLarge) }
                try writer.write(contentsOf: bytes)
            }
            try writer.synchronize()
            let after = try files.attributesOfItem(atPath: source.path)
            let result = try files.attributesOfItem(atPath: output.path)
            guard after[.type] as? FileAttributeType == .typeRegular,
                  result[.type] as? FileAttributeType == .typeRegular,
                  after[.systemFileNumber] as? NSNumber == inode,
                  after[.systemNumber] as? NSNumber == device,
                  (after[.modificationDate] as? Date) == (before[.modificationDate] as? Date),
                  (after[.size] as? NSNumber)?.int64Value == size,
                  (result[.size] as? NSNumber)?.int64Value == size,
                  copied == size else { throw CocoaError(.fileReadUnknown) }
            return (output, copied)
        } catch {
            active.remove(token)
            // A cleanup failure is not swallowed; the subsequent sweep retries.
            if created { try remove(token) }
            throw error
        }
    }
}
