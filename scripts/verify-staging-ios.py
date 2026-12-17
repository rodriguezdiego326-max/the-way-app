"""Prepare a staging-only checkout for a signed export or an offline simulator."""
from datetime import datetime, timezone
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
BRANCH = "codex/ios-subscription-release-integration"
SIGN_IN_BRANCH = "codex/staging-family-checkout-receipt-recovery"
NATIVE = ROOT / "ios/App"
PROJECT = NATIVE / "App.xcodeproj/project.pbxproj"
SOURCE = "ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift"
SPEC = importlib.util.spec_from_file_location("allocator", ROOT / "scripts/allocate-ios-build.py")
allocator = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(allocator)


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def checks(env, simulator=False, branch=BRANCH):
    require(env.get("BUNDLE_ID") == BUNDLE
            and env.get("SOLAPATH_STAGING_PROJECT") == "axlfbhiedcrefyffmfvs"
            and env.get("EXPECTED_MARKETING_VERSION") == "0.3.1"
            and not env.get("CM_TAG") and not env.get("CM_PULL_REQUEST_NUMBER"),
            "Wrong workflow context")
    if simulator:
        require(env.get("GITHUB_REF_NAME") == BRANCH and env.get("GITHUB_REF") == "refs/heads/" + BRANCH
                and not env.get("CM_ENV") and not env.get("SOLAPATH_STAGING_APPLE_ID"),
                "Expected offline simulator checkout")
    else:
        require(env.get("CM_BRANCH") == branch
                and re.fullmatch(r"[1-9][0-9]+", env.get("SOLAPATH_STAGING_APPLE_ID", "")),
                "Wrong signing context")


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
    # get-latest-build-number prints no number before the first upload. Only
    # a successful, explicitly empty iOS build list proves this is a new app.
    builds = json.loads(allocator.cli("builds", "list", "--app-id", apple_id, "--platform", "IOS", "--json"))
    require(isinstance(builds, list), "Expected iOS build list")
    highest = 0
    for build in builds:
        require(isinstance(build, dict) and build.get("type") == "builds"
                and isinstance(build.get("attributes"), dict)
                and isinstance(build["attributes"].get("version"), str),
                "Unexpected Apple build record")
        highest = max(highest, allocator.positive_number(build["attributes"]["version"]))
    return highest


def retarget(source, number):
    old = "PRODUCT_BUNDLE_IDENTIFIER = " + BUNDLE.removesuffix(".staging") + ";"
    require(source.count(old) == 2 and source.count("PRODUCT_BUNDLE_IDENTIFIER =") == 2,
            "Unexpected Xcode configurations")
    return allocator.replace_project_version(source.replace(old, "PRODUCT_BUNDLE_IDENTIFIER = " + BUNDLE + ";"), number)


def staging_number(last, counter):
    # Keep staging test instructions distinct from previously installed Build 281.
    return allocator.choose_number("282", max(1, last), counter)


def prepare(number):
    config_path = NATIVE / "App/capacitor.config.json"
    config = json.loads(config_path.read_text())
    require(config["appId"] == BUNDLE.removesuffix(".staging")
            and config["server"] == {"androidScheme": "https"}, "Unexpected base client")
    config.update(appId=BUNDLE, appName="SOLAPATH Staging")
    project = retarget(PROJECT.read_text(), number)
    info = NATIVE / "App/Info.plist"
    metadata = plistlib.loads(info.read_bytes())
    metadata["CFBundleDisplayName"] = "SOLAPATH Staging"
    if os.environ.get("CM_BRANCH") == SIGN_IN_BRANCH and number == 355:
        metadata["SolapathStagingFamilySandboxCheckout"] = True
    # Do not claim production sign-in callbacks when both apps are installed.
    metadata.pop("CFBundleURLTypes", None)
    # Disable APNs and reject any shared access group in the source or signed app.
    rights = NATIVE / "App/App.entitlements"
    require(plistlib.loads(rights.read_bytes()) == {"aps-environment": "production"},
            "Unexpected base entitlements")
    config_path.write_text(json.dumps(config))
    PROJECT.write_text(project)
    info.write_bytes(plistlib.dumps(metadata))
    rights.write_bytes(plistlib.dumps({}))


