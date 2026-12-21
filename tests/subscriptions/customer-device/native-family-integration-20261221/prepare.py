"""Explicit disposable native qualification packager. No signing, upload, or branch changes."""
from datetime import datetime, timezone, timedelta
from pathlib import Path
import hashlib, json, plistlib, re, runpy, subprocess, sys, uuid

HERE=Path(__file__).resolve().parent
BUNDLE="com.rfgforge.solapath.staging"
SOURCE="plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift"
SOURCE_BLOB="60e7175d67fdbb3d098851e5ec356e29a97d3048"
CLASS="SandboxFamilyQualificationPlugin"
FLAG="SolapathSandboxFamilyQualification"
OLD_FLAGS={"SolapathInternalCheckoutDiagnostic","SolapathProductionCheckout","SolapathStagingFamilySandboxCheckout","SolapathCustomerSandboxOnly"}
MARKER="private static let compiled = false // QUALIFICATION_COMPILE_MARKER"
def require(b,message):
    if not b: raise ValueError(message)
def sha(data):return hashlib.sha256(data).hexdigest()
def gitblob(data):return hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()
def uid(s):
    try:return isinstance(s,str) and str(uuid.UUID(s))==s and uuid.UUID(s).int!=0
    except (ValueError,TypeError,AttributeError):return False
