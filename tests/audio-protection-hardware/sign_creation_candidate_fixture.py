"""Isolated Xcode packaging/signing checks; no authority to upload or assign."""
from datetime import datetime, timezone
import hashlib,json,os,plistlib,re,subprocess,sys,tempfile,zipfile
from pathlib import Path
from prepare_project import BUNDLE,CACHE_SHA,PROJECT,sha
from verify_creation_candidate_package import verify as verify_unsigned
from prepare_creation_candidate_project import HARNESS_SHA,CANDIDATE_SHA
QUALIFIED_SOURCE="56f6cdc68259bebe2da30df43b783f9dda61f9de"
TEAM="7WQC9DJXPS"
PROFILE="SOLAPATH Protection Fixture App Store"
PRIVACY={"NSPrivacyTracking":False,"NSPrivacyTrackingDomains":[],"NSPrivacyCollectedDataTypes":[],
 "NSPrivacyAccessedAPITypes":[{"NSPrivacyAccessedAPIType":"NSPrivacyAccessedAPICategoryFileTimestamp","NSPrivacyAccessedAPITypeReasons":["C617.1"]}]}
FORBIDDEN={"NSMicrophoneUsageDescription","NSCameraUsageDescription","NSLocalNetworkUsageDescription","NSSpeechRecognitionUsageDescription",
 "NSAppTransportSecurity","UIBackgroundModes","CFBundleURLTypes","UIFileSharingEnabled","LSSupportsOpeningDocumentsInPlace"}
def require(ok,reason):
    if not ok: raise ValueError(reason)
def replace_one(value,old,new):
    require(value.count(old)==1,"unexpected generator structure")
    return value.replace(old,new)
def validate_creation(manifest):
    require(manifest.get("creationProtectedFileCandidate") is True and manifest.get("directoryProtectionClaimed") is False and manifest.get("candidateOnly") is True and manifest.get("shippingCacheByteIdenticalInCandidateBinary") is False and manifest.get("priorShippingCacheSha256")==CACHE_SHA and manifest.get("candidateHarnessSha256")==HARNESS_SHA and manifest.get("candidateCacheSha256")==CANDIDATE_SHA,"wrong candidate identity")
def add_privacy(root,manifest):
    validate_creation(manifest)
    p=root/"HardwareProtectionFixture.xcodeproj"/"project.pbxproj"
    text=p.read_text()
    require(text==PROJECT and manifest["projectSha256"]==sha(p),"unreviewed project generator")
    changes=[
      ("  200000000000000000000001 =","  100000000000000000000005 = {isa = PBXBuildFile; fileRef = 200000000000000000000007; };\n  200000000000000000000001 ="),
      ("  300000000000000000000001 =","  200000000000000000000007 = {isa = PBXFileReference; lastKnownFileType = text.xml; path = PrivacyInfo.xcprivacy; sourceTree = \"<group>\"; };\n  300000000000000000000001 ="),
      ("200000000000000000000006,300000000000000000000002","200000000000000000000006,200000000000000000000007,300000000000000000000002"),
      ("100000000000000000000003,100000000000000000000004","100000000000000000000003,100000000000000000000004,100000000000000000000005")]
    for old,new in changes:text=replace_one(text,old,new)
    p.write_text(text)
    info=root/"Info.plist";data=plistlib.loads(info.read_bytes())
    require(not FORBIDDEN.intersection(data),"unexpected Info permission")
    data["ITSAppUsesNonExemptEncryption"]=False
    info.write_bytes(plistlib.dumps(data))
    privacy=root/"PrivacyInfo.xcprivacy";privacy.write_bytes(plistlib.dumps(PRIVACY))
    return dict(manifest,projectSha256=sha(p),privacyManifestSha256=sha(privacy))
def verify_privacy(app):
    require(plistlib.loads((app/"PrivacyInfo.xcprivacy").read_bytes())==PRIVACY,"privacy manifest differs")
    info=plistlib.loads((app/"Info.plist").read_bytes())
    require(info.get("ITSAppUsesNonExemptEncryption") is False and not FORBIDDEN.intersection(info),"unexpected app capability")
    return info
