"""Offline guards. No Apple or Supabase connections."""
from datetime import datetime, timezone
import importlib.util
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import call, patch

spec = importlib.util.spec_from_file_location("native", Path(__file__).with_name("verify-staging-ios.py"))
native = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native)
bundle = native.BUNDLE
team = "TEST000000"
app = team + "." + bundle
now = datetime(2026, 8, 2, tzinfo=timezone.utc)
common = dict(BUNDLE_ID=bundle, SOLAPATH_STAGING_PROJECT="axlfbhiedcrefyffmfvs",
              EXPECTED_MARKETING_VERSION="0.3.1")
options = {"testFlightInternalTestingOnly": True, "method": "app-store-connect",
           "teamID": team, "provisioningProfiles": {bundle: "fixture"}}
rights = {"application-identifier": app, "com.apple.developer.team-identifier": team,
          "keychain-access-groups": [app], "get-task-allow": False}
profile = {"TeamIdentifier": [team], "Name": "fixture", "UUID": "fixture-uuid",
           "CreationDate": datetime(2026, 1, 1), "ExpirationDate": datetime(2027, 1, 1),
           "DeveloperCertificates": [b"other", b"leaf"],
           "Entitlements": {**rights, "keychain-access-groups": [team + ".*"], "beta-reports-active": True}}
info = {"CFBundleIdentifier": bundle, "CFBundleDisplayName": "SOLAPATH Staging",
        "CFBundleSupportedPlatforms": ["iPhoneOS"], "CFBundleShortVersionString": "0.3.1", "CFBundleVersion": "500"}
record = json.dumps([{"id": "123", "attributes": {"bundleId": bundle}}])


