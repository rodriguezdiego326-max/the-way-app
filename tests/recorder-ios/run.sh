#!/bin/bash
set -euo pipefail
python3 -B tests/recorder-ios/package.py simulator
cd out/recorder-ios
bundle=com.rfgforge.solapath.staging
device=$(xcrun simctl list devices available --json | python3 -c '
import json,sys
print(max((tuple(map(int,k.split(".iOS-")[1].split("-"))),d["udid"]) for k,v in json.load(sys.stdin)["devices"].items() if ".iOS-" in k for d in v if d["name"].startswith("iPhone") and d["isAvailable"])[1])')
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$RUNNER_TEMP/RecorderDerived" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= build
app="$RUNNER_TEMP/RecorderDerived/Build/Products/Release-iphonesimulator/App.app"
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")" = "$bundle"
test ! -e "$app/embedded.mobileprovision"
cmp www/main.js "$app/public/main.js"
python3 -B ../../scripts/verify-staging-export-ios.py --check-simulator "$app" 315
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
data=$(xcrun simctl get_app_container "$device" "$bundle" data)
report="$data/Documents/RecorderProbe/probe.txt"
wait_stage() {
  for ((i=0;i<90;i++)); do
    value=$(cat "$report" 2>/dev/null || true)
    if [[ "$value" == "$1" ]]; then echo "$1"; return 0; fi
    if [[ "$value" == failed_* ]]; then echo "$value"; return 1; fi
    sleep 1
  done
  echo "Timed out waiting for $1"
  return 1
}
xcrun simctl launch "$device" "$bundle"
wait_stage awaiting_restart
sleep 2
original="$data/Documents/RecorderProbe/probe.m4a"
test -s "$original"
cp "$original" "$RUNNER_TEMP/original.m4a"
xcrun simctl terminate "$device" "$bundle"
xcrun simctl launch "$device" "$bundle"
wait_stage awaiting_resume
xcrun simctl launch "$device" com.apple.Preferences
sleep 3
xcrun simctl launch "$device" "$bundle"
wait_stage passed
cmp "$original" "$RUNNER_TEMP/original.m4a"
test -z "$(find "$data/Library/Caches/RecorderProbeParts" -type f -name '*.m4a' -print -quit)"
echo "Recorder simulator passed for $GITHUB_SHA"
