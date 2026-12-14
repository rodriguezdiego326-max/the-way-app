import Foundation
import UIKit
import AVFoundation
import Speech
import Capacitor

@objc(SermonRecorderPlugin)
public class SermonRecorderPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SermonRecorderPlugin"
    public let jsName = "SermonRecorder"
    public let pluginMethods: [CAPPluginMethod] = ["ready","authorize","start","finish","discard"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }
    private var recorder: AVAudioRecorder?
    private var engine: SFSpeechRecognizer?
    private var task: SFSpeechRecognitionTask?
    private var pending: CAPPluginCall?
    private var generation = 0
    private var timer: DispatchWorkItem?
    private let sample = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("SolapathSpeechCheck.m4a")

    public override func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(interrupt),
            name: UIApplication.didEnterBackgroundNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(interrupt),
            name: AVAudioSession.interruptionNotification, object: nil)
    }

    @objc private func interrupt() {
        DispatchQueue.main.async { self.reset("interrupted") }
    }

    private func erase() -> Bool {
        do {
            if FileManager.default.fileExists(atPath: sample.path) {
                try FileManager.default.removeItem(at: sample)
            }
            return !FileManager.default.fileExists(atPath: sample.path)
        } catch { return false }
    }

    @discardableResult private func reset(_ reason: String, text: String? = nil) -> Bool {
        generation += 1
        timer?.cancel()
        timer = nil
        let call = pending
        pending = nil
        recorder?.stop()
        recorder = nil
        task?.cancel()
        task = nil
        engine = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        let cleaned = erase()
        if let text = text, cleaned { call?.resolve(["text":text, "cleaned":true]) }
        else { call?.reject("Speech check stopped", cleaned ? reason : "cleanup") }
        return cleaned
    }

    private func expire(_ seconds: Int) {
        timer?.cancel()
        let id = generation
        let action = DispatchWorkItem { [weak self] in
            guard let self = self, self.generation == id else { return }
            self.reset("timeout")
        }
        timer = action
        DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(seconds), execute: action)
    }

    @objc func ready(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.reset("restart") else { call.reject("Cleanup failed","cleanup"); return }
            #if targetEnvironment(simulator)
            let marker = self.sample.deletingLastPathComponent().appendingPathComponent("speech-ready")
            try? Data("clean".utf8).write(to: marker)
            #endif
            call.resolve(["cleaned":true])
        }
    }

    @objc func authorize(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pending == nil, self.recorder == nil, let lang = call.getString("locale"),
                  ["en-US","es-US"].contains(lang), let recognizer = SFSpeechRecognizer(locale: Locale(identifier: lang)),
                  recognizer.supportsOnDeviceRecognition else { call.reject("Unavailable","unsupported"); return }
            self.pending = call
            let id = self.generation
            SFSpeechRecognizer.requestAuthorization { status in
                DispatchQueue.main.async {
                    guard id == self.generation else { return }
                    guard status == .authorized else { self.reset("speech"); return }
                    AVAudioSession.sharedInstance().requestRecordPermission { allowed in
                        DispatchQueue.main.async {
                            guard id == self.generation else { return }
                            guard allowed else { self.reset("microphone"); return }
                            self.engine = recognizer
                            self.pending = nil
                            call.resolve()
                        }
                    }
                }
            }
        }
    }

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard UIApplication.shared.applicationState == .active, self.recorder == nil,
                  self.pending == nil, self.engine?.supportsOnDeviceRecognition == true,
                  SFSpeechRecognizer.authorizationStatus() == .authorized,
                  AVAudioSession.sharedInstance().recordPermission == .granted else {
                call.reject("Not ready","unavailable"); return
            }
            self.pending = call
            guard self.erase() else { self.reset("cleanup"); return }
            do {
                try self.activateRecordingSession()
                let url = self.sample
                // RECORDER_SETTINGS
                let mic = try AVAudioRecorder(url: url, settings: settings)
                self.recorder = mic
                guard mic.prepareToRecord(), mic.record(forDuration: 8) else { self.reset("record"); return }
                self.expire(10)
                self.pending = nil
                call.resolve()
            } catch { self.reset("record") }
        }
    }

    @objc func finish(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pending == nil, let mic = self.recorder, let engine = self.engine else {
                call.reject("Stopped","interrupted"); return
            }
            self.pending = call
            mic.stop()
            self.recorder = nil
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            guard engine.supportsOnDeviceRecognition, engine.isAvailable,
                  UIApplication.shared.applicationState == .active else { self.reset("unavailable"); return }
            self.generation += 1
            let id = self.generation
            self.expire(25)
            let request = SFSpeechURLRecognitionRequest(url: self.sample)
            request.requiresOnDeviceRecognition = true
            request.shouldReportPartialResults = false
            self.task = engine.recognitionTask(with: request) { result,error in
                DispatchQueue.main.async {
                    guard self.generation == id else { return }
                    if let result = result, result.isFinal {
                        self.reset("done", text: result.bestTranscription.formattedString)
                    } else if error != nil { self.reset("recognition") }
                }
            }
        }
    }

    @objc func discard(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["cleaned":self.reset("cancel")]) }
    }

    // ACTIVATE_SESSION
}
