import hashlib,tempfile,unittest,plistlib
import verify_creation_candidate_package as v
from pathlib import Path
import prepare_creation_candidate_project as c
import prepare_project as p
BASE=Path(__file__).parent
class CreationCandidateChecks(unittest.TestCase):
    def test_pinned_candidate_source_and_original(self):
        self.assertEqual(p.sha(BASE/"OriginalAudioExportCacheCreationCandidate.swift"),c.CANDIDATE_SHA)
        self.assertEqual(p.sha(BASE/"ProtectionFixtureCreationCandidate.swift"),c.HARNESS_SHA)
        shipping=BASE.parents[1]/"plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift"
        self.assertEqual(p.sha(shipping),c.ORIGINAL_SHA)
    def test_exact_generator_and_candidate_scope(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);audio=root/"sample.m4a";audio.write_bytes(bytes(2048))
            result=c.prepare(root/"project","a"*40,BASE/"OriginalAudioExportCacheCreationCandidate.swift",BASE/"ProtectionFixtureCreationCandidate.swift",audio)
            self.assertTrue(result["candidateOnly"]);self.assertTrue(result["creationProtectedFileCandidate"]);self.assertFalse(result["directoryProtectionClaimed"]);self.assertFalse(result["shippingCacheByteIdenticalInCandidateBinary"])
            self.assertNotIn("shippingCacheSha256",result)
            self.assertEqual(p.sha(root/"project/OriginalAudioExportCache.swift"),c.CANDIDATE_SHA)
            self.assertIn(c.CANDIDATE_SHA,(root/"project/ProtectionFixture.swift").read_text())
    def test_wrong_candidate_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);audio=root/"sample";audio.write_bytes(bytes(2048));bad=root/"bad.swift";bad.write_text("invalid")
            with self.assertRaises(AssertionError):
                c.prepare(root/"project","a"*40,bad,BASE/"ProtectionFixtureCreationCandidate.swift",audio)
            self.assertFalse((root/"project").exists())
    def test_no_assertion_or_lock_workflow_removed(self):
        h=(BASE/"ProtectionFixtureCreationCandidate.swift").read_text()
        for text in ["fresh read succeeded while protected data was unavailable","try cache.cleanupAbandoned()","try require(record.initialProcessNonce != nonce && record.initialProcessID != processID)","try require(try digest(control) == fixtureSHA256)","try require(try directoryTypeAndExcluded(root))","try require(try fileCompleteAndExcluded(output))","realProviderCalls: 0","try require(!fm.fileExists(atPath: base.path))"]:
            self.assertIn(text,h)

    def test_unsigned_receipt_rejects_non_candidate_and_unbound_binary(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);audio=root/"sample.m4a";audio.write_bytes(bytes(2048))
            m=c.prepare(root/"project","a"*40,BASE/"OriginalAudioExportCacheCreationCandidate.swift",BASE/"ProtectionFixtureCreationCandidate.swift",audio)
            app=root/"Fixture.app";app.mkdir()
            info={"CFBundleIdentifier":p.BUNDLE,"CFBundleExecutable":"HardwareProtectionFixture","CFBundlePackageType":"APPL","CFBundleVersion":"1","MinimumOSVersion":"17.0","UIDeviceFamily":[1]}
            (app/"Info.plist").write_bytes(plistlib.dumps(info))
            (app/"generated.m4a").write_bytes(audio.read_bytes());(app/"Assets.car").write_bytes(b"synthetic")
            binary=app/"HardwareProtectionFixture"
            binary.write_bytes(bytes(2048)+b"".join(m[k].encode() for k in ["sourceCommit","candidateCacheSha256","fixtureSha256"]))
            r=v.verify(app,m);self.assertTrue(r["candidateOnly"]);self.assertFalse(r["physicalQualification"]);self.assertFalse(r["releaseReady"])
            for change in [{"candidateOnly":False},{"creationProtectedFileCandidate":False},{"directoryProtectionClaimed":True},{"candidateCacheSha256":"bad"},{"shippingCacheByteIdenticalInCandidateBinary":True}]:
                with self.assertRaises(AssertionError):v.verify(app,{**m,**change})
            binary.write_bytes(bytes(2048))
            with self.assertRaises(AssertionError):v.verify(app,m)

    def test_existing_missing_error_helper_preserved(self):
        original=(BASE.parents[1]/"plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift").read_text()
        expected=original[original.index("    private func missing(_ error: Error) -> Bool {"):original.index("    private func valid(_ token: String) -> Bool {")]
        actual=(BASE/"OriginalAudioExportCacheCreationCandidate.swift").read_text()
        self.assertEqual(actual.count(expected),1)
    def test_creation_before_sensitive_bytes_and_verified_after_close(self):
        code=(BASE/"OriginalAudioExportCacheCreationCandidate.swift").read_text()
        body=code[code.index("    func prepare("):]
        operations=["try Self.verifyDirectoryAndExclusion(root)","try Data([0]).write(to: output, options: [.withoutOverwriting, .completeFileProtection])","try Self.verifyFileCompleteProtection(output)","try excludeFromBackup(output)","try Self.verifyFileAndExclusion(output)","let input = try FileHandle(forReadingFrom: source)","try writer.truncate(atOffset: 0)","try writer.write(contentsOf: bytes)","try writer.synchronize()","try writer.close()"]
        indices=[body.index(op) for op in operations]
        self.assertEqual(indices,sorted(indices))
        self.assertGreater(body.rindex("try Self.verifyFileAndExclusion(output)"),body.index("try writer.close()"))
        self.assertNotIn("setAttributes",code)
        self.assertNotIn(".atomic",body)
        self.assertIn("result[.systemFileNumber] as? NSNumber == outputInode",body)
        self.assertIn("result[.systemNumber] as? NSNumber == outputDevice",body)
        self.assertIn("return isCompleteProtection(legacy) && urlComplete == true",code)
    def test_directory_claim_absent_and_receipt_requires_file_and_lock(self):
        h=(BASE/"ProtectionFixtureCreationCandidate.swift").read_text()
        self.assertNotIn("directoryCompleteAndExcluded",h)
        self.assertIn("directoryProtectionNotClaimed: true",h)
        self.assertIn("record.directoryProtectionNotClaimed && record.copyCompleteAndExcluded",h)
        self.assertIn("record.protectedDataUnavailableObserved && record.freshOpenDeniedWhileUnavailable",h)
        self.assertIn("permissionDenied(error)",h)
        self.assertIn("guard type == receiverType, completed, shareVerified",h)
