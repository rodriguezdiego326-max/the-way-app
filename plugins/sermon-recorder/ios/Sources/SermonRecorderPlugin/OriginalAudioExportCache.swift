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

    // Physical matrix F2/F3 observed exact complete protection only at file creation.
    // Do not infer file protection from a directory or a successful post-creation setter.
    // Both fresh regular-file readbacks must independently report complete.
    static func acceptsFileProtectionReadback(legacy: Any?, urlComplete: Bool?) -> Bool {
        return isCompleteProtection(legacy) && urlComplete == true
    }

    static func classifyLegacyProtection(_ value: Any?) -> String {
        guard let value = value else { return "missing" }
        guard let text = value as? String else { return "non_string" }
        if isCompleteProtection(text) { return "complete" }
        if ["NSFileProtectionNone", "NSFileProtectionCompleteUnlessOpen", "NSFileProtectionCompleteUntilFirstUserAuthentication"].contains(text) { return "weaker_known" }
        return "unrecognized"
    }

    struct ProtectionFailure: Error {
        let stage: String
        let legacy: String
        let url: String
        let backup: String
    }

    #if os(iOS)
    static func verifyFileCompleteProtection(_ input: URL) throws {
        let attributes = try FileManager.default.attributesOfItem(atPath: input.path)
        guard attributes[.type] as? FileAttributeType == .typeRegular else { throw CocoaError(.fileReadInvalidFileName) }
        let legacy = attributes[.protectionKey]
        var fresh = input
        fresh.removeAllCachedResourceValues()
        let observed = try fresh.resourceValues(forKeys: [.fileProtectionKey]).fileProtection
        let alternate = observed.map { $0 == .complete }
        guard acceptsFileProtectionReadback(legacy: legacy, urlComplete: alternate) else {
            throw ProtectionFailure(stage: "file_protection", legacy: classifyLegacyProtection(legacy),
                                    url: alternate.map { $0 ? "complete" : "not_complete" } ?? "missing",
                                    backup: "not_observed")
        }
    }

    // A directory is a structural/backup-exclusion boundary only. No claim
    // about its own protection metadata or inheritance of a protection class.
    static func verifyDirectoryAndExclusion(_ input: URL) throws {
        let attributes = try FileManager.default.attributesOfItem(atPath: input.path)
        guard attributes[.type] as? FileAttributeType == .typeDirectory else { throw CocoaError(.fileReadInvalidFileName) }
        try verifyBackupExclusion(input, stage: "directory_backup")
    }

    static func verifyFileAndExclusion(_ input: URL) throws {
        try verifyFileCompleteProtection(input)
        try verifyBackupExclusion(input, stage: "file_backup")
    }

    private static func verifyBackupExclusion(_ input: URL, stage: String) throws {
        var fresh = input
        fresh.removeAllCachedResourceValues()
        let exclusion = try fresh.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup
        guard exclusion == true else {
            throw ProtectionFailure(stage: stage, legacy: "not_claimed", url: "not_claimed",
                                    backup: exclusion.map { $0 ? "excluded" : "not_excluded" } ?? "missing")
        }
    }
    #endif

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
    private func excludeFromBackup(_ input: URL) throws {
        #if os(iOS)
        var url = input
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try url.setResourceValues(values)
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
        try excludeFromBackup(root)
        #if os(iOS)
        try Self.verifyDirectoryAndExclusion(root)
        #endif
        // Only write an exclusive new pathname, never reuse an old export.
        do {
            _ = try files.attributesOfItem(atPath: output.path)
            throw CocoaError(.fileWriteFileExists)
        } catch { guard missing(error) else { throw error } }
        active.insert(token)
        var created = false
        do {
            // F2-style exclusive, nonempty protected write. Only a synthetic
            // one-byte seed exists until both protection APIs and backup exclusion
            // verify. Never create a sensitive unprotected temporary file.
            #if os(iOS)
            try Data([0]).write(to: output, options: [.withoutOverwriting, .completeFileProtection])
            #else
            try Data([0]).write(to: output, options: .withoutOverwriting)
            #endif
            created = true
            #if os(iOS)
            try Self.verifyFileCompleteProtection(output)
            #endif
            try excludeFromBackup(output)
            #if os(iOS)
            try Self.verifyFileAndExclusion(output)
            #endif
            let seed = try files.attributesOfItem(atPath: output.path)
            guard seed[.type] as? FileAttributeType == .typeRegular,
                  (seed[.size] as? NSNumber)?.int64Value == 1,
                  let outputInode = seed[.systemFileNumber] as? NSNumber,
                  let outputDevice = seed[.systemNumber] as? NSNumber else { throw CocoaError(.fileWriteUnknown) }
            let input = try FileHandle(forReadingFrom: source)
            defer { try? input.close() }
            let writer = try FileHandle(forWritingTo: output)
            defer { try? writer.close() }
            // Truncate the verified seed in-place; never replace the protected inode.
            try writer.truncate(atOffset: 0)
            try writer.seek(toOffset: 0)
            var copied: Int64 = 0
            while let bytes = try input.read(upToCount: 1024 * 1024), !bytes.isEmpty {
                copied += Int64(bytes.count)
                guard copied <= size, copied <= maximum else { throw CocoaError(.fileReadTooLarge) }
                try writer.write(contentsOf: bytes)
            }
            try writer.synchronize()
            try writer.close()
            try input.close()
            #if os(iOS)
            try Self.verifyDirectoryAndExclusion(root)
            try Self.verifyFileAndExclusion(output)
            #endif
            let after = try files.attributesOfItem(atPath: source.path)
            let result = try files.attributesOfItem(atPath: output.path)
            guard after[.type] as? FileAttributeType == .typeRegular,
                  result[.type] as? FileAttributeType == .typeRegular,
                  result[.systemFileNumber] as? NSNumber == outputInode,
                  result[.systemNumber] as? NSNumber == outputDevice,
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
