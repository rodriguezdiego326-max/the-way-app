import unittest
from runpy import run_path
from pathlib import Path
m=run_path(str(Path(__file__).with_name('native-signed-review.py')))
class NativeSignedReviewTests(unittest.TestCase):
    def setUp(self):
        self.r=dict(status='STAGING_OWNER_READ_ONLY_PREFLIGHT',app=m['APP'],group=m['GROUP'],bundle=m['BUNDLE'],ownerCount=1,automaticDistribution=False,marketingVersion='0.3.1',readOnly=True,upload=False,assignment=False,sourceCommit='a'*40,inventoryDigest='b'*64,highest=355,proposedBuild=364)
        self.i=dict(CFBundleIdentifier=m['BUNDLE'],CFBundleDisplayName='SOLAPATH Staging',CFBundleVersion='364',CFBundleShortVersionString='0.3.1',CFBundleSupportedPlatforms=['iPhoneOS'],DTSDKName='iphoneos27.2',MinimumOSVersion='15.0')
    def test_exact_live_number(self):
        self.assertEqual(m['receipt_number'](self.r,'a'*40),364)
        self.r.update(highest=369,proposedBuild=370)
        with self.assertRaises(ValueError): m['receipt_number'](self.r,'a'*40)
    def test_wrong_number_audience_and_source(self):
        for change in (dict(proposedBuild=355),dict(ownerCount=2),dict(automaticDistribution=True),dict(sourceCommit='c'*40),dict(bundle='com.rfgforge.solapath'),dict(upload=True),dict(highest=True)):
            with self.assertRaises(ValueError): m['receipt_number']({**self.r,**change},'a'*40)
    def test_signed_native_identity_and_all_flags(self):
        m['check_info'](self.i,364)
        for key,val in (('CFBundleVersion','365'),('CFBundleURLTypes',[{}]),('DTSDKName','iphoneos26.2'),('SolapathInternalCheckoutDiagnostic',True),('SolapathProductionCheckout',True),('SolapathStagingFamilySandboxCheckout',True),('SolapathCustomerSandboxOnly',True)):
            with self.assertRaises(ValueError):m['check_info']({**self.i,key:val},364)
    def test_export_build_mutation_denial(self):
        m['check_options']({'manageAppVersionAndBuildNumber':False},{'check_export':lambda opts:None})
        with self.assertRaises(ValueError):m['check_options']({'manageAppVersionAndBuildNumber':True},{'check_export':lambda opts:None})
if __name__=='__main__':unittest.main()
