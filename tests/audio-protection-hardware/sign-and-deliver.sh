#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$(uname -s)" = Darwin
test "$CM_BRANCH" = codex/a17-hardware-fixture-sign
test "$CM_COMMIT" = "$(git rev-parse HEAD)"
test "$FIXTURE_REVIEWED_COMMIT" = "$CM_COMMIT"
test -z "${CM_TAG:-}${CM_PULL_REQUEST_NUMBER:-}"
test "$CM_BUILD_DIR" = "$(pwd)"
out="$PWD/out/fixture-signing-evidence"
test ! -e "$out"
mkdir -p "$out"
private="$(mktemp -d)"
trap 'rm -rf "$private"' EXIT
python3 -B -m unittest discover -s tests/audio-protection-hardware -p 'test_*.py'
node --test scripts/test-fixture-owner-delivery.mjs
# Preflight before any archive/sign/upload.
node scripts/fixture-owner-delivery.mjs preflight
python3 tests/audio-protection-hardware/generate.py "$private/generated.wav"
/usr/bin/afconvert -f m4af -d aac -b 48000 -c 1 "$private/generated.wav" "$private/generated.m4a"
python3 tests/audio-protection-hardware/prepare_project.py "$private/project" "$CM_COMMIT" \
 plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift \
 tests/audio-protection-hardware/ProtectionFixture.swift "$private/generated.m4a" "$private/manifest.json"
python3 tests/audio-protection-hardware/sign_fixture.py prepare "$private/project" "$private/manifest.json"
project="$private/project/HardwareProtectionFixture.xcodeproj"
xcodebuild -quiet -project "$project" -scheme HardwareProtectionFixture -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' \
 -derivedDataPath "$private/unsigned" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= ARCHS=arm64 build
app="$private/unsigned/Build/Products/Release-iphoneos/HardwareProtectionFixture.app"
file "$app/HardwareProtectionFixture" | grep arm64
python3 tests/audio-protection-hardware/sign_fixture.py unsigned "$app" "$private/manifest.json" "$out/unsigned.json"
python3 tests/audio-protection-hardware/sign_fixture.py enable "$private/project" "$private/manifest.json"
(cd "$private/project" && xcode-project use-profiles --custom-export-options='{"testFlightInternalTestingOnly":true,"destination":"export","manageAppVersionAndBuildNumber":false}')
python3 tests/audio-protection-hardware/sign_fixture.py options "$HOME/export_options.plist"
xcodebuild -quiet -project "$project" -scheme HardwareProtectionFixture -configuration Release -destination 'generic/platform=iOS' \
 -derivedDataPath "$private/signed-derived" -archivePath "$private/fixture.xcarchive" ARCHS=arm64 archive
xcodebuild -quiet -exportArchive -archivePath "$private/fixture.xcarchive" -exportOptionsPlist "$HOME/export_options.plist" -exportPath "$private/ipa"
shopt -s nullglob
ipas=("$private/ipa/"*.ipa)
test "${#ipas[@]}" = 1
python3 tests/audio-protection-hardware/sign_fixture.py verify "${ipas[0]}" "$HOME/export_options.plist" "$private/manifest.json" "$out/unsigned.json" "$out/signed.json"
# Revalidate exact unchanged one-owner audience + no build immediately before upload.
node scripts/fixture-owner-delivery.mjs deliver "${ipas[0]}"
