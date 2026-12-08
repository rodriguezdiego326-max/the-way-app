#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../tests/storekit-local"
xcodebuild -version
if ! command -v xcodegen >/dev/null 2>&1; then
  brew install xcodegen
fi
xcodegen generate --spec project.yml
DEVICE_ID=$(xcrun simctl list devices available --json | python3 -c '
import json, sys, re
data=json.load(sys.stdin)["devices"]
candidates=[]
for runtime, devices in data.items():
    if ".iOS-" not in runtime:
        continue
    version=tuple(int(x) for x in runtime.split(".iOS-")[-1].split("-"))
    for device in devices:
        if device.get("isAvailable",False) and device["name"].startswith("iPhone"):
            candidates.append((version,device["name"],device["udid"]))
if not candidates:
    sys.exit("No available iPhone simulator")
print(max(candidates)[2])
')
test -n "$DEVICE_ID"
echo "Selected simulator: $DEVICE_ID"
mkdir -p results
rm -rf results/LocalStoreKit.xcresult
xcodebuild test \
  -project SOLAPATHLocalStoreKit.xcodeproj \
  -scheme LocalStoreKit \
  -destination "platform=iOS Simulator,id=$DEVICE_ID" \
  -parallel-testing-enabled NO \
  -resultBundlePath results/LocalStoreKit.xcresult \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO \
  2>&1 | tee results/xcodebuild.log
