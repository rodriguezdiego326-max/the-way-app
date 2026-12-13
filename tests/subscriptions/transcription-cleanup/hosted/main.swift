import Foundation

final class Probe: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    let registry = TranscriptionUploadRegistry()
    let key = UUID()
    let job = "d7f67d1a-8176-40ef-95fd-c1ad15907359"
    let done = DispatchSemaphore(value: 0)
    var sent = false
    var cancelled = false
    var settled = false
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didSendBodyData count: Int64, totalBytesSent total: Int64, totalBytesExpectedToSend expected: Int64) {
        guard total > 0, !sent else { return }
        sent = true
        registry.cancel(jobId: job) { ok in
            if ok { self.settled = true }
        }
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        cancelled = (error as? URLError)?.code == .cancelled
        if registry.remove(key: key, jobId: job) { done.signal() }
    }
}

func run() throws -> Bool {
    guard let token = readLine(), let api = readLine() else { return false }
    let p = Probe()
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: dir) }
    let file = dir.appendingPathComponent("part-1.m4a")
    try Data(repeating: 0, count: 1024).write(to: file)
    var request = URLRequest(url: URL(string:"https://axlfbhiedcrefyffmfvs.supabase.co/storage/v1/object/sermon-transcription-temp/86282b29-ff25-40d3-a971-19405976320d/"+p.job+"/part-1.m4a")!)
    request.httpMethod = "POST"
    request.setValue("Bearer "+token, forHTTPHeaderField:"Authorization")
    request.setValue(api, forHTTPHeaderField:"apikey")
    request.setValue("true", forHTTPHeaderField:"x-upsert")
    request.setValue("audio/mp4", forHTTPHeaderField:"Content-Type")
    let session = URLSession(configuration:.ephemeral, delegate:p, delegateQueue:nil)
    defer { session.invalidateAndCancel() }
    let task = session.uploadTask(with:request, fromFile:file)
    guard p.registry.registerAndStart(task,key:p.key,jobId:p.job),
          p.done.wait(timeout:.now()+30) == .success else { return false }
    return p.sent && p.cancelled && p.settled
}
if (try? run()) != true { exit(1) }
print("settled")
