#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
export PYTHONDONTWRITEBYTECODE=1
readonly d=tests/subscriptions/customer-device/staging-screenshot-20261221
readonly private=out/staging-screenshot/private
export SCREENSHOT_STARTED_MS="$(node -p 'Date.now()')"
# Validate source and approved activation before reading existing Apple inventory.
node "$d/live.mjs" preflight
bash tests/sermon-app-native/verify-sdk27-toolchain.sh
test "$(node -p 'process.versions.node.split(".")[0]')" = 24
node --test "$d/contract.test.mjs"
python3 -B "$d/test_prepare.py"
python3 -B "$d/prepare.py" ios/App
# Remove stale package resolver state from this disposable checkout.
rm -rf ios/App/App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm
readonly derived="$(mktemp -d)"
trap 'rm -rf "$derived"' EXIT
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -configuration Release \
 -destination 'generic/platform=iOS' -derivedDataPath "$derived" \
 ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO \
 CODE_SIGN_ENTITLEMENTS= CODE_SIGN_IDENTITY= DEVELOPMENT_TEAM= PROVISIONING_PROFILE_SPECIFIER= \
 PRODUCT_BUNDLE_IDENTIFIER=com.rfgforge.solapath.staging build
readonly unsigned="$derived/Build/Products/Release-iphoneos/App.app"
python3 -B "$d/verify.py" unsigned "$unsigned"
node --input-type=module <<'JS'
if(Number(process.env.SCREENSHOT_STARTED_MS)+24*60*1000-Date.now()<12*60*1000)throw Error('insufficient_sign_and_delivery_time');
JS
node "$d/live.mjs" recheck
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
python3 -B "$d/verify.py" verify "${ipas[0]}" "$unsigned" "$HOME/export_options.plist" > "$private/signed.json"
cp "$private/signed.json" out/staging-screenshot/evidence/signed.json
node "$d/live.mjs" deliver "${ipas[0]}"
