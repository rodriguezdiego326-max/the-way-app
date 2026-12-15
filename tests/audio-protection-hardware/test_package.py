import tempfile,unittest,plistlib,hashlib,json
from pathlib import Path
from unittest.mock import patch
import prepare_project as p
import verify_package as v

class PackageTests(unittest.TestCase):
    def setUp(self):
        self.t=tempfile.TemporaryDirectory()
        self.d=Path(self.t.name)
        self.cache=self.d/"cache.swift";self.cache.write_text("cache")
        self.harness=self.d/"harness.swift";self.harness.write_text("SOURCE_COMMIT_PLACEHOLDER CACHE_SHA_PLACEHOLDER FIXTURE_SHA_PLACEHOLDER")
        self.audio=self.d/"generated.m4a";self.audio.write_bytes(b"a"*2048)
    def tearDown(self): self.t.cleanup()
    def test_project_generation(self):
        with patch.object(p,"CACHE_SHA",p.sha(self.cache)),patch.object(p,"HARNESS_SHA",p.sha(self.harness)),patch.object(p,"png_icon",lambda path:path.write_bytes(b"test icon")):
            r=p.prepare(self.d/"project","a"*40,self.cache,self.harness,self.audio)
        out=self.d/"project"
        self.assertEqual((out/"OriginalAudioExportCache.swift").read_bytes(),self.cache.read_bytes())
        self.assertEqual(r["fixtureSha256"],p.sha(self.audio))
        self.assertEqual((out/"generated.m4a").read_bytes(),self.audio.read_bytes())
        self.assertIn("CODE_SIGNING_ALLOWED = NO",p.PROJECT)
        self.assertIn("org.solapath.fixture.audioprotection",p.PROJECT)
        self.assertNotIn("com.rfgforge.solapath.staging",p.PROJECT)
        self.assertFalse(any(x.suffix==".entitlements" for x in out.rglob("*")))
    def test_source_hash_mismatch(self):
        with self.assertRaises(AssertionError):
            p.prepare(self.d/"project","a"*40,self.cache,self.harness,self.audio)
        self.assertFalse((self.d/"project").exists())
    def test_existing_paths_refused(self):
        out=self.d/"existing";out.mkdir()
        with patch.object(p,"CACHE_SHA",p.sha(self.cache)),patch.object(p,"HARNESS_SHA",p.sha(self.harness)):
            with self.assertRaises(AssertionError):p.prepare(out,"a"*40,self.cache,self.harness,self.audio)
    def product(self):
        app=self.d/"HardwareProtectionFixture.app";app.mkdir()
        info=dict(CFBundleIdentifier=p.BUNDLE,CFBundleExecutable="HardwareProtectionFixture",CFBundlePackageType="APPL",
                  CFBundleVersion="1",MinimumOSVersion="17.0",UIDeviceFamily=[1])
        (app/"Info.plist").write_bytes(plistlib.dumps(info))
        (app/"generated.m4a").write_bytes(self.audio.read_bytes())
        (app/"Assets.car").write_bytes(b"asset")
        (app/"HardwareProtectionFixture").write_bytes(b"x"*2048)
        manifest=dict(bundleId=p.BUNDLE,shippingCacheSha256=p.CACHE_SHA,fixtureSha256=p.sha(self.audio))
        return app,info,manifest
    def test_unsigned_receipt_not_physical(self):
        app,_,manifest=self.product()
        r=v.verify(app,manifest)
        self.assertTrue(r["unsignedApplicationPackageVerified"])
        for k in ("physicalQualification","lockEnforcementVerified","shareVerified","releaseReady"):self.assertIs(r[k],False)
    def test_wrong_bundle_and_permissions_rejected(self):
        app,info,manifest=self.product()
        for k,val in (("CFBundleIdentifier","com.rfgforge.solapath.staging"),("NSMicrophoneUsageDescription","unexpected"),("UIFileSharingEnabled",True)):
            changed=dict(info);changed[k]=val;(app/"Info.plist").write_bytes(plistlib.dumps(changed))
            with self.assertRaises(AssertionError):v.verify(app,manifest)
    def test_signatures_and_wrong_audio_rejected(self):
        app,_,manifest=self.product()
        sign=app/"_CodeSignature";sign.mkdir()
        with self.assertRaises(AssertionError):v.verify(app,manifest)
        sign.rmdir()
        (app/"generated.m4a").write_bytes(b"wrong")
        with self.assertRaises(AssertionError):v.verify(app,manifest)

if __name__=="__main__":unittest.main()
