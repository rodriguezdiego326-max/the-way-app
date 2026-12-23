// Prepared XCTest cases for a future eligible local Mac/Xcode, not executed.
// No model invocation, signing, network, or device action in these tests.
import XCTest
import Foundation
@testable import OnDeviceAskFixture

final class FixtureTests: XCTestCase {
    func testPinnedEnglishAndSpanish() throws {
        let en = try Sources.load(.web)
        let es = try Sources.load(.rv)
        XCTAssertEqual(en.map(\.verse), [5, 6])
        XCTAssertEqual(es.map(\.verse), [5, 6])
        XCTAssertTrue(en[0].text.hasSuffix("love one another."))
        XCTAssertTrue(es[0].text.hasSuffix("nos amemos unos á otros."))
        XCTAssertNotEqual(en[0].text, es[0].text)
    }

    private func fill(_ ledger: FixtureLedger, _ account: SyntheticAccount, _ count: Int) async throws {
        await ledger.setConsent(account, true)
        for _ in 0..<count {
            let request = UUID()
            try await ledger.reserve(account: account, source: .web, request: request)
            try await ledger.consume(account: account, source: .web, request: request)
            try await ledger.finish(account: account, source: .web, request: request)
        }
    }

    func testFreeAndPaidCapsNoEditionReset() async throws {
        let ledger = FixtureLedger()
        let tiers: [(SyntheticAccount, Int)] = [(.freeA, 5), (.personalA, 50), (.familyAdultA, 50)]
        for (account, cap) in tiers {
            try await fill(ledger, account, cap)
            do {
                try await ledger.reserve(account: account, source: .rv, request: UUID())
                XCTFail("Exceeded the account cap")
            } catch FixtureFailure.limitReached {} catch { XCTFail("Unexpected error category") }
        }
        try await fill(ledger, .familyAdultB, 1)
    }

    func testCrossFixtureAndReplay() async throws {
        let ledger = FixtureLedger()
        await ledger.setConsent(.freeA, true)
        let request = UUID()
        try await ledger.reserve(account: .freeA, source: .web, request: request)
        do {
            try await ledger.consume(account: .freeA, source: .rv, request: request)
            XCTFail("Cross fixture")
        } catch FixtureFailure.replay {} catch { XCTFail("Unexpected error category") }
        try await ledger.consume(account: .freeA, source: .web, request: request)
        do {
            try await ledger.consume(account: .freeA, source: .web, request: request)
            XCTFail("Replay")
        } catch FixtureFailure.replay {} catch { XCTFail("Unexpected error category") }
    }

    func testRevocationInvalidatesReservation() async throws {
        let ledger = FixtureLedger()
        await ledger.setConsent(.freeA, true)
        let request = UUID()
        try await ledger.reserve(account: .freeA, source: .web, request: request)
        try await ledger.consume(account: .freeA, source: .web, request: request)
        await ledger.setConsent(.freeA, false)
        await ledger.setConsent(.freeA, true)
        do {
            try await ledger.finish(account: .freeA, source: .web, request: request)
            XCTFail("Revived consent")
        } catch FixtureFailure.consentRequired {} catch { XCTFail("Unexpected error category") }
    }

#if !SOLAPATH_ISOLATED_ASK_FIXTURE
    @MainActor
    func testDefaultRunnerDisabled() async {
        let runner = OnDeviceAskFixtureRunner()
        do {
            _ = try await runner.run(.web, account: .freeA, request: UUID())
            XCTFail("Default build must refuse before admission/invocation")
        } catch FixtureFailure.disabled {} catch { XCTFail("Unexpected error category") }
    }
#endif
}