def enable_signing(root,manifest):
    p=root/"HardwareProtectionFixture.xcodeproj"/"project.pbxproj"
    require(sha(p)==manifest["projectSha256"],"unsigned project changed")
    data=p.read_text()
    for old,new in [("CODE_SIGNING_ALLOWED = NO;","CODE_SIGNING_ALLOWED = YES;"),
       ("CODE_SIGNING_REQUIRED = NO;","CODE_SIGNING_REQUIRED = YES;"),
       ("CURRENT_PROJECT_VERSION = 1;","CURRENT_PROJECT_VERSION = 5;"),
       ('CODE_SIGN_IDENTITY = "";','CODE_SIGN_IDENTITY = "Apple Distribution";')]:
        data=replace_one(data,old,new)
    p.write_text(data)
def check_options(opts):
    profiles=opts.get("provisioningProfiles")
    require(opts.get("testFlightInternalTestingOnly") is True and opts.get("method") in ("app-store","app-store-connect")
     and opts.get("destination")=="export" and opts.get("manageAppVersionAndBuildNumber") is False and opts.get("teamID")==TEAM and isinstance(profiles,dict) and set(profiles)=={BUNDLE}
     and isinstance(profiles[BUNDLE],str) and profiles[BUNDLE],"internal-only export options invalid")
def utc(d):
    require(isinstance(d,datetime),"profile validity missing")
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
def check_identity(info,rights,profile,opts,now):
    check_options(opts);app_id=TEAM+"."+BUNDLE;e=profile.get("Entitlements",{})
    require(info.get("CFBundleIdentifier")==BUNDLE and info.get("CFBundleExecutable")=="HardwareProtectionFixture"
      and info.get("CFBundleVersion")=="5" and info.get("CFBundleShortVersionString")=="1.0"
      and info.get("UIDeviceFamily")==[1] and info.get("MinimumOSVersion")=="17.0"
      and info.get("CFBundleSupportedPlatforms")==["iPhoneOS"] and info.get("CFBundlePackageType")=="APPL"
      and not FORBIDDEN.intersection(info) and info.get("ITSAppUsesNonExemptEncryption") is False,"bad signed identity")
    require(set(rights)<={"application-identifier","com.apple.developer.team-identifier","get-task-allow","beta-reports-active","keychain-access-groups"}
      and rights.get("application-identifier")==app_id and rights.get("com.apple.developer.team-identifier")==TEAM
      and rights.get("get-task-allow",False) is False and rights.get("keychain-access-groups",[app_id])==[app_id],"unexpected app entitlements")
    require(profile.get("TeamIdentifier")==[TEAM] and profile.get("Name")==PROFILE and opts["provisioningProfiles"][BUNDLE] in (profile.get("UUID"),profile.get("Name"))
      and e.get("application-identifier")==app_id and e.get("com.apple.developer.team-identifier")==TEAM
      and e.get("get-task-allow") is False and e.get("beta-reports-active") is True
      and "ProvisionedDevices" not in profile and not profile.get("ProvisionsAllDevices")
      and utc(profile.get("CreationDate"))<=now<utc(profile.get("ExpirationDate")),"wrong distribution profile")
