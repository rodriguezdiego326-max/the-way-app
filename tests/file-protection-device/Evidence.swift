import Foundation

// Test-only evidence gate. A simulator, cancelled share, missing attribute or
// interrupted observation can never produce physical-device qualification.
struct ProtectionEvidence: Codable {
    enum Stage: String, Codable { case ready, relaunch, lock, share, passed, stopped, deviceRequired }
    enum Failure: Error { case invalidEvidence }
    static let required = ["rootComplete", "copyComplete", "backupExcluded", "byteIdentity",
        "exclusiveCopy", "activeCopyPreserved", "cleanupIdempotent", "unrelatedPreserved",
        "processChanged", "abandonedCopyPresent", "abandonedCopyRemoved", "originalsPreserved",
        "protectedDataUnavailable", "bundleControlReadable", "lockedReadDenied", "lockedWriteDenied",
        "unlockReadRestored", "attributesRetained", "shareCompleted", "shareCopyRemoved"]
    var schemaVersion = 1
    var sourceCommit: String
    var buildNumber: Int
    var simulator: Bool
    var run: String
    var stage: Stage = .ready
    var checks = [String: Bool]()
    var firstProcess: String
    var firstPid: Int32
    var secondProcess: String?
    var secondPid: Int32?
    var shareCancelledCount = 0
    var failure: String?
    var deviceQualified: Bool { !simulator && stage == .passed && Self.required.allSatisfy { checks[$0] == true } }
    var releaseReady: Bool { false }
    var realProviderCalls: Int { 0 }

    static func uuid(_ s: String) -> Bool { UUID(uuidString: s)?.uuidString.lowercased() == s }
    static func hex(_ s: String, count: Int) -> Bool {
        s.count == count && s.allSatisfy { "0123456789abcdef".contains($0) }
    }
    func validate(source: String, build: Int, simulated: Bool) throws {
        guard schemaVersion == 1, sourceCommit == source, Self.hex(source, count: 40),
              buildNumber == build, build > 0, simulator == simulated, Self.uuid(run),
              Self.uuid(firstProcess), firstPid > 0, shareCancelledCount >= 0,
              shareCancelledCount <= 100, Set(checks.keys).isSubset(of: Set(Self.required)) else { throw Failure.invalidEvidence }
        let rank: [Stage: Int] = [.ready: 0, .relaunch: 1, .lock: 2, .share: 3, .passed: 4, .stopped: -1, .deviceRequired: -1]
        let n = rank[stage]!
        if n >= 1 { try require(Array(Self.required[0..<8])) }
        if n >= 2 {
            try require(Array(Self.required[8..<12]))
            guard let p = secondProcess, Self.uuid(p), p != firstProcess,
                  let pid = secondPid, pid > 0, pid != firstPid else { throw Failure.invalidEvidence }
        }
        if n >= 3 { try require(Array(Self.required[12..<18])) }
        if n >= 4 { try require(Self.required); guard !simulator else { throw Failure.invalidEvidence } }
        if stage == .deviceRequired { guard simulator && !deviceQualified else { throw Failure.invalidEvidence } }
    }
    func require(_ names: [String]) throws {
        guard names.allSatisfy({ checks[$0] == true }) else { throw Failure.invalidEvidence }
    }
    mutating func prepared(_ observations: [String: Bool]) throws {
        guard stage == .ready else { throw Failure.invalidEvidence }
        let names = Array(Self.required[0..<8])
        guard Set(observations.keys) == Set(names), observations.values.allSatisfy({ $0 }) else { throw Failure.invalidEvidence }
        checks.merge(observations) { _, new in new }; stage = .relaunch
    }
    mutating func relaunched(process: String, pid: Int32, present: Bool, removed: Bool, originals: Bool) throws {
        guard stage == .relaunch, Self.uuid(process), process != firstProcess, pid > 0,
              pid != firstPid, present, removed, originals else { throw Failure.invalidEvidence }
        secondProcess = process; secondPid = pid
        for k in Self.required[8..<12] { checks[k] = true }; stage = .lock
    }
    mutating func unlocked(unavailable: Bool, control: Bool, readDenied: Bool, writeDenied: Bool,
                          restored: Bool, attributes: Bool) throws {
        guard stage == .lock, !simulator, unavailable, control, readDenied, writeDenied,
              restored, attributes else { throw Failure.invalidEvidence }
        for k in Self.required[12..<18] { checks[k] = true }; stage = .share
    }
    mutating func shared(completed: Bool, error: Bool, removed: Bool, originals: Bool) throws {
        guard stage == .share, !simulator, !error, removed, originals else { throw Failure.invalidEvidence }
        if !completed { shareCancelledCount += 1; return }
        checks["shareCompleted"] = true; checks["shareCopyRemoved"] = true
        try require(Self.required); stage = .passed
    }
    mutating func stop(_ code: String, deviceRequired: Bool = false) {
        failure = code; stage = deviceRequired && simulator ? .deviceRequired : .stopped
    }
}

// Only a permission error is evidence of denied access. Missing files, locked
// app state alone, expired background time and generic I/O errors are not.
func protectionPermissionDenied(_ error: Error) -> Bool {
    let e = error as NSError
    if e.domain == NSCocoaErrorDomain { return [NSFileReadNoPermissionError, NSFileWriteNoPermissionError].contains(e.code) }
    if e.domain == NSPOSIXErrorDomain { return [Int(EACCES), Int(EPERM)].contains(e.code) }
    return false
}
