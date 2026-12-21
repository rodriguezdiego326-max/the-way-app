"""Mac-only archive and unsigned-resource checks; no network."""
from pathlib import Path
from datetime import datetime, timezone
from runpy import run_path
import sys, subprocess, hashlib, json, plistlib, tempfile
from prepare import PRIVACY, BUNDLE, BUILD, require
ROOT=Path.cwd()
BASE=run_path(str(ROOT/"tests/subscriptions/customer-device/signing-contract.py"))
SIGNER=run_path(str(ROOT/"scripts/verify-staging-ios.py"))
TEAM=BASE["TEAM"]
FORBIDDEN={"public","capacitor.config.json","config.xml","Main.storyboardc","PlugIns","Watch","Frameworks"}
def identity(info):
    require(info.get("CFBundleIdentifier")==BUNDLE and info.get("CFBundleDisplayName")=="SOLAPATH Staging"
            and info.get("CFBundleVersion")==BUILD and info.get("CFBundleShortVersionString")=="0.3.1"
            and info.get("CFBundleSupportedPlatforms")==["iPhoneOS"] and info.get("DTSDKName")=="iphoneos27.2"
            and info.get("MinimumOSVersion")=="16.0" and info.get("CFBundleExecutable")=="App"
            and info.get("SolapathScreenshotOnly") is True)
    require(not any(k in info for k in ("CFBundleURLTypes","UIBackgroundModes","NSMicrophoneUsageDescription","UIMainStoryboardFile","SolapathInternalCheckoutDiagnostic","SolapathProductionCheckout","SolapathStagingFamilySandboxCheckout","SolapathCustomerSandboxOnly")))
    scene=info["UIApplicationSceneManifest"]["UISceneConfigurations"]["UIWindowSceneSessionRoleApplication"][0]
    require("UISceneStoryboardFile" not in scene)
def resources(app):
    require(app.is_dir() and not app.is_symlink())
    identity(plistlib.loads((app/"Info.plist").read_bytes()))
    require(not any(p.name in FORBIDDEN for p in app.iterdir()))
    require(plistlib.loads((app/"PrivacyInfo.xcprivacy").read_bytes())==PRIVACY)
    expected={}
    for p in app.rglob("*"):
        require(not p.is_symlink())
        if p.is_file():
            name=p.relative_to(app).as_posix()
            if name in ("App","Info.plist","embedded.mobileprovision") or name.startswith("_CodeSignature/"):continue
            require(not name.endswith((".dylib",".so",".js",".html",".bundle")) and not any(part.endswith((".framework",".appex")) for part in p.parts))
            expected[name]=hashlib.sha256(p.read_bytes()).hexdigest()
    require("PrivacyInfo.xcprivacy" in expected)
    return expected
def binary(app):
    require(subprocess.check_output(["xcrun","lipo","-archs",str(app/"App")],text=True).split()==["arm64"])
    links=subprocess.check_output(["xcrun","otool","-L",str(app/"App")],text=True).splitlines()[1:]
    require(bool(links) and all(line.strip().startswith(("/System/Library/","/usr/lib/","@rpath/libswift")) for line in links))
    require(not any("Capacitor" in line or "WebKit" in line for line in links))
def unsigned(app):
    require(not (app/"embedded.mobileprovision").exists() and not (app/"_CodeSignature").exists())
    result=resources(app);binary(app)
    return result
def verify(ipa,un,opts_path):
    opts=plistlib.loads(opts_path.read_bytes());BASE["check_options"](opts)
    before=unsigned(un)
    with tempfile.TemporaryDirectory() as folder:
        signed=BASE["inspect_archive"](ipa,Path(folder))
        require(resources(signed)==before)
        binary(signed)
        subprocess.run(["codesign","--verify","--deep","--strict",str(signed)],check=True)
        profile=plistlib.loads(subprocess.check_output(["security","cms","-D","-i",str(signed/"embedded.mobileprovision")]))
        rights=plistlib.loads(subprocess.check_output(["codesign","-d","--entitlements",":-",str(signed)],stderr=subprocess.DEVNULL))
        now=datetime.now(timezone.utc)
        SIGNER["check_signed"](plistlib.loads((signed/"Info.plist").read_bytes()),rights,profile,int(BUILD),opts,now)
        SIGNER["verify_signer"](signed,profile,TEAM,now)
    return {"status":"LOCAL_SIGNED_STAGING_SCREENSHOT_ONLY","bundle":BUNDLE,"buildNumber":int(BUILD),
            "sourceCommit":subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip(),
            "sourceTree":subprocess.check_output(["git","rev-parse","HEAD^{tree}"],text=True).strip(),
            "ipaSha256":BASE["sha"](ipa),"signedInternalOnly":True,"signedResourcesMatchUnsigned":True,
            "noCommerce":True,"upload":False,"assignment":False,"physicalQualified":False}
if __name__=="__main__":
    require(sys.platform=="darwin")
    if len(sys.argv)==3 and sys.argv[1]=="unsigned":
        print("Unsigned native screenshot resources:",len(unsigned(Path(sys.argv[2]))))
    elif len(sys.argv)==5 and sys.argv[1]=="verify":
        print(json.dumps(verify(*map(Path,sys.argv[2:]))))
    else:raise ValueError("wrong_arguments")
