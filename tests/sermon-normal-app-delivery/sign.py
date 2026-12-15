"""Verify the local internal-only normal-app IPA without publishing its bytes."""
from datetime import datetime, timezone
import hashlib
import importlib.util
import json
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BUILD = 343
TEAM = '7WQC9DJXPS'
OUT = ROOT / 'out/normal-app-delivery'
PROJECT = ROOT / 'out/recorder-ios/ios/App/App.xcodeproj/project.pbxproj'
OPTIONS = Path.home() / 'export_options.plist'
SPEC = importlib.util.spec_from_file_location('export_verifier', ROOT / 'scripts/verify-staging-export-ios.py')
EXPORT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(EXPORT)
SIGNER = EXPORT.signer


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def resources(app):
    EXPORT.check_resources(app)
    public = app / 'public'
    return {str(path.relative_to(app)): sha(path) for path in sorted(public.rglob('*')) if path.is_file()} | {
        name: sha(app / name) for name in ('PrivacyInfo.xcprivacy', 'capacitor.config.json')}


def check_simulator(source):
    report_path = ROOT / 'out/recorder-ios/normal-recovery-simulator.json'
    report = json.loads(report_path.read_text())
    EXPORT.require(report['status'] == 'PASS' and report['manifest']['sourceCommit'] == source and
                   report['realProviderCalls'] == 0 and report['signed'] is False and report['physicalQualified'] is False and
                   report['first']['stage'] == 'ready' and
                   report['first']['detail'] == 'insights_failure_retry_and_local_result' and report['second']['stage'] == 'passed' and
                   report['first']['pid'] != report['second']['pid'] and report['first']['nonce'] != report['second']['nonce'] and
                   report['second']['detail'] == 'saved_insights_reopen_and_capture_adoption',
                   'Missing same-run normal application rehearsal')
    return sha(report_path)


def run():
    source = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    mode, *args = sys.argv[1:]
    receipt_sha = check_simulator(source)
    if mode == 'prepare' and not args:
        data = json.loads((OUT / 'preflight.json').read_text())
        EXPORT.require(data['status'] == 'NORMAL_RECOVERY_OWNER_PREFLIGHT' and data['buildNumber'] == BUILD and
                       data['sourceCommit'] == source and data['audience']['automaticDistribution'] is False and
                       data['audience']['testerCount'] == 1, 'Missing owner inventory validation')
        text = PROJECT.read_text()
        EXPORT.require(text.count('CURRENT_PROJECT_VERSION = 339;') == 2, 'Unexpected qualified placeholder')
        PROJECT.write_text(SIGNER.allocator.replace_project_version(text, BUILD))
        return
    options = plistlib.loads(OPTIONS.read_bytes())
    SIGNER.check_export(options)
    EXPORT.require(options.get('teamID') == TEAM and options.get('manageAppVersionAndBuildNumber') is False,
                   'Unexpected signing team or automatic version change')
    if mode == 'options' and not args:
        return
    EXPORT.require(mode == 'verify' and len(args) == 2, 'Unsupported verifier operation')
    ipa, unsigned = map(Path, args)
    with tempfile.TemporaryDirectory() as temp:
        subprocess.run(['unzip', '-q', str(ipa), '-d', temp], check=True)
        app, = (Path(temp) / 'Payload').glob('*.app')
        EXPORT.require(resources(app) == resources(unsigned), 'Signed app resources differ from the unsigned target')
        info = plistlib.loads((app / 'Info.plist').read_bytes())
        subprocess.run(['codesign', '--verify', '--deep', '--strict', str(app)], check=True)
        rights = plistlib.loads(subprocess.check_output(['codesign', '-d', '--entitlements', ':-', str(app)], stderr=subprocess.DEVNULL))
        profile = plistlib.loads(subprocess.check_output(['security', 'cms', '-D', '-i', str(app / 'embedded.mobileprovision')]))
        now = datetime.now(timezone.utc)
        SIGNER.check_signed(info, rights, profile, BUILD, options, now)
        SIGNER.verify_signer(app, profile, TEAM, now)
        executable_sha = sha(app / info['CFBundleExecutable'])
    result = {'status': 'NORMAL_RECOVERY_SIGNED_INTERNAL_ONLY', 'sourceCommit': source, 'bundleId': SIGNER.BUNDLE,
              'buildNumber': BUILD, 'version': '0.3.1', 'teamId': TEAM, 'signedInternalOnly': True,
              'ipaSha256': sha(ipa), 'signedExecutableSha256': executable_sha, 'simulatorReceiptSha256': receipt_sha,
              'signedResourcesMatchUnsigned': True, 'providerCalls': 0, 'physicalQualified': False, 'releaseReady': False}
    (OUT / 'signed.json').write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(result))


if __name__ == '__main__':
    run()
