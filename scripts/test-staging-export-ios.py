"""Offline native regression tests; no signing service or hosted accounts."""
import importlib.util
import json
from pathlib import Path
import plistlib
import shutil
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("export_native", Path(__file__).with_name("verify-staging-export-ios.py"))
native = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native)


class ExportNative(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.app = self.root / "ios/App/App"
        self.app.mkdir(parents=True)
        self.project = self.root / "ios/App/App.xcodeproj/project.pbxproj"
        self.project.parent.mkdir()
        shutil.copyfile(native.ROOT / "ios/App/App.xcodeproj/project.pbxproj", self.project)
        for name in ("Info.plist", "App.entitlements"):
            shutil.copyfile(native.ROOT / "ios/App/App" / name, self.app / name)
        (self.app / "capacitor.config.json").write_text(json.dumps({"appId": native.BUNDLE}))

    def test_replacement_build_number_never_reuses_installed_numbers(self):
        self.assertEqual(native.allocate(285, "1"), 286)
        self.assertEqual(native.allocate(400, "200"), 401)
        self.assertEqual(native.allocate(285, "500"), 500)
        with self.assertRaises(ValueError):
            native.prepare_native(self.root, 285)

    def test_prepare_strips_capabilities_and_adds_bundled_privacy_resource(self):
        native.prepare_native(self.root, 500)
        native.check_resources(self.app)
        info = plistlib.loads((self.app / "Info.plist").read_bytes())
        self.assertEqual(info["CFBundleDisplayName"], "SOLAPATH Staging")
        self.assertFalse(set(info) & native.FORBIDDEN_INFO)
        self.assertEqual(plistlib.loads((self.app / "App.entitlements").read_bytes()), {})
        self.assertEqual(plistlib.loads((self.app / "PrivacyInfo.xcprivacy").read_bytes()), native.PRIVACY)
        project = self.project.read_text()
        self.assertEqual(project.count("PRODUCT_BUNDLE_IDENTIFIER = " + native.BUNDLE + ";"), 2)
        self.assertEqual(project.count("CURRENT_PROJECT_VERSION = 500;"), 2)
        self.assertEqual(project.count("PrivacyInfo.xcprivacy in Resources"), 2)
        self.assertEqual(project.count("A17E00000000000000000002"), 3)
        with self.assertRaises(ValueError):
            native.prepare_native(self.root, 501)

    def test_unexpected_original_rights_or_identity_fail_before_writing(self):
        original = self.project.read_bytes()
        for rights in ({"keychain-access-groups": ["shared"]}, {}, {"aps-environment": "development"}):
            (self.app / "App.entitlements").write_bytes(plistlib.dumps(rights))
            with self.assertRaises(ValueError):
                native.prepare_native(self.root, 500)
            self.assertEqual(self.project.read_bytes(), original)

    def test_privacy_resource_requires_known_project_layout(self):
        project = self.project.read_text()
        for changed in (project.replace("/* Begin PBXBuildFile section */", "changed"),
                        project + "PrivacyInfo.xcprivacy", project + "A17E00000000000000000002"):
            with self.assertRaises(ValueError):
                native.privacy_resource(changed)

    def test_signed_resources_reject_capabilities_missing_manifest_or_extra_targets(self):
        native.prepare_native(self.root, 500)
        original = (self.app / "Info.plist").read_bytes()
        for key in native.FORBIDDEN_INFO:
            info = plistlib.loads(original)
            info[key] = True
            (self.app / "Info.plist").write_bytes(plistlib.dumps(info))
            with self.assertRaises(ValueError):
                native.check_resources(self.app)
        (self.app / "Info.plist").write_bytes(original)
        (self.app / "PlugIns").mkdir()
        with self.assertRaises(ValueError):
            native.check_resources(self.app)
        (self.app / "PlugIns").rmdir()
        (self.app / "PrivacyInfo.xcprivacy").write_bytes(plistlib.dumps({}))
        with self.assertRaises(ValueError):
            native.check_resources(self.app)


if __name__ == "__main__":
    unittest.main()