def verify_ipa(ipa,opts,manifest,unsigned):
    validate_creation(manifest);validate_creation(unsigned)
    require(all(unsigned.get(k)==v for k,v in manifest.items()),"unsigned manifest mismatch")
    require(manifest["projectSha256"]=="f930350d91f0fb1a806fe6e732deccaf2c2b343385e5a12c6e6b05cead3a3c80" and manifest["privacyManifestSha256"]=="37f23fa7aabe84ee3c9a1f162c2c036612e5142aa6e3ce1dfc711161572d3131","generated project or privacy mismatch")
    harness=Path(__file__).with_name("ProtectionFixtureCreationCandidate.swift").read_text()
    require(hashlib.sha256(harness.encode()).hexdigest()==HARNESS_SHA,"unexpected creation harness")
    generated=harness.replace("SOURCE_COMMIT_PLACEHOLDER",manifest["sourceCommit"]).replace("CACHE_SHA_PLACEHOLDER",manifest["candidateCacheSha256"]).replace("FIXTURE_SHA_PLACEHOLDER",manifest["fixtureSha256"])
    require(hashlib.sha256(generated.encode()).hexdigest()==manifest["generatedHarnessSha256"],"generated harness mismatch")
    require(unsigned.get("unsignedApplicationPackageVerified") is True and unsigned.get("sourceCommit")==manifest["sourceCommit"]
            and unsigned.get("fixtureSha256")==manifest["fixtureSha256"] and unsigned.get("realProviderCalls")==0
            and unsigned.get("physicalQualification") is False and unsigned.get("lockEnforcementVerified") is False and unsigned.get("shareVerified") is False and unsigned.get("releaseReady") is False and unsigned.get("architecture")=="arm64","unsigned evidence invalid")
    with zipfile.ZipFile(ipa) as z:
        names=z.namelist()
        require(all(not n.startswith("/") and ".." not in Path(n).parts for n in names),"unsafe IPA path")
        require(len({n.split("/")[1] for n in names if n.startswith("Payload/") and len(n.split("/"))>2})==1,"unexpected IPA app")
        require(not any((i.external_attr>>16)&0o170000==0o120000 for i in z.infolist()),"unexpected IPA link")
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(["unzip","-q",str(ipa),"-d",d],check=True)
        app,=(Path(d)/"Payload").glob("*.app")
        require(not any((app/n).exists() for n in ("Frameworks","PlugIns","Watch","AppClips")) and not any(x.is_symlink() for x in app.rglob("*")),"unexpected embedded code")
        info=verify_privacy(app);binary=app/"HardwareProtectionFixture";raw=binary.read_bytes()
        require(sha(app/"generated.m4a")==manifest["fixtureSha256"] and (app/"Assets.car").is_file(),"fixture bytes missing")
        require(all(manifest[k].encode() in raw for k in ("sourceCommit","candidateCacheSha256","fixtureSha256")),"compiled source/audio binding missing")
        require("arm64" in subprocess.check_output(["file",str(binary)],text=True),"wrong signed architecture")
        subprocess.run(["codesign","--verify","--deep","--strict",str(app)],check=True,capture_output=True)
        rights=plistlib.loads(subprocess.check_output(["codesign","-d","--entitlements",":-",str(app)],stderr=subprocess.DEVNULL))
        profile=plistlib.loads(subprocess.check_output(["security","cms","-D","-i",str(app/"embedded.mobileprovision")]))
        check_identity(info,rights,profile,opts,datetime.now(timezone.utc))
        subprocess.run(["codesign","--verify","--strict","-R",f'=anchor apple generic and certificate leaf[subject.OU] = "{TEAM}"',str(app)],check=True,capture_output=True)
        with tempfile.TemporaryDirectory() as certdir:
            subprocess.run(["codesign","-d","--extract-certificates",str(app)],cwd=certdir,check=True,capture_output=True)
            leaf=(Path(certdir)/"codesign0").read_bytes()
        require(hashlib.sha256(leaf).hexdigest()=="2e902ea4eb6e1ac1d492c48328d1d7613133ac9ac214e3e50f587a77fbaa9df1","distribution certificate changed")
        require(leaf in profile.get("DeveloperCertificates",[]) and len(profile["DeveloperCertificates"])==1,"signature not matched to existing profile certificate")
        subprocess.run(["openssl","x509","-inform","DER","-noout","-checkend","0"],input=leaf,check=True,capture_output=True)
        return dict(manifest,qualifiedCreationSource=QUALIFIED_SOURCE,buildNumber=5,version="1.0",teamId=TEAM,ipaSha256=sha(ipa),signedExecutableSha256=sha(binary),signedInternalOnly=True,
            unsignedApplicationPackageVerified=True,privacyManifestVerified=True,existingDistributionCertificateMatched=True,
            certSha256=hashlib.sha256(leaf).hexdigest(),physicalQualification=False,lockEnforcementVerified=False,shareVerified=False,releaseReady=False,realProviderCalls=0)
def write(path,obj):
    path.write_text(json.dumps(obj,indent=2)+"\n")
    print(json.dumps(obj))
if __name__=="__main__":
    mode=sys.argv[1];p=Path(sys.argv[2])
    if mode=="prepare":
        m=Path(sys.argv[3]);write(m,add_privacy(p,json.loads(m.read_text())))
    elif mode=="unsigned":
        manifest=json.loads(Path(sys.argv[3]).read_text());verify_privacy(p);write(Path(sys.argv[4]),verify_unsigned(p,manifest))
    elif mode=="enable":
        enable_signing(p,json.loads(Path(sys.argv[3]).read_text()))
    elif mode=="options":check_options(plistlib.loads(p.read_bytes()))
    elif mode=="verify":
        opts=plistlib.loads(Path(sys.argv[3]).read_bytes());manifest=json.loads(Path(sys.argv[4]).read_text());unsigned=json.loads(Path(sys.argv[5]).read_text())
        write(Path(sys.argv[6]),verify_ipa(p,opts,manifest,unsigned))
    else:raise ValueError("invalid fixture signing mode")
