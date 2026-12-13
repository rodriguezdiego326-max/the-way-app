import Foundation

protocol TranscriptionUploadTask: AnyObject {
    func resume()
    func cancel()
}
extension URLSessionUploadTask: TranscriptionUploadTask {}

final class TranscriptionUploadRegistry {
    private let lock = NSLock()
    private var uploadsByJob: [String: [UUID: TranscriptionUploadTask]] = [:]
    private var cancelledJobs = Set<String>()
    private var stopping = false
    private var waiters: [String: [UUID: (Bool) -> Void]] = [:]

    // Starting and registration share the cancellation lock. URLSession resume
    // does not synchronously call the completion handler.
    @discardableResult
    func registerAndStart(_ task: TranscriptionUploadTask, key: UUID, jobId: String) -> Bool {
        lock.lock()
        guard !stopping, !cancelledJobs.contains(jobId), uploadsByJob[jobId]?[key] == nil else {
            lock.unlock()
            task.cancel()
            return false
        }
        uploadsByJob[jobId, default: [:]][key] = task
        task.resume()
        lock.unlock()
        return true
    }

    @discardableResult
    func remove(key: UUID, jobId: String) -> Bool {
        lock.lock()
        guard uploadsByJob[jobId]?[key] != nil else { lock.unlock(); return false }
        uploadsByJob[jobId]?[key] = nil
        var callbacks: [(Bool) -> Void] = []
        if uploadsByJob[jobId]?.isEmpty == true {
            uploadsByJob[jobId] = nil
            callbacks = Array(waiters.removeValue(forKey: jobId)?.values ?? [:].values)
        }
        lock.unlock()
        callbacks.forEach { $0(true) }
        return true
    }

    // Keep tracking cancelled tasks until their URLSession completion callbacks.
    // A timeout reports failure, never permission to start remote cleanup.
    func cancel(jobId: String, timeout: TimeInterval = 15, completion: @escaping (Bool) -> Void) {
        lock.lock()
        cancelledJobs.insert(jobId)
        let tasks = Array(uploadsByJob[jobId]?.values ?? [:].values)
        guard !tasks.isEmpty else {
            lock.unlock()
            completion(true)
            return
        }
        let waiterId = UUID()
        waiters[jobId, default: [:]][waiterId] = completion
        lock.unlock()
        tasks.forEach { $0.cancel() }
        DispatchQueue.global().asyncAfter(deadline: .now() + timeout) { [weak self] in
            guard let self = self else { return }
            self.lock.lock()
            let callback = self.waiters[jobId]?.removeValue(forKey: waiterId)
            if self.waiters[jobId]?.isEmpty == true { self.waiters[jobId] = nil }
            self.lock.unlock()
            callback?(false)
        }
    }

    func cancelEverything() {
        lock.lock()
        stopping = true
        let tasks = uploadsByJob.values.flatMap { $0.values }
        lock.unlock()
        tasks.forEach { $0.cancel() }
    }
}
