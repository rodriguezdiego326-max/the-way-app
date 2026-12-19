#!/usr/bin/env bash
# Repository root. Unprivileged offline settings only. Never sync a diagnostic
# build to a phone or reuse these directories in a distribution workflow.
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export VITE_SUPABASE_URL=https://offline.invalid VITE_SUPABASE_ANON_KEY=offline-build-fixture-only
unset VITE_STAGING_FAMILY_SANDBOX_CHECKOUT VITE_STAGING_FAMILY_EXPIRY_TEST VITE_SOLAPATH_ACCOUNT_EXPORT
build_assets() {
  node --max-old-space-size=6144 node_modules/vite/bin/vite.js build --mode "$1" --logLevel error --outDir "$work/$2"
}
build_assets production v3
VITE_SOLAPATH_ACCOUNT_EXPORT=v9 build_assets production v9
node scripts/verify-membership-bundle.mjs "$work/v3" "$work/v9"
python3 -B scripts/test-regular-ios.py "$work/v3" "$work/v9"
build_assets owner-apple-diagnostics owner
VITE_STAGING_FAMILY_EXPIRY_TEST=true build_assets staging-recovery staging
python3 - "$work" <<'PY'
from pathlib import Path
import sys
root=Path(sys.argv[1])
for variant in ('owner','staging','v3','v9'):
    text=''.join(x.read_text() for x in (root/variant/'assets').glob('*.js'))
    for marker in ('apple-subscription-sandbox','Apple subscription testing','Pruebas de suscripción de Apple','internal_diagnostic'):
        if (marker in text)!=(variant=='owner'):
            raise SystemExit('Wrong owner tools in '+variant)
    for marker in ('staging-membership-plan','Start 90-second expiry test','Sandbox plan:'):
        if (marker in text)!=(variant=='staging'):
            raise SystemExit('Wrong expiry tools in '+variant)
print('PASS four separate build configurations with owner and expiry controls isolated')
PY
