import Foundation
@main struct Checks {
    static func main() {
        let pool = ["en_US","es_ES","es_MX","es_US","fr_FR","es_AR"].map { Locale(identifier: $0) }
        func options(_ language: String, _ locales: [Locale]) -> [String] {
            SpeechLocales.choices(language, from: locales).map { SpeechLocales.tag($0) }
        }
        precondition(options("es-US",pool) == ["es-US","es-MX","es-ES","es-AR"])
        precondition(options("es-US",Array(pool.prefix(3))) == ["es-MX","es-ES"])
        precondition(options("es-US",Array(pool.prefix(2))) == ["es-ES"])
        precondition(options("es-US",[pool[0]]).isEmpty)
        precondition(options("en-US",pool) == ["en-US"])
        precondition(options("fr-FR",pool).isEmpty)
        print("SIX_LOCALE_CASES_PASSED")
    }
}
