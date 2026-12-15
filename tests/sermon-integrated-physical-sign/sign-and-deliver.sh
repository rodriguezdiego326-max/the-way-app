#!/bin/bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$(uname -s)" = Darwin
test "${CM_BRANCH:-}" = codex/a17-integrated-physical-sign
test "${CM_COMMIT:-}" = "$(git rev-parse HEAD)"
test "${FIXTURE_REVIEWED_COMMIT:-}" = "$CM_COMMIT"
test "${CM_BUILD_DIR:-}" = "$(pwd)"
test -z "${CM_TAG:-}${CM_PULL_REQUEST_NUMBER:-}${GITHUB_ACTIONS:-}${EXPECTED_BUILD_NUMBER:-}${PYTHONOPTIMIZE:-}"
# Verify unchanged exact shipping plus harness source (no patch to original fixture).
test "$(git rev-parse 50736f9e38a56689a3c4a9f6c9376be67cb54a66^{tree})" = 192ab43655916cde3b00f6ebd18bbe5578d45598
git diff --exit-code 50736f9e38a56689a3c4a9f6c9376be67cb54a66 HEAD -- src plugins tests/sermon-integrated-physical tests/sermon-screen-device tests/recorder-ios tests/sermon-app-native ios package.json package-lock.json
test "$(shasum -a 256 plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift | awk '{print $1}')" = 333a7bae45eaa88fbddfa68d0e9d6f0f6bc2fa889f748d0b666aa51d314f04fd
bash tests/sermon-integrated-physical-sign/verify-toolchain.sh
out="$PWD/out/integrated-physical-signing-evidence"
test ! -e "$out"
mkdir -p "$out"
private="$(mktemp -d)"
trap 'rm -rf "$private"' EXIT
npm ci --ignore-scripts --no-audit --no-fund
node --import ./tests/subscriptions/offline-network-guard.mjs --test tests/sermon-integrated-physical/*.test.mjs tests/sermon-screen-device/*.test.mjs scripts/test-integrated-physical-*.mjs
python3 -B -m unittest discover -s tests/sermon-integrated-physical-sign -p 'test_*.py'
# No archive/signing/upload until the fixed existing owner inventory passes.
node scripts/integrated-physical-owner-delivery.mjs preflight
bash tests/sermon-integrated-physical-sign/check.sh "$private"
project="$PWD/out/recorder-ios/ios/App/App.xcodeproj"
(cd out/recorder-ios/ios/App && xcode-project use-profiles --custom-export-options='{"testFlightInternalTestingOnly":true,"destination":"export","manageAppVersionAndBuildNumber":false}')
python3 -B tests/sermon-integrated-physical-sign/sign_verify.py options
xcodebuild -quiet -project "$project" -scheme App -configuration Release -destination 'generic/platform=iOS' -derivedDataPath "$private/signed-derived" -archivePath "$private/fixture.xcarchive" ARCHS=arm64 archive
xcodebuild -quiet -exportArchive -archivePath "$private/fixture.xcarchive" -exportOptionsPlist "$HOME/export_options.plist" -exportPath "$private/ipa"
shopt -s nullglob
ipas=("$private/ipa/"*.ipa)
test "${#ipas[@]}" = 1
python3 -B tests/sermon-integrated-physical-sign/sign_verify.py verify "${ipas[0]}" "$private/device/Build/Products/Release-iphoneos/App.app"
# Fresh exact inventory is required by deliver, before the only upload.
node scripts/integrated-physical-owner-delivery.mjs deliver "${ipas[0]}"
