"""Prepare a disposable copy of the compiled support sample for internal TestFlight.
Never modify the support ZIP sources or the main application project.
"""
import argparse
import hashlib
from pathlib import Path
import plistlib
import shutil
import re
import os

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "tests/storekit-support-sample"
DEST = ROOT / "tests/storekit-support-device"
HASHES = {
 "App/Info.plist":"0b6270e94e106d157fe122d4f5ac10db43f0724ffcd62793ca644a2208340d3c",
 "App/StoreKitSample.swift":"974541ea996fbf61c08bcb3250f8b0053cdee29beb82b5571bc52f219f233190",
 "StoreKitSupportSample.xcodeproj/project.pbxproj":"feb4b237ed0b484f3e6c903d193062f2469c9c32fb09d9690d9413c6068582d9",
 "StoreKitSupportSample.xcodeproj/xcshareddata/xcschemes/StoreKitSupportSample.xcscheme":"7827199d41a1eb214617685fe84de65778f59b35c6f9f57ab311bc00a03367ef"
}
def prepare(number):
    if not re.fullmatch(r"[1-9][0-9]*", str(number)) or int(number)<273:
        raise SystemExit("Invalid sample build number")
    for p, digest in HASHES.items():
        if hashlib.sha256((SOURCE/p).read_bytes()).hexdigest()!=digest:
            raise SystemExit("Support source mismatch: "+p)
    if DEST.exists():
        raise SystemExit("Disposable destination already exists")
    shutil.copytree(SOURCE,DEST)
    icon=DEST/"App/Assets.xcassets"
    icon.mkdir()
    existing=ROOT/"ios/App/App/Assets.xcassets"
    shutil.copyfile(existing/"Contents.json",icon/"Contents.json")
    shutil.copytree(existing/"AppIcon.appiconset",icon/"AppIcon.appiconset")
    path=DEST/"StoreKitSupportSample.xcodeproj/project.pbxproj"
    s=path.read_text()
    changes=[
      ('PRODUCT_BUNDLE_IDENTIFIER = com.example.StoreKitSupportSample;', 'PRODUCT_BUNDLE_IDENTIFIER = com.rfgforge.solapath;',2),
      ('CURRENT_PROJECT_VERSION = 1;',f'CURRENT_PROJECT_VERSION = {number};',2),
      ('MARKETING_VERSION = 1.0;', 'MARKETING_VERSION = 0.3.1;',2),
      ('TARGETED_DEVICE_FAMILY = 1;', 'TARGETED_DEVICE_FAMILY = "1,2"; ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;',2),
      ('SWIFT_OPTIMIZATION_LEVEL = "-O";','SWIFT_OPTIMIZATION_LEVEL = "-O"; SWIFT_ACTIVE_COMPILATION_CONDITIONS = STOREKIT_INTERNAL_TEST;',1),
      ('children = (A0000000000000000000000E,A0000000000000000000000F);','children = (A0000000000000000000000E,A0000000000000000000000F,A00000000000000000000013);',1),
      ('isa = PBXResourcesBuildPhase; buildActionMask = 2147483647; files = ();','isa = PBXResourcesBuildPhase; buildActionMask = 2147483647; files = (A00000000000000000000014);',1),
      ('  A00000000000000000000012 = {isa = PBXBuildFile; fileRef = A0000000000000000000000E;};','  A00000000000000000000012 = {isa = PBXBuildFile; fileRef = A0000000000000000000000E;};\n  A00000000000000000000013 = {isa = PBXFileReference; lastKnownFileType = folder.assetcatalog; path = Assets.xcassets; sourceTree = "<group>";};\n  A00000000000000000000014 = {isa = PBXBuildFile; fileRef = A00000000000000000000013;};',1)
    ]
    for old,new,count in changes:
        if s.count(old)!=count:
            raise SystemExit("Unexpected sample project configuration")
        s=s.replace(old,new)
    path.write_text(s)
    info=DEST/"App/Info.plist"
    with info.open("rb") as f: data=plistlib.load(f)
    data["CFBundleDisplayName"]="SOLAPATH Diagnostic"
    data["ITSAppUsesNonExemptEncryption"]=False
    data["UISupportedInterfaceOrientations"]=["UIInterfaceOrientationPortrait","UIInterfaceOrientationLandscapeLeft","UIInterfaceOrientationLandscapeRight"]
    data["UISupportedInterfaceOrientations~ipad"]=["UIInterfaceOrientationPortrait","UIInterfaceOrientationPortraitUpsideDown","UIInterfaceOrientationLandscapeLeft","UIInterfaceOrientationLandscapeRight"]
    with info.open("wb") as f: plistlib.dump(data,f,sort_keys=False)
    if hashlib.sha256((DEST/"App/StoreKitSample.swift").read_bytes()).hexdigest()!=HASHES["App/StoreKitSample.swift"]:
        raise SystemExit("Unexpected Swift source mutation")
    print("Disposable sample prepared; source unchanged; internal-only export required.")
if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--build-number",required=True)
    args=parser.parse_args()
    prepare(args.build_number)
