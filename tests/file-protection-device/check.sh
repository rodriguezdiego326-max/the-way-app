#!/bin/bash
set -euo pipefail
export DEVELOPER_DIR
DEVELOPER_DIR=$(python3 -B tests/sermon-app-native/verify.py xcode)
output="${RUNNER_TEMP:?}/ProtectionEvidenceTests"
swiftc tests/file-protection-device/Evidence.swift tests/file-protection-device/EvidenceTests.swift -o "$output"
"$output"
node tests/file-protection-device/prepare.mjs
xcodebuild -version
xcrun --sdk iphonesimulator --show-sdk-version
cd out/file-protection-device
# This is unsigned build validation, not a signing/release gate.
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath "$RUNNER_TEMP/ProtectionDeviceDerived" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= build
python3 -B ../../tests/file-protection-device/verify.py bundle "$RUNNER_TEMP/ProtectionDeviceDerived/Build/Products/Release-iphoneos/App.app" iphoneos
bundle=com.rfgforge.solapath.staging
device=$(xcrun simctl list devices available --json | python3 -B ../../tests/recorder-ios/cloud/select-device.py)
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$RUNNER_TEMP/ProtectionSimulatorDerived" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= build
app="$RUNNER_TEMP/ProtectionSimulatorDerived/Build/Products/Release-iphonesimulator/App.app"
python3 -B ../../tests/file-protection-device/verify.py bundle "$app" iphonesimulator
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
data=$(xcrun simctl get_app_container "$device" "$bundle" data)
report="$data/Documents/FileProtectionDeviceEvidence/result.json"
test ! -e "$report"
xcrun simctl launch "$device" "$bundle"
completed=false
for ((i=0;i<90;i++)); do
  if [[ -f "$report" ]] && python3 -B - "$report" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]));sys.exit(0 if r['status'] in ['STOPPED','DEVICE_REQUIRED','PASS'] else 1)
PY
  then completed=true; break; fi
  sleep 1
done
$completed || { echo 'Diagnostic observation timed out'; exit 1; }
cp "$report" simulator-result.json
xcrun simctl terminate "$device" "$bundle"
python3 -B ../../tests/file-protection-device/verify.py simulator simulator-result.json
