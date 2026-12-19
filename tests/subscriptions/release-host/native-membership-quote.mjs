// Compile the candidate's native comparison with synthetic product data.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const source=readFileSync('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift','utf8');
const bridge=readFileSync('src/screens/MembershipScreen.tsx','utf8');
assert.match(bridge,/const shown = \{ \.\.\.product \};[\s\S]*?await recheckMembershipQuote\(product\)[\s\S]*?purchaseCustomerMembership\(shown.id, dailyAsk, owner, current, shown\)/);
const checkout=source.slice(source.indexOf('@objc func productionPurchase'),source.indexOf('private func productionSamples'));
let pos=-1;
for(const part of ['Product.products(for:', 'matchesMembership(product','await info.isEligibleForIntroOffer',
 'guard quoteMatches(call.getString("displayedQuote")','"status": "quote_changed"', 'return','productionSamples(token','product.purchase(confirmIn:']){
 const next=checkout.indexOf(part,pos+1);
 assert.ok(next>pos,part);pos=next;
}
const functions=source.slice(source.indexOf('    private struct MembershipQuote:'),source.indexOf('    @objc func productionPurchase'));
const period=source.match(/    private func periodUnit\([\s\S]*?\n    \}/)[0];
const code=`
import Foundation
struct Product {
    struct SubscriptionPeriod {
        enum Unit { case day, week, month, year }
        let unit: Unit
        let value: Int
    }
    enum Mode { case freeTrial, payAsYouGo, payUpFront, unknown }
    typealias SubscriptionOffer = Offer
    struct Offer {
        let displayPrice: String
        let paymentMode: Mode
        let period: SubscriptionPeriod
        let periodCount: Int
    }
    struct Info { let introductoryOffer: Offer? }
    let id: String
    let displayPrice: String
    let subscription: Info?
}
struct Test {
${period}
${functions}
    func run() throws {
        var count = 0
        for name in ["plus.monthly","plus.annual","family.monthly","family.annual"] {
            let id = "com.rfgforge.solapath." + name
            let price = "9,99 €"
            let free = Product.Offer(displayPrice: "0", paymentMode: .freeTrial, period: .init(unit: .week, value: 1), periodCount: 1)
            let product = Product(id: id, displayPrice: price, subscription: .init(introductoryOffer: free))
            let plain = Product(id: id, displayPrice: price, subscription: .init(introductoryOffer: nil))
            let trial: [String:Any] = ["id":id,"price":price,"eligibleForIntro":true,
                "introOfferPresent":true,"introOfferIsFreeTrial":true,"trialUnit":"week","trialValue":1,"trialPeriodCount":1]
            let regular: [String:Any] = ["id":id,"price":price,"eligibleForIntro":false,
                "introOfferPresent":false,"introOfferIsFreeTrial":false]
            func check(_ product:Product, _ quote:[String:Any], _ eligible:Bool, _ expected:Bool) throws {
                let json = String(decoding: try JSONSerialization.data(withJSONObject:quote), as:UTF8.self)
                precondition(quoteMatches(json, product:product, eligible:eligible) == expected)
                count += 1
            }
            try check(product,trial,true,true)
            try check(plain,regular,false,true)
            try check(plain,trial,true,false)
            try check(product,regular,false,false)
            try check(product,trial,false,false)
            for field in trial.keys { var row=trial;row[field]=nil;try check(product,row,true,false) }
            let changes:[String:Any] = ["id":"other","price":"8,99 €","eligibleForIntro":false,
                "introOfferPresent":false,"introOfferIsFreeTrial":false,"trialUnit":"month","trialValue":2,"trialPeriodCount":2]
            for (key,value) in changes { var row=trial;row[key]=value;try check(product,row,true,false) }
            for mode in [Product.Mode.payAsYouGo, .payUpFront, .unknown] {
                let upfront = mode == .payUpFront
                let cycles = upfront ? 1 : 3
                let promo = Product.Offer(displayPrice: "2,49 €", paymentMode: mode, period: .init(unit: .month, value: 1), periodCount: cycles)
                let paid = Product(id: id, displayPrice: price, subscription: .init(introductoryOffer: promo))
                var shown = regular
                shown["introOfferPresent"] = true
                shown["introPrice"] = "2,49 €"
                shown["introMode"] = upfront ? "payUpFront" : "payAsYouGo"
                shown["introUnit"] = "month"
                shown["introValue"] = 1
                shown["introPeriodCount"] = cycles
                try check(paid,shown,false,mode != .unknown)
                shown["eligibleForIntro"] = true
                try check(paid,shown,true,mode != .unknown)
                try check(paid,trial,true,false)
                try check(product,shown,true,false)
                let swaps:[String:Any] = ["introPrice":"2,59 €","introMode":upfront ? "payAsYouGo" : "payUpFront",
                    "introPeriodCount":4,"introValue":2,"introUnit":"week"]
                for (key,value) in swaps {
                    var row=shown;row[key]=nil;try check(paid,row,true,false)
                    row[key]=value;try check(paid,row,true,false)
                    var mixed=trial;mixed[key]=value;try check(product,mixed,true,false)
                    mixed=regular;mixed[key]=value;try check(plain,mixed,false,false)
                }
            }
            for bad in [nil, "{}", "invalid", String(repeating:"a",count:2049)] {
                precondition(!quoteMatches(bad,product:product,eligible:true))
                count += 1
            }
        }
        print("PASS",count,"last native offer comparisons")
    }
}
try Test().run()
`;
const dir=mkdtempSync(join(tmpdir(),'quote-'));
try{
 writeFileSync(join(dir,'main.swift'),code);
 execFileSync('swiftc',[join(dir,'main.swift'),'-o',join(dir,'compare')],{stdio:'inherit'});
 execFileSync(join(dir,'compare'),[],{stdio:'inherit'});
}finally{rmSync(dir,{recursive:true,force:true})}
