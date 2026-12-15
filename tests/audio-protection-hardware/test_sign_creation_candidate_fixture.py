import json,plistlib,tempfile,unittest
from datetime import datetime,timedelta,timezone
from pathlib import Path
from sign_creation_candidate_fixture import *
class TestSigning(unittest.TestCase):
 def setUp(self):
    self.t=tempfile.TemporaryDirectory();self.p=Path(self.t.name)
    (self.p/"HardwareProtectionFixture.xcodeproj").mkdir()
    self.project=self.p/"HardwareProtectionFixture.xcodeproj/project.pbxproj";self.project.write_text(PROJECT)
    (self.p/"Info.plist").write_bytes(plistlib.dumps({"CFBundleIdentifier":BUNDLE}))
    self.manifest={"projectSha256":sha(self.project),"candidateOnly":True,"creationProtectedFileCandidate":True,"directoryProtectionClaimed":False,"shippingCacheByteIdenticalInCandidateBinary":False,"priorShippingCacheSha256":CACHE_SHA,"candidateHarnessSha256":HARNESS_SHA,"candidateCacheSha256":CANDIDATE_SHA}
    self.opts={"teamID":TEAM,"destination":"export","manageAppVersionAndBuildNumber":False,"method":"app-store-connect","testFlightInternalTestingOnly":True,"provisioningProfiles":{BUNDLE:PROFILE}}
    app_id=TEAM+"."+BUNDLE
    self.info={"CFBundleIdentifier":BUNDLE,"CFBundleExecutable":"HardwareProtectionFixture","CFBundlePackageType":"APPL","CFBundleVersion":"5","CFBundleShortVersionString":"1.0","UIDeviceFamily":[1],"MinimumOSVersion":"17.0","CFBundleSupportedPlatforms":["iPhoneOS"],"ITSAppUsesNonExemptEncryption":False}
    self.rights={"application-identifier":app_id,"com.apple.developer.team-identifier":TEAM,"get-task-allow":False}
    self.now=datetime.now(timezone.utc)
    self.pro={"Name":PROFILE,"TeamIdentifier":[TEAM],"CreationDate":self.now-timedelta(days=1),"ExpirationDate":self.now+timedelta(days=1),
      "Entitlements":{"application-identifier":app_id,"com.apple.developer.team-identifier":TEAM,"get-task-allow":False,"beta-reports-active":True}}
 def tearDown(self):self.t.cleanup()
 def test_prepare_manifest(self):
    m=add_privacy(self.p,self.manifest);self.assertEqual(m["privacyManifestSha256"],sha(self.p/"PrivacyInfo.xcprivacy"));self.assertEqual(plistlib.loads((self.p/"PrivacyInfo.xcprivacy").read_bytes()),PRIVACY)
    self.assertIn("CODE_SIGNING_ALLOWED = NO;",self.project.read_text());enable_signing(self.p,m);self.assertIn("CODE_SIGNING_ALLOWED = YES;",self.project.read_text());self.assertIn("CURRENT_PROJECT_VERSION = 5;",self.project.read_text())
 def test_wrong_candidate_rejected(self):
    for change in ({"candidateOnly":False},{"creationProtectedFileCandidate":False},{"directoryProtectionClaimed":True},{"candidateCacheSha256":"bad"},{"shippingCacheByteIdenticalInCandidateBinary":True}):
       self.assertRaises(ValueError,add_privacy,self.p,{**self.manifest,**change})
 def test_changed_generator_refused(self):
    self.project.write_text(PROJECT+" ");self.assertRaises(ValueError,add_privacy,self.p,self.manifest)
 def test_options_refuse_external_and_staging(self):
    check_options(self.opts)
    for x in ({"testFlightInternalTestingOnly":False},{"destination":"upload"},{"manageAppVersionAndBuildNumber":True},{"provisioningProfiles":{"com.rfgforge.solapath.staging":"other"}},{"teamID":"other"}):
       self.assertRaises(ValueError,check_options,{**self.opts,**x})
 def test_exact_profile_and_signed_app(self):
    check_identity(self.info,self.rights,self.pro,self.opts,self.now)
    for x in ({"CFBundleVersion":"1"},{"CFBundleIdentifier":"com.rfgforge.solapath.staging"},{"NSMicrophoneUsageDescription":"unexpected"},{"ITSAppUsesNonExemptEncryption":True}):
       self.assertRaises(ValueError,check_identity,{**self.info,**x},self.rights,self.pro,self.opts,self.now)
    for x in ({"get-task-allow":True},{"aps-environment":"production"},{"keychain-access-groups":["foreign"]}):
       self.assertRaises(ValueError,check_identity,self.info,{**self.rights,**x},self.pro,self.opts,self.now)
    for x in ({"Name":"other"},{"ProvisionedDevices":[]},{"ExpirationDate":self.now-timedelta(seconds=1)}):
       self.assertRaises(ValueError,check_identity,self.info,self.rights,{**self.pro,**x},self.opts,self.now)
