"""Dedicated native Family resource/IPA gate, no signing, network or upload.

Intended to run twice in one exact manually-authorized macOS job: unsigned
build inspection and signed IPA inspection. The old 365 identity and registered
recorder contract is deliberately NOT used; reuse only common archive, privacy,
and team/profile checks.
"""
from datetime import datetime, timezone
from contextlib import redirect_stdout
from pathlib import Path
import hashlib, json, plistlib, runpy, subprocess, sys, tempfile
from prepare import BUNDLE, CLASS, check_config, check_info, manifest, require, verify_signed, web_manifest

HERE = Path(__file__).resolve().parent
BASE = runpy.run_path(str(HERE.parent / "signing-contract.py"))

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def resources(app, dist, binding):
    require(app.is_dir() and not app.is_symlink(), "Invalid app root")
    require(not (app/"PlugIns").exists() and not (app/"Watch").exists(), "Unexpected extension")
    info_path, config_path = app/"Info.plist", app/"capacitor.config.json"
    require(info_path.is_file() and not info_path.is_symlink() and config_path.is_file() and not config_path.is_symlink(), "Invalid metadata")
    info=plistlib.loads(info_path.read_bytes())
    check_info(info,binding)
    require(info.get("CFBundleShortVersionString")=="0.3.1" and
            info.get("CFBundleSupportedPlatforms")==["iPhoneOS"] and
            info.get("DTSDKName")=="iphoneos27.2" and info.get("MinimumOSVersion") in ("15.0","17.0")
            and info.get("CFBundleExecutable")=="App","Unexpected version, platform or SDK")
    check_config(json.loads(config_path.read_bytes()))
    packaged=web_manifest(app/"public")
    require(packaged==web_manifest(dist),"Web payload differs")
    exe=app/"App"
    require(exe.is_file() and not exe.is_symlink(),"Invalid executable")
    require(subprocess.check_output(["xcrun","lipo","-archs",str(exe)],text=True).split()==["arm64"],"Unexpected arch")
    symbols=subprocess.check_output(["strings",str(exe)],text=True,errors="replace")
    require(CLASS in symbols and "AppleSubscriptionsPlugin" not in symbols,"Unexpected native commerce bridge")
    privacy=BASE["privacy_manifest"](app)
    return {"web":packaged,"privacy":privacy,"config":sha(config_path),"sdk":info["DTSDKName"],
            "minimumOS":info["MinimumOSVersion"]}

def unsigned(app, dist, binding):
    require(not (app/"embedded.mobileprovision").exists() and not (app/"_CodeSignature").exists(),"Expected unsigned app")
    return resources(app,dist,binding)

def verify(root,ipa,unsigned_app,manifest_file,digest,opts_path):
    require(sys.platform=="darwin","Mac-only signed archive verification")
    binding=manifest(manifest_file.read_bytes(),digest,datetime.now(timezone.utc))
    opts=plistlib.loads(opts_path.read_bytes())
    BASE["check_options"](opts)
    baseline=unsigned(unsigned_app,root/"dist",binding)
    require(ipa.is_file() and not ipa.is_symlink() and ipa.stat().st_size<1024*1024*1024,"Invalid IPA")
    with tempfile.TemporaryDirectory() as directory:
        signed=BASE["inspect_archive"](ipa,Path(directory))
        actual=resources(signed,root/"dist",binding)
        require(actual==baseline,"Signed resources differ from same-run unsigned app")
        subprocess.run(["codesign","--verify","--deep","--strict",str(signed)],check=True)
        with redirect_stdout(sys.stderr):
            verify_signed(root,signed,binding,opts)
    commit=subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
    tree=subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD^{tree}"],text=True).strip()
    return {"status":"LOCAL_SIGNED_NATIVE_FAMILY_REVIEW","sourceCommit":commit,"sourceTree":tree,
            "bundle":BUNDLE,"buildNumber":int(binding["build"]),"manifestSha256":digest,
            "ipaSha256":sha(ipa),"signedInternalOnly":True,"signedResourcesMatchUnsigned":True,
            "privacyManifestCount":len(baseline["privacy"]),"sdk":baseline["sdk"],"minimumOS":baseline["minimumOS"],
            "upload":False,"assignment":False,"physicalQualified":False}

if __name__=="__main__":
    args=sys.argv[1:]
    if len(args)==5 and args[0]=="unsigned":
        root,app,m=map(Path,args[1:4]); b=manifest(m.read_bytes(),args[4],datetime.now(timezone.utc))
        evidence=unsigned(app,root/"dist",b)
        print(json.dumps({"unsignedVerified":True,"privacyManifestCount":len(evidence["privacy"]),"sdk":evidence["sdk"]}))
    elif len(args)==7 and args[0]=="verify":
        root,ipa,app,m=map(Path,args[1:5])
        print(json.dumps(verify(root,ipa,app,m,args[5],Path(args[6]))))
    else:
        raise SystemExit("Invalid manual verifier arguments")
