import Speech
import AVFoundation

@available(iOS 26.0, *)
enum SpanishModel {
    enum Failure: Error { case unavailable }

    static func select(install: Bool) async throws -> (locale: Locale, needsInstall: Bool)? {
        guard SpeechTranscriber.isAvailable else { return nil }
        let installed = await SpeechTranscriber.installedLocales
        if let locale = SpeechLocales.choices("es-US", from: installed).first {
            return (locale, false)
        }
        let supported = await SpeechTranscriber.supportedLocales
        guard let locale = SpeechLocales.choices("es-US", from: supported).first else { return nil }
        guard install else { return (locale, true) }
        let module = SpeechTranscriber(locale: locale, preset: .transcription)
        try Task.checkCancellation()
        if let download = try await AssetInventory.assetInstallationRequest(supporting: [module]) {
            try await download.downloadAndInstall()
        }
        try Task.checkCancellation()
        guard let ready = SpeechLocales.choices("es-US", from: await SpeechTranscriber.installedLocales).first else {
            throw Failure.unavailable
        }
        return (ready, false)
    }

    static func transcribe(_ url: URL, locale: Locale) async throws -> String {
        guard locale.languageCode == "es" else { throw Failure.unavailable }
        let module = SpeechTranscriber(locale: locale, preset: .transcription)
        let analyzer = SpeechAnalyzer(modules: [module])
        let file = try AVAudioFile(forReading: url)
        try Task.checkCancellation()
        try await analyzer.start(inputAudioFile: file, finishAfterFile: true)
        var segments = [String]()
        for try await result in module.results {
            try Task.checkCancellation()
            if result.isFinal { segments.append(String(result.text.characters)) }
        }
        return segments.joined(separator: " ")
    }
}
