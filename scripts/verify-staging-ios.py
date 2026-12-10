"""Separate staging identity. Only the manual Codemagic checkout may be retargeted."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BUNDLE = "com.rfgforge.solapath.staging"
NATIVE = ROOT / "ios/App"
PROJECT = NATIVE / "App.xcodeproj/project.pbxproj"
SOURCE = "ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift"
SPEC = importlib.util.spec_from_file_location("allocator", ROOT / "scripts/allocate-ios-build.py")
allocator = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(allocator)


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def checks(env):
    require(env.get("CM_BRANCH") == "codex/ios-subscription-release-integration"
            and env.get("BUNDLE_ID") == BUNDLE
            and env.get("SOLAPATH_STAGING_PROJECT") == "ovtkhdsvbkvqjbkujrqw"
            and re.fullmatch(r"[1-9][0-9]+", env.get("SOLAPATH_STAGING_APPLE_ID", ""))
            and env.get("EXPECTED_MARKETING_VERSION") == "0.3.1"
            and not env.get("CM_TAG") and not env.get("CM_PULL_REQUEST_NUMBER"),
            "Wrong workflow context")


def check_plugin():
    manifest = (NATIVE / "CapApp-SPM/Package.swift").read_text()
    paths = re.findall(r'\.package\(name: "AppleSubscriptions", path: "([^"]+)"\)', manifest)
    require(len(paths) == 1, "Missing subscription package")
    selected = (NATIVE / "CapApp-SPM" / paths[0] / SOURCE).resolve()
    require(selected == (ROOT / "plugins/apple-subscriptions" / SOURCE).resolve(), "Unexpected checkout plugin")
    source = selected.read_text()
    for flag in ("productionCheckoutCompiled", "internalCheckoutCompiled"):
        require(re.findall(r"private let " + flag + r"\s*=\s*(\w+)", source) == ["false"],
                "Checkout must be locked")


def latest():
    # Resolve the exact separate record each time, including after signing.
    result = json.loads(allocator.cli("apps", "list", "--bundle-id-identifier", BUNDLE,
                                      "--strict-match-identifier", "--json"))
    apple_id = allocator.app_id(result, BUNDLE)
    require(apple_id == os.environ["SOLAPATH_STAGING_APPLE_ID"], "Unexpected Apple record")
    value = allocator.cli("get-latest-build-number", apple_id, "--platform", "IOS", "--all-versions")
    # Only an explicit zero can represent a new staging app with no previous build.
    return 0 if value == "0" else allocator.positive_number(value)


def retarget(source, number):
    old = "PRODUCT_BUNDLE_IDENTIFIER = " + BUNDLE.removesuffix(".staging") + ";"
    require(source.count(old) == 2 and source.count("PRODUCT_BUNDLE_IDENTIFIER =") == 2,
            "Unexpected Xcode configurations")
    return allocator.replace_project_version(source.replace(old, "PRODUCT_BUNDLE_IDENTIFIER = " + BUNDLE + ";"), number)


def staging_number(last, counter):
    # Keep staging test instructions distinct from previously installed Build 281.
    return allocator.choose_number("282", max(1, last), counter)


def prepare():
    number = staging_number(latest(), os.environ["PROJECT_BUILD_NUMBER"])
    config_path = NATIVE / "App/capacitor.config.json"
    config = json.loads(config_path.read_text())
    require(config["appId"] == BUNDLE.removesuffix(".staging")
            and config["server"] == {"androidScheme": "https"}, "Unexpected base client")
    config.update(appId=BUNDLE, appName="SOLAPATH Staging")
    config_path.write_text(json.dumps(config))
    PROJECT.write_text(retarget(PROJECT.read_text(), number))
    info = NATIVE / "App/Info.plist"
    metadata = plistlib.loads(info.read_bytes())
    metadata["CFBundleDisplayName"] = "SOLAPATH Staging"
    info.write_bytes(plistlib.dumps(metadata))
    # Disable APNs and reject any shared access group in the source or signed app.
    rights = NATIVE / "App/App.entitlements"
    require(plistlib.loads(rights.read_bytes()) == {"aps-environment": "production"},
            "Unexpected base entitlements")
    rights.write_bytes(plistlib.dumps({}))
    with Path(os.environ["CM_ENV"]).open("a") as env:
        env.write(f"EXPECTED_BUILD_NUMBER={number}\n")


def check_export(opts):
    require(opts.get("testFlightInternalTestingOnly") is True
            and opts.get("method") in ("app-store", "app-store-connect")
            and opts.get("destination", "export") == "export"
            and set(opts.get("provisioningProfiles", {})) == {BUNDLE},
            "Expected local internal-only export for staging")


def check_signed(info, rights, profile, number):
    require(info.get("CFBundleIdentifier") == BUNDLE
            and info.get("CFBundleDisplayName") == "SOLAPATH Staging"
            and info.get("CFBundleSupportedPlatforms") == ["iPhoneOS"]
            and info.get("CFBundleShortVersionString") == "0.3.1"
            and info.get("CFBundleVersion") == str(number)
            and all(info.get(flag, False) is False for flag in
                    ("SolapathInternalCheckoutDiagnostic", "SolapathProductionCheckout")),
            "Unexpected signed identity or checkout switch")
    team = rights.get("com.apple.developer.team-identifier", "")
    app_id = team + "." + BUNDLE
    require(re.fullmatch(r"[A-Z0-9]{10}", team)
            and rights.get("application-identifier") == app_id
            and rights.get("keychain-access-groups", [app_id]) == [app_id]
            and rights.get("get-task-allow", False) is False
            and set(rights) <= {"application-identifier", "com.apple.developer.team-identifier",
                                "keychain-access-groups", "beta-reports-active", "get-task-allow"}
            and profile.get("TeamIdentifier") == [team]
            and profile.get("Entitlements", {}).get("application-identifier") == app_id
            and profile["Entitlements"].get("beta-reports-active") is True
            and "ProvisionedDevices" not in profile and not profile.get("ProvisionsAllDevices"),
            "Wrong distribution profile, shared Keychain or unexpected entitlements")


def verify():
    number = allocator.positive_number(os.environ["EXPECTED_BUILD_NUMBER"])
    ipa, = (NATIVE / "build/ios/ipa").glob("*.ipa")
    with tempfile.TemporaryDirectory() as folder:
        subprocess.run(["unzip", "-q", str(ipa), "-d", folder], check=True)
        app, = (Path(folder) / "Payload").glob("*.app")
        require(not (app / "PlugIns").exists() and not (app / "Watch").exists(), "Unexpected additional app")
        subprocess.run(["codesign", "--verify", "--deep", "--strict", str(app)], check=True)
        rights = subprocess.check_output(["codesign", "-d", "--entitlements", ":-", str(app)],
                                         stderr=subprocess.DEVNULL)
        profile = subprocess.check_output(["security", "cms", "-D", "-i", str(app / "embedded.mobileprovision")])
        check_signed(plistlib.loads((app / "Info.plist").read_bytes()),
                     plistlib.loads(rights), plistlib.loads(profile), number)
        subprocess.run(["node", "scripts/build-staging-ios.mjs", "--verify", str(app)], check=True)
        subprocess.run(["node", "scripts/verify-scripture-assets.mjs", str(app / "public/bible")], check=True)
    require(number > latest(), "Staging build number is no longer fresh")
    destination = ROOT / "verified-staging-ios"
    destination.mkdir(exist_ok=False)
    final = destination / "SOLAPATH-Staging.ipa"
    shutil.copyfile(ipa, final)
    print("Verified staging-only signed IPA", os.environ["CM_COMMIT"], number,
          "SHA-256", hashlib.sha256(final.read_bytes()).hexdigest())


def main():
    checks(os.environ)
    require(Path(os.environ["CM_BUILD_DIR"]).resolve() == ROOT == Path.cwd()
            and os.environ["CM_COMMIT"] == subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip(),
            "Expected exact manual builder checkout")
    check_plugin()
    if sys.argv[1:] == ["--prepare"]:
        prepare()
        return
    check_export(plistlib.loads((Path.home() / "export_options.plist").read_bytes()))
    if sys.argv[1:] == ["--verify"]:
        verify()
    else:
        require(sys.argv[1:] == ["--check-export"], "Unknown staging command")


if __name__ == "__main__":
    main()
