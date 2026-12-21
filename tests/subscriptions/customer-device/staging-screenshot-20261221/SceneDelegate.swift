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

private struct Quote {
    let name: String
    let description: String
    let price: String
}

@MainActor
private struct MembershipScreenshotView: View {
    private static let bundle = "com.rfgforge.solapath.staging"
    private static let sku = "com.rfgforge.solapath.staging.family.monthly"
    @State private var quote: Quote?
    @State private var loading = true
    @State private var failure = false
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
                if let quote {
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
                        Label("Sandbox product loaded from Apple", systemImage: "checkmark.circle")
                            .font(.footnote)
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
                } else if loading {
                    ProgressView("Retrieving the Staging subscription…")
                } else if failure {
                    Text("The verified Sandbox product is unavailable. No price or offer can be displayed.")
                        .foregroundStyle(.secondary)
                    Button("Retry StoreKit lookup") { attempt += 1 }
                        .buttonStyle(.bordered)
                }
            }
            .padding(24)
            .frame(maxWidth: 600, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .background(Color(uiColor: .systemGroupedBackground))
        .task(id: attempt) { await loadQuote() }
    }

    private func loadQuote() async {
        quote = nil
        loading = true
        failure = false
        defer { loading = false }
        do {
            // No refresh, restore, entitlement lookup, purchase, or transaction finish.
            // No hardcoded price, fallback offer, account login or network client.
            guard Bundle.main.bundleIdentifier == Self.bundle,
                  Bundle.main.object(forInfoDictionaryKey: "SolapathScreenshotOnly") as? Bool == true,
                  case .verified(let app) = try await AppTransaction.shared,
                  app.bundleID == Self.bundle, app.environment == .sandbox else {
                failure = true
                return
            }
            let products = try await Product.products(for: [Self.sku])
            guard products.count == 1, let product = products.first,
                  product.id == Self.sku, product.type == .autoRenewable,
                  let subscription = product.subscription,
                  subscription.subscriptionPeriod.unit == .month,
                  subscription.subscriptionPeriod.value == 1,
                  subscription.introductoryOffer == nil,
                  !product.isFamilyShareable,
                  !product.displayName.isEmpty, !product.description.isEmpty,
                  !product.displayPrice.isEmpty, product.price > 0,
                  !Task.isCancelled else {
                failure = true
                return
            }
            quote = Quote(name: product.displayName, description: product.description,
                          price: product.displayPrice)
        } catch {
            failure = true
        }
    }
}
