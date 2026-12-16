"""Reject wrong or signed packages before emitting qualification evidence."""
from contextlib import redirect_stdout
import importlib.util
import io
import json
import os
from pathlib import Path
import plistlib
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('native_compile_verifier', Path(__file__).with_name('verify.py'))
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)


class VerificationBoundaryTests(unittest.TestCase):
    def setUp(self):
        self.old_cwd = Path.cwd()
        self.directory = tempfile.TemporaryDirectory()
        os.chdir(self.directory.name)
        self.app = Path('App.app')
        (self.app / 'public').mkdir(parents=True)
        (self.app / 'public/index.html').write_text('synthetic web fixture')
        (self.app / 'App').write_bytes(b'synthetic executable')
        self.info = {'CFBundleIdentifier': 'com.rfgforge.solapath.staging',
                     'CFBundleSupportedPlatforms': ['iPhoneSimulator'], 'CFBundleExecutable': 'App'}
        self.config = {'appId': 'com.rfgforge.solapath.staging',
                       'packageClassList': ['SermonRecorderPlugin', 'AppleSubscriptionsPlugin']}
        self.write_info()
        self.write_config()
        self.output = Path('out/sermon-app-native')
        self.output.mkdir(parents=True)
        record = {'sourceCommit': 'synthetic-source', 'applicationTree': 'synthetic-app-tree',
                  'pluginTree': 'synthetic-native-tree', 'webFiles': verifier.manifest(self.app / 'public')}
        (self.output / 'prepared.json').write_text(json.dumps(record))

    def tearDown(self):
        os.chdir(self.old_cwd)
        self.directory.cleanup()

    def write_info(self):
        (self.app / 'Info.plist').write_bytes(plistlib.dumps(self.info))

    def write_config(self):
        (self.app / 'capacitor.config.json').write_text(json.dumps(self.config))

    def run_verifier(self, source='synthetic-source', changed='', device=None, sdk27=False):
        xcode = 'Xcode 27.2\nBuild version 27B52' if sdk27 else 'Xcode 26.3\nBuild version 17C529'
        def git(*args):
            return changed if args[0] == 'diff' else source
        def command(args, **kwargs):
            return 'arm64\n' if args[:3] == ['xcrun', 'lipo', '-archs'] else xcode + '\n'
        argv = ['verify.py', 'verify', str(self.app)] if device is None else [
            'verify.py', 'verify-dual-sdk27' if sdk27 else 'verify-dual', str(self.app), str(device)]
        with patch.object(verifier, 'git', side_effect=git), \
             patch.object(verifier.subprocess, 'check_output', side_effect=command), \
             patch.object(verifier.sys, 'argv', argv), \
             redirect_stdout(io.StringIO()):
            verifier.main()

    def assert_rejected(self, message, **kwargs):
        with self.assertRaisesRegex(RuntimeError, message):
            self.run_verifier(**kwargs)
        self.assertFalse((self.output / 'verification.json').exists())

    def test_valid_unsigned_package_emits_limited_compilation_evidence(self):
        self.run_verifier()
        evidence = json.loads((self.output / 'verification.json').read_text())
        self.assertEqual(evidence['status'], 'unsigned_full_app_compile_pass')
        self.assertFalse(evidence['applicationLaunched'])
        self.assertFalse(evidence['physicalIPhonePass'])
        self.assertFalse(evidence['appleUpload'])

    def test_source_commit_change_is_rejected(self):
        self.assert_rejected('Source changed', source='different-source')

    def test_modified_application_is_rejected(self):
        self.assert_rejected('source was modified', changed='src/app.tsx')

    def test_wrong_bundle_is_rejected(self):
        self.info['CFBundleIdentifier'] = 'com.rfgforge.solapath'
        self.write_info()
        self.assert_rejected('Incorrect simulator bundle')

    def test_device_archive_is_rejected(self):
        self.info['CFBundleSupportedPlatforms'] = ['iPhoneOS']
        self.write_info()
        self.assert_rejected('Must be a simulator')

    def test_provisioned_archive_is_rejected(self):
        (self.app / 'embedded.mobileprovision').write_bytes(b'fixture')
        self.assert_rejected('provisioned package')

    def test_signed_archive_is_rejected(self):
        (self.app / '_CodeSignature').mkdir()
        self.assert_rejected('signed application')

    def test_modified_web_payload_is_rejected(self):
        (self.app / 'public/index.html').write_text('changed')
        self.assert_rejected('web payload mismatch')

    def test_missing_web_payload_is_rejected(self):
        (self.app / 'public/index.html').unlink()
        self.assert_rejected('web payload mismatch')

    def test_remote_runtime_origin_is_rejected(self):
        self.config['server'] = {'url': 'https://unexpected.invalid'}
        self.write_config()
        self.assert_rejected('runtime origin')

    def test_missing_native_plugin_is_rejected(self):
        self.config['packageClassList'].remove('SermonRecorderPlugin')
        self.write_config()
        self.assert_rejected('native plugins missing')

    def make_dual_packages(self, sdk='26.2'):
        self.info.update(DTPlatformName='iphonesimulator', DTSDKName='iphonesimulator' + sdk, MinimumOSVersion='15.0')
        self.write_info()
        device = Path('Device.app')
        (device / 'public').mkdir(parents=True)
        (device / 'public/index.html').write_bytes((self.app / 'public/index.html').read_bytes())
        (device / 'capacitor.config.json').write_bytes((self.app / 'capacitor.config.json').read_bytes())
        (device / 'App').write_bytes(b'different synthetic executable')
        info = {**self.info, 'CFBundleSupportedPlatforms': ['iPhoneOS'],
                'DTPlatformName': 'iphoneos', 'DTSDKName': 'iphoneos' + sdk}
        (device / 'Info.plist').write_bytes(plistlib.dumps(info))
        return device

    def test_dual_verification_requires_both_distinct_unsigned_targets(self):
        device = self.make_dual_packages()
        self.run_verifier(device=device)
        record = json.loads((self.output / 'verification.json').read_text())
        self.assertEqual(record['targets']['device']['platform'], 'iPhoneOS')
        self.assertEqual(record['targets']['simulator']['platform'], 'iPhoneSimulator')
        self.assertFalse(record['physicalIPhonePass'])

    def test_sdk27_keeps_ios15_minimum_and_verifies_both_sdks(self):
        device = self.make_dual_packages('27.2')
        self.run_verifier(device=device, sdk27=True)
        record = json.loads((self.output / 'verification.json').read_text())
        self.assertEqual(record['targets']['device']['sdk'], 'iphoneos27.2')
        self.assertEqual(record['targets']['simulator']['sdk'], 'iphonesimulator27.2')
        self.assertFalse(record['appleUpload'])

    def test_sdk27_rejects_legacy_sdk_and_changed_deployment_target(self):
        legacy = self.make_dual_packages()
        self.assert_rejected('Unexpected native SDK', device=legacy, sdk27=True)
        for app, platform in [(self.app, 'iphonesimulator'), (legacy, 'iphoneos')]:
            path = app / 'Info.plist'
            info = plistlib.loads(path.read_bytes())
            info.update(DTSDKName=platform + '27.2', MinimumOSVersion='16.0')
            path.write_bytes(plistlib.dumps(info))
        self.assert_rejected('Unexpected minimum iOS target', device=legacy, sdk27=True)

    def test_wrong_device_sdk_cannot_publish_partial_success(self):
        device = self.make_dual_packages()
        info = plistlib.loads((device / 'Info.plist').read_bytes())
        info['DTSDKName'] = 'iphoneos27.0'
        (device / 'Info.plist').write_bytes(plistlib.dumps(info))
        self.assert_rejected('Unexpected native SDK', device=device)

    def test_signed_device_cannot_publish_partial_success(self):
        device = self.make_dual_packages()
        (device / '_CodeSignature').mkdir()
        self.assert_rejected('signed application', device=device)


if __name__ == '__main__':
    unittest.main()
