"""Prepare an isolated target and verify an internal staging export without uploading."""
from datetime import datetime, timezone
import hashlib, importlib.util, json, os, plistlib, shutil, subprocess, sys, tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('base',root/'scripts/verify-staging-export-ios.py')
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
signer, require = base.signer, base.require
out = root/'out/recorder-ios'
native = out/'ios/App'
env = os.environ
commit = subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()

def context():
    require(Path.cwd()==root==Path(env['CM_BUILD_DIR']).resolve() and env['CM_BRANCH']=='codex/a17-sermon-screen-device'
            and commit==env['CM_COMMIT']==env['RECORDER_COMMIT'] and not env.get('CM_TAG')
            and not env.get('CM_PULL_REQUEST_NUMBER') and env['BUNDLE_ID']==base.BUNDLE, 'Wrong staging checkout')

def prepare(number):
    require(number >= 339,'Old build number')
    subprocess.run(['node','tests/recorder-ios/prepare.mjs'],check=True,cwd=root)
    subprocess.run(['node','tests/sermon-screen-device/prepare.mjs',str(number)],check=True,cwd=root)
    project = native/'App.xcodeproj/project.pbxproj'
    text = base.privacy_resource(project.read_text())
    require(text.count('MARKETING_VERSION = 1.0;')==2 and text.count('PRODUCT_BUNDLE_IDENTIFIER = '+base.BUNDLE+';')==2,'Unexpected template')
    project.write_text(signer.allocator.replace_project_version(text.replace('MARKETING_VERSION = 1.0;', 'MARKETING_VERSION = 0.3.1;'), number))
    app=native/'App'
    info=plistlib.loads((app/'Info.plist').read_bytes())
    info.update(CAPACITOR_DEBUG=False, ITSAppUsesNonExemptEncryption=False)
    (app/'Info.plist').write_bytes(plistlib.dumps(info))
    (app/'PrivacyInfo.xcprivacy').write_bytes(plistlib.dumps(base.PRIVACY))
    icons='Assets.xcassets/AppIcon.appiconset'
    shutil.copytree(root/'ios/App/App'/icons,app/icons,dirs_exist_ok=True)
    check(app)

def check(app):
    base.check_resources(app)
    config=json.loads((app/'capacitor.config.json').read_text())
    require(config==json.loads((native/'App/capacitor.config.json').read_text())
            and config['appId']==base.BUNDLE and sorted(config['packageClassList'])==['AppPlugin','SermonRecorderPlugin']
            and 'server' not in config, 'Unexpected native configuration')
    files={p.name for p in (app/'public').iterdir()}
    require(files=={'main.js','screen.css','index.html','cordova.js','cordova_plugins.js','sample-en.m4a','sample-es.m4a'}, 'Unexpected web resources')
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
    require(number>=339 and number>signer.latest(),'Build no longer fresh')
    dest=root/'verified-recorder'
    dest.mkdir()
    shutil.copyfile(ipa,dest/'SOLAPATH-Staging-Recorder.ipa')
    simulator=json.loads((out/'simulator-result.json').read_text())
    require(simulator['status']=='PASS' and simulator['sourceCommit']==commit and simulator['buildNumber']==number and simulator['completedCaseCount']==18 and simulator['realProviderCalls']==0 and simulator['simulator'] is True and simulator.get('processRestart',{}).get('ownerScoped') is True and simulator.get('processRestart',{}).get('deviceExportSnapshot') is True and simulator.get('processRestart',{}).get('deletionJournalSurvived') is True and simulator.get('processRestart',{}).get('exactDeletionRecovered') is True and simulator.get('processRestart',{}).get('audioExportCopyAndSweep') is True and simulator.get('processRestart',{}).get('audioExportProtectionVerified') is True and simulator.get('processRestart',{}).get('accountErasureJournalSurvived') is True and simulator.get('processRestart',{}).get('accountErasureExact') is True, 'Missing simulator qualification')
    proof=simulator['processRestart']
    require(proof.get('audioExportDualReadbackVerified') is True and proof.get('audioExportDirectoryTypeAndExcluded') is True and proof.get('audioExportDirectoryProtectionClaimed') is False, 'Missing creation-protected regular-file qualification')
    record=dict(screenCheck=json.loads((out/'screen-check.json').read_text()),simulatorCheck=simulator,longform=json.loads((out/'speech.json').read_text()),sourceCommit=commit,buildNumber=number,bundleId=base.BUNDLE,ipaSha256=hashlib.sha256(ipa.read_bytes()).hexdigest(),
                signedInternalOnly=True,simulatedTransport=True,generatedAudioOnly=True,directCloudCheck=False,nativeSplitting=True,deviceQualified=False,releaseReady=False)
    (dest/'verification.json').write_text(json.dumps(record,indent=2))
    print(json.dumps(record))

if __name__=='__main__':
    mode,=sys.argv[1:]
    if mode=='simulator':
        prepare(339)
    else:
        context()
        if mode=='prepare':
            number=signer.allocator.choose_number('339',signer.latest(),env['PROJECT_BUILD_NUMBER'])
            prepare(number)
            with open(env['CM_ENV'],'a') as file:
                file.write(f'EXPECTED_BUILD_NUMBER={number}\n')
        elif mode in ('options','verify'):
            opts=plistlib.loads((Path.home()/'export_options.plist').read_bytes())
            signer.check_export(opts)
            if mode=='verify': verify(opts)
        else:
            require(mode=='context','Unsupported command')