def check_export(opts):
    profiles = opts.get("provisioningProfiles")
    team = opts.get("teamID")
    require(opts.get("testFlightInternalTestingOnly") is True
            and opts.get("method") in ("app-store", "app-store-connect")
            and opts.get("destination", "export") == "export"
            and isinstance(team, str) and re.fullmatch(r"[A-Z0-9]{10}", team)
            and isinstance(profiles, dict) and set(profiles) == {BUNDLE}
            and isinstance(profiles[BUNDLE], str) and profiles[BUNDLE].strip(),
            "Expected local internal-only export for staging")


def utc_date(date):
    require(isinstance(date, datetime), "Expected profile date")
    # plistlib reads Apple dates as naive UTC by default.
    return date if date.tzinfo else date.replace(tzinfo=timezone.utc)


def check_signed(info, rights, profile, number, opts, now):
    check_export(opts)
    require(info.get("CFBundleIdentifier") == BUNDLE
            and info.get("CFBundleDisplayName") == "SOLAPATH Staging"
            and "CFBundleURLTypes" not in info
            and info.get("CFBundleSupportedPlatforms") == ["iPhoneOS"]
            and info.get("CFBundleShortVersionString") == "0.3.1"
            and info.get("CFBundleVersion") == str(number)
            and all(info.get(flag, False) is False for flag in
                    ("SolapathInternalCheckoutDiagnostic", "SolapathProductionCheckout")),
            "Unexpected signed identity or checkout switch")
    team = opts["teamID"]
    app_id = team + "." + BUNDLE
    entitlements = profile.get("Entitlements")
    require(rights.get("com.apple.developer.team-identifier") == team
            and rights.get("application-identifier") == app_id
            and rights.get("keychain-access-groups", [app_id]) == [app_id]
            and rights.get("get-task-allow", False) is False
            and set(rights) <= {"application-identifier", "com.apple.developer.team-identifier",
                                "keychain-access-groups", "beta-reports-active", "get-task-allow"}
            and profile.get("TeamIdentifier") == [team]
            and opts["provisioningProfiles"][BUNDLE] in (profile.get("Name"), profile.get("UUID"))
            and utc_date(profile.get("CreationDate")) <= now < utc_date(profile.get("ExpirationDate"))
            and isinstance(entitlements, dict)
            and entitlements.get("application-identifier") == app_id
            and entitlements.get("com.apple.developer.team-identifier") == team
            and entitlements.get("get-task-allow") is False
            and entitlements.get("beta-reports-active") is True
            and "ProvisionedDevices" not in profile and not profile.get("ProvisionsAllDevices"),
            "Wrong distribution profile, shared Keychain or unexpected entitlements")


def verify_signer(app, profile, team, now):
    # Apply the team requirement only to the app, not to nested Apple frameworks.
    requirement = f'=anchor apple generic and certificate leaf[subject.OU] = "{team}"'
    subprocess.run(["codesign", "--verify", "--strict", "-R", requirement, str(app)], check=True)
    with tempfile.TemporaryDirectory() as directory:
        subprocess.run(["codesign", "-d", "--extract-certificates", str(app)], cwd=directory, check=True)
        leaf = (Path(directory) / "codesign0").read_bytes()
    authorized = profile.get("DeveloperCertificates")
    require(leaf and isinstance(authorized, list) and leaf in authorized,
            "IPA signing certificate is absent from the embedded profile")
    # Both OpenSSL and macOS LibreSSL print these UTC validity dates.
    dates = subprocess.check_output(["openssl", "x509", "-inform", "DER", "-noout", "-dates"], input=leaf)
    bounds = dates.decode("ascii").splitlines()
    require(len(bounds) == 2, "Unexpected signing certificate dates")
    start, end = (datetime.strptime(line, key + "=%b %d %H:%M:%S %Y GMT").replace(tzinfo=timezone.utc)
                  for line, key in zip(bounds, ("notBefore", "notAfter")))
    require(start <= now < end, "IPA signing certificate is outside its validity period")