class Guards(unittest.TestCase):
    def test_staging_number_follows_last_internal_build(self):
        self.assertEqual(native.staging_number(0, "1"), 282)
        self.assertEqual(native.staging_number(300, "25"), 301)
        self.assertEqual(native.staging_number(280, "391"), 391)

    @patch.dict(os.environ, SOLAPATH_STAGING_APPLE_ID="123")
    def test_new_app_requires_empty_build_list_and_existing_app_uses_highest(self):
        for versions, expected in [([], 0), (["92", "1000", "300"], 1000)]:
            builds = [{"type": "builds", "attributes": {"version": v}} for v in versions]
            with patch.object(native.allocator, "cli", side_effect=[record, json.dumps(builds)]) as cli:
                self.assertEqual(native.latest(), expected)
                self.assertEqual(cli.call_args_list, [
                    call("apps", "list", "--bundle-id-identifier", bundle, "--strict-match-identifier", "--json"),
                    call("builds", "list", "--app-id", "123", "--platform", "IOS", "--json"),
                ])

    @patch.dict(os.environ, SOLAPATH_STAGING_APPLE_ID="123")
    def test_apple_lookup_errors_cannot_reset_number_to_zero(self):
        for value in ["", "0", "null", "{}", "[{}]", '[{"type":"apps","attributes":{"version":"400"}}]',
                      '[{"type":"builds","attributes":{"version":"0"}}]',
                      '[{"type":"builds","attributes":{"version":"1.2"}}]']:
            with patch.object(native.allocator, "cli", side_effect=[record, value]), self.assertRaises(ValueError):
                native.latest()
        with patch.object(native.allocator, "cli", return_value=record.replace("123", "456")) as cli:
            with self.assertRaises(ValueError):
                native.latest()
            self.assertEqual(cli.call_count, 1)
        failure = subprocess.CalledProcessError(1, "app-store-connect")
        with patch.object(native.allocator, "cli", side_effect=[record, failure]):
            with self.assertRaises(subprocess.CalledProcessError):
                native.latest()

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
        env = dict(**common, CM_BRANCH=native.BRANCH, SOLAPATH_STAGING_APPLE_ID="123")
        native.checks(env)
        for key in [*env, "CM_TAG", "CM_PULL_REQUEST_NUMBER"]:
            with self.assertRaises(ValueError):
                native.checks({**env, key: "wrong"})

    def test_family_expiry_workflow_runs_the_signed_prepare_entry_point(self):
        workflow = (native.ROOT / "codemagic.yaml").read_text().split("\n  solapath-ios-staging-signin:\n", 1)[1]
        branch, = re.findall(r'^\s*test "\$CM_BRANCH" = (codex/[a-z0-9/-]+)$', workflow, re.MULTILINE)
        build, = re.findall(r"verify-staging-ios\.py --sign-in-only --prepare ([0-9]+)", workflow)
        self.assertEqual(branch, "codex/staging-family-checkout-receipt-recovery")
        self.assertEqual(build, "355")
        with tempfile.TemporaryDirectory() as path:
            environment_file = Path(path) / "builder-env"
            env = dict(**common, CM_BRANCH=branch, SOLAPATH_STAGING_APPLE_ID="6845691284",
                       CM_BUILD_DIR=str(native.ROOT), CM_COMMIT="fixture-source", CM_ENV=str(environment_file))
            argv = ["verify-staging-ios.py", "--sign-in-only", "--prepare", build]
            with patch.dict(os.environ, env, clear=True), patch.object(sys, "argv", argv), \
                    patch.object(native.subprocess, "check_output", return_value="fixture-source\n"), \
                    patch.object(native, "latest", return_value=int(build) - 1), patch.object(native, "prepare") as prepare:
                native.main()
            prepare.assert_called_once_with(int(build))
            self.assertEqual(environment_file.read_text(), f"EXPECTED_BUILD_NUMBER={build}\n")
            with self.assertRaisesRegex(ValueError, "Wrong signing context"):
                native.checks({**env, "CM_BRANCH": "codex/ios-staging-sdk27-today"}, branch=native.SIGN_IN_BRANCH)

    def test_offline_simulator_prepares_disposable_native_tree_without_apple(self):
        env = dict(**common, GITHUB_REF_NAME=native.BRANCH, GITHUB_REF="refs/heads/" + native.BRANCH,
                   GITHUB_WORKSPACE=str(native.ROOT), GITHUB_SHA="fixture-head")
        with self.assertRaises(ValueError):
            native.checks(env)
        for key in ("GITHUB_REF", "GITHUB_REF_NAME", "CM_ENV", "SOLAPATH_STAGING_APPLE_ID"):
            with self.assertRaises(ValueError):
                native.checks({**env, key: "wrong"}, simulator=True)
        with tempfile.TemporaryDirectory() as directory:
            staging = Path(directory)
            app_dir = staging / "App"
            app_dir.mkdir()
            project = staging / "project.pbxproj"
            project.write_text(native.PROJECT.read_text())
            config = app_dir / "capacitor.config.json"
            config.write_text(json.dumps({"appId": "com.rfgforge.solapath", "server": {"androidScheme": "https"}}))
            metadata = app_dir / "Info.plist"
            metadata.write_bytes((native.NATIVE / "App/Info.plist").read_bytes())
            entitlements = app_dir / "App.entitlements"
            entitlements.write_bytes((native.NATIVE / "App/App.entitlements").read_bytes())
            with patch.dict(os.environ, env, clear=True), patch.object(native, "NATIVE", staging), \
                    patch.object(native, "PROJECT", project), patch.object(native, "check_plugin"), \
                    patch.object(native.allocator, "cli", side_effect=AssertionError("Unexpected Apple access")), \
                    patch.object(subprocess, "check_output", return_value="fixture-head\n") as command:
                for number in ("281", "0", "282.1"):
                    with patch.object(sys, "argv", ["verify", "--prepare-simulator", number]), self.assertRaises(ValueError):
                        native.main()
                with patch.object(sys, "argv", ["verify", "--prepare-simulator", "282"]):
                    native.main()
                self.assertTrue(all(c == call(["git", "rev-parse", "HEAD"], text=True) for c in command.call_args_list))
            self.assertEqual(json.loads(config.read_text())["appId"], bundle)
            self.assertEqual(project.read_text().count("CURRENT_PROJECT_VERSION = 282;"), 2)
            self.assertEqual(plistlib.loads(entitlements.read_bytes()), {})
            staged_info = plistlib.loads(metadata.read_bytes())
            self.assertNotIn("CFBundleURLTypes", staged_info)
            self.assertEqual(staged_info["CFBundleDisplayName"], "SOLAPATH Staging")

    def test_internal_local_export_only(self):
        native.check_export(options)
        for override in [{"destination": "upload"}, {"testFlightInternalTestingOnly": False},
                         {"teamID": ""}, {"provisioningProfiles": {bundle: "  "}},
                         {"provisioningProfiles": {bundle: False}}, {"provisioningProfiles": [bundle]},
                         {"provisioningProfiles": {"other": "fixture"}}, {"method": "ad-hoc"}]:
            with self.assertRaises(ValueError):
                native.check_export({**options, **override})

    def test_signed_identity_and_checkout(self):
        native.check_signed(info, rights, profile, 500, options, now)
        for key in [*info, "CFBundleURLTypes", "SolapathProductionCheckout", "SolapathInternalCheckoutDiagnostic"]:
            with self.assertRaises(ValueError):
                native.check_signed({**info, key: True}, rights, profile, 500, options, now)

    def test_signed_profile_must_match_export_and_be_current(self):
        by_uuid = {**options, "provisioningProfiles": {bundle: profile["UUID"]}}
        native.check_signed(info, rights, profile, 500, by_uuid, now)
        for override in [{"teamID": "OTHER00000"}, {"provisioningProfiles": {bundle: "other"}}]:
            with self.assertRaises(ValueError):
                native.check_signed(info, rights, profile, 500, {**options, **override}, now)
        for override in [{"CreationDate": datetime(2027, 1, 1)}, {"ExpirationDate": now},
                         {"ExpirationDate": None}, {"Name": "other"}]:
            with self.assertRaises(ValueError):
                native.check_signed(info, rights, {**profile, **override}, 500, options, now)
        for override in [{"get-task-allow": True}, {"com.apple.developer.team-identifier": "OTHER00000"},
                         {"application-identifier": team + ".*"}, {"beta-reports-active": False}]:
            bad = {**profile, "Entitlements": {**profile["Entitlements"], **override}}
            with self.assertRaises(ValueError):
                native.check_signed(info, rights, bad, 500, options, now)

    def test_shared_keychain_push_and_non_distribution_rejected(self):
        for override in [{"keychain-access-groups": [app, team+".*"]}, {"application-identifier": team+".other"},
                         {"aps-environment": "production"}, {"get-task-allow": True},
                         {"com.apple.security.application-groups": ["group.shared"]}]:
            with self.assertRaises(ValueError):
                native.check_signed(info, {**rights, **override}, profile, 500, options, now)
        for override in [{"TeamIdentifier": ["OTHER"]}, {"Entitlements": {}}, {"ProvisionedDevices": ["test"]}]:
            with self.assertRaises(ValueError):
                native.check_signed(info, rights, {**profile, **override}, 500, options, now)

    @patch.object(subprocess, "check_output")
    @patch.object(subprocess, "run")
    def test_leaf_must_be_authorized_and_in_date(self, run, output):
        def codesign(args, **kwargs):
            if "--extract-certificates" in args:
                (Path(kwargs["cwd"]) / "codesign0").write_bytes(b"leaf")

        run.side_effect = codesign
        output.return_value = b"notBefore=Jan  1 12:00:00 2026 GMT\nnotAfter=Jan  1 12:00:00 2027 GMT\n"
        native.verify_signer("/Payload/App.app", profile, team, now)
        self.assertEqual(run.call_args_list[0], call(
            ["codesign", "--verify", "--strict", "-R",
             f'=anchor apple generic and certificate leaf[subject.OU] = "{team}"', "/Payload/App.app"], check=True))
        output.assert_called_once_with(["openssl", "x509", "-inform", "DER", "-noout", "-dates"], input=b"leaf")
        for invalid in [[], [b"another"], None]:
            with self.assertRaises(ValueError):
                native.verify_signer("/Payload/App.app", {**profile, "DeveloperCertificates": invalid}, team, now)
        for timestamp in [datetime(2025, 12, 31, tzinfo=timezone.utc), datetime(2027, 1, 1, 12, tzinfo=timezone.utc)]:
            with self.assertRaises(ValueError):
                native.verify_signer("/Payload/App.app", profile, team, timestamp)
        output.return_value = b""
        with self.assertRaises(ValueError):
            native.verify_signer("/Payload/App.app", profile, team, now)
        run.side_effect = subprocess.CalledProcessError(1, "codesign")
        with self.assertRaises(subprocess.CalledProcessError):
            native.verify_signer("/Payload/App.app", profile, team, now)


if __name__ == "__main__":
    unittest.main()
