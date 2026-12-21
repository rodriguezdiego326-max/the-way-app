import importlib.util
import json
from pathlib import Path
import plistlib
import tempfile
import unittest
import zipfile
P=Path(__file__).with_name("signing-contract.py")
spec=importlib.util.spec_from_file_location("signing_contract",P)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

def info():
    return {"CFBundleIdentifier":m.BUNDLE,"CFBundleDisplayName":"SOLAPATH Staging","CFBundleVersion":m.BUILD,
        "CFBundleShortVersionString":m.VERSION,"CFBundleSupportedPlatforms":["iPhoneOS"],"DTSDKName":"iphoneos27.2",
        "MinimumOSVersion":"15.0","CFBundleExecutable":"App"}
def cfg():
    return {"appId":m.BUNDLE,"appName":"SOLAPATH Staging","packageClassList":["SermonRecorderPlugin"]}
def opts():
    return {"testFlightInternalTestingOnly":True,"method":"app-store-connect","destination":"export",
            "manageAppVersionAndBuildNumber":False,"teamID":m.TEAM,"provisioningProfiles":{m.BUNDLE:"fixture-profile"}}
def app(root):
    root.mkdir(); (root/"public/assets").mkdir(parents=True)
    (root/"public/index.html").write_text("fixture");(root/"public/assets/main.js").write_text("fixture")
    (root/"Info.plist").write_bytes(plistlib.dumps(info()))
    (root/"capacitor.config.json").write_text(json.dumps(cfg()))
    manifest=root/"SermonRecorder_SermonRecorderPlugin.bundle/PrivacyInfo.xcprivacy"
    manifest.parent.mkdir()
    manifest.write_bytes(plistlib.dumps({"NSPrivacyAccessedAPITypes":[{"NSPrivacyAccessedAPIType":"NSPrivacyAccessedAPICategoryFileTimestamp","NSPrivacyAccessedAPITypeReasons":["C617.1"]}]}))
    return root
class Contract(unittest.TestCase):
    def test_options_and_identity(self):
        m.check_identity(info());m.check_options(opts());m.check_config(cfg())
        for key,v in [("testFlightInternalTestingOnly",False),("teamID","WRONGTEAM0"),("manageAppVersionAndBuildNumber",True),
                      ("destination","upload"),("provisioningProfiles",{m.BUNDLE:"ok","com.rfgforge.solapath":"other"})]:
            with self.assertRaises(ValueError):m.check_options({**opts(),key:v})
        for key,v in [("CFBundleIdentifier","com.rfgforge.solapath"),("CFBundleVersion","363"),("DTSDKName","iphoneos26.2"),
                      ("SolapathStagingFamilySandboxCheckout",False),("CFBundleURLTypes",[])]:
            with self.assertRaises(ValueError):m.check_identity({**info(),key:v})
    def test_plugin_and_network_fence(self):
        for v in [{**cfg(),"packageClassList":["SermonRecorderPlugin","AppleSubscriptionsPlugin"]},
                  {**cfg(),"server":{"url":"https://example.invalid"}},{**cfg(),"plugins":{"CapacitorHttp":{"enabled":True}}}]:
            with self.assertRaises(ValueError):m.check_config(v)
    def test_resource_manifest(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);a=app(root/"signed");b=app(root/"unsigned")
            self.assertEqual(m.check_resources(a,b,b/"public")["webFiles"],2)
            (a/"public/assets/main.js").write_text("altered")
            with self.assertRaises(ValueError):m.check_resources(a,b,b/"public")
    def test_resource_privacy_and_extra_app_rejection(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);a=app(root/"signed");b=app(root/"unsigned")
            (a/"SermonRecorder_SermonRecorderPlugin.bundle/PrivacyInfo.xcprivacy").write_bytes(plistlib.dumps({"NSPrivacyAccessedAPITypes":[]}))
            with self.assertRaises(ValueError):m.check_resources(a,b,b/"public")
            (a/"SermonRecorder_SermonRecorderPlugin.bundle/PrivacyInfo.xcprivacy").write_bytes((b/"SermonRecorder_SermonRecorderPlugin.bundle/PrivacyInfo.xcprivacy").read_bytes())
            (a/"PlugIns").mkdir()
            with self.assertRaises(ValueError):m.check_resources(a,b,b/"public")
    def test_archive_shape(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);ipa=root/"fixture.ipa";out=root/"out";out.mkdir()
            with zipfile.ZipFile(ipa,"w") as z:z.writestr("Payload/App.app/Info.plist","fixture")
            self.assertEqual(m.inspect_archive(ipa,out),out/"Payload/App.app")
            for bad in ["../bad","Payload/Foreign.app/Info.plist","Payload/App.app/../bad","Payload/App.app/./bad"]:
                with zipfile.ZipFile(ipa,"w") as z:
                    z.writestr("Payload/App.app/Info.plist","fixture");z.writestr(bad,"bad")
                with self.assertRaises(ValueError):m.inspect_archive(ipa,out)
if __name__=="__main__":unittest.main()
