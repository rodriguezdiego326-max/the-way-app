"""Generate an explicitly diagnostic-only cache from the exact shipping Swift bytes.

All patches are bounded and individually reversible. The original shipping file is
never edited. The instrumented copy is NOT shipping-hardware qualification.
"""
import hashlib
from pathlib import Path
CACHE_SHA = "5b989bf03645efdaadfe45c056e1e9ace636da3e7c0683eb6615cfdd1fa86d8f"

def sha(data):
    return hashlib.sha256(data).hexdigest()

def before(line, label):
    indent = line[:len(line)-len(line.lstrip())]
    return (line, indent+'fixtureDiagnosticPhase = "'+label+'"\n'+line)

def nested(line, label):
    indent = line[:len(line)-len(line.lstrip())]
    return (line, indent+'fixtureDiagnosticPhase = tracePrefix + ".'+label+'"\n'+line)

PATCHES = [
    ('    private var active = Set<String>()\n','''    private var active = Set<String>()
    // Fixture-generated trace only; no paths, tokens, raw error descriptions or payloads.
    private(set) var fixtureDiagnosticPhase = "not_started"
    private(set) var fixtureDiagnosticFirstPhase: String?
    private(set) var fixtureDiagnosticFirstError: String?
    private(set) var fixtureDiagnosticProtection = "not_observed"
    private(set) var fixtureDiagnosticBackup = "not_observed"

    static func fixtureDiagnosticError(_ error: Error) -> String {
        let e = error as NSError
        let group: String
        if e.domain == NSCocoaErrorDomain { group = "cocoa" }
        else if e.domain == NSPOSIXErrorDomain { group = "posix" }
        else { return "other" }
        guard (-1000000...1000000).contains(e.code) else { return group + "_out_of_range" }
        return group + ":" + String(e.code)
    }
    private func fixtureClassifyProtection(_ value: Any?) -> String {
        guard let value = value else { return "missing" }
        guard let string = value as? String else { return "non_string" }
        if string == "NSFileProtectionComplete" { return "complete" }
        if ["NSFileProtectionNone", "NSFileProtectionCompleteUnlessOpen", "NSFileProtectionCompleteUntilFirstUserAuthentication"].contains(string) { return "weaker_known" }
        return "unrecognized"
    }
'''),
    ('    private func directory(_ url: URL, create: Bool) throws -> Bool {\n        let files = FileManager.default','    private func directory(_ url: URL, create: Bool) throws -> Bool {\n        let tracePrefix = fixtureDiagnosticPhase\n        let files = FileManager.default'),
    nested('            let attributes = try files.attributesOfItem(atPath: url.path)\n            guard attributes[.type] as? FileAttributeType == .typeDirectory else {\n                throw CocoaError(.fileReadInvalidFileName)','read_existing'),
    nested('            try files.createDirectory(at: url, withIntermediateDirectories: false)','create'),
    nested('            let attributes = try files.attributesOfItem(atPath: url.path)\n            guard attributes[.type] as? FileAttributeType == .typeDirectory else { throw CocoaError(.fileReadInvalidFileName) }','read_created'),
    ('        #if os(iOS)\n        // Fail closed on protection/backup-attribute failure, even on a cache file.','        #if os(iOS)\n        let tracePrefix = fixtureDiagnosticPhase\n        fixtureDiagnosticProtection = "not_observed"\n        fixtureDiagnosticBackup = "not_observed"\n        // Fail closed on protection/backup-attribute failure, even on a cache file.'),
    nested('        try FileManager.default.setAttributes([.protectionKey: FileProtectionType.complete.rawValue], ofItemAtPath: input.path)','protection_set'),
    nested('        let attributes = try FileManager.default.attributesOfItem(atPath: input.path)','protection_read'),
    ('        guard Self.isCompleteProtection(attributes[.protectionKey]) else { throw CocoaError(.fileWriteNoPermission) }','        fixtureDiagnosticPhase = tracePrefix + ".protection_assert"\n        fixtureDiagnosticProtection = fixtureClassifyProtection(attributes[.protectionKey])\n        guard Self.isCompleteProtection(attributes[.protectionKey]) else { throw CocoaError(.fileWriteNoPermission) }'),
    nested('        try url.setResourceValues(values)','backup_set'),
    ('        guard try url.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true else { throw CocoaError(.fileWriteNoPermission) }','''        fixtureDiagnosticPhase = tracePrefix + ".backup_read"
        let observedBackup = try url.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup
        fixtureDiagnosticPhase = tracePrefix + ".backup_assert"
        fixtureDiagnosticBackup = observedBackup.map { $0 ? "excluded" : "not_excluded" } ?? "missing"
        guard observedBackup == true else { throw CocoaError(.fileWriteNoPermission) }'''),
    ('    private func remove(_ token: String) throws {\n        let file = try destination(token)','    private func remove(_ token: String) throws {\n        let tracePrefix = fixtureDiagnosticPhase\n        fixtureDiagnosticPhase = tracePrefix + ".destination"\n        let file = try destination(token)'),
    nested('        guard try directory(root, create: false) else { return }\n        do {\n            let attributes = try FileManager.default.attributesOfItem(atPath: file.path)','root'),
    nested('            try FileManager.default.removeItem(at: file)','remove'),
    ('    private func sweep() throws {\n        guard try directory(root, create: false) else { return }\n        for item in try FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil) {','    private func sweep() throws {\n        let tracePrefix = fixtureDiagnosticPhase\n        fixtureDiagnosticPhase = tracePrefix + ".root"\n        guard try directory(root, create: false) else { return }\n        fixtureDiagnosticPhase = tracePrefix + ".list"\n        for item in try FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil) {'),
    nested('            try remove(token)\n        }\n    }','remove'),
    ('    func cleanupAbandoned() throws {\n        lock.lock(); defer { lock.unlock() }\n        try sweep()','    func cleanupAbandoned() throws {\n        lock.lock(); defer { lock.unlock() }\n        fixtureDiagnosticPhase = "cleanup_abandoned"\n        fixtureDiagnosticFirstPhase = nil\n        fixtureDiagnosticFirstError = nil\n        try sweep()'),
    ('    func prepare(source: URL, token: String) throws -> (url: URL, sizeBytes: Int64) {\n        lock.lock(); defer { lock.unlock() }\n        let output = try destination(token)','    func prepare(source: URL, token: String) throws -> (url: URL, sizeBytes: Int64) {\n        lock.lock(); defer { lock.unlock() }\n        fixtureDiagnosticFirstPhase = nil\n        fixtureDiagnosticFirstError = nil\n        fixtureDiagnosticProtection = "not_observed"\n        fixtureDiagnosticBackup = "not_observed"\n        fixtureDiagnosticPhase = "destination"\n        let output = try destination(token)'),
    before('        guard active.isEmpty else { throw CocoaError(.fileWriteUnknown) }','active_token_check'),
    before('        try sweep()\n        guard try directory(source.deletingLastPathComponent(), create: false) else { throw CocoaError(.fileNoSuchFile) }','initial_sweep'),
    before('        guard try directory(source.deletingLastPathComponent(), create: false) else { throw CocoaError(.fileNoSuchFile) }','source_parent'),
    before('        let before = try files.attributesOfItem(atPath: source.path)','source_attributes'),
    before('        guard before[.type] as? FileAttributeType == .typeRegular,','source_type_size_inode_device'),
    before('        _ = try directory(root, create: true)','root_directory'),
    before('        try protect(root)','root_protect'),
    before('            _ = try files.attributesOfItem(atPath: output.path)','output_existence'),
    before('            try Data().write(to: output, options: .withoutOverwriting)','exclusive_create'),
    before('            try protect(output)','output_protect'),
    before('            let input = try FileHandle(forReadingFrom: source)','open_input'),
    before('            let writer = try FileHandle(forWritingTo: output)','open_output'),
    before('            while let bytes = try input.read(upToCount: 1024 * 1024), !bytes.isEmpty {','copy_read_write'),
    before('            try writer.synchronize()','sync_output'),
    before('            let after = try files.attributesOfItem(atPath: source.path)','source_recheck'),
    before('            let result = try files.attributesOfItem(atPath: output.path)','output_recheck'),
    before('            guard after[.type] as? FileAttributeType == .typeRegular,','identity_size_check'),
    before('            return (output, copied)','complete'),
    ('        } catch {\n            active.remove(token)\n            // A cleanup failure is not swallowed; the subsequent sweep retries.\n            if created { try remove(token) }\n            throw error','''        } catch {
            fixtureDiagnosticFirstPhase = fixtureDiagnosticPhase
            fixtureDiagnosticFirstError = Self.fixtureDiagnosticError(error)
            active.remove(token)
            // A cleanup failure is not swallowed; the subsequent sweep retries.
            if created {
                fixtureDiagnosticPhase = "failure_cleanup"
                try remove(token)
            }
            fixtureDiagnosticPhase = fixtureDiagnosticFirstPhase ?? "prepare_failed"
            throw error'''),
]

def transform(data):
    assert sha(data)==CACHE_SHA, "refuse unreviewed shipping source"
    text=data.decode()
    for a,b in PATCHES:
        assert text.count(a)==1, "ambiguous trace patch"
        text=text.replace(a,b)
    transformed=text.encode()
    assert reverse(transformed)==data, "trace patches not reversible"
    return transformed

def reverse(data):
    text=data.decode()
    for a,b in reversed(PATCHES):
        assert text.count(b)==1, "ambiguous inverse trace patch"
        text=text.replace(b,a)
    return text.encode()
