"""Verify unsigned isolated Xcode product; never treat this as hardware PASS."""
import hashlib,json,plistlib,sys
from pathlib import Path
from prepare_project import BUNDLE,CACHE_SHA

def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def verify(app, manifest):
    assert manifest["bundleId"]==BUNDLE and manifest["shippingCacheSha256"]==CACHE_SHA
    assert app.is_dir() and not app.is_symlink()
    info=plistlib.loads((app/"Info.plist").read_bytes())
    assert info["CFBundleIdentifier"]==BUNDLE and info["CFBundleExecutable"]=="HardwareProtectionFixture"
    assert info["CFBundlePackageType"]=="APPL" and info["CFBundleVersion"]=="1"
    assert info.get("MinimumOSVersion")=="17.0" and info["UIDeviceFamily"]==[1]
    # No account, permissions, custom capabilities, sharing of fixture files
    forbidden={"NSMicrophoneUsageDescription","NSCameraUsageDescription","NSLocalNetworkUsageDescription",
       "NSAppTransportSecurity","UIBackgroundModes","CFBundleURLTypes","UIFileSharingEnabled","LSSupportsOpeningDocumentsInPlace"}
    assert not forbidden.intersection(info)
    assert not any((app/k).exists() for k in ("_CodeSignature","embedded.mobileprovision","Frameworks","PlugIns"))
    assert not any(p.is_symlink() for p in app.rglob("*"))
    assert sha(app/"generated.m4a")==manifest["fixtureSha256"]
    assert (app/"Assets.car").is_file()
    binary=app/info["CFBundleExecutable"]
    assert binary.is_file() and binary.stat().st_size>1024
    return dict(manifest,productInfoSha256=sha(app/"Info.plist"),executableSha256=sha(binary),
                compiledAssetsSha256=sha(app/"Assets.car"),architecture="arm64",
                unsignedApplicationPackageVerified=True,physicalQualification=False,
                lockEnforcementVerified=False,shareVerified=False,releaseReady=False,realProviderCalls=0)

if __name__=="__main__":
    app,manifest,output=sys.argv[1:]
    result=verify(Path(app),json.loads(Path(manifest).read_text()))
    Path(output).write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result))
