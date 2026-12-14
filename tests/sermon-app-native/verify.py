"""Prepare and verify an unsigned, unlaunched normal-app simulator compilation."""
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
    require(mode == 'verify' and len(sys.argv) == 3, 'Expected prepare, xcode or verify APP')
    app = Path(sys.argv[2])
    record = json.loads((out / 'prepared.json').read_text())
    require(record['sourceCommit'] == git('rev-parse', 'HEAD'), 'Source changed during qualification')
    require(not git('diff', '--name-only', '--', 'src', 'plugins'), 'Application or native source was modified')
    info = plistlib.loads((app / 'Info.plist').read_bytes())
    require(info['CFBundleIdentifier'] == 'com.rfgforge.solapath.staging', 'Incorrect simulator bundle')
    require(info['CFBundleSupportedPlatforms'] == ['iPhoneSimulator'], 'Must be a simulator build')
    require(not (app / 'embedded.mobileprovision').exists(), 'A provisioned package is not permitted')
    require(not (app / '_CodeSignature').exists(), 'A signed application is not permitted')
    public = manifest(app / 'public')
    require(all(public.get(name) == sha for name, sha in record['webFiles'].items()), 'Built web payload mismatch')
    copied = json.loads((app / 'capacitor.config.json').read_text())
    require(copied['appId'] == 'com.rfgforge.solapath.staging' and not copied.get('server', {}).get('url'), 'Unexpected runtime origin')
    classes = copied['packageClassList']
    require({'SermonRecorderPlugin', 'AppleSubscriptionsPlugin'}.issubset(classes), 'Required native plugins missing')
    record.update(schemaVersion=1, status='unsigned_full_app_compile_pass', bundleId=info['CFBundleIdentifier'],
                  workflowRun=os.environ.get('GITHUB_RUN_ID'), attempt=os.environ.get('GITHUB_RUN_ATTEMPT'),
                  xcode=subprocess.check_output(['xcodebuild', '-version'], text=True).strip(),
                  executableSha256=digest(app / info['CFBundleExecutable']),
                  bundledWebFileCount=len(record['webFiles']), nativePluginClasses=classes,
                  backendOrigin='https://offline.invalid', applicationLaunched=False, signed=False,
                  appleUpload=False, providerCalls=0, physicalIPhonePass=False,
                  limitations=['Compilation and exact web payload packaging only; the full app was not launched.',
                               'Normal-screen runtime tests are separately qualified with synthetic service/native boundaries.',
                               'No installable TestFlight build or new physical-device result.'])
    (out / 'verification.json').write_text(json.dumps(record, indent=2) + '\n')
    print(json.dumps({key: record[key] for key in ['status', 'sourceCommit', 'bundledWebFileCount', 'executableSha256']}))


if __name__ == '__main__':
    main()
