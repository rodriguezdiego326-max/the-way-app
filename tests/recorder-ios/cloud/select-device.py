"""Pick an available iPhone by numeric runtime version, ignoring hardware suffixes."""
import json
import re
import sys


def select(devices):
    candidates = []
    for name, items in devices.items():
        match = re.search(r'\.iOS-(\d+(?:-\d+)*)(?:-|$)', name)
        if not match:
            continue
        version = tuple(map(int, match[1].split('-')))
        for item in items:
            if item.get('isAvailable') and item.get('name', '').startswith('iPhone'):
                candidates.append((version, item['udid']))
    if not candidates:
        raise SystemExit('No available iPhone simulator')
    return max(candidates)[1]


if __name__ == '__main__':
    print(select(json.load(sys.stdin)['devices']))
