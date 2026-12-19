import Foundation
import Capacitor
import StoreKit
import UIKit

// Sandbox harness only. No production purchases or production entitlement delivery.
@objc(AppleSubscriptionsPlugin)
public class AppleSubscriptionsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppleSubscriptionsPlugin"
    public let jsName = "AppleSubscriptions"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "products", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkSandbox", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "customerFamilyStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "internalCheckoutStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "transactions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "manage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "customerFamilyRefund", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stagingRefund", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "productionCheckoutStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "productionPurchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "productionUnfinished", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "productionTransactions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "productionRestore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "productionFinish", returnType: CAPPluginReturnPromise)
    ]
    private let stagingFamilyProduct = "com.rfgforge.solapath.staging.family.monthly"
    private let stagingAccountToken = UUID(uuidString: "38bd8279-0a13-462b-9563-45d5c830ea5d")
    private var stagingFamilyCheckoutEnabled: Bool {
        Bundle.main.bundleIdentifier == "com.rfgforge.solapath.staging" &&
        (Bundle.main.object(forInfoDictionaryKey: "SolapathStagingFamilySandboxCheckout") as? Bool) == true
    }
    private var productIDs: Set<String> {
        if stagingFamilyCheckoutEnabled { return [stagingFamilyProduct] }
        return [
            "com.rfgforge.solapath.plus.monthly", "com.rfgforge.solapath.plus.annual",
            "com.rfgforge.solapath.family.monthly", "com.rfgforge.solapath.family.annual"
        ]
    }
    // Default OFF. Only the internal-only export workflow may enable this marker.
    private let internalCheckoutCompiled = false // INTERNAL_CHECKOUT_BUILD_MARKER
    private var internalCheckoutEnabled: Bool {
        internalCheckoutCompiled && Bundle.main.bundleIdentifier == "com.rfgforge.solapath" &&
        (Bundle.main.object(forInfoDictionaryKey: "SolapathInternalCheckoutDiagnostic") as? Bool) == true
    }
    // Only the isolated TestFlight Internal Only package enables this marker.
    // It authorizes a single test SKU, never an entitlement.
    private let customerFamilyCompiled = false // CUSTOMER_FAMILY_BUILD_MARKER
    private var customerFamilyEnabled: Bool {
        customerFamilyCompiled && !productionCheckoutCompiled && !internalCheckoutCompiled &&
        Bundle.main.bundleIdentifier == "com.rfgforge.solapath" &&
        (Bundle.main.object(forInfoDictionaryKey: "SolapathCustomerSandboxOnly") as? Bool) == true &&
        (Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String) == "362"
    }
    @objc func customerFamilyStatus(_ call: CAPPluginCall) {
        call.resolve(["enabled": customerFamilyEnabled])
    }
    private var internalAttemptInFlight = false
    @objc func internalCheckoutStatus(_ call: CAPPluginCall) {
        call.resolve(["enabled": internalCheckoutEnabled])
    }
    @MainActor private var productionRevision: UInt64 = 0
    private var updates: Task<Void, Never>?
    public override func load() {
        updates = Task { @MainActor [weak self] in
            for await _ in Transaction.updates {
                guard let self = self else { return }
                self.productionRevision &+= 1
                self.notifyListeners("transactionsChanged", data: [:])
            }
        }
    }
    deinit { updates?.cancel() }

    private func requireSandbox(onRefresh: (() -> Void)? = nil) async throws {
        guard #available(iOS 16.0, *) else { throw Failure("ios_16_required") }
        var result: VerificationResult<AppTransaction>
        var refreshed = false
        do {
            result = try await AppTransaction.shared
        } catch {
            guard let onRefresh = onRefresh else { throw error }
            onRefresh()
            result = try await AppTransaction.refresh()
            refreshed = true
        }
        if case .unverified = result, !refreshed, let onRefresh = onRefresh {
            onRefresh()
            result = try await AppTransaction.refresh()
        }
        // Never trust an unverified result or infer sandbox from a receipt filename.
        let expectedBundle = stagingFamilyCheckoutEnabled ? "com.rfgforge.solapath.staging" : "com.rfgforge.solapath"
        guard case .verified(let app) = result,
              app.environment == .sandbox,
              app.bundleID == expectedBundle else {
            throw Failure("sandbox_required")
        }
    }
    private struct Failure: LocalizedError {
        let message: String
        init(_ message: String) { self.message = message }
        var errorDescription: String? { message }
    }
    private func reject(_ call: CAPPluginCall, _ error: Error, stage: String) {
        // Bounded metadata only: do not expose descriptions, URLs, receipts or account data.
        var reason = "native"
        var underlying: Error?
        if #available(iOS 16.0, *), let storeError = error as? StoreKitError {
            switch storeError {
            case .unknown: reason = "unknown"
            case .userCancelled: reason = "cancelled"
            case .networkError(let cause): reason = "network"; underlying = cause
            case .systemError(let cause): reason = "system"; underlying = cause
            case .notAvailableInStorefront: reason = "storefront"
            case .notEntitled: reason = "not_entitled"
            default: reason = "other_storekit"
            }
        }
        func metadata(_ error: Error) -> String {
            let native = error as NSError
            let domain = native.domain.filter { "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._".contains($0) }
            return "\(domain.prefix(80)):\(native.code)"
        }
        let cause = underlying ?? ((error as NSError).userInfo[NSUnderlyingErrorKey] as? Error)
        let detail = cause.map { ":" + metadata($0) } ?? ""
        call.reject((error as? Failure)?.message ?? "apple_operation_failed",
                    "apple_\(stage)_\(reason):\(metadata(error))\(detail)")
    }
    @objc func checkSandbox(_ call: CAPPluginCall) {
        Task { @MainActor in
            var stage = "sandbox_check"
            do {
                try await requireSandbox(onRefresh: { stage = "sandbox_refresh" })
                call.resolve(["environment": "Sandbox"])
            } catch { reject(call, error, stage: stage) }
        }
    }
    // Serialize documented enum cases, not Swift's unstable descriptive text.
    private func periodUnit(_ unit: Product.SubscriptionPeriod.Unit) -> String {
        switch unit {
        case .day: return "day"
        case .week: return "week"
        case .month: return "month"
        case .year: return "year"
        @unknown default: return "unknown"
        }
    }
    // Membership renders the interval from the SKU. Validate StoreKit's
    // renewal period separately from any introductory offer at both reads.
    private func matchesMembership(_ product: Product, requestedID: String) -> Bool {
        guard product.id == requestedID, productIDs.contains(requestedID),
              product.type == .autoRenewable, let info = product.subscription else { return false }
        let period = info.subscriptionPeriod
        guard period.value == 1 else { return false }
        if stagingFamilyCheckoutEnabled {
            return requestedID == stagingFamilyProduct && period.unit == .month
        }
        guard info.subscriptionGroupID == "22633810" else { return false }
        if requestedID.hasSuffix(".monthly") { return period.unit == .month }
        return requestedID.hasSuffix(".annual") && period.unit == .year
    }
    @objc func products(_ call: CAPPluginCall) {
        Task { @MainActor in
            do {
                // Product metadata is not a purchase or proof of the transaction environment.
                let products = try await Product.products(for: productIDs)
                var rows: [[String: Any]] = []
                for product in products where product.type == .autoRenewable {
                    guard matchesMembership(product, requestedID: product.id),
                          let subscription = product.subscription else { continue }
                    let eligible = await subscription.isEligibleForIntroOffer
                    var row: [String: Any] = ["id": product.id, "name": product.displayName,
                        "price": product.displayPrice, "eligibleForIntro": eligible]
                    row["introOfferPresent"] = subscription.introductoryOffer != nil
                    row["introOfferIsFreeTrial"] = subscription.introductoryOffer?.paymentMode == .freeTrial
                    if let offer = subscription.introductoryOffer, offer.paymentMode == .freeTrial {
                        row["trialValue"] = offer.period.value
                        row["trialUnit"] = periodUnit(offer.period.unit)
                        row["trialPeriodCount"] = offer.periodCount
                    } else if let offer = subscription.introductoryOffer {
                        guard let mode = paidMode(offer) else { continue }
                        row["introMode"] = mode
                        row["introPrice"] = offer.displayPrice
                        row["introValue"] = offer.period.value
                        row["introUnit"] = periodUnit(offer.period.unit)
                        row["introPeriodCount"] = offer.periodCount
                    }
                    rows.append(row)
                }
                call.resolve(["products": rows])
            } catch { reject(call, error, stage: "plans_product_lookup") }
        }
    }
    @objc func purchase(_ call: CAPPluginCall) {
        guard let id = call.getString("productId"), productIDs.contains(id),
              let rawToken = call.getString("accountToken"), let token = UUID(uuidString: rawToken),
              let mode = call.getString("mode"), ["trial", "standard", "internal_diagnostic"].contains(mode) else {
            call.reject("invalid_purchase_request"); return
        }
        let stagingCheckout = stagingFamilyCheckoutEnabled
        let familyTest = call.getBool("customerFamilyTest") == true
        guard familyTest == customerFamilyCompiled,
              !familyTest || (customerFamilyEnabled && mode == "standard" &&
                  id == "com.rfgforge.solapath.family.monthly" && token == stagingAccountToken) else {
            call.reject("invalid_customer_family_test"); return
        }
        guard !stagingCheckout || (mode == "standard" && token == stagingAccountToken) else {
            call.reject("invalid_purchase_request"); return
        }
        Task { @MainActor in
            var stage = "purchase_sandbox_check"
            do {
                if mode == "internal_diagnostic" {
                    guard internalCheckoutEnabled, id == "com.rfgforge.solapath.plus.monthly", !internalAttemptInFlight else { throw Failure("internal_checkout_disabled") }
                    // Only exported with Apple TestFlight Internal Only distribution.
                    // This route tests Product.purchase without AppTransaction.refresh.
                } else if !stagingCheckout && !familyTest {
                    try await requireSandbox()
                }
                // The separate Staging and customer Family tests require internal-only exports.
                // StoreKit uses Sandbox for TestFlight. Verify its signed purchase below.
                stage = "purchase_product_lookup"
                guard let product = try await Product.products(for: [id]).first else { throw Failure("product_unavailable") }
                guard matchesMembership(product, requestedID: id), let subscription = product.subscription else { throw Failure("product_unavailable") }
                if mode == "trial" {
                    guard let offer = subscription.introductoryOffer, offer.paymentMode == .freeTrial, offer.periodCount == 1,
                          (offer.period.unit == .week && offer.period.value == 1) ||
                          (offer.period.unit == .day && offer.period.value == 7) else { throw Failure("trial_unavailable") }
                    let eligible = await subscription.isEligibleForIntroOffer
                    guard eligible else { throw Failure("trial_unavailable") }
                }
                // Standard test still uses StoreKit pricing/offer selection. Apple may apply an eligible offer.
                // A transaction is returned only after StoreKit verifies a Sandbox purchase for this token.
                stage = "purchase_checkout"
                let restrictConcurrentCheckout = stagingCheckout || familyTest || mode == "internal_diagnostic"
                if restrictConcurrentCheckout {
                    guard !internalAttemptInFlight else { throw Failure("internal_checkout_busy") }
                    internalAttemptInFlight = true
                }
                defer { if restrictConcurrentCheckout { internalAttemptInFlight = false } }
                let purchaseResult: Product.PurchaseResult
                if restrictConcurrentCheckout {
                    stage = "purchase_scene"
                    guard #available(iOS 17.0, *) else { throw Failure("scene_checkout_ios_17_required") }
                    guard let window = self.bridge?.viewController?.viewIfLoaded?.window,
                          window.isKeyWindow, !window.isHidden,
                          let scene = window.windowScene,
                          scene.activationState == .foregroundActive,
                          UIApplication.shared.applicationState == .active else {
                        throw Failure("purchase_scene_unavailable")
                    }
                    stage = "purchase_scene_checkout"
                    purchaseResult = try await product.purchase(confirmIn: scene, options: [.appAccountToken(token)])
                } else {
                    purchaseResult = try await product.purchase(options: [.appAccountToken(token)])
                }
                switch purchaseResult {
                case .success(let result):
                    stage = "purchase_verification"
                    guard case .verified(let transaction) = result else { throw Failure("unverified_transaction") }
                    guard #available(iOS 16.0, *), transaction.environment == .sandbox else { throw Failure("sandbox_required") }
                    guard transaction.appAccountToken == token, transaction.productID == id else { throw Failure("account_mismatch") }
                    if familyTest {
                        guard transaction.revocationDate == nil, !transaction.isUpgraded,
                              transaction.ownershipType == .purchased,
                              let expiry = transaction.expirationDate, expiry > Date() else {
                            throw Failure("inactive_family_transaction")
                        }
                    }
                    if stagingCheckout && transaction.revocationDate != nil {
                        call.resolve(["status": "restore_required"])
                        return
                    }
                    call.resolve(["status": "purchased", "transactionId": String(transaction.id), "signedTransaction": result.jwsRepresentation])
                    // Finish only after the server verifies this account and acknowledges the sample.
                case .userCancelled: call.resolve(["status": "cancelled"])
                case .pending: call.resolve(["status": "pending"])
                @unknown default: throw Failure("unknown_purchase_result")
                }
            } catch { reject(call, error, stage: stage) }
        }
    }
    private func transactionSamples(_ owner: UUID, refundOnly: Bool = false) async throws -> [String: Any] {
        guard #available(iOS 16.0, *) else { throw Failure("ios_16_required") }
        let stagingCheckout = stagingFamilyCheckoutEnabled
        var samples: [UInt64: (signedTransaction: String, purchaseDate: Date, productID: String)] = [:]
        for await result in Transaction.currentEntitlements {
            if case .verified(let tx) = result, productIDs.contains(tx.productID), tx.environment == .sandbox,
               tx.appAccountToken == owner, !stagingCheckout || tx.revocationDate == nil {
                samples[tx.id] = (result.jwsRepresentation, tx.purchaseDate, tx.productID)
            }
        }
        if !refundOnly {
            for await result in Transaction.unfinished {
                if case .verified(let tx) = result, productIDs.contains(tx.productID), tx.environment == .sandbox,
                   tx.appAccountToken == owner, !stagingCheckout || tx.revocationDate == nil {
                    samples[tx.id] = (result.jwsRepresentation, tx.purchaseDate, tx.productID)
                }
            }
        }
        if !stagingCheckout {
            let proofs: [[String: String]] = samples.map { pair in
                ["transactionId": String(pair.key), "productId": pair.value.productID,
                 "signedTransaction": pair.value.signedTransaction]
            }
            return ["proofs": proofs]
        }
        let transactions = samples.sorted { left, right in
            if left.value.purchaseDate == right.value.purchaseDate { return left.key > right.key }
            return left.value.purchaseDate > right.value.purchaseDate
        }.map { $0.value.signedTransaction }
        return ["transactions": transactions]
    }
    @objc func transactions(_ call: CAPPluginCall) {
        // The separately signed Staging client uses its pinned fixture.
        let owner = stagingFamilyCheckoutEnabled ? stagingAccountToken : call.getString("accountToken").flatMap { UUID(uuidString: $0) }
        guard let owner = owner else { call.reject("invalid_account"); return }
        let refundOnly = call.getBool("refundOnly") == true
        guard !refundOnly || (customerFamilyEnabled && owner == stagingAccountToken) else {
            call.reject("customer_refund_unavailable")
            return
        }
        Task {
            do { call.resolve(try await transactionSamples(owner, refundOnly: refundOnly)) }
            catch { reject(call, error, stage: "transactions") }
        }
    }
    @objc func restore(_ call: CAPPluginCall) {
        guard let rawToken = call.getString("accountToken"), let token = UUID(uuidString: rawToken),
              !stagingFamilyCheckoutEnabled || token == stagingAccountToken else { call.reject("invalid_restore_request"); return }
        Task { @MainActor in
            do {
                try await AppStore.sync() // Only from an explicit Restore button.
                call.resolve(try await transactionSamples(token))
            } catch { reject(call, error, stage: "restore") }
        }
    }
    @objc func finish(_ call: CAPPluginCall) {
        guard let rawID = call.getString("transactionId"), let id = UInt64(rawID) else { call.reject("invalid_transaction"); return }
        guard let rawToken = call.getString("accountToken"), let token = UUID(uuidString: rawToken),
              !stagingFamilyCheckoutEnabled || token == stagingAccountToken else { call.reject("invalid_transaction"); return }
        let product = stagingFamilyCheckoutEnabled ? stagingFamilyProduct : call.getString("productId")
        guard let product = product, productIDs.contains(product) else { call.reject("invalid_product"); return }
        Task {
            do {
                guard #available(iOS 16.0, *) else { throw Failure("ios_16_required") }
                for await result in Transaction.unfinished {
                    if case .verified(let tx) = result, tx.id == id, productIDs.contains(tx.productID), tx.environment == .sandbox,
                       tx.appAccountToken == token, tx.productID == product {
                        await tx.finish(); break
                    }
                }
                call.resolve()
            } catch { reject(call, error, stage: "finish") }
        }
    }
    @objc func manage(_ call: CAPPluginCall) {
        Task { @MainActor in
            do {
                try await requireSandbox()
                guard let scene = self.bridge?.viewController?.view.window?.windowScene else { throw Failure("scene_unavailable") }
                try await AppStore.showManageSubscriptions(in: scene)
                call.resolve()
            } catch { reject(call, error, stage: "manage") }
        }
    }


    // Only compiled into the marked customer Sandbox package. No purchase,
    // subscription management, entitlement mutation or production fallback.
    private var submittedFamilyRefund: UInt64?
    @objc func customerFamilyRefund(_ call: CAPPluginCall) {
        guard customerFamilyEnabled, !stagingFamilyCheckoutEnabled,
              let token = call.getString("accountToken").flatMap({ UUID(uuidString: $0) }),
              token == stagingAccountToken,
              let raw = call.getString("transactionId"), let expected = UInt64(raw),
              expected > 0, String(expected) == raw,
              let end = call.getString("expiresMs").flatMap({ Int64($0) }) else {
            call.reject("customer_refund_unavailable")
            return
        }
        Task { @MainActor in
            do {
                guard #available(iOS 16.0, *), !internalAttemptInFlight, submittedFamilyRefund != expected
                else { throw Failure("customer_refund_unavailable") }
                internalAttemptInFlight = true
                defer { internalAttemptInFlight = false }
                for await candidate in Transaction.currentEntitlements {
                    guard case .verified(let tx) = candidate, tx.id == expected,
                          tx.environment == .sandbox, tx.appAccountToken == token,
                          tx.productID == "com.rfgforge.solapath.family.monthly",
                          tx.productType == .autoRenewable, tx.ownershipType == .purchased,
                          tx.revocationDate == nil, !tx.isUpgraded, tx.purchaseDate <= Date(),
                          let expiry = tx.expirationDate, expiry.timeIntervalSinceNow > 60,
                          Int64((expiry.timeIntervalSince1970 * 1000).rounded()) == end
                    else { continue }
                    guard let window = self.bridge?.viewController?.viewIfLoaded?.window,
                          window.isKeyWindow, !window.isHidden, let scene = window.windowScene,
                          scene.activationState == .foregroundActive,
                          UIApplication.shared.applicationState == .active
                    else { throw Failure("refund_scene_unavailable") }
                    switch try await tx.beginRefundRequest(in: scene) {
                    case .success:
                        submittedFamilyRefund = expected
                        call.resolve(["status": "submitted"])
                    case .userCancelled: call.resolve(["status": "cancelled"])
                    @unknown default: throw Failure("customer_refund_unconfirmed")
                    }
                    return
                }
                throw Failure("no_active_family_purchase")
            } catch { reject(call, error, stage: "customer_refund") }
        }
    }

    @objc func stagingRefund(_ call: CAPPluginCall) {
        guard stagingFamilyCheckoutEnabled, let rawToken = call.getString("accountToken"),
              let token = UUID(uuidString: rawToken), token == stagingAccountToken else {
            call.reject("staging_refund_unavailable")
            return
        }
        Task { @MainActor in
            do {
                guard #available(iOS 16.0, *), !internalAttemptInFlight else { throw Failure("staging_refund_unavailable") }
                guard let window = self.bridge?.viewController?.viewIfLoaded?.window,
                      window.isKeyWindow, !window.isHidden, let scene = window.windowScene,
                      scene.activationState == .foregroundActive,
                      UIApplication.shared.applicationState == .active else { throw Failure("refund_scene_unavailable") }
                internalAttemptInFlight = true
                defer { internalAttemptInFlight = false }
                for await candidate in Transaction.currentEntitlements {
                    guard case .verified(let tx) = candidate, tx.environment == .sandbox,
                          tx.productID == stagingFamilyProduct, tx.appAccountToken == token,
                          tx.ownershipType == .purchased, tx.revocationDate == nil,
                          let expiry = tx.expirationDate, expiry > Date() else { continue }
                    switch try await tx.beginRefundRequest(in: scene) {
                    case .success: call.resolve(["status": "submitted"])
                    case .userCancelled: call.resolve(["status": "cancelled"])
                    @unknown default: throw Failure("staging_refund_unconfirmed")
                    }
                    return
                }
                throw Failure("no_active_staging_purchase")
            } catch { reject(call, error, stage: "staging_refund") }
        }
    }

    // Public billing remains OFF in this candidate. Do not enable until real
    // checkout, backend, App Review and all release gates pass. Independent
    // from the existing TestFlight-only diagnostic marker.
    private let productionCheckoutCompiled = false // PRODUCTION_CHECKOUT_BUILD_MARKER
    private var productionCheckoutEnabled: Bool {
        productionCheckoutCompiled && Bundle.main.bundleIdentifier == "com.rfgforge.solapath" &&
        (Bundle.main.object(forInfoDictionaryKey: "SolapathProductionCheckout") as? Bool) == true
    }
    private var productionAttemptInFlight = false

    @objc func productionCheckoutStatus(_ call: CAPPluginCall) {
        call.resolve(["enabled": productionCheckoutEnabled])
    }

    private func productionAppVerified() async throws {
        guard productionCheckoutEnabled, #available(iOS 16.0, *) else { throw Failure("production_checkout_disabled") }
        let result = try await AppTransaction.shared
        guard case .verified(let app) = result, app.environment == .production,
              app.bundleID == "com.rfgforge.solapath" else { throw Failure("production_environment_required") }
    }

    // Decode only the offer fields displayed in Membership. A missing or
    // stale quote must stop before StoreKit can present its sheet.
    private struct MembershipQuote: Decodable {
        let id: String
        let price: String
        let eligibleForIntro: Bool
        let introOfferPresent: Bool
        let introOfferIsFreeTrial: Bool
        let trialValue: Int?
        let trialUnit: String?
        let trialPeriodCount: Int?
        let introMode: String?
        let introPrice: String?
        let introValue: Int?
        let introUnit: String?
        let introPeriodCount: Int?
    }

    private func paidMode(_ offer: Product.SubscriptionOffer) -> String? {
        if offer.paymentMode == .payAsYouGo { return "payAsYouGo" }
        if offer.paymentMode == .payUpFront && offer.periodCount == 1 { return "payUpFront" }
        return nil
    }

    private func quoteMatches(_ encoded: String?, product: Product, eligible: Bool) -> Bool {
        guard let encoded, encoded.utf8.count <= 2048,
              let quote = try? JSONDecoder().decode(MembershipQuote.self, from: Data(encoded.utf8)),
              let info = product.subscription,
              quote.id == product.id, !quote.price.isEmpty, quote.price == product.displayPrice,
              quote.eligibleForIntro == eligible else { return false }
        let offer = info.introductoryOffer
        let free = offer?.paymentMode == .freeTrial
        guard quote.introOfferPresent == (offer != nil), quote.introOfferIsFreeTrial == free else { return false }
        if let offer, !free {
            guard let mode = paidMode(offer), !offer.displayPrice.isEmpty,
                  offer.period.value > 0, offer.periodCount > 0, periodUnit(offer.period.unit) != "unknown"
                  else { return false }
            return quote.trialUnit == nil && quote.trialValue == nil && quote.trialPeriodCount == nil
                && quote.introMode == mode && quote.introPrice == offer.displayPrice
                && quote.introValue == offer.period.value && quote.introUnit == periodUnit(offer.period.unit)
                && quote.introPeriodCount == offer.periodCount
        }
        guard quote.introMode == nil, quote.introPrice == nil, quote.introValue == nil,
              quote.introUnit == nil, quote.introPeriodCount == nil else { return false }
        if let offer, free {
            // The customer screen can describe one complete trial period.
            guard offer.periodCount == 1, offer.period.value > 0,
                  periodUnit(offer.period.unit) != "unknown" else { return false }
            return quote.trialUnit == periodUnit(offer.period.unit)
                && quote.trialValue == offer.period.value && quote.trialPeriodCount == offer.periodCount
        }
        return quote.trialValue == nil && quote.trialUnit == nil && quote.trialPeriodCount == nil
    }

    @objc func productionPurchase(_ call: CAPPluginCall) {
        guard let id = call.getString("productId"), productIDs.contains(id),
              let raw = call.getString("accountToken"), let token = UUID(uuidString: raw) else {
            call.reject("invalid_purchase_request"); return
        }
        Task { @MainActor in
            // Only a failure known to precede StoreKit handoff can retire
            // the unsent review. Any ambiguous completion still needs recovery.
            var beforeHandoff = false
            do {
                guard productionCheckoutEnabled, !productionAttemptInFlight else { throw Failure("production_checkout_disabled") }
                productionAttemptInFlight = true
                defer { productionAttemptInFlight = false }
                beforeHandoff = true
                let revision = productionRevision
                try await productionAppVerified()
                guard let product = try await Product.products(for: [id]).first,
                      matchesMembership(product, requestedID: id), let info = product.subscription else {
                    throw Failure("product_unavailable")
                }
                let eligible = await info.isEligibleForIntroOffer
                guard quoteMatches(call.getString("displayedQuote"), product: product, eligible: eligible) else {
                    call.resolve(["status": "quote_changed"])
                    return
                }
                // Recheck after the asynchronous product lookup. Only this
                // pre-sheet path may report that no purchase was attempted.
                let outstanding = try await productionSamples(token, unfinishedOnly: true)
                guard outstanding.isEmpty, revision == productionRevision else {
                    notifyListeners("transactionsChanged", data: [:])
                    call.resolve(["status": "interrupted"])
                    return
                }
                guard #available(iOS 17.0, *),
                      let window = bridge?.viewController?.viewIfLoaded?.window,
                      window.isKeyWindow, !window.isHidden,
                      let scene = window.windowScene, scene.activationState == .foregroundActive,
                      UIApplication.shared.applicationState == .active else { throw Failure("purchase_scene_unavailable") }
                beforeHandoff = false
                switch try await product.purchase(confirmIn: scene, options: [.appAccountToken(token)]) {
                case .success(let result):
                    guard case .verified(let tx) = result, tx.environment == .production,
                          tx.appAccountToken == token, tx.productID == id else { throw Failure("account_or_environment_mismatch") }
                    call.resolve(["status": "purchased", "transactionId": String(tx.id), "signedTransaction": result.jwsRepresentation])
                    // The client must obtain durable acknowledgement of this exact
                    // transaction and recheck session ownership before finishing.
                case .userCancelled: call.resolve(["status": "cancelled"])
                case .pending: call.resolve(["status": "pending"])
                @unknown default: throw Failure("unknown_purchase_result")
                }
            } catch {
                if beforeHandoff {
                    call.resolve(["status": "checkout_not_started"])
                } else {
                    reject(call, error, stage: "production_purchase")
                }
            }
        }
    }

    private func productionSamples(_ token: UUID, unfinishedOnly: Bool = false) async throws -> [[String: String]] {
        try await productionAppVerified()
        guard #available(iOS 16.0, *) else { throw Failure("ios_16_required") }
        // Keep both sources intact. The client checks for conflicting
        // signatures before sending or finishing any copy of a transaction.
        var rows: [[String: String]] = []
        if !unfinishedOnly {
            for await result in Transaction.currentEntitlements {
                if case .verified(let tx) = result, tx.environment == .production, tx.appAccountToken == token, productIDs.contains(tx.productID) {
                    rows.append(["transactionId": String(tx.id), "signedTransaction": result.jwsRepresentation])
                }
            }
        }
        for await result in Transaction.unfinished {
            if case .verified(let tx) = result, tx.environment == .production, tx.appAccountToken == token, productIDs.contains(tx.productID) {
                rows.append(["transactionId": String(tx.id), "signedTransaction": result.jwsRepresentation])
            }
        }
        return rows
    }

    // Passive recovery never requests a sync or scans paid history.
    @objc func productionUnfinished(_ call: CAPPluginCall) {
        guard let raw = call.getString("accountToken"), let token = UUID(uuidString: raw) else { call.reject("invalid_account"); return }
        Task { @MainActor in
            do { call.resolve(["transactions": try await productionSamples(token, unfinishedOnly: true)]) }
            catch { reject(call, error, stage: "production_unfinished") }
        }
    }

    @objc func productionTransactions(_ call: CAPPluginCall) {
        guard let raw = call.getString("accountToken"), let token = UUID(uuidString: raw) else { call.reject("invalid_account"); return }
        Task { @MainActor in
            do { call.resolve(["transactions": try await productionSamples(token)]) }
            catch { reject(call, error, stage: "production_transactions") }
        }
    }

    @objc func productionRestore(_ call: CAPPluginCall) {
        guard let raw = call.getString("accountToken"), let token = UUID(uuidString: raw) else { call.reject("invalid_account"); return }
        Task { @MainActor in
            do {
                try await productionAppVerified()
                try await AppStore.sync() // Explicit Restore action only.
                call.resolve(["transactions": try await productionSamples(token)])
            } catch { reject(call, error, stage: "production_restore") }
        }
    }

    @objc func productionFinish(_ call: CAPPluginCall) {
        guard let raw = call.getString("accountToken"), let token = UUID(uuidString: raw),
              let rawID = call.getString("transactionId"), let id = UInt64(rawID) else { call.reject("invalid_transaction"); return }
        Task { @MainActor in
            do {
                try await productionAppVerified()
                guard #available(iOS 16.0, *) else { throw Failure("ios_16_required") }
                for await result in Transaction.unfinished {
                    if case .verified(let tx) = result, tx.id == id, tx.environment == .production,
                       tx.appAccountToken == token, productIDs.contains(tx.productID) {
                        await tx.finish()
                        call.resolve(["status": "finished", "transactionId": String(tx.id)])
                        return
                    }
                }
                // A current entitlement can already be finished. Do not let
                // a missing queue entry suppress a future unfinished update.
                call.resolve(["status": "not_pending", "transactionId": String(id)])
            } catch { reject(call, error, stage: "production_finish") }
        }
    }
}
