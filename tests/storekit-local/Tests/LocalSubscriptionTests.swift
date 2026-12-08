import XCTest
import StoreKit
import StoreKitTest

// Never uses Product.purchase, AppTransaction.refresh, a live Apple account,
// the SOLAPATH Capacitor bridge or any backend. Dedicated simulator host only.
@MainActor
final class LocalSubscriptionTests: XCTestCase {
    private let ids = [
        "com.rfgforge.solapath.plus.monthly",
        "com.rfgforge.solapath.plus.annual",
        "com.rfgforge.solapath.family.monthly",
        "com.rfgforge.solapath.family.annual"
    ]
    private func localSession() throws -> SKTestSession {
        guard Bundle.main.bundleIdentifier == "com.rfgforge.solapath.localstorekittest" else {
            throw NSError(domain: "LocalStoreKitHostRequired", code: 1)
        }
        _ = try XCTUnwrap(Bundle.main.url(forResource: "Local", withExtension: "storekit"))
        let session = try SKTestSession(configurationFileNamed: "Local")
        session.resetToDefaultState()
        session.disableDialogs = true
        session.clearTransactions()
        return session
    }
    func testLocalCatalogAndLifecycle() async throws {
        let session = try localSession()
        defer { session.clearTransactions(); session.resetToDefaultState() }
        let products = try await Product.products(for: ids)
        guard Set(products.map(\.id)) == Set(ids) else {
            XCTFail("Local StoreKit catalog incomplete; lifecycle test stopped before simulated purchase")
            return
        }
        for product in products {
            XCTAssertEqual(product.type, .autoRenewable)
            let subscription = try XCTUnwrap(product.subscription)
            XCTAssertEqual(subscription.subscriptionPeriod.unit, product.id.hasSuffix(".annual") ? .year : .month)
            XCTAssertEqual(subscription.subscriptionPeriod.value, 1)
            let offer = try XCTUnwrap(subscription.introductoryOffer)
            XCTAssertEqual(offer.paymentMode, .freeTrial)
            XCTAssertTrue((offer.period.unit == .week && offer.period.value == 1) || (offer.period.unit == .day && offer.period.value == 7))
        }
        for id in ids {
            session.clearTransactions()
            // This API creates local test transactions, not App Store purchases.
            try session.buyProduct(productIdentifier: id)
            let first = try XCTUnwrap(session.allTransactions().first(where: { $0.productIdentifier == id }))
            try session.forceRenewalOfSubscription(productIdentifier: id)
            XCTAssertGreaterThanOrEqual(session.allTransactions().filter { $0.productIdentifier == id }.count, 2)
            try session.disableAutoRenewForTransaction(identifier: first.identifier)
            try session.expireSubscription(productIdentifier: id)
            session.clearTransactions()
            try session.buyProduct(productIdentifier: id)
            let refundable = try XCTUnwrap(session.allTransactions().first(where: { $0.productIdentifier == id }))
            try session.refundTransaction(identifier: refundable.identifier)
        }
    }
}
