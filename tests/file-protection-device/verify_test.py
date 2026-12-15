import copy,importlib.util,json,plistlib,tempfile,unittest
from pathlib import Path

spec=importlib.util.spec_from_file_location('verification',Path(__file__).with_name('verify.py'))
v=importlib.util.module_from_spec(spec);spec.loader.exec_module(v)

class ReceiptBoundaries(unittest.TestCase):
    def setUp(self):
        self.p={'sourceCommit':'a'*40,'shippingSourceSha256':'b'*64,'fixtures':[
            {'lang':lang,'hash':digest*64,'seconds':390.0,'size':12345} for lang,digest in [('en','c'),('es','d')]]}
        self.r={'schemaVersion':1,'sourceCommit':self.p['sourceCommit'],'shippingSourceSha256':self.p['shippingSourceSha256'],
            'simulator':True,'status':'DEVICE_REQUIRED','stage':'deviceRequired','failure':'simulator_missing_protection_attribute',
            'deviceQualified':False,'releaseReady':False,'realProviderCalls':0,'checks':{},'buildNumber':1,
            'fixtures':[dict(lang=f['lang'],sha256=f['hash'],seconds=f['seconds'],size=f['size']) for f in self.p['fixtures']]}
    def test_expected_negative_control(self): v.verify_simulator(self.r,self.p)
    def test_reject_wrong_source(self):
        self.r['sourceCommit']='f'*40
        with self.assertRaises(ValueError):v.verify_simulator(self.r,self.p)
    def test_reject_modified_shipping(self):
        self.r['shippingSourceSha256']='e'*64
        with self.assertRaises(ValueError):v.verify_simulator(self.r,self.p)
    def test_reject_hardware_claim(self):
        for key,value in [('simulator',False),('deviceQualified',True),('releaseReady',True),('status','PASS'),('stage','passed')]:
            r=copy.deepcopy(self.r);r[key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):v.verify_simulator(r,self.p)
    def test_reject_arbitrary_failure(self):
        for failure in ['verification_incomplete:NSCocoaErrorDomain:513','missing_sample','']:
            r=copy.deepcopy(self.r);r['failure']=failure
            with self.subTest(failure=failure),self.assertRaises(ValueError):v.verify_simulator(r,self.p)
    def test_reject_provider_or_progress(self):
        for key,value in [('realProviderCalls',1),('checks',{'rootComplete':True}),('buildNumber',342)]:
            r=copy.deepcopy(self.r);r[key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):v.verify_simulator(r,self.p)
    def test_reject_missing_changed_reordered_fixtures(self):
        variants=[[],list(reversed(self.r['fixtures'])),[dict(self.r['fixtures'][0],sha256='0'*64),self.r['fixtures'][1]]]
        for fixtures in variants:
            r=copy.deepcopy(self.r);r['fixtures']=fixtures
            with self.subTest(fixtures=fixtures),self.assertRaises(ValueError):v.verify_simulator(r,self.p)

class BundleBoundaries(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.app=Path(self.temp.name)/'App.app';(self.app/'public').mkdir(parents=True)
        (self.app/'public/index.html').write_text('offline diagnostic')
        (self.app/'capacitor.config.json').write_text(json.dumps({'packageClassList':['SermonRecorderPlugin']}))
        self.info={'CFBundleIdentifier':'com.rfgforge.solapath.staging','DTPlatformName':'iphoneos','CFBundleVersion':'1'}
        self.p={'resourceSha256':{'index.html':v.sha(self.app/'public/index.html')}}
        self.write()
    def write(self): (self.app/'Info.plist').write_bytes(plistlib.dumps(self.info))
    def check(self):v.verify_bundle(self.app,'iphoneos',self.p)
    def test_unsigned_resource_match(self):self.check()
    def test_reject_wrong_platform(self):
        with self.assertRaises(ValueError):v.verify_bundle(self.app,'iphonesimulator',self.p)
    def test_reject_production(self):
        self.info['CFBundleIdentifier']='com.rfgforge.solapath';self.write()
        with self.assertRaises(ValueError):self.check()
    def test_reject_unreviewed_capabilities(self):
        for key in ['NSMicrophoneUsageDescription','UIBackgroundModes','UIFileSharingEnabled','NSAppTransportSecurity']:
            self.info[key]='extra';self.write()
            with self.subTest(key=key),self.assertRaises(ValueError):self.check()
            del self.info[key]
    def test_reject_signed_input(self):
        (self.app/'embedded.mobileprovision').write_text('unexpected')
        with self.assertRaises(ValueError):self.check()
    def test_reject_modified_resource(self):
        (self.app/'public/index.html').write_text('changed')
        with self.assertRaises(ValueError):self.check()
    def test_reject_extra_resource(self):
        (self.app/'public/remote.js').write_text('unexpected')
        with self.assertRaises(ValueError):self.check()
    def test_reject_native_plugin_or_server(self):
        for config in [{'packageClassList':['SermonRecorderPlugin','AppPlugin']},{'packageClassList':['SermonRecorderPlugin'],'server':{'url':'https://example.test'}}]:
            (self.app/'capacitor.config.json').write_text(json.dumps(config))
            with self.subTest(config=config),self.assertRaises(ValueError):self.check()

if __name__=='__main__':unittest.main()
