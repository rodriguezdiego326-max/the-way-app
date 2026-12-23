import Foundation
import CryptoKit

// Native source candidate: no actual customer account, token, prompt,
// cloud model, network client, analytics, storage, or bridge registration.
public enum FixtureFailure: Error {
    case disabled, unavailable, localeUnsupported, sourceMismatch
    case consentRequired, ineligible, limitReached, replay, stale
    case busy, cancelled, modelRejected
}
public enum FixtureID: String, Sendable {
    case web = "WEB-2JN-1-5-6"
    case rv = "RV1909-2JN-1-5-6"
    var edition: String { self == .web ? "WEB" : "RV1909" }
    var locale: Locale { Locale(identifier: self == .web ? "en-US" : "es-US") }
    var book: String { self == .web ? "2 John" : "2 Juan" }
    var question: String {
        self == .web ? "Which theme connects verses 5 and 6: love expressed through obedience, or unrelated material?"
        : "¿Qué tema conecta los versículos 5 y 6: el amor expresado en la obediencia, o material que no guarda relación?"
    }
    var summary: String {
        self == .web ? "These verses connect loving one another with walking in God's commandments."
        : "Estos versículos relacionan el amor mutuo con andar según los mandamientos de Dios."
    }
}
public enum SyntheticAccount: String, Hashable, Sendable {
    case freeA, freeB, personalA, familyAdultA, familyAdultB, familyPending, familyMinor
    var limit: Int? {
        switch self {
        case .freeA, .freeB: return 5
        case .personalA, .familyAdultA, .familyAdultB: return 50
        case .familyPending, .familyMinor: return nil
        }
    }
}
public struct FixtureVerse: Codable, Equatable, Sendable {
    public let verse: Int
    public let text: String
}
public struct FixtureDisplay: Sendable {
    public let edition: String
    public let reference: String
    public let verses: [FixtureVerse]
    public let summary: String // fixed review copy, not generated
    public let reviewOnly = true
}
private struct FixtureManifest: Decodable {
    let commit: String
    let records: [Record]
    struct Record: Decodable {
        let edition: String
        let book: String
        let book_id: String
        let chapter: Int
        let verses: [FixtureVerse]
        let file: String
        let git_blob: String
        let sha256: String
        let source_path: String
    }
}
private struct Book: Decodable {
    let translation: String
    let book: String
    let chapters: [Chapter]
    struct Chapter: Decodable {
        let chapter: Int
        let verses: [FixtureVerse]
    }
}
enum Sources {
    static let manifestSHA = "3790c69755245c452b2e475090ad513acda51d591a0bd4afc2acd4dfa4791c05"
    static let commit = "c10c710cbc7488a610444903b41cb73df2e18a85"
    static func digest(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
    static func resource(_ name: String) throws -> Data {
        guard let url = Bundle.module.url(forResource: name, withExtension: "json"),
              url.isFileURL else { throw FixtureFailure.sourceMismatch }
        return try Data(contentsOf: url)
    }
    static func load(_ id: FixtureID) throws -> [FixtureVerse] {
        do {
            let bytes = try resource("fixture-manifest")
            guard digest(bytes) == manifestSHA else { throw FixtureFailure.sourceMismatch }
            let manifest = try JSONDecoder().decode(FixtureManifest.self, from: bytes)
            let matches = manifest.records.filter { $0.edition == id.edition }
            guard manifest.commit == commit, manifest.records.count == 2,
                  matches.count == 1, let lock = matches.first,
                  lock.book_id == "2JN", lock.book == id.book, lock.chapter == 1,
                  lock.file == id.edition + ".json",
                  lock.verses.map(\.verse) == [5, 6] else { throw FixtureFailure.sourceMismatch }
            let original = try resource(id.edition)
            guard digest(original) == lock.sha256 else { throw FixtureFailure.sourceMismatch }
            let book = try JSONDecoder().decode(Book.self, from: original)
            let chapters = book.chapters.filter { $0.chapter == 1 }
            guard book.translation == id.edition, book.book == id.book,
                  chapters.count == 1, let chapter = chapters.first else { throw FixtureFailure.sourceMismatch }
            let verses = chapter.verses.filter { $0.verse == 5 || $0.verse == 6 }
            guard verses.map(\.verse) == [5, 6], verses == lock.verses,
                  verses.allSatisfy({ !$0.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty })
            else { throw FixtureFailure.sourceMismatch }
            return verses
        } catch { throw FixtureFailure.sourceMismatch }
    }
}

// Synthetic, process-local only. Not production quota enforcement.
// Each unique request reserves one unit, including aborted/rejected work.
// No refunds/retries or persistent storage. A real deployment MUST replace
// this with a shared authenticated server-side atomic reservation protocol.
actor FixtureLedger {
    struct DayKey: Hashable {
        let account: SyntheticAccount
        let day: Int
    }
    enum Phase: Equatable { case reserved, spent, finished }
    struct Reservation {
        let account: SyntheticAccount
        let source: FixtureID
        let day: Int
        let consentGeneration: Int
        let expiry: Date
        var phase: Phase
    }
    private var counts: [DayKey: Int] = [:]
    private var reservations: [UUID: Reservation] = [:]
    private var consent: Set<SyntheticAccount> = []
    private var generation: [SyntheticAccount: Int] = [:]
    private var lastSeen: Date?
    private let maxReservations = 2_000

    func setConsent(_ account: SyntheticAccount, _ allowed: Bool) {
        generation[account, default: 0] += 1
        if allowed { consent.insert(account) } else { consent.remove(account) }
    }
    private func now() throws -> (Date, Int) {
        let time = Date()
        let seconds = time.timeIntervalSince1970
        guard seconds.isFinite, seconds >= 0, seconds < 4_102_444_800,
              lastSeen.map({ time >= $0 }) ?? true else { throw FixtureFailure.stale }
        lastSeen = time
        return (time, Int(floor(seconds / 86_400)))
    }
    func reserve(account: SyntheticAccount, source: FixtureID, request: UUID) throws {
        let (time, day) = try now()
        guard let cap = account.limit else { throw FixtureFailure.ineligible }
        guard consent.contains(account) else { throw FixtureFailure.consentRequired }
        guard reservations[request] == nil else { throw FixtureFailure.replay }
        // Bounded test memory; do not silently evict replay state.
        guard reservations.count < maxReservations else { throw FixtureFailure.disabled }
        let key = DayKey(account: account, day: day)
        guard counts[key, default: 0] < cap else { throw FixtureFailure.limitReached }
        counts[key, default: 0] += 1
        reservations[request] = Reservation(account: account, source: source, day: day,
            consentGeneration: generation[account, default: 0],
            expiry: time.addingTimeInterval(60), phase: .reserved)
    }
    private func validate(account: SyntheticAccount, source: FixtureID, request: UUID,
                          phase: Phase) throws -> Reservation {
        let (time, day) = try now()
        guard let r = reservations[request], r.account == account, r.source == source,
              r.phase == phase else { throw FixtureFailure.replay }
        guard r.day == day, time < r.expiry else { throw FixtureFailure.stale }
        guard consent.contains(account), generation[account, default: 0] == r.consentGeneration
        else { throw FixtureFailure.consentRequired }
        return r
    }
    func consume(account: SyntheticAccount, source: FixtureID, request: UUID) throws {
        var r = try validate(account: account, source: source, request: request, phase: .reserved)
        r.phase = .spent
        reservations[request] = r
    }
    func finish(account: SyntheticAccount, source: FixtureID, request: UUID) throws {
        var r = try validate(account: account, source: source, request: request, phase: .spent)
        r.phase = .finished
        reservations[request] = r
    }
}

#if os(iOS) && DEBUG && SOLAPATH_ISOLATED_ASK_FIXTURE && canImport(FoundationModels)
import FoundationModels

@available(iOS 26.0, *)
@Generable
private struct LocalSelection {
    @Guide(description: "Exactly the passage identifier provided in the fixture, no other passage.")
    var passageID: String
    @Guide(description: "Select LOVE_OBEDIENCE or UNRELATED. No verses, explanations, or quotations.")
    var themeKey: String
}
#endif

// Detached candidate only. This API is not registered with a web bridge.
// All builds have a disabled path unless a separately authorized isolated
// DEBUG fixture target explicitly enables the compilation condition.
@MainActor
public final class OnDeviceAskFixtureRunner {
    private let ledger = FixtureLedger()
    private var running = false

