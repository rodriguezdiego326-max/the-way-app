#!/bin/bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test -z "${CM_TAG:-}${CM_PULL_REQUEST_NUMBER:-}${GITHUB_ACTIONS:-}${PYTHONOPTIMIZE:-}"
test "${CM_BRANCH:-}" = codex/ios-insights-device-sign
test "${CM_COMMIT:-}" = "$(git rev-parse HEAD)"
test "${NORMAL_RECOVERY_COMMIT:-}" = "$CM_COMMIT"
test "${CM_BUILD_DIR:-}" = "$(pwd)"
verified_parent=$(cat tests/sermon-normal-app-delivery/qualified-parent.txt)
[[ "$verified_parent" =~ ^[a-f0-9]{40}$ ]]
test "$(git rev-parse HEAD^)" = "$verified_parent"
git diff --exit-code "$verified_parent" HEAD -- src ios plugins tests/sermon-normal-app-device tests/sermon-screen-device tests/recorder-ios package.json package-lock.json supabase ':(exclude)tests/sermon-normal-app-device/Recovery.swift'
test "$(shasum -a 256 tests/sermon-normal-app-device/Recovery.swift | cut -d ' ' -f 1)" = 6fe0b2122b127e789a66dbea1a0a830c705462064ec2ee64e2da14381c5d020c
bash tests/sermon-integrated-physical-sign/verify-toolchain.sh
mkdir -p out/normal-app-delivery
node tests/sermon-normal-app-delivery/owner.mjs preflight
npm ci --ignore-scripts --no-audit --no-fund
node --import ./tests/subscriptions/offline-network-guard.mjs --test tests/sermon-normal-app-device/services.test.mjs tests/sermon-normal-app-device/app-navigation.test.mjs tests/sermon-normal-app-delivery/owner.test.mjs
private=$(mktemp -d)
trap 'rm -rf "$private"' EXIT
export RUNNER_TEMP="$private"
bash tests/sermon-normal-app-device/check.sh
cp out/recorder-ios/normal-recovery-simulator.json out/normal-app-delivery/simulator.json
python3 -B tests/sermon-normal-app-delivery/sign.py prepare
project="$PWD/out/recorder-ios/ios/App/App.xcodeproj"
(cd out/recorder-ios/ios/App && xcode-project use-profiles --custom-export-options='{"testFlightInternalTestingOnly":true,"destination":"export","manageAppVersionAndBuildNumber":false}')
python3 -B tests/sermon-normal-app-delivery/sign.py options
xcodebuild -quiet -project "$project" -scheme App -configuration Release -destination 'generic/platform=iOS' -derivedDataPath "$private/signed-derived" -archivePath "$private/App.xcarchive" ARCHS=arm64 archive
xcodebuild -quiet -exportArchive -archivePath "$private/App.xcarchive" -exportOptionsPlist "$HOME/export_options.plist" -exportPath "$private/ipa"
shopt -s nullglob
ipas=("$private/ipa/"*.ipa)
test "${#ipas[@]}" = 1
python3 -B tests/sermon-normal-app-delivery/sign.py verify "${ipas[0]}" "$RUNNER_TEMP/NormalRecovery-device/Build/Products/Release-iphoneos/App.app"
node tests/sermon-normal-app-delivery/owner.mjs upload "${ipas[0]}"
