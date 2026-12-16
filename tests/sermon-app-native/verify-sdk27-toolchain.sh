#!/bin/bash
set -euo pipefail
set +x
version="$(xcodebuild -version)"
device="$(xcrun --sdk iphoneos --show-sdk-version)"
simulator="$(xcrun --sdk iphonesimulator --show-sdk-version)"
printf 'Reviewed toolchain readback:\n%s\niPhoneOS SDK: %s\niPhoneSimulator SDK: %s\n' "$version" "$device" "$simulator"
if [[ "$version" != $'Xcode 27.2\nBuild version 27B52' || "$device" != 27.2 || "$simulator" != 27.2 ]]; then
    printf '%s\n' 'The reviewed Xcode 27.2 (27B52) and both SDKs at 27.2 are required.' >&2
    exit 1
fi