    public init() {}
    public func setSyntheticConsent(_ account: SyntheticAccount, allowed: Bool) async {
        await ledger.setConsent(account, allowed)
    }
    public func run(_ id: FixtureID, account: SyntheticAccount, request: UUID) async throws -> FixtureDisplay {
#if os(iOS) && DEBUG && SOLAPATH_ISOLATED_ASK_FIXTURE && canImport(FoundationModels)
        guard #available(iOS 26.0, *) else { throw FixtureFailure.unavailable }
        guard !running else { throw FixtureFailure.busy }
        running = true
        defer { running = false }
        let model = SystemLanguageModel.default
        guard case .available = model.availability else { throw FixtureFailure.unavailable }
        guard model.supportsLocale(id.locale) else { throw FixtureFailure.localeUnsupported }
        let verses = try Sources.load(id)
        guard !Task.isCancelled else { throw FixtureFailure.cancelled }
        try await ledger.reserve(account: account, source: id, request: request)
        try await ledger.consume(account: account, source: id, request: request)
        guard !Task.isCancelled else { throw FixtureFailure.cancelled }

        // Fixed public fixture text only; fresh session, no tools, no history.
        // This prompt cannot accept arbitrary input, user identifiers or tokens.
        let session = LanguageModelSession(model: model, tools: []) {
            "Classify the supplied fixture only. Set passageID to the supplied identifier. Choose themeKey LOVE_OBEDIENCE or UNRELATED. Never generate a Scripture quotation."
        }
        let prompt = [id.rawValue, id.question] + verses.map { "\($0.verse). \($0.text)" }
        let choice: LocalSelection
        do {
            choice = try await session.respond(to: prompt.joined(separator: "\n"), generating: LocalSelection.self).content
        } catch { throw FixtureFailure.modelRejected }
        guard !Task.isCancelled else { throw FixtureFailure.cancelled }
        guard choice.passageID == id.rawValue, choice.themeKey == "LOVE_OBEDIENCE"
        else { throw FixtureFailure.modelRejected }
        try await ledger.finish(account: account, source: id, request: request)
        // Display only source-pinned verses and fixed review text.
        return FixtureDisplay(edition: id.edition, reference: id.book + " 1:5–6",
                              verses: verses, summary: id.summary)
#else
        throw FixtureFailure.disabled
#endif
    }
}
