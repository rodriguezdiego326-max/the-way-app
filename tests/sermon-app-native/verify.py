"""Prepare and verify unsigned normal-app builds without launching them."""
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def manifest(root):
    return {str(p.relative_to(root)): digest(p) for p in sorted(root.rglob('*')) if p.is_file()}


def git(*args):
    return subprocess.check_output(['git', *args], text=True).strip()


def verify_package(app, record, platform, *, expected_sdk=None):
    info = plistlib.loads((app / 'Info.plist').read_bytes())
    bundle_id = 'com.rfgforge.solapath.staging'
    bundle_label = 'simulator' if platform == 'iPhoneSimulator' else 'device'
    require(info['CFBundleIdentifier'] == bundle_id, f'Incorrect {bundle_label} bundle')
    require(info['CFBundleSupportedPlatforms'] == [platform], f'Must be a {bundle_label} build')
    require(not (app / 'embedded.mobileprovision').exists(), 'A provisioned package is not permitted')
    require(not (app / '_CodeSignature').exists(), 'A signed application is not permitted')
    public = manifest(app / 'public')
    require(all(public.get(name) == sha for name, sha in record['webFiles'].items()), 'Built web payload mismatch')
    copied = json.loads((app / 'capacitor.config.json').read_text())
    require(copied['appId'] == bundle_id and not copied.get('server', {}).get('url'), 'Unexpected runtime origin')
    classes = copied['packageClassList']
    require({'SermonRecorderPlugin', 'AppleSubscriptionsPlugin'}.issubset(classes), 'Required native plugins missing')
    executable = app / info['CFBundleExecutable']
    result = dict(bundleId=bundle_id, executableSha256=digest(executable), nativePluginClasses=classes)
    if expected_sdk:
        platform_name = platform.lower()
        require(info.get('DTPlatformName') == platform_name, 'Unexpected native platform')
        require(info.get('DTSDKName') == platform_name + expected_sdk, 'Unexpected native SDK')
        if expected_sdk == '27.2':
            require(info.get('MinimumOSVersion') == '15.0', 'Unexpected minimum iOS target')
        architectures = subprocess.check_output(['xcrun', 'lipo', '-archs', str(executable)], text=True).split()
        require(architectures == ['arm64'], 'Expected an arm64 executable')
        result.update(platform=platform, sdk=info['DTSDKName'], architectures=architectures)
    return result


def main():
    mode = sys.argv[1]
    out = Path('out/sermon-app-native')
    if mode == 'xcode':
        choices = []
        for path in Path('/Applications').glob('Xcode_26*.app'):
            match = re.fullmatch(r'Xcode_(26(?:\.\d+)*)\.app', path.name)
            if match:
                choices.append((tuple(map(int, match[1].split('.'))), path))
        require(choices, 'An already-installed stable Xcode 26 is required; do not install or upgrade.')
        print(max(choices)[1] / 'Contents/Developer')
        return
    if mode == 'prepare':
        require(not out.exists(), 'Use a fresh qualification output directory')
        require(Path('dist/index.html').exists(), 'Build the normal web application first')
        scripts = [p.read_text() for p in Path('dist').rglob('*.js')]
        require(any('https://offline.invalid' in text and 'synthetic-offline-compile' in text for text in scripts),
                'Build with the isolated offline service configuration')
        config = Path('capacitor.config.ts')
        text = config.read_text()
        require(text.count("appId: 'com.rfgforge.solapath'") == 1, 'Unexpected application configuration')
        config.write_text(text.replace("appId: 'com.rfgforge.solapath'", "appId: 'com.rfgforge.solapath.staging'").replace("appName: 'SOLAPATH'", "appName: 'SOLAPATH Staging Offline'"))
        info = Path('ios/App/App/Info.plist')
        values = plistlib.loads(info.read_bytes())
        values['CFBundleDisplayName'] = 'SOLAPATH Staging Offline'
        info.write_bytes(plistlib.dumps(values))
        out.mkdir(parents=True)
        record = {'sourceCommit': git('rev-parse', 'HEAD'), 'applicationTree': git('rev-parse', 'HEAD:src'),
                  'pluginTree': git('rev-parse', 'HEAD:plugins'), 'webFiles': manifest(Path('dist'))}
        (out / 'prepared.json').write_text(json.dumps(record, indent=2) + '\n')
        print('Prepared isolated simulator configuration; application source and plugin code are unchanged.')
        return
    toolchains = {
        'verify-dual': ('26.2', 'Xcode 26.3\nBuild version 17C529'),
        'verify-dual-sdk27': ('27.2', 'Xcode 27.2\nBuild version 27B52'),
        'verify-staging-dual-sdk27': ('27.2', 'Xcode 27.2\nBuild version 27B52'),
    }
    dual = mode in toolchains
    require((mode == 'verify' and len(sys.argv) == 3) or (dual and len(sys.argv) == 4),
            'Expected prepare, xcode, verify APP, or a supported dual verification mode')
    expected_sdk, expected_xcode = toolchains.get(mode, (None, None))
    record = json.loads((out / 'prepared.json').read_text())
    backend_origin = 'https://offline.invalid'
    if mode == 'verify-staging-dual-sdk27':
        backend_origin = 'https://axlfbhiedcrefyffmfvs.supabase.co'
        require(record.get('backendOrigin') == backend_origin, 'Expected reviewed Staging V2 origin')
    require(record['sourceCommit'] == git('rev-parse', 'HEAD'), 'Source changed during qualification')
    require(not git('diff', '--name-only', '--', 'src', 'plugins'), 'Application or native source was modified')
    simulator = verify_package(Path(sys.argv[2]), record, 'iPhoneSimulator', expected_sdk=expected_sdk)
    record.update(simulator)
    if dual:
        device = verify_package(Path(sys.argv[3]), record, 'iPhoneOS', expected_sdk=expected_sdk)
        require(sorted(simulator['nativePluginClasses']) == sorted(device['nativePluginClasses']),
                'Native plugin selection differs across targets')
        require(simulator['executableSha256'] != device['executableSha256'], 'Native executable reused across targets')
        record.update(targets={'simulator': simulator, 'device': device})
    record.update(schemaVersion=2 if dual else 1, status='unsigned_full_app_compile_pass',
                  workflowRun=os.environ.get('GITHUB_RUN_ID'), attempt=os.environ.get('GITHUB_RUN_ATTEMPT'),
                  xcode=subprocess.check_output(['xcodebuild', '-version'], text=True).strip(),
                  bundledWebFileCount=len(record['webFiles']),
                  backendOrigin=backend_origin, applicationLaunched=False, signed=False,
                  appleUpload=False, providerCalls=0, physicalIPhonePass=False,
                  limitations=['Compilation and exact web payload packaging only; the full app was not launched.',
                               'Normal-screen runtime tests are separately qualified with synthetic service/native boundaries.',
                               'No installable TestFlight build or new physical-device result.'])
    if dual:
        require(record['xcode'] == expected_xcode, 'Unexpected Xcode release')
    (out / 'verification.json').write_text(json.dumps(record, indent=2) + '\n')
    print(json.dumps({key: record[key] for key in ['status', 'sourceCommit', 'bundledWebFileCount', 'executableSha256']}))


if __name__ == '__main__':
    main()
