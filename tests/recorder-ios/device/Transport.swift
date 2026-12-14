import Foundation

final class LiveProbe: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    static let job = "94862edf-76b6-4fac-9a43-183161a9de76"
    static let destination = "https://axlfbhiedcrefyffmfvs.supabase.co/storage/v1/object/sermon-transcription-temp/86282b29-ff25-40d3-a971-19405976320d/" + job + "/part-0.m4a"
    static let shared = LiveProbe()
    private let lock = NSLock()
    private var stopping = false
    private var settled = false
    private var started = 0
    private var registry: TranscriptionUploadRegistry?
    lazy var session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)

    func begin(_ candidate: TranscriptionUploadRegistry) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard started < 2 else { return false }
        registry = candidate
        started += 1
        return true
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64,
                    totalBytesSent: Int64, totalBytesExpectedToSend: Int64) {
        lock.lock()
        guard started == 2, totalBytesSent > 0, !stopping, let active = registry else { lock.unlock(); return }
        stopping = true
        lock.unlock()
        active.cancel(jobId: Self.job) { ok in
            self.lock.lock()
            self.settled = ok
            self.lock.unlock()
        }
    }
    func confirmed() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return stopping && settled && started == 2
    }
}