def verify(opts, sign_in=False):
    number = allocator.positive_number(os.environ["EXPECTED_BUILD_NUMBER"])
    ipa, = (NATIVE / "build/ios/ipa").glob("*.ipa")
    with tempfile.TemporaryDirectory() as folder:
        subprocess.run(["unzip", "-q", str(ipa), "-d", folder], check=True)
        app, = (Path(folder) / "Payload").glob("*.app")
        require(not (app / "PlugIns").exists() and not (app / "Watch").exists(), "Unexpected additional app")
        subprocess.run(["codesign", "--verify", "--deep", "--strict", str(app)], check=True)
        rights = subprocess.check_output(["codesign", "-d", "--entitlements", ":-", str(app)],
                                         stderr=subprocess.DEVNULL)
        profile = plistlib.loads(subprocess.check_output(
            ["security", "cms", "-D", "-i", str(app / "embedded.mobileprovision")]))
        now = datetime.now(timezone.utc)
        info = plistlib.loads((app / "Info.plist").read_bytes())
        check_signed(info, plistlib.loads(rights), profile, number, opts, now)
        if sign_in:
            require(info.get("SolapathStagingFamilySandboxCheckout") is True,
                    "Missing the reviewed Staging Sandbox checkout marker")
            require(info.get("DTSDKName") == "iphoneos27.2" and info.get("MinimumOSVersion") == "15.0",
                    "Expected an iOS 27.2 archive with the existing iOS 15 deployment target")
        verify_signer(app, profile, opts["teamID"], now)
        command = ["node", "scripts/build-staging-ios.mjs"]
        web_environment = None
        if sign_in:
            command.append("--sign-in-only")
            allowed = ("PATH", "HOME", "CM_BRANCH", "BUNDLE_ID", "SOLAPATH_STAGING_PROJECT")
            web_environment = {name: os.environ[name] for name in allowed}
        subprocess.run([*command, "--verify", str(app)], check=True, env=web_environment)
        subprocess.run(["node", "scripts/verify-scripture-assets.mjs", str(app / "public/bible")], check=True)
    require(number > latest(), "Staging build number is no longer fresh")
    destination = ROOT / "verified-staging-ios"
    destination.mkdir(exist_ok=False)
    final = destination / "SOLAPATH-Staging.ipa"
    shutil.copyfile(ipa, final)
    print("Verified staging-only signed IPA", os.environ["CM_COMMIT"], number,
          "SHA-256", hashlib.sha256(final.read_bytes()).hexdigest())


def main():
    args = sys.argv[1:]
    sign_in = bool(args and args[0] == "--sign-in-only")
    if sign_in:
        args = args[1:]
    simulator = len(args) == 2 and args[0] == "--prepare-simulator"
    require(not (sign_in and simulator), "Expected a signed staging target")
    checks(os.environ, simulator, SIGN_IN_BRANCH if sign_in else BRANCH)
    directory, commit = ("GITHUB_WORKSPACE", "GITHUB_SHA") if simulator else ("CM_BUILD_DIR", "CM_COMMIT")
    require(Path(os.environ[directory]).resolve() == ROOT == Path.cwd()
            and os.environ[commit] == subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip(),
            "Expected exact builder checkout")
    check_plugin()
    if simulator:
        number = allocator.positive_number(args[1])
        require(number >= 282, "Invalid simulator build number")
        prepare(number)
        return
    if sign_in and len(args) == 2 and args[0] == "--prepare":
        number = allocator.positive_number(args[1])
        require(latest() == number - 1, "Reviewed staging build number is not fresh")
    elif not sign_in and args == ["--prepare"]:
        number = staging_number(latest(), os.environ["PROJECT_BUILD_NUMBER"])
    else:
        number = None
    if number is not None:
        prepare(number)
        with Path(os.environ["CM_ENV"]).open("a") as env:
            env.write(f"EXPECTED_BUILD_NUMBER={number}\n")
        return
    opts = plistlib.loads((Path.home() / "export_options.plist").read_bytes())
    check_export(opts)
    if args == ["--verify"]:
        verify(opts, sign_in)
    else:
        require(args == ["--check-export"], "Unknown staging command")


if __name__ == "__main__":
    main()
