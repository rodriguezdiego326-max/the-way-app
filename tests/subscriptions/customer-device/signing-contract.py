"""Fail-closed *review* checks for an owner-only customer fixture archive.
This module contains no upload, provisioning, deployment or Apple API calls.
A separate authorized controller must surround it with fresh owner audience,
actual verified synthetic fixture binding, source/toolchain checks and spend cap.
"""
from pathlib import Path
from datetime import datetime, timezone
import hashlib
import importlib.util
import json
import plistlib
import subprocess
import tempfile
import zipfile

BUNDLE = "com.rfgforge.solapath.staging"
TEAM = "7WQC9DJXPS"
BUILD = "365"  # proposed only; Apple inventory must show it is unused
VERSION = "0.3.1"
FORBIDDEN = ("CFBundleURLTypes", "SolapathInternalCheckoutDiagnostic",
             "SolapathProductionCheckout", "SolapathStagingFamilySandboxCheckout",
             "SolapathCustomerSandboxOnly")

def check(ok):
    if not ok:
        raise ValueError("customer_device_signing_contract_failed")

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def check_options(opts):
    profiles=opts.get("provisioningProfiles")
    check(opts.get("testFlightInternalTestingOnly") is True and
          opts.get("method") in ("app-store","app-store-connect") and
          opts.get("destination")=="export" and
          opts.get("manageAppVersionAndBuildNumber") is False and
          opts.get("teamID")==TEAM and isinstance(profiles,dict) and
          set(profiles)=={BUNDLE} and isinstance(profiles[BUNDLE],str) and profiles[BUNDLE].strip())

def check_identity(info):
    check(info.get("CFBundleIdentifier")==BUNDLE and
          info.get("CFBundleDisplayName")=="SOLAPATH Staging" and
          info.get("CFBundleVersion")==BUILD and info.get("CFBundleShortVersionString")==VERSION and
          info.get("CFBundleSupportedPlatforms")==["iPhoneOS"] and
          info.get("DTSDKName")=="iphoneos27.2" and info.get("MinimumOSVersion")=="15.0" and
          info.get("CFBundleExecutable")=="App" and
          not any(flag in info for flag in FORBIDDEN))

def check_config(config):
    check(config.get("appId")==BUNDLE and config.get("appName")=="SOLAPATH Staging" and
          not config.get("server",{}).get("url") and not config.get("server",{}).get("allowNavigation") and
          not config.get("plugins",{}).get("CapacitorHttp",{}).get("enabled"))
    classes=config.get("packageClassList")
    check(isinstance(classes,list) and classes.count("SermonRecorderPlugin")==1 and
          "AppleSubscriptionsPlugin" not in classes)

def web_manifest(root):
    check(root.is_dir() and not root.is_symlink())
    result={}
    for p in root.rglob("*"):
        check(not p.is_symlink())
        if p.is_file():
            name=p.relative_to(root).as_posix()
            if name in ("cordova.js","cordova_plugins.js") and p.stat().st_size==0:
                continue
            result[name]=sha(p)
        else:
            check(p.is_dir())
    check("index.html" in result and any(name.startswith("assets/") and name.endswith(".js") for name in result))
    return result

def privacy_manifest(app):
    files={}
    recorder=[]
    for p in app.rglob("PrivacyInfo.xcprivacy"):
        check(p.is_file() and not p.is_symlink())
        name=p.relative_to(app).as_posix()
        data=plistlib.loads(p.read_bytes())
        check(isinstance(data,dict))
        files[name]=sha(p)
        if name.startswith("SermonRecorder_SermonRecorderPlugin.bundle/"):
            recorder.append(data)
    check(len(recorder)==1)
    categories=recorder[0].get("NSPrivacyAccessedAPITypes",[])
    check(any(x.get("NSPrivacyAccessedAPIType")=="NSPrivacyAccessedAPICategoryFileTimestamp" and
              x.get("NSPrivacyAccessedAPITypeReasons")==["C617.1"] for x in categories))
    return files

def check_unsigned(app,dist):
    check(not (app/"embedded.mobileprovision").exists() and not (app/"_CodeSignature").exists())
    check_identity(plistlib.loads((app/"Info.plist").read_bytes()))
    check_config(json.loads((app/"capacitor.config.json").read_text()))
    check(web_manifest(app/"public")==web_manifest(dist))
    check(subprocess.check_output(["xcrun","lipo","-archs",str(app/"App")],text=True).split()==["arm64"])
    return privacy_manifest(app)

