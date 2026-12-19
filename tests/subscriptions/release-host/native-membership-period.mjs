// Compile and run the exact Swift decision with stand-ins for StoreKit data.
// No SDK, App Store connection, payment, Apple account or signing key.
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const file='plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift';
const swift=readFileSync(file,'utf8');
const capture=re=>{const value=swift.match(re)?.[0];assert.ok(value);return value};
const evidence=JSON.parse(readFileSync('tests/subscriptions/evidence/APPLE-LAUNCH-READBACK-2026-12-15.json'));
assert.equal(evidence.app.groupId,'22633810');
const helper=capture(/    private func matchesMembership\([\s\S]*?\n    \}/);
const products=capture(/    private var productIDs:[\s\S]*?\n    \}/);
const staging=capture(/    private let stagingFamilyProduct = "[^"]+"/);
assert.ok(helper.includes('info.subscriptionGroupID == "'+evidence.app.groupId+'"'));
assert.equal(swift.match(/matchesMembership\(product, requestedID: /g)?.length,3);
assert.match(swift,/@objc func products\([\s\S]*?guard matchesMembership\(product, requestedID: product.id\)[\s\S]*?rows.append/);
for(const method of ['purchase','productionPurchase']){
 const src=swift.split('@objc func '+method+'(')[1].split('@objc func ')[0];
 const guard=src.indexOf('matchesMembership(product, requestedID: id)');
 assert.ok(guard>src.indexOf('Product.products(for: [id])')&&guard<src.indexOf('product.purchase('));
}
const code=`
struct Product {
    enum Kind { case autoRenewable, consumable }
    enum Unit { case day, week, month, year }
    struct Period { let unit: Unit; let value: Int }
    struct Info { let subscriptionPeriod: Period; let subscriptionGroupID: String }
    let id: String
    let type: Kind
    let subscription: Info?
}
struct Catalog {
    let stagingFamilyCheckoutEnabled: Bool
${staging}
${products}
${helper}
    func run() -> Int {
        var checks = 0
        func check(_ id: String, _ unit: Product.Unit, _ expected: Bool,
                   group: String = "22633810", value: Int = 1, requested: String? = nil,
                   kind: Product.Kind = .autoRenewable, missing: Bool = false) {
            let entry = Product.Info(subscriptionPeriod: .init(unit: unit, value: value), subscriptionGroupID: group)
            let product = Product(id: id, type: kind, subscription: missing ? nil : entry)
            precondition(matchesMembership(product, requestedID: requested ?? id) == expected)
            checks += 1
        }
        for plan in ["plus","family"] {
            for suffix in ["monthly","annual"] {
                let id = "com.rfgforge.solapath." + plan + "." + suffix
                let unit: Product.Unit = suffix == "monthly" ? .month : .year
                check(id, unit, !stagingFamilyCheckoutEnabled)
                check(id, unit == .month ? .year : .month, false)
                check(id, .week, false)
                check(id, .day, false)
                check(id, unit, false, group: "other")
                check(id, unit, false, value: 2)
                check(id, unit, false, requested: "com.rfgforge.solapath." + (plan == "plus" ? "family" : "plus") + "." + suffix)
                check(id, unit, false, kind: .consumable)
                check(id, unit, false, missing: true)
            }
        }
        check(stagingFamilyProduct, .month, stagingFamilyCheckoutEnabled, group: "staging")
        check(stagingFamilyProduct, .year, false)
        check("unknown.monthly", .month, false)
        return checks
    }
}
let count = Catalog(stagingFamilyCheckoutEnabled: false).run() + Catalog(stagingFamilyCheckoutEnabled: true).run()
print("PASS", count, "native membership period and identity cases using fixture metadata")
`;
const dir=mkdtempSync(join(tmpdir(),'membership-'));
try{
 writeFileSync(join(dir,'main.swift'),code);
 execFileSync('swiftc',['-frontend','-parse',file],{stdio:'inherit'});
 execFileSync('swiftc',[join(dir,'main.swift'),'-o',join(dir,'exercise')],{stdio:'inherit'});
 execFileSync(join(dir,'exercise'),[],{stdio:'inherit'});
}finally{rmSync(dir,{recursive:true,force:true})}
