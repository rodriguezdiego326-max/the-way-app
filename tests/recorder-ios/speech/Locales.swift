import Foundation

enum SpeechLocales {
    static func tag(_ locale: Locale) -> String {
        locale.identifier.replacingOccurrences(of: "_", with: "-").split(separator: "@").first.map(String.init) ?? ""
    }

    static func choices(_ requested: String, from available: [Locale]) -> [Locale] {
        guard requested == "es-US" || requested == "en-US" else { return [] }
        let preferred = requested == "es-US" ? ["es-US", "es-MX", "es-ES", "es-419"] : ["en-US"]
        let candidates = available.filter {
            requested == "es-US" ? $0.languageCode == "es" : tag($0) == requested
        }
        return candidates.sorted { a, b in
            let x = preferred.firstIndex(of: tag(a)) ?? preferred.count
            let y = preferred.firstIndex(of: tag(b)) ?? preferred.count
            return x == y ? tag(a) < tag(b) : x < y
        }
    }
}
