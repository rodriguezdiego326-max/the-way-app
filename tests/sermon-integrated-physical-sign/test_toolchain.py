"""Offline stubs verify that the signing guard fails closed on toolchain drift."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

GUARD = Path(__file__).resolve().with_name('verify-toolchain.sh')

class ToolchainTest(unittest.TestCase):
    def run_guard(self, version='26.3', build='17C529', device='26.2', simulator='26.2'):
        with tempfile.TemporaryDirectory() as temp:
            p = Path(temp)
            (p/'xcodebuild').write_text('#!/bin/sh\nprintf "Xcode %s\\nBuild version %s\\n" "$MOCK_XCODE" "$MOCK_BUILD"\n')
            (p/'xcrun').write_text('#!/bin/sh\ncase "$2" in iphoneos) echo "$MOCK_DEVICE";; iphonesimulator) echo "$MOCK_SIMULATOR";; *) exit 2;; esac\n')
            for f in p.iterdir(): f.chmod(0o700)
            return subprocess.run(['bash',str(GUARD)], env={**os.environ,'PATH':str(p)+':'+os.environ['PATH'],'MOCK_XCODE':version,'MOCK_BUILD':build,'MOCK_DEVICE':device,'MOCK_SIMULATOR':simulator},text=True,capture_output=True)
    def test_exact_passes(self):
        r=self.run_guard(); self.assertEqual(r.returncode,0,r.stderr);self.assertIn('Exact reviewed native toolchain verified.',r.stdout)
    def test_observed_xcode_27_2_refused(self):
        r=self.run_guard('27.2','27B52');self.assertNotEqual(r.returncode,0);self.assertIn('STOPPED',r.stderr);self.assertIn('Xcode 27.2',r.stdout)
    def test_wrong_build_refused(self):
        self.assertNotEqual(self.run_guard(build='other').returncode,0)
    def test_wrong_device_sdk_refused(self):
        self.assertNotEqual(self.run_guard(device='26.3').returncode,0)
    def test_wrong_simulator_sdk_refused(self):
        self.assertNotEqual(self.run_guard(simulator='26.3').returncode,0)
