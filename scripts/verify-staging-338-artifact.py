"""Read-only verification of the exact previously signed Build 338 IPA."""
import hashlib, json
import importlib.util
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile
import zipfile
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
SHA = '7a44775cfa4cc543a317eb90f2956d19b1d5b5b82fc21eca942d0b0424ab1e09'
TEAM = '7WQC9DJXPS'
BUNDLE = 'com.rfgforge.solapath.staging'


def verify(path):
    raw = path.read_bytes()
    assert len(raw) == 11029304 and hashlib.sha256(raw).hexdigest() == SHA
    with zipfile.ZipFile(path) as archive:
        assert all(not p.startswith('/') and '..' not in Path(p).parts for p in archive.namelist())
    spec = importlib.util.spec_from_file_location('export_verifier', ROOT / 'scripts/verify-staging-export-ios.py')
    verifier = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(verifier)
    with tempfile.TemporaryDirectory() as folder:
        subprocess.run(['unzip', '-q', str(path), '-d', folder], check=True, capture_output=True)
        app, = (Path(folder) / 'Payload').glob('*.app')
        notices = {}
        info = plistlib.loads((app/'Info.plist').read_bytes())
        assert 'NSSpeechRecognitionUsageDescription' not in info
        assert not set(info) & (verifier.FORBIDDEN_INFO-set(notices))
        assert info.get('CAPACITOR_DEBUG') is False
        assert plistlib.loads((app/'PrivacyInfo.xcprivacy').read_bytes())==verifier.PRIVACY
        assert not (app/'PlugIns').exists() and not (app/'Watch').exists()
        assert b"connect-src https://axlfbhiedcrefyffmfvs.supabase.co" in (app/'public/index.html').read_bytes()
        assert b'4fd563679a65c2b5637dbf7cc9441f53d4600197' in (app/'public/main.js').read_bytes()
        receipt=json.loads((ROOT/'tests/subscriptions/evidence/recorder-338.json').read_text())
        assert receipt['nativeSplitting'] is True
        for sample in receipt['longform']:
            audio=(app/'public'/('sample-'+sample['lang']+'.m4a')).read_bytes()
            assert len(audio)==sample['size'] and hashlib.sha256(audio).hexdigest()==sample['hash']
        subprocess.run(['codesign', '--verify', '--deep', '--strict', str(app)], check=True, capture_output=True)
        rights = plistlib.loads(subprocess.check_output(['codesign', '-d', '--entitlements', ':-', str(app)], stderr=subprocess.DEVNULL))
        profile = plistlib.loads(subprocess.check_output(['security', 'cms', '-D', '-i', str(app / 'embedded.mobileprovision')]))
        opts = {'testFlightInternalTestingOnly': True, 'destination': 'export', 'method': 'app-store-connect',
                'teamID': TEAM, 'provisioningProfiles': {BUNDLE: profile['UUID']}}
        now = datetime.now(timezone.utc)
        verifier.signer.check_signed(plistlib.loads((app / 'Info.plist').read_bytes()), rights, profile, 338, opts, now)
        verifier.signer.verify_signer(app, profile, TEAM, now)


if __name__ == '__main__':
    try:
        assert len(sys.argv) == 2
        verify(Path(sys.argv[1]))
        print('EXISTING_SIGNED_BUILD338_IPA_VERIFIED')
    except Exception:
        print('EXISTING_SIGNED_BUILD338_IPA_REJECTED', file=sys.stderr)
        sys.exit(1)
