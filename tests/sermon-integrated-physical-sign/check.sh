#!/bin/bash
set -euo pipefail
[[ "$#" == 1 && "${CM_BRANCH:-}" == codex/a17-integrated-physical-sign && "${CM_COMMIT:-}" == "$(git rev-parse HEAD)" && "${FIXTURE_REVIEWED_COMMIT:-}" == "$CM_COMMIT" && "${CM_BUILD_DIR:-}" == "$(pwd)" && -z "${CM_TAG:-}${CM_PULL_REQUEST_NUMBER:-}${GITHUB_ACTIONS:-}${EXPECTED_BUILD_NUMBER:-}" ]]
base="$1"
test -d "$base"
# Verify the exact qualified toolchain again before generating or compiling.
bash tests/sermon-integrated-physical-sign/verify-toolchain.sh
# Existing generator prepares isolated unsigned inputs only; no strict signer.
python3 -B tests/sermon-screen-device/package.py simulator
node tests/sermon-integrated-physical-sign/prepare.mjs
python3 -B tests/sermon-integrated-physical-sign/package.py rewrite
xcodebuild -version
xcrun --sdk iphoneos --show-sdk-version
xcrun --sdk iphonesimulator --show-sdk-version
xcodebuild -quiet -project out/recorder-ios/ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath "$base/device" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= build
python3 -B tests/sermon-integrated-physical-sign/package.py verify "$base/device/Build/Products/Release-iphoneos/App.app" iphoneos
device=$(xcrun simctl list devices available --json | python3 -B tests/recorder-ios/cloud/select-device.py)
xcodebuild -quiet -project out/recorder-ios/ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$base/simulator" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= build
app="$base/simulator/Build/Products/Release-iphonesimulator/App.app"
python3 -B tests/sermon-integrated-physical-sign/package.py verify "$app" iphonesimulator
bundle=org.solapath.fixture.audioprotection
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
data=$(xcrun simctl get_app_container "$device" "$bundle" data)
prefix=$(git rev-parse HEAD | cut -c1-12)
negative="$data/Documents/PhysicalSimulatorBlocked-$prefix.json"
test ! -e "$negative"
test ! -e "$data/Documents/PhysicalEvidence-$prefix"
xcrun simctl launch "$device" "$bundle"
for ((i=0;i<90;i++)); do [[ ! -f "$negative" ]] || break; sleep 1; done
test -f "$negative"
cp "$negative" out/recorder-ios/physical-simulator-blocked.json
xcrun simctl terminate "$device" "$bundle"
test ! -e "$data/Documents/PhysicalEvidence-$prefix"
test ! -e "$data/Documents/ScreenCheckEvidence"
python3 -B - <<'PYTHON'
import json,os
r=json.load(open('out/recorder-ios/physical-simulator-blocked.json'));print(json.dumps(r))
assert r==dict(sourceCommit=os.environ['CM_COMMIT'],buildNumber=6,simulator=True,status='ALL_PHYSICAL_PHASES_REJECTED',physicalQualified=False,signingEligible=False,releaseReady=False),r
PYTHON
