#!/bin/bash
set -euo pipefail
number=339
if [[ "${1:-}" == "--prepared" ]]; then
  number="${EXPECTED_BUILD_NUMBER:?}"
  [[ "$number" =~ ^[0-9]+$ ]] && ((number >= 339)) || exit 1
  export RUNNER_TEMP="$(mktemp -d)"
else
  DEVELOPER_DIR=$(python3 -B tests/sermon-app-native/verify.py xcode)
  export DEVELOPER_DIR
  python3 -B tests/sermon-screen-device/package.py simulator
fi
xcodebuild -version
xcrun --sdk iphonesimulator --show-sdk-version
cd out/recorder-ios
bundle=com.rfgforge.solapath.staging
device=$(xcrun simctl list devices available --json | python3 -B ../../tests/recorder-ios/cloud/select-device.py)
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$RUNNER_TEMP/ScreenCheckDerived" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= build
app="$RUNNER_TEMP/ScreenCheckDerived/Build/Products/Release-iphonesimulator/App.app"
python3 -B ../../scripts/verify-staging-export-ios.py --check-simulator "$app" "$number"
cmp www/main.js "$app/public/main.js"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
data=$(xcrun simctl get_app_container "$device" "$bundle" data)
report="$data/Documents/ScreenCheckEvidence/result.json"
test ! -e "$report"
xcrun simctl launch "$device" "$bundle"
completed=false
for ((i=0;i<600;i++)); do
  if [[ -f "$report" ]]; then completed=true; break; fi
  sleep 1
done
$completed || { echo 'Screen check result timed out'; exit 1; }
cp "$report" simulator-result.json
xcrun simctl terminate "$device" "$bundle"
python3 -B - "$number" <<'PYTHON'
import json,sys,subprocess
r=json.load(open('simulator-result.json'));print(json.dumps(r))
assert r['status']=='PASS',r
assert r['sourceCommit']==subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
assert r['buildNumber']==int(sys.argv[1]) and r['simulator'] is True and r['completedCaseCount']==15
assert len(r['passedCases'])==15 and r['realProviderCalls']==0 and r['nativeSplitting'] is True
PYTHON
