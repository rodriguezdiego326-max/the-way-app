import Foundation
import Vision

// Process only the unauthenticated simulator screen. Keep pixels and OCR on the runner.
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = true
request.recognitionLanguages = ["en-US", "es-ES"]
let handler = VNImageRequestHandler(url: URL(fileURLWithPath: CommandLine.arguments[1]), options: [:])
try handler.perform([request])
let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
let screen = lines.joined(separator: " ").folding(options: [.caseInsensitive, .diacriticInsensitive],
                                               locale: Locale(identifier: "en_US"))
  .filter { $0.isLetter }
let english = CommandLine.arguments[2] == "en"
let expected = english ? ["sandbox", "stagingsignin", "testemail", "testpassword", "signinoniphone"]
                       : ["sandbox", "accesodeprueba", "correodeprueba", "contrasenadeprueba", "iniciarsesioneniphone"]
let missing = expected.filter { !screen.contains($0) }
guard missing.isEmpty, !screen.contains("membership"), !screen.contains("membresia") else {
    print("Unconfirmed sign-in labels: \(missing.joined(separator: ","))")
    exit(1)
}
print("Verified isolated sign-in screen: \(CommandLine.arguments[2])")
