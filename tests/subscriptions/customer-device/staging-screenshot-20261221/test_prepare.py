import unittest, tempfile, shutil
from pathlib import Path
import plistlib
from prepare import prepare, ORIGINAL, PRIVACY, BUILD
import verify

ROOT=Path.cwd()
class PrepareTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.native=Path(self.temp.name)
        for name in ORIGINAL:
            p=self.native/name;p.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(ROOT/"ios/App"/name,p)
    def tearDown(self):self.temp.cleanup()
    def test_exact_project(self):
        prepare(self.native)
        p=(self.native/"App.xcodeproj/project.pbxproj").read_text()
        self.assertEqual(p.count("PRODUCT_BUNDLE_IDENTIFIER = com.rfgforge.solapath.staging;"),2)
        self.assertEqual(p.count(f"CURRENT_PROJECT_VERSION = {BUILD};"),2)
        for s in ("CapApp-SPM","Main.storyboard","public in Resources","capacitor.config","config.xml","debug.xcconfig"):
            self.assertNotIn(s,p)
        self.assertEqual(p.count("A36600000000000000000001"),2)
        self.assertEqual(p.count("A36600000000000000000002"),3)
    def test_plist_and_entitlement(self):
        prepare(self.native)
        info=plistlib.loads((self.native/"App/Info.plist").read_bytes())
        self.assertTrue(info["SolapathScreenshotOnly"])
        self.assertEqual(info["CFBundleDisplayName"],"SOLAPATH Staging")
        for k in ("CFBundleURLTypes","NSMicrophoneUsageDescription","UIBackgroundModes","UIMainStoryboardFile","CAPACITOR_DEBUG"):
            self.assertNotIn(k,info)
        self.assertEqual(plistlib.loads((self.native/"App/App.entitlements").read_bytes()),{})
        self.assertEqual(plistlib.loads((self.native/"App/PrivacyInfo.xcprivacy").read_bytes()),PRIVACY)
    def test_source_only_native_read(self):
        prepare(self.native)
        scene=(self.native/"App/SceneDelegate.swift").read_text()
        for call in ("Product.products(for: [Self.sku])","AppTransaction.shared","app.environment == .sandbox","subscription.subscriptionPeriod.unit == .month","product.isFamilyShareable","product.displayPrice"):
            self.assertIn(call,scene)
        for call in (".purchase(","AppStore.sync(",".finish(","Transaction.currentEntitlements","URLSession","Capacitor","Supabase","$9.99"):
            self.assertNotIn(call,scene)
    def test_upstream_drift_refused_without_mutation(self):
        p=self.native/"App/AppDelegate.swift";p.write_text("unexpected")
        original=(self.native/"App.xcodeproj/project.pbxproj").read_bytes()
        with self.assertRaises(ValueError):prepare(self.native)
        self.assertEqual(original,(self.native/"App.xcodeproj/project.pbxproj").read_bytes())
    def test_second_prepare_refused(self):
        prepare(self.native)
        with self.assertRaises(ValueError):prepare(self.native)
    def mock_app(self):
        prepare(self.native)
        app=self.native/"App"
        info=plistlib.loads((app/"Info.plist").read_bytes())
        info.update({"CFBundleIdentifier":"com.rfgforge.solapath.staging","CFBundleVersion":BUILD,"CFBundleShortVersionString":"0.3.1","CFBundleSupportedPlatforms":["iPhoneOS"],"DTSDKName":"iphoneos27.2","MinimumOSVersion":"16.0","CFBundleExecutable":"App"})
        (app/"Info.plist").write_bytes(plistlib.dumps(info))
        return app
    def test_resource_mock_pass(self):
        app=self.mock_app();self.assertIn("PrivacyInfo.xcprivacy",verify.resources(app))
    def test_bridge_resource_denied(self):
        app=self.mock_app();(app/"public").mkdir()
        with self.assertRaises(ValueError):verify.resources(app)
    def test_wrong_build_denied(self):
        app=self.mock_app();p=app/"Info.plist";info=plistlib.loads(p.read_bytes());info["CFBundleVersion"]="366";p.write_bytes(plistlib.dumps(info))
        with self.assertRaises(ValueError):verify.resources(app)
    def test_wrong_privacy_denied(self):
        app=self.mock_app();(app/"PrivacyInfo.xcprivacy").write_bytes(plistlib.dumps({"NSPrivacyTracking":True}))
        with self.assertRaises(ValueError):verify.resources(app)
if __name__=="__main__":unittest.main(verbosity=2)
