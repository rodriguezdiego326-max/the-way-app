"""Prepare and locally verify a candidate using a live owner-only preflight.
No archive upload, Apple writes or assignment. Fail closed on absent evidence."""
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
from runpy import run_path
import subprocess
import sys
import tempfile

BUNDLE = 'com.rfgforge.solapath.staging'
APP = '6845691284'
GROUP = '2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7'
BRANCH = 'codex/solapath-customer-device-startup-365-review'
CHECKOUT = Path.cwd()
def need(ok, reason):
    if not ok:
        raise ValueError(reason)

def receipt_number(r, source):
    need(r.get('status') == 'STAGING_OWNER_READ_ONLY_PREFLIGHT'
         and r.get('app') == APP and r.get('bundle') == BUNDLE and r.get('group') == GROUP
         and r.get('ownerCount') == 1 and r.get('automaticDistribution') is False
         and r.get('marketingVersion') == '0.3.1' and r.get('readOnly') is True
         and r.get('upload') is False and r.get('assignment') is False
         and r.get('sourceCommit') == source
         and re.fullmatch(r'[a-f0-9]{64}', r.get('inventoryDigest', '')),
         'Invalid owner-only inventory receipt')
    high, build = r.get('highest'), r.get('proposedBuild')
    need(type(high) is int and type(build) is int and high == 364 and build == 365
         and r.get('priorBuild') == '7623bc22-04d2-4198-b0df-eefe49178c98',
         'Invalid allocated candidate build')
    return build

def verify_environment(env, head):
    need(env.get('CM_BRANCH') == BRANCH and env.get('CM_COMMIT') == head
         and env.get('CUSTOMER_REVIEWED_COMMIT') == head
         and env.get('CM_BUILD_DIR') == str(CHECKOUT)
         and not any(env.get(k) for k in ('CM_TAG','CM_PULL_REQUEST_NUMBER','GITHUB_ACTIONS','PYTHONOPTIMIZE'))
         and re.fullmatch(r'[a-f0-9]{40}', head), 'Wrong isolated builder')

def check_info(info, number):
    need(info.get('CFBundleIdentifier') == BUNDLE
         and info.get('CFBundleDisplayName') == 'SOLAPATH Staging'
         and info.get('CFBundleVersion') == str(number)
         and info.get('CFBundleShortVersionString') == '0.3.1'
         and info.get('CFBundleSupportedPlatforms') == ['iPhoneOS']
         and info.get('DTSDKName') == 'iphoneos27.2'
         and info.get('MinimumOSVersion') == '15.0'
         and not info.get('CFBundleURLTypes')
         and not any(info.get(k) for k in ('SolapathInternalCheckoutDiagnostic','SolapathProductionCheckout',
             'SolapathStagingFamilySandboxCheckout','SolapathCustomerSandboxOnly')), 'Unexpected signed app metadata')

def check_options(opts, staging):
    staging['check_export'](opts)
    need(opts.get('manageAppVersionAndBuildNumber') is False, 'Automatic Apple build mutation denied')

def main():
    args = sys.argv[1:]
    need(len(args) in (2,4) and args[0] in ('prepare','verify'), 'Expected prepare RECEIPT or verify RECEIPT IPA UNSIGNED_APP')
    head = subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
    verify_environment(os.environ, head)
    receipt = json.loads(Path(args[1]).read_text())
    build = receipt_number(receipt, head)
    native = run_path('scripts/customer-device-native.py')
    staging = run_path('scripts/verify-staging-ios.py')
    if args[0] == 'prepare':
        need(len(args) == 2, 'Unexpected prepare argument')
        native['prepare'](str(build))
        print('Local Staging native identity prepared against owner-only inventory; no upload.')
        return
    need(len(args) == 4, 'Missing signed local archive and exact same-run unsigned app')
    ipa = Path(args[2]).resolve()
    need(ipa.suffix == '.ipa' and ipa.is_file(), 'Missing local signed IPA')
    opts = plistlib.loads((Path.home()/'export_options.plist').read_bytes())
    check_options(opts, staging)
    # Stronger parallel verifier includes safe single-app ZIP extraction, exact TEAM,
    # byte-identical same-run capacitor/privacy/web resources, signature/profile and architecture.
    contract = run_path('tests/subscriptions/customer-device/signing-contract.py')
    evidence = contract['verify'](ipa, Path(args[3]).resolve(), Path('dist').resolve(),
                                  Path.home()/'export_options.plist', CHECKOUT)
    need(evidence.get('signedResourcesMatchUnsigned') is True and evidence.get('buildNumber') == build,
         'Signed resources or build differ')
    print(json.dumps(dict(status='LOCAL_SIGNED_STAGING_REVIEW',sourceCommit=head,bundle=BUNDLE,buildNumber=build,
        signedInternalOnly=True,ipaSha256=hashlib.file_digest(ipa.open('rb'),'sha256').hexdigest(),
        signedResourcesMatchUnsigned=True,upload=False,assignment=False,physicalQualified=False)))
if __name__=='__main__':
    main()
