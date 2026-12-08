import UIKit
import StoreKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = SampleController()
        self.window = window
        window.makeKeyAndVisible()
    }
}

@MainActor
final class SampleController: UIViewController {
    private let productID = "com.rfgforge.solapath.plus.monthly"
    private let logView = UITextView()
    private var product: Product?
    private var running = false
    // Synthetic token, not a SOLAPATH account identifier.
    private let accountToken = UUID()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let stack = UIStackView(arrangedSubviews: [
            button("1. Load product", action: #selector(loadProduct)),
            button("2. AppTransaction.shared", action: #selector(shared)),
            button("3. AppTransaction.refresh()", action: #selector(refresh)),
            button("4. Scene-specific checkout", action: #selector(checkout)),
            logView
        ])
        stack.axis = .vertical
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 16),
            stack.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -16),
            stack.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 16),
            stack.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -16)
        ])
        logView.isEditable = false
        logView.font = .monospacedSystemFont(ofSize: 13, weight: .regular)
        log("StoreKit reproduction only. No backend or premium access.")
    }

    private func button(_ title: String, action: Selector) -> UIButton {
        let button = UIButton(type: .system)
        button.setTitle(title, for: .normal)
        button.addTarget(self, action: action, for: .touchUpInside)
        return button
    }
    private func log(_ message: String) {
        logView.text += "\n\(message)"
        logView.scrollRangeToVisible(NSRange(location: max(0, logView.text.utf16.count - 1), length: 1))
    }
    private func run(_ label: String, _ work: @escaping @MainActor () async throws -> Void) {
        guard !running else { return }
        running = true
        log("Starting \(label)")
        Task { @MainActor in
            defer { running = false }
            do { try await work() }
            catch {
                let e = error as NSError
                log("\(label): \(e.domain):\(e.code)")
                if let sk = error as? StoreKitError, case .systemError(let cause) = sk {
                    let underlying = cause as NSError
                    log("Underlying: \(underlying.domain):\(underlying.code)")
                } else if let cause = e.userInfo[NSUnderlyingErrorKey] as? NSError {
                    log("Underlying: \(cause.domain):\(cause.code)")
                }
            }
        }
    }
    @objc private func loadProduct() {
        run("Product.products") {
            self.product = nil
            let products = try await Product.products(for: [self.productID])
            self.product = products.first
            self.log("Products returned: \(products.count)")
            guard let p = self.product else { return }
            self.log("Price: \(p.displayPrice)")
            if let s = p.subscription {
                self.log("Intro eligible: \(await s.isEligibleForIntroOffer)")
                if let offer = s.introductoryOffer {
                    self.log("Offer: \(offer.period.value) \(offer.period.unit), count \(offer.periodCount)")
                }
            }
        }
    }
    private func describe(_ result: VerificationResult<AppTransaction>) {
        switch result {
        case .verified(let app): log("Verified app transaction: \(app.environment), bundle matches: \(app.bundleID == Bundle.main.bundleIdentifier)")
        case .unverified: log("Unverified app transaction")
        }
    }
    @objc private func shared() {
        run("AppTransaction.shared") { self.describe(try await AppTransaction.shared) }
    }
    @objc private func refresh() {
        run("AppTransaction.refresh") { self.describe(try await AppTransaction.refresh()) }
    }
    @objc private func checkout() {
        #if DEBUG || STOREKIT_INTERNAL_TEST
        guard !running, let p = product else { log("Load a product first."); return }
        let alert = UIAlertController(title: "Sandbox test only",
            message: "Use only a development-signed sandbox or internal-only TestFlight build. Cancel if the Apple sheet does not identify Sandbox. Do not use a production installation.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        alert.addAction(UIAlertAction(title: "Open test checkout", style: .default) { [weak self] _ in
            guard let self else { return }
            self.run("Product.purchase(confirmIn:)") {
                guard let window = self.viewIfLoaded?.window, window.isKeyWindow,
                      let scene = window.windowScene, scene.activationState == .foregroundActive,
                      UIApplication.shared.applicationState == .active else {
                    self.log("No active checkout scene"); return
                }
                let result = try await p.purchase(confirmIn: scene, options: [.appAccountToken(self.accountToken)])
                switch result {
                case .userCancelled: self.log("StoreKit returned userCancelled")
                case .pending: self.log("StoreKit returned pending")
                case .success(let verified):
                    switch verified {
                    case .verified(let tx):
                        guard tx.environment == .sandbox, tx.productID == self.productID,
                              tx.appAccountToken == self.accountToken else {
                            self.log("Unexpected transaction context; not finished"); return
                        }
                        self.log("Verified sandbox transaction; intentionally not finished")
                    case .unverified: self.log("Unverified transaction; not finished")
                    }
                @unknown default: self.log("Unknown result")
                }
            }
        })
        present(alert, animated: true)
        #else
        log("Checkout disabled in ordinary Release builds.")
        #endif
    }
}