def check_resources(signed,unsigned,dist):
    # Require the exact same-run unsigned app, rather than a prior package
    # with a similar UI. StoreKit approval is not implied by this fixture.
    for app in (signed,unsigned):
        check(app.is_dir() and not app.is_symlink() and not (app/"PlugIns").exists() and not (app/"Watch").exists())
        check_identity(plistlib.loads((app/"Info.plist").read_bytes()))
        check_config(json.loads((app/"capacitor.config.json").read_text()))
    check(web_manifest(signed/"public")==web_manifest(unsigned/"public")==web_manifest(dist))
    for name in ("capacitor.config.json",):
        a,b=signed/name,unsigned/name
        check(a.is_file() and b.is_file() and not a.is_symlink() and not b.is_symlink() and sha(a)==sha(b))
    check(privacy_manifest(signed)==privacy_manifest(unsigned))
    return {"webFiles":len(web_manifest(dist)),"signedResourcesMatchUnsigned":True}

def inspect_archive(ipa,output):
    # Only a single safe app archive. Reject linked files, path traversal,
    # duplicate entries and excessive archive size before any extraction.
    with zipfile.ZipFile(ipa) as archive:
        entries=archive.infolist()
        check(0<len(entries)<=15000)
        names=set()
        total=0
        app_roots=set()
        for e in entries:
            p=Path(e.filename)
            check(not p.is_absolute() and ".." not in p.parts and "\\" not in e.filename and
                  p.as_posix()==e.filename.rstrip("/") and p.as_posix() not in names and (e.external_attr>>16)&0o170000!=0o120000)
            check((e.external_attr>>16)&0o170000 in (0,0o100000,0o040000))
            if p.parts[0]=="Payload" and len(p.parts)>=2:
                check(p.parts[1]=="App.app")
            names.add(p.as_posix())
            total+=e.file_size
            check(total<=1024*1024*1024)
            if len(p.parts)>=2 and p.parts[0]=="Payload" and p.parts[1].endswith(".app"):
                app_roots.add(p.parts[1])
        check(app_roots=={"App.app"})
        archive.extractall(output)
    return output/"Payload/App.app"

def verify(ipa,unsigned,dist,options_path,repo):
    """Mac-only final verifier; invokes platform code-signing tools, not network."""
    from sys import platform
    check(platform=="darwin")
    opts=plistlib.loads(options_path.read_bytes())
    check_options(opts)
    spec=importlib.util.spec_from_file_location("staging_verifier",repo/"scripts/verify-staging-ios.py")
    signer=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(signer)
    with tempfile.TemporaryDirectory() as folder:
        signed=inspect_archive(ipa,Path(folder))
        evidence=check_resources(signed,unsigned,dist)
        subprocess.run(["codesign","--verify","--deep","--strict",str(signed)],check=True)
        profile=plistlib.loads(subprocess.check_output(["security","cms","-D","-i",str(signed/"embedded.mobileprovision")]))
        rights=plistlib.loads(subprocess.check_output(["codesign","-d","--entitlements",":-",str(signed)],stderr=subprocess.DEVNULL))
        info=plistlib.loads((signed/"Info.plist").read_bytes())
        now=datetime.now(timezone.utc)
        signer.check_signed(info,rights,profile,int(BUILD),opts,now)
        signer.verify_signer(signed,profile,TEAM,now)
        check(subprocess.check_output(["xcrun","lipo","-archs",str(signed/"App")],text=True).split()==["arm64"])
        subprocess.run(["node",str(repo/"scripts/verify-scripture-assets.mjs"),str(signed/"public/bible")],check=True,stdout=subprocess.DEVNULL)
        return {"bundleId":BUNDLE,"buildNumber":int(BUILD),"version":VERSION,"internalOnly":True,
                "ipaSha256":sha(ipa),"sourceVerificationRequired":True,**evidence,
                "appleUploaded":False,"physicalQualified":False,"releaseReady":False}

if __name__=="__main__":
    import sys
    check(len(sys.argv)==7 and sys.argv[1]=="verify")
    print(json.dumps(verify(*map(Path,sys.argv[2:]))))
