#!/bin/bash
set -euo pipefail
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
xcodebuild -version
xcrun --sdk iphonesimulator --show-sdk-version
swiftc tests/recorder-ios/speech/{Locales,LocaleTests}.swift -o "$RUNNER_TEMP/locale-check"
"$RUNNER_TEMP/locale-check"
python3 -B tests/recorder-ios/speech/package.py simulator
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
python3 -B ../../tests/recorder-ios/speech/package.py check-simulator "$app"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
data=$(xcrun simctl get_app_container "$device" "$bundle" data)
cache="$data/Library/Caches"
mkdir -p "$cache"
printf 'stale' > "$cache/SolapathSpeechCheck.m4a"
xcrun simctl launch "$device" "$bundle"
for ((i=0;i<60;i++)); do
  if [[ -e "$cache/speech-ready" ]]; then break; fi
  sleep 1
done
test "$(cat "$cache/speech-ready")" = clean
test ! -e "$cache/SolapathSpeechCheck.m4a"
xcrun simctl terminate "$device" "$bundle"
echo SPEECH_STARTUP_CLEANUP_PASSED
