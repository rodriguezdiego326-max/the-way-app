import unittest, json, tempfile, plistlib
from datetime import datetime,timezone,timedelta
from pathlib import Path
from prepare import manifest,sha,check_config,check_info,web_manifest,CLASS,BUNDLE,FLAG,MARKER

NOW=datetime(2026,12,21,18,0,tzinfo=timezone.utc)
V={"runId":"44444444-4444-4444-8444-444444444444","ownerId":"11111111-1111-4111-8111-111111111111","adultId":"22222222-2222-4222-8222-222222222222","build":"366","expiresAt":"2026-12-21T20:00:00Z","publicKey":"sb_publishable_synthetic_test_only"}
def bound(v):
    r=json.dumps(v).encode();return manifest(r,sha(r),NOW)
class Guard(unittest.TestCase):
    def test_manifest_valid(self):self.assertEqual(bound(V),V)
    def test_manifest_digest(self):
        with self.assertRaises(ValueError):manifest(json.dumps(V).encode(),"a"*64,NOW)
    def test_repeat_key(self):
        b=json.dumps(V).replace('"build": "366"','"build": "366", "build": "367"').encode()
        with self.assertRaises(ValueError):manifest(b,sha(b),NOW)
    def test_bad_fields(self):
        for patch in ({"build":"365"},{"build":366},{"ownerId":V["adultId"]},{"ownerId":"38bd8279-0a13-462b-9563-45d5c830ea5d"},{"expiresAt":"2026-12-21T17:59:59Z"},{"expiresAt":"2026-12-23T00:00:00Z"},{"publicKey":"sb_secret_private"},{"password":"secret"},{"project":"production"}):
            with self.subTest(patch=patch),self.assertRaises(ValueError):bound({**V,**patch})
    def test_native_config(self):
        good={"appId":BUNDLE,"appName":"SOLAPATH Staging","server":{"androidScheme":"https"},"packageClassList":[CLASS]}
        check_config(good)
        for p in ({"appId":"com.rfgforge.solapath"},{"server":{"url":"https://example.com"}},{"packageClassList":[CLASS,"AppleSubscriptionsPlugin"]},{"plugins":{"CapacitorHttp":{"enabled":True}}}):
            with self.subTest(p=p),self.assertRaises(ValueError):check_config({**good,**p})
    def test_info(self):
        good={"CFBundleIdentifier":BUNDLE,"CFBundleDisplayName":"SOLAPATH Staging","CFBundleVersion":"366",FLAG:V}
        check_info(good,V)
        for p in ({"CFBundleVersion":"365"},{FLAG:{**V,"ownerId":V["adultId"]}},{"SolapathProductionCheckout":False},{"CFBundleURLTypes":[]}):
            with self.subTest(p=p),self.assertRaises(ValueError):check_info({**good,**p},V)
    def test_web_manifest_exact(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t);(p/"index.html").write_text("connect-src 'none'");(p/"assets").mkdir();(p/"assets/x.js").write_text("ok")
            self.assertEqual(len(web_manifest(p)),2)
            (p/"assets/x.js").write_text("changed");self.assertEqual(web_manifest(p)["assets/x.js"],sha(b"changed"))
            (p/"secret.txt").write_text("no")
            with self.assertRaises(ValueError):web_manifest(p)
    def test_web_manifest_symlink_denied(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t);(p/"index.html").write_text("connect-src 'none'");(p/"assets").mkdir();(p/"assets/x.js").symlink_to(p/"index.html")
            with self.assertRaises(ValueError):web_manifest(p)
    def test_source_default_disabled(self):
        s=Path("SandboxFamilyQualificationPlugin.swift").read_text()
        self.assertEqual(s.count(MARKER),1)
        self.assertNotIn("CAPPluginMethod(name: \"finish\"",s)
        self.assertNotIn("CAPPluginMethod(name: \"begin_checkout\"",s)
        self.assertNotIn("CAPPluginMethod(name: \"claim\"",s)
        self.assertNotIn("Transaction.updates",s)
    def test_source_checkout_and_finish_order(self):
        s=Path("SandboxFamilyQualificationPlugin.swift").read_text()
        buy=s.split("@objc public func purchase",1)[1].split("@objc public func restore",1)[0]
        self.assertLess(buy.index("try await self.confirm"),buy.index("try Self.markAttempt"))
        self.assertLess(buy.index("try Self.markAttempt"),buy.index('self.send(c,s,"begin_checkout")'))
        self.assertLess(buy.index("lease.checkoutDeadline"),buy.index("fresh.purchase(confirmIn:"))
        self.assertEqual(s.count(".purchase(confirmIn:"),1)
        self.assertEqual(s.count("await tx.finish()"),1)
        self.assertLess(s.index('send(c,s,"claim",proof:'),s.index("await tx.finish()"))
    def test_native_egress_exact(self):
        s=Path("SandboxFamilyQualificationPlugin.swift").read_text()
        self.assertIn('[route,loginPath,logoutPath].contains(path)',s)
        self.assertIn('completionHandler(nil)',s)
        self.assertIn('URLSessionConfiguration.ephemeral',s)
        self.assertEqual(s.count('https://'),1)
        self.assertIn('policy.httpShouldSetCookies = false',s)
if __name__=="__main__":unittest.main()
