"""Read-only verification of the exact previously signed Build 316 IPA."""
import hashlib
import importlib.util
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile
import zipfile
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
SHA = '56270ab6dd71f0ecf412a2187072c2b763b7d2a05e0a0261350dd9860bee8964'
TEAM = '7WQC9DJXPS'
BUNDLE = 'com.rfgforge.solapath.staging'


def verify(path):
    raw = path.read_bytes()
    assert len(raw) == 6364611 and hashlib.sha256(raw).hexdigest() == SHA
    with zipfile.ZipFile(path) as archive:
        assert all(not p.startswith('/') and '..' not in Path(p).parts for p in archive.namelist())
    spec = importlib.util.spec_from_file_location('export_verifier', ROOT / 'scripts/verify-staging-export-ios.py')
    verifier = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(verifier)
    with tempfile.TemporaryDirectory() as folder:
        subprocess.run(['unzip', '-q', str(path), '-d', folder], check=True, capture_output=True)
        app, = (Path(folder) / 'Payload').glob('*.app')
        verifier.check_resources(app)
        subprocess.run(['codesign', '--verify', '--deep', '--strict', str(app)], check=True, capture_output=True)
        rights = plistlib.loads(subprocess.check_output(['codesign', '-d', '--entitlements', ':-', str(app)], stderr=subprocess.DEVNULL))
        profile = plistlib.loads(subprocess.check_output(['security', 'cms', '-D', '-i', str(app / 'embedded.mobileprovision')]))
        opts = {'testFlightInternalTestingOnly': True, 'destination': 'export', 'method': 'app-store-connect',
                'teamID': TEAM, 'provisioningProfiles': {BUNDLE: profile['UUID']}}
        now = datetime.now(timezone.utc)
        verifier.signer.check_signed(plistlib.loads((app / 'Info.plist').read_bytes()), rights, profile, 316, opts, now)
        verifier.signer.verify_signer(app, profile, TEAM, now)


if __name__ == '__main__':
    try:
        assert len(sys.argv) == 2
        verify(Path(sys.argv[1]))
        print('EXISTING_SIGNED_BUILD316_IPA_VERIFIED')
    except Exception:
        print('EXISTING_SIGNED_BUILD316_IPA_REJECTED', file=sys.stderr)
        sys.exit(1)
