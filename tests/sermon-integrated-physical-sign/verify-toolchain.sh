#!/bin/bash
set -euo pipefail
set +x
version="$(xcodebuild -version)"
device="$(xcrun --sdk iphoneos --show-sdk-version)"
simulator="$(xcrun --sdk iphonesimulator --show-sdk-version)"
printf 'Reviewed toolchain readback:\n%s\niPhoneOS SDK: %s\niPhoneSimulator SDK: %s\n' "$version" "$device" "$simulator"
if [[ "$version" != $'Xcode 26.3\nBuild version 17C529' || "$device" != 26.2 || "$simulator" != 26.2 ]]; then
    printf '%s\n' 'STOPPED: exact reviewed Xcode 26.3 (17C529) / dual SDK 26.2 required; no signing or upload permitted.' >&2
    exit 1
fi
printf '%s\n' 'Exact reviewed native toolchain verified.'
