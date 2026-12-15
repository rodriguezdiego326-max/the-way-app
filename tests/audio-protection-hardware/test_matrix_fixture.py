import hashlib,json,plistlib,tempfile,unittest
from pathlib import Path
import prepare_project as original
import prepare_matrix_project as p
import verify_matrix_package as v
ROOT=Path(__file__).parent
class MatrixTests(unittest.TestCase):
 def setUp(self):
    self.temp=tempfile.TemporaryDirectory();self.d=Path(self.temp.name);self.a=self.d/"generated.m4a";self.a.write_bytes(b"synthetic"*200)
    self.engine=ROOT/"ProtectionMatrixEngine.swift";self.harness=ROOT/"ProtectionMatrixFixture.swift";self.source="a"*40
 def tearDown(self):self.temp.cleanup()
 def test_exact_7_named_rows_and_distinct_paths(self):
    s=self.engine.read_text()
    for name in ["D0","D1","D2","F0","F1","F2","F3"]:self.assertEqual(s.count('("'+name+'",'),1)
    for forbidden in ["removeItem(","contentsOfDirectory(","URLSession","AVAudioRecorder","UIActivityViewController","noFileProtection"]:
       self.assertNotIn(forbidden,s+self.harness.read_text())
    self.assertIn("ProtectionMatrix-",self.harness.read_text());self.assertIn("NOT a hardware PASS",self.harness.read_text());self.assertIn("withoutOverwriting",s)
 def test_project_contains_matrix_engine_not_shipping_code(self):
    out=self.d/"project";m=p.prepare(out,self.source,self.engine,self.harness,self.a)
    self.assertFalse((out/"OriginalAudioExportCache.swift").exists()); self.assertEqual(p.ENGINE_SHA,original.sha(out/"ProtectionMatrixEngine.swift"))
    project=(out/"HardwareProtectionFixture.xcodeproj/project.pbxproj").read_text()
    self.assertIn("ProtectionMatrixEngine.swift",project);self.assertNotIn("OriginalAudioExportCache.swift",project)
    self.assertIn("CODE_SIGNING_ALLOWED = NO;",project);self.assertFalse(m["shippingCacheCompiled"]);self.assertTrue(m["diagnosticOnly"])
    self.assertFalse(set(plistlib.loads((out/"Info.plist").read_bytes())).intersection({"NSMicrophoneUsageDescription","UIFileSharingEnabled","NSAppTransportSecurity","CFBundleURLTypes","UIBackgroundModes"}))
 def test_view_decomposition_keeps_exact_diagnostic_run(self):
    content=self.harness.read_text()
    for name in ["content","header","runButton","results","footer"]:self.assertIn("private var "+name+": some View",content)
    run=content[content.index("    private func run()"):]
    self.assertEqual(hashlib.sha256(run.encode()).hexdigest(),"b81dce96b60e38488ecff105997637a6a7da6ce6627457ce7dd6eda307076f81")
 def test_wrong_engine_harness_rejected(self):
    bad=self.d/"bad";bad.write_text("changed")
    for e,h in [(bad,self.harness),(self.engine,bad)]:
       self.assertRaises(AssertionError,p.prepare,self.d/"project",self.source,e,h,self.a)
 def test_existing_project_refused(self):
    out=self.d/"existing";out.mkdir();self.assertRaises(AssertionError,p.prepare,out,self.source,self.engine,self.harness,self.a)
 def test_classification_only_receipt(self):
    out=self.d/"project";m=p.prepare(out,self.source,self.engine,self.harness,self.a)
    app=self.d/"test.app";app.mkdir()
    (app/"Info.plist").write_bytes(plistlib.dumps({"CFBundleIdentifier":original.BUNDLE,"CFBundleExecutable":"HardwareProtectionFixture","CFBundlePackageType":"APPL","CFBundleVersion":"1","MinimumOSVersion":"17.0","UIDeviceFamily":[1]}))
    (app/"generated.m4a").write_bytes(self.a.read_bytes());(app/"Assets.car").write_bytes(b"mock")
    (app/"HardwareProtectionFixture").write_bytes((m["sourceCommit"][:12]+m["matrixEngineSha256"][:12]+m["fixtureSha256"]).encode()+b"x"*1024)
    receipt=v.verify(app,m);self.assertEqual(receipt["matrixObservationCount"],0);self.assertFalse(receipt["hardwareMetadataObserved"]);self.assertFalse(receipt["physicalQualification"]);self.assertFalse(receipt["releaseReady"])
    for key in ["diagnosticOnly","shippingCacheCompiled","matrixEngineSha256","matrixHarnessSha256","priorShippingCacheSha256"]:
      self.assertRaises(AssertionError,v.verify,app,{**m,key:"changed"})
