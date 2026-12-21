import Foundation
import Capacitor
import StoreKit
import UIKit
import Security
import CoreFoundation

// Isolated source; copied into the Swift package only by the dedicated installer.
// No old purchase plugin or normal customer entitlement is registered in this build.
@objc(SandboxFamilyQualificationPlugin)
public final class SandboxFamilyQualificationPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SandboxFamilyQualificationPlugin"
    public let jsName = "SandboxFamilyQualification"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signOut", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "quote", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "invite", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "accept", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "revoke", returnType: CAPPluginReturnPromise)
    ]
    private static let compiled = false // QUALIFICATION_COMPILE_MARKER
    private static let bundle = "com.rfgforge.solapath.staging"
    private static let product = "com.rfgforge.solapath.staging.family.monthly"
    private static let origin = "https://axlfbhiedcrefyffmfvs.supabase.co"
    private static let route = "/functions/v1/sandbox-family-device-qualification"
    private enum Closed: Error { case unavailable }
    private struct Config {
        let run: UUID; let owner: UUID; let adult: UUID; let key: String
        let build: String; let expires: Date
    }
    private struct Login {
        let account: UUID; let token: String; let session: UUID; let expiry: Date
    }
    @MainActor private var login: Login?
    @MainActor private var busy = false
    // No automatic StoreKit operations, listeners, sign-in or refresh at startup.
    private static func date(_ value: Any?) -> Date? {
        guard let s = value as? String, s.count <= 48 else { return nil }
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return fractional.date(from: s) ?? ISO8601DateFormatter().date(from: s)
    }
    private static func boolean(_ value: Any?) -> Bool? {
        guard let n = value as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID() else { return nil }
        return n.boolValue
    }
    private static func uuid(_ value: Any?) -> UUID? {
        guard let s = value as? String, s == s.lowercased(), let u = UUID(uuidString: s),
              u.uuidString.lowercased() == s else { return nil }
        return u
    }
    private static func id(_ raw: Any?) -> String? {
        guard let s = raw as? String, s.range(of: "^[0-9]{1,20}$", options: .regularExpression) != nil,
              let n = UInt64(s), String(n) == s else { return nil }
        return s
    }
    private static func config() throws -> Config {
        guard compiled, Bundle.main.bundleIdentifier == bundle,
              let v = Bundle.main.object(forInfoDictionaryKey: "SolapathSandboxFamilyQualification") as? [String: Any],
              Set(v.keys) == ["runId","ownerId","adultId","build","expiresAt","publicKey"],
              let run = uuid(v["runId"]), let owner = uuid(v["ownerId"]), let adult = uuid(v["adultId"]), owner != adult,
              let build = v["build"] as? String, let n = Int(build), n > 365, String(n) == build,
              Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String == build,
              let expires = date(v["expiresAt"]), expires > Date(), expires.timeIntervalSinceNow <= 86400,
              let key = v["publicKey"] as? String,
              key.range(of: "^sb_publishable_[A-Za-z0-9_-]{12,300}$", options: .regularExpression) != nil else { throw Closed.unavailable }
        return Config(run:run,owner:owner,adult:adult,key:key,build:build,expires:expires)
    }
    @MainActor private func current(_ c: Config, owner: Bool = false) throws -> Login {
        guard let s = login, s.expiry > Date(), c.expires > Date(),
              s.account == c.owner || (!owner && s.account == c.adult) else { throw Closed.unavailable }
        return s
    }
    @MainActor private func same(_ c: Config, _ s: Login) throws {
        let live = try current(c)
        guard live.session == s.session, live.account == s.account, live.token == s.token else { throw Closed.unavailable }
    }
    private final class DenyRedirect: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                        completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
    }
    // All native app networking is restricted to three fixed Staging endpoints.
    private static func request(_ c: Config, _ path: String, _ body: [String: Any], token: String? = nil) async throws -> [String: Any] {
        let loginPath = "/auth/v1/token?grant_type=password"
        let logoutPath = "/auth/v1/logout?scope=local"
        guard c.expires > Date(), [route,loginPath,logoutPath].contains(path),
              (path == loginPath) == (token == nil), let url = URL(string: origin + path) else { throw Closed.unavailable }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)
        req.httpMethod = "POST"; req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(c.key, forHTTPHeaderField: "apikey")
        if let token = token { req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let policy = URLSessionConfiguration.ephemeral
        policy.httpShouldSetCookies = false; policy.httpCookieStorage = nil
        policy.urlCache = nil; policy.urlCredentialStorage = nil
        policy.timeoutIntervalForRequest = 12; policy.timeoutIntervalForResource = 15
        let transport = URLSession(configuration: policy, delegate: DenyRedirect(), delegateQueue: nil)
        defer { transport.invalidateAndCancel() }
        let (stream, response) = try await transport.bytes(for: req)
        guard let http = response as? HTTPURLResponse, http.url == url, (200..<300).contains(http.statusCode),
              http.expectedContentLength <= 65536 else { throw Closed.unavailable }
        var data = Data()
        for try await byte in stream {
            guard data.count < 65536 else { throw Closed.unavailable }
            data.append(byte)
        }
        if path == logoutPath && data.isEmpty { return [:] }
        guard let result = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw Closed.unavailable }
        return result
    }
    // Local JWT parsing is only an early identity/expiry fence. The Edge endpoint
    // independently uses Auth getUser and checks the exact bound auth.sessions row.
    private static func accountLogin(_ response: [String: Any], _ expected: UUID) throws -> Login {
        guard let token = response["access_token"] as? String, token.count <= 8192,
              token.range(of: "^[A-Za-z0-9_-]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+$", options: .regularExpression) != nil,
              let user = response["user"] as? [String: Any], uuid(user["id"]) == expected else { throw Closed.unavailable }
        var part = String(token.split(separator: ".")[1]).replacingOccurrences(of:"-",with:"+").replacingOccurrences(of:"_",with:"/")
        part += String(repeating:"=", count:(4-part.count%4)%4)
        guard let bytes = Data(base64Encoded:part), let claims = try JSONSerialization.jsonObject(with:bytes) as? [String:Any],
              claims["iss"] as? String == origin + "/auth/v1", uuid(claims["sub"]) == expected,
              claims["role"] as? String == "authenticated", let session = uuid(claims["session_id"]),
              let exp = claims["exp"] as? NSNumber, CFGetTypeID(exp) != CFBooleanGetTypeID(),
              exp.doubleValue.isFinite, exp.doubleValue.rounded() == exp.doubleValue,
              exp.doubleValue > Date().timeIntervalSince1970 else { throw Closed.unavailable }
        return Login(account:expected, token:token, session:session, expiry:Date(timeIntervalSince1970:exp.doubleValue))
    }
    @MainActor private func presenter() throws -> UIViewController {
        guard let vc = bridge?.viewController, let window = vc.viewIfLoaded?.window,
              window.isKeyWindow, !window.isHidden, window.windowScene?.activationState == .foregroundActive,
              UIApplication.shared.applicationState == .active, vc.presentedViewController == nil else { throw Closed.unavailable }
        return vc
    }
    @MainActor private func askPassword(_ role: String) async throws -> String {
        let vc = try presenter()
        return try await withCheckedThrowingContinuation { cont in
            let a = UIAlertController(title:"SOLAPATH Staging",message:"Enter the temporary \(role) test password. Do not use your Apple password.",preferredStyle:.alert)
            a.addTextField { $0.isSecureTextEntry = true; $0.autocorrectionType = .no; $0.textContentType = .password }
            a.addAction(UIAlertAction(title:"Cancel",style:.cancel){ _ in cont.resume(throwing:Closed.unavailable) })
            a.addAction(UIAlertAction(title:"Sign in",style:.default){ _ in
                guard let field = a.textFields?.first, let password = field.text, !password.isEmpty, password.utf8.count <= 256 else { cont.resume(throwing:Closed.unavailable); return }
                field.text = nil; cont.resume(returning:password)
            })
            vc.present(a,animated:true)
        }
    }
    @MainActor private func confirm(_ message: String, title: String) async throws {
        let vc = try presenter()
        try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void,Error>) in
            let a = UIAlertController(title:title,message:message,preferredStyle:.alert)
            a.addAction(UIAlertAction(title:"Cancel",style:.cancel){ _ in cont.resume(throwing:Closed.unavailable) })
            a.addAction(UIAlertAction(title:"Continue",style:.default){ _ in cont.resume() })
            vc.present(a,animated:true)
        }
    }
    @MainActor private func operation(_ call: CAPPluginCall, _ work: @escaping @MainActor (Config) async throws -> [String:Any]) {
        Task { @MainActor in
            guard !busy else { call.reject("qualification_busy"); return }
            busy = true; defer { busy = false }
            do { call.resolve(try await work(Self.config())) }
            catch { call.reject("sandbox_qualification_unavailable") } // no raw Apple, Auth or JWS details
        }
    }
    @objc public func signIn(_ call: CAPPluginCall) {
        operation(call) { c in
            guard self.login == nil, let role = call.getString("role"), ["owner","adult"].contains(role) else { throw Closed.unavailable }
            let expected = role == "owner" ? c.owner : c.adult
            let password = try await self.askPassword(role)
            let email = "sandbox-family-\(c.run.uuidString.lowercased())-\(role)@example.invalid"
            let response = try await Self.request(c,"/auth/v1/token?grant_type=password",["email":email,"password":password])
            self.login = try Self.accountLogin(response,expected)
            return ["role":role,"signedIn":true] // credentials and tokens never cross the bridge
        }
    }
    @objc public func signOut(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard !busy else { call.reject("qualification_busy"); return }
            busy = true; defer { busy = false }
            let prior = login; login = nil // local removal even if expired/offline
            guard let prior = prior else { call.resolve(["signedIn":false,"serverConfirmed":true]); return }
            do {
                _ = try await Self.request(Self.config(),"/auth/v1/logout?scope=local",[:],token:prior.token)
                call.resolve(["signedIn":false,"serverConfirmed":true])
            } catch { call.resolve(["signedIn":false,"serverConfirmed":false]) }
        }
    }
    private struct Diagnostic {
        let summary: [String:Any]; let checkoutEnabled: Bool; let checkoutDeadline: Date?
        let scopeDeadline: Date
    }
    // Strict response cross-check against signed binding, authenticated actor and transaction.
    private static func diagnostic(_ v: [String:Any], _ c: Config, _ s: Login, _ action: String, _ transaction: String?) throws -> Diagnostic {
        let keys: Set<String> = ["status","environment","bundleId","productId","grantsAccess","sandboxPlan","sandboxFeatureTier","testSeat","checkoutEnabled","checkoutAuthorized","expiresAt","evaluatedAt","transactionId","runId","accountId","scopeExpiresAt","checkoutClosesAt"]
        let statuses: [String:Set<String>] = ["status":["available"],"begin_checkout":["checkout_leased"],"claim":["recorded","already_recorded"],"invite":["invited"],"accept":["accepted"],"revoke":["revoked"]]
        guard Set(v.keys) == keys, let state = v["status"] as? String, statuses[action]?.contains(state) == true,
              v["environment"] as? String == "Sandbox", v["bundleId"] as? String == bundle, v["productId"] as? String == product,
              boolean(v["grantsAccess"]) == false, uuid(v["runId"]) == c.run, uuid(v["accountId"]) == s.account,
              let plan = v["sandboxPlan"] as? String, ["free","family"].contains(plan),
              let tier = v["sandboxFeatureTier"] as? String, ["free","family","personal_plus"].contains(tier),
              (plan == "family") == (tier == "family"),
              let seat = v["testSeat"] as? String, ["none","pending","accepted","inactive","revoked"].contains(seat),
              tier != "personal_plus" || seat == "accepted",
              let enabled = boolean(v["checkoutEnabled"]), let authorized = boolean(v["checkoutAuthorized"]),
              authorized == (action == "begin_checkout"), !(authorized && enabled),
              !enabled || (plan == "free" && tier == "free" && seat == "none"),
              let evaluated = date(v["evaluatedAt"]), abs(evaluated.timeIntervalSinceNow) <= 60,
              let scope = date(v["scopeExpiresAt"]), scope > Date(), scope <= c.expires, scope.timeIntervalSince(evaluated) <= 7200,
              (action == "claim" ? (transaction != nil && id(v["transactionId"]) == transaction) : v["transactionId"] is NSNull)
              else { throw Closed.unavailable }
        if tier == "free" { guard v["expiresAt"] is NSNull else { throw Closed.unavailable } }
        else { guard let expiry = date(v["expiresAt"]), expiry > evaluated, expiry <= scope else { throw Closed.unavailable } }
        let close = date(v["checkoutClosesAt"])
        if enabled || authorized {
            guard s.account == c.owner, let close = close, close > Date(), close <= scope, close.timeIntervalSince(evaluated) <= 600 else { throw Closed.unavailable }
        } else { guard v["checkoutClosesAt"] is NSNull else { throw Closed.unavailable } }
        return Diagnostic(summary:["status":state,"sandboxPlan":plan,"sandboxFeatureTier":tier,"testSeat":seat,"checkoutEnabled":enabled,"grantsAccess":false],
                          checkoutEnabled:enabled,checkoutDeadline:close,scopeDeadline:scope)
    }
    @MainActor private func send(_ c: Config, _ s: Login, _ action: String, proof: (String,String)? = nil) async throws -> Diagnostic {
        try same(c,s)
        var body: [String:Any] = ["action":action]
        if let proof = proof { body["signedTransaction"] = proof.1 }
        let result = try await Self.request(c,Self.route,body,token:s.token)
        try same(c,s)
        return try Self.diagnostic(result,c,s,action,proof?.0)
    }
    @objc public func status(_ call: CAPPluginCall) {
        operation(call) { c in
            let s = try self.current(c)
            return try await self.send(c,s,"status").summary
        }
    }
    private static func sandbox() async throws {
        guard #available(iOS 17.0, *) else { throw Closed.unavailable }
        guard case .verified(let app) = try await AppTransaction.shared, app.environment == .sandbox,
              app.bundleID == bundle else { throw Closed.unavailable }
    }
    private static func standardProduct() async throws -> Product {
        let products = try await Product.products(for:[product])
        guard products.count == 1, let item = products.first, item.id == product, item.type == .autoRenewable,
              let period = item.subscription?.subscriptionPeriod, period.unit == .month, period.value == 1,
              item.subscription?.introductoryOffer == nil,
              !item.displayPrice.isEmpty, item.displayPrice.count <= 80 else { throw Closed.unavailable }
        return item
    }
    private static func attemptKey(_ c: Config) -> [String:Any] {
        [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"solapath.staging.sandbox.family.qualification",
         kSecAttrAccount as String:c.run.uuidString.lowercased(),kSecUseDataProtectionKeychain as String:true]
    }
    private static func neverAttempted(_ c: Config) -> Bool {
        SecItemCopyMatching(attemptKey(c) as CFDictionary,nil) == errSecItemNotFound
    }
    private static func markAttempt(_ c: Config) throws {
        var q = attemptKey(c)
        q[kSecValueData as String] = Data([1])
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        guard SecItemAdd(q as CFDictionary,nil) == errSecSuccess else { throw Closed.unavailable }
    }
    @objc public func quote(_ call: CAPPluginCall) {
        operation(call) { c in
            let s = try self.current(c,owner:true)
            guard Self.neverAttempted(c), try await self.send(c,s,"status").checkoutEnabled else { throw Closed.unavailable }
            try await Self.sandbox()
            let item = try await Self.standardProduct()
            try self.same(c,s)
            return ["productId":Self.product,"environment":"Sandbox","displayPrice":item.displayPrice,"introOffer":false]
        }
    }
    @available(iOS 17.0, *)
    private static func record(_ result: VerificationResult<Transaction>, _ s: Login) throws -> (Transaction,String,String) {
        guard case .verified(let tx) = result, tx.environment == .sandbox, tx.productID == product,
              tx.appAccountToken == s.account, tx.productType == .autoRenewable, tx.ownershipType == .purchased,
              tx.expirationDate != nil else { throw Closed.unavailable }
        let jws = result.jwsRepresentation
        guard jws.utf8.count <= 65536, jws.range(of:"^[A-Za-z0-9_-]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+$",options:.regularExpression) != nil else { throw Closed.unavailable }
        return (tx,String(tx.id),jws)
    }
    @available(iOS 17.0, *)
    @MainActor private func submit(_ c: Config, _ s: Login, _ record: (Transaction,String,String)) async throws -> Diagnostic {
        let (tx,id,jws) = record
        let accepted = try await send(c,s,"claim",proof:(id,jws))
        try same(c,s)
        // A server-accepted diagnostic receipt is the only condition for finishing.
        // No externally callable finish/JWS/lease method exists.
        await tx.finish()
        try same(c,s)
        return accepted
    }
    @objc public func purchase(_ call: CAPPluginCall) {
        operation(call) { c in
            guard #available(iOS 17.0, *), Self.neverAttempted(c),
                  let shownPrice = call.getString("displayPrice") else { throw Closed.unavailable }
            let s = try self.current(c,owner:true)
            guard try await self.send(c,s,"status").checkoutEnabled else { throw Closed.unavailable }
            try await Self.sandbox()
            let item = try await Self.standardProduct()
            guard item.displayPrice == shownPrice else { throw Closed.unavailable }
            try await self.confirm("Test Family Monthly at \(item.displayPrice) per month. Sandbox only; no real subscription access. Continue to Apple's confirmation?",title:"Review Sandbox purchase")
            try self.same(c,s)
            // Re-read the actual product after consent; checkout may have closed.
            try await Self.sandbox()
            let fresh = try await Self.standardProduct()
            guard fresh.displayPrice == shownPrice, try await self.send(c,s,"status").checkoutEnabled else { throw Closed.unavailable }
            _ = try self.presenter()
            try Self.markAttempt(c) // durable single attempt, including uncertain lease response
            let lease = try await self.send(c,s,"begin_checkout")
            guard let deadline = lease.checkoutDeadline, Date() < deadline, Date() < lease.scopeDeadline else { throw Closed.unavailable }
            try self.same(c,s)
            guard let scene = try self.presenter().viewIfLoaded?.window?.windowScene,
                  Date() < deadline else { throw Closed.unavailable }
            switch try await fresh.purchase(confirmIn:scene,options:[.appAccountToken(s.account)]) {
            case .success(let result):
                let record = try Self.record(result,s)
                guard record.0.revocationDate == nil, !record.0.isUpgraded,
                      let expiry = record.0.expirationDate, expiry > Date() else { throw Closed.unavailable }
                return try await self.submit(c,s,record).summary
            case .pending: return ["status":"pending","grantsAccess":false]
            case .userCancelled: return ["status":"cancelled","grantsAccess":false]
            @unknown default: throw Closed.unavailable
            }
        }
    }
    @objc public func restore(_ call: CAPPluginCall) {
        operation(call) { c in
            guard #available(iOS 17.0, *) else { throw Closed.unavailable }
            let s = try self.current(c,owner:true)
            _ = try await self.send(c,s,"status")
            try await Self.sandbox()
            try await self.confirm("Explicitly sync your Sandbox purchases and submit only verified records for this test account.",title:"Review Sandbox restore")
            try self.same(c,s)
            _ = try self.presenter()
            try await AppStore.sync()
            try self.same(c,s)
            var rows: [(Transaction,String,String)] = []
            var seen = Set<String>(); var scanned = 0
            for await result in Transaction.all {
                scanned += 1; guard scanned <= 256 else { throw Closed.unavailable }
                if case .unverified(let tx, _) = result, tx.productID == Self.product { throw Closed.unavailable }
                if case .verified(let tx) = result, tx.productID == Self.product, tx.appAccountToken == s.account {
                    let row = try Self.record(result,s)
                    guard seen.insert(row.1).inserted, rows.count < 6 else { throw Closed.unavailable }
                    rows.append(row)
                }
            }
            try self.same(c,s)
            rows.sort { $0.0.purchaseDate < $1.0.purchaseDate }
            var last = try await self.send(c,s,"status")
            for row in rows { last = try await self.submit(c,s,row) }
            var summary = last.summary; summary["restoredCount"] = rows.count; return summary
        }
    }
    @objc public func invite(_ call: CAPPluginCall) {
        operation(call) { c in
            let s = try self.current(c,owner:true)
            return try await self.send(c,s,"invite").summary
        }
    }
    @objc public func accept(_ call: CAPPluginCall) {
        operation(call) { c in
            let s = try self.current(c); guard s.account == c.adult else { throw Closed.unavailable }
            return try await self.send(c,s,"accept").summary
        }
    }
    @objc public func revoke(_ call: CAPPluginCall) {
        operation(call) { c in
            let s = try self.current(c,owner:true)
            return try await self.send(c,s,"revoke").summary
        }
    }
}
