"""Prepare and inspect only an unsigned Staging customer fixture package."""
import hashlib
import json
from pathlib import Path
import plistlib
import re
from runpy import run_path
import subprocess
import sys

ROOT = Path.cwd()
BUNDLE = 'com.rfgforge.solapath.staging'
PLACEHOLDER = '364'  # unsigned qualification only; not reserved with Apple
NATIVE = ROOT / 'ios/App/App'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def config_ok(config):
    require(config.get('appId') == BUNDLE and config.get('appName') == 'SOLAPATH Staging', 'Wrong native identity')
    require(not config.get('server', {}).get('url') and not config.get('server', {}).get('allowNavigation'), 'Remote WebView denied')
    require(not config.get('plugins', {}).get('CapacitorHttp', {}).get('enabled'), 'Native HTTP bypass denied')
    classes = config.get('packageClassList', [])
    require('AppleSubscriptionsPlugin' not in classes and 'SermonRecorderPlugin' in classes, 'Unexpected plugin registration')


def manifest(root):
    result = {}
    for p in root.rglob('*'):
        require(not p.is_symlink(), 'Unexpected web payload link')
        if p.is_file():
            name = p.relative_to(root).as_posix()
            if name in ('cordova.js', 'cordova_plugins.js') and not p.stat().st_size:
                continue
            result[name] = hashlib.sha256(p.read_bytes()).hexdigest()
    return result


def prepare(number=PLACEHOLDER):
    staging = run_path('scripts/verify-staging-ios.py')
    staging['check_plugin']()
    swift=(ROOT/'plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift').read_text()
    require(re.findall(r'private let customerFamilyCompiled\s*=\s*(\w+)',swift)==['false'],'Customer Sandbox commerce must be locked')
    require(re.fullmatch(r'[1-9][0-9]{0,8}', str(number)), 'Invalid candidate number')
    staging['prepare'](int(number))
    config_path = NATIVE / 'capacitor.config.json'
    config = json.loads(config_path.read_text())
    require(config.get('packageClassList', []).count('AppleSubscriptionsPlugin') == 1, 'Unexpected base registration')
    config['packageClassList'].remove('AppleSubscriptionsPlugin')
    config_ok(config)
    config_path.write_text(json.dumps(config))
    require(plistlib.loads((NATIVE/'App.entitlements').read_bytes()) == {}, 'Unexpected app entitlement')
    require(manifest(ROOT/'dist') == manifest(NATIVE/'public'), 'Capacitor payload changed')
    print('Unsigned Staging fixture identity and native StoreKit registration lock PASS')


def verify(paths):
    web = manifest(ROOT/'dist')
    require(web, 'Empty web bundle')
    results = []
    for path, platform in zip(paths, ['iPhoneSimulator', 'iPhoneOS'], strict=True):
        app = Path(path)
        info = plistlib.loads((app/'Info.plist').read_bytes())
        require(info.get('CFBundleIdentifier') == BUNDLE and info.get('CFBundleDisplayName') == 'SOLAPATH Staging' and info.get('CFBundleVersion') == PLACEHOLDER and info.get('CFBundleShortVersionString') == '0.3.1', 'Unexpected package identity')
        require(info.get('CFBundleSupportedPlatforms') == [platform] and info.get('DTSDKName') == platform.lower()+'27.2' and info.get('MinimumOSVersion') == '15.0', 'Unexpected SDK or platform')
        require(not info.get('CFBundleURLTypes') and not any(info.get(k) for k in ('SolapathInternalCheckoutDiagnostic','SolapathProductionCheckout','SolapathStagingFamilySandboxCheckout','SolapathCustomerSandboxOnly')), 'Checkout or regular scheme exposed')
        require(not (app/'embedded.mobileprovision').exists() and not (app/'_CodeSignature').exists(), 'Signed app denied')
        config_ok(json.loads((app/'capacitor.config.json').read_text()))
        require(manifest(app/'public') == web, 'Packaged web bytes changed')
        executable=app/info['CFBundleExecutable']
        require(subprocess.check_output(['xcrun','lipo','-archs',str(executable)],text=True).split()==['arm64'], 'Unexpected architecture')
        results.append({'platform':platform,'sdk':info['DTSDKName'],'executable_sha256':hashlib.sha256(executable.read_bytes()).hexdigest()})
    require(results[0]['executable_sha256'] != results[1]['executable_sha256'], 'Reused native executable')
    print(json.dumps({'unsigned_native_pass':True,'placeholder_only':PLACEHOLDER,'bundle':BUNDLE,'web_files':len(web),'targets':results,'signed':False,'apple_upload':False,'launched':False}))


if __name__ == '__main__':
    if sys.argv[1:] == ['prepare']:
        prepare()
    elif len(sys.argv)==4 and sys.argv[1]=='verify':
        verify(sys.argv[2:])
    else:
        raise SystemExit('Expected prepare or verify SIMULATOR DEVICE')
