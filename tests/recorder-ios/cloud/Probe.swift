import Foundation
import Capacitor
import CryptoKit

final class CloudFixture: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    static let shared = CloudFixture()
    static let hashes = [/*HASHES*/]
    static let samples = [/*SAMPLES*/]
    static func matches(_ bytes: Data, _ job: String, _ index: Int) -> Bool {
        guard let expected = hashes[job], expected.indices.contains(index), bytes.count <= 524288 else { return false }
        return SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined() == expected[index]
    }
    static func valid(_ file: URL, _ job: String, _ index: Int, _ path: String) -> Bool {
        guard path == "/*BASE*/" + job + "/part-\(index).m4a", let bytes = try? Data(contentsOf: file) else { return false }
        return matches(bytes, job, index)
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
            call.resolve(["removed": !FileManager.default.fileExists(atPath: Self.transcriptionCacheFolder(token: token).path)])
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
    // Copy the approved AAC without re-encoding it. A new export changes the digest.
    @objc func prepareTranscriptionParts(_ call: CAPPluginCall) {
        guard let job = call.getString("fileName"), let samples = CloudFixture.samples[job], samples.count == 2 else {
            call.reject("Fixture mismatch")
            return
        }
        let token = UUID().uuidString
        let folder = Self.transcriptionCacheFolder(token: token)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var parts: [[String: Int]] = []
            for (index, sample) in samples.enumerated() {
                guard let bytes = Data(base64Encoded: sample), CloudFixture.matches(bytes, job, index) else {
                    throw CocoaError(.fileReadCorruptFile)
                }
                try bytes.write(to: folder.appendingPathComponent("part-\(index).m4a"), options: .atomic)
                parts.append(["partIndex": index, "sizeBytes": bytes.count])
            }
            call.resolve(["token": token, "parts": parts])
        } catch {
            try? FileManager.default.removeItem(at: folder)
            call.reject("Cannot prepare sample")
        }
    }
}
