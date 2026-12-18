"""Fail closed on any mismatch between the isolated web build and packaged app."""
import hashlib
import json
from pathlib import Path
import plistlib
import re
import sys

BUNDLE = 'com.rfgforge.solapath'
BUILD = '362'
LABEL = 'SOLAPATH Sandbox'
ORIGIN = 'https://axlfbhiedcrefyffmfvs.supabase.co'
FLAGS = ['SolapathProductionCheckout', 'SolapathInternalCheckoutDiagnostic', 'SolapathStagingFamilySandboxCheckout']
SOURCE = Path('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift')
ROOT = Path('ios/App/App')
RECORD = Path('out/customer-sandbox/files.json')


def check(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def manifest(directory):
    check(directory.is_dir(), 'missing package')
    files = list(directory.rglob('*'))
    check(not any(p.is_symlink() for p in files), 'unexpected resource symlink')
    return {p.relative_to(directory).as_posix(): digest(p) for p in sorted(files) if p.is_file()}


def prepare():
    check(not RECORD.exists(), 'fresh checkout required')
    swift = SOURCE.read_text()
    for flag in ('internalCheckoutCompiled', 'productionCheckoutCompiled'):
        check(len(re.findall(r'private let '+flag+r' = false\b', swift)) == 1, 'checkout marker changed')
    marker = 'private let customerFamilyCompiled = false // CUSTOMER_FAMILY_BUILD_MARKER'
    check(swift.count(marker)==1 and 'as? String) == "'+BUILD+'"' in swift, 'wrong Family test source')
    dist = Path('dist')
    files = manifest(dist)
    html = (dist / 'index.html').read_text()
    check('connect-src '+ORIGIN+';' in html and 'crossorigin' not in html and
          'SOLAPATH · Apple Sandbox' in html, 'incorrect root document')
    js = '\n'.join(p.read_text() for p in dist.rglob('*.js'))
    check(set(re.findall(r'https://[a-z]{20}\.supabase\.co', js)) == {ORIGIN}, 'unexpected backend')
    check(all(x in js for x in ['apple-customer-sandbox', 'solapath_customer_sandbox_memory', 'customerFamilyStatus', 'customerFamilyTest', 'transactionsChanged', 'customerFamilyRefund',
          'Request Sandbox refund', 'Solicitar reembolso de prueba',
          'sb_publishable_', 'Internal test only.', 'Solo para pruebas internas.',
          'Could not confirm Apple Sandbox.', 'Apple app receipt refresh failed.',
          'Could not read Apple receipts.', 'Apple restore failed.', 'SKInternalErrorDomain',
          'Apple sync completed. No eligible Sandbox transactions found for this account.',
          'Sincronización con Apple completada.', 'Restore incomplete.', 'Receipt verification incomplete.']), 'missing sandbox client')
    check(not any(x in js for x in ['apple-subscription-production', 'apple-staging-family-checkout',
          'apple-subscription-sandbox', 'sb_secret_', 'solapath_auth_']), 'wrong build or credentials')
    info = ROOT / 'Info.plist'
    values = plistlib.loads(info.read_bytes())
    check(values['CFBundleDisplayName'] == 'SOLAPATH' and not any(values.get(k) for k in FLAGS), 'wrong target')
    check('SolapathCustomerSandboxOnly' not in values, 'preconfigured test target')
    SOURCE.write_text(swift.replace(marker,marker.replace('= false','= true')))
    values['CFBundleDisplayName'] = LABEL
    values['SolapathCustomerSandboxOnly'] = True
    info.write_bytes(plistlib.dumps(values))
    project = Path('ios/App/App.xcodeproj/project.pbxproj')
    source = project.read_text()
    check(source.count('PRODUCT_BUNDLE_IDENTIFIER = '+BUNDLE+';')==2, 'wrong bundle')
    source, count = re.subn(r'CURRENT_PROJECT_VERSION = [0-9]+;', 'CURRENT_PROJECT_VERSION = '+BUILD+';', source)
    check(count==2, 'unexpected build settings')
    project.write_text(source)
    RECORD.parent.mkdir(parents=True,exist_ok=True)
    RECORD.write_text(json.dumps({'web':files,'swift':digest(SOURCE)},sort_keys=True))


def verify(app, platform=None, signed=False):
    record = json.loads(RECORD.read_text())
    check(digest(SOURCE)==record['swift'], 'native source changed')
    files = manifest(app/'public')
    check(all(files.get(k)==v for k,v in record['web'].items()), 'web resource mismatch')
    extras = set(files)-set(record['web'])
    check(extras <= {'cordova.js','cordova_plugins.js'} and all((app/'public'/p).stat().st_size==0 for p in extras),
          'unexpected bundled resources')
    config = json.loads((app/'capacitor.config.json').read_text())
    check(config['appId']==BUNDLE and not config.get('server',{}).get('url') and
          'AppleSubscriptionsPlugin' in config['packageClassList'], 'missing local bridge')
    info = plistlib.loads((app/'Info.plist').read_bytes())
    check(info['CFBundleDisplayName']==LABEL and info.get('SolapathCustomerSandboxOnly') is True
          and not any(info.get(k) for k in FLAGS), 'unsafe flags')
    if platform:
        check(info['CFBundleIdentifier']==BUNDLE and info['CFBundleVersion']==BUILD and
              info['CFBundleShortVersionString']=='0.3.1' and info['CFBundleSupportedPlatforms']==[platform],
              'unexpected binary identity')
        check((app/'embedded.mobileprovision').exists()==signed, 'provisioning mismatch')
        check((app/'_CodeSignature').exists()==signed, 'signing mismatch')
        if signed:
            check(info['DTSDKName']=='iphoneos27.2' and info['MinimumOSVersion']=='15.0', 'signed toolchain mismatch')
        print(json.dumps({'platform':platform,'sdk':info['DTSDKName'],'build':BUILD,'bundle':BUNDLE,
              'signed':signed,'resources':len(files),'executableSha256':digest(app/info['CFBundleExecutable'])}))


if __name__=='__main__':
    mode=sys.argv[1]
    if mode=='prepare':
        prepare()
    elif mode=='synced':
        verify(ROOT)
    elif mode in ('iPhoneOS','iPhoneSimulator','signed'):
        verify(Path(sys.argv[2]),'iPhoneOS' if mode=='signed' else mode,mode=='signed')
    else:
        raise RuntimeError('unknown check')
