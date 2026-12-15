"""Separate owner-only candidate wrapper; original unsigned verifier unchanged."""
import hashlib,json,os,plistlib,re,subprocess,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'out/recorder-ios'
APP=OUT/'ios/App/App'
PROJECT=OUT/'ios/App/App.xcodeproj/project.pbxproj'
BUNDLE='org.solapath.fixture.audioprotection'
NAME='SOLAPATH Protection Fixture'
NUMBER='6'
SHA=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert Path.cwd()==ROOT
source=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
assert os.environ.get('CM_BRANCH')=='codex/a17-integrated-physical-sign'
assert os.environ.get('CM_COMMIT')==source==os.environ.get('FIXTURE_REVIEWED_COMMIT')
assert os.environ.get('CM_BUILD_DIR')==str(ROOT)
assert not any(os.environ.get(k) for k in ['CM_TAG','CM_PULL_REQUEST_NUMBER','GITHUB_ACTIONS','EXPECTED_BUILD_NUMBER'])
def one_pattern(s,old,new,count):
    assert s.count(old)==count,(old,s.count(old))
    return s.replace(old,new)
def rewrite():
    text=PROJECT.read_text()
    text=one_pattern(text,'PRODUCT_BUNDLE_IDENTIFIER = com.rfgforge.solapath.staging;','PRODUCT_BUNDLE_IDENTIFIER = '+BUNDLE+';',2)
    text=one_pattern(text,'MARKETING_VERSION = 0.3.1;','MARKETING_VERSION = 1.0;',2)
    text=one_pattern(text,'CURRENT_PROJECT_VERSION = 339;','CURRENT_PROJECT_VERSION = '+NUMBER+';',2)
    # Physical compile candidate only: no signing, profiles or entitlements.
    assert 'CODE_SIGN_ENTITLEMENTS' not in text and 'PROVISIONING_PROFILE_SPECIFIER' not in text
    PROJECT.write_text(text)
    for path in [OUT/'capacitor.config.json',APP/'capacitor.config.json']:
        c=json.loads(path.read_text());assert c['appId']=='com.rfgforge.solapath.staging'
        c['appId']=BUNDLE;c['appName']=NAME
        assert 'server' not in c
        path.write_text(json.dumps(c,indent=2))
    info=plistlib.loads((APP/'Info.plist').read_bytes())
    info['CFBundleDisplayName']=NAME
    assert 'NSMicrophoneUsageDescription' not in info
    for key in ['UIBackgroundModes','NSBonjourServices','NSLocalNetworkUsageDescription','CFBundleURLTypes','UIFileSharingEnabled','LSSupportsOpeningDocumentsInPlace','NSCameraUsageDescription','NSLocationWhenInUseUsageDescription','NSAppTransportSecurity']:
        assert key not in info,key
    (APP/'Info.plist').write_bytes(plistlib.dumps(info))
def verify(path,kind,signed=False):
    app=Path(path).resolve()
    info=plistlib.loads((app/'Info.plist').read_bytes())
    assert info['CFBundleIdentifier']==BUNDLE and info['CFBundleVersion']==NUMBER and info['CFBundleShortVersionString']=='1.0'
    assert info.get('CFBundleDisplayName')==NAME
    assert info.get('CAPACITOR_DEBUG') is False and 'NSMicrophoneUsageDescription' not in info
    assert (app/'embedded.mobileprovision').exists()==signed
    for key in ['UIBackgroundModes','NSBonjourServices','NSLocalNetworkUsageDescription','CFBundleURLTypes','UIFileSharingEnabled','LSSupportsOpeningDocumentsInPlace','NSCameraUsageDescription','NSLocationWhenInUseUsageDescription','NSAppTransportSecurity']:
        assert key not in info,key
    c=json.loads((app/'capacitor.config.json').read_text())
    assert c['appId']==BUNDLE and c['appName']==NAME and 'server' not in c
    assert sorted(c['packageClassList'])==['AppPlugin','SermonRecorderPlugin']
    resources=app/'public'
    expected={'main.js','screen.css','index.html','cordova.js','cordova_plugins.js','sample-en.m4a','sample-es.m4a','physical-binding.json'}
    assert {p.name for p in resources.iterdir()}==expected
    for name in expected:
        if name.startswith('cordova'):assert (resources/name).read_bytes()==b''
        else:assert (resources/name).read_bytes()==(OUT/'www'/name).read_bytes(),name
    binding=json.loads((resources/'physical-binding.json').read_text())
    manifest=json.loads((OUT/'physical-manifest.json').read_text())
    assert binding['sourceCommit']==source and binding['buildNumber']==int(NUMBER) and binding['bundleId']==BUNDLE
    assert SHA(resources/'physical-binding.json')==manifest['generatedModuleManifestSha256']
    assert SHA(resources/'sample-en.m4a')==manifest['fixtureSha256']
    assert SHA(resources/'main.js')==manifest['webBundleSha256']
    assert b"connect-src 'none'" in (resources/'index.html').read_bytes()
    assert b'http' not in (app/'capacitor.config.json').read_bytes()
    exe=app/info['CFBundleExecutable']
    platform=subprocess.check_output(['xcrun','vtool','-show-build',str(exe)],text=True)
    assert re.search(r'\bplatform\s+'+('IOS' if kind=='iphoneos' else 'IOSSIMULATOR')+r'\s*$',platform,re.M),platform
    result=dict(sourceCommit=source,buildNumber=int(NUMBER),bundleId=BUNDLE,kind=kind,
        unsignedCompileVerified=True,physicalQualified=False,signingEligible=False,releaseReady=False,
        executableSha256=SHA(exe),infoSha256=SHA(app/'Info.plist'),configSha256=SHA(app/'capacitor.config.json'),
        compiledResourceHashes={name:SHA(resources/name) for name in sorted(expected)},
        generatedModuleManifestSha256=manifest['generatedModuleManifestSha256'])
    if signed:return result
    (OUT/('physical-'+kind+'-compile.json')).write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps(result))
if __name__=='__main__':
    mode,*args=sys.argv[1:]
    if mode=='rewrite':
        assert not args;rewrite()
    elif mode=='verify':
        path,kind=args;assert kind in ['iphoneos','iphonesimulator'];verify(path,kind)
    else:raise SystemExit('Unknown mode')
