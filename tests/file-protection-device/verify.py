"""Fail-closed validation of the diagnostic build; never a release verifier."""
import hashlib,json,plistlib,subprocess,sys
from pathlib import Path


def require(ok, message):
    if not ok: raise ValueError(message)


def sha(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def verify_simulator(r, p):
    require(r['schemaVersion']==1 and r['sourceCommit']==p['sourceCommit'], 'Unexpected source')
    require(r['shippingSourceSha256']==p['shippingSourceSha256'], 'Shipping source mismatch')
    require(r['simulator'] is True and r['status']=='DEVICE_REQUIRED' and r['stage']=='deviceRequired', 'Not expected negative control')
    require(r['failure']=='simulator_missing_protection_attribute', 'Different failure requires diagnosis')
    require(r['deviceQualified'] is False and r['releaseReady'] is False and r['realProviderCalls']==0, 'Invalid qualification claim')
    require(not r['checks'] and r['buildNumber']==1, 'Unexpected simulator progress')
    require(len(r['fixtures'])==2, 'Missing generated fixture')
    for observed, f in zip(r['fixtures'],p['fixtures']):
        require(observed==dict(lang=f['lang'],seconds=f['seconds'],sha256=f['hash'],size=f['size']), 'Generated source mismatch')


def verify_bundle(app, platform, p):
    app=Path(app)
    info=plistlib.loads((app/'Info.plist').read_bytes())
    require(info['CFBundleIdentifier']=='com.rfgforge.solapath.staging', 'Bundle mismatch')
    require(info['DTPlatformName']==platform, 'Platform mismatch')
    require(info['CFBundleVersion']=='1', 'Diagnostic unsigned build mismatch')
    for key in ['NSMicrophoneUsageDescription','NSCameraUsageDescription','NSLocationWhenInUseUsageDescription','UIBackgroundModes','UIFileSharingEnabled','LSSupportsOpeningDocumentsInPlace','CFBundleURLTypes','NSAppTransportSecurity']:
        require(key not in info, 'Unreviewed capability: '+key)
    require(not (app/'embedded.mobileprovision').exists(), 'Unexpected signed build')
    config=json.loads((app/'capacitor.config.json').read_text())
    require(config['packageClassList']==['SermonRecorderPlugin'] and 'server' not in config, 'Unexpected plugin/server')
    for name, digest in p['resourceSha256'].items(): require(sha(app/'public'/name)==digest, 'Resource mismatch '+name)
    actual={x.name for x in (app/'public').iterdir()}
    allowed=set(p['resourceSha256'])|{'cordova.js','cordova_plugins.js','plugins'}
    require(actual <= allowed, 'Unexpected web resource')
    for name in ['cordova.js','cordova_plugins.js']:
        if (app/'public'/name).exists(): require((app/'public'/name).stat().st_size==0, 'Unexpected Cordova code')
    if (app/'public/plugins').exists(): require(not list((app/'public/plugins').rglob('*')), 'Unexpected Cordova plugin')


def main():
    p=json.loads(Path('provenance.json').read_text())
    source=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
    require(p['sourceCommit']==source and p['deviceQualified'] is False and p['releaseReady'] is False and p['realProviderCalls']==0, 'Invalid provenance')
    shipping=Path('../../plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift')
    require(p['shippingSourceSha256']==sha(shipping), 'Modified shipping protection')
    native=Path('node_modules/sermon-recorder/ios/Sources/SermonRecorderPlugin')
    require(set(p['nativeSources'])=={x.name for x in native.iterdir()}, 'Unexpected native source')
    for f,h in p['nativeSources'].items(): require(sha(native/f)==h, 'Native source changed '+f)
    if sys.argv[1]=='bundle': verify_bundle(sys.argv[2],sys.argv[3],p)
    elif sys.argv[1]=='simulator': verify_simulator(json.loads(Path(sys.argv[2]).read_text()),p)
    else: raise ValueError('Unknown mode')
    print('Diagnostic '+sys.argv[1]+' verified; physical qualification remains false')

if __name__=='__main__': main()
