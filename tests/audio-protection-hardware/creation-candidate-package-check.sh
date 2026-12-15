#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
test "$(uname -s)" = Darwin
test "${GITHUB_REF:-}" = refs/heads/codex/a17-fixture-protection-creation-candidate
test "$(git rev-parse HEAD)" = "${GITHUB_SHA:?}"
out=out/fixture-protection-creation-candidate
test ! -e "$out"
mkdir -p "$out"
test "$(shasum -a 256 plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift | awk '{print $1}')" = 5b989bf03645efdaadfe45c056e1e9ace636da3e7c0683eb6615cfdd1fa86d8f
private="$(mktemp -d)"
trap 'rm -rf "$private"' EXIT
python3 -B -m unittest discover -s tests/audio-protection-hardware -p 'test_*.py'
swiftc tests/audio-protection-hardware/OriginalAudioExportCacheCreationCandidate.swift tests/audio-protection-hardware/CreationProtectionChecks.swift -o "$private/candidate-check"
"$private/candidate-check"
python3 tests/audio-protection-hardware/generate.py "$private/generated.wav"
/usr/bin/afconvert -f m4af -d aac -b 48000 -c 1 "$private/generated.wav" "$private/generated.m4a"
python3 tests/audio-protection-hardware/prepare_creation_candidate_project.py "$private/project" "$GITHUB_SHA" \
  tests/audio-protection-hardware/OriginalAudioExportCacheCreationCandidate.swift \
  tests/audio-protection-hardware/ProtectionFixtureCreationCandidate.swift "$private/generated.m4a" "$private/manifest.json"
xcodebuild -quiet -project "$private/project/HardwareProtectionFixture.xcodeproj" -scheme HardwareProtectionFixture \
  -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath "$private/derived" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= ARCHS=arm64 build
app="$private/derived/Build/Products/Release-iphoneos/HardwareProtectionFixture.app"
file "$app/HardwareProtectionFixture" | grep arm64
python3 tests/audio-protection-hardware/verify_creation_candidate_package.py "$app" "$private/manifest.json" "$out/package-receipt.json"
