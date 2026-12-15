import unittest
from datetime import datetime,timedelta,timezone
from identity import BUNDLE,TEAM,PROFILE,APP_ID,options,identity
class Identity(unittest.TestCase):
    def setUp(self):
        self.now=datetime.now(timezone.utc)
        self.opts=dict(testFlightInternalTestingOnly=True,method='app-store-connect',destination='export',manageAppVersionAndBuildNumber=False,teamID=TEAM,provisioningProfiles={BUNDLE:PROFILE})
        self.info=dict(CFBundleIdentifier=BUNDLE,CFBundleVersion='6',CFBundleShortVersionString='1.0',CFBundleDisplayName='SOLAPATH Protection Fixture',CFBundleExecutable='App',CFBundleSupportedPlatforms=['iPhoneOS'],CFBundlePackageType='APPL',CAPACITOR_DEBUG=False,ITSAppUsesNonExemptEncryption=False)
        self.rights={'application-identifier':APP_ID,'com.apple.developer.team-identifier':TEAM,'get-task-allow':False}
        self.profile=dict(TeamIdentifier=[TEAM],Name=PROFILE,Entitlements={**self.rights,'beta-reports-active':True},CreationDate=self.now-timedelta(days=1),ExpirationDate=self.now+timedelta(days=1))
    def test_positive(self):identity(self.info,self.rights,self.profile,self.opts,self.now)
    def test_export_failures(self):
        for extra in [dict(testFlightInternalTestingOnly=False),dict(destination='upload'),dict(manageAppVersionAndBuildNumber=True),dict(teamID='X'),dict(provisioningProfiles={'com.rfgforge.solapath.staging':PROFILE})]:
            with self.assertRaises(ValueError):options({**self.opts,**extra})
    def test_identity_failures(self):
        for extra in [dict(CFBundleVersion='5'),dict(NSMicrophoneUsageDescription='bad'),dict(CFBundleIdentifier='com.rfgforge.solapath.staging'),dict(CFBundleSupportedPlatforms=['iPhoneSimulator']),dict(ITSAppUsesNonExemptEncryption=True)]:
            with self.assertRaises(ValueError):identity({**self.info,**extra},self.rights,self.profile,self.opts,self.now)
    def test_permissions_fail(self):
        for extra in [{'get-task-allow':True},{'aps-environment':'production'},{'keychain-access-groups':['other']},{'com.apple.developer.team-identifier':'X'}]:
            with self.assertRaises(ValueError):identity(self.info,{**self.rights,**extra},self.profile,self.opts,self.now)
    def test_profile_failures(self):
        for extra in [dict(Name='other'),dict(ProvisionedDevices=[]),dict(ProvisionsAllDevices=True),dict(ExpirationDate=self.now),dict(Entitlements={**self.rights,'beta-reports-active':False})]:
            with self.assertRaises(ValueError):identity(self.info,self.rights,{**self.profile,**extra},self.opts,self.now)
if __name__=='__main__':unittest.main()
