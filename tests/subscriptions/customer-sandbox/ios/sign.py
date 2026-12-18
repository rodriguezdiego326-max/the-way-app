"""Inspect a local export and retain only the verified internal-use IPA and receipt."""
from datetime import datetime, timezone
import importlib.util
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile

from verify import BUNDLE, BUILD, check, digest, verify

TEAM = '7WQC9DJXPS'
OUT = Path('out/customer-sandbox')
SPEC = importlib.util.spec_from_file_location('certificates', 'scripts/verify-staging-ios.py')
certificates = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(certificates)


def check_options(options):
    profiles = options.get('provisioningProfiles', {})
    check(options.get('method') in ('app-store', 'app-store-connect') and
          options.get('destination') == 'export' and options.get('teamID') == TEAM and
          options.get('testFlightInternalTestingOnly') is True and
          options.get('manageAppVersionAndBuildNumber') is False and
          set(profiles) == {BUNDLE} and profiles[BUNDLE], 'invalid internal export')


def check_rights(rights, profile, options, now):
    app_id = TEAM + '.' + BUNDLE
    for props in [rights, profile['Entitlements']]:
        check(props.get('application-identifier') == app_id and
              props.get('com.apple.developer.team-identifier') == TEAM and
              props.get('aps-environment') == 'production' and
              props.get('get-task-allow', False) is False, 'wrong identity or permissions')
    check(rights.get('keychain-access-groups', [app_id]) == [app_id] and
          set(rights) <= {'application-identifier', 'com.apple.developer.team-identifier',
                          'keychain-access-groups', 'beta-reports-active', 'get-task-allow',
                          'aps-environment'}, 'unexpected entitlement')
    check(profile['TeamIdentifier'] == [TEAM] and profile['Entitlements']['beta-reports-active'] is True and
          options['provisioningProfiles'][BUNDLE] in (profile['Name'], profile['UUID']) and
          certificates.utc_date(profile['CreationDate']) <= now < certificates.utc_date(profile['ExpirationDate']) and
          'ProvisionedDevices' not in profile and not profile.get('ProvisionsAllDevices'), 'wrong profile')


def inspect(ipa, options):
    audience = json.loads((OUT / 'audience.json').read_text())
    check(audience['status'] == 'CUSTOMER_SANDBOX_INVENTORY' and audience['build'] == int(BUILD) and
          audience['distribution'] == 'HOLD', 'missing audience check')
    with tempfile.TemporaryDirectory() as temp:
        subprocess.run(['unzip', '-q', str(ipa), '-d', temp], check=True)
        app, = (Path(temp) / 'Payload').glob('*.app')
        verify(app, 'iPhoneOS', signed=True)
        subprocess.run(['codesign', '--verify', '--deep', '--strict', str(app)], check=True)
        rights = plistlib.loads(subprocess.check_output(['codesign', '-d', '--entitlements', ':-', str(app)],
                                                       stderr=subprocess.DEVNULL))
        profile = plistlib.loads(subprocess.check_output(['security', 'cms', '-D', '-i',
                                                        str(app / 'embedded.mobileprovision')]))
        now = datetime.now(timezone.utc)
        check_rights(rights, profile, options, now)
        certificates.verify_signer(app, profile, TEAM, now)
    result = {'status': 'CUSTOMER_SANDBOX_SIGNED', 'source': os.environ['CM_COMMIT'], 'bundle': BUNDLE,
              'build': int(BUILD), 'ipaSha256': digest(ipa), 'internalOnly': True, 'appleUploads': 0,
              'physicalQualified': False, 'audience': audience}
    directory = OUT / 'verified'
    directory.mkdir()
    dest = directory / 'SOLAPATH-Sandbox-363.ipa'
    shutil.copyfile(ipa, dest)
    check(digest(dest) == result['ipaSha256'], 'export changed')
    (directory / 'signed.json').write_text(json.dumps(result) + '\n')


if __name__ == '__main__':
    options = plistlib.loads((Path.home() / 'export_options.plist').read_bytes())
    check_options(options)
    if sys.argv[1:] != ['options']:
        path, = sys.argv[1:]
        inspect(Path(path), options)
