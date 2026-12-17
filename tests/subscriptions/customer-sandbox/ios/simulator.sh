#!/bin/bash
set -euo pipefail
test "$GITHUB_ACTIONS" = true
dir=tests/subscriptions/customer-sandbox/ios
app="$RUNNER_TEMP/CustomerDerived/Build/Products/Release-iphonesimulator/App.app"
python3 -B "$dir/verify.py" iPhoneSimulator "$app"
xcrun swiftc "$dir/SignIn.swift" -o "$RUNNER_TEMP/check-sign-in"
device=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
devices = json.load(sys.stdin)["devices"]
choices = [(int(device["name"].endswith("Pro Max")), runtime, device["udid"])
           for runtime, items in devices.items() if ".iOS-" in runtime
           for device in items if device["name"].startswith("iPhone") and device["isAvailable"]]
print(max(choices)[2])')
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
for lang in en es; do
  if [[ "$lang" = es ]]; then locale=es_ES; else locale=en_US; fi
  xcrun simctl launch --terminate-running-process "$device" com.rfgforge.solapath -AppleLanguages "($lang)" -AppleLocale "$locale"
  seen=no
  for delay in 5 6 8 10; do
    sleep "$delay"
    xcrun simctl io "$device" screenshot "$RUNNER_TEMP/entry.png"
    if "$RUNNER_TEMP/check-sign-in" "$RUNNER_TEMP/entry.png" "$lang"; then
      seen=yes
      break
    fi
  done
  test "$seen" = yes
  xcrun simctl terminate "$device" com.rfgforge.solapath
done
