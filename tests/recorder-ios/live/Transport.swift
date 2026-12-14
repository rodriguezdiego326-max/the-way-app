import Foundation

#if !targetEnvironment(simulator)
#error("This staging check may only run in an iOS simulator")
#endif

final class LiveProbe: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    static let job = "12df896f-8a98-44dc-9d52-7c8ff0d17851"
    static let destination = "https://axlfbhiedcrefyffmfvs.supabase.co/storage/v1/object/sermon-transcription-temp/86282b29-ff25-40d3-a971-19405976320d/" + job + "/part-0.m4a"
    static let shared = LiveProbe()
    private let lock = NSLock()
    private var stopping = false
    private var settled = false
    private var started = 0
    private var registry: TranscriptionUploadRegistry?
    private var credentials: [String]?
    lazy var session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)

    func authorize(_ candidate: TranscriptionUploadRegistry) -> [String]? {
        lock.lock()
        defer { lock.unlock() }
        guard started < 2 else { return nil }
        if credentials == nil {
            let file = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("live-input")
            guard let values = try? JSONDecoder().decode([String].self, from: Data(contentsOf: file)),
                  values.count == 2, values.allSatisfy({ !$0.isEmpty }) else { return nil }
            do { try FileManager.default.removeItem(at: file) } catch { return nil }
            credentials = values
        }
        registry = candidate
        started += 1
        defer { if started == 2 { credentials = nil } }
        return credentials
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
