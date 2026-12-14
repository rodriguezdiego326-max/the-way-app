"""Prepare an isolated target and verify an internal staging export without uploading."""
from datetime import datetime, timezone
import hashlib, importlib.util, json, os, plistlib, shutil, subprocess, sys, tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[3]
spec = importlib.util.spec_from_file_location('base',root/'scripts/verify-staging-export-ios.py')
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
signer, require = base.signer, base.require
out = root/'out/recorder-ios'
native = out/'ios/App'
env = os.environ
commit = subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()

notices = dict(NSMicrophoneUsageDescription='Record a short test phrase after you tap Record. The app deletes the clip after the check.',
               NSSpeechRecognitionUsageDescription='Transcribe your test phrase on this iPhone to check the recorder. No audio is uploaded.')
def context():
    require(Path.cwd()==root==Path(env['CM_BUILD_DIR']).resolve() and env['CM_BRANCH']=='codex/a17-speech-device'
            and commit==env['CM_COMMIT']==env['RECORDER_COMMIT'] and not env.get('CM_TAG')
            and not env.get('CM_PULL_REQUEST_NUMBER') and env['BUNDLE_ID']==base.BUNDLE, 'Wrong staging checkout')

def prepare(number):
    require(number >= 322,'Old build number')
    subprocess.run(['node','tests/recorder-ios/prepare.mjs'],check=True,cwd=root)
    subprocess.run(['node','tests/recorder-ios/speech/prepare.mjs',str(number)],check=True,cwd=root)
    project = native/'App.xcodeproj/project.pbxproj'
    text = base.privacy_resource(project.read_text())
    require(text.count('MARKETING_VERSION = 1.0;')==2 and text.count('PRODUCT_BUNDLE_IDENTIFIER = '+base.BUNDLE+';')==2,'Unexpected template')
    project.write_text(signer.allocator.replace_project_version(text.replace('MARKETING_VERSION = 1.0;', 'MARKETING_VERSION = 0.3.1;'), number))
    app=native/'App'
    info=plistlib.loads((app/'Info.plist').read_bytes())
    info.update(**notices, CAPACITOR_DEBUG=False, ITSAppUsesNonExemptEncryption=False)
    (app/'Info.plist').write_bytes(plistlib.dumps(info))
    (app/'PrivacyInfo.xcprivacy').write_bytes(plistlib.dumps(base.PRIVACY))
    icons='Assets.xcassets/AppIcon.appiconset'
    shutil.copytree(root/'ios/App/App'/icons,app/icons,dirs_exist_ok=True)
    check(app)

def check(app):
    info=plistlib.loads((app/'Info.plist').read_bytes())
    require(all(info.get(k)==v for k,v in notices.items()),'Missing or changed permission text')
    require(not (set(info) & (base.FORBIDDEN_INFO-set(notices))) and info.get('CAPACITOR_DEBUG') is False,'Unexpected capability')
    require(plistlib.loads((app/'PrivacyInfo.xcprivacy').read_bytes())==base.PRIVACY,'Unexpected privacy manifest')
    require(not (app/'PlugIns').exists() and not (app/'Watch').exists(),'Additional app target')

    config=json.loads((app/'capacitor.config.json').read_text())
    require(config==json.loads((native/'App/capacitor.config.json').read_text())
            and config['appId']==base.BUNDLE and sorted(config['packageClassList'])==['AppPlugin','SermonRecorderPlugin']
            and 'server' not in config, 'Unexpected native configuration')
    files={p.name for p in (app/'public').iterdir()}
    require(files=={'main.js','screen.css','index.html','cordova.js','cordova_plugins.js'}, 'Unexpected web resources')
    for name in files:
        expected=(out/'www'/name).read_bytes() if not name.startswith('cordova') else b''
        require((app/'public'/name).read_bytes()==expected, 'Resource mismatch')
    require(commit in (app/'public/main.js').read_text(),'Source mismatch')

def verify(opts):
    number=int(env['EXPECTED_BUILD_NUMBER'])
    ipa,=(native/'build/ios/ipa').glob('*.ipa')
    with tempfile.TemporaryDirectory() as temp:
        subprocess.run(['unzip','-q',str(ipa),'-d',temp],check=True)
        app,=(Path(temp)/'Payload').glob('*.app')
        check(app)
        subprocess.run(['codesign','--verify','--deep','--strict',str(app)],check=True)
        rights=plistlib.loads(subprocess.check_output(['codesign','-d','--entitlements',':-',str(app)],stderr=subprocess.DEVNULL))
        profile=plistlib.loads(subprocess.check_output(['security','cms','-D','-i',str(app/'embedded.mobileprovision')]))
        now=datetime.now(timezone.utc)
        signer.check_signed(plistlib.loads((app/'Info.plist').read_bytes()),rights,profile,number,opts,now)
        signer.verify_signer(app,profile,opts['teamID'],now)
    require(number>=322 and number>signer.latest(),'Build no longer fresh')
    dest=root/'verified-recorder'
    dest.mkdir()
    shutil.copyfile(ipa,dest/'SOLAPATH-Staging-Recorder.ipa')
    record=dict(sourceCommit=commit,buildNumber=number,bundleId=base.BUNDLE,ipaSha256=hashlib.sha256(ipa.read_bytes()).hexdigest(),
                signedInternalOnly=True,spanishLocaleSelection=True,optionalAppleLanguageDownload=True,onDeviceSpeechOnly=True,microphone=True,networkUpload=False,deviceQualified=False,releaseReady=False)
    (dest/'verification.json').write_text(json.dumps(record,indent=2))
    print(json.dumps(record))

if __name__=='__main__':
    if sys.argv[1]=='check-simulator':
        app=Path(sys.argv[2])
        check(app)
        info=plistlib.loads((app/'Info.plist').read_bytes())
        require(info['CFBundleIdentifier']==base.BUNDLE and info['CFBundleVersion']=='322' and info['CFBundleSupportedPlatforms']==['iPhoneSimulator'],'Simulator mismatch')
        sys.exit(0)
    mode,=sys.argv[1:]
    if mode=='simulator':
        prepare(322)
    else:
        context()
        if mode=='prepare':
            number=signer.allocator.choose_number('322',signer.latest(),env['PROJECT_BUILD_NUMBER'])
            prepare(number)
            with open(env['CM_ENV'],'a') as file:
                file.write(f'EXPECTED_BUILD_NUMBER={number}\n')
        elif mode in ('options','verify'):
            opts=plistlib.loads((Path.home()/'export_options.plist').read_bytes())
            signer.check_export(opts)
            if mode=='verify': verify(opts)
        else:
            require(mode=='context','Unsupported command')
