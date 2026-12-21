"""Retarget only a disposable exact upstream checkout. No signing or network."""
from pathlib import Path
import hashlib
import plistlib
import re
import sys

HERE=Path(__file__).resolve().parent
BUNDLE="com.rfgforge.solapath.staging"
BUILD="366"
ORIGINAL={
 "App.xcodeproj/project.pbxproj":"63d01adfd66a05165a2315af5a6078a435e36be8",
 "App/Info.plist":"6d4f82ac2e598e6e91aa8485fe28ede96bd42a08",
 "App/AppDelegate.swift":"46c6aaac665de4ec062e84abc35d8f7dd995db42",
 "App/SceneDelegate.swift":"f352e1e9592996633ba4ff94d4e879554638862a",
 "App/App.entitlements":"28c29bf6d8bbe48295882d2596e462f442399ffd",
}
PRIVACY={"NSPrivacyTracking":False,"NSPrivacyTrackingDomains":[],
         "NSPrivacyCollectedDataTypes":[],"NSPrivacyAccessedAPITypes":[]}
def require(x):
    if not x: raise ValueError("screenshot_package_refused")
def gitsha(data):
    return hashlib.sha1(f"blob {len(data)}\0".encode()+data).hexdigest()
def replace_once(s,a,b):
    require(s.count(a)==1)
    return s.replace(a,b)
def project(s):
    # Strip all original JS/Capacitor packages, bridge resources and main storyboard.
    for section in ("XCLocalSwiftPackageReference","XCSwiftPackageProductDependency"):
        s,n=re.subn(r"/\* Begin "+section+r" section \*/.*?/\* End "+section+r" section \*/\n","",s,flags=re.S)
        require(n==1)
    s,n=re.subn(r"\t\t504EC30B1FED79650016851F /\* Main.storyboard \*/ = \{.*?\n\t\t\};\n","",s,flags=re.S)
    require(n==1)
    for token in ("4D22ABE9","4D22ABE8","D4C12C0A","50379B22","50379B23","504EC30B","504EC30C","504EC30D","50B271D0","50B271D1","2FAD9762","2FAD9763","958DCC72"):
        lines=s.splitlines(keepends=True)
        require(any(token in line for line in lines))
        s="".join(line for line in lines if token not in line)
    require(s.count("PRODUCT_BUNDLE_IDENTIFIER = com.rfgforge.solapath;")==2)
    s=s.replace("PRODUCT_BUNDLE_IDENTIFIER = com.rfgforge.solapath;","PRODUCT_BUNDLE_IDENTIFIER = "+BUNDLE+";")
    require(s.count("CURRENT_PROJECT_VERSION = 272;")==2)
    s=s.replace("CURRENT_PROJECT_VERSION = 272;","CURRENT_PROJECT_VERSION = "+BUILD+";")
    require(s.count("IPHONEOS_DEPLOYMENT_TARGET = 15.0;")==4)
    s=s.replace("IPHONEOS_DEPLOYMENT_TARGET = 15.0;","IPHONEOS_DEPLOYMENT_TARGET = 16.0;")
    s=replace_once(s,"/* Begin PBXBuildFile section */","/* Begin PBXBuildFile section */\n\t\tA36600000000000000000001 = {isa = PBXBuildFile; fileRef = A36600000000000000000002; };")
    s=replace_once(s,"/* Begin PBXFileReference section */","/* Begin PBXFileReference section */\n\t\tA36600000000000000000002 = {isa = PBXFileReference; lastKnownFileType = text.xml; path = PrivacyInfo.xcprivacy; sourceTree = \"<group>\"; };")
    s=replace_once(s,"\t\t\t\t504EC3131FED79650016851F /* Info.plist */,","\t\t\t\t504EC3131FED79650016851F /* Info.plist */,\n\t\t\t\tA36600000000000000000002,")
    s=replace_once(s,"\t\t\t\t504EC3121FED79650016851F /* LaunchScreen.storyboard in Resources */,","\t\t\t\t504EC3121FED79650016851F /* LaunchScreen.storyboard in Resources */,\n\t\t\t\tA36600000000000000000001,")
    require(not any(x in s for x in ("CapApp-SPM","Main.storyboard","capacitor.config","public in Resources","config.xml","debug.xcconfig")))
    return s
def prepare(native):
    for name,digest in ORIGINAL.items():
        p=native/name
        require(p.is_file() and not p.is_symlink() and gitsha(p.read_bytes())==digest)
    p=native/"App.xcodeproj/project.pbxproj"
    output=project(p.read_text())
    info=plistlib.loads((native/"App/Info.plist").read_bytes())
    for key in ("CAPACITOR_DEBUG","UIMainStoryboardFile","CFBundleURLTypes","UIBackgroundModes","NSMicrophoneUsageDescription"):
        require(key in info)
        del info[key]
    scene=info["UIApplicationSceneManifest"]["UISceneConfigurations"]["UIWindowSceneSessionRoleApplication"][0]
    require(scene.pop("UISceneStoryboardFile")=="Main")
    scene["UISceneConfigurationName"]="Screenshot"
    info["CFBundleDisplayName"]="SOLAPATH Staging"
    info["SolapathScreenshotOnly"]=True
    for key in ("SolapathInternalCheckoutDiagnostic","SolapathProductionCheckout","SolapathStagingFamilySandboxCheckout","SolapathCustomerSandboxOnly"):
        require(key not in info)
    require(not (native/"App/PrivacyInfo.xcprivacy").exists())
    p.write_text(output)
    for name in ("AppDelegate.swift","SceneDelegate.swift"):
        (native/"App"/name).write_bytes((HERE/name).read_bytes())
    (native/"App/Info.plist").write_bytes(plistlib.dumps(info))
    (native/"App/App.entitlements").write_bytes(plistlib.dumps({}))
    (native/"App/PrivacyInfo.xcprivacy").write_bytes(plistlib.dumps(PRIVACY))
if __name__=="__main__":
    require(len(sys.argv)==2)
    prepare(Path(sys.argv[1]))
    print("Exact native screenshot-only project prepared; no commerce bridge or web resources")
