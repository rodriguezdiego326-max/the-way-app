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

import hashlib
TEAM='7WQC9DJXPS'
BUNDLE='com.rfgforge.solapath'
BUILD='368'
OUT=Path('out/test11')
def check(ok,reason):
    if not ok: raise RuntimeError(reason)
require=check
def digest(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def utc_date(date):
    require(isinstance(date, datetime), "Expected profile date")
    # plistlib reads Apple dates as naive UTC by default.
    return date if date.tzinfo else date.replace(tzinfo=timezone.utc)



def verify_signer(app, profile, team, now):
    # Apply the team requirement only to the app, not to nested Apple frameworks.
    requirement = f'=anchor apple generic and certificate leaf[subject.OU] = "{team}"'
    subprocess.run(["codesign", "--verify", "--strict", "-R", requirement, str(app)], check=True)
    with tempfile.TemporaryDirectory() as directory:
        subprocess.run(["codesign", "-d", "--extract-certificates", str(app)], cwd=directory, check=True)
        leaf = (Path(directory) / "codesign0").read_bytes()
    authorized = profile.get("DeveloperCertificates")
    require(leaf and isinstance(authorized, list) and leaf in authorized,
            "IPA signing certificate is absent from the embedded profile")
    # Both OpenSSL and macOS LibreSSL print these UTC validity dates.
    dates = subprocess.check_output(["openssl", "x509", "-inform", "DER", "-noout", "-dates"], input=leaf)
    bounds = dates.decode("ascii").splitlines()
    require(len(bounds) == 2, "Unexpected signing certificate dates")
    start, end = (datetime.strptime(line, key + "=%b %d %H:%M:%S %Y GMT").replace(tzinfo=timezone.utc)
                  for line, key in zip(bounds, ("notBefore", "notAfter")))
    require(start <= now < end, "IPA signing certificate is outside its validity period")



def web(public):
    files=list(public.rglob('*.js'))
    js=''.join(f.read_text() for f in files)
    for marker in ('https://fhvagufynjjkkrdmytef.supabase.co','sb-r8-synthetic-auth-token','solapath_r8_fhvagu_auth_','owner_community_page','report_shared_item','block_shared_writer','record_safety_check','Purchases are disabled in this version.',os.environ['VITE_SUPABASE_ANON_KEY']):
        check(marker in js,'missing isolated application marker')
    for marker in ('purchase_sandbox_check','Apple subscription testing','AppleSubscriptionTesting','testApplePurchase','purchase_checkout','sb_secret_'):
        check(marker not in js,'unexpected purchase or private configuration')
    for path in Path('dist').rglob('*'):
        if path.is_file(): check(digest(path)==digest(public/path.relative_to('dist')),'bundle mismatch')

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
          utc_date(profile['CreationDate']) <= now < utc_date(profile['ExpirationDate']) and
          'ProvisionedDevices' not in profile and not profile.get('ProvisionsAllDevices'), 'wrong profile')


def inspect(ipa, options):
    with tempfile.TemporaryDirectory() as temp:
        subprocess.run(['unzip', '-q', str(ipa), '-d', temp], check=True)
        app, = (Path(temp) / 'Payload').glob('*.app')
        info=plistlib.loads((app/'Info.plist').read_bytes())
        check(info['CFBundleIdentifier']==BUNDLE and info['CFBundleVersion']==BUILD and info['CFBundleShortVersionString']=='0.3.1','wrong build')
        web(app/'public')
        check(any(app.rglob('PrivacyInfo.xcprivacy')),'missing privacy resource')
        subprocess.run(['codesign', '--verify', '--deep', '--strict', str(app)], check=True)
        rights = plistlib.loads(subprocess.check_output(['codesign', '-d', '--entitlements', ':-', str(app)],
                                                       stderr=subprocess.DEVNULL))
        profile = plistlib.loads(subprocess.check_output(['security', 'cms', '-D', '-i',
                                                        str(app / 'embedded.mobileprovision')]))
        now = datetime.now(timezone.utc)
        check_rights(rights, profile, options, now)
        verify_signer(app, profile, TEAM, now)
    audience=json.loads((OUT/'audience.json').read_text())
    check(audience.get('commit')==os.environ['CM_COMMIT'] and audience.get('status')=='TEST11_INVENTORY' and audience.get('build')==368 and audience.get('automaticTesters')==1,'missing Apple readback')
    result = {'status': 'TEST11_SIGNED', 'source': os.environ['CM_COMMIT'], 'bundle': BUNDLE,
              'build': int(BUILD), 'ipaSha256': digest(ipa), 'internalOnly': True, 'appleUploads': 0,
              'physicalQualified': False, 'audience': audience}
    directory = OUT / 'verified'
    directory.mkdir(parents=True)
    dest = directory / 'SOLAPATH-Test11-368.ipa'
    shutil.copyfile(ipa, dest)
    check(digest(dest) == result['ipaSha256'], 'export changed')
    (directory / 'signed.json').write_text(json.dumps(result) + '\n')


if __name__ == '__main__':
    if sys.argv[1:]==['web']:
        web(Path('ios/App/App/public'))
        print('ISOLATED_WEB_SYNC_PASS')
        sys.exit(0)
    options = plistlib.loads((Path.home() / 'export_options.plist').read_bytes())
    check_options(options)
    if sys.argv[1:] != ['options']:
        path, = sys.argv[1:]
        inspect(Path(path), options)
