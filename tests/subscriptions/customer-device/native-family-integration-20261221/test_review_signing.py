import json, pathlib, plistlib, tempfile, unittest
from unittest.mock import patch
import review_signing as r

class Resources(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.root=pathlib.Path(self.temp.name)
        self.app=self.root/"App.app"; self.app.mkdir()
        self.dist=self.root/"dist"
        self.binding={"runId":"a","ownerId":"b","adultId":"c","build":"366","expiresAt":"synthetic","publicKey":"synthetic"}
        self.info={"CFBundleIdentifier":r.BUNDLE,"CFBundleDisplayName":"SOLAPATH Staging","CFBundleVersion":"366","CFBundleShortVersionString":"0.3.1","CFBundleSupportedPlatforms":["iPhoneOS"],"DTSDKName":"iphoneos27.2","MinimumOSVersion":"15.0","CFBundleExecutable":"App","SolapathSandboxFamilyQualification":self.binding}
        self.config={"appId":r.BUNDLE,"appName":"SOLAPATH Staging","server":{"androidScheme":"https"},"packageClassList":[r.CLASS],"plugins":{}}
        self.write_meta()
        for d in (self.dist,self.app/"public"):
            (d/"assets").mkdir(parents=True)
            (d/"index.html").write_text("connect-src 'none'")
            (d/"assets/main.js").write_text("test")
        (self.app/"App").write_bytes(b"test")
        f=self.app/"SermonRecorder_SermonRecorderPlugin.bundle"; f.mkdir()
        self.privacy=f/"PrivacyInfo.xcprivacy"
        self.privacy.write_bytes(plistlib.dumps({"NSPrivacyAccessedAPITypes":[{"NSPrivacyAccessedAPIType":"NSPrivacyAccessedAPICategoryFileTimestamp","NSPrivacyAccessedAPITypeReasons":["C617.1"]}]}))
        self.mock=patch.object(r.subprocess,"check_output",side_effect=lambda command,**_: "arm64" if command[0]=="xcrun" else r.CLASS)
        self.mock.start()
    def tearDown(self):
        self.mock.stop(); self.temp.cleanup()
    def write_meta(self):
        (self.app/"Info.plist").write_bytes(plistlib.dumps(self.info))
        (self.app/"capacitor.config.json").write_text(json.dumps(self.config))
    def read(self):return r.unsigned(self.app,self.dist,self.binding)
    def denies(self):self.assertRaises(ValueError,self.read)
    def test_exact_unsigned(self):self.assertEqual(len(self.read()["privacy"]),1)
    def test_build_mismatch(self):self.info["CFBundleVersion"]="365"; self.write_meta(); self.denies()
    def test_sdk_mismatch(self):self.info["DTSDKName"]="iphoneos26.2"; self.write_meta(); self.denies()
    def test_wrong_app(self):self.info["CFBundleIdentifier"]="com.rfgforge.solapath"; self.write_meta(); self.denies()
    def test_old_flag(self):self.info["SolapathProductionCheckout"]=False; self.write_meta(); self.denies()
    def test_wrong_binding(self):self.info["SolapathSandboxFamilyQualification"]={**self.binding,"ownerId":"foreign"}; self.write_meta(); self.denies()
    def test_old_bridge(self):self.config["packageClassList"].append("AppleSubscriptionsPlugin"); self.write_meta(); self.denies()
    def test_remote_navigation(self):self.config["server"]["url"]="https://example.invalid"; self.write_meta(); self.denies()
    def test_payload_drift(self):(self.app/"public/assets/main.js").write_text("different"); self.denies()
    def test_missing_privacy(self):self.privacy.unlink(); self.denies()
    def test_privacy_reason_drift(self):self.privacy.write_bytes(plistlib.dumps({})); self.denies()
    def test_unexpected_extension(self):(self.app/"PlugIns").mkdir(); self.denies()
    def test_signed_as_unsigned(self):(self.app/"embedded.mobileprovision").write_bytes(b"x"); self.denies()
    def test_unexpected_symbols(self):
        with patch.object(r.subprocess,"check_output",side_effect=lambda c,**_:"arm64" if c[0]=="xcrun" else r.CLASS+" AppleSubscriptionsPlugin"):
            self.denies()
    def test_wrong_arch(self):
        with patch.object(r.subprocess,"check_output",return_value="arm64 x86_64"):
            self.denies()
    def test_resource_digest_changes(self):
        before=self.read(); self.privacy.write_bytes(plistlib.dumps({**plistlib.loads(self.privacy.read_bytes()),"NSPrivacyTracking":False})); self.assertNotEqual(before,self.read())

if __name__=="__main__":unittest.main()
