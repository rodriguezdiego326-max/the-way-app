"""Assemble the normal app using only the previously reviewed generated recorder boundary."""
import hashlib
import importlib.util
import json
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'out/recorder-ios'
TARGET = BASE / 'ios/App/App'
SOURCE = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
PREFIX = SOURCE[:12]
HOST = 'normal-recovery-' + PREFIX + '.localhost'
HARNESS = Path(__file__).resolve().parent


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def prepare():
    spec = importlib.util.spec_from_file_location('screen_package', ROOT / 'tests/sermon-screen-device/package.py')
    package = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(package)
    package.prepare(339)  # Unsigned placeholder. Never an Apple build designation.
    public = TARGET / 'public'
    audio = public / 'sample-en.m4a'
    generated = BASE / 'node_modules/sermon-recorder/ios/Sources/SermonRecorderPlugin'
    previous = (generated / 'Probe.swift').read_text()
    marker = '// Test-only generated files, confined to the source-specific fixture directory.'
    require(previous.count(marker) == 1, 'Recorder transport template changed')
    transport = previous.split(marker)[0]
    require('protocolClasses = [ScreenTransport.self]' in transport, 'Missing native transport interception')
    (generated / 'Probe.swift').write_text(transport + '\n' + (HARNESS / 'Recovery.swift').read_text()
                                         .replace('/*HOST*/', HOST).replace('/*SOURCE_PREFIX*/', PREFIX)
                                         .replace('private enum RecoveryFixture', 'enum RecoveryFixture'))
    recorder = generated / 'SermonRecorderPlugin.swift'
    recorder_source = recorder.read_text()
    inspection = '        call.resolve(inspectOriginalRecording(name))'
    require(recorder_source.count(inspection) == 1, 'Unexpected generated native inspection boundary')
    recorder.write_text(recorder_source.replace(inspection, """        #if targetEnvironment(simulator)
        try? RecoveryFixture.note("native-recording-inspection-entered")
        #endif
        let inspection = inspectOriginalRecording(name)
        #if targetEnvironment(simulator)
        try? RecoveryFixture.note("native-recording-inspection-returned")
        #endif
        call.resolve(inspection)"""))
    # New native plugins use the same restricted native package, avoiding a
    # copy of the production app entitlements or other native capabilities.
    config = TARGET / 'capacitor.config.json'
    data = json.loads(config.read_text())
    require(sorted(data['packageClassList']) == ['AppPlugin', 'SermonRecorderPlugin'], 'Unexpected native plugins')
    data['server'] = {'hostname': HOST, 'iosScheme': 'capacitor'}
    data['packageClassList'] += ['RecoveryBlockedHTTP', 'RecoverySharePlugin']
    data['plugins'] = {'CapacitorHttp': {'enabled': False}}
    config.write_text(json.dumps(data, indent=2) + '\n')
    (TARGET / 'Info.plist').write_bytes(plistlib.dumps({**plistlib.loads((TARGET / 'Info.plist').read_bytes()),
                                                      'CFBundleDisplayName': 'SOLAPATH Staging'}))
    require('NSMicrophoneUsageDescription' not in plistlib.loads((TARGET / 'Info.plist').read_bytes()), 'Microphone permission is present')
    for name in ('main.js', 'screen.css', 'index.html', 'sample-es.m4a'):
        (public / name).unlink()
    require(audio.is_file(), 'Missing generated audio')
    shutil.copytree(ROOT / 'out/normal-app-device-web', public, dirs_exist_ok=True)
    require(any(b'Offline recovery test stopped before opening SOLAPATH.' in asset.read_bytes()
                for asset in (public / 'assets').glob('*.js')), 'Missing recovery UI')
    manifest = {'sourceCommit': SOURCE, 'hostname': HOST, 'bundleId': data['appId'], 'generatedAudioSha256': sha(audio),
                'protectedCacheSourceSha256': sha(generated / 'OriginalAudioExportCache.swift'),
                'generatedBridgeSha256': sha(generated / 'Probe.swift'),
                'publicFileHashes': {p.relative_to(public).as_posix(): sha(p) for p in sorted(public.rglob('*')) if p.is_file()}}
    (BASE / 'normal-recovery-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')


if __name__ == '__main__':
    require(sys.argv[1:] == ['prepare'], 'Unsupported preparation mode')
    prepare()
