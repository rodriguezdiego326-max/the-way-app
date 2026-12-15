#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
test "$(uname -s)" = Darwin
test "${GITHUB_REF:-}" = refs/heads/codex/a17-audio-protection-package
test "$(git rev-parse HEAD)" = "${GITHUB_SHA:?}"
out=out/hardware-audio-package
test ! -e "$out"
mkdir -p "$out"
python3 -B -m unittest discover -s tests/audio-protection-hardware -p 'test_*.py'
python3 tests/audio-protection-hardware/generate.py "$out/generated.wav"
/usr/bin/afconvert -f m4af -d aac -b 48000 -c 1 "$out/generated.wav" "$out/generated.m4a"
python3 tests/audio-protection-hardware/prepare_project.py "$out/project" "$GITHUB_SHA" \
  plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift \
  tests/audio-protection-hardware/ProtectionFixture.swift "$out/generated.m4a" "$out/project-manifest.json"
xcodebuild -project "$out/project/HardwareProtectionFixture.xcodeproj" -scheme HardwareProtectionFixture \
  -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath "$out/derived" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= ARCHS=arm64 build
app="$out/derived/Build/Products/Release-iphoneos/HardwareProtectionFixture.app"
file "$app/HardwareProtectionFixture" | grep arm64
python3 tests/audio-protection-hardware/verify_package.py "$app" "$out/project-manifest.json" "$out/package-receipt.json"
