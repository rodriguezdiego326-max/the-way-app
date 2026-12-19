"""Compare a checkout-paused regular .app with the independent web build.
Read-only. This verifies packaging, never code signing, receipts or entitlements.
"""
import argparse
import hashlib
import json
from pathlib import Path
import plistlib
import re
import subprocess

APP_ID = 'com.rfgforge.solapath'
TEST_FLAGS = ('SolapathInternalCheckoutDiagnostic', 'SolapathStagingFamilySandboxCheckout',
              'SolapathCustomerSandboxOnly', 'SolapathProductionCheckout')
ROOT = Path(__file__).resolve().parent.parent


def require(condition, message):
    if not condition:
        raise ValueError(message)


def inventory(folder):
    require(folder.is_dir() and not folder.is_symlink(), 'Missing or linked web directory')
    files = {}
    for file in sorted(folder.rglob('*')):
        require(not file.is_symlink(), 'Linked web resource')
        if not file.is_dir():
            require(file.is_file(), 'Invalid web resource')
            files[file.relative_to(folder).as_posix()] = hashlib.sha256(file.read_bytes()).hexdigest()
    return files


def verify(web, app, scope, version, build, origin, *, rehearsal=False):
    require(app.is_dir() and not app.is_symlink() and app.suffix == '.app', 'Expected an extracted iOS app')
    require(re.fullmatch(r'[1-9][0-9]*', build) and re.fullmatch(r'[0-9]+(?:\.[0-9]+){1,2}', version), 'Invalid version')
    require(scope in ('v3','v9'), 'Select an export configuration')
    require(not (app/'public').resolve().is_relative_to(web.resolve()) and
            not web.resolve().is_relative_to(app.resolve()), 'Use an independent reference')
    for name in ('Info.plist','capacitor.config.json'):
        require((app/name).is_file() and not (app/name).is_symlink(), 'Missing app metadata')
    info = plistlib.loads((app/'Info.plist').read_bytes())
    require(info.get('CFBundleIdentifier') == APP_ID and info.get('CFBundleDisplayName') == 'SOLAPATH'
            and info.get('CFBundleVersion') == build and info.get('CFBundleShortVersionString') == version
            and info.get('CFBundleSupportedPlatforms') == ['iPhoneOS'], 'App identity or platform mismatch')
    require(all(info.get(key, False) is False for key in TEST_FLAGS), 'Unexpected checkout setting')
    config = json.loads((app/'capacitor.config.json').read_bytes())
    require(config.get('appId') == APP_ID and not config.get('server', {}).get('url')
            and isinstance(config.get('packageClassList'), list)
            and config['packageClassList'].count('AppleSubscriptionsPlugin') == 1, 'Wrong local app or bridge')
    expected, actual = inventory(web), inventory(app/'public')
    require('index.html' in expected, 'Missing web app')
    for extra in ('cordova.js','cordova_plugins.js'):
        if extra not in expected and actual.get(extra) == hashlib.sha256(b'').hexdigest():
            del actual[extra]
    require(expected == actual, 'Changed, missing or extra packaged resources')
    page = (web/'index.html').read_text()
    scripts = re.findall(r'<script\b[^>]*\bsrc="\./(assets/[^"/]+\.js)"', page)
    require(len(scripts) == 1 and scripts[0] in expected and 'crossorigin' not in page.lower(), 'Wrong local entry')
    for name in ('bible','crossrefs'):
        source = inventory(ROOT/'src/data'/name)
        reference = {name+'/'+key:value for key,value in source.items() if key.endswith('.json')}
        require(reference and reference == {k:v for k,v in expected.items() if k.startswith(name+'/')},
                'Offline Scripture mismatch')
    js = '\n'.join((web/k).read_text() for k in expected if k.endswith('.js'))
    # Purpose-film URLs are public media, independent of the API origin.
    if rehearsal:
        require(origin == 'https://offline.invalid' and 'offline-build-fixture-only' in js, 'Expected offline rehearsal')
    else:
        require(re.fullmatch(r'https://[a-z]{20}\.supabase\.co', origin)
                and origin != 'https://axlfbhiedcrefyffmfvs.supabase.co', 'Expected reviewed customer origin')
        require('offline.invalid' not in js and 'offline-build-fixture-only' not in js, 'Offline fixture in app')
        executable = info.get('CFBundleExecutable', '')
        require(re.fullmatch(r'[a-zA-Z0-9_-]+', executable) and (app/executable).is_file()
                and not (app/executable).is_symlink() and (app/executable).stat().st_size > 0, 'Missing native executable')
    apis = set(re.findall(r'https://[a-z]{20}\.supabase\.co\b(?!/storage/v1/object/public/help-media/)', js))
    require(origin in js and apis == (set() if rehearsal else {origin}), 'Unexpected app service origin')
    code = """import {verifyBundle} from './scripts/verify-membership-bundle.mjs';
    import {readFileSync} from 'node:fs';
    verifyBundle(readFileSync(0,'utf8'),process.argv[1]);"""
    result = subprocess.run(['node','--input-type=module','-e',code,scope],cwd=ROOT,
                            input=js,text=True,capture_output=True,timeout=30)
    require(result.returncode == 0, 'Regular subscription or export configuration mismatch')
    return {'check':'offline_rehearsal' if rehearsal else 'resource_comparison',
            'build':build, 'version':version, 'scope':scope, 'web_files':len(expected),
            'manifest_sha256':hashlib.sha256(json.dumps(expected,sort_keys=True).encode()).hexdigest()}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('web',type=Path)
    parser.add_argument('app',type=Path)
    parser.add_argument('--scope',choices=['v3','v9'],required=True)
    for name in ('version','build','origin'):
        parser.add_argument('--'+name,required=True)
    print(json.dumps(verify(**vars(parser.parse_args()))))
