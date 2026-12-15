import hashlib,tempfile,unittest,plistlib
import verify_candidate_package as v
from pathlib import Path
import prepare_candidate_project as c
import prepare_project as p
BASE=Path(__file__).parent
class CandidateChecks(unittest.TestCase):
    def test_pinned_candidate_source_and_original(self):
        self.assertEqual(p.sha(BASE/"OriginalAudioExportCacheCandidate.swift"),c.CANDIDATE_SHA)
        self.assertEqual(p.sha(BASE/"ProtectionFixtureCandidate.swift"),c.HARNESS_SHA)
        shipping=BASE.parents[1]/"plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift"
        self.assertEqual(p.sha(shipping),c.ORIGINAL_SHA)
    def test_exact_generator_and_candidate_scope(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);audio=root/"sample.m4a";audio.write_bytes(bytes(2048))
            result=c.prepare(root/"project","a"*40,BASE/"OriginalAudioExportCacheCandidate.swift",BASE/"ProtectionFixtureCandidate.swift",audio)
            self.assertTrue(result["candidateOnly"]);self.assertFalse(result["shippingCacheByteIdenticalInCandidateBinary"])
            self.assertNotIn("shippingCacheSha256",result)
            self.assertEqual(p.sha(root/"project/OriginalAudioExportCache.swift"),c.CANDIDATE_SHA)
            self.assertIn(c.CANDIDATE_SHA,(root/"project/ProtectionFixture.swift").read_text())
    def test_wrong_candidate_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);audio=root/"sample";audio.write_bytes(bytes(2048));bad=root/"bad.swift";bad.write_text("invalid")
            with self.assertRaises(AssertionError):
                c.prepare(root/"project","a"*40,bad,BASE/"ProtectionFixtureCandidate.swift",audio)
            self.assertFalse((root/"project").exists())
    def test_no_assertion_or_lock_workflow_removed(self):
        h=(BASE/"ProtectionFixtureCandidate.swift").read_text()
        for text in ["fresh read succeeded while protected data was unavailable","try cache.cleanupAbandoned()","try require(record.initialProcessNonce != nonce && record.initialProcessID != processID)","try require(try digest(control) == fixtureSHA256)","try require(try completeAndExcluded(root, .typeDirectory))","try require(try completeAndExcluded(output, .typeRegular))","realProviderCalls: 0","try require(!fm.fileExists(atPath: base.path))"]:
            self.assertIn(text,h)

    def test_unsigned_receipt_rejects_non_candidate_and_unbound_binary(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);audio=root/"sample.m4a";audio.write_bytes(bytes(2048))
            m=c.prepare(root/"project","a"*40,BASE/"OriginalAudioExportCacheCandidate.swift",BASE/"ProtectionFixtureCandidate.swift",audio)
            app=root/"Fixture.app";app.mkdir()
            info={"CFBundleIdentifier":p.BUNDLE,"CFBundleExecutable":"HardwareProtectionFixture","CFBundlePackageType":"APPL","CFBundleVersion":"1","MinimumOSVersion":"17.0","UIDeviceFamily":[1]}
            (app/"Info.plist").write_bytes(plistlib.dumps(info))
            (app/"generated.m4a").write_bytes(audio.read_bytes());(app/"Assets.car").write_bytes(b"synthetic")
            binary=app/"HardwareProtectionFixture"
            binary.write_bytes(bytes(2048)+b"".join(m[k].encode() for k in ["sourceCommit","candidateCacheSha256","fixtureSha256"]))
            r=v.verify(app,m);self.assertTrue(r["candidateOnly"]);self.assertFalse(r["physicalQualification"]);self.assertFalse(r["releaseReady"])
            for change in [{"candidateOnly":False},{"candidateCacheSha256":"bad"},{"shippingCacheByteIdenticalInCandidateBinary":True}]:
                with self.assertRaises(AssertionError):v.verify(app,{**m,**change})
            binary.write_bytes(bytes(2048))
            with self.assertRaises(AssertionError):v.verify(app,m)

    def test_existing_missing_error_helper_preserved(self):
        original=(BASE.parents[1]/"plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift").read_text()
        expected=original[original.index("    private func missing(_ error: Error) -> Bool {"):original.index("    private func valid(_ token: String) -> Bool {")]
        actual=(BASE/"OriginalAudioExportCacheCandidate.swift").read_text()
        self.assertEqual(actual.count(expected),1)
