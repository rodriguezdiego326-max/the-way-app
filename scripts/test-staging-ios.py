"""Offline guards. No Apple or Supabase connections."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("native", Path(__file__).with_name("verify-staging-ios.py"))
native = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native)
bundle = native.BUNDLE
team = "TEST000000"
app = team + "." + bundle
rights = {"application-identifier": app, "com.apple.developer.team-identifier": team,
          "keychain-access-groups": [app], "get-task-allow": False}
profile = {"TeamIdentifier": [team], "Entitlements": {"application-identifier": app, "beta-reports-active": True}}
info = {"CFBundleIdentifier": bundle, "CFBundleDisplayName": "SOLAPATH Staging",
        "CFBundleSupportedPlatforms": ["iPhoneOS"], "CFBundleShortVersionString": "0.3.1", "CFBundleVersion": "500"}


class Guards(unittest.TestCase):
    def test_staging_number_follows_last_internal_build(self):
        self.assertEqual(native.staging_number(0, "1"), 282)
        self.assertEqual(native.staging_number(300, "25"), 301)
        self.assertEqual(native.staging_number(280, "391"), 391)

    def test_native_lock_and_retarget(self):
        native.check_plugin()
        source = native.PROJECT.read_text()
        changed = native.retarget(source, 500)
        self.assertEqual(changed.count("PRODUCT_BUNDLE_IDENTIFIER = " + bundle + ";"), 2)
        self.assertEqual(changed.count("CURRENT_PROJECT_VERSION = 500;"), 2)
        with self.assertRaises(ValueError):
            native.retarget(changed, 501)
        self.assertEqual(native.PROJECT.read_text(), source)

    def test_exact_manual_context(self):
        env = dict(CM_BRANCH="codex/ios-subscription-release-integration", BUNDLE_ID=bundle,
                   SOLAPATH_STAGING_PROJECT="ovtkhdsvbkvqjbkujrqw", SOLAPATH_STAGING_APPLE_ID="123",
                   EXPECTED_MARKETING_VERSION="0.3.1")
        native.checks(env)
        for key in [*env, "CM_TAG", "CM_PULL_REQUEST_NUMBER"]:
            with self.assertRaises(ValueError):
                native.checks({**env, key: "wrong"})

    def test_internal_local_export_only(self):
        options = {"testFlightInternalTestingOnly": True, "method": "app-store-connect",
                   "provisioningProfiles": {bundle: "fixture"}}
        native.check_export(options)
        for override in [{"destination": "upload"}, {"testFlightInternalTestingOnly": False},
                         {"provisioningProfiles": {"other": "fixture"}}, {"method": "ad-hoc"}]:
            with self.assertRaises(ValueError):
                native.check_export({**options, **override})

    def test_signed_identity_and_checkout(self):
        native.check_signed(info, rights, profile, 500)
        for key in [*info, "SolapathProductionCheckout", "SolapathInternalCheckoutDiagnostic"]:
            with self.assertRaises(ValueError):
                native.check_signed({**info, key: True}, rights, profile, 500)

    def test_shared_keychain_push_and_non_distribution_rejected(self):
        for override in [{"keychain-access-groups": [app, team+".*"]}, {"application-identifier": team+".other"},
                         {"aps-environment": "production"}, {"get-task-allow": True},
                         {"com.apple.security.application-groups": ["group.shared"]}]:
            with self.assertRaises(ValueError):
                native.check_signed(info, {**rights, **override}, profile, 500)
        for override in [{"TeamIdentifier": ["OTHER"]}, {"Entitlements": {}}, {"ProvisionedDevices": ["test"]}]:
            with self.assertRaises(ValueError):
                native.check_signed(info, rights, {**profile, **override}, 500)


if __name__ == "__main__":
    unittest.main()
