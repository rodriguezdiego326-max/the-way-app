import Foundation
import Capacitor
import AVFoundation
import CryptoKit

final class CloudFixture: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    static let shared = CloudFixture()
    static let sources: [String: (String, String)] = [/*SOURCES*/]
    private static let lock = NSLock()
    private static var prepared: [String: (String, [String])] = [:]
    static func digest(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
    static func source(_ job: String) -> URL? {
        guard let (language, hash) = sources[job],
              let url = Bundle.main.url(forResource: "sample-" + language, withExtension: "m4a", subdirectory: "public"),
              let bytes = try? Data(contentsOf: url), bytes.count <= 5500000, digest(bytes) == hash,
              abs(AVURLAsset(url: url).duration.seconds - 390) <= 0.1 else { return nil }
        return url
    }
    static func register(_ token: String, _ job: String, _ parts: [TranscriptionExportedPart]) -> Bool {
        guard sources[job] != nil, parts.count == 2 else { return false }
        let bounds = [(0, 363000), (357000, 390000)]
        var hashes: [String] = []
        for (index, part) in parts.enumerated() {
            guard part.startMs == bounds[index].0, abs(part.endMs - bounds[index].1) <= 100,
                  part.sizeBytes > 1024, part.sizeBytes <= 5500000,
                  let bytes = try? Data(contentsOf: part.localURL), bytes.count == part.sizeBytes,
                  abs(AVURLAsset(url: part.localURL).duration.seconds - Double(part.endMs - part.startMs) / 1000) <= 0.1
            else { return false }
            hashes.append(digest(bytes))
        }
        lock.lock(); defer { lock.unlock() }
        prepared[token] = (job, hashes)
        return true
    }
    static func forget(_ token: String) {
        lock.lock(); defer { lock.unlock() }
        prepared.removeValue(forKey: token)
    }
    static func removed(_ token: String) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return prepared[token] == nil
    }
    static func valid(_ file: URL, _ job: String, _ index: Int, _ token: String, _ path: String) -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard let (expectedJob, hashes) = prepared[token], job == expectedJob, hashes.indices.contains(index),
              path == "/*BASE*/" + job + "/part-\(index).m4a",
              let bytes = try? Data(contentsOf: file), bytes.count <= 5500000 else { return false }
        return digest(bytes) == hashes[index]
    }
    lazy var session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
extension SermonRecorderPlugin {
    @objc func probe(_ call: CAPPluginCall) {
        if let token = call.getString("token"), UUID(uuidString: token) != nil {
            call.resolve(["removed": CloudFixture.removed(token) && !FileManager.default.fileExists(atPath: Self.transcriptionCacheFolder(token: token).path)])
            return
        }
        guard call.getString("stage") == "device_ready", let path = fileURL(for: "probe.m4a") else {
            call.reject("Invalid stage")
            return
        }
        do {
            try "device_ready".write(to: path.deletingLastPathComponent().appendingPathComponent("probe.txt"), atomically: true, encoding: .utf8)
            call.resolve()
        } catch { call.reject("Check unavailable") }
    }
}
