#!/usr/bin/env bash
# No signing or Apple writes before exact independent receipts are validated.
set -euo pipefail
set +x
umask 077
export PYTHONDONTWRITEBYTECODE=1
readonly gate=tests/subscriptions/customer-device/signing
readonly private=out/customer-device-private
mkdir -p out
node "$gate/activate-manual.mjs"
bash tests/sermon-app-native/verify-sdk27-toolchain.sh
test "$(node -p 'process.versions.node.split(".")[0]')" = 24
node "$gate/apple-owner-preflight.mjs" preflight "$private/apple-preflight.json"
npm ci --ignore-scripts --no-audit --no-fund
node --test tests/subscriptions/customer-device/customer-startup-mode.test.mjs tests/subscriptions/customer-device/customer-network-v2.test.mjs tests/subscriptions/customer-device/customer-sdk-transport.test.mjs \
  tests/subscriptions/customer-device/signing/*.test.mjs tests/subscriptions/customer-device/delivery/*.test.mjs
python3 -B tests/subscriptions/customer-device/signing/test_native_signed_review.py
node "$gate/prepare-bound-web.mjs" "$private/binding.json" dist
node scripts/verify-scripture-assets.mjs dist/bible
node_modules/.bin/cap sync ios
python3 -B "$gate/native-signed-review.py" prepare "$private/apple-preflight.json"
readonly derived="$(mktemp -d)"
trap 'rm -rf "$derived"' EXIT
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath "$derived" \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_ENTITLEMENTS= CODE_SIGN_IDENTITY= DEVELOPMENT_TEAM= PROVISIONING_PROFILE_SPECIFIER= \
  PRODUCT_BUNDLE_IDENTIFIER=com.rfgforge.solapath.staging build
readonly unsigned="$derived/Build/Products/Release-iphoneos/App.app"
python3 -B - "$unsigned" <<'PY'
from pathlib import Path
from runpy import run_path
import sys
review=run_path('tests/subscriptions/customer-device/signing-contract.py')
manifests=review['check_unsigned'](Path(sys.argv[1]),Path('dist'))
print('Unsigned required-reason privacy bundle and payload verified; manifest count:',len(manifests))
PY
# Build/upload time remains bounded by activation and the 25-minute workflow.
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';
const a=JSON.parse(readFileSync('out/customer-device-private/activation.json'));
if(a.deadline-Date.now()<12*60*1000)throw Error('insufficient_sign_and_delivery_time');
JS
node "$gate/apple-owner-preflight.mjs" recheck "$private/apple-preflight.json"
xcode-project use-profiles --custom-export-options='{"testFlightInternalTestingOnly":true,"destination":"export","manageAppVersionAndBuildNumber":false}'
python3 -B - <<'PY'
from runpy import run_path
from pathlib import Path
import plistlib
run_path('tests/subscriptions/customer-device/signing-contract.py')['check_options'](plistlib.loads((Path.home()/'export_options.plist').read_bytes()))
PY
(cd ios/App && xcode-project build-ipa --project App.xcodeproj --scheme App)
shopt -s nullglob
ipas=(ios/App/build/ios/ipa/*.ipa)
test "${#ipas[@]}" -eq 1
python3 -B "$gate/native-signed-review.py" verify "$private/apple-preflight.json" "${ipas[0]}" "$unsigned" > "$private/signed.json"
node tests/subscriptions/customer-device/delivery/live-delivery.mjs "${ipas[0]}"
