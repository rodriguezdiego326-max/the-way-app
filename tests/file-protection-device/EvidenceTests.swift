import Foundation

@main struct EvidenceTests {
    static func main() throws {
        let source = String(repeating: "a", count: 40)
        var count = 0
        func reject(_ label: String, _ action: () throws -> Void) {
            do { try action(); fatalError("Expected rejection: \(label)") } catch { count += 1 }
        }
        func fresh(_ sim: Bool = false) -> ProtectionEvidence {
            ProtectionEvidence(sourceCommit: source, buildNumber: 342, simulator: sim,
                run: UUID().uuidString.lowercased(), firstProcess: UUID().uuidString.lowercased(), firstPid: 123)
        }
        func prepared(_ sim: Bool = false) throws -> ProtectionEvidence {
            var e = fresh(sim); try e.prepared(Dictionary(uniqueKeysWithValues: ProtectionEvidence.required[0..<8].map { ($0, true) })); return e
        }
        func lock(_ sim: Bool = false) throws -> ProtectionEvidence {
            var e = try prepared(sim); try e.relaunched(process: UUID().uuidString.lowercased(), pid: 124,
                present: true, removed: true, originals: true); return e
        }
        func share() throws -> ProtectionEvidence {
            var e = try lock(); try e.unlocked(unavailable: true, control: true, readDenied: true,
                writeDenied: true, restored: true, attributes: true); return e
        }
        for key in ProtectionEvidence.required[0..<8] {
            reject("missing \(key)") { var e = fresh(); var checks = Dictionary(uniqueKeysWithValues: ProtectionEvidence.required[0..<8].map { ($0, true) }); checks.removeValue(forKey: key); try e.prepared(checks) }
        }
        reject("same process") { var e = try prepared(); try e.relaunched(process: e.firstProcess, pid: 124, present: true, removed: true, originals: true) }
        reject("same pid") { var e = try prepared(); try e.relaunched(process: UUID().uuidString.lowercased(), pid: 123, present: true, removed: true, originals: true) }
        reject("OS already evicted copy") { var e = try prepared(); try e.relaunched(process: UUID().uuidString.lowercased(), pid: 124, present: false, removed: true, originals: true) }
        reject("cleanup incomplete") { var e = try prepared(); try e.relaunched(process: UUID().uuidString.lowercased(), pid: 124, present: true, removed: false, originals: true) }
        reject("original modified") { var e = try prepared(); try e.relaunched(process: UUID().uuidString.lowercased(), pid: 124, present: true, removed: true, originals: false) }
        for index in 0..<6 { reject("incomplete lock proof \(index)") {
            var e = try lock(); var v = Array(repeating: true, count: 6); v[index] = false
            try e.unlocked(unavailable: v[0], control: v[1], readDenied: v[2], writeDenied: v[3], restored: v[4], attributes: v[5])
        } }
        reject("simulator lock result") { var e = try lock(true); try e.unlocked(unavailable: true, control: true, readDenied: true, writeDenied: true, restored: true, attributes: true) }
        reject("out of order") { var e = fresh(); try e.shared(completed: true, error: false, removed: true, originals: true) }
        reject("share error") { var e = try share(); try e.shared(completed: true, error: true, removed: true, originals: true) }
        reject("share copy remains") { var e = try share(); try e.shared(completed: true, error: false, removed: false, originals: true) }
        var cancelled = try share(); try cancelled.shared(completed: false, error: false, removed: true, originals: true)
        precondition(!cancelled.deviceQualified && cancelled.stage == .share && cancelled.shareCancelledCount == 1); count += 1
        var pass = try share(); try pass.shared(completed: true, error: false, removed: true, originals: true)
        precondition(pass.deviceQualified && !pass.releaseReady && pass.realProviderCalls == 0); count += 1
        let data = try JSONEncoder().encode(pass); let decoded = try JSONDecoder().decode(ProtectionEvidence.self, from: data)
        try decoded.validate(source: source, build: 342, simulated: false); count += 1
        reject("receipt from another build") { try decoded.validate(source: source, build: 343, simulated: false) }
        reject("receipt from another source") { try decoded.validate(source: String(repeating: "b", count: 40), build: 342, simulated: false) }
        reject("forged simulator pass") { var e = decoded; e.simulator = true; try e.validate(source: source, build: 342, simulated: true) }
        reject("unknown check") { var e = decoded; e.checks["notReviewed"] = true; try e.validate(source: source, build: 342, simulated: false) }
        reject("path traversal run") { var e = decoded; e.run = "../other"; try e.validate(source: source, build: 342, simulated: false) }
        reject("missing pass check") { var e = decoded; e.checks["lockedReadDenied"] = false; try e.validate(source: source, build: 342, simulated: false) }
        for error in [NSError(domain: NSCocoaErrorDomain, code: NSFileNoSuchFileError), NSError(domain: NSCocoaErrorDomain, code: NSFileReadUnknownError), NSError(domain: NSPOSIXErrorDomain, code: Int(ENOENT)), NSError(domain: "unknown", code: 513)] {
            precondition(!protectionPermissionDenied(error)); count += 1
        }
        for error in [NSError(domain: NSCocoaErrorDomain, code: NSFileReadNoPermissionError), NSError(domain: NSCocoaErrorDomain, code: NSFileWriteNoPermissionError), NSError(domain: NSPOSIXErrorDomain, code: Int(EACCES)), NSError(domain: NSPOSIXErrorDomain, code: Int(EPERM))] {
            precondition(protectionPermissionDenied(error)); count += 1
        }
        print("Protection evidence boundaries: \(count) checks passed")
    }
}
