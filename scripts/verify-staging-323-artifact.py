"""Read-only verification of the exact previously signed Build 323 IPA."""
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
SHA = '0bc5b3e10bb577ba46bbcb334907718b055b6b2e731fdebe8f93ab0965fd001b'
TEAM = '7WQC9DJXPS'
BUNDLE = 'com.rfgforge.solapath.staging'


def verify(path):
    raw = path.read_bytes()
    assert len(raw) == 6340291 and hashlib.sha256(raw).hexdigest() == SHA
    with zipfile.ZipFile(path) as archive:
        assert all(not p.startswith('/') and '..' not in Path(p).parts for p in archive.namelist())
    spec = importlib.util.spec_from_file_location('export_verifier', ROOT / 'scripts/verify-staging-export-ios.py')
    verifier = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(verifier)
    with tempfile.TemporaryDirectory() as folder:
        subprocess.run(['unzip', '-q', str(path), '-d', folder], check=True, capture_output=True)
        app, = (Path(folder) / 'Payload').glob('*.app')
        notices = {'NSMicrophoneUsageDescription': 'Record a short test phrase after you tap Record. The app deletes the clip after the check.', 'NSSpeechRecognitionUsageDescription': 'Transcribe your test phrase on this iPhone to check the recorder. No audio is uploaded.'}
        info = plistlib.loads((app/'Info.plist').read_bytes())
        assert all(info.get(k)==v for k,v in notices.items())
        assert not set(info) & (verifier.FORBIDDEN_INFO-set(notices))
        assert info.get('CAPACITOR_DEBUG') is False
        assert plistlib.loads((app/'PrivacyInfo.xcprivacy').read_bytes())==verifier.PRIVACY
        assert not (app/'PlugIns').exists() and not (app/'Watch').exists()
        assert b"connect-src 'none'" in (app/'public/index.html').read_bytes()
        assert b'28a09a9b00931437fddc06d3a14f7cfbb09dd4ac' in (app/'public/main.js').read_bytes()
        subprocess.run(['codesign', '--verify', '--deep', '--strict', str(app)], check=True, capture_output=True)
        rights = plistlib.loads(subprocess.check_output(['codesign', '-d', '--entitlements', ':-', str(app)], stderr=subprocess.DEVNULL))
        profile = plistlib.loads(subprocess.check_output(['security', 'cms', '-D', '-i', str(app / 'embedded.mobileprovision')]))
        opts = {'testFlightInternalTestingOnly': True, 'destination': 'export', 'method': 'app-store-connect',
                'teamID': TEAM, 'provisioningProfiles': {BUNDLE: profile['UUID']}}
        now = datetime.now(timezone.utc)
        verifier.signer.check_signed(plistlib.loads((app / 'Info.plist').read_bytes()), rights, profile, 323, opts, now)
        verifier.signer.verify_signer(app, profile, TEAM, now)


if __name__ == '__main__':
    try:
        assert len(sys.argv) == 2
        verify(Path(sys.argv[1]))
        print('EXISTING_SIGNED_BUILD323_IPA_VERIFIED')
    except Exception:
        print('EXISTING_SIGNED_BUILD323_IPA_REJECTED', file=sys.stderr)
        sys.exit(1)
