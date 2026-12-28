import UIKit
import SwiftUI
import StoreKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = UIHostingController(rootView: MembershipScreenshotView())
        self.window = window
        window.makeKeyAndVisible()
    }
}

private struct Quote: Sendable {
    let name: String
    let description: String
    let price: String
}

private enum CatalogResult: Sendable {
    case loading, available(Quote), wrongPackage, notReturned, unexpectedProduct, lookupFailed
}

private enum AppVerification: Sendable, Equatable {
    case checking, notChecked, verifiedSandbox, unavailable, unverified, wrongBundle, wrongEnvironment

    var permitsCatalogDisplay: Bool { self != .wrongBundle && self != .wrongEnvironment }

    var message: String {
        switch self {
        case .checking: return "Checking Sandbox app verification…"
        case .notChecked: return "Sandbox app verification was not run."
        case .verifiedSandbox: return "Sandbox app verified."
        case .unavailable: return "Sandbox app transaction unavailable."
        case .unverified: return "Sandbox app transaction could not be verified."
        case .wrongBundle: return "The verified app transaction belongs to a different app."
        case .wrongEnvironment: return "The verified app transaction is outside Sandbox."
        }
    }
}

@MainActor
private struct MembershipScreenshotView: View {
    private static let bundle = "com.rfgforge.solapath.staging"
    private static let sku = "com.rfgforge.solapath.staging.family.monthly"
    @State private var catalog: CatalogResult = .loading
    @State private var verification: AppVerification = .checking
    @State private var attempt = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                VStack(alignment: .leading, spacing: 5) {
                    Text("SOLAPATH").font(.headline).tracking(3)
                    Text("Membership").font(.largeTitle.bold())
                    Text("Staging • Screenshot qualification")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                Divider()
                switch catalog {
                case .available(let quote) where verification.permitsCatalogDisplay:
                    VStack(alignment: .leading, spacing: 15) {
                        Label("Family membership", systemImage: "person.2")
                            .font(.headline)
                        Text(quote.name).font(.title2.weight(.semibold))
                        Text(quote.description).font(.body)
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Text(quote.price).font(.largeTitle.bold())
                            Text("per month").font(.subheadline)
                        }
                        Text("Monthly auto-renewing subscription")
                            .font(.footnote)
                        Divider()
                        if verification == .verifiedSandbox {
                            Label("StoreKit product loaded; Sandbox app verified", systemImage: "checkmark.circle")
                                .font(.footnote)
                        } else {
                            Label("StoreKit catalog only — not qualified for review evidence", systemImage: "info.circle")
                                .font(.footnote)
                        }
                        Button(action: {}) {
                            Text("Purchases disabled").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(true)
                    }
                    .padding(22)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color(uiColor: .secondarySystemGroupedBackground),
                                in: RoundedRectangle(cornerRadius: 20))
                    Text("Read-only internal test. This screen does not check or activate a subscription. Apple Family Sharing is not enabled.")
                        .font(.footnote).foregroundStyle(.secondary)
                case .available:
                    Text("StoreKit returned the product, but the app transaction does not match this Sandbox test. Price hidden.")
                case .loading:
                    ProgressView("Retrieving the Staging subscription…")
                case .wrongPackage:
                    Text("This is not the expected Staging diagnostic package. No StoreKit checks were run.")
                case .notReturned:
                    Text("StoreKit returned no product for Staging Family Monthly.")
                case .unexpectedProduct:
                    Text("StoreKit returned product details that do not match the expected monthly plan.")
                case .lookupFailed:
                    Text("The StoreKit product request failed.")
                }
                Text(verification.message)
                    .font(.footnote).foregroundStyle(.secondary)
                switch catalog {
                case .available where verification == .verifiedSandbox, .loading, .wrongPackage:
                    EmptyView()
                default:
                    Button("Retry StoreKit lookup") { attempt += 1 }
                        .buttonStyle(.bordered)
                }
            }
            .padding(24)
            .frame(maxWidth: 600, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .background(Color(uiColor: .systemGroupedBackground))
        .task(id: attempt) { [attempt] in await loadQuote(for: attempt) }
    }

    private func loadQuote(for request: Int) async {
        guard !Task.isCancelled, attempt == request else { return }
        catalog = .loading
        verification = .checking
        guard Bundle.main.bundleIdentifier == Self.bundle,
              Bundle.main.object(forInfoDictionaryKey: "SolapathScreenshotOnly") as? Bool == true else {
            catalog = .wrongPackage
            verification = .notChecked
            return
        }

        // Catalog data is read-only. Publish it without waiting on the independent app check.
        async let appVerification = Self.readAppVerification()
        let result = await Self.readCatalog()
        guard !Task.isCancelled, attempt == request else { return }
        catalog = result

        let verified = await appVerification
        guard !Task.isCancelled, attempt == request else { return }
        verification = verified
    }

    private static func readAppVerification() async -> AppVerification {
        do {
            guard case .verified(let app) = try await AppTransaction.shared else { return .unverified }
            guard app.bundleID == Self.bundle else { return .wrongBundle }
            guard app.environment == .sandbox else { return .wrongEnvironment }
            return .verifiedSandbox
        } catch {
            return .unavailable
        }
    }

    private static func readCatalog() async -> CatalogResult {
        do {
            // No refresh, restore, entitlement lookup, purchase, or transaction finish.
            // No hardcoded price, fallback offer, account login or network client.
            let products = try await Product.products(for: [Self.sku])
            if products.isEmpty { return .notReturned }
            guard products.count == 1, let product = products.first,
                  product.id == Self.sku, product.type == .autoRenewable,
                  let subscription = product.subscription,
                  subscription.subscriptionPeriod.unit == .month,
                  subscription.subscriptionPeriod.value == 1,
                  subscription.introductoryOffer == nil,
                  !product.isFamilyShareable,
                  !product.displayName.isEmpty, !product.description.isEmpty,
                  !product.displayPrice.isEmpty, product.price > 0 else {
                return .unexpectedProduct
            }
            return .available(Quote(name: product.displayName, description: product.description,
                                    price: product.displayPrice))
        } catch {
            return .lookupFailed
        }
    }
}
