import Foundation

// Diagnostic classification only, never a security or release pass.
enum MatrixCell: String, CaseIterable {
    case missing, complete, weakerKnown = "weaker", unknown, nonString = "non_string", error, notRun = "not_run"
    static func legacy(_ value: Any?) -> MatrixCell {
        guard let value = value else { return .missing }
        guard let s = value as? String else { return .nonString }
        if s == "NSFileProtectionComplete" { return .complete }
        if ["NSFileProtectionNone", "NSFileProtectionCompleteUnlessOpen", "NSFileProtectionCompleteUntilFirstUserAuthentication"].contains(s) { return .weakerKnown }
        return .unknown
    }
    static func typed(_ value: String?, completeRaw: String, weakerRaw: Set<String>) -> MatrixCell {
        guard let value = value else { return .missing }
        if value == completeRaw { return .complete }
        if weakerRaw.contains(value) { return .weakerKnown }
        return .unknown
    }
}
enum MatrixAction: String {
    case ok, cocoa, posix, other, notRun = "not_run"
    static func classify(_ error: Error) -> MatrixAction {
        let e = error as NSError
        if e.domain == NSCocoaErrorDomain { return .cocoa }
        if e.domain == NSPOSIXErrorDomain { return .posix }
        return .other
    }
}
struct MatrixRow: Identifiable {
    let id: String
    let create: MatrixAction
    let setProtection: MatrixAction
    let legacy: MatrixCell
    let url: MatrixCell
    let setBackup: MatrixAction
    let backup: String
    let bytes: String
    // Every field is a closed enumeration or fixed diagnostic ID. No path or system error string.
    var line: String {
        "\(id) | \(create.rawValue) / \(setProtection.rawValue) | \(legacy.rawValue) / \(url.rawValue) | \(setBackup.rawValue) / \(backup) | \(bytes)"
    }
}
#if os(iOS)
enum MatrixProbe {
    private static let data = Data("SOLAPATH generated protection diagnostic — not user data".utf8)
    private static func action(_ body: () throws -> Void) -> MatrixAction {
        do { try body(); return .ok } catch { return .classify(error) }
    }
    private static func observe(_ url: URL, id: String, expected: FileAttributeType, creation: MatrixAction, setter: MatrixAction) -> MatrixRow {
        guard creation == .ok else {
            return MatrixRow(id: id, create: creation, setProtection: setter, legacy: .notRun, url: .notRun, setBackup: .notRun, backup: "not_run", bytes: "not_run")
        }
        let fm = FileManager.default
        // Confirm object type before reading or mutating metadata.
        guard let attrs = try? fm.attributesOfItem(atPath: url.path), attrs[.type] as? FileAttributeType == expected else {
            return MatrixRow(id: id, create: creation, setProtection: setter, legacy: .error, url: .error, setBackup: .notRun, backup: "not_run", bytes: "not_run")
        }
        let legacy = MatrixCell.legacy(attrs[.protectionKey])
        var fresh = url
        fresh.removeAllCachedResourceValues()
        let typed: MatrixCell
        do { typed = MatrixCell.typed(try fresh.resourceValues(forKeys: [.fileProtectionKey]).fileProtection?.rawValue,
                completeRaw: URLFileProtection.complete.rawValue, weakerRaw: [URLFileProtection.none.rawValue, URLFileProtection.completeUnlessOpen.rawValue, URLFileProtection.completeUntilFirstUserAuthentication.rawValue]) }
        catch { typed = .error }
        let backupSet = action {
            var u = url
            var v = URLResourceValues()
            v.isExcludedFromBackup = true
            try u.setResourceValues(v)
        }
        var backupURL = url
        backupURL.removeAllCachedResourceValues()
        let backup: String
        do {
            let readback = try backupURL.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup
            backup = readback.map { $0 ? "excluded" : "not_excluded" } ?? "missing"
        } catch { backup = "error" }
        let bytes: String
        if expected == .typeDirectory {
            bytes = "n/a"
        } else {
            do { bytes = try Data(contentsOf: url) == data ? "match" : "mismatch" }
            catch { bytes = "error" }
        }
        return MatrixRow(id: id, create: creation, setProtection: setter, legacy: legacy, url: typed, setBackup: backupSet, backup: backup, bytes: bytes)
    }
    // No enumeration, sweep, overwrite, or deletion. Fresh source-specific base must not exist.
    static func run(base: URL) throws -> [MatrixRow] {
        let fm = FileManager.default
        do {
            _ = try fm.attributesOfItem(atPath: base.path)
            throw CocoaError(.fileWriteFileExists)
        } catch {
            let e = error as NSError
            guard e.domain == NSCocoaErrorDomain && [NSFileNoSuchFileError, NSFileReadNoSuchFileError].contains(e.code) else { throw error }
        }
        try fm.createDirectory(at: base, withIntermediateDirectories: false)
        let complete: [FileAttributeKey: Any] = [.protectionKey: FileProtectionType.complete.rawValue]
        var rows = [MatrixRow]()
        func directory(_ id: String, atCreate: Bool, postSet: Bool) {
            let u = base.appendingPathComponent(id, isDirectory: true)
            let made = action { try fm.createDirectory(at: u, withIntermediateDirectories: false, attributes: atCreate ? complete : nil) }
            let set: MatrixAction = made == .ok && postSet ? action { try fm.setAttributes(complete, ofItemAtPath: u.path) } : .notRun
            rows.append(observe(u, id: id, expected: .typeDirectory, creation: made, setter: set))
        }
        func file(_ id: String, writeProtected: Bool, createProtected: Bool, postSet: Bool) {
            let u = base.appendingPathComponent(id)
            // createFile requires a new pathname: base was created exclusively above and this logical ID is fixed/unique.
            let made = action {
                if createProtected {
                    guard !fm.fileExists(atPath: u.path) else { throw CocoaError(.fileWriteFileExists) }
                    guard fm.createFile(atPath: u.path, contents: data, attributes: complete) else { throw CocoaError(.fileWriteUnknown) }
                } else {
                    let options: Data.WritingOptions = writeProtected ? [.withoutOverwriting, .completeFileProtection] : [.withoutOverwriting]
                    try data.write(to: u, options: options)
                }
            }
            let set: MatrixAction = made == .ok && postSet ? action { try fm.setAttributes(complete, ofItemAtPath: u.path) } : .notRun
            rows.append(observe(u, id: id, expected: .typeRegular, creation: made, setter: set))
        }
        directory("D0", atCreate: false, postSet: false)
        directory("D1", atCreate: false, postSet: true)
        directory("D2", atCreate: true, postSet: false)
        file("F0", writeProtected: false, createProtected: false, postSet: false)
        file("F1", writeProtected: false, createProtected: false, postSet: true)
        file("F2", writeProtected: true, createProtected: false, postSet: false)
        file("F3", writeProtected: false, createProtected: true, postSet: false)
        return rows
    }
}
#endif
