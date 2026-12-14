#!/bin/bash
set -euo pipefail
python3 -B tests/recorder-ios/package.py simulator
node tests/recorder-ios/live/prepare.mjs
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
echo "PROBE_DEVICE=$device" >> "$GITHUB_ENV"
