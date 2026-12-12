"""Export-only native resources and signed-IPA verification. No upload operation."""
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
spec = importlib.util.spec_from_file_location("staging_signer", ROOT / "scripts/verify-staging-ios.py")
signer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(signer)
require = signer.require
BUNDLE = signer.BUNDLE
PRIVACY = {
    "NSPrivacyTracking": False,
    "NSPrivacyTrackingDomains": [],
    "NSPrivacyCollectedDataTypes": [],
    "NSPrivacyAccessedAPITypes": [{"NSPrivacyAccessedAPIType": "NSPrivacyAccessedAPICategoryFileTimestamp",
                                  "NSPrivacyAccessedAPITypeReasons": ["C617.1"]}],
}
FORBIDDEN_INFO = {"CFBundleURLTypes", "UIBackgroundModes", "NSMicrophoneUsageDescription",
                  "NSCameraUsageDescription", "NSLocationWhenInUseUsageDescription",
                  "NSAppTransportSecurity", "UIFileSharingEnabled", "LSSupportsOpeningDocumentsInPlace"}


def privacy_resource(project):
    require("PrivacyInfo.xcprivacy" not in project, "Unexpected existing privacy manifest")
    replacements = {
        "/* Begin PBXBuildFile section */":
            '/* Begin PBXBuildFile section */\n\t\tA17E00000000000000000001 /* PrivacyInfo.xcprivacy in Resources */ = '
            '{isa = PBXBuildFile; fileRef = A17E00000000000000000002 /* PrivacyInfo.xcprivacy */; };',
        "/* Begin PBXFileReference section */":
            '/* Begin PBXFileReference section */\n\t\tA17E00000000000000000002 /* PrivacyInfo.xcprivacy */ = '
            '{isa = PBXFileReference; lastKnownFileType = text.xml; path = PrivacyInfo.xcprivacy; sourceTree = "<group>"; };',
        '\t\t\t\t50379B222058CBB4000EE86E /* capacitor.config.json */,':
            '\t\t\t\t50379B222058CBB4000EE86E /* capacitor.config.json */,\n'
            '\t\t\t\tA17E00000000000000000002 /* PrivacyInfo.xcprivacy */,',
        '\t\t\t\t50379B232058CBB4000EE86E /* capacitor.config.json in Resources */,':
            '\t\t\t\t50379B232058CBB4000EE86E /* capacitor.config.json in Resources */,\n'
            '\t\t\t\tA17E00000000000000000001 /* PrivacyInfo.xcprivacy in Resources */,',
    }
    require("A17E00000000000000000001" not in project and "A17E00000000000000000002" not in project,
            "Resource ID collision")
    for old, new in replacements.items():
        require(project.count(old) == 1, "Unexpected Xcode resource layout")
        project = project.replace(old, new)
    return project


def prepare_native(root, number):
    require(isinstance(number, int) and number >= 286, "Build number is below the replacement floor")
    app = root / "ios/App/App"
    project = root / "ios/App/App.xcodeproj/project.pbxproj"
    config = json.loads((app / "capacitor.config.json").read_text())
    require(config.get("appId") == BUNDLE, "Export target must be selected before native preparation")
    require(plistlib.loads((app / "App.entitlements").read_bytes()) == {"aps-environment": "production"},
            "Unexpected original entitlements")
    updated = privacy_resource(signer.retarget(project.read_text(), number))
    require(re.findall(r"MARKETING_VERSION = ([^;]+);", updated) == ["0.3.1", "0.3.1"], "Wrong marketing version")
    info = plistlib.loads((app / "Info.plist").read_bytes())
    require(info.get("CFBundleDisplayName") == "SOLAPATH", "Unexpected base app identity")
    info["CFBundleDisplayName"] = "SOLAPATH Staging"
    info["CAPACITOR_DEBUG"] = False
    for key in FORBIDDEN_INFO:
        info.pop(key, None)
    project.write_text(updated)
    (app / "Info.plist").write_bytes(plistlib.dumps(info))
    (app / "App.entitlements").write_bytes(plistlib.dumps({}))
    (app / "PrivacyInfo.xcprivacy").write_bytes(plistlib.dumps(PRIVACY))


