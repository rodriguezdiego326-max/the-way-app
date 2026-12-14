import Foundation
import CryptoKit
import AVFoundation
import Capacitor

// Compiled only in the generated offline target. No request falls through.
final class ProbeTransport: URLProtocol {
    static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProbeTransport.self]
        return URLSession(configuration: config)
    }()
    static let lock = NSLock()
    static var attempts = 0
    static var stopped = false
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url, url.host == "recorder.invalid",
              request.httpMethod == "POST", url.path.hasSuffix("/part-0.m4a") else {
            client?.urlProtocol(self, didFailWithError: URLError(.badURL))
            return
        }
        Self.lock.lock()
        Self.attempts += 1
        let n = Self.attempts
        Self.lock.unlock()
        if n == 1 { return } // Hold until the real task is cancelled.
        if n == 2 {
            client?.urlProtocol(self, didFailWithError: URLError(.networkConnectionLost))
            return
        }
        let reply = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: nil)!
        client?.urlProtocol(self, didReceive: reply, cacheStoragePolicy: .notAllowed)
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {
        Self.lock.lock()
        if Self.attempts == 1 { Self.stopped = true }
        Self.lock.unlock()
    }
}

extension SermonRecorderPlugin {
    private func makeAudio(_ url: URL) throws {
        let settings: [String: Any] = [AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: 44100, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 64000]
        let audio = try AVAudioFile(forWriting: url, settings: settings)
        let buffer = AVAudioPCMBuffer(pcmFormat: audio.processingFormat, frameCapacity: 88200)!
        buffer.frameLength = buffer.frameCapacity
        for i in 0..<Int(buffer.frameLength) {
            buffer.floatChannelData![0][i] = Float(sin(Double(i) * 0.04) * 0.05)
        }
        try audio.write(from: buffer)
    }

    @objc func probe(_ call: CAPPluginCall) {
        guard let source = fileURL(for: "probe.m4a") else { call.reject("source"); return }
        do {
            if call.getBool("prepare") == true { try makeAudio(source) }
            let hash = SHA256.hash(data: try Data(contentsOf: source)).map { String(format: "%02x", $0) }.joined()
            let marker = source.deletingLastPathComponent().appendingPathComponent("original.sha256")
            if call.getBool("prepare") == true { try Data(hash.utf8).write(to: marker, options: .atomic) }
            let intact = try Data(contentsOf: marker) == Data(hash.utf8)
            if let label = call.getString("stage"), label.range(of: "^[a-z_]{1,48}$", options: .regularExpression) != nil {
                let report = source.deletingLastPathComponent().appendingPathComponent("probe.txt")
                try Data(label.utf8).write(to: report, options: .atomic)
            }
            ProbeTransport.lock.lock()
            let count = ProbeTransport.attempts
            let stopped = ProbeTransport.stopped
            ProbeTransport.lock.unlock()
            let token = call.getString("token") ?? ""
            let removed = UUID(uuidString: token) != nil && !FileManager.default.fileExists(atPath: Self.transcriptionCacheFolder(token: token).path)
            call.resolve(["attempts": count, "stopped": stopped, "removed": removed,
                          "original": intact && Self.uploadableSize(of: source) != nil])
        } catch { call.reject("fixture") }
    }
}
