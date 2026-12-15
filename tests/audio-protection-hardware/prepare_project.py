"""Build a deterministic, isolated Xcode project from reviewed generated-only sources.

No signing, archive, install, app registration, network, or production capability.
"""
from pathlib import Path
import hashlib
import json
import plistlib
import re
import shutil
import struct
import sys
import zlib

BUNDLE = "org.solapath.fixture.audioprotection"
CACHE_SHA = "5b989bf03645efdaadfe45c056e1e9ace636da3e7c0683eb6615cfdd1fa86d8f"
HARNESS_SHA = "09de5be99850e2d373c2b27ebd840d4fa934c597e551a4736309915cc30905ca"  # replaced with exact digest below
ROOT = Path(__file__).resolve().parents[2]

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def png_icon(path):
    """Opaque, generated test-fixture icon, no external visual assets."""
    def chunk(kind, raw):
        return struct.pack(">I",len(raw))+kind+raw+struct.pack(">I",zlib.crc32(kind+raw)&0xffffffff)
    rows=[]
    for y in range(1024):
        row=bytearray()
        for x in range(1024):
            # Simple shield-like lock mark in a distinct fixture-only icon.
            body=326<=x<=698 and 490<=y<=756
            outer=((x-512)**2+(y-405)**2<=176**2 and y<510)
            inner=((x-512)**2+(y-405)**2<118**2 and y<510)
            keyhole=(x-512)**2+(y-610)**2<=32**2 or (495<=x<=529 and 610<=y<=680)
            white=(body or (outer and not inner)) and not keyhole
            row.extend((235,242,243) if white else (16,38,44))
        rows.append(b"\0"+row)
    path.write_bytes(b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",1024,1024,8,2,0,0,0))+chunk(b"IDAT",zlib.compress(b"".join(rows),9))+chunk(b"IEND",b""))

PROJECT = r'''// !$*UTF8*$!
{
 archiveVersion = 1;
 classes = {};
 objectVersion = 56;
 objects = {
  100000000000000000000001 = {isa = PBXBuildFile; fileRef = 200000000000000000000001; };
  100000000000000000000002 = {isa = PBXBuildFile; fileRef = 200000000000000000000002; };
  100000000000000000000003 = {isa = PBXBuildFile; fileRef = 200000000000000000000003; };
  100000000000000000000004 = {isa = PBXBuildFile; fileRef = 200000000000000000000004; };
  200000000000000000000001 = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = ProtectionFixture.swift; sourceTree = "<group>"; };
  200000000000000000000002 = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = OriginalAudioExportCache.swift; sourceTree = "<group>"; };
  200000000000000000000003 = {isa = PBXFileReference; lastKnownFileType = file; path = generated.m4a; sourceTree = "<group>"; };
  200000000000000000000004 = {isa = PBXFileReference; lastKnownFileType = folder.assetcatalog; path = Assets.xcassets; sourceTree = "<group>"; };
  200000000000000000000005 = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = HardwareProtectionFixture.app; sourceTree = BUILT_PRODUCTS_DIR; };
  200000000000000000000006 = {isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = Info.plist; sourceTree = "<group>"; };
  300000000000000000000001 = {isa = PBXGroup; children = (200000000000000000000001,200000000000000000000002,200000000000000000000003,200000000000000000000004,200000000000000000000006,300000000000000000000002); sourceTree = "<group>"; };
  300000000000000000000002 = {isa = PBXGroup; children = (200000000000000000000005); name = Products; sourceTree = "<group>"; };
  400000000000000000000001 = {isa = PBXSourcesBuildPhase; buildActionMask = 2147483647; files = (100000000000000000000001,100000000000000000000002); runOnlyForDeploymentPostprocessing = 0; };
  400000000000000000000002 = {isa = PBXResourcesBuildPhase; buildActionMask = 2147483647; files = (100000000000000000000003,100000000000000000000004); runOnlyForDeploymentPostprocessing = 0; };
  400000000000000000000003 = {isa = PBXFrameworksBuildPhase; buildActionMask = 2147483647; files = (); runOnlyForDeploymentPostprocessing = 0; };
  500000000000000000000001 = {isa = PBXNativeTarget; buildConfigurationList = 700000000000000000000002; buildPhases = (400000000000000000000001,400000000000000000000003,400000000000000000000002); buildRules = (); dependencies = (); name = HardwareProtectionFixture; productName = HardwareProtectionFixture; productReference = 200000000000000000000005; productType = "com.apple.product-type.application"; };
  600000000000000000000001 = {isa = PBXProject; attributes = {LastUpgradeCheck = 1600; }; buildConfigurationList = 700000000000000000000001; compatibilityVersion = "Xcode 14.0"; developmentRegion = en; hasScannedForEncodings = 0; knownRegions = (en,Base); mainGroup = 300000000000000000000001; productRefGroup = 300000000000000000000002; projectDirPath = ""; projectRoot = ""; targets = (500000000000000000000001); };
  700000000000000000000001 = {isa = XCConfigurationList; buildConfigurations = (800000000000000000000001); defaultConfigurationIsVisible = 0; defaultConfigurationName = Release; };
  700000000000000000000002 = {isa = XCConfigurationList; buildConfigurations = (800000000000000000000002); defaultConfigurationIsVisible = 0; defaultConfigurationName = Release; };
  800000000000000000000001 = {isa = XCBuildConfiguration; buildSettings = {SDKROOT = iphoneos; IPHONEOS_DEPLOYMENT_TARGET = 17.0; SWIFT_VERSION = 5.0; }; name = Release; };
  800000000000000000000002 = {isa = XCBuildConfiguration; buildSettings = {
   PRODUCT_BUNDLE_IDENTIFIER = org.solapath.fixture.audioprotection;
   PRODUCT_NAME = HardwareProtectionFixture;
   INFOPLIST_FILE = Info.plist;
   GENERATE_INFOPLIST_FILE = NO;
   ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;
   CURRENT_PROJECT_VERSION = 1;
   MARKETING_VERSION = 1.0;
   TARGETED_DEVICE_FAMILY = 1;
   SUPPORTED_PLATFORMS = iphoneos;
   SWIFT_VERSION = 5.0;
   IPHONEOS_DEPLOYMENT_TARGET = 17.0;
   CODE_SIGNING_ALLOWED = NO;
   CODE_SIGNING_REQUIRED = NO;
   CODE_SIGN_IDENTITY = "";
   ENABLE_USER_SCRIPT_SANDBOXING = YES;
   ALWAYS_EMBED_SWIFT_STANDARD_LIBRARIES = NO;
   SKIP_INSTALL = NO;
  }; name = Release; };
 };
 rootObject = 600000000000000000000001;
}
'''

SCHEME = '''<?xml version="1.0" encoding="UTF-8"?>
<Scheme LastUpgradeVersion="1600" version="1.7">
 <BuildAction parallelizeBuildables="YES" buildImplicitDependencies="YES">
  <BuildActionEntries><BuildActionEntry buildForTesting="NO" buildForRunning="YES" buildForProfiling="NO" buildForArchiving="YES" buildForAnalyzing="YES">
   <BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="500000000000000000000001" BuildableName="HardwareProtectionFixture.app" BlueprintName="HardwareProtectionFixture" ReferencedContainer="container:HardwareProtectionFixture.xcodeproj"/>
  </BuildActionEntry></BuildActionEntries>
 </BuildAction>
 <ArchiveAction buildConfiguration="Release" revealArchiveInOrganizer="NO"/>
</Scheme>
'''

def prepare(out, source, cache, harness, audio):
    assert re.fullmatch("[0-9a-f]{40}",source)
    assert sha(cache)==CACHE_SHA, "shipping cache differs"
    assert sha(harness)==HARNESS_SHA, "reviewed fixture source differs"
    assert audio.is_file() and 1024 < audio.stat().st_size <= 2*1024*1024
    assert not out.exists(), "refuse existing target directory"
    out.mkdir(parents=True)
    fixture=sha(audio)
    text=harness.read_text()
    for key,value in (("SOURCE_COMMIT_PLACEHOLDER",source),("CACHE_SHA_PLACEHOLDER",CACHE_SHA),("FIXTURE_SHA_PLACEHOLDER",fixture)):
        assert text.count(key)==1
        text=text.replace(key,value)
    (out/"ProtectionFixture.swift").write_text(text)
    shutil.copyfile(cache,out/"OriginalAudioExportCache.swift")
    shutil.copyfile(audio,out/"generated.m4a")
    info=dict(CFBundleIdentifier="$(PRODUCT_BUNDLE_IDENTIFIER)",CFBundleExecutable="$(EXECUTABLE_NAME)",
              CFBundleName="Protection Fixture",CFBundleDisplayName="Protection Fixture",
              CFBundlePackageType="APPL",CFBundleVersion="$(CURRENT_PROJECT_VERSION)",
              CFBundleShortVersionString="$(MARKETING_VERSION)",LSRequiresIPhoneOS=True,UILaunchScreen={},
              UIApplicationSceneManifest={"UIApplicationSupportsMultipleScenes":False,"UISceneConfigurations":{}})
    (out/"Info.plist").write_bytes(plistlib.dumps(info))
    assets=out/"Assets.xcassets"; icon=assets/"AppIcon.appiconset"; icon.mkdir(parents=True)
    (assets/"Contents.json").write_text(json.dumps({"info":{"author":"xcode","version":1}}))
    (icon/"Contents.json").write_text(json.dumps({"images":[{"filename":"fixture.png","idiom":"universal","platform":"ios","size":"1024x1024"}],"info":{"author":"xcode","version":1}}))
    png_icon(icon/"fixture.png")
    project=out/"HardwareProtectionFixture.xcodeproj"; project.mkdir()
    (project/"project.pbxproj").write_text(PROJECT)
    schemes=project/"xcshareddata"/"xcschemes"; schemes.mkdir(parents=True)
    (schemes/"HardwareProtectionFixture.xcscheme").write_text(SCHEME)
    return {"sourceCommit":source,"bundleId":BUNDLE,"shippingCacheSha256":CACHE_SHA,"fixtureSha256":fixture,
            "generatedHarnessSha256":sha(out/"ProtectionFixture.swift"),"projectSha256":sha(project/"project.pbxproj")}

if __name__=="__main__":
    out,source,cache,harness,audio,receipt=sys.argv[1:]
    result=prepare(Path(out),source,Path(cache),Path(harness),Path(audio))
    Path(receipt).write_text(json.dumps(result,indent=2)+"\n")
