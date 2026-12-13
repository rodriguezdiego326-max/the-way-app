import Foundation

final class FakeTask: TranscriptionUploadTask {
    var starts = 0
    var cancels = 0
    func resume() { starts += 1 }
    func cancel() { cancels += 1 }
}
func check(_ value: @autoclosure () -> Bool, _ message: String) {
    guard value() else { fatalError(message) }
}
let registry = TranscriptionUploadRegistry()
let a = FakeTask(), b = FakeTask(), peer = FakeTask()
let ka = UUID(), kb = UUID(), kp = UUID()
check(registry.registerAndStart(a, key: ka, jobId: "A"), "start A")
check(registry.registerAndStart(b, key: kb, jobId: "A"), "start B")
check(registry.registerAndStart(peer, key: kp, jobId: "peer"), "start peer")
var completions = 0
registry.cancel(jobId: "A") { ok in check(ok, "settled result"); completions += 1 }
check(completions == 0 && a.cancels == 1 && b.cancels == 1 && peer.cancels == 0, "must await callbacks, isolate peer")
registry.remove(key: ka, jobId: "A")
check(completions == 0, "wait for final task")
registry.cancel(jobId: "A") { ok in check(ok, "repeat result"); completions += 1 }
registry.remove(key: kb, jobId: "A")
check(completions == 2, "settle both waiters")
check(!registry.remove(key: kb, jobId: "A"), "duplicate callback ignored")
check(completions == 2, "exactly once")
print("PASS multi-task settlement, repeated cancel, duplicate callback, peer isolation")
let late = FakeTask()
check(!registry.registerAndStart(late, key: UUID(), jobId: "A"), "late registration rejected")
check(late.starts == 0 && late.cancels == 1, "never resume after cancel")
registry.cancel(jobId: "empty") { ok in check(ok, "empty immediate") }
check(!registry.registerAndStart(FakeTask(), key: UUID(), jobId: "empty"), "empty cancellation seals job")
print("PASS late registration and empty cancellation")
let timed = TranscriptionUploadRegistry(), task = FakeTask(), kt = UUID()
timed.registerAndStart(task, key: kt, jobId: "timed")
let timeout = DispatchSemaphore(value: 0)
timed.cancel(jobId: "timed", timeout: 0.02) { ok in check(!ok, "timeout must fail"); timeout.signal() }
check(timeout.wait(timeout: .now() + 2) == .success, "timeout arrives")
check(!timed.registerAndStart(FakeTask(), key: UUID(), jobId: "timed"), "timeout does not reopen job")
var retried = false
timed.cancel(jobId: "timed") { ok in check(ok, "retry settlement"); retried = true }
check(!retried, "timeout keeps task tracking")
timed.remove(key: kt, jobId: "timed")
check(retried, "retry settles on callback")
print("PASS timeout retains tracking and retry waits for settlement")
registry.cancelEverything()
check(peer.cancels == 1, "teardown cancels peer")
check(!registry.registerAndStart(FakeTask(), key: UUID(), jobId: "new"), "teardown forbids new work")
print("PASS teardown prevents new work")
// Real lock contention: each registration either starts before cancellation or is rejected.
for _ in 0..<200 {
    let r = TranscriptionUploadRegistry(), t = FakeTask(), k = UUID(), group = DispatchGroup()
    group.enter(); DispatchQueue.global().async { r.registerAndStart(t, key: k, jobId: "race"); group.leave() }
    group.enter(); DispatchQueue.global().async { r.cancel(jobId: "race", timeout: 2) { _ in }; group.leave() }
    group.wait()
    check(t.starts <= 1 && t.cancels >= 1, "race cannot escape cancellation")
    r.remove(key: k, jobId: "race")
    check(!r.registerAndStart(FakeTask(), key: UUID(), jobId: "race"), "race job stays closed")
}
print("PASS 200 concurrent registration/cancellation races")
