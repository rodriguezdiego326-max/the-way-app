"""Offline preflight for SOLAPATH's four proposed review captures. Requires Pillow."""
import hashlib
import json
import sys
from pathlib import Path

from PIL import Image

EVIDENCE = Path(__file__).resolve().parent.parent / 'evidence' / 'APPLE-LAUNCH-READBACK-2026-12-15.json'
# Current SOLAPATH test scope, a subset of Apple's screenshot specifications.
# https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/
SIZES = {(1260, 2736), (1290, 2796), (1320, 2868), (1284, 2778), (1242, 2688),
         (1179, 2556), (1206, 2622), (1170, 2532), (1125, 2436), (1080, 2340)}
BUNDLE = 'com.rfgforge.solapath'
APP = '6803636196'
GROUP = '22633810'
BASE = f'https://appstoreconnect.apple.com/apps/{APP}/distribution'
OFFERS = {
    '6840272143': ('plus.monthly', '1 month', 2),
    '6840272973': ('plus.annual', '1 year', 2),
    '6840273137': ('family.monthly', '1 month', 1),
    '6840273488': ('family.annual', '1 year', 1),
}


def catalog(recorded=None):
    if recorded is None:
        recorded = json.loads(EVIDENCE.read_text(encoding='utf8'))
    app = recorded['app']
    items = recorded['products']
    if (app['id'] != APP or app['bundleId'] != BUNDLE or app['groupId'] != GROUP
            or app['groupUrl'] != f'{BASE}/subscription-groups/{GROUP}'
            or len(items) != len(OFFERS) or {p['appleId'] for p in items} != set(OFFERS)):
        raise ValueError('Reconcile the app and product catalog before using these filenames')
    for item in items:
        key = item['appleId']
        suffix, term, level = OFFERS[key]
        if (item['productId'] != f'{BUNDLE}.{suffix}' or item['duration'] != term
                or type(item['level']) is not int or item['level'] != level
                or item['url'] != f'{BASE}/subscriptions/{key}'):
            raise ValueError('Review image would map to a different offer')
    return {p['appleId']: p['productId'] for p in items}


# Fixed-length chunks allowed by the project's privacy preflight. The
# required pixel stream is handled separately. This does not inspect the
# picture for visible personal data or establish Apple's upload eligibility.
FIXED_CHUNKS = {b'IHDR': 13, b'sRGB': 1, b'gAMA': 4, b'cHRM': 32,
                b'pHYs': 9, b'cICP': 4, b'tRNS': 6}


# Local review safeguards only. Never log the embedded values or file path.
def png_container(path):
    # Pillow accepts data beyond IEND. A review copy should contain exactly
    # one PNG, with no sidecar content appended to its container.
    with path.open('rb') as src:
        if src.read(8) != b'\x89PNG\r\n\x1a\n':
            return 'unreadable PNG'
        while True:
            header = src.read(8)
            if len(header) != 8:
                return 'unreadable PNG'
            size, kind = int.from_bytes(header[:4], 'big'), header[4:]
            if kind == b'IEND':
                # IEND is always empty and has a fixed CRC.
                if size or src.read(4) != bytes.fromhex('ae426082'):
                    return 'unreadable PNG'
                return 'extra content after image' if src.read(1) else None
            if kind in (b'acTL', b'fcTL', b'fdAT'):
                return 'animated container requires review'
            if kind == b'eXIf':
                return 'embedded camera or device metadata requires review'
            if kind in (b'iTXt', b'tEXt', b'zTXt'):
                return 'embedded text requires review'
            if kind == b'tIME':
                return 'embedded timestamp requires review'
            # A registered public chunk can still contain descriptive strings,
            # suggested palettes, vendor data or a whole compressed ICC profile.
            # Flag it for private manual review. Do not strip it from a capture.
            if kind == b'iCCP':
                return 'embedded color profile requires review'
            # PNG reserves a lowercase second letter for private chunks.
            # Do not log, interpret or strip vendor-specific payloads.
            if 97 <= kind[1] <= 122:
                return 'private PNG metadata requires review'
            if size > 0x7fffffff:
                return 'unreadable PNG'
            if kind != b'IDAT':
                if kind not in FIXED_CHUNKS:
                    return 'unreviewed PNG metadata requires review'
                if size != FIXED_CHUNKS[kind]:
                    return 'unreadable PNG'
            src.seek(size + 4, 1)


def inspect_capture(path):
    if path.is_symlink() or not path.is_file():
        return 'missing or linked file'
    try:
        problem = png_container(path)
        if problem:
            return problem
        with Image.open(path, formats=['PNG']) as im:
            if tuple(sorted(im.size)) not in SIZES:
                return 'size outside this test set'
            if im.mode not in ('RGB', 'RGBA') or im.n_frames != 1:
                return 'need one RGB or RGBA image'
            im.verify()
        with Image.open(path, formats=['PNG']) as im:
            im.load()
            if im.getexif().get(34853) or 34853 in im.getexif():
                return 'location metadata requires review'
            if im.text:
                return 'embedded text requires review'
            if ('transparency' in im.info or im.mode == 'RGBA') and im.convert('RGBA').getextrema()[3] != (255, 255):
                return 'transparent pixels'
            rgb = im.convert('RGB')
            if all(lo == hi for lo, hi in rgb.getextrema()):
                return 'blank image'
            return hashlib.sha256(rgb.tobytes()).digest()
    except (OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        return 'unreadable PNG'


def inspect_folder(folder):
    results = {}
    seen = {}
    for key, product in catalog().items():
        result = inspect_capture(folder / (key + '.png'))
        if isinstance(result, bytes):
            if result in seen:
                results[seen[result]] = results[product] = 'repeated image, compare both offers'
            else:
                seen[result] = product
                results[product] = 'visual review needed'
        else:
            results[product] = result
    return results


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Supply one private capture directory outside this repository')
    directory = Path(sys.argv[1]).resolve()
    root = Path(__file__).resolve().parents[3]
    if not directory.is_dir() or directory == root or root in directory.parents:
        raise SystemExit('Use a private folder outside this repository')
    results = inspect_folder(directory)
    print(json.dumps(results, indent=2))
    raise SystemExit(0 if set(results.values()) == {'visual review needed'} else 1)
