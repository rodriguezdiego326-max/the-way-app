"""Read-only verification of the exact previously signed Build 341 IPA."""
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
SHA = '9177f7b61ed6e5568408a91939d4d99866ab35cb28a8e4660b4e4bdde7c7841e'
TEAM = '7WQC9DJXPS'
BUNDLE = 'com.rfgforge.solapath.staging'
SOURCE = b'dcce1576e98d285108e8fa50bd764635408c8636'
AUDIO = {'sample-en.m4a': '2c667fbcd4f2fb9253b9c21ca3ba227220fffd4ed168c35acf65a4b296333c58',
         'sample-es.m4a': '778c13b286d5a812012c04293953de1a76a70299f73949fed4c6683517d94d07'}

def verify(path):
    raw = path.read_bytes()
    assert len(raw) == 11207278 and hashlib.sha256(raw).hexdigest() == SHA
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        assert all(not p.startswith('/') and '..' not in Path(p).parts for p in names)
        app_names = {p.split('/')[1] for p in names if p.startswith('Payload/') and len(p.split('/')) > 2}
        assert len(app_names) == 1
        prefix = 'Payload/' + next(iter(app_names)) + '/'
        info = plistlib.loads(archive.read(prefix + 'Info.plist'))
        assert info['CFBundleIdentifier'] == BUNDLE
        assert info['CFBundleShortVersionString'] == '0.3.1'
        assert info['CFBundleVersion'] == '341'
        assert 'NSSpeechRecognitionUsageDescription' not in info
        assert 'NSMicrophoneUsageDescription' not in info
        assert b"connect-src 'none'" in archive.read(prefix + 'public/index.html')
        assert SOURCE in archive.read(prefix + 'public/main.js')
        for name, expected in AUDIO.items():
            assert hashlib.sha256(archive.read(prefix + 'public/' + name)).hexdigest() == expected
    spec = importlib.util.spec_from_file_location('export_verifier', ROOT / 'scripts/verify-staging-export-ios.py')
    export_verifier = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(export_verifier)
    with tempfile.TemporaryDirectory() as folder:
        subprocess.run(['unzip', '-q', str(path), '-d', folder], check=True, capture_output=True)
        app, = (Path(folder) / 'Payload').glob('*.app')
        info = plistlib.loads((app / 'Info.plist').read_bytes())
        assert info.get('CAPACITOR_DEBUG') is False
        assert plistlib.loads((app / 'PrivacyInfo.xcprivacy').read_bytes()) == export_verifier.PRIVACY
        assert not (app / 'PlugIns').exists() and not (app / 'Watch').exists()
        subprocess.run(['codesign', '--verify', '--deep', '--strict', str(app)], check=True, capture_output=True)
        rights = plistlib.loads(subprocess.check_output(['codesign', '-d', '--entitlements', ':-', str(app)], stderr=subprocess.DEVNULL))
        profile = plistlib.loads(subprocess.check_output(['security', 'cms', '-D', '-i', str(app / 'embedded.mobileprovision')]))
        opts = {'testFlightInternalTestingOnly': True, 'destination': 'export', 'method': 'app-store-connect',
                'teamID': TEAM, 'provisioningProfiles': {BUNDLE: profile['UUID']}}
        now = datetime.now(timezone.utc)
        export_verifier.signer.check_signed(info, rights, profile, 341, opts, now)
        export_verifier.signer.verify_signer(app, profile, TEAM, now)

if __name__ == '__main__':
    try:
        assert len(sys.argv) == 2
        verify(Path(sys.argv[1]))
        print('EXISTING_SIGNED_BUILD341_IPA_VERIFIED')
    except Exception:
        print('EXISTING_SIGNED_BUILD341_IPA_REJECTED', file=sys.stderr)
        raise

