#!/bin/bash
set -euo pipefail
number=326
if [[ "${1:-}" == "--prepared" ]]; then
  number="${EXPECTED_BUILD_NUMBER:?}"
  [[ "$number" =~ ^[0-9]+$ ]] && ((number >= 326)) || exit 1
  export RUNNER_TEMP="$(mktemp -d)"
else
# The default macOS 15 runner uses Xcode 16 even with iOS 26 simulators.
DEVELOPER_DIR=$(python3 - <<'PYTHON'
import glob,re
versions = [(tuple(map(int,re.findall(r'\d+',p))),p) for p in glob.glob('/Applications/Xcode_26*.app')
            if re.fullmatch(r'/Applications/Xcode_26(?:[.]\d+)*[.]app',p)]
if not versions:
    raise SystemExit('Xcode 26 required')
print(max(versions)[1]+'/Contents/Developer')
PYTHON
)
export DEVELOPER_DIR
fi
xcodebuild -version
xcrun --sdk iphonesimulator --show-sdk-version
if [[ "${1:-}" != "--prepared" ]]; then python3 -B tests/recorder-ios/cloud/package.py simulator; fi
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
python3 -B ../../scripts/verify-staging-export-ios.py --check-simulator "$app" "$number"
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
wait_stage device_ready
test -z "$(find "$data/Library/Caches/RecorderProbeParts" -type f -print)"
xcrun simctl terminate "$device" "$bundle"