def check_resources(app):
    info = plistlib.loads((app / "Info.plist").read_bytes())
    require(not (set(info) & FORBIDDEN_INFO) and info.get("CAPACITOR_DEBUG") is False,
            "Unexpected native capability")
    require(plistlib.loads((app / "PrivacyInfo.xcprivacy").read_bytes()) == PRIVACY,
            "Incorrect export privacy declaration")
    require(not (app / "PlugIns").exists() and not (app / "Watch").exists(), "Additional app target")


def check_context():
    subprocess.run(["node", "scripts/build-staging-export-ios.mjs", "--check-context"], check=True)


def allocate(last, counter):
    return signer.allocator.choose_number("286", max(1, last), counter)


def verify(opts):
    number = signer.allocator.positive_number(os.environ["EXPECTED_BUILD_NUMBER"])
    require(number >= 286, "Invalid replacement build")
    ipa, = (ROOT / "ios/App/build/ios/ipa").glob("*.ipa")
    with tempfile.TemporaryDirectory() as directory:
        subprocess.run(["unzip", "-q", str(ipa), "-d", directory], check=True)
        app, = (Path(directory) / "Payload").glob("*.app")
        check_resources(app)
        subprocess.run(["codesign", "--verify", "--deep", "--strict", str(app)], check=True)
        rights = subprocess.check_output(["codesign", "-d", "--entitlements", ":-", str(app)], stderr=subprocess.DEVNULL)
        profile = plistlib.loads(subprocess.check_output(["security", "cms", "-D", "-i", str(app / "embedded.mobileprovision")]))
        now = datetime.now(timezone.utc)
        signer.check_signed(plistlib.loads((app / "Info.plist").read_bytes()),
                            plistlib.loads(rights), profile, number, opts, now)
        signer.verify_signer(app, profile, opts["teamID"], now)
        subprocess.run(["node", "scripts/build-staging-export-ios.mjs", "--verify-package", str(app)], check=True)
    require(number > signer.latest(), "Staging build number is no longer fresh")
    destination = ROOT / "verified-staging-export"
    destination.mkdir(exist_ok=False)
    final = destination / "SOLAPATH-Staging-Export.ipa"
    shutil.copyfile(ipa, final)
    record = json.loads((ROOT / "out/staging-export/preparation.json").read_text())
    summary = {"schemaVersion": 1, "status": "SIGNED_INTERNAL_IPA_VERIFIED_NOT_UPLOADED",
               "sourceCommit": record["sourceCommit"], "qualifiedExportSource": record["qualifiedExportSource"],
               "bundleId": BUNDLE, "buildNumber": number, "keyAcceptanceVerified": True,
               "ipaSha256": hashlib.sha256(final.read_bytes()).hexdigest(),
               "preparationSha256": hashlib.sha256((ROOT / "out/staging-export/preparation.json").read_bytes()).hexdigest(),
               "nativeCompileVerified": True, "signedIpaVerified": True,
               "deviceQualified": False, "releaseReady": False}
    (destination / "verification.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary))


def main():
    if len(sys.argv) == 4 and sys.argv[1] == "--check-simulator":
        app = Path(sys.argv[2])
        check_resources(app)
        info = plistlib.loads((app / "Info.plist").read_bytes())
        require(info.get("CFBundleIdentifier") == BUNDLE and info.get("CFBundleDisplayName") == "SOLAPATH Staging"
                and info.get("CFBundleSupportedPlatforms") == ["iPhoneSimulator"]
                and info.get("CFBundleVersion") == sys.argv[3] and info.get("CFBundleShortVersionString") == "0.3.1"
                and not (app / "embedded.mobileprovision").exists(), "Unexpected simulator identity")
        return
    if len(sys.argv) == 3 and sys.argv[1] == "--prepare-native":
        prepare_native(ROOT, signer.allocator.positive_number(sys.argv[2]))
        check_resources(ROOT / "ios/App/App")
        return
    check_context()
    if sys.argv[1:] == ["--allocate"]:
        print(allocate(signer.latest(), os.environ["PROJECT_BUILD_NUMBER"]))
        return
    opts = plistlib.loads((Path.home() / "export_options.plist").read_bytes())
    signer.check_export(opts)
    if sys.argv[1:] == ["--verify"]:
        verify(opts)
    else:
        require(sys.argv[1:] == ["--check-export"], "Unknown command")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("Staging export package verification failed. No upload permitted.", file=sys.stderr)
        sys.exit(1)
