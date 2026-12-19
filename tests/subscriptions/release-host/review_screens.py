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
PRODUCTS = {'com.rfgforge.solapath.' + plan + '.' + term
            for plan in ('family', 'plus') for term in ('monthly', 'annual')}


def catalog():
    recorded = json.loads(EVIDENCE.read_text(encoding='utf8'))
    items = recorded['products']
    ids = {p['appleId'] for p in items}
    if (recorded['app']['id'] != '6803636196' or len(items) != 4 or len(ids) != 4
            or any(not i.isascii() or not i.isdigit() for i in ids)
            or {p['productId'] for p in items} != PRODUCTS):
        raise ValueError('Reconcile the app and product catalog before using these filenames')
    return {p['appleId']: p['productId'] for p in items}


def inspect_capture(path):
    if path.is_symlink() or not path.is_file():
        return 'missing or linked file'
    try:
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
            if im.mode == 'RGBA' and im.getextrema()[3] != (255, 255):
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
