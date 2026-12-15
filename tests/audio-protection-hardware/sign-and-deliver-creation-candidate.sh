#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$(uname -s)" = Darwin
test "$CM_BRANCH" = codex/a17-fixture-protection-creation-sign
test "$CM_COMMIT" = "$(git rev-parse HEAD)"
test "$FIXTURE_REVIEWED_COMMIT" = "$CM_COMMIT"
test -z "${CM_TAG:-}${CM_PULL_REQUEST_NUMBER:-}"
test "$CM_BUILD_DIR" = "$(pwd)"
out="$PWD/out/fixture-protection-creation-signing-evidence"
test ! -e "$out"
mkdir -p "$out"
test "$(shasum -a 256 plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift | awk '{print $1}')" = 5b989bf03645efdaadfe45c056e1e9ace636da3e7c0683eb6615cfdd1fa86d8f
private="$(mktemp -d)"
trap 'rm -rf "$private"' EXIT
python3 -B -m unittest discover -s tests/audio-protection-hardware -p 'test_*.py'
node --test scripts/test-fixture-protection-creation-owner-delivery.mjs
# Preflight before any archive/sign/upload.
node scripts/fixture-protection-creation-owner-delivery.mjs preflight
python3 tests/audio-protection-hardware/generate.py "$private/generated.wav"
/usr/bin/afconvert -f m4af -d aac -b 48000 -c 1 "$private/generated.wav" "$private/generated.m4a"
python3 tests/audio-protection-hardware/prepare_creation_candidate_project.py "$private/project" "$CM_COMMIT" \
 tests/audio-protection-hardware/OriginalAudioExportCacheCreationCandidate.swift \
 tests/audio-protection-hardware/ProtectionFixtureCreationCandidate.swift "$private/generated.m4a" "$private/manifest.json"
swiftc "$private/project/OriginalAudioExportCache.swift" tests/audio-protection-hardware/CreationProtectionChecks.swift -o "$private/creation-smoke"
"$private/creation-smoke"
python3 tests/audio-protection-hardware/sign_creation_candidate_fixture.py prepare "$private/project" "$private/manifest.json"
project="$private/project/HardwareProtectionFixture.xcodeproj"
xcodebuild -quiet -project "$project" -scheme HardwareProtectionFixture -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' \
 -derivedDataPath "$private/unsigned" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= ARCHS=arm64 build
app="$private/unsigned/Build/Products/Release-iphoneos/HardwareProtectionFixture.app"
file "$app/HardwareProtectionFixture" | grep arm64
python3 tests/audio-protection-hardware/sign_creation_candidate_fixture.py unsigned "$app" "$private/manifest.json" "$out/unsigned.json"
python3 tests/audio-protection-hardware/sign_creation_candidate_fixture.py enable "$private/project" "$private/manifest.json"
(cd "$private/project" && xcode-project use-profiles --custom-export-options='{"testFlightInternalTestingOnly":true,"destination":"export","manageAppVersionAndBuildNumber":false}')
python3 tests/audio-protection-hardware/sign_creation_candidate_fixture.py options "$HOME/export_options.plist"
xcodebuild -quiet -project "$project" -scheme HardwareProtectionFixture -configuration Release -destination 'generic/platform=iOS' \
 -derivedDataPath "$private/signed-derived" -archivePath "$private/fixture.xcarchive" ARCHS=arm64 archive
xcodebuild -quiet -exportArchive -archivePath "$private/fixture.xcarchive" -exportOptionsPlist "$HOME/export_options.plist" -exportPath "$private/ipa"
shopt -s nullglob
ipas=("$private/ipa/"*.ipa)
test "${#ipas[@]}" = 1
python3 tests/audio-protection-hardware/sign_creation_candidate_fixture.py verify "${ipas[0]}" "$HOME/export_options.plist" "$private/manifest.json" "$out/unsigned.json" "$out/signed.json"
# Revalidate exact unchanged one-owner audience + exact prior Builds 1–4 immediately before upload.
node scripts/fixture-protection-creation-owner-delivery.mjs deliver "${ipas[0]}"