def manifest(raw,digest,now):
    require(re.fullmatch(r"[0-9a-f]{64}",digest or "") and sha(raw)==digest,"Manifest digest mismatch")
    def distinct(pairs):
        d={}
        for k,v in pairs:
            require(k not in d,"Duplicate manifest field");d[k]=v
        return d
    v=json.loads(raw,object_pairs_hook=distinct)
    require(isinstance(v,dict) and set(v)=={"runId","ownerId","adultId","build","expiresAt","publicKey"},"Unexpected manifest keys")
    require(all(uid(v[x]) for x in ("runId","ownerId","adultId")) and len({v[x] for x in ("runId","ownerId","adultId")})==3,"Identity binding required")
    require("38bd8279-0a13-462b-9563-45d5c830ea5d" not in v.values(),"Historical fixture forbidden")
    require(isinstance(v["build"],str) and re.fullmatch(r"[1-9][0-9]{0,8}",v["build"]) and int(v["build"])>365,"Allocate a new build; no fixed placeholder")
    require(isinstance(v["publicKey"],str) and re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]{12,300}",v["publicKey"]),"Only the Staging publishable API key")
    require(isinstance(v["expiresAt"],str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z",v["expiresAt"]),"UTC expiration required")
    expiry=datetime.strptime(v["expiresAt"],"%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    require(now<expiry<=now+timedelta(hours=24),"Expired or excessive binary binding")
    return v
def web_manifest(root):
    require(root.is_dir() and not root.is_symlink(),"Missing web root")
    out={}
    for p in root.rglob("*"):
        require(not p.is_symlink(),"Web symlink denied")
        if p.is_file():
            name=p.relative_to(root).as_posix()
            if name in ("cordova.js","cordova_plugins.js") and not p.stat().st_size:continue
            require(name=="index.html" or re.fullmatch(r"assets/[A-Za-z0-9_.-]+\.(js|css)",name),"Unexpected web file")
            out[name]=sha(p.read_bytes())
    require("index.html" in out and any(x.endswith(".js") for x in out),"Empty web payload")
    require("connect-src 'none'" in (root/"index.html").read_text(),"No-network CSP required")
    return out
def check_config(v):
    require(v.get("appId")==BUNDLE and v.get("appName")=="SOLAPATH Staging","Wrong app identity")
    require(v.get("server")=={"androidScheme":"https"} and v.get("packageClassList")==[CLASS],"Unexpected native route or registration")
    require(not v.get("plugins",{}).get("CapacitorHttp",{}).get("enabled"),"Native bypass")
def check_info(info,binding):
    require(info.get("CFBundleIdentifier")==BUNDLE and info.get("CFBundleDisplayName")=="SOLAPATH Staging" and info.get("CFBundleVersion")==binding["build"],"Wrong binary identity")
    require(info.get(FLAG)==binding and not (OLD_FLAGS & info.keys()) and "CFBundleURLTypes" not in info,"Unexpected checkout or URL scheme")
def prepare(root,binding):
    root=root.resolve()
    require((root/".git").exists(),"Disposable repository checkout required")
    old=root/SOURCE
    require(old.is_file() and gitblob(old.read_bytes())==SOURCE_BLOB,"Unexpected old plugin source")
    require(set(p.name for p in old.parent.glob("*.swift"))=={old.name},"Unexpected subscription target sources")
    stage=runpy.run_path(str(root/"scripts/verify-staging-ios.py"))
    stage["check_plugin"]()
    native=root/"ios/App/App";config=native/"capacitor.config.json";info=native/"Info.plist"
    before=json.loads(config.read_text())
    require(before.get("packageClassList",[]).count("AppleSubscriptionsPlugin")==1 and CLASS not in before.get("packageClassList",[]),"Unexpected base native registration")
    require(not (OLD_FLAGS & plistlib.loads(info.read_bytes()).keys()) and FLAG not in plistlib.loads(info.read_bytes()),"Existing checkout switches forbidden")
    require(web_manifest(root/"dist")==web_manifest(native/"public"),"Capacitor web bytes changed")
    content=(HERE/"SandboxFamilyQualificationPlugin.swift").read_text()
    require(content.count(MARKER)==1,"Native compile marker changed")
    stage["prepare"](int(binding["build"]))
    current=json.loads(config.read_text());current["packageClassList"]=[CLASS]
    # Remove all unused native bridge configuration; the dedicated bridge is the only class.
    current["plugins"]={}
    check_config(current);config.write_text(json.dumps(current))
    metadata=plistlib.loads(info.read_bytes())
    require(not (OLD_FLAGS & metadata.keys()) and "CFBundleURLTypes" not in metadata,"Unexpected checkout switches")
    metadata[FLAG]=binding;info.write_bytes(plistlib.dumps(metadata))
    require(plistlib.loads((native/"App.entitlements").read_bytes())=={},"Unexpected native entitlements")
    old.unlink()
    (old.parent/(CLASS+".swift")).write_text(content.replace(MARKER,MARKER.replace("false","true")))
    require(set(p.name for p in old.parent.glob("*.swift"))=={CLASS+".swift"},"Regular commerce source still present")
    print("Dedicated Staging bridge prepared; old commerce source removed from disposable checkout. No signing or upload.")
def verify_signed(root,app,binding,options):
    stage=runpy.run_path(str(root/"scripts/verify-staging-ios.py"))
    info=plistlib.loads((app/"Info.plist").read_bytes());check_info(info,binding)
    check_config(json.loads((app/"capacitor.config.json").read_text()))
    require(web_manifest(root/"dist")==web_manifest(app/"public"),"Packaged web payload mismatch")
    require(info.get("DTSDKName")=="iphoneos27.2" and info.get("MinimumOSVersion") in ("15.0","17.0"),"Unqualified SDK")
    profile=plistlib.loads(subprocess.check_output(["security","cms","-D","-i",str(app/"embedded.mobileprovision")]))
    rights=plistlib.loads(subprocess.check_output(["codesign","-d","--entitlements",":-",str(app)]))
    now=datetime.now(timezone.utc)
    stage["check_signed"](info,rights,profile,int(binding["build"]),options,now)
    stage["verify_signer"](app,profile,options["teamID"],now)
    exe=app/info["CFBundleExecutable"]
    require(subprocess.check_output(["xcrun","lipo","-archs",str(exe)],text=True).split()==["arm64"],"Unexpected arch")
    symbols=subprocess.check_output(["strings",str(exe)],text=True,errors="replace")
    require(CLASS in symbols and "AppleSubscriptionsPlugin" not in symbols,"Unexpected commerce bridge binary")
    # Caller must additionally verify Apple owner-only group/inventory; this script never uploads.
    print("Dedicated signed Staging identity, internal-only export, profile, certificate, web manifest and bridge PASS.")
def main(args):
    if len(args) not in (4,6) or args[0] not in ("--prepare-isolated","--verify-signed"):
        raise SystemExit("Expected --prepare-isolated ROOT MANIFEST SHA256 or --verify-signed ROOT MANIFEST SHA256 APP EXPORT_OPTIONS")
    root=Path(args[1]).resolve()
    v=manifest(Path(args[2]).read_bytes(),args[3],datetime.now(timezone.utc))
    if args[0]=="--prepare-isolated" and len(args)==4:prepare(root,v)
    elif args[0]=="--verify-signed" and len(args)==6:verify_signed(root,Path(args[4]),v,plistlib.loads(Path(args[5]).read_bytes()))
    else:raise SystemExit("Invalid mode")
if __name__=="__main__":main(sys.argv[1:])
