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
    private var modelLocale: Locale?
    private var work: Task<Void, Never>?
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
        modelLocale = nil
        work?.cancel()
        work = nil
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
            guard self.pending == nil, self.recorder == nil else { call.reject("Busy","busy"); return }
            guard let lang = call.getString("locale"), ["en-US","es-US"].contains(lang) else {
                call.reject("Bad language","unsupported"); return
            }
            self.pending = call
            let id = self.generation
            self.work = Task { @MainActor in
                guard id == self.generation else { return }
                let locales = SpeechLocales.choices(lang, from: Array(SFSpeechRecognizer.supportedLocales()))
                for locale in locales {
                    if let candidate = SFSpeechRecognizer(locale: locale),
                       candidate.locale.languageCode == locale.languageCode,
                       candidate.supportsOnDeviceRecognition, candidate.isAvailable {
                        self.engine = candidate
                        self.permissions(call, id: id, locale: candidate.locale, mode: "local")
                        return
                    }
                }
                if #available(iOS 26.0, *), lang == "es-US" {
                    do {
                        let choice = try await SpanishModel.select(install: call.getBool("install") == true)
                        guard id == self.generation else { return }
                        if let choice = choice {
                            if choice.needsInstall {
                                self.pending = nil
                                call.resolve(["installRequired": true, "locale": SpeechLocales.tag(choice.locale)])
                                return
                            }
                            self.modelLocale = choice.locale
                            self.permissions(call, id: id, locale: choice.locale, mode: "model")
                            return
                        }
                    } catch {
                        if id == self.generation { self.reset("download") }
                        return
                    }
                }
                self.reset("unsupported")
            }
        }
    }

    private func permissions(_ call: CAPPluginCall, id: Int, locale: Locale, mode: String) {
            SFSpeechRecognizer.requestAuthorization { status in
                DispatchQueue.main.async {
                    guard id == self.generation else { return }
                    guard status == .authorized else { self.reset("speech"); return }
                    AVAudioSession.sharedInstance().requestRecordPermission { allowed in
                        DispatchQueue.main.async {
                            guard id == self.generation else { return }
                            guard allowed else { self.reset("microphone"); return }
                            self.pending = nil
                            call.resolve(["locale": SpeechLocales.tag(locale), "mode": mode])
                        }
                    }
                }
            }
    }

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard UIApplication.shared.applicationState == .active, self.recorder == nil,
                  self.pending == nil, (self.engine?.supportsOnDeviceRecognition == true || self.modelLocale != nil),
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
            guard self.pending == nil, let mic = self.recorder else {
                call.reject("Stopped","interrupted"); return
            }
            self.pending = call
            mic.stop()
            self.recorder = nil
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            guard UIApplication.shared.applicationState == .active else { self.reset("unavailable"); return }
            self.generation += 1
            let id = self.generation
            self.expire(25)
            if #available(iOS 26.0, *), let locale = self.modelLocale {
                self.work = Task { @MainActor in
                    do {
                        let text = try await SpanishModel.transcribe(self.sample, locale: locale)
                        guard self.generation == id else { return }
                        self.reset("done", text: text)
                    } catch {
                        if self.generation == id { self.reset("recognition") }
                    }
                }
                return
            }
            guard let engine = self.engine, engine.supportsOnDeviceRecognition, engine.isAvailable else {
                self.reset("unavailable"); return
            }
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
