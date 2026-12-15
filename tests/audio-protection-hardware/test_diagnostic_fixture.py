import hashlib, pathlib, tempfile, unittest, plistlib
from unittest.mock import patch
import diagnostic_cache as c, prepare_diagnostic_project as d, prepare_project as p, verify_diagnostic_package as v
from verify_receipt import validate
from test_gate import example, SOURCE, CACHE, FIXTURE

ROOT=pathlib.Path(__file__).resolve().parents[2]
CACHE_FILE=ROOT/"plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift"
HARNESS=pathlib.Path(__file__).with_name("ProtectionFixtureDiagnostics.swift")

class DiagnosticTests(unittest.TestCase):
    def test_transform_reversible_and_shipping_unchanged(self):
        original=CACHE_FILE.read_bytes(); prepared=c.transform(original)
        self.assertEqual(c.sha(original),c.CACHE_SHA)
        self.assertEqual(c.sha(prepared),d.TRACE_SHA)
        self.assertNotEqual(original,prepared)
        self.assertEqual(c.reverse(prepared),original)
        self.assertEqual(CACHE_FILE.read_bytes(),original)
    def test_altered_source_refuses(self):
        with self.assertRaises(AssertionError): c.transform(CACHE_FILE.read_bytes()+b"\n")
    def test_trace_strict_protection_and_fail_closed(self):
        s=c.transform(CACHE_FILE.read_bytes()).decode()
        for x in ('guard Self.isCompleteProtection(attributes[.protectionKey]) else { throw CocoaError(.fileWriteNoPermission) }','guard observedBackup == true else { throw CocoaError(.fileWriteNoPermission) }','try Data().write(to: output, options: .withoutOverwriting)','guard copied <= size, copied <= maximum','fixtureDiagnosticFirstPhase = fixtureDiagnosticPhase','try remove(token)','throw error'):
            self.assertIn(x,s)
        self.assertNotIn("localizedDescription",s)
        self.assertNotIn("userInfo",s)
    def test_diagnostic_harness_keeps_original_checks(self):
        s=HARNESS.read_text()
        for x in ('try require(UIApplication.shared.isProtectedDataAvailable)','try require(!fm.fileExists(atPath: base.path))','try require(try digest(sample) == fixtureSHA256)','try require(prepared.url == output)','guard OriginalAudioExportCache.isCompleteProtection(attributes[.protectionKey]) else { return false }','return excluded','try cache.cleanupAbandoned()','try require(record.initialProcessNonce != nonce && record.initialProcessID != processID)','try require(!fm.fileExists(atPath: output.path))','diagnosticOnly: true','Diagnostic fixture checks passed (instrumented cache only)'):
            self.assertIn(x,s)
        self.assertNotIn('error.localizedDescription',s)
        self.assertNotIn('removeItem(at: base',s)
        self.assertEqual(p.sha(HARNESS),d.HARNESS_SHA)
    def test_original_physical_verifier_rejects_diagnostic(self):
        r=example(); r.update(diagnosticOnly=True,diagnosticCacheSHA256=d.TRACE_SHA)
        self.assertFalse(validate(r,SOURCE,CACHE,FIXTURE))
    def test_project_binds_exact_trace_and_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp);audio=root/"audio.m4a";audio.write_bytes(b"x"*2048)
            out=root/"project"
            with patch.object(p,"png_icon",lambda path:path.write_bytes(b"icon")):
                result=d.prepare(out,"a"*40,CACHE_FILE,HARNESS,audio)
            self.assertIs(result["diagnosticOnly"],True);self.assertIs(result["shippingCacheByteIdenticalInDiagnosticBinary"],False)
            self.assertEqual(c.sha((out/"OriginalAudioExportCache.swift").read_bytes()),d.TRACE_SHA)
            self.assertEqual(p.sha(out/"ProtectionFixture.swift"),result["generatedHarnessSha256"])
            self.assertNotIn("PLACEHOLDER",(out/"ProtectionFixture.swift").read_text())
            app=root/"HardwareProtectionFixture.app";app.mkdir()
            (app/"Info.plist").write_bytes(plistlib.dumps(dict(CFBundleIdentifier=p.BUNDLE,CFBundleExecutable="HardwareProtectionFixture",CFBundlePackageType="APPL",CFBundleVersion="1",MinimumOSVersion="17.0",UIDeviceFamily=[1])))
            (app/"generated.m4a").write_bytes(audio.read_bytes()); (app/"Assets.car").write_bytes(b"asset")
            binary=app/"HardwareProtectionFixture"; binary.write_bytes(b"x"*2048+b" ".join(result[k].encode() for k in ("sourceCommit","shippingCacheSha256","fixtureSha256","diagnosticCacheSha256")))
            self.assertFalse(v.verify_diagnostic(app,result)["physicalQualification"])
            for key,val in (("diagnosticOnly",False),("shippingCacheByteIdenticalInDiagnosticBinary",True),("diagnosticCacheSha256","0"*64)):
                with self.assertRaises(AssertionError):v.verify_diagnostic(app,{**result,key:val})
            binary.write_bytes(b"x"*2048)
            with self.assertRaises(AssertionError):v.verify_diagnostic(app,result)

if __name__=="__main__": unittest.main()
